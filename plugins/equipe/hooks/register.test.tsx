import { expect, mock, test } from 'claude-code/testing'

import { curveSvg, keptCurve, level } from './curve'
import { colorOf, displayName } from './format'
import { LOCALES } from './locales'
import { EMPTY, append, begin, blank, callText, describeCall, finish, flatten, isOpen, modelName, patch, plain, setOpen, settle, suspend, sweep, timeline, track, visibleRows } from './team'
import { followKeys, isKey, keyNow } from './test-keys'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

// L'horloge du test en cours, posée par `engine`.
let clock: any
// Les commandes qui échouent.
let broken: Set<string>

// Les valeurs d'état imposées : un test n'a qu'un hook par événement.
let held: Record<string, object>

/** Attend que la file d'écriture soit vide : elle ne dépend que de l'horloge. */
const flush = () => clock.advance(250)

const mount = async ($: any, surface = 'desktop') => {
  await flush()

  return followKeys(await $.ui.mount({ ...PANE, surface }))
}

// `results` : ce que rend un Edit ou un Write, par chemin.
const engine = (on: any, list: any[] = [], results: Record<string, object> = {}, prompts: string[] = [], now = Date.now()) => {
  const opened: string[] = []

  clock = mock.clock(on, { now })
  broken = new Set(['boom'])
  // Ces tests lisent le panneau en français ; `lang.test.tsx` couvre l'anglais.
  held = { lang: { value: 'fr', version: 1 } }
  on('state.get', (_: any, e: any, next: any) => (held[e.key] ? { value: held[e.key] } : next(e)))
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
  on('agent.spawn', (_: any, e: any) => {
    prompts.push(e.prompt)

    return { model: 'claude-sonnet-5-6', agentId: `id-${e.description}` }
  })
  on('tool.call', (_: any, e: any) => (broken.has(e.command) ? { result: {}, isError: true } : { result: results[e.file_path] ?? {} }))

  return opened
}

const words = async (ui: any, scope: object = {}): Promise<string> =>
  (await ui.findAll({ type: 'Text', ...scope })).map((t: any) => t.text).join(' | ')

const launch = async ($: any) => {
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  const { agentId } = await $.agent.spawn({ prompt: 'x', description: 'Exporteur', subagentType: 'equipe:coder' })
  await $.turn.start({ text: 'x', turnId: 't2', agentId })

  return agentId as string
}

test('l’arbre range chaque agent sous celui qui l’a lancé', () => {
  const a = { ...blank('a', 0), name: 'equipe:coder' }
  const b = { ...blank('b', 0), name: 'equipe:scout', parentId: 'a' }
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
    const ui = await mount($, surface)
    const hasClient = surface === 'terminal' || surface === 'desktop'
    const card = await words(ui, hasClient ? { in: `card-${id}` } : {})
    const all = await words(ui, hasClient ? { in: 'journal' } : {})

    for (const w of ['Codeur', 'Sonnet 5.6', 'Exporteur', 'Terminé']) {
      expect(card).toContain(w)
    }
    expect(all).toContain('Lancé')
    expect(all).toContain('Erreur')
    if (hasClient) {
      expect(card).toContain('Trois fichiers modifiés')
      expect(await words(ui, { in: `link-${id}` })).toContain('délégué par Lead')
    }
    await ui.unmount()
  }
})

test('le lead attend ses agents et garde sa tâche à son réveil', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)
  await $.turn.complete({ answer: 'Délégué', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
  const ui = await mount($)
  const card = await words(ui, { in: 'card-lead' })

  expect(card).toContain('Attend Codeur')
  expect(card.includes('Terminé')).toBe(false)
  await ui.unmount()

  await $.turn.complete({ answer: 'Fait', durationMs: 1, isAborted: false, turnId: 't2', agentId: id, reason: 'answer' })
  await $.turn.start({ text: '<task-notification>fini</task-notification>', turnId: 't3' })
  const after = await mount($)

  expect(await words(after, { in: 'card-lead' })).toContain('Ajoute un export CSV')
  await after.unmount()
})

test('la tâche d’une commande est tirée de ses arguments', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: '<command-name>/equipe</command-name><command-args>corrige le tri</command-args>', turnId: 't1' })
  const ui = await mount($)
  const card = await words(ui, { in: 'card-lead' })

  expect(card).toContain('corrige le tri')
  expect(card.includes('command-')).toBe(false)
  await ui.unmount()
})

test('une fin normale sans enfant reste « Terminé »', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await $.turn.complete({ answer: 'Fait', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
  const ui = await mount($)

  expect(await words(ui, { in: 'card-lead' })).toContain('Terminé')
  await ui.unmount()
})

test('la carte vit, et se calme si on demande moins de mouvement', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)
  const ui = await mount($)

  await ui.advance(3000)
  expect(await words(ui, { in: `card-${id}` })).toContain('Attend le modèle')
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
  await $.command.run({ command: 'equipe:equipe', args: 'écris un test' })
  await flush()
  expect(opened).toEqual(['equipe'])
})

const USAGE = { model: 'claude-sonnet-5-6', input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 3000, cache_read_input_tokens: 900_000 }

/** Une équipe avec une horloge pilotée, un codeur fini et ses tokens comptés. */
const finished = async ($: any, on: any, reason = 'answer') => {
  engine(on)
  model(on, USAGE)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  await $.session.start({ cwd: '/tmp', surface: 'desktop', isInteractive: true })
  const id = await launch($)
  await drain(step($, { agentId: id }))
  await $.turn.complete({ answer: '**Fait**', durationMs: 1, isAborted: false, turnId: 't2', agentId: id, reason })
  await flush()

  return { clock, id }
}

test('un agent fini se replie après 5 s, et un clic le déplie', async ($: any, on: any) => {
  const { clock, id } = await finished($, on)
  const ui = await mount($)

  await clock.advance(2000)
  expect(await ui.find({ key: `card-${id}` })).toBeDefined()
  await clock.advance(4000)
  expect(await ui.find({ key: `card-${id}` })).toBe(undefined)
  expect(await ui.find({ key: `link-${id}` })).toBe(undefined)
  expect((await ui.find({ key: `line-${id}` }))?.text).toContain('Exporteur')
  await ui.press({ key: `line-${id}` })
  await flush()
  expect(await ui.find({ key: `card-${id}` })).toBeDefined()
  // Le choix de l'utilisateur tient, et le chevron le renverse.
  await ui.press({ key: `fold-${id}` })
  await flush()
  expect(await ui.find({ key: `card-${id}` })).toBe(undefined)
  await ui.unmount()
})

test('un échec reste déplié', async ($: any, on: any) => {
  const { clock, id } = await finished($, on, 'error')
  const ui = await mount($)

  await clock.advance(20_000)
  expect(await ui.find({ key: `card-${id}` })).toBeDefined()
  await ui.unmount()
})

