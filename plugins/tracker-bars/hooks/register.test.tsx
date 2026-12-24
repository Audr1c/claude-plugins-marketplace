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
    title: 'Claude usage',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const RUN = { command: 'bars', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } } as const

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
  ratio_daily: [{ day: '1969-12-30', ratio: 12 }, { day: '1969-12-31', ratio: null }, { day: '1970-01-01', ratio: 15 }],
  hourly_5h: [],
  tokens: {
    week: { input: 2000, output: 1200000, cache_read: 146000000, cache_write: 4000000, messages: 900, cache_hit: 97.3 },
    days: [
      { day: '1969-12-20', models: { 'claude-opus-5-6': [0, 9000000, 0, 0, 1, 0, 0] } }, // hors des 7 jours
      { day: '1969-12-30', models: { 'claude-opus-5-6': [0, 4000000, 0, 0, 1, 0, 0] } },
      { day: '1970-01-01', models: { 'claude-opus-5-6': [0, 1000000, 0, 0, 1, 0, 0], 'claude-sonnet-5-6': [0, 2000000, 0, 0, 1, 0, 0] } },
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
    const five = await ui.find({ type: 'Text', text: /5h/ })

    // 28 % de 16 cases à 4 crans : 4 cases pleines et une à 2 crans (⡇).
    expect(five?.text).toMatch(/⣿⣿⣿⣿⡇⣀/)
    expect(five?.text).toMatch(/28%⁵/)
    expect(five?.text).not.toMatch(/consomm/)
    expect(five?.text).toMatch(/\d\d:\d\d \(2h30m\)/)
    expect(five?.text).toMatch(/\+22%⁵ slack/)
    expect((await ui.find({ type: 'Text', text: /Week/ }))?.text).toMatch(/29%⁷/)
    expect((await ui.find({ type: 'Text', text: /Context/ }))?.text).toMatch(/25%/)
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

  // L'anneau et les graphiques, chacun avec son contenu en texte pour qui ne voit pas l'image.
  const alts = (await ui.findAll({ type: 'Svg' })).map(x => String(x.props.alt))
  expect(alts[0]).toMatch(/Week 29%, 5h 28%/)
  expect(alts).toContain('Context : 25%')
  expect(await ui.find({ type: 'Text', text: /[█▌░]/ })).toBeUndefined()
  // 71 points de semaine restants, à 13,25 points la fenêtre.
  expect(alts).toContain('5-hour windows left this week : ≈ 5.4')
  // 5 M de sortie Opus à 20 $ et 2 M de Sonnet à 10 $ ; le jour hors des 7 derniers ne compte pas.
  expect(alts).toContain('API cost, 7 days : $120')
  expect((await ui.find({ type: 'Text', text: /Opus/ }))?.text).toMatch(/\$100/)

  // Un jour sans mesure de ratio est un trou, pas un point à zéro : deux points pour trois jours.
  const ratio = (await ui.findAll({ type: 'Svg' })).find(x => /full 5-hour window/.test(String(x.props.alt)))
  expect(String(ratio?.props.source).match(/<circle/g)?.length).toBe(2)
  expect(String(ratio?.props.source)).not.toMatch(/>0%</)

  // Les colonnes de la bande : utilisé, reset, temps restant, marge.
  expect((await ui.find({ type: 'Text', text: /■ 5h/ }))?.text).toMatch(/28%⁵ +\d\d:\d\d +\(?.*\+22%⁵ slack/)
  expect((await ui.find({ type: 'Text', text: /Claude Code/ }))?.text).toMatch(/70%/)
  // Le détail des tokens est sur le site, plus dans le panneau.
  expect(await ui.find({ type: 'Text', text: /Cache read|not measurable/ })).toBeUndefined()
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
  const five = await pane.find({ type: 'Text', text: /■ 5h/ })
  expect(five?.text).toMatch(/28%⁵/)
  await pane.unmount()

  // Un terminal ne dessine pas d'image : il garde les barres.
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await term.find({ type: 'Svg' })).toBeUndefined()
  expect((await term.find({ type: 'Text', text: /^5h/ }))?.text).toMatch(/█/)
  await term.unmount()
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

  expect((await ui.find({ type: 'Text', text: /^×2 until/ }))?.text).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /5h|5-hour/ })).toBeUndefined()
  await ui.unmount()
})

