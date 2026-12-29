import { expect, mock, test } from 'claude-code/testing'

import { isMarketplaceCopy } from './register'

const BAND = {
  plugin: 'usage-bars',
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
  plugin: 'usage-bars',
  component: 'Pane',
  requestId: 'usage-bars',
  props: {
    title: 'Claude Usage Plugin',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const RUN = { command: 'bars', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } } as const

/** Les clés des boutons dessinés, par bouton (la clé sans le compte de ses clics). */
const buttonKeys = async (ui: { findAll: (q: { type: 'Button' }) => Promise<{ key?: unknown }[]> }) =>
  Object.fromEntries((await ui.findAll({ type: 'Button' })).map(b => [String(b.key).replace(/-\d+$/, ''), String(b.key)]))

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
    plugin: 'usage-bars',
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
  await pane.press({ key: 'lang-en-0' })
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
  // `claude` répond, sans installation de la marketplace : le verdict ne dépend pas du dossier d'où tournent les tests.
  on('process.run', () => ({ value: { exitCode: 0, stdout: '[]', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))

  // 0.10 est plus récent que 0.9 : on compare des nombres.
  expect((await $.command.run({ ...RUN, args: 'updates' })).text).toMatch(/Claude Usage Plugin 0\.10\.0 .*0\.9\.0[^]*1\.4\.0/)
  expect(seen.toasts.length).toBe(2)
  await $.command.run({ ...RUN, args: 'updates' })
  expect(seen.toasts.length).toBe(2)

  // Aucune installation de la marketplace : copie locale, sans bouton d'installation.
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /does not come from the marketplace/ })).toBeTruthy()
  expect((await buttonKeys(ui))['install-mod']).toBeUndefined()
  await ui.press({ key: 'copy-site-0' })
  expect(seen.copied).toEqual(['python app/run.py update'])
  expect((await buttonKeys(ui))['copy-site']).toBe('copy-site-1')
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
  expect((await $.command.run({ ...RUN, args: 'updates' })).text).toMatch(/check failed/)

  seen.now += 86_400_000
  const before = seen.asked
  expect((await $.command.run({ ...RUN, args: 'maj off' })).text).toMatch(/off/)
  expect(seen.asked).toBe(before)
  // Demandée à la main, la recherche marche même coupée.
  await $.command.run({ ...RUN, args: 'updates' })
  expect(seen.asked).toBeGreaterThan(before)
  expect(seen.toasts).toEqual([])
})

test('without the tracker, the pane offers its install command and its guide', async ($, on) => {
  const seen = updatesEngine(on, '{}')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'copy-install-0' })
  expect(seen.copied.join()).toMatch(/^git clone https:\/\/github\.com\/Audr1c\/claude-usage\.git; python claude-usage\/app\/run\.py$/)
  expect((await ui.find({ type: 'Link' }))?.props.href).toMatch(/^https:\/\/github\.com\/Audr1c\/claude-usage#/)
  await ui.unmount()
})

type On = Parameters<typeof updatesEngine>[0]

