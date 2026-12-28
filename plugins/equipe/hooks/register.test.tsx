import { expect, mock, test } from 'claude-code/testing'

import { colorOf } from './format'
import { EMPTY, begin, blank, byModel, charge, describeCall, finish, flatten, isOpen, modelName, patch, plain, setOpen, shortName, shownTokens, visibleRows } from './team'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const engine = (on: any, list: any[] = []) => {
  const opened: string[] = []

  on('command.register', () => ({ value: { command: 'equipe-panneau' } }))
  on('ui.open', (_: any, e: any) => {
    opened.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('agent.list', () => ({ value: list }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('command.run', () => ({ text: 'ok' }))
  on('agent.spawn', (_: any, e: any) => ({ model: 'claude-sonnet-5-6', agentId: `id-${e.description}` }))
  on('tool.call', (_: any, e: any) => (e.command === 'boom' ? { result: {}, isError: true } : { result: {} }))

  return opened
}

const words = async (ui: any, scope: object = {}): Promise<string> =>
  (await ui.findAll({ type: 'Text', ...scope })).map((t: any) => t.text).join(' | ')

const launch = async ($: any) => {
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  const { agentId } = await $.agent.spawn({ prompt: 'x', description: 'Exporteur', subagentType: 'equipe:codeur' })
  await $.turn.start({ text: 'x', turnId: 't2', agentId })

  return agentId as string
}

test('l’arbre range chaque agent sous celui qui l’a lancé', () => {
  const a = { ...blank('a', 0), name: 'codeur' }
  const b = { ...blank('b', 0), name: 'éclaireur', parentId: 'a' }
  const orphan = { ...blank('c', 0), parentId: 'disparu' }

  expect(flatten([b, a, blank('lead', 0), orphan]).map(r => [r.agent.id, r.depth])).toEqual([
    ['lead', 0],
    ['a', 1],
    ['b', 2],
    ['c', 1],
  ])
  expect(modelName('claude-opus-5-6')).toBe('Opus 5.6')
  expect(modelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(modelName(null)).toBe(null)
})

test('un agent lancé puis terminé, sur chaque surface', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)
  await $.tool.call({ tool: 'Bash', command: 'boom' })
  await $.turn.complete({ answer: 'Trois fichiers modifiés', durationMs: 1, isAborted: false, turnId: 't2', agentId: id, reason: 'answer' })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const hasClient = surface === 'terminal' || surface === 'desktop'
    const card = await words(ui, hasClient ? { in: `card-${id}` } : {})
    const all = await words(ui)

    for (const w of ['codeur', 'Sonnet 5.6', 'Exporteur', 'Terminé']) {
      expect(card).toContain(w)
    }
    expect(all).toContain('lancé')
    expect(all).toContain('erreur')
    if (hasClient) {
      expect(card).toContain('Trois fichiers modifiés')
      expect(await words(ui, { in: `link-${id}` })).toContain('délégué par lead')
    }
    await ui.unmount()
  }
})

test('le lead attend ses agents et garde sa tâche à son réveil', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)
  await $.turn.complete({ answer: 'Délégué', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const card = await words(ui, { in: 'card-lead' })

  expect(card).toContain('Attend codeur')
  expect(card.includes('Terminé')).toBe(false)
  await ui.unmount()

  await $.turn.complete({ answer: 'Fait', durationMs: 1, isAborted: false, turnId: 't2', agentId: id, reason: 'answer' })
  await $.turn.start({ text: '<task-notification>fini</task-notification>', turnId: 't3' })
  const after = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await words(after, { in: 'card-lead' })).toContain('Ajoute un export CSV')
  await after.unmount()
})

test('la tâche d’une commande est tirée de ses arguments', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: '<command-name>/equipe</command-name><command-args>corrige le tri</command-args>', turnId: 't1' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const card = await words(ui, { in: 'card-lead' })

  expect(card).toContain('corrige le tri')
  expect(card.includes('command-')).toBe(false)
  await ui.unmount()
})

