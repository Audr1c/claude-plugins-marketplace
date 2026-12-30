// Les deux langues, les commandes `/equipe` et les membres ajoutés par l'utilisateur.
import { expect, mock, test } from 'claude-code/testing'

import { MEMBER_COLORS, colorOf, displayName } from './format'
import { LOCALES } from './locales'
import { callText, describeCall } from './team'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Team', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const MEMBER = 'equipe-traducteur-technique'

/** Le monde sous le plugin ; `kept` est le store, partagé pour simuler un redémarrage. */
const world = (on: any, kept = new Map<string, unknown>(), isBroken = false) => {
  const w = {
    clock: mock.clock(on, { now: Date.now() }),
    kept,
    opened: [] as { id: string; title: string }[],
    reached: [] as string[],
  }

  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 's1' }))
  on('classic.SessionStart', () => ({}))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  on('agent.list', () => ({ value: [] }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('turn.step', async function* (_: any, e: any) {
    yield { kind: 'thinking', index: 0, text: 'hm' } as any

    const usage = { model: 'claude-sonnet-5-6', input_tokens: 1000, output_tokens: 7100, cache_creation_input_tokens: 3000, cache_read_input_tokens: 351_000 }

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage } as any
  })
  on('agent.spawn', (_: any, e: any) => ({ model: 'claude-sonnet-5-6', agentId: `id-${e.description}` }))
  on('tool.call', (_: any, e: any) => (e.command === 'boom' ? { result: {}, isError: true } : { result: { filePath: e.file_path, structuredPatch: [] } }))
  on('command.run', (_: any, e: any) => {
    w.reached.push(e.args)

    return { text: 'skill' }
  })
  on('ui.open', (_: any, e: any) => {
    w.opened.push({ id: e.id, title: e.title })

    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: w.opened.length > 0 ? [{ id: 'equipe' }] : [] }))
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

const start = ($: any) => $.session.start({ cwd: '/tmp', surface: 'desktop', isInteractive: true })
const run = ($: any, args: string) => $.command.run({ command: 'equipe:equipe', args })

const spawn = async ($: any, subagentType: string, description: string, extra: object = {}) => {
  const { agentId } = await $.agent.spawn({ prompt: 'x', description, subagentType, ...extra })

  await $.turn.start({ text: 'x', turnId: description, agentId })

  return agentId as string
}

const drain = async (stream: any) => {
  for (;;) {
    if ((await stream.next()).done) {
      return
    }
  }
}

/** Tous les textes visibles : panneau, modules animés, libellés des boutons et des images. */
const everything = async (ui: any) => {
  const texts: string[] = []
  const clients = [...(await ui.findAll({ type: 'Client' }))].map((c: any) => c.key)

  for (const scope of [{}, ...clients.map(key => ({ in: key }))]) {
    texts.push(...(await ui.findAll({ type: 'Text', ...scope })).map((t: any) => t.text))
  }

  texts.push(...(await ui.findAll({ type: 'Svg' })).map((s: any) => s.props.alt))
  texts.push(...(await ui.findAll({ type: 'Button' })).map((b: any) => b.props.label ?? b.text))

  return texts.join(' | ')
}

const mount = async (w: ReturnType<typeof world>, $: any, surface = 'desktop') => {
  await w.clock.advance(300)

  return $.ui.mount({ ...PANE, surface })
}

const read = async (w: ReturnType<typeof world>, $: any, surface = 'desktop') => {
  const ui = await mount(w, $, surface)
  const found = await everything(ui)

  await ui.unmount()

  return found
}