test('les lignes repliées se dessinent sur chaque surface', async ($: any, on: any) => {
  const { clock, id } = await finished($, on)

  await clock.advance(6000)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await mount($, surface)
    const button = await ui.find({ key: `line-${id}` })

    // `text` : la ligne dessinée ; `label` : ce que VS Code et le mobile affichent.
    for (const w of ['Codeur', 'Exporteur', '6,0 k', '0 s']) {
      expect(button?.text).toContain(w)
    }
    for (const w of ['Codeur', 'Exporteur', '6,0 k tokens', '0 s']) {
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

const say = (tool: string, input: Record<string, unknown>) => callText('fr', describeCall(tool, input))

test('chaque rôle garde son nom français et sa couleur', () => {
  for (const [type, name, color] of [
    ['equipe:scout', 'Éclaireur', '#4E92DC'],
    ['equipe:researcher', 'Chercheur', '#2A9D8F'],
    ['equipe:coder', 'Codeur', '#E07A3F'],
    ['equipe:maker', 'Artisan', '#B58A1C'],
    ['equipe:writer', 'Plume', '#DB6A9B'],
    ['equipe:ghostwriter', 'Prête-plume', '#A9559F'],
    ['equipe:checker', 'Contrôleur', '#5E9A4B'],
    ['equipe:critic', 'Critique', '#CC4B4B'],
    ['lead', 'Lead', '#8B6FD0'],
    ['general-purpose', 'General-purpose', '#8A8A8A'],
    ['Explore', 'Explore', '#8A8A8A'],
  ] as const) {
    expect([displayName('fr', type), colorOf(type)]).toEqual([name, color])
  }

  expect(say('Agent', { subagent_type: 'equipe:checker' })).toBe('Délègue à Contrôleur')
})

test('les outils web se décrivent sans chemin ni paramètres', () => {
  expect(say('WebFetch', { url: 'https://docs.example.org:443/a/b?token=secret#c' })).toBe('Consulte docs.example.org')
  expect(say('WebFetch', { url: 'https://moi:mdp@example.org?q=1' })).toBe('Consulte example.org')
  expect(say('WebSearch', { query: 'norme ISO 216' })).toBe('Cherche sur le web : norme ISO 216')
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

  await clock.advance(5000)
  expect(ran.deny).toBe(undefined)
})

test('un nouvel appel ne change pas la courbe déjà passée', () => {
  const event = (at: number) => ({ at, weight: 1 })

  expect(level([event(1000), event(9000)], 5000, 1.5)).toBe(level([event(1000)], 5000, 1.5))
  expect(level([event(1000)], 5000, 1.5) > 0).toBe(true)
})

test('le niveau reste entre 0 et 1', () => {
  const calls = Array.from({ length: 100 }, () => ({ at: 0, weight: 8000 }))

  for (const at of [-1, 0, 1500, 60_000]) {
    const value = level(calls, at, 1500)

    expect(value >= 0 && value <= 1).toBe(true)
  }
})

test('la forme ne dépend pas de l’instant du dessin', () => {
  // Une réponse toutes les 2 s : la ligne n'a aucun palier.
  const flow = Array.from({ length: 60 }, (_, i) => ({ at: 940_010 + i * 2000, read: 4000, wrote: 700 }))

  // Les points d'une aire, rangés par instant absolu.
  const heights = (now: number, id: string) =>
    new Map(
      curveSvg({ recent: [995_010], flow }, now, '#000000')
        .match(new RegExp(`d="M([^"Z]+)" fill="url\\(#${id}\\)"`))![1]!
        .split('L')
        // Les deux bouts rejoignent l'origine, hors du cadre.
        .slice(1, -1)
        .map(point => point.split(',').map(Number))
        .map(([x, y]) => [Math.round((now + (x! - 600) * 100) / 500) * 500, y] as const),
    )

  for (const id of ['up', 'down']) {
    const first = heights(1_000_000, id)
    const second = heights(1_000_100, id)
    const shared = [...first.keys()].filter(at => second.has(at))

    expect(shared.length > 100).toBe(true)
    expect(shared.map(at => second.get(at))).toEqual(shared.map(at => first.get(at)))
  }
})

test('la courbe est sur le bureau, pas dans le terminal', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'ls' })

  for (const [surface, isDrawn] of [['desktop', true], ['terminal', false]] as const) {
    const ui = await mount($, surface)
    const svg = (await ui.findAll({ type: 'Svg' })).find((s: any) => s.props.width !== 14)

    expect(svg !== undefined).toBe(isDrawn)
    if (isDrawn) {
      expect(svg?.props.alt).toBe("Dernière minute : 1 appel d'outil")
    }
    await ui.unmount()
  }
})

const CHUNKS = [
  { kind: 'thinking', index: 0, text: 'hm' },
  { kind: 'text', index: 1, text: 'Voici' },
  { kind: 'tool', index: 2, id: 'u1', name: 'Bash' },
  { kind: 'input', index: 2, json: '{}' },
]

/** Le bas de la chaîne pour `turn.step` : les morceaux ci-dessus, puis le résultat. */
const model = (on: any, usage: object = { model: 'claude-opus-5-6', input_tokens: 2000, output_tokens: 4000, cache_creation_input_tokens: 10_000, cache_read_input_tokens: 60_000 }) =>
  on('turn.step', async function* (_: any, e: any) {
    yield* CHUNKS as any

    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'Voici',
      toolUses: [],
      stopReason: 'end_turn',
      usage,
    }
  })

const step = ($: any, extra: object = {}) => $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-6', messageCount: 1, ...extra })

const drain = async (stream: any, seen: any[] = []) => {
  for (;;) {
    const item = await stream.next()

    if (item.done) {
      return { seen, result: item.value }
    }

    seen.push(item.value)
  }
}

const cardWords = async ($: any, id = 'lead') => {
  const ui = await mount($)
  const card = await words(ui, { in: `card-${id}` })

  await ui.unmount()

  return card
}

// Quand un flux reste ouvert, chaque avance de l'horloge attend environ 2 s réelles : le délai est élargi.
const SLOW = { timeoutMs: 30_000 }

test('le flux passe intact et la carte suit sa phase et son effort', SLOW, async ($: any, on: any) => {
  engine(on)
  model(on)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })

  expect(await cardWords($)).toContain('Attend le modèle')
  const stream = step($, { effort: 'high' })
  const seen: any[] = []

  // La pensée reçue s'affiche en extrait.
  for (const phase of ['Pense : hm', 'Rédige', 'Prépare un appel']) {
    seen.push((await stream.next()).value)
    expect(await cardWords($)).toContain(phase)
  }

  const { result } = await drain(stream, seen)
  const card = await cardWords($)

  expect(seen).toEqual(CHUNKS)
  expect(result.answer).toBe('Voici')
  expect(card).toContain('Attend le modèle')
  expect(card).toContain('▮▮▮▮▮')

  const ui = await mount($)
  const bars = await ui.findAll({ type: 'Text', in: 'card-lead', text: /^▮$/ })

  // high : 3 barres sur 5 à la couleur du rôle.
  expect(bars.map((b: any) => b.props.color)).toEqual([...Array(3).fill(colorOf('lead')), ...Array(2).fill('promptBorder')])
  // 76 000 tokens sur 200 000.
  expect(await words(ui)).toContain('Contexte | 38 %')
  await ui.unmount()
})

