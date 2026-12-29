// Les mises à jour : la recherche quotidienne, le panneau, la commande, l'installation. Rien n'est lancé pour de vrai.
import { expect, mock, test } from 'claude-code/testing'

import { modelColor } from './format'
import { LOCALES } from './locales'
import { followKeys } from './test-keys'
import { isMarketplaceCopy } from './updates'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Team', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const COMMAND = 'claude plugin marketplace update audr1c; claude plugin update equipe@audr1c'
const UPDATE_RUN = ['marketplace update audr1c --json', 'update equipe@audr1c --scope user --json']
const DAY = 24 * 3600_000

const world = (on: any, published = '0.7.0') => {
  const clock = mock.clock(on, { now: 100 * DAY })
  const cli = {
    ran: [] as { argv: string[]; cwd?: string; timeoutMs?: number }[],
    root: '',
    /** `folder` : la copie vient d'un dossier local ; `missing` : pas de `claude` ; `fail` : code de sortie 1. */
    mode: 'market' as 'market' | 'folder' | 'missing' | 'fail',
    scopes: [{ scope: 'user' }] as { scope: string; projectPath?: string }[],
    newVersion: published,
    hold: null as Promise<void> | null,
  }
  const seen = { kept: new Map<string, unknown>(), toasts: [] as string[], copied: [] as string[], isOffline: false, asked: 0, urls: [] as string[] }
  const result = (exitCode: number, stdout: string) => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })

  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: '/work/app' }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('command.run', () => ({ text: 'skill' }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  on('store.get', (_: any, e: any) => ({ value: seen.kept.get(e.key) }))
  on('store.set', (_: any, e: any) => {
    seen.kept.set(e.key, e.value)

    return { value: undefined }
  })
  on('fs.read', (_: any, e: any) => {
    cli.root = e.path.slice(0, -'/.claude-plugin/plugin.json'.length)

    return { value: JSON.stringify({ version: '0.6.0' }) }
  })
  on('http.fetch', (_: any, e: any) => {
    if (seen.isOffline) {
      return { deny: 'offline' }
    }

    seen.asked++
    seen.urls.push(e.url)

    return { value: { ok: true, status: 200, headers: {}, text: JSON.stringify({ version: published }) } }
  })
  on('process.run', async (_: any, e: any) => {
    cli.ran.push({ argv: [...e.argv], cwd: e.init?.cwd, timeoutMs: e.init?.timeoutMs })

    if (cli.mode === 'missing') {
      return { deny: 'spawn claude ENOENT' }
    }

    if (e.argv[2] === 'list') {
      // Dossier local : aucune installation de la marketplace, quel que soit le dossier d'où tournent les tests.
      const installed = cli.mode === 'folder' ? [] : cli.scopes.map(s => ({ id: 'equipe@audr1c', installPath: cli.root, ...s }))

      return result(0, JSON.stringify([...installed, { id: 'equipe@inline', scope: 'session', installPath: cli.root }]))
    }

    await cli.hold

    if (cli.mode === 'fail') {
      return result(1, `noise\n${JSON.stringify({ outcome: 'failed', message: 'Cloning…\nFailed to refresh marketplace' })}\n`)
    }

    return result(0, JSON.stringify({ outcome: 'ok', newVersion: cli.newVersion }))
  })
  on('ui.toast', (_: any, e: any) => {
    seen.toasts.push(JSON.stringify(e))

    return { value: undefined }
  })
  on('ui.copy', (_: any, e: any) => {
    seen.copied.push(e.text)

    return { value: { isCopied: true } }
  })
  const writes = () => cli.ran.filter(r => r.argv[2] !== 'list').map(r => r.argv.slice(2).join(' '))

  return { clock, cli, seen, writes }
}

type World = ReturnType<typeof world>

const start = async (w: World, $: any) => {
  await $.session.start({ cwd: '/tmp', surface: 'desktop', isInteractive: true })
  await w.clock.advance(100)
}

const command = async (w: World, $: any, args = '') => {
  const answer = await $.command.run({ command: 'equipe-update', args })

  await w.clock.advance(100)

  return answer.text as string
}

const has = async (ui: any, text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined

// L'horloge du test passe par chaque relevé d'une seconde : avancer d'une heure prend du temps réel.
const SLOW = { timeoutMs: 60_000 }
const HOUR = 3600_000

test('la recherche quotidienne prévient une fois par version, et n’installe rien', SLOW, async ($: any, on: any) => {
  const w = world(on)

  await start(w, $)
  expect(w.seen.asked).toBe(0)
  await w.clock.advance(3000)
  expect(w.seen.urls).toEqual(['https://raw.githubusercontent.com/Audr1c/claude-plugins-marketplace/main/plugins/equipe/.claude-plugin/plugin.json'])
  expect(w.seen.toasts.length).toBe(1)
  expect(w.seen.toasts[0]).toContain('equipe 0.7.0 is available (you have 0.6.0)')
  // Une heure plus tard : pas de nouvelle demande. Un jour après la dernière : une demande, sans seconde notification.
  await w.clock.advance(HOUR)
  expect(w.seen.asked).toBe(1)
  w.seen.kept.set('updateCheckedAt', 99 * DAY)
  await w.clock.advance(HOUR)
  expect(w.seen.asked).toBe(2)
  expect(w.seen.toasts.length).toBe(1)
  expect(w.writes()).toEqual([])
})

test('coupée, la recherche quotidienne se tait ; la recherche à la main reste possible', SLOW, async ($: any, on: any) => {
  const w = world(on)

  w.seen.kept.set('updateCheck', false)
  await start(w, $)
  await w.clock.advance(HOUR + 5000)
  expect(w.seen.asked).toBe(0)
  expect(await command(w, $)).toBe(LOCALES.en.update.searching)
  expect(w.seen.asked).toBe(1)
  expect(await command(w, $, 'on')).toBe(LOCALES.en.update.on)
  expect(w.seen.kept.get('updateCheck')).toBe(true)
  expect(await command(w, $, 'off')).toBe(LOCALES.en.update.off)
  expect(await command(w, $, 'now')).toBe(LOCALES.en.update.help)
})

test('le panneau montre la version, cherche au clic, et n’installe qu’au second clic', async ($: any, on: any) => {
  const w = world(on)

  w.seen.kept.set('updateCheck', false)
  await start(w, $)
  const ui = followKeys(await $.ui.mount({ ...PANE, surface: 'desktop' }))

  expect(await has(ui, /equipe 0\.6\.0 · not checked yet/)).toBe(true)
  expect(await ui.find({ key: 'update-install' })).toBe(undefined)
  // De vrais boutons : ni `plain` ni grisés.
  for (const key of ['settings-open', 'update-check']) {
    const button: any = await ui.find({ key })

    expect([button?.props.plain, button?.props.dimColor]).toEqual([undefined, undefined])
  }

  await ui.press({ key: 'update-check' })
  await w.clock.advance(100)
  expect(await has(ui, /checked just now · 0\.7\.0 available/)).toBe(true)
  // Une nouvelle clé après un clic : le bouton ne garde pas le focus.
  expect(await ui.find({ key: 'update-check~1' })).toBeDefined()
  expect(w.writes()).toEqual([])
  await ui.press({ key: 'update-install' })
  await w.clock.advance(100)
  expect(w.writes()).toEqual(UPDATE_RUN)
  expect(w.cli.ran.every(r => r.argv[0] === 'claude' && Number(r.timeoutMs) > 0)).toBe(true)
  expect(w.cli.ran.some(r => r.argv.includes('-y') || r.argv.includes('--accept-command'))).toBe(false)
  expect(await has(ui, /equipe 0\.7\.0 installed\. Type \/reload-plugins/)).toBe(true)
  expect(await ui.find({ key: 'update-install' })).toBe(undefined)
  await ui.unmount()
})

test('pendant l’installation, ni second clic ni seconde commande', async ($: any, on: any) => {
  const w = world(on)
  let release = () => {}

  w.cli.hold = new Promise<void>(done => {
    release = done
  })
  await start(w, $)
  await command(w, $)
  const ui = followKeys(await $.ui.mount({ ...PANE, surface: 'desktop' }))

  await ui.press({ key: 'update-install' })
  await w.clock.advance(100)
  expect(await has(ui, /Installing equipe 0\.7\.0/)).toBe(true)
  expect(await ui.find({ key: 'update-install' })).toBe(undefined)
  expect(await command(w, $, 'install')).toBe(LOCALES.en.update.already)
  release()
  await w.clock.advance(100)
  expect(w.writes()).toEqual(UPDATE_RUN)
  await ui.unmount()
})

test('un échec donne une raison courte et la commande à copier', async ($: any, on: any) => {
  const w = world(on)

  await start(w, $)
  await command(w, $)
  const ui = followKeys(await $.ui.mount({ ...PANE, surface: 'desktop' }))

  for (const [mode, reason] of [['fail', /^Update failed: Failed to refresh marketplace$/], ['missing', /`claude` was not found/]] as const) {
    w.cli.mode = mode
    await ui.press({ key: 'update-install' })
    await w.clock.advance(100)
    expect(await has(ui, reason)).toBe(true)
    expect(await has(ui, /noise|Cloning/)).toBe(false)
  }

  await ui.press({ key: 'update-copy' })
  expect(w.seen.copied).toEqual([COMMAND])
  // Sortie 0 mais version inchangée : ce n'est pas une réussite.
  w.cli.mode = 'market'
  w.cli.newVersion = '0.6.0'
  await ui.press({ key: 'update-install' })
  await w.clock.advance(100)
  expect(await has(ui, /no newer version yet/)).toBe(true)
  await ui.unmount()
})

test('/equipe update et maj installer, dans la portée qui vaut pour le projet ; une phrase reste une tâche', async ($: any, on: any) => {
  const w = world(on)
  const run = (args: string) => $.command.run({ command: 'equipe:equipe', args })

  w.cli.scopes = [{ scope: 'local', projectPath: '/work/app' }, { scope: 'project', projectPath: '/work/other' }]
  await start(w, $)
  expect((await run('update the README')).text).toBe('skill')
  expect((await run('maj de la doc')).text).toBe('skill')
  expect(w.seen.asked).toBe(0)
  expect((await run('update')).text).toBe(LOCALES.en.update.searching)
  await w.clock.advance(100)
  expect(w.writes()).toEqual([])
  expect((await run('maj installer')).text).toBe(LOCALES.en.update.searching)
  await w.clock.advance(100)
  expect(w.writes()).toEqual(['marketplace update audr1c --json', 'update equipe@audr1c --scope local --json'])
  expect(w.cli.ran.at(-1)?.cwd).toBe('/work/app')
})

test('seule une installation ou une copie du cache vient de la marketplace', () => {
  const folder = '/home/x/dev/equipe'
  const cache = '/home/x/.claude/plugins/cache/audr1c/equipe/0.6.0'
  const other = '/elsewhere/cache/audr1c/equipe/0.5.0'

  expect([isMarketplaceCopy(folder, []), isMarketplaceCopy(folder, [other]), isMarketplaceCopy(folder, null)]).toEqual([false, false, false])
  expect([isMarketplaceCopy(cache, []), isMarketplaceCopy(cache, [other]), isMarketplaceCopy(cache, null)]).toEqual([false, true, true])
  expect([isMarketplaceCopy(folder, [`${folder}/`]), isMarketplaceCopy('C:\\x\\equipe', ['C:/x/equipe'])]).toEqual([true, true])
})

test('une copie locale est signalée, sans bouton d’installation, en français aussi', async ($: any, on: any) => {
  const w = world(on)

  w.cli.mode = 'folder'
  w.seen.kept.set('lang', 'fr')
  await start(w, $)
  await command(w, $, 'install')
  expect(w.seen.toasts.join()).toContain('dossier local')
  const ui = followKeys(await $.ui.mount({ ...PANE, surface: 'desktop' }))

  expect(await has(ui, /dossier local/)).toBe(true)
  expect(await has(ui, /vérifié à l'instant · 0\.7\.0 disponible/)).toBe(true)
  expect(await ui.find({ key: 'update-install' })).toBe(undefined)
  w.seen.isOffline = true
  await w.clock.advance(5 * 60_000)
  await ui.press({ key: 'update-check' })
  await w.clock.advance(100)
  expect(await has(ui, /échec de la vérification/)).toBe(true)
  expect(w.writes()).toEqual([])
  await ui.unmount()
})

test('ni le bouton ni la commande n’attendent une recherche qui ne répond pas', async ($: any, on: any) => {
  const clock = mock.clock(on, { now: 100 * DAY })
  const never = () => new Promise<never>(() => {})

  on('store.get', () => ({ value: undefined }))
  on('store.set', never)
  on('http.fetch', never)
  expect((await $.command.run({ command: 'equipe-update', args: '' })).text).toBe(LOCALES.en.update.searching)
  const ui = followKeys(await $.ui.mount({ ...PANE, surface: 'desktop' }))

  await ui.press({ key: 'update-check' })
  await clock.advance(100)
  expect(await ui.find({ key: 'update-check~1' })).toBeDefined()
  await ui.unmount()
})

test('la barre des modèles suit les couleurs choisies pour le lead, le codeur et l’éclaireur', () => {
  const chosen = { lead: '#111111', 'equipe:coder': '#222222', 'equipe:scout': '#333333' }

  expect(['Opus', 'Sonnet', 'Haiku', 'other'].map(m => modelColor(m, chosen))).toEqual(['#111111', '#222222', '#333333', '#8A8A8A'])
})