/** Le moteur des mises à jour, plus un faux `claude plugin` : rien n'est lancé pour de vrai. */
const installEngine = (on: On, published = '0.10.0') => {
  const clock = mock.clock(on, { now: 100 * 86_400_000 })
  const cli = {
    ran: [] as { argv: string[]; cwd?: string; timeoutMs?: number }[],
    root: '',
    /** `folder` : la copie vient d'un dossier local ; `missing` : pas de `claude` ; `fail` : code de sortie 1. */
    mode: 'market' as 'market' | 'folder' | 'missing' | 'fail',
    scopes: [{ scope: 'user' }] as { scope: string; projectPath?: string }[],
    newVersion: published,
    hold: null as Promise<void> | null,
  }
  const seen = { kept: new Map<string, unknown>(), toasts: [] as string[], copied: [] as string[], isOffline: false, asked: 0 }
  const result = (exitCode: number, stdout: string) => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
  on('session.usage', () => ({ value: USAGE }))
  on('session.root', () => ({ value: '/work/app' }))
  on('store.get', (_, e) => ({ value: seen.kept.get(e.key) }))
  on('store.set', (_, e) => {
    seen.kept.set(e.key, e.value)

    return { value: undefined }
  })
  on('fs.read', (_, e) => {
    if (e.path.endsWith('plugin.json')) {
      cli.root = e.path.slice(0, -'/.claude-plugin/plugin.json'.length)

      return { value: JSON.stringify({ version: '0.9.0' }) }
    }

    throw new Error('ENOENT')
  })
  on('http.fetch', (_, e) => {
    if (seen.isOffline) {
      throw new Error('offline')
    }

    const isGithub = e.url.startsWith('https://raw.githubusercontent.com/')
    seen.asked += isGithub ? 1 : 0

    return { value: { ok: isGithub, status: isGithub ? 200 : 503, headers: {}, text: JSON.stringify({ version: published }) } }
  })
  on('process.run', async (_, e) => {
    cli.ran.push({ argv: [...e.argv], cwd: e.init?.cwd, timeoutMs: e.init?.timeoutMs })

    if (cli.mode === 'missing') {
      return { deny: 'spawn claude ENOENT' }
    }

    if (e.argv[2] === 'list') {
      // Dossier local : aucune installation de la marketplace, quel que soit le dossier d'où tournent les tests.
      const installed = cli.mode === 'folder' ? [] : cli.scopes.map(s => ({ id: 'usage-bars@audr1c', installPath: cli.root, ...s }))

      return result(0, JSON.stringify([...installed, { id: 'usage-bars@inline', scope: 'session', installPath: cli.root }]))
    }

    await cli.hold

    if (cli.mode === 'fail') {
      return result(1, `noise\n${JSON.stringify({ outcome: 'failed', message: 'Cloning…\nFailed to refresh marketplace' })}\n`)
    }

    return result(0, JSON.stringify({ outcome: 'ok', newVersion: cli.newVersion }))
  })
  on('ui.toast', (_, e) => {
    seen.toasts.push(JSON.stringify(e))

    return { value: undefined }
  })
  on('ui.copy', (_, e) => {
    seen.copied.push(e.text)

    return { value: { isCopied: true } }
  })
  const writes = () => cli.ran.filter(r => r.argv[2] !== 'list').map(r => r.argv.slice(2).join(' '))

  return { clock, cli, seen, writes }
}

const UPDATE_RUN = ['marketplace update audr1c --json', 'update usage-bars@audr1c --scope user --json']

test('the panel shows the installed version, checks on click, and installs only on a second click', async ($, on) => {
  const { clock, cli, seen, writes } = installEngine(on)
  seen.kept.set('updateCheck', false)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Claude Usage Plugin 0\.9\.0 · not checked yet/ })).toBeTruthy()
  expect((await buttonKeys(ui))['install-mod']).toBeUndefined()

  await ui.press({ key: 'check-0' })
  await clock.advance(0)
  expect(await ui.find({ type: 'Text', text: /checked just now · 0\.10\.0 available/ })).toBeTruthy()
  // La recherche prévient, elle n'installe pas.
  expect(writes()).toEqual([])
  expect((await buttonKeys(ui))['copy-mod']).toBeUndefined()

  await ui.press({ key: 'install-mod-0' })
  await clock.advance(0)
  expect(writes()).toEqual(UPDATE_RUN)
  expect(cli.ran.every(r => r.argv[0] === 'claude' && Number(r.timeoutMs) > 0)).toBe(true)
  expect(cli.ran.some(r => r.argv.includes('-y') || r.argv.includes('--accept-command'))).toBe(false)
  expect(await ui.find({ type: 'Text', text: /0\.10\.0 installed\. Type \/reload-plugins/ })).toBeTruthy()
  expect((await buttonKeys(ui))['install-mod']).toBeUndefined()
  expect(seen.toasts.join()).toMatch(/reload-plugins/)
  await ui.unmount()
})

test('a second click while installing does nothing, from the panel or the command', async ($, on) => {
  const { clock, cli, writes } = installEngine(on)
  let release = () => {}
  cli.hold = new Promise<void>(done => {
    release = done
  })
  await $.command.run({ ...RUN, args: 'update' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'install-mod-0' })
  await clock.advance(0)
  expect(await ui.find({ type: 'Text', text: /Installing Claude Usage Plugin 0\.10\.0/ })).toBeTruthy()
  expect((await buttonKeys(ui))['install-mod']).toBeUndefined()
  expect((await $.command.run({ ...RUN, args: 'update install' })).text).toMatch(/already/)
  release()
  await clock.advance(0)
  expect(writes()).toEqual(UPDATE_RUN)
  await ui.unmount()
})

