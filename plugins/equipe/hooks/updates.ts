// Les mises à jour, comme dans tracker-bars. Le numéro publié est lu sur GitHub une fois par jour au plus, toutes
// sessions confondues : la date et la réponse sont dans le store. Rien n'est envoyé. La recherche ne fait que prévenir :
// seul un clic (ou `/equipe-update install`) installe. `off` coupe la recherche quotidienne, pas la recherche à la main.
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { Check, Install, Lang, NewVersion } from '../types'
import { LOCALES } from './locales'

const PLUGIN_NAME = 'equipe'
const MARKETPLACE = 'audr1c'
const PLUGIN_ID = `${PLUGIN_NAME}@${MARKETPLACE}`
const VERSION_URL = 'https://raw.githubusercontent.com/Audr1c/claude-plugins-marketplace/main/plugins/equipe/.claude-plugin/plugin.json'
const CHECK_EVERY = 24 * 3600_000
// `;` et non `&&` : le PowerShell livré avec Windows ne connaît pas `&&`.
export const UPDATE_COMMAND = 'claude plugin marketplace update audr1c; claude plugin update equipe@audr1c'

const newVersion = atom({ plugin: 'equipe', key: 'update' } as const, null as NewVersion | null)
const lastCheck = atom({ plugin: 'equipe', key: 'check' } as const, null as Check | null)
const installState = atom({ plugin: 'equipe', key: 'install' } as const, null as Install | null)
const language = atom({ plugin: 'equipe', key: 'lang' } as const, 'en' as Lang)

// Des déclarations `function` : l'application ne suit `$` au-delà d'un import que dans celles-ci.
async function texts($: EngineInterface) {
  try {
    return LOCALES[await read($, language)]
  } catch {
    return LOCALES.en
  }
}

/** « 0.10.2 » en nombres, ou null pour tout autre texte (une page d'erreur, par exemple). */
const versionOf = (v: unknown): number[] | null => {
  const m = typeof v === 'string' ? /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(v.trim()) : null

  return m ? m.slice(1).map(Number) : null
}

export const isNewer = (latest: unknown, current: unknown): boolean => {
  const [a, b] = [versionOf(latest), versionOf(current)]

  if (a === null || b === null) {
    return false
  }

  const at = a.findIndex((n, i) => n !== b[i])

  return at >= 0 && (a[at] ?? 0) > (b[at] ?? 0)
}

const versionIn = (text: string): string | null => {
  const v = (JSON.parse(text) as { version?: unknown }).version

  return typeof v === 'string' && versionOf(v) ? v.trim() : null
}