test('un effort chiffré ou absent et une fenêtre inconnue ne s’affichent pas', async ($: any, on: any) => {
  engine(on)
  model(on)
  const id = await launch($)

  await drain(step($, { effort: 3, agentId: id }))
  const ui = await mount($)

  expect((await words(ui, { in: `card-${id}` })).includes('▮')).toBe(false)
  expect((await words(ui)).includes('Contexte')).toBe(false)
  await ui.unmount()
})

test('le contexte d’un sous-agent prend sa fenêtre et avertit à 80 %', async ($: any, on: any) => {
  engine(on, [{ id: 'id-Exporteur', contextWindowSize: 90_000, tokenCount: 0, taskStatus: 'running' }])
  model(on)
  const id = await launch($)

  await drain(step($, { agentId: id }))
  const ui = await mount($)

  expect(await words(ui)).toContain('84 %')
  expect((await ui.findAll({ type: 'Box' })).some((b: any) => b.props.width === '84%' && b.props.backgroundColor === 'warning')).toBe(true)
  await ui.unmount()
})

const member = (type: string) => ({ id: 'id-Exporteur', type, contextWindowSize: 1_000_000, tokenCount: 0, taskStatus: 'running' })

/** Tout le panneau : la barre est dessinée hors de la zone de la carte. */
const panelWords = async ($: any) => {
  const ui = await mount($)
  const text = await words(ui)

  await ui.unmount()

  return text
}

/** Le panneau après une réponse de 76 000 tokens du sous-agent. */
const afterStep = async ($: any, on: any) => {
  model(on)
  const id = await launch($)

  await drain(step($, { agentId: id }))

  return panelWords($)
}

test('la barre d’un sous-agent se mesure à la limite de son fichier', async ($: any, on: any) => {
  const read: string[] = []

  engine(on, [member('equipe:coder')])
  on('fs.read', (_: any, e: any) => {
    read.push(e.path)

    return { value: '---\nname: coder\nautoCompactWindow: 200000\n---\nTexte' }
  })
  const card = await afterStep($, on)

  expect(card).toContain('38 %')
  expect(card).toContain('76 k / 200 k tokens')
  expect(read.some(path => path.endsWith('/agents/coder.md'))).toBe(true)
})

test('sans limite dans son en-tête, un sous-agent se mesure à la fenêtre du modèle', async ($: any, on: any) => {
  engine(on, [member('equipe-sans-limite')])
  on('fs.read', () => ({ value: '---\nname: x\n---\nautoCompactWindow: 100000' }))
  const card = await afterStep($, on)

  expect(card).toContain('8 %')
  expect(card).toContain('76 k / 1 M tokens')
})

test('un fichier d’agent illisible laisse la fenêtre du modèle', async ($: any, on: any) => {
  engine(on, [member('equipe-illisible')])
  on('fs.read', () => ({ deny: 'ENOENT' }))

  expect(await afterStep($, on)).toContain('76 k / 1 M tokens')
})

test('la barre du lead se mesure à sa fenêtre de compaction', async ($: any, on: any) => {
  engine(on)
  model(on)
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 1_000_000, breakdown: { isAutoCompactEnabled: true, rawMaxTokens: 400_000 } }, rateLimits: [] },
  }))
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await drain(step($))
  const card = await panelWords($)

  expect(card).toContain('19 %')
  expect(card).toContain('76 k / 400 k tokens')
})

test('« Aucun signe » se tait tant que le flux est ouvert', SLOW, async ($: any, on: any) => {
  // Le dernier signe de vie date de plus de 90 s pour la carte.
  engine(on, [], {}, [], Date.now() - 200_000)
  model(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })

  expect(await cardWords($)).toContain('Aucun signe depuis')
  const stream = step($)

  for (const phase of ['Pense : hm', 'Rédige', 'Prépare un appel']) {
    await stream.next()
    const card = await cardWords($)

    expect(card).toContain(phase)
    expect(card.includes('Aucun signe')).toBe(false)
  }

  await drain(stream)
  expect(await cardWords($)).toContain('Aucun signe depuis')
})

test('une panne de l’état ne touche pas la réponse', async($: any, on: any) => {
  engine(on)
  model(on)
  on('state.set', () => {
    throw new Error('plein')
  })

  const { seen, result } = await drain(step($))

  expect(seen).toEqual(CHUNKS)
  expect(result.answer).toBe('Voici')
})

const plan = ($: any, input: object) => $.tool.call({ tool: 'mcp__ccd_turn__update_plan', ...input })

test('la liste de tâches suit les appels réussis de l’application', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await plan($, {
    items: [
      { content: 'Lire', status: 'in_progress' },
      { content: 'Coder', status: 'pending' },
      { content: 'Tester', status: 'pending' },
    ],
  })
  const state = async () => (await cardWords($)).split(' | ').filter(w => /^[☑☐] ./.test(w))

  expect(await state()).toEqual(['☐ Lire', '☐ Coder', '☐ Tester'])
  await plan($, { advance: true })
  expect(await state()).toEqual(['☑ Lire', '☐ Coder', '☐ Tester'])

  const weights = async () => {
    const ui = await mount($)
    const found = await ui.findAll({ type: 'Text', in: 'card-lead', text: /^(Lire|Coder|Tester)$/ })

    await ui.unmount()

    return found.map((t: any) => t.props.weight)
  }

  expect(await weights()).toEqual(['regular', 'semibold', 'regular'])
  // « Coder » redevient à faire, « Tester » passe en cours.
  await plan($, { done: [1], start: 3 })
  expect(await weights()).toEqual(['regular', 'regular', 'semibold'])
  await plan($, { advance: true, command: 'boom' })
  expect(await state()).toEqual(['☑ Lire', '☐ Coder', '☐ Tester'])
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', recap: 'x' })
  expect(await state()).toEqual(['☑ Lire', '☑ Coder', '☑ Tester'])
  await $.turn.start({ text: '<task-notification>fini</task-notification>', turnId: 't2' })
  expect((await state()).length).toBe(3)
  await $.turn.start({ text: 'Autre chose', turnId: 't3' })
  expect(await state()).toEqual([])
})

test('les fichiers modifiés et leurs lignes viennent des résultats réussis', async ($: any, on: any) => {
  const hunk = (lines: string[]) => [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines }]

  engine(on, [], {
    // Patch vide : `gitDiff` sert de repli.
    '/a': { filePath: '/a', gitDiff: { additions: 90, deletions: 20 }, structuredPatch: [] },
    // Les deux : le patch, qui ne décrit que cet appel, l'emporte.
    '/b': { filePath: '/b', gitDiff: { additions: 500, deletions: 500 }, structuredPatch: hunk([' x', '-y', '+z', '+w']) },
    '/c': { filePath: '/c', type: 'create', content: 'un\ndeux\ntrois\nquatre\n', structuredPatch: [] },
    '/d': { filePath: '/d', staged: true, structuredPatch: hunk(['+non']) },
    '/e': { filePath: '/e', type: 'update', structuredPatch: [], gitDiff: { additions: 7, deletions: 7 } },
  })
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  const footer = async () => {
    const ui = await mount($)
    const found = (await words(ui)).split(' | ').filter(w => /fichier|^[+−]\d+$/.test(w))

    await ui.unmount()

    return found
  }

  expect(await footer()).toEqual([])
  await $.tool.call({ tool: 'Edit', file_path: '/a', old_string: 'x', new_string: 'y' })
  expect(await footer()).toEqual(['1 fichier', '+90', '−20'])
  await $.tool.call({ tool: 'Edit', file_path: '/b', old_string: 'x', new_string: 'y' })
  await $.tool.call({ tool: 'Write', file_path: '/c', content: 'x' })
  await $.tool.call({ tool: 'Edit', file_path: '/d', old_string: 'x', new_string: 'y' })
  expect(await footer()).toEqual(['3 fichiers', '+96', '−21'])
  // Un Write qui ne change rien : `gitDiff` porte les changements d'avant, pas les siens.
  await $.tool.call({ tool: 'Write', file_path: '/e', content: 'x' })
  expect(await footer()).toEqual(['4 fichiers', '+96', '−21'])
})