test('/bars lang fr switches every surface to French, keeps the choice, and the stored language is read back', async ($, on) => {
  const kept = new Map<string, unknown>()
  const hints: (string | undefined)[] = []
  on('session.usage', () => ({ value: USAGE }))
  on('clock.now', () => ({ value: 0 }))
  on('clock.every', () => ({ value: undefined }))
  on('store.get', (_, e) => ({ value: kept.get(e.key) }))
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)

    return { value: undefined }
  })
  on('fs.read', () => ({ value: LATEST }))
  on('ui.panes', () => ({ value: [] }))
  on('command.register', (_, e) => {
    hints.push(e.argumentHint)

    return { value: { command: 'bars' } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect((await $.command.run({ ...RUN, args: 'lang de' })).text).toMatch(/Unknown language: de/)
  expect(kept.has('lang')).toBe(false)
  expect((await $.command.run({ ...RUN, args: 'lang fr' })).text).toMatch(/français/)
  expect(kept.get('lang')).toBe('fr')
  expect(hints[hints.length - 1]).toMatch(/panneau/)

  // Une nouvelle session relit la langue gardée.
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const five = await band.find({ type: 'Text', text: /5 h/ })
  expect(five?.text).toMatch(/\d\dh\d\d \(2h30\)/)
  expect(five?.text).toMatch(/\+22%⁵ marge/)
  expect(await band.find({ type: 'Text', text: /Semaine/ })).toBeTruthy()
  await band.unmount()

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await pane.findAll({ type: 'Svg' })).map(x => String(x.props.alt))).toContain("Coût d'une fenêtre 5 h pleine : 13,3 %⁷")

  // Le bouton du panneau ramène l'anglais.
  await pane.press({ key: 'lang-en' })
  expect(kept.get('lang')).toBe('en')
  expect(await pane.find({ type: 'Text', text: /API cost, 7 days/ })).toBeTruthy()
  await pane.unmount()
})

test('/bars pace is the English name of the rythme version', async ($, on) => {
  const kept = new Map<string, unknown>()
  on('store.set', (_, e) => {
    kept.set(e.key, e.value)

    return { value: undefined }
  })
  expect((await $.command.run({ ...RUN, args: 'pace' })).text).toMatch(/Pace version/)
  expect(kept.get('variant')).toBe('rythme')
})

test('the tracker button opens the site, and says so when the tracker is not running', async ($, on) => {
  const ran: string[][] = []
  const toasts: string[] = []
  let isUp = true
  on('session.usage', () => ({ value: USAGE }))
  on('clock.now', () => ({ value: 0 }))
  on('http.fetch', () => ({ value: { ok: isUp, status: isUp ? 200 : 503, headers: {}, text: LATEST } }))
  on('process.run', (_, e) => {
    ran.push([...e.argv])

    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.toast', (_, e) => {
    toasts.push(JSON.stringify(e))

    return { value: undefined }
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'site-0' })
  expect(ran).toEqual([['xdg-open', 'http://127.0.0.1:8765/web/index.html']])

  isUp = false
  // Après un clic, c'est un autre bouton : l'ancien ne retient plus le focus ni le défilement.
  expect(await ui.find({ key: 'site-0' })).toBeUndefined()
  await ui.press({ key: 'site-1' })
  expect(ran.length).toBe(1)
  expect(toasts.join()).toMatch(/not running/)
  await ui.unmount()
})

