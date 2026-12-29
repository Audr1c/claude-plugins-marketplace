// Le panneau observe sans retenir : la file d'écriture, les relevés, les tokens, la frise et la vie privée.
import { expect, mock, test } from 'claude-code/testing'

import { keepCurves, keptCurve } from './curve'
import { EMPTY, begin, blank, callEnds, callStarts, callText, describeCall, finish, foldAll, patch, timeline, visibleRows } from './team'
import { trackSvg } from './tracks'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

// Proche de l'heure réelle : les modules `Client` lisent `Date.now`.
const NOW = Date.now()
const USAGE = { model: 'claude-sonnet-5-6', input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 3000, cache_read_input_tokens: 900_000 }

type Hooks = {
  /** Répond à la place de l'écriture quand il rend quelque chose. */
  write?: (e: any) => unknown
  tool?: (e: any) => unknown
}

/** Le monde sous le plugin ; `saved` garde la dernière valeur écrite sous chaque clé, `writes` compte les écritures. */
const world = (on: any, hooks: Hooks = {}) => {
  const w = {
    clock: mock.clock(on, { now: NOW }),
    list: [] as any[],
    saved: {} as any,
    writes: {} as Record<string, number>,
    failures: 0,
    lists: 0,
    agent: (id: string) => w.saved.team?.agents.find((a: any) => a.id === id),
    log: (): any[] => w.saved.log ?? [],
    // Ce qu'une ligne raconte : la tâche, ou la description de l'appel raté.
    said: (): string[] => w.log().map(l => l.call?.arg ?? l.text),
  }

  // Ces tests lisent le panneau en français ; `lang.test.tsx` couvre l'anglais.
  on('state.get', (_: any, e: any, next: any) => (e.key === 'lang' ? { value: { value: 'fr', version: 1 } } : next(e)))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 's1' }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('agent.spawn', (_: any, e: any) => ({ model: 'claude-sonnet-5-6', agentId: `id-${e.description}` }))
  on('tool.call', async (_: any, e: any) => (await hooks.tool?.(e)) ?? { result: {}, isError: true })
  on('agent.list', () => {
    w.lists++

    return { value: w.list }
  })
  on('state.set', async (_: any, e: any, next: any) => {
    w.writes[e.key] = (w.writes[e.key] ?? 0) + 1

    // Un hook de test qui lève est sauté : c'est un refus qui fait échouer l'écriture.
    if (w.failures > 0) {
      w.failures--

      return { deny: 'plein' }
    }

    const refused = await hooks.write?.(e)

    if (refused) {
      return refused
    }

    const done = await next(e)

    w.saved[e.key] = e.value?.value ?? e.value

    return done
  })

  return w
}

const start = ($: any) => $.session.start({ cwd: '/tmp', surface: 'desktop', isInteractive: true })

const launch = async ($: any, name = 'Exporteur') => {
  const { agentId } = await $.agent.spawn({ prompt: 'x', description: name, subagentType: 'equipe:coder' })

  await $.turn.start({ text: 'x', turnId: name, agentId })

  return agentId as string
}

const complete = ($: any, agentId?: string, reason = 'answer') =>
  $.turn.complete({ answer: 'Fait', durationMs: 1, isAborted: false, turnId: 't', reason, ...(agentId ? { agentId } : {}) })

const fail = ($: any, description: string, extra: object = {}) => $.tool.call({ tool: 'Bash', command: 'false', description, ...extra })

const info = (id: string, taskStatus: string) => ({ id, taskStatus, tokenCount: 0, contextWindowSize: 200_000 })

const step = ($: any, extra: object = {}) => $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-6', messageCount: 1, ...extra })

const drain = async (stream: any) => {
  for (;;) {
    if ((await stream.next()).done) {
      return
    }
  }
}