test('le même échec répété alerte, et une réussite l’efface', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  const run = (command: string) => $.tool.call({ tool: 'Bash', command, description: 'Lance les tests' })

  await run('boom')
  expect((await cardWords($)).includes('Même échec')).toBe(false)
  await run('boom')
  expect(await cardWords($)).toContain('Même échec 2 fois : Lance les tests')
  // Une autre commande réussie, sous la même description, n'efface rien.
  await run('ok')
  expect(await cardWords($)).toContain('Même échec 2 fois')
  broken.delete('boom')
  await run('boom')
  expect((await cardWords($)).includes('Même échec')).toBe(false)
  broken.add('boom')
  await run('boom')
  await run('boom')
  await $.turn.start({ text: 'Essaie autrement', turnId: 't2' })
  expect((await cardWords($)).includes('Même échec')).toBe(false)
})

test('les périodes suivent le travail et l’attente, et la piste totalise 100', () => {
  let team = begin(EMPTY, 'lead', 0, 'demande')

  team = begin(team, 'lead', 500, '<task-notification>x</task-notification>')
  team = begin(team, 'a', 1000, 'x')
  expect(timeline(team.agents, 2000)?.end).toBe(null)
  team = suspend(team, 'lead', 3000)!
  team = suspend(team, 'lead', 3500)!
  team = finish(team, 'a', 7000, 'done', '')
  team = settle(team, 60_000)

  expect(team.agents[0]!.spans).toEqual([
    { from: 0, to: 3000, kind: 'running' },
    { from: 3000, to: 7000, kind: 'waiting' },
  ])
  const data = timeline(team.agents, 90_000)!

  expect([data.from, data.end, data.rows.map(r => r.name)]).toEqual([0, 7000, ['lead', 'agent']])
  for (const row of data.rows) {
    expect(Math.round(track(row.spans, data.from, data.end!).reduce((sum, p) => sum + p.width, 0))).toBe(100)
  }
  expect(track(data.rows[1]!.spans, 0, 7000).map(p => [Math.round(p.width), p.kind])).toEqual([
    [14, null],
    [86, 'running'],
  ])
  // Une période de 1 s sur 1 h reste, même infime.
  expect(track([{ from: 1000, to: 2000, kind: 'running' }], 0, 3_600_000).map(p => p.kind)).toEqual(['running', null])
  // Une nouvelle demande : les anciens agents sortent de la période, et sans eux pas de frise.
  expect(timeline(begin(team, 'lead', 100_000, 'suite').agents, 101_000)).toBe(null)
})

test('les largeurs de piste sont des entiers, quelles que soient les périodes', () => {
  // Générateur à graine fixe (Park-Miller) : les mêmes tirages à chaque fois.
  let seed = 42
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647
  let drawn = 0

  while (drawn < 5000) {
    const from = 1_700_000_000_000 + random() * 1000
    const to = from + 10 ** (random() * 8)
    let at = from - (to - from) * 0.1
    const spans = Array.from({ length: 1 + Math.floor(random() * 30) }, () => {
      // Des trous et des durées de toutes tailles, jusqu'à la fraction de milliseconde.
      const start = at + (random() < 0.3 ? 0 : (to - from) * 10 ** -(random() * 12))
      at = start + (to - from) * 10 ** -(random() * 12)

      return { from: start, to: at, kind: random() < 0.5 ? ('running' as const) : ('waiting' as const) }
    })
    const pieces = track(spans, from, to)

    drawn += spans.length
    expect(pieces.filter(p => !(Number.isInteger(p.width) && p.width >= 0 && p.width <= 100))).toEqual([])
    expect(pieces.filter(p => p.kind === null && p.width === 0)).toEqual([])
    // Chaque période visible reste, même de largeur nulle : elle prend au moins une case.
    expect(pieces.filter(p => p.kind !== null).length).toBe(spans.filter(s => s.to > from).length)
    expect(Math.abs(pieces.reduce((sum, p) => sum + p.width, 0) - 100) < 0.01).toBe(true)
  }

  const tiny = track([{ from: 1_800_000, to: 1_800_000.001, kind: 'running' }], 0, 3_600_000)

  expect(tiny).toEqual([
    { width: 50, kind: null },
    { width: 0, kind: 'running' },
    { width: 50, kind: null },
  ])
})

test('le terminal dessine une période d’une fraction de milliseconde', async ($: any, on: any) => {
  engine(on)
  const span = { from: 1000, to: 1000.001, kind: 'running' as const }
  const agents = [
    { ...blank('lead', 0), status: 'done' as const, endedAt: 3_600_000, spans: [{ from: 0, to: 3_600_000, kind: 'running' as const }] },
    { ...blank('a', 0), status: 'done' as const, endedAt: 3_600_000, spans: [span] },
  ]
  held.team = { value: { shape: 'team-7', value: { ...EMPTY, agents } }, version: 1 }
  const ui = await mount($, 'terminal')
  const boxes = await ui.findAll({ type: 'Box', in: 'timeline' })

  expect(boxes.some((b: any) => b.props.width === '0%' && b.props.minWidth === 1)).toBe(true)
  await ui.unmount()
})

test('la frise garde le lead et les 7 agents les plus récents', () => {
  let team = begin(EMPTY, 'lead', 0, 'demande')

  for (let i = 0; i < 10; i++) {
    team = begin(team, `a${i}`, 10 + i, 'x')
  }

  const data = timeline(team.agents, 100)!

  expect(data.rows.length).toBe(8)
  expect(data.rows[0]!.name).toBe('lead')
  expect(data.rows[1]!.spans[0]!.from).toBe(13)
})

test('la frise n’est dessinée qu’avec un sous-agent, au bureau et au terminal', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  const has = async (surface: string) => {
    const ui = await mount($, surface)
    const found = await ui.find({ key: 'timeline' })
    // Au bureau, les noms et les pistes sont dessinés par le panneau.
    const tracks = (await ui.findAll({ type: 'Svg' })).filter((s: any) => /^Frise de /.test(s.props.alt))
    const text = found ? `${await words(ui, { in: 'timeline' })} ${tracks.map((s: any) => s.props.alt).join(' ')}` : ''

    await ui.unmount()

    return text
  }

  expect(await has('desktop')).toBe('')
  const { agentId } = await $.agent.spawn({ prompt: 'x', description: 'Exporteur', subagentType: 'equipe:coder' })

  await $.turn.start({ text: 'x', turnId: 't2', agentId })
  for (const surface of ['desktop', 'terminal']) {
    const text = await has(surface)

    for (const w of ['Frise', 'Lead', 'Codeur']) {
      expect(text).toContain(w)
    }
  }
  expect(await has('vscode')).toBe('')
})