/** Une équipe qui montre à peu près tout : attente, échec répété, fichier, tokens, fin, membre ajouté. */
const scene = async (w: ReturnType<typeof world>, $: any) => {
  await $.turn.start({ text: 'Add CSV', turnId: 't1' })
  const coder = await spawn($, 'equipe:coder', 'Exporter')
  const checker = await spawn($, 'equipe:checker', 'Tests', { parentAgentId: coder })
  await spawn($, MEMBER, 'Terms')
  await drain($.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-6', messageCount: 1, agentId: coder }))
  await $.tool.call({ tool: 'Edit', file_path: '/a.ts', old_string: 'x', new_string: 'y', agentId: coder })
  await $.tool.call({ tool: 'Bash', command: 'boom', agentId: coder })
  await $.tool.call({ tool: 'Bash', command: 'boom', agentId: coder })
  await $.tool.call({ tool: 'Read', file_path: '/b.ts', agentId: coder })
  await $.turn.complete({ answer: 'OK', durationMs: 1, isAborted: false, turnId: 'Tests', agentId: checker, reason: 'answer' })
  await w.clock.advance(1000)

  return { coder, checker }
}

/** Les textes d'une langue, fonctions appliquées à des valeurs neutres. */
const sample = (node: unknown, path: string, into: Map<string, string>) => {
  if (typeof node === 'string') {
    into.set(path, node)
  } else if (typeof node === 'function') {
    into.set(path, String((node as (...a: unknown[]) => string)(2, 2, 2)))
  } else {
    for (const [key, value] of Object.entries(node as object)) {
      sample(value, `${path}.${key}`, into)
    }
  }

  return into
}

// Pas de `session.start` : l'état est au défaut, comme après un /clear, et seul le store sait les choix.
for (const source of ['clear', 'resume'] as const) {
  test(`après /${source}, la langue et les couleurs gardées sont relues`, async ($: any, on: any) => {
    const w = world(on, new Map<string, unknown>([['lang', 'fr'], ['colors', { 'equipe:coder': '#123456' }]]))

    await $.classic.SessionStart({ source })
    await w.clock.advance(100)
    await spawn($, 'equipe:coder', 'Exporter')
    const ui = await mount(w, $, 'mobile')
    const names = (await ui.findAll({ type: 'Text' })).filter((t: any) => t.text === 'Codeur')

    expect(names.length > 0).toBe(true)
    expect([...new Set(names.map((t: any) => t.props.color))]).toEqual(['#123456'])
  })
}

test('les deux langues ont les mêmes textes, tous remplis', () => {
  const en = sample(LOCALES.en, '', new Map())
  const fr = sample(LOCALES.fr, '', new Map())

  expect([...fr.keys()]).toEqual([...en.keys()])
  expect([...en, ...fr].filter(([, text]) => text.trim() === '')).toEqual([])
})

test('nombres, durées et pourcentages suivent la langue', () => {
  const { en, fr } = LOCALES

  expect([en.count(7100), en.count(39_000), en.count(1_500_000)]).toEqual(['7.1k', '39k', '1.5M'])
  expect([en.duration(9000), en.duration(164_000), en.duration(3_900_000), en.percent(38)]).toEqual(['9s', '2m 44s', '1h 05m', '38%'])
  expect([fr.count(7100), fr.duration(164_000), fr.percent(38)]).toEqual(['7,1 k', '2 min 44', '38 %'])
})

const FRENCH = /[éèêàçù]|\b(appels?|Attend|Lancé|Terminé|Frise|Contexte|Déplier|Replier|Voir|écrits|lus|fichiers?|Erreur|sous-agents?|par|fois|Codeur|Contrôleur|Lit|Lance|Modifie)\b/
const ENGLISH = /\b(calls?|Waiting|Launched|Done|Timeline|Context|Collapse|Expand|View|written|read|files?|Error|subagents?|by|times|Coder|Checker|Reads|Runs|Edits)\b/

for (const surface of ['desktop', 'terminal', 'mobile']) {
  test(`le panneau est tout en anglais par défaut, tout en français après /equipe lang fr (${surface})`, async ($: any, on: any) => {
    const w = world(on)

    await start($)
    await scene(w, $)
    const english = await read(w, $, surface)

    expect(english.match(FRENCH)?.[0]).toBe(undefined)
    for (const text of ['Coder', 'Checker', 'Traducteur technique', 'Log', 'Launched', 'Done', 'Error', 'by Coder', 'Runs boom', '7.1k written', '4.0k read', '351k cache read', '1 file', 'Same failure 2 times: Runs boom']) {
      expect(english).toContain(text)
    }

    await run($, 'lang fr')
    const french = await read(w, $, surface)

    // « cache read » se dit ainsi dans les deux langues.
    expect(french.replaceAll('cache read', '').match(ENGLISH)?.[0]).toBe(undefined)
    for (const text of ['Codeur', 'Contrôleur', 'Traducteur technique', 'Log', 'Lancé', 'par Codeur', 'Lance boom', '7,1 k écrits', 'Même échec 2 fois : Lance boom']) {
      expect(french).toContain(text)
    }
  })
}

test('un changement de langue redessine un panneau ouvert, renomme son titre, et tient après un redémarrage', async ($: any, on: any) => {
  const w = world(on)

  await start($)
  await run($, 'corrige le tri')
  await scene(w, $)
  const ui = await mount(w, $)

  expect(await everything(ui)).toContain('delegated by Lead')
  await run($, 'lang fr')
  await w.clock.advance(100)
  const after = await everything(ui)

  expect(after).toContain('délégué par Lead')
  expect(after).toContain('Lance boom')
  expect(w.opened.at(-1)).toEqual({ id: 'equipe', title: 'Équipe' })
  expect(w.kept.get('lang')).toBe('fr')
  await ui.unmount()
})

test('la langue gardée est reprise au démarrage', async ($: any, on: any) => {
  const w = world(on, new Map([['lang', 'fr']]))

  await start($)
  expect(await read(w, $)).toContain('Aucun agent pour le moment.')
  expect((await run($, 'lang')).text).toBe(LOCALES.fr.langSet)
})

test('une panne du store ne change rien d’autre que la mémoire du choix', async ($: any, on: any) => {
  const w = world(on, new Map(), true)

  await start($)
  expect(await read(w, $)).toContain('No agents yet.')
  expect((await run($, 'lang fr')).text).toBe(LOCALES.fr.langSet)
  expect(await read(w, $)).toContain('Aucun agent pour le moment.')
})

test('/equipe lang et /equipe panel répondent seuls, sans passer au skill', async ($: any, on: any) => {
  const w = world(on)

  expect((await run($, 'lang')).text).toBe(LOCALES.en.langSet)
  expect((await run($, 'lang de')).text).toBe(LOCALES.en.langUnknown('de'))
  expect((await run($, ' LANG EN ')).text).toBe(LOCALES.en.langSet)
  expect(w.opened).toEqual([])
  expect((await run($, 'panel')).text).toBe('Team panel opened.')
  expect((await run($, 'panneau')).text).toBe('Team panel opened.')
  expect(w.opened.map(p => p.title)).toEqual(['Team', 'Team'])
  expect(w.reached).toEqual([])
})

test('off, stop, arrête et add passent au skill sans ouvrir le panneau, une tâche l’ouvre', async ($: any, on: any) => {
  const w = world(on)
  const quiet = ['off', 'stop', 'arrête', 'add a translator', 'add', 'ajoute un traducteur']

  for (const args of quiet) {
    expect((await run($, args)).text).toBe('skill')
  }

  await w.clock.advance(300)
  expect(w.opened).toEqual([])
  // Une phrase qui commence comme une commande reste une tâche.
  await run($, 'panel of experts')
  await run($, 'additionne les totaux')
  await w.clock.advance(300)
  expect(w.opened.length).toBe(2)
  expect(w.reached).toEqual([...quiet, 'panel of experts', 'additionne les totaux'])
})

test('un membre ajouté a son nom, une couleur stable, sa piste, sa carte et sa ligne de journal', async ($: any, on: any) => {
  const w = world(on)

  await start($)
  await $.turn.start({ text: 'x', turnId: 't1' })
  const id = await spawn($, MEMBER, 'Terms')
  const ui = await mount(w, $)
  const color = colorOf(MEMBER)

  expect(MEMBER_COLORS).toContain(color)
  expect(displayName('en', MEMBER)).toBe('Traducteur technique')
  expect(displayName('fr', MEMBER)).toBe('Traducteur technique')
  expect((await ui.find({ type: 'Text', text: /^Traducteur technique$/ }))?.props.color).toBe(color)
  expect((await ui.find({ type: 'Text', in: `card-${id}`, text: /^Traducteur technique$/ }))?.props.color).toBe(color)
  expect((await ui.find({ type: 'Text', in: 'journal', text: /^Traducteur technique$/ }))?.props.color).toBe(color)
  expect((await ui.findAll({ type: 'Svg' })).some((s: any) => s.props.alt === 'Timeline of Traducteur technique' && s.props.source.includes(color))).toBe(true)
  await ui.unmount()
})

test('deux membres présents qui tirent la même couleur en reçoivent deux, et chacun garde la sienne', async ($: any, on: any) => {
  const w = world(on)
  const first = 'equipe-a'
  const second = Array.from({ length: 40 }, (_, i) => `equipe-b${i}`).find(n => colorOf(n) === colorOf(first))!

  await start($)
  await $.turn.start({ text: 'x', turnId: 't1' })
  await spawn($, first, 'One')
  await spawn($, second, 'Two')
  await spawn($, second, 'Three')
  const ui = await mount(w, $)
  const colors = async (name: string) =>
    new Set((await ui.findAll({ type: 'Text', in: 'journal', text: new RegExp(`^${displayName('en', name)}$`) })).map((t: any) => t.props.color))

  expect([...(await colors(first))]).toEqual([colorOf(first)])
  expect((await colors(second)).size).toBe(1)
  expect((await colors(second)).has(colorOf(first))).toBe(false)
  await ui.unmount()
})

/** Les commandes déclarées, par nom ; `refused` : celles que l'application refuse. */
const menu = (on: any, refused: string[] = []) => {
  const specs = new Map<string, any>()

  on('command.register', (_: any, e: any) => {
    if (refused.includes(e.name)) {
      return { deny: 'refusée' }
    }

    specs.set(e.name, e)

    return { value: { command: e.name } }
  })

  return specs
}

const NAMES = ['equipe-add', 'equipe-lang', 'equipe-panel', 'equipe-off', 'equipe-color', 'equipe-style', 'equipe-update']
const command = ($: any, name: string, args = '') => $.command.run({ command: name, args })

for (const lang of ['en', 'fr'] as const) {
  test(`les sept commandes sont déclarées au démarrage (${lang}), et suivent un changement de langue`, async ($: any, on: any) => {
    const specs = menu(on)
    const w = world(on, new Map([['lang', lang]]))
    const other = lang === 'en' ? 'fr' : 'en'
    const described = () => NAMES.map(n => specs.get(n)?.description)
    const expected = (l: 'en' | 'fr') => (['add', 'lang', 'panel', 'off', 'color', 'style', 'update'] as const).map(k => LOCALES[l].commands[k].description)

    await start($)
    await w.clock.advance(100)
    expect([...specs.keys()]).toEqual(NAMES)
    expect(described()).toEqual(expected(lang))
    expect([specs.get('equipe-add').argumentHint, specs.get('equipe-lang').argumentHint]).toEqual([LOCALES[lang].commands.add.hint, 'en|fr'])
    await command($, 'equipe-lang', other)
    expect(described()).toEqual(expected(other))
  })
}

test('/equipe-lang et /equipe-panel répondent sans passer au skill', async ($: any, on: any) => {
  menu(on)
  const w = world(on)

  await start($)
  expect((await command($, 'equipe-lang')).text).toBe(LOCALES.en.langSet)
  expect((await command($, 'equipe-lang', 'de')).text).toBe(LOCALES.en.langUnknown('de'))
  expect((await command($, 'equipe-lang', ' FR ')).text).toBe(LOCALES.fr.langSet)
  expect((await command($, 'equipe-panel')).text).toBe(LOCALES.fr.paneOpened)
  await w.clock.advance(100)
  expect(w.opened.map(p => p.title)).toEqual(['Équipe'])
  expect(w.reached).toEqual([])
})

test('/equipe-add et /equipe-off arrivent au skill une seule fois, sans ouvrir le panneau', async ($: any, on: any) => {
  menu(on)
  const w = world(on)

  await start($)
  expect((await command($, 'equipe-add', '  ')).text).toBe(LOCALES.en.addHelp)
  await w.clock.advance(100)
  expect(w.reached).toEqual([])
  await command($, 'equipe-add', 'a translator')
  await w.clock.advance(100)
  await command($, 'equipe-off')
  await w.clock.advance(5000)
  expect(w.reached).toEqual(['add a translator', 'off'])
  expect(w.opened).toEqual([])
})

test('/equipe-style et /equipe style : un chemin ou off va au skill, le reste est répondu ou reste une tâche', async ($: any, on: any) => {
  menu(on)
  mock.env(on, { EQUIPE_STYLE: '/mon style' })
  const w = world(on)

  await start($)
  expect((await command($, 'equipe-style')).text).toBe(LOCALES.en.styleSet('/mon style'))
  expect((await run($, 'style')).text).toBe(LOCALES.en.styleSet('/mon style'))
  expect((await command($, 'equipe-style', 'my folder')).text).toBe(LOCALES.en.styleHelp)
  expect(w.reached).toEqual([])
  await command($, 'equipe-style', '~/mon style')
  await w.clock.advance(100)
  for (const args of ['style off', 'style C:\\textes', 'style "/a b"']) {
    await run($, args)
  }
  await w.clock.advance(300)
  expect(w.opened).toEqual([])
  await run($, 'style the page')
  await w.clock.advance(300)
  expect(w.opened.length).toBe(1)
  expect(w.reached).toEqual(['style ~/mon style', 'style off', 'style C:\\textes', 'style "/a b"', 'style the page'])
})

test('une commande refusée n’empêche ni les autres, ni le panneau, ni la langue', async ($: any, on: any) => {
  const specs = menu(on, ['equipe-add', 'equipe-lang'])
  const w = world(on)

  await start($)
  await w.clock.advance(100)
  expect([...specs.keys()]).toEqual(['equipe-panel', 'equipe-off', 'equipe-color', 'equipe-style', 'equipe-update'])
  expect((await run($, 'lang fr')).text).toBe(LOCALES.fr.langSet)
  await run($, 'panel')
  expect(w.opened.length).toBe(1)
})

test('les suggestions suivent /equipe, puis lang, et s’ajoutent aux autres', async ($: any, on: any) => {
  const theirs = { text: 'autre' }

  on('prompt.autocomplete', () => ({ suggestions: [theirs] }))
  world(on)

  /** Ce qui est proposé en plus, le curseur en fin de saisie. */
  const offered = async (text: string) => {
    const token = /\S*$/.exec(text)![0]
    const { suggestions } = await $.prompt.autocomplete({ text, cursor: text.length, token, start: text.length - token.length })

    expect(suggestions[0]).toEqual(theirs)

    return suggestions.slice(1).map((s: any) => s.text)
  }

  expect(await offered('/equipe a')).toEqual(['add '])
  expect(await offered('/equipe:equipe L')).toEqual(['lang '])
  expect(await offered('/equipe p')).toEqual(['panel'])
  expect(await offered('/equipe o')).toEqual(['off'])
  expect(await offered('/equipe c')).toEqual(['color '])
  expect(await offered('/equipe u')).toEqual(['update '])
  expect(await offered('/equipe update i')).toEqual(['install'])
  expect(await offered('/equipe maj o')).toEqual(['on', 'off'])
  expect(await offered('/equipe lang e')).toEqual(['en'])
  expect(await offered('/equipe lang f')).toEqual(['fr'])

  for (const text of ['/equipe z', '/equipe', '/equipe off', '/equipe add a', '/equipe lang fr', 'dis /equipe a', '/bars lang e', 'a']) {
    expect(await offered(text)).toEqual([])
  }
})

test('les autres agents gardent leur nom et le gris', () => {
  for (const name of ['Explore', 'general-purpose']) {
    expect(colorOf(name)).toBe('#8A8A8A')
  }

  expect(callText('en', describeCall('Agent', { subagent_type: MEMBER }))).toBe('Delegates to Traducteur technique')
  expect(callText('en', describeCall('Agent', {}))).toBe('Delegates to an agent')
})
