import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'tracker-bars',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 9 },
    view: {},
  },
} as const

const PANE = {
  plugin: 'tracker-bars',
  component: 'Pane',
  requestId: 'tracker-bars',
  props: {
    title: 'Usage Claude',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const USAGE = {
  startedAt: 0,
  context: { window: 200000, tokens: 50000, percent: 25 },
  rateLimits: [
    // 5 h : il reste 2 h 30, donc 50 % de la fenêtre écoulée.
    { kind: 'five_hour', percentUsed: 28, resetsAt: new Date(2.5 * 3600_000).toISOString() },
    { kind: 'seven_day', percentUsed: 29 },
  ],
}

const LATEST = JSON.stringify({
  fetched_at: new Date(0).toISOString(),
  ratio_estimate: 13.25,
  ratio_daily: [{ ratio: 12 }, { ratio: 15 }],
  hourly_5h: [],
  tokens: {
    week: { input: 2000, output: 1200000, cache_read: 146000000, cache_write: 4000000, messages: 900, cache_hit: 97.3 },
    // Jours Opus seul : 2 M pondérés (400 k de sortie ×5) par point, 10 et 20 points.
    days: [
      { day: '2026-01-01', d7: 10, models: { 'claude-opus-5-5': [0, 4000000, 0, 0, 1, 0, 0] } },
      { day: '2026-01-02', d7: 20, models: { 'claude-opus-5-5': [0, 8000000, 0, 0, 1, 0, 0] } },
      // Jour Cowork : beaucoup plus de points que de tokens, il doit être écarté.
      { day: '2026-01-03', d7: 30, models: { 'claude-opus-5-5': [0, 400000, 0, 0, 1, 0, 0] } },
    ],
  },
  breakdown: { rows: [{ name: 'Claude Code', pct: 70 }, { name: 'Cowork', pct: 29 }, { name: 'Other', pct: 0 }] },
  error: null,
})

test('the band draws the used percentage in braille, with the pace and the reset time', async ($, on) => {
  on('session.usage', () => ({ value: USAGE }))
  on('clock.now', () => ({ value: 0 }))

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const five = await ui.find({ type: 'Text', text: /5 h/ })

    // 28 % de 16 cases à 4 crans : 4 cases pleines et une à 2 crans (⡇).
    expect(five?.text).toMatch(/⣿⣿⣿⣿⡇⣀/)
    expect(five?.text).toMatch(/28%⁵/)
    expect(five?.text).not.toMatch(/consomm/)
    expect(five?.text).toMatch(/\d\dh\d\d \(2h30\)/)
    expect(five?.text).toMatch(/\+22%⁵ marge/)
    expect((await ui.find({ type: 'Text', text: /Semaine/ }))?.text).toMatch(/29%⁷/)
    expect((await ui.find({ type: 'Text', text: /Contexte/ }))?.text).toMatch(/25%/)
    await ui.unmount()
  }
})

test('the pane shows what the tracker recorded', async ($, on) => {
  on('session.usage', () => ({ value: USAGE }))
  on('clock.now', () => ({ value: 0 }))
  on('clock.every', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('fs.read', () => ({ value: LATEST }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect((await ui.find({ type: 'Text', text: /Claude Code/ }))?.text).toMatch(/70 %/)
  expect((await ui.find({ type: 'Text', text: /fenêtre pleine/ }))?.text).toMatch(/13,25 %⁷/)
  // 71 points de semaine restants, à 13,25 points la fenêtre.
  expect(await ui.find({ type: 'Text', text: /5,4.*fenêtres de 5 h/ })).toBeTruthy()

  // Coût pondéré : 146 M de lectures de cache à ×0,1 pèsent 57 % ; 1,2 M de sortie à ×5 pèsent 23 %.
  const read = await ui.find({ type: 'Text', text: /Lect\. cache/ })
  expect(read?.text).toMatch(/57 % · ×0,1 · 146 M/)
  expect((await ui.find({ type: 'Text', text: /Sortie/ }))?.text).toMatch(/23 % · ×5 · 1,2 M/)
  expect((await ui.find({ type: 'Text', text: /Écr\. cache/ }))?.text).toMatch(/×1,25/)

  // Opus 5.5 à 20 $ le million de sortie : 4 M de sortie pour 10 points = 8 $ par point ; le jour Cowork est écarté.
  const opus = await ui.find({ type: 'Text', text: /^Opus.*\/%⁷/ })
  expect(opus?.text).toMatch(/8,00 \$\/%⁷/)
  expect((await ui.find({ type: 'Text', text: /^Haiku/ }))?.text).toMatch(/pas mesurable/)
  expect(opus?.text).toMatch(/●/)
  // 71 points restants dans la semaine : 568 $.
  expect((await ui.find({ type: 'Text', text: /^Opus.*568 \$/ }))?.text).toBeTruthy()
  // 12,4 M de sortie Opus sur 7 jours : 248 $.
  expect((await ui.find({ type: 'Text', text: /7 derniers jours/ }))?.text).toMatch(/248 \$/)
  await ui.unmount()
})

test('the prompt footer shows the ultra-mini, and the pane keeps its numbers when narrow', async ($, on) => {
  on('session.usage', () => ({ value: USAGE }))
  on('clock.now', () => ({ value: 0 }))
  on('clock.every', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('fs.read', () => ({ value: LATEST }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.open', () => ({ value: { isPlaced: true } }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const foot = await $.ui.mount({
    plugin: 'tracker-bars',
    component: 'SessionMode',
    requestId: 'mode',
    surface: 'desktop',
    props: { modes: [] },
  })
  expect((await foot.find({ type: 'Text', text: '28%' }))?.text).toBe('28%')
  expect((await foot.find({ type: 'Text', text: '29%' }))?.text).toBe('29%')
  expect(await foot.find({ type: 'Text', text: /f%|│/ })).toBeUndefined()
  expect((await foot.find({ key: 'footer-pane' }))?.text).toBe('▤')
  await foot.unmount()

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, bodyColumns: 30 } })
  const five = await pane.find({ type: 'Text', text: /^5 h/ })
  expect(five?.text).toMatch(/28 %⁵$/)
  expect(five?.text.length).toBeLessThanOrEqual(28)
  await pane.unmount()
})

test('a promotion does not mix with normal days, and a plan without a 5-hour limit hides that window', async ($, on) => {
  const day = (d: string, d7: number, d7_base: number, old_plan = false) => ({
    day: d, d7, d7_base, d7_code: d7, d7_code_base: d7_base, old_plan, models: { 'claude-opus-5-6': [0, 4000000, 0, 0, 1, 0, 0] },
  })
  const latest = {
    ...JSON.parse(LATEST),
    five_hour: { pct: null, resets_at: null },
    hourly_5h: [[new Date(0).toISOString(), 12]],
    promo: { id: 'x', mult: 2, start: new Date(-1000).toISOString(), end: new Date(3600_000).toISOString() },
    tokens: { days: [day('2025-12-01', 40, 40, true), day('2025-12-28', 10, 10), day('2025-12-29', 10, 10), day('2026-01-01', 5, 10)] },
  }
  on('session.usage', () => ({ value: { ...USAGE, rateLimits: USAGE.rateLimits.slice(1) } }))
  on('clock.now', () => ({ value: 0 }))
  on('clock.every', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('fs.read', () => ({ value: JSON.stringify(latest) }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  // 80 $ pour 10 points au tarif normal = 8 $ ; ×2 en ce moment = 16 $, et 71 points restants = 1136 $.
  expect((await ui.find({ type: 'Text', text: /^Opus.*\/%⁷/ }))?.text).toMatch(/16,0 \$\/%⁷/)
  expect((await ui.find({ type: 'Text', text: /^Opus.*1136 \$/ }))?.text).toBeTruthy()
  expect((await ui.find({ type: 'Text', text: /^Promotion/ }))?.text).toMatch(/×2/)
  expect(await ui.find({ type: 'Text', text: /5 h/ })).toBeUndefined()
  await ui.unmount()
})