/** `turn.step` sous le plugin : l'usage vient de `usages`, dans l'ordre. */
const model = (on: any, usages: object[] = [USAGE]) => {
  let i = 0

  on('turn.step', async function* (_: any, e: any) {
    yield { kind: 'thinking', index: 0, text: 'hm' } as any

    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: usages[i++ % usages.length] } as any
  })
}

const words = async (ui: any, scope: object = {}): Promise<string> =>
  (await ui.findAll({ type: 'Text', ...scope })).map((t: any) => t.text).join(' | ')

// ---------- la file d'écriture ----------

const never = () => new Promise<never>(() => {})

test('des appels qui ne répondent jamais ne retardent ni step, ni outil, ni fin de tour', async ($: any, on: any) => {
  const clock = mock.clock(on, { now: NOW })

  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('tool.call', () => ({ result: {} }))
  on('session.model', never)
  on('session.usage', never)
  on('agent.list', never)
  on('state.set', never)
  model(on)

  // Aucune avance de l'horloge : rien de ce qui suit n'attend le panneau.
  await $.turn.start({ text: 'a', turnId: 't1' })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  await drain(step($))
  await drain(step($, { agentId: 'x' }))
  await complete($)

  expect(clock.now()).toBe(NOW)
})

test('24 appels ratés en parallèle : peu d’écritures, aucun événement perdu, dans l’ordre', async ($: any, on: any) => {
  const w = world(on)

  await $.turn.start({ text: 'a', turnId: 't1' })
  await w.clock.advance(500)
  w.writes = {}
  await Promise.all(Array.from({ length: 24 }, (_, i) => fail($, `Essai ${i}`)))
  await w.clock.advance(1000)

  // 72 changements (début, résultat, fin) : une poignée d'écritures.
  expect(w.writes.team).toBeLessThan(5)
  expect(w.writes.log).toBeLessThan(5)
  expect(w.said()).toEqual(Array.from({ length: 24 }, (_, i) => `Essai ${i}`))
  expect(w.agent('lead').toolCalls).toBe(24)
  expect(w.agent('lead').active).toEqual([])
})

test('une écriture ratée est réessayée sans rien perdre ni doubler', async ($: any, on: any) => {
  const w = world(on)

  w.failures = 2
  await fail($, 'Premier')
  await w.clock.advance(3000)
  expect(w.writes.team).toBeGreaterThan(2)
  expect(w.agent('lead').toolCalls).toBe(1)
  expect(w.log().map(l => [l.call.arg, l.times])).toEqual([['Premier', undefined]])

})

test('une écriture du journal ratée est réessayée sans doubler l’équipe', async ($: any, on: any) => {
  let refusals = 0
  const w = world(on, { write: e => (e.key === 'log' && refusals > 0 && refusals-- ? { deny: 'plein' } : undefined) })

  await fail($, 'Premier')
  await w.clock.advance(1000)
  refusals = 2
  await fail($, 'Deuxième')
  await w.clock.advance(5000)
  expect(refusals).toBe(0)
  expect(w.agent('lead').toolCalls).toBe(2)
  expect(w.said()).toEqual(['Premier', 'Deuxième'])
})

test('une écriture qui échoue toujours est abandonnée sans bloquer la suite', async ($: any, on: any) => {
  const w = world(on)

  w.failures = 3
  await fail($, 'Perdu')
  await w.clock.advance(3000)
  await fail($, 'Gardé')
  await w.clock.advance(3000)

  // Les trois essais du premier changement (le début de « Perdu ») ont échoué : il est abandonné.
  expect(w.agent('lead').toolCalls).toBe(1)
  expect(w.said().at(-1)).toBe('Gardé')
})

test('avec une écriture lente, l’heure reste celle de l’événement', async ($: any, on: any) => {
  let isSlow = true
  const w: ReturnType<typeof world> = world(on, {
    write: async () => {
      if (isSlow) {
        isSlow = false
        await w.clock.sleep(5000)
      }
    },
  })

  await $.turn.start({ text: 'a', turnId: 't1' })
  await w.clock.advance(1000)
  await fail($, 'À une seconde')
  await w.clock.advance(1000)
  await complete($)
  await w.clock.advance(20_000)

  expect(w.log()[0].at).toBe(NOW + 1000)
  expect(w.agent('lead').endedAt).toBe(NOW + 2000)
})