/** La version de la copie qui tourne, ou null. */
async function runningVersion($: EngineInterface): Promise<string | null> {
  try {
    return versionIn(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`))
  } catch {
    return null
  }
}

/** La version installée, et la date et le sort de la dernière recherche (toutes sessions confondues). */
async function snapshot($: EngineInterface): Promise<Omit<Check, 'isLocal'>> {
  const current = await runningVersion($)

  try {
    const checkedAt = await $.store.get('updateCheckedAt')

    return { current, checkedAt: typeof checkedAt === 'number' ? checkedAt : null, isFailed: (await $.store.get('updateFailed')) === true }
  } catch {
    return { current, checkedAt: null, isFailed: false }
  }
}

/** La version plus récente, ou null. Hors ligne : la dernière réponse connue. */
async function findNewer($: EngineInterface, isForced: boolean): Promise<NewVersion | null> {
  const now = await $.clock.now()
  const checkedAt = await $.store.get('updateCheckedAt')
  const kept = await $.store.get('updateLatest')
  let latest = typeof kept === 'string' ? kept : null

  if (isForced || typeof checkedAt !== 'number' || now - checkedAt >= CHECK_EVERY || checkedAt > now) {
    // Noté avant la demande : un échec compte aussi, et une autre session ouverte en même temps ne redemande pas.
    await $.store.set('updateCheckedAt', now)
    let found: string | null = null

    try {
      const res = await $.http.fetch(VERSION_URL, { timeoutMs: 5000 })
      found = res.ok ? versionIn(res.text) : null
    } catch {
      // Hors ligne ou GitHub en panne : demain.
    }

    latest = found ?? latest
    await $.store.set('updateLatest', latest)
    await $.store.set('updateFailed', found === null)
  }

  const current = await runningVersion($)

  return latest !== null && current !== null && isNewer(latest, current) ? { current, latest } : null
}

// ---------- installation ----------

/** Une installation telle que la donne `claude plugin list --json`. */
type Installed = { id: string; scope: string; installPath: string; projectPath?: string }

const normalPath = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '')

/** Le dossier est-il la copie que Claude Code range dans son cache : `…/cache/<marketplace>/<plugin>/<version>` ? */
const isCachePath = (root: string): boolean => new RegExp(`/cache/${MARKETPLACE}/${PLUGIN_NAME}/[^/]+$`).test(normalPath(root))

/** La dernière ligne non vide d'un texte, coupée court : rien d'autre d'une sortie de commande n'est montré. */
const lastLine = (text: string): string => {
  const line = text.split('\n').map(l => l.trim()).filter(l => l !== '').pop() ?? ''

  return line.length > 140 ? `${line.slice(0, 139)}…` : line
}

/** La ligne JSON que `--json` écrit en dernier, ou un objet vide. */
const jsonLine = (stdout: string): { message?: unknown; newVersion?: unknown } => {
  try {
    const value: unknown = JSON.parse(stdout.trim().split('\n').pop() ?? '')

    return typeof value === 'object' && value !== null ? value : {}
  } catch {
    return {}
  }
}

/** Lance `claude plugin …` sans shell. Jette une raison courte si la commande ne démarre pas, dure trop ou échoue. */
async function claudePlugin($: EngineInterface, args: string[], timeoutMs: number, cwd?: string): Promise<string> {
  const t = await texts($)
  let res

  try {
    res = await $.process.run(['claude', 'plugin', ...args], { timeoutMs, ...(cwd ? { cwd } : {}) })
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)

    throw new Error(/ENOENT|not found/i.test(why) ? t.update.noClaude : /time/i.test(why) ? t.update.tooLong : lastLine(why))
  }

  if (res.exitCode !== 0) {
    const { message } = jsonLine(res.stdout)

    throw new Error(lastLine(typeof message === 'string' ? message : res.stderr || res.stdout) || `exit ${res.exitCode}`)
  }

  return res.stdout
}

async function installs($: EngineInterface): Promise<Installed[]> {
  const all = JSON.parse(await claudePlugin($, ['list', '--json'], 30_000)) as Installed[]

  return all.filter(i => i.id === PLUGIN_ID)
}

/** La décision seule, sur le dossier qui tourne et ceux des installations ; `null` : `claude` n'a pas répondu. */
export const isMarketplaceCopy = (root: string, installPaths: string[] | null): boolean => {
  // `claude` ne répond pas : le chemin suffit, et un clic dira pourquoi ça échoue.
  if (installPaths === null) {
    return isCachePath(root)
  }

  // Le dossier d'une installation, ou une copie du cache que l'installation a déjà quittée (mise à jour ailleurs).
  return installPaths.some(p => normalPath(p) === normalPath(root)) || (installPaths.length > 0 && isCachePath(root))
}

/** La copie qui tourne vient-elle de la marketplace ? Sinon (dossier local), aucun bouton d'installation. */
async function isFromMarketplace($: EngineInterface): Promise<boolean> {
  const paths = await installs($).then(
    found => found.map(i => i.installPath),
    () => null,
  )

  return isMarketplaceCopy($.plugin.root, paths)
}

/** Les installations à mettre à jour : celles qui valent pour ce projet, et d'abord celle qui tourne. */
async function targets($: EngineInterface, found: Installed[]): Promise<Installed[]> {
  const project = normalPath(await $.session.root().catch(() => ''))
  const applies = found.filter(i => i.projectPath === undefined || `${project}/`.startsWith(`${normalPath(i.projectPath)}/`))
  const running = found.filter(i => normalPath(i.installPath) === normalPath($.plugin.root))
  const both = running.filter(i => applies.includes(i))

  return both.length > 0 ? both : running.length > 0 ? running : applies
}

// Ces deux marques vivent avec le module : après un rechargement, plus rien n'est en cours.
let isInstalling = false
let pendingCheck: Promise<void> | null = null

export const isBusy = () => ({ isInstalling, isChecking: pendingCheck !== null })

async function runInstall($: EngineInterface, latest: string): Promise<void> {
  const t = await texts($)

  try {
    const picked = await targets($, await installs($))

    if (picked.length === 0) {
      throw new Error(t.update.notInstalled)
    }

    await claudePlugin($, ['marketplace', 'update', MARKETPLACE, '--json'], 180_000)
    let version = latest

    // Jamais `-y` ni `--accept-command` : une commande déclarée par la marketplace se confirme par une personne.
    for (const i of picked) {
      const { newVersion: installed } = jsonLine(await claudePlugin($, ['update', PLUGIN_ID, '--scope', i.scope, '--json'], 180_000, i.projectPath))
      version = typeof installed === 'string' ? installed : version
    }

    const current = await runningVersion($)

    // Une sortie 0 ne suffit pas : la marketplace peut ne pas avoir encore la version lue sur GitHub.
    if (current !== null && !isNewer(version, current)) {
      throw new Error(t.update.stillOld)
    }

    await update($, installState, (): Install => ({ state: 'done', version, reason: '' }))
    $.ui.toast(t.update.installed(version))
  } catch (error) {
    const reason = lastLine(error instanceof Error ? error.message : String(error))
    await update($, installState, (): Install => ({ state: 'failed', version: latest, reason }))
    $.ui.toast(t.update.installFailed(reason))
  } finally {
    isInstalling = false
    $.ui.invalidate('ui.render')
  }
}

/** Lance l'installation sans la faire attendre à l'appelant ; false si une autre est déjà en cours. */
export async function startInstall($: EngineInterface, latest: string): Promise<boolean> {
  // Posé avant le premier `await` : un second clic ne passe pas.
  if (isInstalling) {
    return false
  }

  isInstalling = true

  try {
    await update($, installState, (): Install => ({ state: 'installing', version: latest, reason: '' }))
    $.ui.invalidate('ui.render')
    // Par une minuterie : un bouton ou une commande n'a que quelques secondes, l'installation peut durer des minutes.
    $.clock.after(0, () => runInstall($, latest))
  } catch (error) {
    isInstalling = false
    throw error
  }

  return true
}

// ---------- recherche ----------

/**
 * Cherche une nouvelle version, et prévient une seule fois pour chacune. N'installe jamais rien.
 * `isForced` : demandé à la main, lit GitHub tout de suite, même quand la recherche quotidienne est coupée.
 */
async function lookForUpdates($: EngineInterface, isForced: boolean): Promise<void> {
  try {
    if (!isForced && (await $.store.get('updateCheck')) === false) {
      const seen = await snapshot($)
      await update($, lastCheck, was => ({ isLocal: was?.isLocal ?? false, ...seen }))

      return
    }

    const found = await findNewer($, isForced).catch(() => null)
    const isLocal = found !== null && !(await isFromMarketplace($))
    const seen = await snapshot($)
    await update($, lastCheck, () => ({ isLocal, ...seen }))
    await update($, newVersion, () => found)
    $.ui.invalidate('ui.render')

    if (found && (await $.store.get('toldMod')) !== found.latest) {
      await $.store.set('toldMod', found.latest)
      const t = await texts($)
      $.ui.toast(t.update.toast(t.update.newVersion(found.latest, found.current)))
    }
  } catch {
    // Un avis de mise à jour ne gêne jamais le panneau.
  }
}

/** `lookForUpdates`, avec l'état « vérification… » ; un second clic attend la recherche déjà en cours. */
export function checkUpdates($: EngineInterface, isForced = false): Promise<void> {
  if (!isForced) {
    return lookForUpdates($, false)
  }

  if (pendingCheck === null) {
    pendingCheck = lookForUpdates($, true).finally(() => {
      pendingCheck = null
      $.ui.invalidate('ui.render')
    })
    $.ui.invalidate('ui.render')
  }

  return pendingCheck
}

/** La version installée, lue au démarrage pour que le dessin n'ait rien à attendre ; puis la recherche quotidienne. */
export function watchUpdates($: EngineInterface) {
  void snapshot($)
    .then(seen => update($, lastCheck, was => was ?? { isLocal: false, ...seen }))
    .catch(() => undefined)
  // Après le démarrage, pour ne pas le retarder ; ensuite chaque heure, mais GitHub n'est lu qu'une fois par jour.
  $.clock.after(3000, () => void checkUpdates($))
  $.clock.every(3600_000, () => void checkUpdates($))
}

// ---------- la commande ----------

export const UPDATE_WORDS = ['install', 'installer', 'on', 'off']

/** La recherche à la main, puis l'installation si elle est demandée ; le résultat arrive en notification. */
async function searchThenTell($: EngineInterface, isInstall: boolean) {
  await checkUpdates($, true)
  const t = await texts($)
  const found = await read($, newVersion)
  const seen = await read($, lastCheck)
  const last = await read($, installState)

  if (last?.state === 'done' && (found === null || !isNewer(found.latest, last.version))) {
    $.ui.toast(t.update.installed(last.version))
  } else if (found === null) {
    $.ui.toast(seen?.isFailed ? t.update.checkFailedToast : t.update.upToDate)
  } else if (seen?.isLocal) {
    $.ui.toast(`${t.update.newVersion(found.latest, found.current)} ${t.update.localCopy}`)
  } else if (isInstall) {
    $.ui.toast((await startInstall($, found.latest)) ? t.update.installing(found.latest) : t.update.already)
  } else {
    $.ui.toast(`${t.update.newVersion(found.latest, found.current)} ${t.update.installHow} ${UPDATE_COMMAND}`)
  }
}

/** `/equipe-update` et `/equipe update` : répond tout de suite, sans attendre la recherche ni l'installation. */
export async function answerUpdate($: EngineInterface, word: string | undefined) {
  const t = await texts($)

  if (word === 'on' || word === 'off') {
    try {
      await $.store.set('updateCheck', word === 'on')
    } catch {
      return { text: t.update.notSaved }
    }

    if (word === 'off') {
      await update($, newVersion, () => null)
    } else {
      $.clock.after(0, () => void checkUpdates($))
    }

    return { text: word === 'on' ? t.update.on : t.update.off }
  }

  if (word !== undefined && !UPDATE_WORDS.includes(word)) {
    return { text: t.update.help }
  }

  if (isInstalling) {
    return { text: t.update.already }
  }

  $.clock.after(0, () => void searchThenTell($, word !== undefined).catch(() => undefined))

  return { text: t.update.searching }
}