test('les derniers événements se rangent en quatre colonnes', async ($: any, on: any) => {
  engine(on)
  await launch($)
  await $.tool.call({ tool: 'Bash', command: 'boom' })
  const ui = await mount($)
  const columns = (await ui.findAll({ type: 'Box', in: 'journal' })).filter((b: any) => b.props.flexDirection === 'column' && (b.props.flexShrink === 0 || b.props.minWidth === 0))

  expect(columns.length).toBe(4)
  expect(columns[1]!.text).toContain('Codeur')
  expect(columns[2]!.text).toContain('Erreur')
  expect(columns[2]!.text).toContain('Lancé')
  expect(columns[3]!.text).toContain('par Lead · Exporteur')
  const by = await ui.find({ type: 'Text', in: 'journal', text: /^par Lead$/ })

  expect(by?.props.color).toBe(colorOf('lead'))
  await ui.unmount()
})

test('les noms d’affichage et les outils MCP se lisent bien', () => {
  expect(say('mcp__1a59c906-04da-521d-bda7-7f71b9f9e01c__create_doc', {})).toBe('create doc')
  expect(say('mcp__ccd_turn__update_plan', {})).toBe('ccd turn · update plan')
})

test('la courbe garde sa source tant que rien ne change, 10 s au plus', () => {
  const calls = (...recent: number[]) => ({ recent, flow: [] })
  const first = keptCurve('k', calls(1000), 2000, '#000000')

  expect(keptCurve('k', calls(1000), 11_000, '#000000')).toBe(first)
  expect(keptCurve('k', calls(1000), 12_000, '#000000') === first).toBe(false)
  const second = keptCurve('k', calls(1000, 12_500), 13_000, '#000000')

  expect(second === keptCurve('k', calls(1000), 13_100, '#000000')).toBe(false)
  // Une réponse mesurée change la source, sans nouvel appel.
  const third = keptCurve('k', calls(1000), 13_200, '#000000')

  expect(keptCurve('k', { recent: [1000], flow: [{ at: 13_000, read: 10, wrote: 10 }] }, 13_300, '#000000') === third).toBe(false)
})

test('plier ou déplier redessine la courbe', async ($: any, on: any) => {
  engine(on, [], {}, [], 1_000_000)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  const ui = await mount($)
  const source = async ()=> (await ui.findAll({ type: 'Svg' })).find((s: any) => /Dernière minute/.test(s.props.alt))?.props.source
  const first = await source()

  await clock.advance(2000)
  expect(await source()).toBe(first)
  await ui.press({ key: 'fold-lead' })
  await flush()
  await ui.press({ key: 'fold-lead' })
  await flush()
  expect((await source()) === first).toBe(false)
  await ui.unmount()
})

test('les boutons ont leur icône au bureau, du texte au terminal', async ($: any, on: any) => {
  const views: any[] = []

  engine(on)
  on('ui.view', (_: any, e: any) => {
    views.push(e)

    return { value: {} }
  })
  const id = await launch($)
  const desktop = await mount($)
  const icons = (await desktop.findAll({ type: 'Svg' })).filter((s: any) => s.props.width === 14)

  // Deux cartes (lead et codeur), chevron et lunettes chacune ; le balai du log, puis les paramètres.
  expect(icons.map((s: any) => s.props.alt)).toEqual(['Replier Lead', 'Lunettes', 'Replier Codeur', 'Lunettes', 'Vider le log', 'Paramètres'])
  expect((await desktop.find({ key: `view-${id}` }))?.props.label).toBe('Voir la conversation')
  await desktop.press({ key: `view-${id}` })
  expect(views.length).toBe(1)
  await desktop.press({ key: `fold-${id}` })
  await flush()
  expect(await desktop.find({ key: `card-${id}` })).toBe(undefined)
  await desktop.press({ key: `fold-${id}` })
  await desktop.unmount()

  const terminal = await mount($, 'terminal')

  expect(await terminal.find({ type: 'Svg' })).toBe(undefined)
  expect((await terminal.find({ key: `fold-${id}` }))?.text).toBe('⌃')
  await terminal.unmount()
})

const paneWords = async ($: any, scope: object = {}) => {
  const ui = await mount($)
  const found = await words(ui, scope)

  await ui.unmount()

  return found
}

test('les tokens de chaque réponse se cumulent, relus compris', async ($: any, on: any) => {
  engine(on)
  model(on)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  // Aucune réponse mesurée : rien sur les tokens.
  expect(await cardWords($)).toContain('1 appel')
  expect((await cardWords($)).includes('écrits')).toBe(false)

  await drain(step($))
  await drain(step($, { index: 1 }))
  const ui = await mount($)
  const card = (await words(ui, { in: 'card-lead' })).replace(/ \| /g, '')

  // Lus : 2 000 + 10 000 ; écrits : 4 000 ; relus : 60 000. Deux fois.
  for (const w of ['8,0 k écrits', '24 k lus', '120 k cache read']) {
    expect(card).toContain(w)
  }
  const arrows = await ui.findAll({ type: 'Text', in: 'card-lead', text: /^[↑↓]$/ })

  expect(arrows.map((a: any) => a.props.color)).toEqual([colorOf('lead'), '#8A8A8A'])
  const alt = (await ui.findAll({ type: 'Svg' })).find((s: any) => s.props.width !== 14)?.props.alt

  expect(alt).toBe("Dernière minute : 8,0 k tokens écrits, 24 k lus, 1 appel d'outil")
  await ui.unmount()
  // La répartition suit chaque réponse, sans le cache relu : 2 × 16 000.
  expect(await paneWords($)).toContain('Opus 32 k')
})

test('la courbe est en miroir, avec un trait par appel par-dessus', () => {
  const source = curveSvg({ recent: [990_000, 995_000], flow: [{ at: 995_000, read: 8000, wrote: 1500 }] }, 1_000_000, '#123456')
  const ys = (id: string) =>
    source
      .match(new RegExp(`d="M([^"]+)" fill="url\\(#${id}\\)"`))![1]!
      .split('L')
      .map(point => Number(point.split(',')[1]))

  expect(ys('up').every(y => y <= 24)).toBe(true)
  expect(ys('up').some(y => y < 24)).toBe(true)
  expect(ys('down').every(y => y >= 24)).toBe(true)
  expect(ys('down').some(y => y > 24)).toBe(true)
  expect(source).toContain('height="48"')
  expect(source).toContain('d="M500 19v10M550 19v10"')
  // Les traits viennent après les aires, donc par-dessus.
  expect(source.indexOf('19v10') > source.indexOf('url(#down)')).toBe(true)
})