// ---------- les tokens ----------

test('carte, ligne repliée et répartition concordent, avec deux modèles et du cache relu', async ($: any, on: any) => {
  const w = world(on)

  model(on, [USAGE, { ...USAGE, model: 'claude-haiku-4-5', output_tokens: 500 }])
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
  await start($)
  const id = await launch($)

  w.list = [info(id, 'running')]
  await drain(step($, { agentId: id }))
  await drain(step($, { agentId: id }))
  await w.clock.advance(500)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // Sonnet : 4 000 lus + 2 000 écrits ; Haiku : 4 000 + 500. Le cache relu ne compte pas.
  expect(await words(ui)).toContain('Sonnet 6,0 k')
  expect(await words(ui)).toContain('Haiku 4,5 k')
  const card = (await words(ui, { in: `card-${id}` })).replace(/ \| /g, '')

  expect(card).toContain('8,0 k lus')
  expect(card).toContain('2,5 k écrits')
  expect([w.agent(id).read + w.agent(id).wrote, w.saved.team.spent]).toEqual([10_500, { Sonnet: 6000, Haiku: 4500 }])
  await complete($, id)
  await w.clock.advance(8000)
  // La ligne repliée : le même total.
  expect((await ui.find({ key: `line-${id}` }))?.text).toContain('11 k')
  await ui.unmount()
})

// ---------- les relevés ----------

test('un agent tué donne un seul événement, au relevé comme à la fin de son tour', async ($: any, on: any) => {
  const w = world(on)

  await start($)
  const id = await launch($)

  w.list = [info(id, 'killed')]
  await w.clock.advance(1500)
  await complete($, id, 'aborted')
  await w.clock.advance(500)

  expect(w.agent(id).status).toBe('stopped')
  expect(w.log().map(l => l.kind)).toEqual(['spawn', 'stopped'])
})

test('un agent en échec est terminé au premier relevé', async ($: any, on: any) => {
  const w = world(on)

  await start($)
  const id = await launch($)

  w.list = [info(id, 'failed')]
  await w.clock.advance(1500)
  expect(w.agent(id).status).toBe('failed')
})

for (const [name, list, status] of [
  ['disparu de la liste', [], 'stopped'],
  ['dit « completed »', [info('id-Exporteur', 'completed')], 'done'],
] as const) {
  test(`un agent ${name} est terminé au troisième relevé`, async ($: any, on: any) => {
    const w = world(on)

    await start($)
    const id = await launch($)

    w.list = [...list]
    await w.clock.advance(2500)
    expect(w.agent(id).status).toBe('running')
    await w.clock.advance(1000)
    expect(w.agent(id).status).toBe(status)
    expect(w.log().filter(l => l.kind === status).length).toBe(1)
    // Le lead n'est jamais dans la liste : il reste au travail.
    expect(w.agent('lead') === undefined || w.agent('lead').status === 'running').toBe(true)
  })
}

test('le plugin rechargé en plein tour ne termine ni le lead ni un agent en cours, et un signe de vie relance', async ($: any, on: any) => {
  const w = world(on)

  await $.turn.start({ text: 'a', turnId: 't1' })
  const id = await launch($)
  const lost = await launch($, 'Disparu')

  w.list = [info(id, 'running')]
  await start($)
  await w.clock.advance(5000)
  expect([w.agent('lead').status, w.agent(id).status, w.agent(lost).status]).toEqual(['running', 'running', 'stopped'])

  w.list = [info(id, 'running'), info(lost, 'running')]
  await fail($, 'Me revoilà', { agentId: lost })
  await w.clock.advance(500)
  expect([w.agent(lost).status, w.agent(lost).endedAt, w.agent(lost).spans.at(-1).to]).toEqual(['running', null, null])
})