test('une fin normale sans enfant reste « Terminé »', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await $.turn.complete({ answer: 'Fait', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(await words(ui, { in: 'card-lead' })).toContain('Terminé')
  await ui.unmount()
})

test('la carte vit, et se calme si on demande moins de mouvement', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.advance(3000)
  expect(await words(ui, { in: `card-${id}` })).toContain('Réfléchit ou rédige')
  expect(await words(ui)).toContain('1 sous-agent au travail')
  await ui.setMotionReduced(true)
  await ui.advance(2000)
  expect((await words(ui, { in: `link-${id}` })).includes('●')).toBe(false)
  await ui.unmount()
})

test('le skill ouvre le panneau, pas son arrêt', async ($: any, on: any) => {
  const opened = engine(on)

  await $.command.run({ command: 'equipe:equipe', args: 'off' })
  expect(opened.length).toBe(0)
  await $.command.run({ command: 'equipe:equipe', args: 'ajoute un test' })
  expect(opened).toEqual(['equipe'])
})

const USAGE = { model: 'claude-sonnet-5-6', input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 3000, cache_read_input_tokens: 900_000 }

/** Une équipe avec une horloge pilotée, un codeur fini et ses tokens comptés. */
const finished = async ($: any, on: any, reason = 'answer') => {
  const clock = mock.clock(on, { now: Date.now() })

  engine(on)
  await $.session.start({ cwd: '/tmp', surface: 'desktop', isInteractive: true })
  const id = await launch($)
  await $.turn.complete({ answer: '**Fait**', durationMs: 1, isAborted: false, turnId: 't2', agentId: id, reason, usage: USAGE })

  return { clock, id }
}

test('un agent fini se replie après 5 s, et un clic le déplie', async ($: any, on: any) => {
  const { clock, id } = await finished($, on)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await clock.advance(2000)
  expect(await ui.find({ key: `card-${id}` })).toBeDefined()
  await clock.advance(4000)
  expect(await ui.find({ key: `card-${id}` })).toBe(undefined)
  expect(await ui.find({ key: `link-${id}` })).toBe(undefined)
  expect((await ui.find({ key: `fold-${id}` }))?.text).toContain('Exporteur')
  await ui.press({ key: `fold-${id}` })
  expect(await ui.find({ key: `card-${id}` })).toBeDefined()
  // Le choix de l'utilisateur tient, et « Replier » le renverse.
  await ui.press({ key: `fold-${id}` })
  expect(await ui.find({ key: `card-${id}` })).toBe(undefined)
  await ui.unmount()
})

test('un échec reste déplié', async ($: any, on: any) => {
  const { clock, id } = await finished($, on, 'error')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await clock.advance(20_000)
  expect(await ui.find({ key: `card-${id}` })).toBeDefined()
  await ui.unmount()
})

test('les lignes repliées se dessinent sur chaque surface', async ($: any, on: any) => {
  const { clock, id } = await finished($, on)

  await clock.advance(6000)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const button = await ui.find({ key: `fold-${id}` })

    // `text` : la ligne dessinée ; `label` : ce que VS Code et le mobile affichent.
    for (const w of ['codeur', 'Exporteur', '6,0 k', '0 s']) {
      expect(button?.text).toContain(w)
    }
    for (const w of ['codeur', 'Exporteur', '6,0 k tokens', '0 s']) {
      expect(button?.props.label).toContain(w)
    }
    expect(await words(ui)).toContain('Sonnet 6,0 k')
    await ui.unmount()
  }
})

test('un agent actif ou en échec n’est jamais caché sous un parent replié', () => {
  const done = (id: string, parentId: string) => ({ ...blank(id, 0), parentId, status: 'done' as const, endedAt: 0 })
  const team = { ...EMPTY, agents: [blank('lead', 0), done('a', 'lead'), { ...blank('b', 0), parentId: 'a' }] }
  const quiet = { ...EMPTY, agents: [blank('lead', 0), done('a', 'lead'), done('b', 'a')] }

  expect(visibleRows(team, 10_000).map(r => [r.agent.id, r.isOpen, r.hidden])).toEqual([
    ['lead', true, 0],
    ['a', false, 0],
    ['b', true, 0],
  ])
  expect(visibleRows(quiet, 10_000).map(r => [r.agent.id, r.hidden])).toEqual([
    ['lead', 0],
    ['a', 1],
  ])
  const failed = { ...quiet, agents: [blank('lead', 0), done('a', 'lead'), { ...done('b', 'a'), status: 'failed' as const }] }

  expect(visibleRows(failed, 10_000).map(r => [r.agent.id, r.isOpen, r.hidden])).toEqual([
    ['lead', true, 0],
    ['a', false, 0],
    ['b', true, 0],
  ])
  // Le lead replié ne cache personne.
  expect(visibleRows(setOpen(quiet, 'lead', false), 10_000).length).toBe(2)
})