test('les grands nombres passent en millions', () => {
  const { count } = LOCALES.fr

  expect(count(999)).toBe('999')
  expect(count(7100)).toBe('7,1 k')
  expect(count(999_600)).toBe('1,0 M')
  expect(count(13_500_000)).toBe('13,5 M')
})

test('l’état de la version précédente est ignoré', async ($: any, on: any) => {
  const old = { agents: [{ id: 'lead', name: 'lead', status: 'running' }], log: [], open: {}, spent: {} }

  engine(on)
  held.team = { value: { shape: 'team-3', value: old }, version: 1 }

  expect(await paneWords($)).toContain('Aucun agent pour le moment.')
})

test('un événement répété monte son compteur, même après un autre agent', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)
  const fail = (agentId?: string) => $.tool.call({ tool: 'Bash', command: 'boom', description: 'Modifie regex.tsx', ...(agentId ? { agentId } : {}) })

  await fail()
  expect((await paneWords($, { in: 'journal' })).includes('×')).toBe(false)
  await fail(id)
  await fail()
  await fail()
  const ui = await mount($)
  const counter = await ui.find({ type: 'Text', in: 'journal', text: /^×3$/ })
  const columns = (await ui.findAll({ type: 'Box', in: 'journal' })).filter((b: any) => b.props.flexDirection === 'column' && (b.props.flexShrink === 0 || b.props.minWidth === 0))

  expect(counter?.props.weight).toBe('semibold')
  // Lancé, l'erreur du codeur, puis celle du lead remontée en tête.
  expect((await ui.findAll({ type: 'Text', in: 'journal', text: /^Modifie regex\.tsx$/ })).filter((x: any) => x.props.dimColor).length).toBe(2)
  expect(columns[1]!.text.indexOf('Lead') < columns[1]!.text.indexOf('Codeur')).toBe(true)
  await ui.unmount()
})

test('le journal garde 1 000 lignes et coupe les textes à 120 caractères', () => {
  let entries: Parameters<typeof append>[0] = []

  for (let i = 0; i < 1005; i++) {
    entries = append(entries, { at: i, id: 'a', name: 'equipe:coder', kind: 'error', text: `${i} ${'x'.repeat(200)}` })
  }

  expect(entries.length).toBe(1000)
  expect(entries[0]!.at).toBe(5)
  expect(entries[999]!.text.length).toBe(120)
})

test('deux agents qui finissent en même temps laissent chacun leur ligne', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  const ids: string[] = []

  for (const description of ['Premier', 'Second']) {
    const { agentId } = await $.agent.spawn({ prompt: 'x', description, subagentType: 'equipe:coder' })

    await $.turn.start({ text: 'x', turnId: description, agentId })
    ids.push(agentId as string)
  }

  await Promise.all(ids.map(agentId => $.turn.complete({ answer: 'Fait', durationMs: 1, isAborted: false, turnId: agentId, agentId, reason: 'answer' })))
  const ui = await mount($)
  const kinds = (await ui.findAll({ type: 'Text', in: 'journal', text: /^Terminé$/ })).filter((t: any) => t.props.color === 'success')

  expect(kinds.length).toBe(2)
  await ui.unmount()
})

test('le journal se feuillette par pages de 100, et /clear le vide', async ($: any, on: any) => {
  engine(on)
  on('session.end', () => ({ sessionId: 's1' }))
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  const fail = (i: number) => $.tool.call({ tool: 'Bash', command: 'boom', description: `Essai ${i}.` })

  for (let i = 1; i <= 230; i++) {
    await fail(i)
  }

  const ui = await mount($)
  const text = async () => {
    await flush()

    return `${await words(ui)} ${await words(ui, { in: 'journal' })}`.replace(/ \| /g, '')
  }

  expect(await text()).toContain('1-100 sur 230')
  expect(await text()).toContain('Essai 230.')
  expect((await text()).includes('Essai 130.')).toBe(false)
  expect(await ui.find({ key: 'newer' })).toBe(undefined)
  // La première page suit les nouveaux événements.
  await fail(231)
  expect(await text()).toContain('Essai 231.')
  await ui.press({ key: 'older' })
  expect(await text()).toContain('101-200 sur 231')
  expect(await text()).toContain('Essai 131.')
  await ui.press({ key: 'older' })
  expect(await text()).toContain('201-231 sur 231')
  expect(await ui.find({ key: 'older' })).toBe(undefined)
  await ui.press({ key: 'newer' })
  expect(await text()).toContain('101-200 sur 231')
  await ui.unmount()

  await $.session.end({ reason: 'clear' })
  await $.turn.start({ text: 'Autre chose', turnId: 't2' })
  expect(await paneWords($)).toContain('Rien pour l’instant.')
})

test('un panneau plein reste loin de la limite de taille', async ($: any, on: any) => {
  const now = 1_000_000_000
  // Très chargé : neuf agents au travail, 60 appels et 30 réponses chacun sur la minute.
  const agent = (i: number) => ({
    ...blank(i === 0 ? 'lead' : `agent-${i}`, now - 600_000),
    name: i === 0 ? 'lead' : 'equipe:checker',
    model: 'claude-sonnet-5-6',
    task: 't'.repeat(200),
    toolCalls: 900,
    lastAt: now,
    effort: 'high',
    context: { tokens: 150_000, window: 200_000 },
    recent: Array.from({ length: 60 }, (_, k) => now - k * 1000),
    flow: Array.from({ length: 30 }, (_, k) => ({ at: now - k * 2000, read: 1000 + ((k * 733) % 9000), wrote: 100 + ((k * 377) % 2000) })),
    read: 12_000_000,
    wrote: 900_000,
    reread: 80_000_000,
    // Le lead alterne souvent entre travail et attente ; un sous-agent, rarement.
    spans: Array.from({ length: i === 0 ? 30 : 3 }, (_, k) => ({ from: now - 60_000 + k * 2000, to: now - 59_000 + k * 2000, kind: 'running' as const })),
    tasks: Array.from({ length: i === 0 ? 8 : 0 }, () => ({ content: 'c'.repeat(60), status: 'pending' as const })),
    files: Array.from({ length: 100 }, (_, k) => `${k}abcdef`),
    failures: Array.from({ length: 20 }, (_, k) => ({ key: `Bash\n${k}`, what: { kind: 'web' as const, arg: 'l'.repeat(100) }, count: 3 })),
  })
  const team = { ...EMPTY, agents: Array.from({ length: 9 }, (_, i) => agent(i)), spent: { Opus: 5000, Sonnet: 9000 } }
  const entries = Array.from({ length: 1000 }, (_, i) => ({ at: now - i, id: 'a', name: 'equipe:checker', kind: 'spawn' as const, text: 'x'.repeat(120), by: 'lead', times: 999 }))
  engine(on, [], {}, [], now)
  held.team = { value: { shape: 'team-7', value: team }, version: 1 }
  held.log = { value: { shape: 'log-2', value: entries }, version: 1 }
  const ui = await mount($)
  const size = JSON.stringify(await ui.drawn()).length
  const curves = (await ui.findAll({ type: 'Svg' })).filter((s: any) => s.props.height === 48)

  // Le journal se dessine à part, sous sa propre limite de 100 000.
  const drawnJournal = JSON.stringify(await ui.drawn({ in: 'journal' })).length

  expect(size).toBeLessThan(90_000)
  expect(drawnJournal).toBeLessThan(100_000)
  expect(curves.length >= 5).toBe(true)
  await ui.unmount()

  // Sans Client, tout est dans le panneau : 50 lignes par page.
  const phone = await mount($, 'mobile')

  expect(JSON.stringify(await phone.drawn()).length).toBeLessThan(90_000)
  expect(await words(phone)).toContain('1000')
  await phone.unmount()
})

