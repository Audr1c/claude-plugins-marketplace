// La section « Paramètres » : chaque réglage, sa mémoire, et son effet sur les agents.
import { expect, mock, test } from 'claude-code/testing'

import { LOCALES } from './locales'
import { BRIEF_NOTES, PARALLELS, PLUGIN_ROLES, REPORT_NOTES, WINDOWS, sheetSpec } from './prefs'
import { followKeys } from './test-keys'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Team', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const MEMBER = 'equipe-traducteur'

const sheet = (name: string, window: number) =>
  `---\nname: ${name}\ndescription: Fait le travail de ${name}. Use only when team mode is active.\nmodel: sonnet\neffort: medium\nautoCompactWindow: ${window}\ntools: Agent, Read, Bash\ncolor: orange\n---\n\nYou are ${name}.\n\nautoCompactWindow: 5 dans le corps ne compte pas.\n`

const world = (on: any, kept = new Map<string, unknown>(), { isBroken = false, isRefused = false, isSpawnDenied = false } = {}) => {
  const w = {
    clock: mock.clock(on, { now: Date.now() }),
    kept,
    registered: [] as any[],
    prompts: [] as string[],
    toasts: [] as string[],
    contexts: [] as (string[] | undefined)[],
    agents: [] as any[],
    skill: '',
  }
  let launches = 0

  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('agent.list', () => ({ value: w.agents }))
  on('agent.register', (_: any, e: any) => {
    if (isRefused) {
      return { deny: 'non' }
    }

    w.registered.push(e)

    return { value: { agent: `equipe:${e.name}` } }
  })
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('agent.spawn', (_: any, e: any) => {
    w.prompts.push(e.prompt)
    launches++

    return isSpawnDenied ? { deny: 'ailleurs' } : { model: 'claude-sonnet-5-6', agentId: `a${launches}` }
  })
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('command.run', () => ({ text: 'skill' }))
  on('skill.prompt', () => ({ text: w.skill }))
  on('prompt.submit', (_: any, e: any) => {
    w.contexts.push(e.context)

    return { text: e.text }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('ui.toast', (_: any, e: any) => {
    w.toasts.push(e.text ?? e.message)

    return { value: undefined }
  })
  on('fs.read', (_: any, e: any) => {
    const role = /\/agents\/([\w-]+)\.md$/.exec(e.path)?.[1]

    if (!role) {
      return { deny: 'absent' }
    }

    return { value: sheet(role, role === 'scout' ? 100000 : 200000) }
  })
  on('store.get', (_: any, e: any) => (isBroken ? { deny: 'store' } : { value: w.kept.get(e.key) }))
  on('store.set', (_: any, e: any) => {
    if (isBroken) {
      return { deny: 'store' }
    }

    w.kept.set(e.key, e.value)

    return { value: undefined }
  })

  return w
}

type World = ReturnType<typeof world>

const start = async (w: World, $: any) => {
  await $.session.start({ cwd: '/tmp', surface: 'desktop', isInteractive: true })
  await w.clock.advance(100)
}

const open = async (w: World, $: any, surface = 'desktop') => {
  await $.command.run({ command: 'equipe-color', args: '' })
  await w.clock.advance(300)

  return followKeys(await $.ui.mount({ ...PANE, surface }))
}

const spawn = ($: any, description: string, more: object = {}) => $.agent.spawn({ prompt: 'Travaille.', description, subagentType: 'equipe:coder', ...more })

const listed = (id: string, status: string, more: object = {}) => ({ id, type: 'equipe:coder', description: id, status, ...more })

const words = async (ui: any): Promise<string> => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).join(' | ')

test('la fiche se relit en entier, et une ligne non comprise la refuse', () => {
  expect(sheetSpec(sheet('coder', 200000))).toEqual({
    name: 'coder',
    description: 'Fait le travail de coder. Use only when team mode is active.',
    model: 'sonnet',
    effort: 'medium',
    autoCompactWindow: 200000,
    tools: ['Agent', 'Read', 'Bash'],
    color: 'orange',
    prompt: 'You are coder.\n\nautoCompactWindow: 5 dans le corps ne compte pas.',
  })

  for (const text of ['pas de fiche', '---\nname: x\ntools:\n  - Read\n---\ncorps', '---\nname: x\ndescription: |\n  long\n---\ncorps', '---\nname: x\n---\ncorps']) {
    expect(() => sheetSpec(text)).toThrow()
  }

  expect([Math.min(...WINDOWS) >= 100000, PARALLELS[0], PLUGIN_ROLES.length]).toEqual([true, 0, 8])
})

test('le contexte max redéclare le rôle tel que sa fiche, se garde, et « par défaut » rend la fiche', async ($: any, on: any) => {
  const w = world(on)

  await start(w, $)
  // Rien de choisi : aucun agent redéclaré.
  expect(w.registered).toEqual([])
  const ui = await open(w, $)

  // La fiche donne la valeur par défaut ; le lead n'a pas de liste.
  expect((await ui.find({ key: 'window-equipe:coder' }))?.props.value).toBe('default')
  expect((await ui.find({ key: 'window-equipe:coder' }))?.props.options[0].label).toBe('200k *')
  expect((await ui.find({ key: 'window-equipe:scout' }))?.props.options[0].label).toBe('100k *')
  expect(await ui.find({ key: 'window-lead' })).toBe(undefined)
  expect(await words(ui)).toContain('session')
  await ui.select({ key: 'window-equipe:coder', value: '150000' })
  await w.clock.advance(100)
  expect(w.registered).toHaveLength(1)
  // `color` n'est pas un champ d'AgentSpec : l'application l'écarte.
  const { color: _, ...expected } = sheetSpec(sheet('coder', 150000)) as unknown as Record<string, unknown>

  expect(w.registered[0]).toEqual(expected)
  expect(w.kept.get('windows')).toEqual({ 'equipe:coder': 150000 })
  expect((await ui.find({ key: 'window-equipe:coder' }))?.props.value).toBe('150000')
  await ui.select({ key: 'window-equipe:coder', value: 'default' })
  await w.clock.advance(100)
  expect(w.kept.get('windows')).toEqual({})
  expect((await ui.find({ key: 'window-equipe:coder' }))?.props.value).toBe('default')
  expect(w.registered).toHaveLength(1)
  await ui.unmount()
})

test('les réglages gardés reviennent au démarrage, les valeurs invalides sont écartées', async ($: any, on: any) => {
  const w = world(
    on,
    new Map<string, unknown>([
      ['windows', { 'equipe:coder': 300000, 'equipe:maker': 12, 'equipe-traducteur': 100000, lead: 100000, 'equipe:scout': '150000' }],
      ['report', 'short'],
      ['brief', 'n’importe quoi'],
      ['parallel', 5],
    ]),
  )

  await start(w, $)
  expect(w.registered.map(r => [r.name, r.autoCompactWindow])).toEqual([['coder', 300000]])
  const ui = await open(w, $)

  expect((await ui.find({ key: 'window-equipe:coder' }))?.props.value).toBe('300000')
  expect((await ui.find({ key: 'window-equipe:maker' }))?.props.value).toBe('default')
  expect((await ui.find({ key: 'report-short' }))?.text).toBe('✓ Short')
  expect((await ui.find({ key: 'brief-full' }))?.text).toBe('✓ Complete')
  expect((await ui.find({ key: 'parallel' }))?.props.value).toBe('0')
  await ui.unmount()
})

test('un refus de l’application n’affiche et ne garde rien', async ($: any, on: any) => {
  const w = world(on, new Map(), { isRefused: true })

  await start(w, $)
  const ui = await open(w, $)

  await ui.select({ key: 'window-equipe:coder', value: '100000' })
  await w.clock.advance(100)
  expect((await ui.find({ key: 'window-equipe:coder' }))?.props.value).toBe('default')
  expect(w.kept.get('windows')).toBe(undefined)
  expect(w.toasts).toEqual([LOCALES.en.windowFailed('Coder')])
  await ui.unmount()
})

test('une panne du store laisse les réglages utilisables pour la session', async ($: any, on: any) => {
  const w = world(on, new Map(), { isBroken: true })

  await start(w, $)
  const ui = await open(w, $)

  await ui.press({ key: 'report-long' })
  await ui.select({ key: 'window-equipe:coder', value: '100000' })
  await w.clock.advance(100)
  expect((await ui.find({ key: 'window-equipe:coder' }))?.props.value).toBe('100000')
  await spawn($, 'Exporter')
  expect(w.prompts[0]).toContain(REPORT_NOTES.long!)
  await ui.unmount()
})

test('la barre de contexte suit la valeur choisie, pour les agents lancés ensuite seulement', async ($: any, on: any) => {
  const w = world(on)
  on('session.usage', () => ({ value: { context: { window: 1000000 }, rateLimits: [] } }))
  on('turn.step', async function* (_: any, e: any) {
    const usage = { input_tokens: 50000, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage }
  })

  const answer = async (id: string) => {
    for await (const _ of $.turn.step({ turnId: id, index: 0, model: 'claude-sonnet-5-6', messageCount: 1, agentId: id })) {
      // Aucun morceau : seule la fin compte.
    }

    await w.clock.advance(500)
  }

  await start(w, $)
  w.agents = [listed('a1', 'running', { contextWindowSize: 1000000 }), listed('a2', 'running', { contextWindowSize: 1000000 })]
  await spawn($, 'a1')
  const ui = await open(w, $)

  await ui.select({ key: 'window-equipe:coder', value: '100000' })
  await w.clock.advance(100)
  await spawn($, 'a2')
  await ui.press({ key: 'settings-close' })
  await answer('a1')
  await answer('a2')
  const sizes = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text).filter((t: string) => / \/ \d+k tokens$/.test(t))

  expect(sizes).toEqual(['50k / 200k tokens', '50k / 100k tokens'])
  await ui.unmount()
})