test('a failed install gives a short reason and the command to copy', async ($, on) => {
  const { clock, cli, seen } = installEngine(on)
  await $.command.run({ ...RUN, args: 'update' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  for (const [i, mode, reason] of [[0, 'fail', /Update failed: Failed to refresh marketplace$/], [1, 'missing', /`claude` was not found/]] as const) {
    cli.mode = mode
    await ui.press({ key: `install-mod-${i}` })
    await clock.advance(0)
    expect(await ui.find({ type: 'Text', text: reason })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /noise|Cloning/ })).toBeUndefined()
  }

  await ui.press({ key: 'copy-mod-0' })
  expect(seen.copied).toEqual(['claude plugin marketplace update audr1c; claude plugin update usage-bars@audr1c'])
  expect((await buttonKeys(ui))['copy-mod']).toBe('copy-mod-1')

  // Sortie 0 mais version inchangée : ce n'est pas une réussite.
  cli.mode = 'market'
  cli.newVersion = '0.9.0'
  await ui.press({ key: 'install-mod-2' })
  await clock.advance(0)
  expect(await ui.find({ type: 'Text', text: /no newer version yet/ })).toBeTruthy()
  await ui.unmount()
})

test('a clicked button of the panel gets a new key, the others keep theirs, even when nothing changes', async ($, on) => {
  installEngine(on)
  on('ui.panes', () => ({ value: [] }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  // `install-mod`, `copy-mod` et `copy-site` sont vérifiés par les tests des mises à jour.
  await $.command.run({ ...RUN, args: 'update' })
  let ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const expected = await buttonKeys(ui)
  expect(Object.keys(expected).sort()).toEqual(
    ['check', 'copy-install', 'install-mod', 'lang-en', 'lang-fr', 'reload', 'set-detail', 'set-mini', 'set-off', 'set-rythme', 'site'],
  )

  // La version et la langue déjà choisies, un site éteint, un relevé introuvable : rien ne change que la clé.
  for (const id of ['site', 'reload', 'copy-install', 'check', 'set-rythme', 'set-mini', 'lang-en', 'reload']) {
    await ui.press({ key: expected[id]! })
    expected[id] = `${id}-${Number(expected[id]!.split('-').pop()) + 1}`
    expect(await buttonKeys(ui)).toEqual(expected)
    // Stable d'un dessin à l'autre.
    await ui.unmount()
    ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    expect(await buttonKeys(ui)).toEqual(expected)
  }

  await ui.unmount()
})

test('each install that applies to this project is updated in its own scope',async ($, on) => {
  const { clock, cli, writes } = installEngine(on)
  cli.scopes = [{ scope: 'local', projectPath: '/work/app' }, { scope: 'project', projectPath: '/work/other' }]
  expect((await $.command.run({ ...RUN, args: 'maj installer' })).text).toMatch(/Installing/)
  await clock.advance(0)
  expect(writes()).toEqual(['marketplace update audr1c --json', 'update usage-bars@audr1c --scope local --json'])
  expect(cli.ran[cli.ran.length - 1]?.cwd).toBe('/work/app')
  expect((await $.command.run({ ...RUN, args: 'update install' })).text).toMatch(/installed/)
})

test('only an installation or a cached copy comes from the marketplace', () => {
  const folder = '/home/x/dev/usage-bars'
  const cache = '/home/x/.claude/plugins/cache/audr1c/usage-bars/0.9.0'
  const other = '/elsewhere/cache/audr1c/usage-bars/0.8.0'

  expect([isMarketplaceCopy(folder, []), isMarketplaceCopy(folder, [other]), isMarketplaceCopy(folder, null)]).toEqual([false, false, false])
  expect([isMarketplaceCopy(cache, []), isMarketplaceCopy(cache, [other]), isMarketplaceCopy(cache, null)]).toEqual([false, true, true])
  expect([isMarketplaceCopy(folder, [`${folder}/`]), isMarketplaceCopy('C:\\x\\usage-bars', ['C:/x/usage-bars'])]).toEqual([true, true])
})

test('a copy from a local folder keeps the check, without an install button, in both languages', async ($, on) => {
  const { clock, cli, seen, writes } = installEngine(on)
  cli.mode = 'folder'
  on('ui.panes', () => ({ value: [] }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  expect((await $.command.run({ ...RUN, args: 'update install' })).text).toMatch(/local folder/)
  expect((await $.command.run({ ...RUN, args: 'update' })).text).toMatch(/0\.10\.0 .*local folder/)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await buttonKeys(ui))['install-mod']).toBeUndefined()
  await ui.press({ key: 'lang-fr-0' })
  expect(await ui.find({ type: 'Text', text: /dossier local/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /vérifié à l'instant · 0\.10\.0 disponible/ })).toBeTruthy()

  seen.isOffline = true
  await clock.advance(5 * 60_000)
  await ui.press({ key: 'check-0' })
  await clock.advance(0)
  expect(await ui.find({ type: 'Text', text: /échec de la vérification/ })).toBeTruthy()
  expect(writes()).toEqual([])
  await ui.unmount()
})

test('the French panel says when the mod is up to date, and how long ago it checked', async ($, on) => {
  const { clock, seen } = installEngine(on, '0.9.0')
  on('ui.panes', () => ({ value: [] }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  await $.command.run({ ...RUN, args: 'lang fr' })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'check-0' })
  await clock.advance(0)
  expect(await ui.find({ type: 'Text', text: /vérifié à l'instant · à jour/ })).toBeTruthy()
  expect((await $.command.run({ ...RUN, args: 'maj installer' })).text).toMatch(/pas de version plus récente/)
  expect(seen.asked).toBe(2)
  await clock.advance(7 * 60_000)
  await ui.press({ key: 'lang-fr-0' })
  expect(await ui.find({ type: 'Text', text: /vérifié il y a 7 min/ })).toBeTruthy()
  await ui.unmount()
})

// Une compaction laisse au moins un message.
const SUMMARY = [{ role: 'user' as const, text: 'summary', toolUses: [] }]

/** Démarre à 25 % de contexte, compacte, puis rend les textes des images du panneau. */
const compacted = async (
  $: Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[0],
  on: On,
  answer: { skip?: string; tokensBefore?: number; tokensAfter?: number },
  trigger: 'manual' | 'precompute' = 'manual',
  agentId?: string,
) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(JSON.stringify(e))

    return { value: undefined }
  })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.usage', () => ({ value: USAGE }))
  on('clock.now', () => ({ value: 0 }))
  on('clock.every', () => ({ value: undefined }))
  on('clock.after', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('fs.read', () => ({ value: LATEST }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.compact', () =>
    answer.skip === undefined
      ? { messages: SUMMARY, tokensBefore: answer.tokensBefore, tokensAfter: answer.tokensAfter }
      : { skip: answer.skip },
  )
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const result = await $.session.compact({ trigger, agentId, messages: SUMMARY })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const alts = (await ui.findAll({ type: 'Svg' })).map(x => String(x.props.alt))
  await ui.unmount()

  return { result, alts, toasts: toasts.join() }
}

/** Le texte de la ligne de contexte de la bande, et les images du panneau. */
const contextShown = async ($: Parameters<typeof compacted>[0]) => {
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const line = (await band.find({ type: 'Text', text: /Context|Ctx/ }))?.text ?? ''
  await band.unmount()
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const alts = (await pane.findAll({ type: 'Svg' })).map(x => String(x.props.alt))
  await pane.unmount()

  return { line, alts }
}

/** Un relevé où seul le quota bouge (`tokens` d'avant), ou un nouveau. */
const measure = ($: Parameters<typeof compacted>[0], tokens: number, percent: number, week: number) =>
  $.session.measure({
    context: { window: 200000, tokens, percent },
    rateLimits: [USAGE.rateLimits[0]!, { kind: 'seven_day', percentUsed: week }],
    changed: [],
  })

test('a quota measure after a compaction keeps the low figure, until a real one replaces it', async ($, on) => {
  await compacted($, on, { tokensBefore: 714000, tokensAfter: 33000 })
  expect((await contextShown($)).line).toMatch(/17% +714k → 33k\/200k/)

  await measure($, 50000, 25, 31)
  const stale = await contextShown($)
  expect(stale.line).toMatch(/17% +714k → 33k\/200k/)
  expect(stale.alts[0]).toMatch(/Week 31%/)

  await measure($, 40000, 20, 31)
  const fresh = await contextShown($)
  expect(fresh.line).toMatch(/20%/)
  expect(fresh.line).not.toMatch(/→/)
})

test('a compaction is announced with both sizes, in the language chosen', async ($, on) => {
  const { toasts } = await compacted($, on, { tokensBefore: 714000, tokensAfter: 33000 })
  expect(toasts).toContain('Compacted: 714k → 33k tokens (−95%)')
})

test('the French compaction toast', async ($, on) => {
  on('store.set', () => ({ value: undefined }))
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(JSON.stringify(e))

    return { value: undefined }
  })
  on('session.usage', () => ({ value: USAGE }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  on('session.compact', () => ({ messages: SUMMARY, tokensBefore: 714000, tokensAfter: 33000 }))
  await $.command.run({ ...RUN, args: 'lang fr' })
  await $.session.compact({ trigger: 'manual', messages: SUMMARY })
  expect(toasts.join()).toContain('Compacté : 714k → 33k tokens (−95 %)')
})

test('the compaction note is not in the mini band', async ($, on) => {
  await compacted($, on, { tokensBefore: 714000, tokensAfter: 33000 })
  await $.command.run({ ...RUN, args: 'mini' })
  const { line } = await contextShown($)
  expect(line).toMatch(/17%/)
  expect(line).not.toMatch(/→/)
})

test('no toast nor note when a size is missing', async ($, on) => {
  const { toasts } = await compacted($, on, { tokensBefore: 714000 })
  expect(toasts).not.toContain('Compacted')
  expect((await contextShown($)).line).not.toMatch(/→/)
})

test("a subagent's compaction changes nothing", async ($, on) => {
  const { toasts } = await compacted($, on, { tokensBefore: 714000, tokensAfter: 33000 }, 'manual', 'a1')
  expect(toasts).not.toContain('Compacted')
  expect((await contextShown($)).line).toMatch(/25%/)
})

test('after a compaction the context bar shows the new size, and the quota windows stay', async ($, on) => {
  const { result, alts } = await compacted($, on, { tokensAfter: 10000 })
  expect(result).toEqual({ messages: SUMMARY, tokensAfter: 10000 })
  expect(alts).toContain('Context : 5%')
  expect(alts[0]).toMatch(/Week 29%, 5h 28%/)
})

test('a skipped compaction leaves the context bar as it was', async ($, on) => {
  const { alts } = await compacted($, on, { skip: 'blocked' })
  expect(alts).toContain('Context : 25%')
})

test('a precompute installs nothing, so the context bar does not move', async ($, on) => {
  const { alts } = await compacted($, on, { tokensAfter: 10000 }, 'precompute')
  expect(alts).toContain('Context : 25%')
})

test('a compaction without a size hides the context bar rather than keep the old figure', async ($, on) => {
  const { alts } = await compacted($, on, {})
  expect(alts.some(a => a.startsWith('Context'))).toBe(false)
  expect(alts[0]).toMatch(/Week 29%, 5h 28%/)
})

/** Démarre avec une fenêtre de 1M et le détail de contexte donné, puis laisse passer la lecture différée. */
const sized = async (
  $: Parameters<typeof compacted>[0],
  on: On,
  breakdown: { rawMaxTokens: number; autoCompactThreshold?: number; isAutoCompactEnabled: boolean } | 'fails',
  at?: { now: number; resetsAt: string[] },
) => {
  const clock = mock.clock(on, { now: at?.now ?? 0 })
  const context = { window: 1000000, tokens: 230000, percent: 23 }
  const rateLimits = [
    { ...USAGE.rateLimits[0]!, ...(at ? { resetsAt: at.resetsAt[0] } : {}) },
    { kind: 'seven_day', percentUsed: 29, resetsAt: at?.resetsAt[1] ?? new Date(4 * 86_400_000).toISOString() },
  ]
  const asked: string[] = []
  on('session.usage', (_, e) => {
    if (e.breakdown === undefined) {
      return { value: { ...USAGE, context, rateLimits } }
    }

    asked.push(e.breakdown)

    if (breakdown === 'fails') {
      throw new Error('no breakdown')
    }

    return { value: { ...USAGE, rateLimits, context: { ...context, breakdown: breakdown as never } } }
  })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('fs.read', () => ({ value: LATEST }))
  on('command.register', () => ({ value: { command: 'bars' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.compact', () => ({ messages: SUMMARY, tokensBefore: 714000, tokensAfter: 33000 }))
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await clock.advance(0)

  return { clock, asked }
}

const AUTO = { rawMaxTokens: 400000, autoCompactThreshold: 367000, isAutoCompactEnabled: true }

test('the context line gives the tokens against the compaction window, with its mark and no slack', async ($, on) => {
  const { asked } = await sized($, on, AUTO)
  const { line } = await contextShown($)
  expect(line).toMatch(/23% +230k\/400k \(max 1M\) +left 5\.4 f%⁵/)
  expect(line).toMatch(/[⡇⢸]/)
  expect(line).not.toMatch(/slack/)
  expect(asked).toEqual(['summary'])

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await pane.find({ type: 'Text', text: /tokens/ }))?.text).toMatch(/230k \/ 400k tokens · max 1M/)
  expect((await pane.find({ type: 'Text', text: /■ Context/ }))?.text).toMatch(/[▌▐]/)
  await pane.unmount()
})

for (const [name, breakdown] of [
  ['no smaller window', { rawMaxTokens: 1000000, autoCompactThreshold: 967000, isAutoCompactEnabled: true }],
  ['auto-compaction off', { rawMaxTokens: 400000, isAutoCompactEnabled: false }],
  ['a failed breakdown', 'fails'],
] as const) {
  test(`${name}: tokens against the model window, without a mark`, async ($, on) => {
    await sized($, on, breakdown)
    const { line } = await contextShown($)
    expect(line).toMatch(/23% +230k\/1M +left/)
    expect(line).not.toMatch(/max|[⡇⢸]|slack/)
  })
}

test('after a compaction the sizes are given against the compaction window', async ($, on) => {
  const { clock } = await sized($, on, AUTO)
  await $.session.compact({ trigger: 'manual', messages: SUMMARY })
  await clock.advance(0)
  const { line } = await contextShown($)
  expect(line).toMatch(/3% +714k → 33k\/400k +left/)
  expect(line).not.toMatch(/max|slack/)
})

test('slack and left start at the same column, even when the context size is the widest', async ($, on) => {
  // Heure locale : « 17:30 (2h58m) » et « Sat 19:00 (4d4h) », plus étroits que « 230k/400k (max 1M) ».
  const now = new Date(2026, 11, 29, 14, 32).getTime()
  const resetsAt = [new Date(2026, 11, 29, 17, 30), new Date(2027, 0, 2, 19, 0)].map(d => d.toISOString())
  await sized($, on, AUTO, { now, resetsAt })
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const line = async (label: RegExp) => (await band.find({ type: 'Text', text: label }))?.text ?? ''
  const [five, week, context] = [await line(/^5h/), await line(/^Week/), await line(/^Context/)]
  expect(five).toMatch(/\(2h58m\)/)
  expect(week).toMatch(/Sat 19:00/)
  expect(context).toMatch(/230k\/400k \(max 1M\)  left/)

  // La colonne « slack » : deux espaces puis l'écart calé sur 3 caractères, avant son unité.
  const slack = (text: string) => text.search(/%[⁵⁷] slack/) - 5
  expect(slack(five)).toBe(context.indexOf('  left'))
  expect(slack(week)).toBe(context.indexOf('  left'))
  await band.unmount()
})

test('the mini band has the compaction mark and no text', async ($, on) => {
  await sized($, on, AUTO)
  await $.command.run({ ...RUN, args: 'mini' })
  const { line } = await contextShown($)
  expect(line).toMatch(/[⡇⢸]/)
  expect(line).not.toMatch(/230k|max|slack/)
})