const STYLE = '/chemin/vers/mon-style'
const spawnAs = ($: any, subagentType: string) => $.agent.spawn({ prompt: 'Écris.', description: subagentType, subagentType })

test('les rôles qui écrivent reçoivent le dossier de style, les autres non', async ($: any, on: any) => {
  const prompts: string[] = []

  mock.env(on, { EQUIPE_STYLE: STYLE })
  engine(on, [], {}, prompts)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  for (const type of ['equipe:writer', 'equipe:ghostwriter', 'equipe:coder']) {
    await spawnAs($, type)
  }

  const styled = `Écris.\n\nUser's writing style folder: ${STYLE}`

  expect(prompts).toEqual([styled, styled, 'Écris.'])
  // Le chemin ne paraît pas dans le panneau, même si l'agent démarre avec ce texte.
  await $.turn.start({ text: styled, turnId: 't2', agentId: 'id-inconnu' })
  expect((await paneWords($)).includes('mon-style')).toBe(false)
})

test('sans dossier de style le prompt ne change pas', async ($: any, on: any) => {
  const prompts: string[] = []

  mock.env(on, { EQUIPE_STYLE: '' })
  engine(on, [], {}, prompts)
  await spawnAs($, 'equipe:writer')

  expect(prompts).toEqual(['Écris.'])
})

test('une panne de la lecture du dossier n’empêche pas le lancement', async ($: any, on: any) => {
  const prompts: string[] = []

  on('env.get', () => {
    throw new Error('interdit')
  })
  engine(on, [], {}, prompts)
  const started = await spawnAs($, 'equipe:ghostwriter')

  expect(started.agentId).toBe('id-equipe:ghostwriter')
  expect(prompts).toEqual(['Écris.'])
})

test('le prête-plume a son nom', async ($: any, on: any) => {
  engine(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  const { agentId } = await spawnAs($, 'equipe:ghostwriter')

  expect(await cardWords($, agentId)).toContain('Prête-plume')
})

// ---------- la page principale : chevron, balai, log, bulle ----------

/** Toutes les boîtes du dessin qui ont le bouton `key` pour enfant direct, avec leurs parents. */
const around = (node: any, key: string, parents: any[] = []): any[] | null => {
  for (const child of node?.children ?? []) {
    if (child?.type === 'Button' && isKey(child.props?.key, key)) {
      return [...parents, node]
    }

    const found = around(child, key, [...parents, node])

    if (found) {
      return found
    }
  }

  return null
}

test('le chevron est au même endroit, replié comme ouvert, et le balai seulement sur un agent terminé', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)

  for (const [surface, inset] of [['desktop', 1], ['terminal', 2]] as const) {
    const ui = await mount($, surface)
    const open = around(await ui.drawn(), `fold-${id}`)!.at(-1)

    // Ouvert : posé en haut à droite de la carte.
    expect([open.props.position, open.props.top, open.props.right]).toEqual(['absolute', 0, 0])
    // Ni le lead ni un agent actif n'ont de balai.
    expect(await ui.find({ key: 'sweep-lead' })).toBe(undefined)
    expect(await ui.find({ key: `sweep-${id}` })).toBe(undefined)
    await ui.press({ key: `fold-${id}` })
    await flush()
    const [row, controls] = around(await ui.drawn(), `fold-${id}`)!.slice(-2)

    // Replié : en bout de ligne, avec le retrait du cadre.
    expect([row.props.paddingX, row.children.at(-1)]).toEqual([inset, controls])
    expect(controls.children.filter(Boolean).at(-1).props.key).toBe(await keyNow(ui, `fold-${id}`))
    await ui.press({ key: `fold-${id}` })
    await flush()
    await ui.unmount()
  }
})

test('le balai retire un agent terminé sans toucher aux comptes, et il revient s’il repart', async ($: any, on: any) => {
  const { clock, id } = await finished($, on)

  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't3' })
  const ui = await mount($)
  const before = await words(ui)

  expect((await ui.find({ key: `sweep-${id}` }))?.props.label).toBe('Retirer Codeur de la liste')
  expect(await ui.find({ key: 'sweep-lead' })).toBe(undefined)
  await ui.press({ key: `sweep-${id}` })
  await flush()

  for (const key of [`card-${id}`, `fold-${id}`, `line-${id}`, `sweep-${id}`]) {
    expect(await ui.find({ key })).toBe(undefined)
  }

  for (const total of ['Sonnet 6,0 k', '1 fini']) {
    expect(before).toContain(total)
    expect(await words(ui)).toContain(total)
  }

  await $.turn.start({ text: 'encore', turnId: 't4', agentId: id })
  await clock.advance(250)
  expect(await ui.find({ key: `card-${id}` })).toBeDefined()
  await ui.unmount()
})

test('retirer un agent garde ses enfants affichés', () => {
  const done = (id: string, parentId: string) => ({ ...blank(id, 0), parentId, status: 'done' as const, endedAt: 0 })
  const team = sweep({ ...EMPTY, agents: [blank('lead', 0), done('a', 'lead'), { ...blank('b', 0), parentId: 'a' }] }, ['lead', 'a', 'b'])

  // Le lead et un actif ne se balaient pas.
  expect(team.agents.map(a => a.isSwept === true)).toEqual([false, true, false])
  expect(visibleRows({ ...team, agents: team.agents.filter(a => !a.isSwept) }, 100_000).map(r => r.agent.id)).toEqual(['lead', 'b'])
})

test('le balai du log vide l’affichage sans détruire, et tout se réaffiche', async ($: any, on: any) => {
  engine(on)
  await launch($)
  const ui = await mount($)
  const log = () => words(ui, { in: 'journal' })

  expect(await words(ui)).toContain('Log')
  expect((await log())).toContain('Lancé')
  expect(await ui.find({ key: 'log-restore' })).toBe(undefined)
  await clock.advance(10)
  await ui.press({ key: 'log-clear' })
  await flush()
  expect(await ui.find({ key: 'journal' })).toBe(undefined)
  expect(await ui.find({ key: 'log-clear' })).toBe(undefined)
  expect((await ui.find({ key: 'log-restore' }))?.text).toContain('Réafficher (1)')
  await $.tool.call({ tool: 'Bash', command: 'boom' })
  await flush()
  expect((await log())).toContain('Erreur')
  expect((await log()).includes('Lancé')).toBe(false)
  await ui.press({ key: 'log-restore' })
  await flush()
  expect((await log())).toContain('Lancé')
  expect((await log())).toContain('Erreur')
  await ui.unmount()
})