test('le rapport court ou détaillé ajoute sa phrase aux agents d’équipe, que le panneau ne montre pas', async ($: any, on: any) => {
  const w = world(on)

  await start(w, $)
  await spawn($, 'un')
  expect(w.prompts[0]).toBe('Travaille.')
  const ui = await open(w, $)

  await ui.press({ key: 'report-short' })
  expect(w.kept.get('report')).toBe('short')
  expect(await words(ui)).not.toContain(REPORT_NOTES.short!)
  await spawn($, 'deux')
  await spawn($, 'trois', { subagentType: MEMBER })
  await spawn($, 'quatre', { subagentType: 'Explore' })
  await spawn($, 'cinq', { resume: true })
  expect(w.prompts.slice(1)).toEqual([`Travaille.\n\n${REPORT_NOTES.short}`, `Travaille.\n\n${REPORT_NOTES.short}`, 'Travaille.', 'Travaille.'])
  await ui.press({ key: 'report-long' })
  await spawn($, 'six')
  expect(w.prompts[5]).toContain(REPORT_NOTES.long!)
  await ui.press({ key: 'report-normal' })
  await spawn($, 'sept')
  expect(w.prompts[6]).toBe('Travaille.')
  await ui.unmount()
})

test('la consigne « Essentiel » arrive avec le skill, puis au message suivant si elle change', async ($: any, on: any) => {
  const w = world(on)
  const skill = async (request: string) => {
    w.skill = `Le mode.\nRequest received: ${request}`

    return (await $.skill.prompt({ skill: 'equipe:equipe', text: w.skill })).text
  }
  const say = (text: string) => $.prompt.submit({ text })

  await start(w, $)
  // « Complet » : rien ne change.
  expect(await skill('ajoute le CSV')).not.toContain(BRIEF_NOTES.essential)
  expect(await skill('Add the CSV export')).not.toContain('User setting')
  const ui = await open(w, $)

  await ui.press({ key: 'brief-essential' })
  expect(w.kept.get('brief')).toBe('essential')
  await say('continue')
  await say('encore')
  expect(w.contexts).toEqual([[BRIEF_NOTES.essential], undefined])
  expect(await skill('refais-le')).toContain(BRIEF_NOTES.essential)
  await ui.press({ key: 'brief-full' })
  await say('merci')
  expect(w.contexts[2]).toEqual([BRIEF_NOTES.full])
  // Mode arrêté : plus rien ne part.
  expect(await skill('off')).not.toContain('User setting')
  await ui.press({ key: 'brief-essential' })
  await say('bonjour')
  expect(w.contexts[3]).toBe(undefined)
  await ui.unmount()
})

