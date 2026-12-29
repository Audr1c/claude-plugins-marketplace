// Les couleurs : la palette, le réglage par clic et par commande, la mémoire du choix, la taille de la section.
import { expect, mock, test } from 'claude-code/testing'

import { SWATCHES, contrast, findRole, parseColor } from './colors'
import { MEMBER_COLORS, ROLE_COLOR, colorOf, modelColor } from './format'
import { LOCALES } from './locales'
import { followKeys } from './test-keys'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Team', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const MEMBER = 'equipe-traducteur-technique'
const BLUE = '#4E92DC'
const RED = '#CC4B4B'

const world = (on: any, kept = new Map<string, unknown>(), isBroken = false) => {
  const w = { clock: mock.clock(on, { now: Date.now() }), kept, opened: 0, reached: [] as string[] }

  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('agent.list', () => ({ value: [] }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('agent.spawn', (_: any, e: any) => ({ model: 'claude-sonnet-5-6', agentId: `id-${e.description}` }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('command.run', (_: any, e: any) => {
    w.reached.push(e.args)

    return { text: 'skill' }
  })
  on('ui.open', () => {
    w.opened++

    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: [] }))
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

const run = ($: any, args: string) => $.command.run({ command: 'equipe:equipe', args })
const color = ($: any, args: string) => $.command.run({ command: 'equipe-color', args })

/** Le lead attend un codeur, qui a lancé un membre. */
const scene = async (w: World, $: any) => {
  await $.turn.start({ text: 'Add CSV', turnId: 't1' })
  const coder = await $.agent.spawn({ prompt: 'x', description: 'Exporter', subagentType: 'equipe:coder' })

  await $.turn.start({ text: 'x', turnId: 'c', agentId: coder.agentId })
  await $.agent.spawn({ prompt: 'x', description: 'Terms', subagentType: MEMBER, parentAgentId: coder.agentId })
  await $.turn.start({ text: 'x', turnId: 'm', agentId: 'id-Terms' })
  await w.clock.advance(500)
}

const mount = async (w: World, $: any, surface = 'desktop') => {
  await w.clock.advance(300)

  return followKeys(await $.ui.mount({ ...PANE, surface }))
}

const words = async (ui: any, scope: object = {}): Promise<string> =>
  (await ui.findAll({ type: 'Text', ...scope })).map((t: any) => t.text).join(' | ')

/** La couleur de chaque texte exactement égal à `text`. */
const painted = async (ui: any, text: string, scope: object = {}) =>
  new Set((await ui.findAll({ type: 'Text', ...scope })).filter((t: any) => t.text === text).map((t: any) => t.props.color))

/** Toutes les images qui portent la couleur d'un agent : frise et courbes. */
const svgs = async (ui: any, alt: RegExp) => (await ui.findAll({ type: 'Svg' })).filter((s: any) => alt.test(s.props.alt)).map((s: any) => s.props.source)

test('la palette par défaut, les modèles accordés, les couleurs des membres lisibles', () => {
  expect(Object.values(ROLE_COLOR)).toEqual(['#8B6FD0', '#4E92DC', '#2A9D8F', '#E07A3F', '#B58A1C', '#DB6A9B', '#A9559F', '#5E9A4B', '#CC4B4B'])
  expect([modelColor('Opus'), modelColor('Sonnet'), modelColor('Haiku')]).toEqual(['#8B6FD0', '#E07A3F', '#4E92DC'])
  expect(MEMBER_COLORS.filter(c => contrast(c) < 3)).toEqual([])
  expect(new Set(SWATCHES).size).toBe(SWATCHES.length)
})

test('rôles et couleurs se lisent dans les deux langues, sans accents ni majuscules', () => {
  for (const typed of ['coder', 'Codeur', 'CODEUR', 'equipe:coder']) {
    expect(findRole(typed, [])).toBe('equipe:coder')
  }

  for (const typed of ['prête-plume', 'Prete plume', 'ghostwriter']) {
    expect(findRole(typed, [])).toBe('equipe:ghostwriter')
  }

  expect([findRole('eclaireur', []), findRole('Lead', [])]).toEqual(['equipe:scout', 'lead'])
  expect([findRole('traducteur technique', [MEMBER]), findRole('traducteur technique', []), findRole('equipe-neuf', [])]).toEqual([MEMBER, null, 'equipe-neuf'])
  expect(['#abc', '#A1b2C3', 'Bleu', 'blue', 'VERT', 'rouge'].map(parseColor)).toEqual(['#AABBCC', '#A1B2C3', BLUE, BLUE, '#5E9A4B', RED])
  expect(['abc', '#12345', '#GGGGGG', 'taupe', 'constructor', ''].map(parseColor)).toEqual([null, null, null, null, null, null])
})

for (const surface of ['desktop', 'terminal', 'mobile']) {
  test(`une couleur choisie s’applique partout (${surface})`, async ($: any, on: any) => {
    const w = world(on)

    await start(w, $)
    await scene(w, $)
    await color($, 'coder #123456')
    await color($, `${MEMBER} #654321`)
    const ui = await mount(w, $, surface)
    const isClient = surface !== 'mobile'

    // Hors des modules animés : la frise au bureau ; au téléphone, tout.
    expect([...(await painted(ui, 'Coder'))]).toEqual(surface === 'terminal' ? [] : ['#123456'])
    expect([...(await painted(ui, 'Coder', isClient ? { in: 'card-id-Exporter' } : {}))]).toEqual(['#123456'])
    expect([...(await painted(ui, 'Coder', isClient ? { in: 'journal' } : {}))]).toEqual(['#123456'])
    expect([...(await painted(ui, 'by Coder', isClient ? { in: 'journal' } : {}))]).toEqual(['#123456'])

    if (surface === 'desktop') {
      expect((await svgs(ui, /^Timeline of Coder$/))[0]).toContain('#123456')
      expect((await svgs(ui, /^Last minute/)).some((s: string) => s.includes('#654321'))).toBe(true)
    }

    if (surface === 'terminal') {
      expect([...(await painted(ui, 'Coder', { in: 'timeline' }))]).toEqual(['#123456'])
    }

    await ui.unmount()
  })
}

test('la section s’ouvre par le bouton, un clic règle, « Par défaut » et « tout remettre » reviennent', async ($: any, on: any) => {
  const w = world(on)

  await start(w, $)
  await scene(w, $)
  const ui = await mount(w, $)

  expect(await ui.find({ key: 'settings-close' })).toBe(undefined)
  await ui.press({ key: 'settings-open' })
  expect(await words(ui)).toContain('Settings')
  expect(await words(ui)).toContain('Traducteur technique')
  expect(await words(ui)).not.toContain('Log')
  // Aucune grille tant qu'aucune case n'est cliquée.
  expect(await ui.find({ key: `swatch-equipe:coder-${BLUE}` })).toBe(undefined)
  await ui.press({ key: 'color-equipe:coder' })
  // La couleur active est marquée par sa forme.
  expect((await ui.find({ key: `swatch-equipe:coder-${ROLE_COLOR['equipe:coder']}` }))?.props.label).toBe(`✓ ${ROLE_COLOR['equipe:coder']}`)
  expect((await ui.find({ key: `swatch-equipe:coder-${BLUE}` }))?.props.label).toBe(BLUE)
  expect(await ui.find({ key: 'default-equipe:coder' })).toBe(undefined)
  // Un choix ferme la grille.
  await ui.press({ key: `swatch-equipe:coder-${BLUE}` })
  expect(await ui.find({ key: `swatch-equipe:coder-${BLUE}` })).toBe(undefined)
  // Une seule grille à la fois.
  await ui.press({ key: 'color-equipe:coder' })
  await ui.press({ key: 'color-lead' })
  expect(await ui.find({ key: `swatch-equipe:coder-${BLUE}` })).toBe(undefined)
  await ui.press({ key: `swatch-lead-${RED}` })
  expect(w.kept.get('colors')).toEqual({ 'equipe:coder': BLUE, lead: RED })
  await ui.press({ key: 'color-equipe:coder' })
  expect((await ui.find({ key: `swatch-equipe:coder-${BLUE}` }))?.props.label).toBe(`✓ ${BLUE}`)
  await ui.press({ key: 'default-equipe:coder' })
  expect(w.kept.get('colors')).toEqual({ lead: RED })
  await ui.press({ key: 'reset-colors' })
  expect(w.kept.get('colors')).toEqual({})
  expect(await ui.find({ key: 'reset-colors' })).toBe(undefined)
  await ui.press({ key: 'settings-close' })
  expect(await words(ui)).toContain('Log')
  await ui.unmount()
})

test('/equipe-color et /equipe color : ouvrir, régler, remettre, sans appel au modèle', async ($: any, on: any) => {
  const w = world(on)

  await start(w, $)
  expect((await color($, '')).text).toBe(LOCALES.en.paneOpened)
  expect((await run($, 'color')).text).toBe(LOCALES.en.paneOpened)
  expect(w.opened).toBe(2)
  const ui = await mount(w, $)

  expect(await ui.find({ key: 'settings-close' })).toBeDefined()
  expect((await color($, 'codeur bleu')).text).toBe(`Coder: ${BLUE}.`)
  expect((await run($, 'color Prête-plume #abc')).text).toBe(`Ghostwriter: #AABBCC. ${LOCALES.en.faintColor}`)
  expect(w.kept.get('colors')).toEqual({ 'equipe:coder': BLUE, 'equipe:ghostwriter': '#AABBCC' })
  expect((await run($, 'color coder default')).text).toBe(LOCALES.en.colorDefault('Coder'))
  expect((await color($, 'reset')).text).toBe(LOCALES.en.colorsReset)
  expect(w.kept.get('colors')).toEqual({})
  expect((await color($, 'boss blue')).text).toBe(LOCALES.en.unknownRole('boss'))
  expect((await color($, 'coder taupe')).text).toBe(LOCALES.en.unknownColor('taupe'))
  expect((await color($, 'coder')).text).toBe(LOCALES.en.colorHelp)
  expect(w.reached).toEqual([])
  // Une phrase qui commence par « color » reste une tâche.
  expect((await run($, 'color the whole diagram in red')).text).toBe('skill')
  // Demander le panneau referme la section.
  await run($, 'panel')
  await w.clock.advance(100)
  expect(await ui.find({ key: 'settings-close' })).toBe(undefined)
  await ui.unmount()
})

test('le choix gardé revient après un redémarrage, et les textes suivent la langue', async ($: any, on: any) => {
  const kept = new Map<string, unknown>([
    ['lang', 'fr'],
    ['colors', { 'equipe:coder': BLUE, [MEMBER]: RED, lead: 'pas une couleur' }],
  ])
  const w = world(on, kept)

  await start(w, $)
  await $.turn.start({ text: 'x', turnId: 't1' })
  const ui = await mount(w, $)

  expect([...(await painted(ui, 'Lead', { in: 'card-lead' }))]).toEqual([colorOf('lead')])
  await ui.press({ key: 'settings-open' })
  const found = await words(ui)

  // Un membre connu par sa seule couleur gardée a sa ligne.
  expect([...(await painted(ui, 'Codeur'))]).toEqual([BLUE])
  expect([...(await painted(ui, 'Traducteur technique'))]).toEqual([RED])

  for (const text of ['Paramètres', 'Rôles', 'Éclaireur', 'Prête-plume']) {
    expect(found).toContain(text)
  }

  await ui.press({ key: 'color-equipe:coder' })

  for (const [key, text] of [['settings-close', 'Fermer'], ['default-equipe:coder', 'Par défaut'], ['reset-colors', 'Tout remettre par défaut']]) {
    expect((await ui.find({ key }))?.text).toBe(text)
  }

  expect((await color($, 'codeur taupe')).text).toBe(LOCALES.fr.unknownColor('taupe'))
  await ui.unmount()
})

test('une panne du store laisse les couleurs par défaut, sans rien bloquer', async ($: any, on: any) => {
  const w = world(on, new Map(), true)

  await start(w, $)
  const ui = await mount(w, $)

  await ui.press({ key: 'settings-open' })
  expect([...(await painted(ui, 'Coder'))]).toEqual([ROLE_COLOR['equipe:coder']])
  // Le choix vaut pour la session.
  expect((await color($, 'coder blue')).text).toBe(`Coder: ${BLUE}.`)
  expect([...(await painted(ui, 'Coder'))]).toEqual([BLUE])
  await ui.unmount()
})

for (const lang of ['en', 'fr']) {
  test(`la section ouverte avec 40 membres au nom long tient dans le panneau (${lang})`, async ($: any, on: any) => {
    const members = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`equipe-relecteur-de-documentation-technique-${i}`, '#123456']))
    const w = world(on, new Map<string, unknown>([['lang', lang], ['colors', members]]))

    await start(w, $)
    await color($, '')
    const ui = await mount(w, $)
    const size = JSON.stringify(await ui.drawn()).length

    expect(size).toBeLessThan(90_000)
    expect(await words(ui)).toContain('+ 30')
    await ui.unmount()
  })
}