test('un clic renouvelle la clé du seul bouton cliqué : carte, balai, log, paramètres, liste', async ($: any, on: any) => {
  const { id } = await finished($, on)

  await flush()
  // Sans `followKeys` : les clés telles que le panneau les dessine.
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const keys = async (): Promise<string[]> => (await ui.findAll({ type: 'Button' })).map((b: any) => String(b.key ?? b.props.key))
  const before = await keys()

  expect(before.filter(k => k.includes('~'))).toEqual([])
  expect(await keys()).toEqual(before)

  // La carte : son chevron, qui la replie en une ligne de la liste.
  await ui.press({ key: `fold-${id}` })
  await flush()
  expect(await keys()).toContain(`fold-${id}~1`)
  expect((await keys()).filter(k => k.includes('~'))).toEqual([`fold-${id}~1`])
  expect(await keys()).toContain(`sweep-${id}`)

  // La liste : la ligne repliée disparaît, la carte revient avec le même chevron qu’au dernier clic.
  await ui.press({ key: `line-${id}` })
  await flush()
  expect(await keys()).toContain(`fold-${id}~1`)
  await ui.press({ key: `fold-${id}~1` })
  await flush()
  expect(await keys()).toContain(`fold-${id}~3`)
  expect(await keys()).toContain(`line-${id}~2`)

  // Le balai du log, puis « Réafficher ».
  await clock.advance(10)
  await ui.press({ key: 'log-clear' })
  await flush()
  await ui.press({ key: 'log-restore' })
  await flush()
  expect(await keys()).toContain('log-clear~4')

  // Le balai d’un agent : le bouton s’en va avec lui.
  await ui.press({ key: `sweep-${id}` })
  await flush()
  expect((await keys()).some(k => k.startsWith(`sweep-${id}`))).toBe(false)

  // Les paramètres : ouvrir puis fermer.
  await ui.press({ key: 'settings-open' })
  await flush()
  await ui.press({ key: 'settings-close' })
  await flush()
  expect(await keys()).toContain('settings-open~7')
  expect(await keys()).toContain('log-clear~4')
  await ui.unmount()
})

test('la pensée reçue : une ligne bornée, peu d’écritures, jamais dans le log', SLOW,async ($: any, on: any) => {
  const writes: any[] = []

  engine(on)
  on('state.set', (_: any, e: any, next: any) => {
    writes.push(e)

    return next(e)
  })
  const thinking = Array.from({ length: 200 }, (_, i) => ({ kind: 'thinking', index: 0, text: i === 0 ? 'SECRET **début** de la réflexion\n' : 'mot '.repeat(20) }))

  on('turn.step', async function* (_: any, e: any) {
    yield* thinking as any

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn' }
  })
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await flush()
  writes.length = 0
  const { seen } = await drain(step($))

  expect(seen).toEqual(thinking)
  const card = await cardWords($)
  const line = card.split(' | ').find(w => w.startsWith('Pense : '))!

  expect(line.length).toBeLessThan(90)
  expect(line.includes('\n')).toBe(false)
  const held = JSON.stringify(writes)

  // 200 morceaux d'un coup : une poignée d'écritures, et rien au journal.
  expect(writes.filter(w => w.key === 'team').length).toBeLessThan(6)
  expect(writes.filter(w => w.key === 'log').length).toBe(0)
  expect(held.length).toBeLessThan(20_000)
})

test('la bulle garde sa hauteur dès la première étape, puis les dernières étapes une fois fini', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)
  const rows = async () => {
    const ui = await mount($)
    const found = (await ui.findAll({ type: 'Text', in: `card-${id}`, text: /^[›· ]$/ })).map((t: any) => t.text)

    await ui.unmount()

    return found
  }

  expect(await rows()).toEqual(['›'])

  for (const command of ['un', 'deux', 'trois', 'quatre']) {
    await $.tool.call({ tool: 'Bash', command, agentId: id })
    expect((await rows()).length).toBe(3)
  }

  await $.turn.complete({ answer: 'Fait', durationMs: 1, isAborted: false, turnId: 't2', agentId: id, reason: 'answer' })
  expect(await rows()).toEqual(['·', '·', '·'])
  expect(await cardWords($, id)).toContain('Fait')
})

test('tout replier ferme les cartes d’un coup ; un agent lancé ensuite s’ouvre', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await mount($, surface)

    expect((await ui.find({ key: 'fold-all' }))?.props.label).toBe('Tout replier')
    await ui.press({ key: 'fold-all' })
    await flush()

    for (const agent of ['lead', id]) {
      expect(await ui.find({ key: `card-${agent}` })).toBe(undefined)
      expect((await ui.find({ key: `line-${agent}` })) === undefined).toBe(false)
    }

    // Plus rien d'ouvert : le bouton s'en va, et la carte se rouvre par son chevron.
    expect(await ui.find({ key: 'fold-all' })).toBe(undefined)
    await ui.press({ key: `fold-${id}` })
    await flush()
    expect((await ui.find({ key: `card-${id}` })) === undefined).toBe(false)
    await ui.unmount()
  }

  const { agentId } = await spawnAs($, 'equipe:ghostwriter')
  await $.turn.start({ text: 'x', turnId: 't9', agentId })
  await flush()
  const ui = await mount($)

  expect((await ui.find({ key: `card-${agentId}` })) === undefined).toBe(false)
  expect(await ui.find({ key: 'card-lead' })).toBe(undefined)
  await ui.unmount()
})

test('le garde-fou de défilement est branché : la remontée juste après un appui rend la position', async ($: any, on: any) => {
  engine(on)
  let got: number | undefined
  on('ui.scroll', (_: any, e: any) => {
    got = e.offset

    return {}
  })
  const ui = await mount($)
  await ui.press({ key: 'settings-open' })
  // Sans descente avant, seule la règle du clic peut jouer ; la position d'avant est `offset - by`.
  // 30 ms réelles : le garde-fou lit `Date.now`, et l'environnement de test n'a pas `setTimeout` dans ses types.
  const later = Date.now() + 30
  while (Date.now() < later) {}
  await $.ui.scroll({ component: 'Pane', requestId: 'equipe', offset: 0, by: -6, bodyRows: 10, contentRows: 40, origin: { kind: 'person' } })

  expect(got).toBe(6)
  await ui.unmount()
})

test('au bureau, les boutons du haut et des lignes entourent une boîte, donc sans cadre', async ($: any, on: any) => {
  engine(on)
  const id = await launch($)
  const ui = await mount($)

  for (const key of [`fold-${id}`, 'fold-all', 'log-clear']) {
    // Le log n'a son balai qu'avec un événement.
    if (key === 'log-clear' && !(await ui.find({ key }))) {
      continue
    }

    const button = around(await ui.drawn(), key)!.at(-1).children.find((c: any) => c?.type === 'Button' && isKey(c.props.key, key))

    expect(button.props.plain).toBe(true)
    expect([button.children ?? button.props.children].flat()[0].type).toBe('Box')
  }

  expect((await ui.find({ type: 'Text', text: /au travail/ }))?.props.wrap).toBe('truncate-end')
  await ui.unmount()
})