test('un agent qui repart oublie le choix de l’utilisateur', () => {
  const team = setOpen(finish(patch(EMPTY, 'a', 0, a => a), 'a', 0, 'done', ''), 'a', true)

  expect(isOpen(team, team.agents[0]!, 60_000)).toBe(true)
  expect(begin(team, 'a', 60_000, 'encore').open).toEqual({})
})

test('byModel additionne lead et sous-agents, sans doublon ni cache relu', () => {
  let team = charge(EMPTY, 'lead', 0, { ...USAGE, model: 'claude-opus-5-6' })

  team = charge(team, 'a', 0, USAGE)
  // Actif : seul ce qui dépasse les tours finis s'ajoute.
  team = patch(team, 'a', 0, a => ({ ...a, model: 'claude-sonnet-5-6', tokens: 8000 }))
  expect(byModel(team)).toEqual({ Opus: 6000, Sonnet: 8000 })
  // Fini : sa part en cours disparaît, et l'agent retiré de la liste reste compté.
  expect(byModel(finish(team, 'a', 0, 'done', ''))).toEqual({ Opus: 6000, Sonnet: 6000 })
  expect(byModel({ ...team, agents: [] })).toEqual({ Opus: 6000, Sonnet: 6000 })
})

test('un agent fini affiche la mesure comptée, pas l’estimation', () => {
  const agent = { ...blank('a', 0), used: 40_000, tokens: 43_000 }

  expect(shownTokens(agent)).toBe(43_000)
  expect(shownTokens({ ...agent, status: 'done' })).toBe(40_000)
  expect(shownTokens({ ...agent, status: 'done', used: 0 })).toBe(43_000)
})

test('les noms accentués gardent leur couleur', () => {
  expect(shortName('equipe:eclaireur')).toBe('éclaireur')
  expect(shortName('equipe:controleur')).toBe('contrôleur')
  expect(shortName('equipe:codeur')).toBe('codeur')
  expect(colorOf(shortName('equipe:eclaireur'))).toBe('#6A9BCC')
  expect(colorOf(shortName('equipe:controleur'))).toBe('#788C5D')
  expect(describeCall('Agent', { subagent_type: 'equipe:controleur' })).toBe('Délègue à contrôleur')
})

test('les outils web se décrivent sans chemin ni paramètres', () => {
  expect(describeCall('WebFetch', { url: 'https://docs.example.org:443/a/b?token=secret#c' })).toBe('Consulte docs.example.org')
  expect(describeCall('WebFetch', { url: 'https://moi:mdp@example.org?q=1' })).toBe('Consulte example.org')
  expect(describeCall('WebSearch', { query: 'norme ISO 216' })).toBe('Cherche sur le web : norme ISO 216')
})

test('plain retire le Markdown', () => {
  const report = '## Bilan\n\n**État** : terminé, `__init__.py` et *tout*.\n\n```ts\nconst a = 1\n```\n- [doc](http://x) pour *.ts'

  expect(plain(report)).toBe('Bilan\nÉtat : terminé, __init__.py et tout.\nconst a = 1\n- doc pour *.ts')
})

test('une panne de l’état ne bloque pas un outil', async ($: any, on: any) => {
  engine(on)
  on('state.set', () => {
    throw new Error('plein')
  })

  const ran = await $.tool.call({ tool: 'Bash', command: 'ls' })

  expect(ran.deny).toBe(undefined)
})