test('sans agent suivi, le relevé ne demande rien à l’application', async ($: any, on: any) => {
  const w = world(on)

  await start($)
  await w.clock.advance(5000)
  expect(w.lists).toBe(0)
})

for (const reason of ['clear', 'resume']) {
  test(`/${reason} pendant un outil ne recrée pas de lead`, async ($: any, on: any) => {
    let release = () => {}
    const w = world(on, { tool: () => new Promise<void>(done => (release = done)) })
    const running = fail($, 'long')

    await w.clock.advance(500)
    expect(w.agent('lead')).toBeDefined()
    await $.session.end({ reason })
    await w.clock.advance(500)
    release()
    await running
    await w.clock.advance(500)

    expect(w.saved.team.agents).toEqual([])
    expect(w.log()).toEqual([])
  })
}

test('une interruption ou une erreur au milieu d’une réponse ferme la phase', async ($: any, on: any) => {
  const w = world(on)
  let isBroken = false

  on('turn.step', async function* () {
    yield { kind: 'thinking', index: 0, text: 'hm' } as any

    if (isBroken) {
      throw new Error('coupure')
    }

    yield { kind: 'text', index: 1, text: 'x' } as any

    return {} as any
  })
  await $.turn.start({ text: 'a', turnId: 't1' })

  const cut = step($)

  await cut.next()
  await cut.return(undefined)
  await w.clock.advance(500)
  expect([w.agent('lead').status, w.agent('lead').phase]).toEqual(['running', null])

  isBroken = true
  await expect(drain(step($))).rejects.toThrow()
  await w.clock.advance(500)
  expect(w.agent('lead').phase).toBe(null)
})

test('un sous-agent relancé après sa fin repart avec une durée remise à zéro', () => {
  let team = finish(begin(EMPTY, 'a', 0, 'x'), 'a', 1000, 'done', '')

  team = begin(team, 'a', 60_000, 'encore')
  expect([team.agents[0]!.startedAt, team.agents[0]!.endedAt]).toEqual([60_000, null])
  expect(begin(team, 'a', 70_000, 'suite').agents[0]!.startedAt).toBe(60_000)
})

// ---------- la frise ----------

const call = (id: string, isAgent: boolean) => ({ id, what: { kind: 'tool' as const, arg: 'x' }, since: 0, isAgent })

test('un agent qui ne fait que lancer des agents est en attente, puis repart', () => {
  let team = begin(EMPTY, 'lead', 0, 'x')

  team = callStarts(team, 'lead', 1000, call('a', true))
  team = callStarts(team, 'lead', 2000, call('r', false))
  team = callEnds(team, 'lead', 3000, 'r')
  team = callEnds(team, 'lead', 4000, 'a')

  expect(team.agents[0]!.spans.map(s => [s.from, s.kind])).toEqual([
    [0, 'running'],
    [1000, 'waiting'],
    [2000, 'running'],
    [3000, 'waiting'],
    [4000, 'running'],
  ])
})

test('au-delà de 30 périodes, les plus anciennes sont fusionnées', () => {
  let team = begin(EMPTY, 'lead', 0, 'x')

  for (let i = 0; i < 40; i++) {
    team = callStarts(team, 'lead', 1000 + i * 2000, call(`${i}`, true))
    team = callEnds(team, 'lead', 2000 + i * 2000, `${i}`)
  }

  const { spans } = team.agents[0]!

  expect(spans.length).toBe(30)
  expect(spans[0]!.from).toBe(0)
  expect(spans.every((s, i) => i === 0 || s.from === spans[i - 1]!.to)).toBe(true)
})