test('la limite refuse au-delà, avec un message clair, sans compter ceux qui attendent', async ($: any, on: any) => {
  const w = world(on)

  await start(w, $)
  const ui = await open(w, $)

  await ui.select({ key: 'parallel', value: '2' })
  expect(w.kept.get('parallel')).toBe(2)
  w.agents = [listed('x', 'running'), listed('y', 'waiting'), listed('z', 'completed'), listed('e', 'running', { type: 'Explore' })]
  expect((await spawn($, 'un')).agentId).toBe('a1')
  w.agents = [...w.agents, listed('a1', 'running', { description: 'un' })]
  const refused = await spawn($, 'deux')

  expect(refused.deny).toContain('limited team agents working at the same time to 2')
  // Une reprise et un agent hors équipe passent toujours.
  expect((await spawn($, 'r', { resume: true })).deny).toBe(undefined)
  expect((await spawn($, 'e', { subagentType: 'Explore' })).deny).toBe(undefined)
  // Celui qui finit rend sa place.
  w.agents = [listed('a1', 'completed', { description: 'un' }), listed('x', 'running')]
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'ok', turnId: 'a1' })
  expect((await spawn($, 'trois')).deny).toBe(undefined)
  await ui.select({ key: 'parallel', value: '0' })
  expect((await spawn($, 'quatre')).deny).toBe(undefined)
  await ui.unmount()
})