test('two drawings within the same minute are identical, and every image says its size', async ($, on) => {
  let now = 60_000
  on('session.usage', () => ({ value: USAGE }))
  on('clock.now', () => ({ value: now }))
  on('clock.every', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('fs.read', () => ({ value: LATEST }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const draw = async () => {
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const images = (await ui.findAll({ type: 'Svg' })).map(x => x.props)
    await ui.unmount()

    return images
  }

  const first = await draw()
  now += 41_234
  expect(first.length).toBeGreaterThan(3)
  expect(await draw()).toEqual(first)
  expect(first.every(p => Number(p.width) > 0 && Number(p.height) > 0)).toBe(true)
})

/** Un moteur minimal pour les mises à jour : un store, GitHub et le serveur local du tracker. */
const updatesEngine = (on: Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[1], published: string, site: unknown = null) => {
  const seen = { now: 100 * 86_400_000, kept: new Map<string, unknown>(), asked: 0, toasts: [] as string[], copied: [] as string[] }
  on('session.usage', () => ({ value: USAGE }))
  on('clock.now', () => ({ value: seen.now }))
  on('store.get', (_, e) => ({ value: seen.kept.get(e.key) }))
  on('store.set', (_, e) => {
    seen.kept.set(e.key, e.value)

    return { value: undefined }
  })
  on('fs.read', (_, e) => {
    if (e.path.endsWith('plugin.json')) {
      return { value: JSON.stringify({ version: '0.9.0' }) }
    }

    throw new Error('ENOENT')
  })
  on('http.fetch', (_, e) => {
    const isGithub = e.url.startsWith('https://raw.githubusercontent.com/')
    seen.asked += isGithub ? 1 : 0
    const text = isGithub ? published : e.url.endsWith('/api/v1/update') && site ? JSON.stringify(site) : null

    return { value: { ok: text !== null, status: text === null ? 503 : 200, headers: {}, text: text ?? '' } }
  })
  on('ui.toast', (_, e) => {
    seen.toasts.push(JSON.stringify(e))

    return { value: undefined }
  })
  on('ui.copy', (_, e) => {
    seen.copied.push(e.text)

    return { value: { isCopied: true } }
  })

  return seen
}

test('a new version of the mod or of the tracker is announced once, with the command to copy', async ($, on) => {
  const seen = updatesEngine(on, JSON.stringify({ version: '0.10.0' }), { current: '1.3.0', latest: '1.4.0', available: true })

  // 0.10 est plus récent que 0.9 : on compare des nombres.
  expect((await $.command.run({ ...RUN, args: 'updates' })).text).toMatch(/tracker-bars 0\.10\.0 .*0\.9\.0[^]*1\.4\.0/)
  expect(seen.toasts.length).toBe(2)
  await $.command.run({ ...RUN, args: 'updates' })
  expect(seen.toasts.length).toBe(2)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'copy-mod' })
  await ui.press({ key: 'copy-site' })
  expect(seen.copied).toEqual(['claude plugin marketplace update audr1c; claude plugin update tracker-bars@audr1c', 'python app/run.py update'])
  await ui.unmount()
})

test('GitHub is read once a day at most, never when turned off, and an odd answer is ignored', async ($, on) => {
  const seen = updatesEngine(on, '<html>404')
  await $.command.run({ ...RUN, args: 'updates on' })
  await $.command.run({ ...RUN, args: 'updates on' })
  expect(seen.asked).toBe(1)
  seen.now += 86_400_000
  await $.command.run({ ...RUN, args: 'updates on' })
  expect(seen.asked).toBe(2)
  expect((await $.command.run({ ...RUN, args: 'updates' })).text).toMatch(/no newer version/)

  seen.now += 86_400_000
  const before = seen.asked
  expect((await $.command.run({ ...RUN, args: 'maj off' })).text).toMatch(/off/)
  await $.command.run({ ...RUN, args: 'updates' })
  expect(seen.asked).toBe(before)
  expect(seen.toasts).toEqual([])
})

test('without the tracker, the pane offers its install command and its guide', async ($, on) => {
  const seen = updatesEngine(on, '{}')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'copy-install' })
  expect(seen.copied.join()).toMatch(/^git clone https:\/\/github\.com\/Audr1c\/QuotaClaude\.git/)
  expect((await ui.find({ type: 'Link' }))?.props.href).toMatch(/^https:\/\/github\.com\/Audr1c\/QuotaClaude/)
  await ui.unmount()
})