test('la fin de la frise compte tous les agents, et les actifs passent avant', () => {
  let team = begin(EMPTY, 'lead', 0, 'x')

  for (let i = 0; i < 10; i++) {
    team = begin(team, `a${i}`, 10 + i, 'x')
  }

  // Le plus ancien travaille encore, les autres ont fini ; le dernier à finir n'est pas affiché.
  for (let i = 1; i < 10; i++) {
    team = finish(team, `a${i}`, i === 1 ? 900 : 100, 'done', '')
  }

  const data = timeline(team.agents, 1000)!

  expect(data.rows.map(r => r.id)).toEqual(['lead', 'a0', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9'])
  team = finish(finish(team, 'a0', 500, 'done', ''), 'lead', 500, 'done', '')
  expect(timeline(team.agents, 1000)!.end).toBe(900)
})

const rects = (source: string) => [...source.matchAll(/M([\d.]+) [\d.]+h([\d.]+)v/g)].map(m => [Number(m[1]), Number(m[2])] as const)

/** L'échelle que l'animation donne `elapsed` ms après le dessin : interpolation linéaire entre images clés. */
const scaleAt = (source: string, elapsed: number) => {
  const duration = Number(/animation:s ([\d.]+)s/.exec(source)![1]) * 1000
  const keys = [...source.matchAll(/([\d.]+)%\{transform:scaleX\(([\d.]+)\)\}/g)].map(m => [(Number(m[1]) * duration) / 100, Number(m[2])] as const)
  const i = keys.findIndex(([at]) => at >= elapsed)
  const [a, from] = keys[Math.max(0, i - 1)]!
  const [b, to] = keys[i]!

  return b === a ? to : from + ((to - from) * (elapsed - a)) / (b - a)
}

test('un bord est au même endroit redessiné ou animé depuis un dessin plus ancien', () => {
  const spans = [
    { from: 200, to: 700, kind: 'running' as const },
    { from: 700, to: null, kind: 'waiting' as const },
  ]

  for (const age of [1000, 4000, 30_000, 600_000, 3_600_000]) {
    const old = trackSvg(spans, 0, age, null, '#000000')
    const ahead = Math.min(50_000, 2 * age)

    for (const part of [0.03, 0.4, 0.77, 1]) {
      const fresh = rects(trackSvg(spans, 0, age + ahead * part, null, '#000000'))
      const scale = scaleAt(old, ahead * part)

      for (const [i, [x, width]] of rects(old).entries()) {
        expect(Math.abs(x * scale - fresh[i]![0])).toBeLessThan(0.1)

        if (spans[i]!.to !== null) {
          expect(Math.abs((x + width) * scale - (fresh[i]![0] + fresh[i]![1]))).toBeLessThan(0.1)
        }
      }

      // La période ouverte sort du cadre : « maintenant » reste le bord droit.
      expect((rects(old)[1]![0] + rects(old)[1]![1]) * scale).toBeGreaterThan(600)
    }
  }
})

test('une période de 1 s sur 1 h est dessinée, et une frise finie ne bouge plus', () => {
  const source = trackSvg([{ from: 1000, to: 2000, kind: 'running' }], 0, 3_600_000, 3_600_000, '#000000')

  expect(rects(source)).toEqual([[0.17, 0.17]])
  expect(source).toContain('vector-effect="non-scaling-stroke"')
  expect(source.includes('animation')).toBe(false)
})

test('au bureau, les pistes sont des images, sans largeur en %', async ($: any, on: any) => {
  const w = world(on)

  await $.turn.start({ text: 'a', turnId: 't1' })
  await launch($)
  await w.clock.advance(5000)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const tracks = (await ui.findAll({ type: 'Svg' })).filter((s: any) => /^Frise de /.test(s.props.alt))

  expect(tracks.map((s: any) => s.props.alt)).toEqual(['Frise de Lead', 'Frise de Codeur'])
  expect(await words(ui, { in: 'timeline' })).toContain('Frise')
  expect((await ui.findAll({ type: 'Box', in: 'timeline' })).some((b: any) => /%/.test(String(b.props.width)) && b.props.width !== '100%')).toBe(false)
  await ui.unmount()
})

// ---------- la vie privée ----------

test('un Bash sans description ne montre que le nom du programme', () => {
  const label = (command: string) => callText('fr', describeCall('Bash', { command }))

  expect(label('curl -H "Authorization: Bearer s3cret" https://x')).toBe('Lance curl')
  expect(label('TOKEN=s3cret API="s3 cret" /usr/bin/curl x')).toBe('Lance curl')
  expect(label("A='s3 cret'\nnode app.js")).toBe('Lance node')

  for (const command of ['TOKEN=$(cat s3cret) curl x', 'A="s3 $(x)" curl', 'A=s3\\ cret curl', '"s3 cret"', 'TOKEN=s3cret', '']) {
    expect(label(command).includes('s3')).toBe(false)
    expect(label(command).includes('cret')).toBe(false)
  }
})

test('rien d’une commande ni d’un chemin ne reste dans l’état', async ($: any, on: any) => {
  const w = world(on, { tool: e => (e.tool === 'Edit' ? { result: { filePath: e.file_path, structuredPatch: [] } } : undefined) })

  await $.tool.call({ tool: 'Bash', command: 'PASS=hunter2 mysql -phunter2' })
  await $.tool.call({ tool: 'Bash', command: 'mysql -phunter2' })
  await $.tool.call({ tool: 'Edit', file_path: '/home/moi/secret/a.txt', old_string: 'x', new_string: 'y' })
  await w.clock.advance(500)

  const state = JSON.stringify(w.saved)

  expect(state).toContain('{"kind":"run","arg":"mysql"}')
  expect(state.includes('hunter2')).toBe(false)
  expect(state.includes('/home/moi')).toBe(false)
  expect(w.agent('lead').files.length).toBe(1)
  // Deux commandes sous le même libellé : deux échecs distincts.
  expect(w.agent('lead').failures.map((f: any) => f.count)).toEqual([1, 1])
})

// ---------- la taille du panneau ----------

test('au-delà de 12 cartes, les plus anciens agents actifs sont repliés, sauf choix', () => {
  let team = begin(EMPTY, 'lead', 0, 'x')

  for (let i = 0; i < 15; i++) {
    team = patch(team, `a${i}`, 10 + i, a => a)
  }

  const shut = (t: typeof team) => visibleRows(t, 100).filter(r => !r.isOpen).map(r => r.agent.id)

  expect(shut(team)).toEqual(['a0', 'a1', 'a2', 'a3'])
  expect(shut({ ...team, open: { a0: true, a14: false } })).toEqual(['a1', 'a2', 'a3', 'a14'])

  // Tout replier ferme aussi les cartes que la foule tenait repliées, pas les agents à venir.
  const folded = foldAll(team, 100)

  expect(visibleRows(folded, 100).some(r => r.isOpen)).toBe(false)
  expect(visibleRows(patch(folded, 'neuf', 200, a => a), 200).filter(r => r.isOpen).map(r => r.agent.id)).toEqual(['neuf'])
})

test('la courbe d’un agent fini est libérée', () => {
  const activity = { recent: [1000], flow: [] }
  const first = keptCurve('z', activity, 2000, '#000000')

  keepCurves(new Set(['z']))
  expect(keptCurve('z', activity, 3000, '#000000')).toBe(first)
  keepCurves(new Set())
  expect(keptCurve('z', activity, 3000, '#000000') === first).toBe(false)
})

// Une demande neuve est le pire cas : la frise y demande le plus d'images clés.
for (const [name, age, lang] of [
  ['de 10 min', 600_000, 'en'],
  ['de 10 min', 600_000, 'fr'],
  ['neuve', 1000, 'en'],
  ['neuve', 1000, 'fr'],
] as const) {
  test(`30 agents actifs et un journal plein tiennent dans le panneau (${lang}), demande ${name}`, async ($: any, on: any) => {
    await fits($, on, age, lang)
  })
}

const fits = async ($: any, on: any, age: number, lang: 'en' | 'fr') => {
  const step = age / 40
  const agent = (i: number) => ({
    ...blank(i === 0 ? 'lead' : `agent-${i}`, NOW - age + i),
    // Un membre au nom long : le pire pour la taille et la colonne de la frise.
    name: i === 0 ? 'lead' : 'equipe-relecteur-de-documentation-technique',
    model: 'claude-sonnet-5-6',
    task: 't'.repeat(200),
    toolCalls: 900,
    lastAt: NOW,
    effort: 'high',
    context: { tokens: 150_000, window: 200_000 },
    active: [{ id: 'c', what: { kind: 'web' as const, arg: 'l'.repeat(100) }, since: NOW, isAgent: false }],
    recent: Array.from({ length: 60 }, (_, k) => NOW - k * 1000),
    flow: Array.from({ length: 30 }, (_, k) => ({ at: NOW - k * 2000, read: 1000 + ((k * 733) % 9000), wrote: 100 + ((k * 377) % 2000) })),
    read: 12_000_000,
    wrote: 900_000,
    reread: 80_000_000,
    spans: Array.from({ length: 30 }, (_, k) => ({ from: NOW - age + k * step, to: k === 29 ? null : NOW - age + (k + 0.5) * step, kind: 'running' as const })),
    files: Array.from({ length: 100 }, (_, k) => `${k}abcdef`),
    failures: Array.from({ length: 20 }, (_, k) => ({ key: `Bash\n${k}`, what: { kind: 'web' as const, arg: 'l'.repeat(100) }, count: 3 })),
  })
  const team = { ...EMPTY, agents: Array.from({ length: 31 }, (_, i) => agent(i)), spent: { Opus: 5000, Sonnet: 9000 } }
  const entries = Array.from({ length: 1000 }, (_, i) => ({ at: NOW - i, id: 'a', name: 'equipe-relecteur-de-documentation-technique', kind: 'spawn' as const, text: 'x'.repeat(120), by: 'lead', times: 999 }))
  const held = (shape: string, value: unknown) => ({ value: { value: { shape, value }, version: 1 } })

  mock.clock(on, { now: NOW })
  on('state.get', (_: any, e: any, next: any) => (e.key === 'team' ? held('team-7', team) : e.key === 'log' ? held('log-2', entries) : e.key === 'lang' ? { value: { value: lang, version: 1 } } : e.key === 'colors' ? { value: { value: { lead: '#123456', 'equipe-relecteur-de-documentation-technique': '#654321' }, version: 1 } } : next(e)))
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const size = JSON.stringify(await ui.drawn()).length

  // La limite est de 90 000 : on garde de la marge.
  expect(size).toBeLessThan(88_000)
  expect((await ui.findAll({ type: 'Svg' })).filter((s: any) => /^(Frise de|Timeline of) /.test(s.props.alt)).length).toBe(8)
  await ui.unmount()
}

test('le pied du prompt a un bouton qui ouvre le panneau, sans effacer ce que dessinent les autres', async ($: any, on: any) => {
  const opened: any[] = []

  world(on)
  on('ui.render', { component: 'SessionMode' }, ($$: any, e: any) => {
    const { Text } = $$.ui.resolve(e)

    return <Text>dessous</Text>
  })
  on('ui.open', (_: any, e: any) => {
    opened.push(e)

    return { value: { isPlaced: true } }
  })

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'equipe', component: 'SessionMode', requestId: 'mode', surface, props: { modes: [] } })

    expect((await ui.find({ type: 'Text', text: 'dessous' }))?.text).toBe('dessous')
    expect((await ui.find({ key: 'footer-team' }))?.text).toBe('⁂')
    await ui.press({ key: 'footer-team' })
    await ui.unmount()
  }

  expect(opened.map(e => e.id)).toEqual(['equipe', 'equipe'])
  expect(opened.map(e => e.title)).toEqual(['Équipe', 'Équipe'])
})