test('deux lancements simultanés ne prennent pas la même place', async ($: any, on: any) => {
  const w = world(on, new Map([['parallel', 1]]))

  await start(w, $)
  const both = await Promise.all([spawn($, 'un'), spawn($, 'deux')])

  expect(both.filter(r => r.deny === undefined)).toHaveLength(1)
  // La liste le montre enfin : une seule place, pas deux.
  w.agents = [listed('a1', 'running', { description: 'un' })]
  expect((await spawn($, 'trois')).deny).toContain('1 are working')
  w.agents = []
  expect((await spawn($, 'quatre')).deny).toBe(undefined)
})

test('un agent qui délègue ne se bloque pas lui-même, ni par ceux qui l’ont lancé', async ($: any, on: any) => {
  const w = world(on, new Map([['parallel', 1]]))
  let child: any
  on('tool.call', async () => {
    // Le lead attend un autre agent d'équipe, qui compte pour sa part.
    child = await spawn($, 'petit', { parentAgentId: 'p' })

    return { result: 'ok' }
  })

  await start(w, $)
  w.agents = [listed('p', 'running'), listed('c', 'running', { parentId: 'p' })]
  expect((await spawn($, 'refusé')).deny).toBeDefined()
  // « c » lance : lui et son parent ne comptent pas.
  expect((await spawn($, 'petit-fils', { parentAgentId: 'c' })).deny).toBe(undefined)
  await $.turn.complete({ agentId: 'a1', reason: 'answer', answer: 'ok', turnId: 'a1' })
  // « p » attend dans son appel Agent : il ne compte pas, même s'il n'est pas celui qui lance.
  w.agents = [listed('p', 'running')]
  await $.tool.call({ tool: 'Agent', tool_use_id: 't1', agentId: 'p', description: 'petit', prompt: 'x', subagent_type: 'equipe:coder' })
  expect(child.deny).toBe(undefined)
})

test('un lancement refusé ailleurs ne garde pas sa place', async ($: any, on: any) => {
  const w = world(on, new Map([['parallel', 1]]), { isSpawnDenied: true })

  await start(w, $)
  expect((await spawn($, 'un')).deny).toBe('ailleurs')
  expect((await spawn($, 'deux')).deny).toBe('ailleurs')
})

test('la langue se choisit dans la section, et le bouton du bas la suit', async ($: any, on: any) => {
  const w = world(on)

  await start(w, $)
  const ui = await open(w, $)

  expect((await ui.find({ key: 'lang-en' }))?.text).toBe('✓ English')
  await ui.press({ key: 'lang-fr' })
  expect(w.kept.get('lang')).toBe('fr')
  expect((await ui.find({ key: 'lang-fr' }))?.text).toBe('✓ Français')
  expect(await words(ui)).toContain('Paramètres')
  await ui.press({ key: 'settings-close' })
  expect((await ui.find({ key: 'settings-open' }))?.props.label).toBe('Paramètres')
  await ui.unmount()
})

for (const surface of ['terminal', 'mobile', 'vscode']) {
  test(`la section se règle aussi ailleurs (${surface})`, async ($: any, on: any) => {
    const w = world(on)

    await start(w, $)
    const ui = await open(w, $, surface)

    if (surface === 'mobile') {
      // Pas de Select au téléphone : des boutons.
      expect(await ui.find({ type: 'Select' })).toBe(undefined)
      await ui.press({ key: 'parallel-3' })
      await ui.press({ key: 'window-equipe:coder-150000' })
      await w.clock.advance(100)
    } else {
      await ui.select({ key: 'parallel', value: '3' })
      await ui.select({ key: 'window-equipe:coder', value: '150000' })
      await w.clock.advance(100)
    }

    expect([w.kept.get('parallel'), w.kept.get('windows')]).toEqual([3, { 'equipe:coder': 150000 }])
    await ui.press({ key: 'color-equipe:coder' })
    await ui.press({ key: 'swatch-equipe:coder-#4E92DC' })
    expect(w.kept.get('colors')).toEqual({ 'equipe:coder': '#4E92DC' })

    if (surface === 'terminal') {
      expect(await ui.find({ type: 'Svg' })).toBe(undefined)
      expect((await ui.find({ key: 'report-normal' }))?.text).toBe('[✓ Normal]')
    }

    await ui.unmount()
  })
}
