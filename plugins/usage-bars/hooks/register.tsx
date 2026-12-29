import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionContextUsage, SessionRateLimit } from 'claude-code'

import type { Api, Check, Compaction, Install, Lang, Levels, Promo, Tokens, Tracker, Updates, Variant, Window } from '../types'

// Palette de claude-usage (app/web/css/style.css).
// Bleu = fenêtre de 5 h, clay = semaine, violet = contexte, rouge = presque plein.
const BLUE = '#6497CA' // un peu plus soutenu que dans le widget sombre : 3:1 au moins sur fond clair et sur fond sombre
const CLAY = '#D97757'
const VIOLET = '#8B6FB0'
const SAGE = '#6B8F4E'
const MUTED = '#A6A39A'
const FAMILY_COLOR: Record<string, string> = { opus: BLUE, sonnet: '#8B6FB0', haiku: '#6B8F4E', fable: '#D97757' }
const BAD = '#C2453B'
// Textes d'état : les clés du thème de l'app, lisibles en clair comme en sombre (un hex fixe ne peut pas l'être dans les deux).
const OVER = 'error'
const UNDER = 'success'
// Couleurs du thème de l'application : elles suivent le mode clair ou sombre.
// Le fond d'une barre est une trame claire : lisible en mode clair comme en mode sombre.
const TRACK = '#A6A39A'
const MARK = 'text'

// Barres en braille : 4 crans par case, symétriques en hauteur.
// ⡁ les deux bouts de la colonne gauche, ⡇ la colonne gauche pleine, ⡷ plus le milieu de la droite, ⣿ la case pleine.
// Une case vide montre seulement sa rangée du bas, en gris.
// Table des motifs braille : https://www.gaijin.at/en/infos/unicode-character-tables/braille (voir RESSOURCES.md).
const FILL = ['⡁', '⡇', '⡷', '⣿']
const EMPTY = '⣀'
const STEPS = FILL.length

/** Les caractères d'une barre de `cells` cases à `used` %, chacun avec son état : rempli (même en partie) ou vide. */
const brailleCells = (used: number, cells: number): { ch: string; isEmpty: boolean }[] => {
  const steps = Math.round((Math.max(0, Math.min(100, used)) / 100) * cells * STEPS)

  return Array.from({ length: cells }, (_, i) => {
    const k = Math.max(0, Math.min(STEPS, steps - i * STEPS))

    return k === 0 ? { ch: EMPTY, isEmpty: true } : { ch: FILL[k - 1] ?? '⣿', isEmpty: false }
  })
}

// Barres du panneau : blocs fins de gauche à droite, 8 crans par case, fond en trame claire.
const EIGHTHS = ['▏', '▎', '▍', '▌', '▋', '▊', '▉', '█']
const SHADE = '░'

/** Une barre en blocs fins : la partie pleine (dont la case entamée) et la partie vide. */
const blocks = (used: number, cells: number): { full: string; empty: string } => {
  const steps = Math.round((Math.max(0, Math.min(100, used)) / 100) * cells * 8)
  const whole = Math.floor(steps / 8)
  const rest = steps % 8
  const full = '█'.repeat(whole) + (rest > 0 ? (EIGHTHS[rest - 1] ?? '') : '')

  return { full, empty: SHADE.repeat(Math.max(0, cells - whole - (rest > 0 ? 1 : 0))) }
}

/** Une barre en blocs fins coupée en morceaux de couleur, avec le repère de rythme (une demi-case) à `mark` %. */
const blockRuns = (used: number, mark: number | null, cells: number, fill: string): { color: string; text: string }[] => {
  const { full, empty } = blocks(used, cells)

  if (mark === null) {
    return [{ color: fill, text: full }, { color: TRACK, text: empty }]
  }

  const pos = Math.min(cells - 0.001, (mark / 100) * cells)
  const at = Math.floor(pos)

  return [
    { color: fill, text: full.slice(0, at) },
    { color: TRACK, text: empty.slice(0, Math.max(0, at - full.length)) },
    { color: MARK, text: pos - at < 0.5 ? '▌' : '▐' },
    { color: fill, text: full.slice(at + 1) },
    { color: TRACK, text: empty.slice(Math.max(0, at + 1 - full.length)) },
  ].filter(r => r.text !== '')
}

/** Fenêtres de 5 h pleines qui restent avant le reset de la semaine, ou null sans relevé du tracker. */
const windowsLeft = (data: Tracker | null, week: Window | null): number | null =>
  data && data.ratio !== null && data.ratio > 0 && week ? (100 - week.percentUsed) / data.ratio : null

const HIGH = 85 // % consommé à partir duquel une barre passe au rouge
const ALERTS = [75, 90] // seuils qui déclenchent un toast
const TICK_MS = 60_000
const FIVE_HOURS = 5 * 3600_000
const SEVEN_DAYS = 7 * 24 * 3600_000

const PANE = 'usage-bars'
const VARIANTS: Variant[] = ['mini', 'rythme', 'detail', 'off']
// `rythme` reste le nom interne de la version Pace, gardé dans le store depuis la 0.1.0.
const ALIASES: Record<string, Variant> = { pace: 'rythme', hidden: 'off' }
/** Source d'un relevé lu sur le serveur local ; traduite à l'affichage. */
const LOCAL_SERVER = 'local-server'

const levels = atom({ plugin: 'usage-bars', key: 'levels' } as const, null)
// null : pas de fenêtre de compaction sous celle du modèle, compaction automatique coupée, ou pas su.
const compaction = atom({ plugin: 'usage-bars', key: 'compaction' } as const, null)
const variant = atom({ plugin: 'usage-bars', key: 'variant' } as const, 'rythme')
// Compte les clics sur « Ouvrir le tracker » : le bouton change de clé à chaque fois (voir le panneau).
const siteClicks = atom({ plugin: 'usage-bars', key: 'siteClicks' } as const, 0)
const tracker = atom({ plugin: 'usage-bars', key: 'tracker' } as const, null)
const updates = atom({ plugin: 'usage-bars', key: 'updates' } as const, { mod: null, site: null })
const check = atom({ plugin: 'usage-bars', key: 'check' } as const, null)
const install = atom({ plugin: 'usage-bars', key: 'install' } as const, null)
// Compte les clics sur « Vérifier les mises à jour », pour la même raison que `siteClicks`.
const checkClicks = atom({ plugin: 'usage-bars', key: 'checkClicks' } as const, 0)
const lang = atom({ plugin: 'usage-bars', key: 'lang' } as const, 'en')

// ---------- langue ----------
// Anglais par défaut ; `/bars lang fr` ou le panneau passe en français (gardé dans le store).
// Tout texte affiché vit ici : un texte ajouté dans EN manque à la compilation tant qu'il n'est pas dans FR.

const LANGS: Lang[] = ['en', 'fr']
const LANG_NAMES: Record<Lang, string> = { en: 'English', fr: 'Français' }

const EN = {
  paneTitle: 'Claude Usage Plugin',
  names: { mini: 'Mini', rythme: 'Pace', detail: 'Detail', off: 'Hidden' } as Record<Variant, string>,
  // Bande
  fiveHour: '5h',
  week: 'Week',
  weekMini: 'Wk',
  context: 'Context',
  contextSize: (used: string, limit: string, max: string | null) =>
    `${used} / ${limit} tokens${max === null ? '' : ` · max ${max}`}`,
  margin: 'slack',
  fullIn: (d: string) => `full in ~${d}`,
  left: 'left',
  noTracker: 'Tracker: no reading found (/bars tracker to set its folder).',
  apiWeek: (m: string) => `${m} API over 7d`,
  cacheSaving: (p: string) => `cache −${p}`,
  readAgo: (d: string) => `read ${d} ago`,
  trackerLine: (e: string) => `Tracker: ${e}`,
  // Alertes
  toast: (label: string, n: number, unit: string) => `${label}: ${n}${unit} used`,
  compacted: (before: string, after: string, saved: string) => `Compacted: ${before} → ${after} tokens (−${saved})`,
  toastFive: '5-hour window',
  toastWeek: 'Week',
  // Commande
  commandDescription: 'Claude Usage Plugin: pick a version (mini, pace, detail, off), open the panel, set the language or the tracker folder, look for updates',
  commandHint: 'mini | pace | detail | off | panel | lang [en|fr] | tracker [path] | update [install|on|off]',
  localServer: 'local server',
  readFrom: (s: string) => `reading from ${s}`,
  noReading: 'no reading found',
  trackerDir: (dir: string, where: string) => `Tracker: folder ${dir} · ${where}. /bars tracker auto goes back to automatic search.`,
  trackerAuto: (url: string, where: string) => `Tracker: automatic search (local server ${url}) · ${where}. /bars tracker <path> sets its folder.`,
  paneOpened: 'Usage panel opened.',
  hidden: 'Bars hidden. /bars (or the panel, /bars panel) brings them back.',
  shown: (name: string) => `Bars: ${name} version. Others: /bars mini | pace | detail | off | panel.`,
  langSet: 'Language: English. /bars lang fr passe en français.',
  langUnknown: (l: string) => `Unknown language: ${l}. Available: /bars lang en | fr.`,
  // Panneau
  ringAlt: (list: string) => `Two rings, week outside and 5 hours inside: ${list}`,
  full: 'full',
  windows: '5-hour windows left this week',
  breakdown: 'Weekly breakdown',
  others: 'Others',
  perHour: '5-hour window, by hour',
  costPerDay: 'API cost, 7 days',
  windowCost: 'Cost of a full 5-hour window',
  promo: (mult: string, end: string) => `×${mult} until ${end}`,
  openSite: 'Open the tracker ↗',
  siteDown: (url: string) => `The tracker is not running at ${url}. Start it with: python app/run.py start`,
  siteCopied: (url: string) => `Could not open the browser. Address: ${url}`,
  reload: 'Reload ↻',
  noQuota: 'No quota figures yet: they arrive with the first reply of the session.',
  noTrackerPane: 'No reading found. Start the tracker server (python app/run.py start), or set its folder: /bars tracker <path>.',
  tokenExpired: 'Tracker token expired: run `claude` once in a terminal.',
  trackerError: 'Tracker error: ',
  // Installation et mises à jour
  installWhat: 'Not installed? It keeps your history, the breakdown and the costs, in a page on your computer.',
  installCopy: 'Copy the install command',
  installGuide: 'Installation guide ↗',
  copied: 'Copied. Paste it in a terminal.',
  copyFailed: (c: string) => `Could not copy. Command: ${c}`,
  newMod: (latest: string, current: string) => `Claude Usage Plugin ${latest} is available (you have ${current}).`,
  newModHow: 'Run this command in a terminal, then /reload-plugins here:',
  newSite: (latest: string, current: string) => `The tracker's version ${latest} is available (you have ${current}).`,
  newSiteHow: "Run this command in the tracker's folder:",
  copyCommand: 'Copy the command',
  toastUpdate: (what: string) => `${what} See /bars panel.`,
  upToDate: 'Bars: no newer version found.',
  updatesOff: 'Update check off. /bars updates on turns it back on.',
  updatesOn: 'Update check on: once a day, the version number is read on GitHub.',
  checkButton: 'Check for updates',
  checking: 'checking…',
  checkedAgo: (d: string) => `checked ${d} ago`,
  checkedNow: 'checked just now',
  neverChecked: 'not checked yet',
  isUpToDate: 'up to date',
  isAvailable: (v: string) => `${v} available`,
  checkFailed: 'check failed (offline?)',
  updateTo: (v: string) => `Update to ${v}`,
  installing: (v: string) => `Installing Claude Usage Plugin ${v}…`,
  installed: (v: string) => `Claude Usage Plugin ${v} installed. Type /reload-plugins to use it.`,
  installFailed: (why: string) => `Update failed: ${why}`,
  alreadyInstalling: 'An update is already being installed.',
  localCopy: 'This copy does not come from the marketplace (local folder): update it there.',
  installHow: '/bars update install installs it. Or run this command in a terminal, then /reload-plugins here:',
  noClaude: '`claude` was not found on the PATH',
  tooLong: 'the command took too long',
  notInstalled: 'no installation found for this project',
  stillOld: 'the marketplace has no newer version yet',
  band: 'Band:',
  language: 'Language:',
}

const FR: typeof EN = {
  paneTitle: 'Plugin Claude Usage',
  names: { mini: 'Mini', rythme: 'Rythme', detail: 'Détail', off: 'Masquée' },
  fiveHour: '5 h',
  week: 'Semaine',
  weekMini: 'Sem',
  context: 'Contexte',
  contextSize: (used, limit, max) => `${used} / ${limit} tokens${max === null ? '' : ` · max ${max}`}`,
  margin: 'marge',
  fullIn: d => `plein dans ~${d}`,
  left: 'reste',
  noTracker: "Tracker : aucun relevé trouvé (/bars tracker pour l'indiquer).",
  apiWeek: m => `${m} API sur 7 j`,
  cacheSaving: p => `cache −${p}`,
  readAgo: d => `relevé il y a ${d}`,
  trackerLine: e => `Tracker : ${e}`,
  toast: (label, n, unit) => `${label} : ${n} ${unit} utilisés`,
  compacted: (before, after, saved) => `Compacté : ${before} → ${after} tokens (−${saved})`,
  toastFive: 'Fenêtre 5 h',
  toastWeek: 'Semaine',
  commandDescription: "Barres d'usage : choisir la version (mini, rythme, detail, off), ouvrir le panneau, changer la langue, indiquer le dossier du tracker ou chercher une mise à jour",
  commandHint: 'mini | rythme | detail | off | panneau | lang [en|fr] | tracker [chemin] | maj [installer|on|off]',
  localServer: 'serveur local',
  readFrom: s => `relevé lu depuis ${s}`,
  noReading: 'aucun relevé trouvé',
  trackerDir: (dir, where) => `Tracker : dossier ${dir} · ${where}. /bars tracker auto revient à la recherche automatique.`,
  trackerAuto: (url, where) => `Tracker : recherche automatique (serveur local ${url}) · ${where}. /bars tracker <chemin> indique son dossier.`,
  paneOpened: "Panneau d'usage ouvert.",
  hidden: 'Barres masquées. /bars (ou le panneau, /bars panneau) les ramène.',
  shown: name => `Barres : version ${name}. Autres : /bars mini | rythme | detail | off | panneau.`,
  langSet: 'Langue : français. /bars lang en switches to English.',
  langUnknown: l => `Langue inconnue : ${l}. Disponibles : /bars lang en | fr.`,
  ringAlt: list => `Deux anneaux, semaine dehors et 5 h dedans : ${list}`,
  full: 'plein',
  windows: 'Fenêtres de 5 h restantes cette semaine',
  breakdown: 'Répartition de la semaine',
  others: 'Autres',
  perHour: 'Fenêtre 5 h, heure par heure',
  costPerDay: 'Coût API, 7 jours',
  windowCost: "Coût d'une fenêtre 5 h pleine",
  promo: (mult, end) => `×${mult} jusqu'au ${end}`,
  openSite: 'Ouvrir le tracker ↗',
  siteDown: url => `Le tracker ne tourne pas à ${url}. Lance-le avec : python app/run.py start`,
  siteCopied: url => `Impossible d'ouvrir le navigateur. Adresse : ${url}`,
  reload: 'Relire ↻',
  noQuota: "Pas encore de chiffres de quota : ils arrivent avec la première réponse de la session.",
  noTrackerPane: 'Aucun relevé trouvé. Lance le serveur du tracker (python app/run.py start), ou indique son dossier : /bars tracker <chemin>.',
  tokenExpired: 'Jeton du tracker expiré : lance `claude` une fois dans un terminal.',
  trackerError: 'Erreur du tracker : ',
  installWhat: "Pas encore installé ? Il garde l'historique, la répartition et les coûts, dans une page sur ton ordinateur.",
  installCopy: "Copier la commande d'installation",
  installGuide: "Guide d'installation ↗",
  copied: 'Copié. Colle-la dans un terminal.',
  copyFailed: c => `Copie impossible. Commande : ${c}`,
  newMod: (latest, current) => `Plugin Claude Usage ${latest} est disponible (tu as la ${current}).`,
  newModHow: 'Lance cette commande dans un terminal, puis /reload-plugins ici :',
  newSite: (latest, current) => `La version ${latest} du tracker est disponible (tu as la ${current}).`,
  newSiteHow: 'Lance cette commande dans le dossier du tracker :',
  copyCommand: 'Copier la commande',
  toastUpdate: what => `${what} Voir /bars panneau.`,
  upToDate: 'Barres : pas de version plus récente trouvée.',
  updatesOff: 'Recherche de mises à jour coupée. /bars maj on la remet.',
  updatesOn: 'Recherche de mises à jour active : une fois par jour, le numéro de version est lu sur GitHub.',
  checkButton: 'Vérifier les mises à jour',
  checking: 'vérification…',
  checkedAgo: d => `vérifié il y a ${d}`,
  checkedNow: "vérifié à l'instant",
  neverChecked: 'pas encore vérifié',
  isUpToDate: 'à jour',
  isAvailable: v => `${v} disponible`,
  checkFailed: 'échec de la vérification (hors ligne ?)',
  updateTo: v => `Mettre à jour vers ${v}`,
  installing: v => `Installation de Plugin Claude Usage ${v}…`,
  installed: v => `Plugin Claude Usage ${v} installée. Tape /reload-plugins pour l'utiliser.`,
  installFailed: why => `Échec de la mise à jour : ${why}`,
  alreadyInstalling: 'Une mise à jour est déjà en cours.',
  localCopy: 'Cette copie ne vient pas de la marketplace (dossier local) : mets-la à jour là.',
  installHow: "/bars maj installer l'installe. Ou lance cette commande dans un terminal, puis /reload-plugins ici :",
  noClaude: '`claude` est introuvable dans le PATH',
  tooLong: 'la commande a pris trop de temps',
  notInstalled: 'aucune installation trouvée pour ce projet',
  stillOld: "la marketplace n'a pas encore de version plus récente",
  band: 'Bande :',
  language: 'Langue :',
}

/** Les textes d'une langue, et ses formats de nombres, de montants, de durées et de dates. */
const locale = (lang: Lang) => {
  const isFr = lang === 'fr'
  const t = isFr ? FR : EN

  /** 11722.5 : « 11 722,5 » en français, « 11,722.5 » en anglais. */
  const decimal = (n: number, digits = 1): string => {
    const [whole = '', part] = n.toFixed(digits).split('.')
    const grouped = whole.replace(/\B(?=(\d{3})+$)/g, isFr ? '\u202f' : ',')

    return part === undefined ? grouped : `${grouped}${isFr ? ',' : '.'}${part}`
  }

  /** Une valeur et son unité : « 28 % » en français, « 28% » en anglais. */
  const pct = (n: number | string, unit = '%'): string => (isFr ? `${n} ${unit}` : `${n}${unit}`)

  /** Un montant en dollars : 2,90 $ · 57,9 $ · 168 $ en français, $2.90 · $57.9 · $168 en anglais. */
  const money = (v: number): string => {
    if (!Number.isFinite(v)) {
      return '∞'
    }

    const n = decimal(v, v >= 100 ? 0 : v >= 10 ? 1 : 2)

    return isFr ? `${n} $` : `$${n}`
  }

  const count = (n: number): string => {
    if (n >= 1e9) {
      return pct(decimal(n / 1e9), isFr ? 'Md' : 'B')
    }

    if (n >= 1e6) {
      return pct(decimal(n / 1e6, n >= 1e8 ? 0 : 1), 'M')
    }

    return n >= 1e4 ? pct(Math.round(n / 1e3), 'k') : String(Math.round(n))
  }

  /** Une taille en tokens sans espace ni décimale nulle : 400k, 1M. */
  const short = (n: number): string => count(n).replace(/\s/g, '').replace(/[.,]0(?=M)/, '')

  /** « 5 j 2 h », « 1 h 25 », « 45 min » en français ; « 5d 2h », « 1h 25m », « 45m » en anglais. */
  const duration = (ms: number): string => {
    const minutes = Math.max(0, Math.round(ms / 60000))
    const days = Math.floor(minutes / 1440)
    const hours = Math.floor((minutes % 1440) / 60)
    const rest = String(minutes % 60).padStart(2, '0')

    if (days > 0) {
      return isFr ? `${days} j ${hours} h` : `${days}d ${hours}h`
    }

    if (hours > 0) {
      return isFr ? `${hours} h ${rest}` : `${hours}h ${rest}m`
    }

    return isFr ? `${minutes} min` : `${minutes}m`
  }

  /** La même durée, sans espace, pour la bande : « 1h25 », « 5j2h », « 45min ». */
  const shortDuration = (ms: number): string => duration(ms).replace(/ /g, '')

  /** Heure du reset pour la bande : « 17h30 » ou « sam 19h00 » en français, « 17:30 » ou « Sat 19:00 » en anglais. */
  const shortClock = (resetsAt: string, withDay: boolean): string => {
    const d = new Date(Date.parse(resetsAt))
    const hm = `${String(d.getHours()).padStart(2, '0')}${isFr ? 'h' : ':'}${String(d.getMinutes()).padStart(2, '0')}`
    const days = isFr ? ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

    return withDay ? `${days[d.getDay()]} ${hm}` : hm
  }

  /** Heure du reset, en heure locale : « 17:45 » pour la fenêtre de 5 h, avec la date pour la semaine. */
  const resetClock = (resetsAt: string | undefined, withDate: boolean): string => {
    const at = resetsAt ? Date.parse(resetsAt) : NaN

    if (!Number.isFinite(at)) {
      return ''
    }

    const d = new Date(at)
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

    if (!withDate) {
      return hm
    }

    const day = new Intl.DateTimeFormat(isFr ? 'fr-FR' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(d)

    return `${day} ${hm}`
  }

  /** D'où vient le relevé, à afficher. */
  const sourceName = (source: string): string => (source === LOCAL_SERVER ? t.localServer : source)

  return { t, decimal, pct, money, count, short, duration, shortDuration, shortClock, resetClock, sourceName }
}

const LOCALES = { en: locale('en'), fr: locale('fr') }

// ---------- chiffres ----------

const pick = (limits: readonly SessionRateLimit[], kind: string): Window | null => {
  const found = limits.find(l => l.kind === kind)

  return found ? { percentUsed: found.percentUsed, resetsAt: found.resetsAt } : null
}

const toLevels = (context: SessionContextUsage, limits: readonly SessionRateLimit[]): Levels => ({
  fiveHour: pick(limits, 'five_hour'),
  sevenDay: pick(limits, 'seven_day'),
  contextPercent: context.percent ?? null,
  contextTokens: context.tokens,
  contextWindow: context.window,
})

/** Relit la fenêtre de compaction (le réglage peut changer en cours de session). `summary` : calcul local, sans requête. */
const loadCompaction = async ($: EngineInterface): Promise<void> => {
  let found: Compaction | null = null

  try {
    const { context } = await $.session.usage({ breakdown: 'summary' })
    const b = context.breakdown

    if (b && b.isAutoCompactEnabled && b.rawMaxTokens < context.window) {
      found = { window: b.rawMaxTokens, at: b.autoCompactThreshold ?? b.rawMaxTokens }
    }
  } catch {
    // Pas de repère.
  }

  await update($, compaction, () => found)
  $.ui.invalidate('ui.render')
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)))

/** Part de la fenêtre déjà écoulée, en % : le « rythme » auquel comparer le consommé. */
const pace = (w: Window, span: number, now: number): number | null => {
  const left = w.resetsAt ? Date.parse(w.resetsAt) - now : NaN

  return Number.isFinite(left) && left > 0 && left <= span ? clamp((1 - left / span) * 100) : null
}

/**
 * Temps avant d'atteindre 100 % si le rythme reste le même, ou null si le reset arrive avant.
 * Pas d'estimation dans le premier dixième de la fenêtre : trop peu de recul.
 */
const fullIn = (w: Window, span: number, now: number): number | null => {
  const left = w.resetsAt ? Date.parse(w.resetsAt) - now : NaN
  const elapsed = span - left

  if (!Number.isFinite(left) || left <= 0 || elapsed < span / 10 || w.percentUsed <= 0 || w.percentUsed >= 100) {
    return null
  }

  const eta = (elapsed * (100 - w.percentUsed)) / w.percentUsed

  return eta < left ? eta : null
}

/** Part de la fenêtre utilisée au reset si le rythme reste le même, ou null (même règle que `fullIn` et que CU.outlook du tracker). */
const endAt = (w: Window, span: number, now: number): number | null => {
  const left = w.resetsAt ? Date.parse(w.resetsAt) - now : NaN
  const elapsed = span - left

  return !Number.isFinite(left) || left <= 0 || elapsed < span / 10 || w.percentUsed <= 0 ? null : (w.percentUsed * span) / elapsed
}

// ---------- l'anneau de claude-usage (app/web/js/gauge.js), en image ----------
// Une image ne suit pas le thème de l'app : seulement des couleurs lisibles sur fond clair comme sur fond sombre.

type Ring = { r: number; width: number; used: number; pace: number | null; end: number | null; color: string; isInner: boolean; marks: number[] }

// Au-delà de 100 %, la projection continue dans l'ouverture de l'anneau, à la même échelle ; après `max`, il n'y a plus la
// place avant le début de l'anneau : une flèche le dit.
const RING = { x: 150, y: 146, start: 135, sweep: 270, max: 126, grey: '#8C8981' }

const ringPoint = (v: number, r: number): [number, number] => {
  const a = ((RING.start + (RING.sweep * v) / 100) * Math.PI) / 180

  return [RING.x + r * Math.cos(a), RING.y + r * Math.sin(a)]
}

const ringArc = (from: number, to: number, r: number): string => {
  const [a, b] = [ringPoint(from, r), ringPoint(to, r)]

  return `M${a.map(n => n.toFixed(2)).join(' ')}A${r} ${r} 0 ${(RING.sweep * (to - from)) / 100 > 180 ? 1 : 0} 1 ${b.map(n => n.toFixed(2)).join(' ')}`
}

const ringLine = (v: number, r0: number, r1: number, color: string, width: number): string => {
  const [a, b] = [ringPoint(v, r0), ringPoint(v, r1)]

  return `<path d="M${a.map(n => n.toFixed(2)).join(' ')}L${b.map(n => n.toFixed(2)).join(' ')}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`
}

/** Un anneau : graduations de temps, fond, utilisé, projection en pointillés, repère de rythme. */
const ringMarkup = (g: Ring): string => {
  const half = g.width / 2
  const out = g.isInner ? -1 : 1
  const gap = (100 * (half + 4)) / (((RING.sweep * Math.PI) / 180) * g.r)
  const stroke = (d: string, color: string, width: number, rest = '') =>
    `<path d="${d}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"${rest}/>`
  const parts = [
    ...g.marks.map(v => ringLine(v, g.r + out * (half + 4), g.r + out * (half + 10), RING.grey, 1.4)),
    stroke(ringArc(0, 100, g.r), RING.grey, g.width, ' stroke-opacity=".28"'),
  ]

  if (g.used > 0.3) {
    parts.push(stroke(ringArc(0, Math.min(100, g.used), g.r), g.color, g.width))
  }

  if (g.end !== null && g.used < 100) {
    const isOver = g.end >= 100
    const from = g.used + (g.used > 0.3 ? gap : 0)
    const to = Math.min(g.end, RING.max)
    const near = gap * 0.6
    const color = isOver ? BAD : g.color
    const dots = (a: number, b: number, c: string) => {
      if (b > a) {
        parts.push(stroke(ringArc(a, b, g.r), c, g.width * 0.26, ` stroke-dasharray="0.1 ${(g.width * 0.5).toFixed(1)}"`))
      }
    }

    dots(from, isOver ? 100 - near : to - gap * 0.75, g.color)

    if (isOver) {
      // Le trait rouge dit où la fenêtre est pleine, les points rouges de combien ce rythme la dépasse.
      dots(Math.max(from, 100 + near), to - gap * 0.75, BAD)
      parts.push(ringLine(100, g.r - half - 4, g.r + half + 4, BAD, 5))
    }

    const [x, y] = ringPoint(to, g.r)

    if (g.end > RING.max) {
      const turn = RING.start + (RING.sweep * to) / 100 + 90
      parts.push(
        `<path d="M-4 -6L4 0L-4 6" transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${turn.toFixed(1)})" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`,
      )
    } else if (to > Math.max(from, isOver ? 100 + near : 0)) {
      parts.push(`<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${(g.width * 0.34).toFixed(1)}" stroke="${color}" stroke-width="3"/>`)
    }
  }

  if (g.pace !== null) {
    // Le triangle du rythme, du côté des graduations, et son trait en travers de l'anneau.
    const [tip, base] = [ringPoint(g.pace, g.r + out * (half + 3)), ringPoint(g.pace, g.r + out * (half + 14))]
    const a = ((RING.start + (RING.sweep * g.pace) / 100) * Math.PI) / 180
    const [px, py] = [-Math.sin(a) * 6, Math.cos(a) * 6]
    const at = (x: number, y: number) => `${x.toFixed(2)},${y.toFixed(2)}`
    parts.push(
      ringLine(g.pace, g.r - half - 2, g.r + half + 2, RING.grey, 3.4),
      `<polygon points="${at(tip[0], tip[1])} ${at(base[0] + px, base[1] + py)} ${at(base[0] - px, base[1] - py)}" fill="${RING.grey}"/>`,
    )
  }

  return parts.join('')
}

/** Sans dépassement, rien ne passe dans l'ouverture du bas : l'image s'arrête sous l'anneau. */
const ringHeight = (rings: Ring[]) => (rings.some(g => g.end !== null && g.end >= 100 && g.used < 100) ? 272 : 242)

const ringSvg = (rings: Ring[], center: { text: string; color: string; y: number }[]): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 ${ringHeight(rings)}" width="300" height="${ringHeight(rings)}" fill="none">${rings.map(ringMarkup).join('')}${center
    .map(
      c =>
        `<text x="${RING.x}" y="${c.y}" text-anchor="middle" font-family="Georgia, serif" font-size="36" fill="${c.color}">${c.text}</text>`,
    )
    .join('')}</svg>`

// ---------- petits graphiques du panneau, en image ----------
// Même contrainte que l'anneau : des couleurs lisibles sur fond clair et sombre, sans dépendre du thème.

const AXIS = '#7F7C75'
const FAMILY_ORDER = ['opus', 'fable', 'sonnet', 'haiku', 'other'] as const
const n2 = (n: number) => Number(n.toFixed(2))
type Drawing = { source: string; width: number; height: number }
const chartSvg = (width: number, height: number, body: string): Drawing => ({
  width,
  height,
  source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="system-ui, sans-serif" font-size="12" fill="${AXIS}">${body}</svg>`,
})
const label = (x: number, y: number, text: string, anchor = 'middle', bold = false) =>
  `<text x="${n2(x)}" y="${n2(y)}" text-anchor="${anchor}"${bold ? ' font-weight="600"' : ''}>${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`

/** Une colonne posée sur `base`, arrondie en haut seulement. */
const column = (x: number, base: number, w: number, h: number, color: string, opacity = 1): string => {
  const r = Math.min(3, h, w / 2)

  return `<path d="M${n2(x)} ${n2(base)}v${n2(-(h - r))}q0 ${-r} ${r} ${-r}h${n2(w - 2 * r)}q${r} 0 ${r} ${r}v${n2(h - r)}z" fill="${color}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''}/>`
}

/** Une barre entière découpée en parts, séparées par un vide. */
const shareSvg = (width: number, parts: { value: number; color: string }[]): Drawing => {
  const total = parts.reduce((s, p) => s + p.value, 0)
  const room = width - 2 * (parts.length - 1)
  let x = 0
  const body = parts.map(p => {
    const w = Math.max(2, (p.value / total) * room)
    const rect = `<rect x="${n2(x)}" y="0" width="${n2(w)}" height="16" rx="3" fill="${p.color}"/>`
    x += w + 2

    return rect
  })

  return chartSvg(width, 16, body.join(''))
}

/** Une barre de niveau. En image : selon la police, `█` et `▌` n'ont pas la même hauteur, et une barre en caractères se décale. */
const levelSvg = (width: number, used: number, color: string, mark: number | null = null): Drawing => {
  const w = (Math.max(0, Math.min(100, used)) / 100) * width
  // Le repère : un trait de 2 px, dans la couleur de texte du graphique.
  const line = mark === null ? '' : `<rect x="${n2(Math.min(width - 2, (mark / 100) * width))}" width="2" height="12"/>`

  return chartSvg(
    width,
    12,
    `<rect width="${width}" height="12" rx="3" fill-opacity=".28"/>${w > 0 ? `<rect width="${n2(Math.max(3, w))}" height="12" rx="3" fill="${color}"/>` : ''}${line}`,
  )
}

/** Une case par fenêtre de 5 h de la semaine : pleines, celles qui restent ; la dernière l'est en partie. */
const pipsSvg = (width: number, left: number, all: number): Drawing => {
  const count = Math.max(1, Math.ceil(all - 0.05))
  const w = Math.min(44, (width - 4 * (count - 1)) / count)
  const body = Array.from({ length: count }, (_, i) => {
    const x = i * (w + 4)
    const fill = Math.max(0, Math.min(1, left - i))

    return (
      `<rect x="${n2(x)}" y="0" width="${n2(w)}" height="16" rx="3" fill-opacity=".28"/>` +
      (fill > 0.02 ? `<rect x="${n2(x)}" y="0" width="${n2(w * fill)}" height="16" rx="3" fill="${CLAY}"/>` : '')
    )
  })

  return chartSvg(width, 16, body.join(''))
}

/** Les 24 dernières heures : une colonne par heure, l'heure écrite toutes les 6 h, le pic chiffré. */
const hoursSvg = (width: number, values: number[], hourOf: (i: number) => string, peak: string): Drawing => {
  const [top, base] = [18, 74]
  const max = Math.max(...values, 1)
  const step = width / values.length
  const at = values.indexOf(Math.max(...values))
  const body = values.map((v, i) => (v > 0 ? column(i * step + 1, base, step - 2, Math.max(2, (v / max) * (base - top)), BLUE, i === at ? 1 : 0.6) : ''))
  const ticks = values.map((_, i) => ((values.length - 1 - i) % 6 === 0 ? label(Math.max(14, Math.min(width - 14, (i + 0.5) * step)), base + 16, hourOf(i)) : ''))
  const cap = label(Math.max(20, Math.min(width - 20, (at + 0.5) * step)), top - 5, peak, 'middle', true)

  return chartSvg(width, 94, `<rect y="${base}" width="${width}" height="1" fill-opacity=".5"/>${body.join('')}${ticks.join('')}${cap}`)
}

/** Une colonne par jour, empilée par famille de modèles, avec son total et l'initiale du jour. */
const daysSvg = (width: number, days: { name: string; total: string; parts: { value: number; color: string }[] }[]): Drawing => {
  const [top, base] = [20, 96]
  const max = Math.max(...days.map(d => d.parts.reduce((s, p) => s + p.value, 0)), 0.01)
  const step = width / days.length
  const w = Math.min(28, step - 8)
  const body = days.map((d, i) => {
    const x = (i + 0.5) * step
    const shown = d.parts.filter(p => p.value > 0)
    let y = base
    const stack = shown.map((p, k) => {
      const h = Math.max(1.5, (p.value / max) * (base - top))
      const isTop = k === shown.length - 1
      const part = isTop ? column(x - w / 2, y, w, h, p.color) : `<rect x="${n2(x - w / 2)}" y="${n2(y - h)}" width="${n2(w)}" height="${n2(Math.max(0.5, h - 1.5))}" transform="translate(0 1.5)" fill="${p.color}"/>`
      y -= h

      return part
    })

    return stack.join('') + (shown.length > 0 ? label(x, y - 5, d.total, 'middle', i === days.length - 1) : '') + label(x, base + 16, d.name, 'middle', i === days.length - 1)
  })

  return chartSvg(width, 116, `<rect y="${base}" width="${width}" height="1" fill-opacity=".5"/>${body.join('')}`)
}

/** Un point par jour mesuré, et la valeur retenue en pointillés ; l'échelle va du plus bas au plus haut. */
const dotsSvg = (width: number, values: (number | null)[], now: number, unit: (v: number) => string, ends: [string, string]): Drawing => {
  const known = values.filter((v): v is number => v !== null)
  const [lo, hi] = [Math.min(...known, now), Math.max(...known, now)]
  const [top, base, left] = [8, 66, 44]
  const y = (v: number) => (hi > lo ? base - ((v - lo) / (hi - lo)) * (base - top) : (top + base) / 2)
  const x = (i: number) => left + 8 + (values.length > 1 ? (i / (values.length - 1)) * (width - left - 16) : 0)
  const dots = values.map((v, i) => (v === null ? '' : `<circle cx="${n2(x(i))}" cy="${n2(y(v))}" r="4" fill="${CLAY}"/>`))
  const scale = hi > lo ? label(left - 6, top + 4, unit(hi), 'end') + label(left - 6, base + 4, unit(lo), 'end') : label(left - 6, y(now) + 4, unit(now), 'end')

  return chartSvg(
    width,
    90,
    `<path d="M${left} ${n2(y(now))}H${width}" stroke="${AXIS}" stroke-width="1.5" stroke-dasharray="6 4"/>${dots.join('')}${scale}${label(left + 4, 86, ends[0], 'start')}${label(width, 86, ends[1], 'end')}`,
  )
}

// Prix d'un token de chaque type, en « tokens d'entrée » : les rapports de prix publics de l'API,
// les mêmes que dans claude-usage (web/js/charts.js). La pondération réelle du quota n'est pas publiée.
const PRICE = { input: 1, write5: 1.25, write1: 2, read: 0.1, output: 5 }

const costs = (t: Tokens) => {
  const w1 = Math.min(t.cacheWrite1h, t.cacheWrite)
  const parts = {
    input: t.input * PRICE.input,
    write: (t.cacheWrite - w1) * PRICE.write5 + w1 * PRICE.write1,
    read: t.cacheRead * PRICE.read,
    output: t.output * PRICE.output,
  }
  const total = parts.input + parts.write + parts.read + parts.output
  // Ce que les mêmes tokens auraient coûté sans cache : tout au prix de l'entrée.
  const uncached = (t.input + t.cacheRead + t.cacheWrite) * PRICE.input + t.output * PRICE.output

  return { ...parts, total, saving: uncached > 0 ? 100 * (1 - total / uncached) : null }
}

const SPARKS = '▁▂▃▄▅▆▇█'

const spark = (values: number[]): string => {
  const max = Math.max(...values, 0)

  return values
    .map(v => (max <= 0 || v <= 0 ? SPARKS[0] : SPARKS[Math.min(7, Math.ceil((v / max) * 7))]))
    .join('')
}

// ---------- données de claude-usage ----------

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

const toTokens = (x: any): Tokens => ({
  input: num(x?.input) ?? 0,
  cacheWrite: num(x?.cache_write) ?? 0,
  cacheWrite1h: num(x?.cache_write_1h) ?? 0,
  cacheRead: num(x?.cache_read) ?? 0,
  output: num(x?.output) ?? 0,
})

// ---------- coût au prix de l'API, et valeur d'un point de semaine ----------
// Même calcul que claude-usage (app/web/js/apicost.js) : garder les deux pareils.

/** $ par million de tokens : entrée, sortie, lecture de cache ; écriture de cache à 1,25× (5 min) ou 2× (1 h) l'entrée. */
const P = (input: number, output: number, read: number) => ({ input, output, read, write5: input * 1.25, write1: input * 2 })
const PRICES: Record<string, ReturnType<typeof P>> = {
  'claude-fable-5-2': P(8, 40, 0.2),
  'claude-fable-5-1': P(10, 50, 0.25),
  'claude-fable-5': P(10, 50, 1),
  'claude-opus-5-6': P(4, 20, 0.2),
  'claude-opus-5-5': P(4, 20, 0.2),
  'claude-opus-5': P(5, 25, 0.5),
  'claude-opus-4-8': P(5, 25, 0.5),
  'claude-opus-4-7': P(5, 25, 0.5),
  'claude-opus-4-6': P(5, 25, 0.5),
  'claude-sonnet-5-6': P(2, 10, 0.1),
  'claude-sonnet-5-5': P(2, 10, 0.1),
  'claude-sonnet-5': P(2, 10, 0.2),
  'claude-sonnet-4-6': P(3, 15, 0.3),
  // Haiku 5.5 : requêtes jusqu'à 100 k tokens.
  'claude-haiku-5-5': P(0.1, 0.5, 0.01),
  'claude-haiku-4-5': P(1, 5, 0.1),
}
const FAMILIES = ['fable', 'opus', 'sonnet', 'haiku'] as const
const LATEST: Record<string, string> = {
  fable: 'claude-fable-5-2',
  opus: 'claude-opus-5-6',
  sonnet: 'claude-sonnet-5-6',
  haiku: 'claude-haiku-5-5',
}
const familyOf = (id: string): string => FAMILIES.find(f => id.includes(f)) ?? 'other'

/** Les compteurs d'un modèle dans `tokens.days[].models` : [entrée, sortie, lecture, écriture, messages, réflexion, écriture 1 h]. */
const usd = (id: string, v: unknown): number => {
  const p = PRICES[id] ?? PRICES[LATEST[familyOf(id)] ?? '']
  const a = Array.isArray(v) ? v.map(n => num(n) ?? 0) : []

  if (!p) {
    return 0
  }

  const w = a[3] ?? 0
  const w1 = Math.min(a[6] ?? 0, w)

  return ((a[0] ?? 0) * p.input + (a[1] ?? 0) * p.output + (a[2] ?? 0) * p.read + (w - w1) * p.write5 + w1 * p.write1) / 1e6
}

const byFamily = (models: Record<string, unknown>) => {
  const out: Record<string, number> = { opus: 0, sonnet: 0, haiku: 0, fable: 0, other: 0, total: 0 }

  for (const [id, v] of Object.entries(models ?? {})) {
    const c = usd(id, v)
    out[familyOf(id)] = (out[familyOf(id)] ?? 0) + c
    out.total = (out.total ?? 0) + c
  }

  return out
}

/** Le coût au prix de l'API des 7 derniers jours (UTC). La valeur d'un point de quota se lit sur le site du tracker. */
const toApi = (d: any, now: number): Api => {
  const all: any[] = Array.isArray(d.tokens?.days) ? d.tokens.days : []
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(now - (6 - i) * 24 * 3600_000).toISOString().slice(0, 10)

    return { day, usd: byFamily(all.find(x => x?.day === day)?.models ?? {}) }
  })

  return { total: days.reduce((s, x) => s + (x.usd.total ?? 0), 0), days }
}

/** La promotion du dernier relevé si elle court encore (`now` en ms), sinon null. */
const promoAt = (p: Promo | null, now: number): Promo | null =>
  p !== null && Date.parse(p.start) <= now && now < Date.parse(p.end) ? p : null

const toPromo = (p: any): Promo | null =>
  p && typeof p.start === 'string' && typeof p.end === 'string' && (num(p.mult) ?? 0) > 1
    ? { mult: p.mult, start: p.start, end: p.end }
    : null

const toTracker = (text: string, now: number): Tracker => {
  const d = JSON.parse(text) ?? {}
  const week = d.tokens?.week ?? null
  const rows: unknown[] = Array.isArray(d.breakdown?.rows) ? d.breakdown.rows : []
  const hourly: unknown[] = Array.isArray(d.hourly_5h) ? d.hourly_5h : []
  const daily: unknown[] = Array.isArray(d.ratio_daily) ? d.ratio_daily : []
  const hasFive = !d.five_hour || num(d.five_hour.pct) !== null

  return {
    fetchedAt: typeof d.fetched_at === 'string' ? d.fetched_at : null,
    // Un forfait sans limite de 5 h : ni ratio, ni fenêtres restantes, ni usage par heure.
    ratio: hasFive ? num(d.ratio_estimate) : null,
    promo: toPromo(d.promo),
    // Un jour sans mesure reste un trou : le tracer à 0 inventerait un creux.
    ratioDaily: daily.map((r: any) => ({ day: String(r?.day ?? ''), ratio: num(r?.ratio) })).slice(-21),
    tokens: week ? toTokens(week) : null,
    tokenExpiresAt: typeof d.token_expires_at === 'string' ? d.token_expires_at : null,
    api: toApi(d, now),
    products: rows
      .map((r: any) => ({ name: String(r?.name ?? '?'), pct: num(r?.pct) ?? 0 }))
      .filter(r => r.pct > 0)
      .sort((a, b) => b.pct - a.pct),
    hourly: (hasFive ? hourly : [])
      .filter((h: any) => Array.isArray(h) && typeof h[0] === 'string')
      .map((h: any): [string, number] => [h[0], num(h[1]) ?? 0])
      .slice(-48),
    error: typeof d.error === 'string' ? d.error : null,
    source: '',
  }
}

// Où trouver le relevé de claude-usage, dans l'ordre :
// 1. le dossier choisi avec `/bars tracker <chemin>` (gardé dans le store) ;
// 2. le serveur local du tracker (run.py start, ou le serveur lancé à la connexion) ;
// 3. un dossier claude-usage (ou son ancien nom) rangé à côté de celui du mod (copie de développement).
// Un plugin installé par une marketplace est copié dans le cache de Claude Code : seuls 1 et 2 le trouvent.
const TRACKER_URL = 'http://127.0.0.1:8765/data/latest.json'
const SITE_URL = 'http://127.0.0.1:8765/web/index.html'
const DIR_KEY = 'trackerDir'

/** Les fichiers à essayer pour un dossier donné : la racine du tracker, son dossier app, ou le fichier lui-même. */
const candidates = (dir: string): string[] => {
  const d = dir.replace(/[\\/]+$/, '')

  return d.endsWith('.json') ? [d] : [`${d}/app/data/latest.json`, `${d}/data/latest.json`, `${d}/latest.json`]
}

const trackerDir = async ($: EngineInterface): Promise<string | null> => {
  try {
    const v = await $.store.get(DIR_KEY)

    return typeof v === 'string' && v.trim() !== '' ? v.trim() : null
  } catch {
    return null
  }
}

/** Le texte du relevé et d'où il vient, ou null si aucune source ne répond. */
const findLatest = async ($: EngineInterface): Promise<{ text: string; source: string } | null> => {
  const dir = await trackerDir($)

  for (const path of dir ? candidates(dir) : []) {
    try {
      return { text: await $.fs.read(path), source: path }
    } catch {
      // Fichier suivant.
    }
  }

  try {
    const res = await $.http.fetch(TRACKER_URL)

    if (res.ok) {
      return { text: res.text, source: LOCAL_SERVER }
    }
  } catch {
    // Serveur arrêté : chemin suivant.
  }

  // `claude-usage-tracker` : l'ancien nom du dossier, pour les installations existantes.
  const nextDoor = ['claude-usage', 'claude-usage-tracker'].flatMap(name => candidates(`${$.plugin.root}/../${name}`))

  for (const path of nextDoor) {
    try {
      return { text: await $.fs.read(path), source: path }
    } catch {
      // Fichier suivant.
    }
  }

  return null
}

/** Relit le relevé du tracker (voir `findLatest`). Absent ou illisible : null. */
const loadTracker = async ($: EngineInterface): Promise<void> => {
  let next: Tracker | null = null

  try {
    const found = await findLatest($)
    next = found ? { ...toTracker(found.text, await $.clock.now()), source: found.source } : null
  } catch {
    next = null
  }

  await update($, tracker, () => next)
}

/** Les 24 dernières heures, une valeur par heure (0 quand rien n'a été relevé). */
const lastDay = (hourly: [string, number][], now: number): number[] => {
  const byHour = new Map(hourly.map(([t, v]) => [t.slice(0, 13), v]))
  const top = Math.floor(now / 3600_000) * 3600_000

  return Array.from({ length: 24 }, (_, i) => {
    const key = new Date(top - (23 - i) * 3600_000).toISOString().slice(0, 13)

    return byHour.get(key) ?? 0
  })
}

// ---------- installation et mises à jour ----------
// Le numéro publié est lu sur GitHub une fois par jour au plus, toutes sessions confondues : la date et la réponse sont
// dans le store. Rien n'est envoyé. La recherche ne fait que prévenir : seul un clic (ou `/bars update install`) installe.
// `/bars updates off` coupe la recherche quotidienne ; la recherche à la main reste possible.
const PLUGIN_NAME = 'usage-bars'
const MARKETPLACE = 'audr1c'
const PLUGIN_ID = `${PLUGIN_NAME}@${MARKETPLACE}`
const VERSION_URL = 'https://raw.githubusercontent.com/Audr1c/claude-plugins-marketplace/main/plugins/usage-bars/.claude-plugin/plugin.json'
// Le tracker compare lui-même sa version (une fois par jour, et jamais si on l'a coupé dans ses réglages).
const SITE_UPDATE_URL = 'http://127.0.0.1:8765/api/v1/update'
const CHECK_EVERY = 24 * 3600_000
const GUIDE_URL = 'https://github.com/Audr1c/claude-usage#quick-start'
// `;` et non `&&` : le PowerShell livré avec Windows ne connaît pas `&&`.
const INSTALL_COMMAND = 'git clone https://github.com/Audr1c/claude-usage.git; python claude-usage/app/run.py'
const UPDATE_COMMAND = 'claude plugin marketplace update audr1c; claude plugin update usage-bars@audr1c'
const SITE_UPDATE_COMMAND = 'python app/run.py update'

/** « 0.10.2 » en nombres, ou null pour tout autre texte (une page d'erreur, par exemple). */
const versionOf = (v: unknown): number[] | null => {
  const m = typeof v === 'string' ? /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(v.trim()) : null

  return m ? m.slice(1).map(Number) : null
}

const isNewer = (latest: unknown, current: unknown): boolean => {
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
const runningVersion = async ($: EngineInterface): Promise<string | null> => {
  try {
    return versionIn(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`))
  } catch {
    return null
  }
}

/** La version installée, et la date et le sort de la dernière recherche (toutes sessions confondues). */
const snapshot = async ($: EngineInterface): Promise<Omit<Check, 'isLocal'>> => {
  const current = await runningVersion($)

  try {
    const checkedAt = await $.store.get('updateCheckedAt')

    return { current, checkedAt: typeof checkedAt === 'number' ? checkedAt : null, isFailed: (await $.store.get('updateFailed')) === true }
  } catch {
    return { current, checkedAt: null, isFailed: false }
  }
}

/** La nouvelle version du mod, ou null. Hors ligne : la dernière réponse connue. */
const newMod = async ($: EngineInterface, isForced: boolean): Promise<Updates['mod']> => {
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

// ---------- installation d'une mise à jour ----------
// Pour réutiliser ce bloc ailleurs : changer PLUGIN_NAME, MARKETPLACE et VERSION_URL.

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
const claudePlugin = async ($: EngineInterface, args: string[], timeoutMs: number, cwd?: string): Promise<string> => {
  const { t } = LOCALES[await read($, lang)]
  let res

  try {
    res = await $.process.run(['claude', 'plugin', ...args], { timeoutMs, ...(cwd ? { cwd } : {}) })
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)

    throw new Error(/ENOENT|not found/i.test(why) ? t.noClaude : /time/i.test(why) ? t.tooLong : lastLine(why))
  }

  if (res.exitCode !== 0) {
    const { message } = jsonLine(res.stdout)

    throw new Error(lastLine(typeof message === 'string' ? message : res.stderr || res.stdout) || `exit ${res.exitCode}`)
  }

  return res.stdout
}

const installs = async ($: EngineInterface): Promise<Installed[]> => {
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
const isFromMarketplace = async ($: EngineInterface): Promise<boolean> => {
  const paths = await installs($).then(
    found => found.map(i => i.installPath),
    () => null,
  )

  return isMarketplaceCopy($.plugin.root, paths)
}

/** Les installations à mettre à jour : celles qui valent pour ce projet, et d'abord celle qui tourne. */
const targets = async ($: EngineInterface, found: Installed[]): Promise<Installed[]> => {
  const project = normalPath(await $.session.root().catch(() => ''))
  const applies = found.filter(i => i.projectPath === undefined || `${project}/`.startsWith(`${normalPath(i.projectPath)}/`))
  const running = found.filter(i => normalPath(i.installPath) === normalPath($.plugin.root))
  const both = running.filter(i => applies.includes(i))

  return both.length > 0 ? both : running.length > 0 ? running : applies
}

// Ces deux marques vivent avec le module : après un rechargement, plus rien n'est en cours.
let isInstalling = false
let pendingCheck: Promise<void> | null = null

const runInstall = async ($: EngineInterface, latest: string): Promise<void> => {
  const { t } = LOCALES[await read($, lang)]

  try {
    const picked = await targets($, await installs($))

    if (picked.length === 0) {
      throw new Error(t.notInstalled)
    }

    await claudePlugin($, ['marketplace', 'update', MARKETPLACE, '--json'], 180_000)
    let version = latest

    // Jamais `-y` ni `--accept-command` : une commande déclarée par la marketplace se confirme par une personne.
    for (const i of picked) {
      const { newVersion } = jsonLine(await claudePlugin($, ['update', PLUGIN_ID, '--scope', i.scope, '--json'], 180_000, i.projectPath))
      version = typeof newVersion === 'string' ? newVersion : version
    }

    const current = await runningVersion($)

    // Une sortie 0 ne suffit pas : la marketplace peut ne pas avoir encore la version lue sur GitHub.
    if (current !== null && !isNewer(version, current)) {
      throw new Error(t.stillOld)
    }

    await update($, install, (): Install => ({ state: 'done', version, reason: '' }))
    $.ui.toast(t.installed(version))
  } catch (error) {
    const reason = lastLine(error instanceof Error ? error.message : String(error))
    await update($, install, (): Install => ({ state: 'failed', version: latest, reason }))
    $.ui.toast(t.installFailed(reason))
  } finally {
    isInstalling = false
    $.ui.invalidate('ui.render')
  }
}

/** Lance l'installation sans la faire attendre à l'appelant ; false si une autre est déjà en cours. */
const startInstall = async ($: EngineInterface, latest: string): Promise<boolean> => {
  // Posé avant le premier `await` : un second clic ne passe pas.
  if (isInstalling) {
    return false
  }

  isInstalling = true

  try {
    await update($, install, (): Install => ({ state: 'installing', version: latest, reason: '' }))
    $.ui.invalidate('ui.render')
    // Par une minuterie : un bouton ou une commande n'a que quelques secondes, l'installation peut durer des minutes.
    $.clock.after(0, () => runInstall($, latest))
  } catch (error) {
    isInstalling = false
    throw error
  }

  return true
}

/** La nouvelle version du tracker, demandée à son serveur local ; null s'il ne tourne pas. */
const newSite = async ($: EngineInterface): Promise<Updates['site']> => {
  const res = await $.http.fetch(SITE_UPDATE_URL, { timeoutMs: 6000 })
  const u = res.ok ? (JSON.parse(res.text) as { current?: unknown; latest?: unknown; available?: unknown }) : {}

  return u.available === true && typeof u.current === 'string' && typeof u.latest === 'string' && isNewer(u.latest, u.current)
    ? { current: u.current, latest: u.latest }
    : null
}

/**
 * Cherche les nouvelles versions, et prévient une seule fois pour chacune. N'installe jamais rien.
 * `isForced` : demandé à la main, lit GitHub tout de suite, même quand la recherche quotidienne est coupée.
 */
const lookForUpdates = async ($: EngineInterface, isForced: boolean): Promise<void> => {
  try {
    if (!isForced && (await $.store.get('updateCheck')) === false) {
      const seen = await snapshot($)
      await update($, check, was => ({ isLocal: was?.isLocal ?? false, ...seen }))

      return
    }

    const [mod, site] = await Promise.all([newMod($, isForced).catch(() => null), newSite($).catch(() => null)])
    const isLocal = mod !== null && !(await isFromMarketplace($))
    const seen = await snapshot($)
    await update($, check, () => ({ isLocal, ...seen }))
    await update($, updates, () => ({ mod, site }))
    $.ui.invalidate('ui.render')

    const { t } = LOCALES[await read($, lang)]

    for (const [key, found, text] of [['toldMod', mod, t.newMod], ['toldSite', site, t.newSite]] as const) {
      if (found && (await $.store.get(key)) !== found.latest) {
        await $.store.set(key, found.latest)
        $.ui.toast(t.toastUpdate(text(found.latest, found.current)))
      }
    }
  } catch {
    // Un avis de mise à jour ne gêne jamais les barres.
  }
}

/** `lookForUpdates`, avec l'état « vérification… » ; un second clic attend la recherche déjà en cours. */
const checkUpdates = ($: EngineInterface, isForced = false): Promise<void> => {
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

const setVariant = async ($: EngineInterface, to: Variant): Promise<void> => {
  await update($, variant, () => to)

  try {
    await $.store.set('variant', to)
  } catch {
    // Le choix vaut au moins pour cette session.
  }
}

/**
 * Ouvre le site du tracker dans le navigateur. Un `Link` ne suffit pas : hors du terminal, seul `https:` est cliquable.
 * Une commande par système (Linux, macOS, Windows) : la première qui existe gagne.
 */
const openSite = async ($: EngineInterface): Promise<void> => {
  const { t } = LOCALES[await read($, lang)]

  try {
    if (!(await $.http.fetch(TRACKER_URL)).ok) {
      throw new Error('down')
    }
  } catch {
    $.ui.toast(t.siteDown(SITE_URL))

    return
  }

  for (const argv of [['xdg-open', SITE_URL], ['open', SITE_URL], ['explorer.exe', SITE_URL]]) {
    try {
      const { exitCode } = await $.process.run(argv)

      // explorer.exe rend 1 même quand il a ouvert la page.
      if (exitCode === 0 || argv[0] === 'explorer.exe') {
        return
      }
    } catch {
      // Commande absente : la suivante.
    }
  }

  $.ui.toast(t.siteCopied(SITE_URL))
}

const isLang = (v: unknown): v is Lang => (LANGS as unknown[]).includes(v)

/** Déclare /bars dans la langue du moment ; un nouvel appel remplace le précédent. */
const registerCommand = async ($: EngineInterface, to: Lang): Promise<void> => {
  const { t } = LOCALES[to]
  await $.command.register({ name: 'bars', description: t.commandDescription, argumentHint: t.commandHint })
}

const setLang = async ($: EngineInterface, to: Lang): Promise<void> => {
  await update($, lang, () => to)

  try {
    await $.store.set('lang', to)
  } catch {
    // Le choix vaut au moins pour cette session.
  }

  try {
    await registerCommand($, to)

    // Un panneau déjà ouvert garde son titre : le rouvrir le renomme.
    if ((await $.ui.panes()).some(p => p.id === PANE)) {
      await $.ui.open({ id: PANE, title: LOCALES[to].t.paneTitle })
    }
  } catch {
    // Le titre et l'aide de la commande suivront à la prochaine session.
  }

  $.ui.invalidate('ui.render')
}

// Le bouton de la bande et /bars sans argument tournent entre les versions visibles ;
// « Masquée » se choisit dans le panneau (ou avec /bars off).
const CYCLE: Variant[] = ['mini', 'rythme', 'detail']

const following = (v: Variant): Variant => CYCLE[(CYCLE.indexOf(v) + 1) % CYCLE.length] ?? 'rythme'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      const kept = await $.store.get('variant')

      if (typeof kept === 'string' && (VARIANTS as string[]).includes(kept)) {
        await update($, variant, () => kept as Variant)
      }
    } catch {
      // Pas de choix gardé : la version par défaut.
    }

    try {
      const kept = await $.store.get('lang')

      if (isLang(kept)) {
        await update($, lang, () => kept)
      }
    } catch {
      // Pas de langue gardée : anglais.
    }

    try {
      const usage = await $.session.usage()
      await update($, levels, () => toLevels(usage.context, usage.rateLimits))
    } catch {
      // session.measure apportera les chiffres.
    }

    // Différé : le détail du contexte ne doit pas retarder le démarrage.
    $.clock.after(0, () => loadCompaction($))

    await loadTracker($)
    await registerCommand($, await read($, lang))

    // Le compte à rebours et le relevé du tracker avancent même sans activité.
    $.clock.every(TICK_MS, async () => {
      await loadTracker($)
      $.ui.invalidate('ui.render')
    })

    // Après le démarrage, pour ne pas le retarder ; ensuite chaque heure, mais GitHub n'est lu qu'une fois par jour.
    $.clock.after(3000, () => checkUpdates($))
    $.clock.every(3600_000, () => checkUpdates($))

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const before = await read($, levels)
    const after = toLevels(e.context, e.rateLimits)

    // Un relevé de quota après un /compact porte encore le contexte d'avant : on garde le chiffre compacté.
    const memory = before?.compacted
    const isStale = memory && (e.context.tokens === undefined || e.context.tokens === memory.staleTokens)
    await update($, levels, () =>
      isStale
        ? { ...after, contextPercent: before.contextPercent, contextTokens: before.contextTokens, compacted: memory }
        : after,
    )
    $.clock.after(0, () => loadCompaction($))

    const { t } = LOCALES[await read($, lang)]

    const crossed = (label: string, unit: string, was: Window | null | undefined, is: Window | null) => {
      const hit = ALERTS.filter(a => is && is.percentUsed >= a && was && was.percentUsed < a).pop()

      if (hit !== undefined) {
        $.ui.toast(t.toast(label, hit, unit))
      }
    }

    crossed(t.toastFive, '%⁵', before?.fiveHour, after.fiveHour)
    crossed(t.toastWeek, '%⁷', before?.sevenDay, after.sevenDay)

    return next(e)
  })

  // Un /compact n'est pas un tour : session.measure ne suit pas, et la barre de contexte resterait à l'ancien chiffre.
  on('session.compact', async ($, e, next) => {
    const result = await next(e)

    // « precompute » n'installe rien ; la compaction d'un sous-agent (agentId) ne touche pas le contexte affiché.
    if (e.trigger === 'precompute' || e.agentId !== undefined || result.skip !== undefined) {
      return result
    }

    try {
      // usage().context décrit encore la dernière réponse, d'avant la compaction : seule la taille de fenêtre en est prise.
      const usage = await $.session.usage()
      const { window } = usage.context
      // tokensAfter peut ignorer le prompt système et les outils : ce premier chiffre peut être un peu bas.
      // Absent : inconnu (barre masquée) jusqu'au prochain session.measure.
      const contextPercent =
        result.tokensAfter === undefined || !window ? null : clamp((result.tokensAfter / window) * 100)

      const before = result.tokensBefore ?? usage.context.tokens
      const after = result.tokensAfter
      const shrunk = before !== undefined && after !== undefined && after < before ? { before, after } : null

      // Des niveaux vides feraient relire l'ancien chiffre au dessin : on les remplit ici.
      await update($, levels, was => ({
        ...(was ?? toLevels(usage.context, usage.rateLimits)),
        contextPercent,
        contextTokens: after,
        contextWindow: window,
        compacted: { staleTokens: usage.context.tokens, ...shrunk },
      }))
      $.ui.invalidate('ui.render')
      $.clock.after(0, () => loadCompaction($))

      if (shrunk) {
        const { t, short, pct } = LOCALES[await read($, lang)]
        const saved = pct(Math.round((1 - shrunk.after / shrunk.before) * 100))
        $.ui.toast(t.compacted(short(shrunk.before), short(shrunk.after), saved))
      }
    } catch {
      // La compaction prime : session.measure remettra les chiffres à jour.
    }

    return result
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'bars' }, async ($, e) => {
    const raw = e.args.trim()
    const arg = raw.toLowerCase().replace('é', 'e')
    const { t, sourceName } = LOCALES[await read($, lang)]

    // /bars lang [en | fr] : la langue de la bande, du panneau et des messages.
    const asked = /^(?:lang|language|langue)(?:\s+(\S+))?$/.exec(arg)

    if (asked) {
      const to = asked[1]

      if (to === undefined) {
        return { text: t.langSet }
      }

      if (!isLang(to)) {
        return { text: t.langUnknown(to) }
      }

      await setLang($, to)

      return { text: LOCALES[to].t.langSet }
    }

    // /bars update [install | on | off] : cherche tout de suite, installe, ou règle la recherche quotidienne.
    const updating = /^(?:updates?|maj)(?:\s+(on|off|install|installer))?$/.exec(arg)

    if (updating) {
      const word = updating[1]

      if (word === 'on' || word === 'off') {
        await $.store.set('updateCheck', word === 'on')

        if (word === 'off') {
          await update($, updates, () => ({ mod: null, site: null }))
        }

        await checkUpdates($)

        return { text: word === 'on' ? t.updatesOn : t.updatesOff }
      }

      if (isInstalling) {
        return { text: t.alreadyInstalling }
      }

      await checkUpdates($, true)
      const { mod, site } = await read($, updates)
      const seen = await read($, check)
      const last = await read($, install)
      const done = last?.state === 'done' && (mod === null || !isNewer(mod.latest, last.version)) ? t.installed(last.version) : null
      const failed = seen?.isFailed ? `${t.paneTitle}: ${t.checkFailed}` : null

      if (word !== undefined) {
        if (done !== null || mod === null) {
          return { text: done ?? failed ?? t.upToDate }
        }

        if (seen?.isLocal) {
          return { text: `${t.newMod(mod.latest, mod.current)} ${t.localCopy}` }
        }

        return { text: (await startInstall($, mod.latest)) ? t.installing(mod.latest) : t.alreadyInstalling }
      }

      const own = done ?? (mod ? `${t.newMod(mod.latest, mod.current)} ${seen?.isLocal ? t.localCopy : `${t.installHow} ${UPDATE_COMMAND}`}` : failed)
      const found = [
        ...(own === null ? [] : [own]),
        ...(site ? [`${t.newSite(site.latest, site.current)} ${t.newSiteHow} ${SITE_UPDATE_COMMAND}`] : []),
      ]

      return { text: found.length > 0 ? found.join('\n') : t.upToDate }
    }

    // /bars tracker [chemin | auto] : où lire le relevé de claude-usage.
    if (arg === 'tracker' || arg.startsWith('tracker ')) {
      const path = raw.slice('tracker'.length).trim().replace(/^["']|["']$/g, '')

      if (path !== '') {
        await $.store.set(DIR_KEY, path.toLowerCase() === 'auto' ? '' : path)
      }

      await loadTracker($)
      $.ui.invalidate('ui.render')
      const dir = await trackerDir($)
      const data = await read($, tracker)
      const where = data ? t.readFrom(sourceName(data.source)) : t.noReading

      return {
        text: dir ? t.trackerDir(dir, where) : t.trackerAuto(TRACKER_URL, where),
      }
    }

    if (['panel', 'pane', 'panneau'].includes(arg)) {
      await $.ui.open({ id: PANE, title: t.paneTitle })

      return { text: t.paneOpened }
    }

    const named = ALIASES[arg] ?? arg
    const to = (VARIANTS as string[]).includes(named) ? (named as Variant) : following(await read($, variant))
    await setVariant($, to)

    return { text: to === 'off' ? t.hidden : t.shown(t.names[to]) }
  })

  // ---------- la bande au-dessus du prompt ----------

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const which = await read($, variant)

    if (e.props.hasSurvey || which === 'off') {
      return next(e)
    }

    // L'état peut être vide juste après un rechargement : on lit alors les chiffres en direct.
    let now = await read($, levels)

    if (now === null) {
      const usage = await $.session.usage()
      now = toLevels(usage.context, usage.rateLimits)
    }

    const data = await read($, tracker)
    const time = await $.clock.now()
    const { Box, Button, Text } = $.ui.resolve(e)
    const { t, decimal, pct, money, short, duration, shortDuration, shortClock } = LOCALES[await read($, lang)]
    const compact = await read($, compaction)
    const isMini = which === 'mini'
    const cells = isMini ? 10 : 16

    // Une barre en braille, le plein à gauche = l'utilisé, 8 crans par case.
    // Le repère clair marque le rythme (la part de la fenêtre déjà écoulée).
    const bar = (
      label: string,
      color: string,
      unit: string,
      used: number,
      mark: number | null,
      note: string,
      eta: number | null = null,
      // Faux pour le contexte : son repère est la compaction, pas un rythme, donc sans « slack ».
      isPace = true,
    ) => {
      // Le repère de rythme tient sur une colonne de braille : celle de gauche (⡇) ou de droite (⢸) de sa case,
      // selon l'heure. Si l'utilisé remplit déjà toute la case, le repère la prend entière (⣿).
      const pos = mark === null ? -1 : Math.min(cells - 0.001, (mark / 100) * cells)
      const at = mark === null ? -1 : Math.floor(pos)
      const markCh = pos - at < 0.5 ? '⡇' : '⢸'
      const fill = used >= HIGH ? BAD : color
      const runs: { color: string; text: string }[] = []

      brailleCells(used, cells).forEach((cell, i) => {
        const c = i === at ? MARK : cell.isEmpty ? TRACK : fill
        const ch = i === at ? (cell.ch === '⣿' ? '⣿' : markCh) : cell.ch
        const last = runs[runs.length - 1]

        if (last && last.color === c) {
          last.text += ch
        } else {
          runs.push({ color: c, text: ch })
        }
      })

      const over = mark !== null && used > mark
      const parts = [
        // Hors Mini, les libellés sont en chasse fixe et de même largeur : les barres partent du même point.
        <Text color={color} bold mono={!isMini}>
          {isMini ? `${label} ` : label.padEnd(9)}
        </Text>,
        ...runs.map(r => (
          <Text color={r.color} mono>
            {r.text}
          </Text>
        )),
        // Hors Mini, le chiffre et la suite sont aussi en chasse fixe, calés en colonnes d'une ligne à l'autre.
        <Text color={fill} bold mono={!isMini}>
          {isMini ? ` ${used}${unit}` : ` ${String(used).padStart(3)}${unit.padEnd(2)}`}
        </Text>,
      ]

      if (!isMini && note) {
        parts.push(<Text dimColor mono>{note}</Text>)
      }

      if (!isMini && isPace && mark !== null) {
        parts.push(
          <Text color={over ? OVER : UNDER} mono>
            {`  ${`${over ? '-' : '+'}${Math.abs(mark - used)}`.padStart(3)}${unit} ${t.margin}`}
          </Text>,
        )
      }

      if (which === 'detail' && eta !== null) {
        parts.push(<Text color={OVER} mono>{`  ${t.fullIn(shortDuration(eta))}`}</Text>)
      }

      return <Text wrap="truncate-end">{parts}</Text>
    }

    // « 17h30 (1h25) » ou « sam 19h00 (5j2h) » : les heures, les parenthèses et la marge qui suit
    // sont calées en colonnes entre la ligne 5 h et la ligne Semaine.
    const resetParts = (w: Window | null, withDay: boolean) => {
      const ms = w?.resetsAt ? Date.parse(w.resetsAt) - time : NaN

      return w?.resetsAt && Number.isFinite(ms) && ms > 0
        ? { at: shortClock(w.resetsAt, withDay), left: `(${shortDuration(ms)})` }
        : null
    }
    const resets = [resetParts(now.fiveHour, false), resetParts(now.sevenDay, true)]
    const atWidth = Math.max(0, ...resets.map(r => r?.at.length ?? 0))
    const leftWidth = Math.max(0, ...resets.map(r => r?.left.length ?? 0))

    // La taille du contexte, dans la même colonne que les heures de reset :
    // « 230k/400k (max 1M) » ; après un /compact, « 714k → 33k/400k » jusqu'au prochain relevé.
    const max = now.contextWindow ?? 0
    const auto = compact && compact.window < max ? compact : null
    const limit = auto?.window ?? max
    const { before, after } = now.compacted ?? {}
    const size =
      !max || now.contextPercent === null
        ? ''
        : before !== undefined && after !== undefined
          ? `${short(before)} → ${short(after)}/${short(limit)}`
          : now.contextTokens === undefined
            ? ''
            : `${short(now.contextTokens)}/${short(limit)}${auto ? ` (max ${short(max)})` : ''}`
    // La colonne prend la largeur du plus large des trois : « slack » et « left » commencent au même endroit.
    const column = Math.max(atWidth || leftWidth ? atWidth + leftWidth + 3 : 0, size ? size.length + 2 : 0)

    const reset = (w: Window, withDay: boolean) => {
      const r = resetParts(w, withDay)

      return r ? `  ${r.at.padStart(atWidth)} ${r.left.padEnd(leftWidth)}`.padEnd(column) : ''
    }

    const bars = []

    if (now.fiveHour) {
      const w = now.fiveHour
      bars.push(
        bar(
          t.fiveHour,
          BLUE,
          '%⁵',
          clamp(w.percentUsed),
          pace(w, FIVE_HOURS, time),
          reset(w, false),
          fullIn(w, FIVE_HOURS, time),
        ),
      )
    }

    if (now.sevenDay) {
      const w = now.sevenDay
      bars.push(
        bar(
          isMini ? t.weekMini : t.week,
          CLAY,
          '%⁷',
          clamp(w.percentUsed),
          pace(w, SEVEN_DAYS, time),
          reset(w, true),
          fullIn(w, SEVEN_DAYS, time),
        ),
      )
    }

    // Fenêtres de 5 h pleines qui restent cette semaine (« f%⁵ » : f pour fenêtre, ou full), dans toutes les versions,
    // après le contexte.
    const left = windowsLeft(data, now.sevenDay)
    const windows = left === null ? null : (
      <Text color={CLAY} bold>
        {decimal(left)} f%⁵
      </Text>
    )

    if (now.contextPercent !== null) {
      // La taille n'est pas montrée en mini (bar() ignore la note).
      const note = (size ? `  ${size}` : '').padEnd(windows === null ? 0 : column)
      const mark = auto ? Math.min(100, (auto.at / max) * 100) : null
      const ctx = bar(isMini ? 'Ctx' : t.context, VIOLET, '%', clamp(now.contextPercent), mark, note, null, false)

      bars.push(
        isMini || windows === null ? (
          ctx
        ) : (
          <Text wrap="truncate-end">
            {ctx}
            <Text dimColor mono>{`  ${t.left} `}</Text>
            {windows}
          </Text>
        ),
      )
    }

    if (windows !== null && (isMini || now.contextPercent === null)) {
      bars.push(windows)
    }

    const extras = []

    if (which === 'detail') {
      if (data === null) {
        extras.push(<Text dimColor>{t.noTracker}</Text>)
      } else {
        const top = data.products[0]
        const age = data.fetchedAt ? time - Date.parse(data.fetchedAt) : NaN
        const cost = data.tokens ? costs(data.tokens) : null
        const parts = [
          data.api.total > 0 ? t.apiWeek(money(data.api.total)) : '',
          cost && cost.saving !== null ? t.cacheSaving(pct(Math.round(cost.saving))) : '',
          top ? `${top.name} ${pct(Math.round(top.pct))}` : '',
          Number.isFinite(age) ? t.readAgo(duration(age)) : '',
        ].filter(p => p !== '')

        extras.push(
          <Text dimColor wrap="truncate-end">
            {parts.join(' · ')}
          </Text>,
        )

        if (data.error) {
          extras.push(<Text color={OVER}>{t.trackerLine(data.error)}</Text>)
        }
      }
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection={isMini ? 'row' : 'column'} flexWrap="wrap" columnGap={3}>
          {bars}
        </Box>
        {extras}
      </Box>
    )
  })

  // ---------- l'ultra-mini, à droite du pied du prompt ----------
  // Toujours affichée : 5 h puis semaine, chacun dans sa couleur, sans libellé.
  // ▤ ouvre le panneau (l'app de bureau place ses boutons devant le texte). La zone est commune à tous les mods :
  // ce que dessinent les autres (reglages, l'app) reste, par next(e).

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const beneath = await next(e)
    let now = await read($, levels)

    if (now === null) {
      const usage = await $.session.usage()
      now = toLevels(usage.context, usage.rateLimits)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const { t } = LOCALES[await read($, lang)]
    const quotaColor = (used: number, color: string) => (used >= HIGH ? BAD : color)
    const items = []

    // La place est comptée : seulement 5 h puis semaine, en « % » simple (l'indice ⁵/⁷ est large ici),
    // sans délimiteur. La couleur dit lequel est lequel.
    if (now.fiveHour) {
      const u = clamp(now.fiveHour.percentUsed)
      items.push(<Text color={quotaColor(u, BLUE)}>{u}%</Text>)
    }

    if (now.sevenDay) {
      const u = clamp(now.sevenDay.percentUsed)
      items.push(<Text color={quotaColor(u, CLAY)}>{u}%</Text>)
    }

    return (
      <Box flexDirection="row" columnGap={1}>
        {beneath}
        <Button
          key="footer-pane"
          plain
          onPress={async () => {
            await $.ui.open({ id: PANE, title: t.paneTitle })
          }}
        >
          ▤
        </Button>
        {items}
      </Box>
    )
  })

  // ---------- le panneau à côté du chat ----------

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const which = await read($, variant)
    const data = await read($, tracker)
    let now = await read($, levels)

    if (now === null) {
      const usage = await $.session.usage()
      now = toLevels(usage.context, usage.rateLimits)
    }

    // À la minute près : le panneau est redessiné à chaque défilement, et une image dont la source change est rechargée.
    const time = Math.floor((await $.clock.now()) / 60_000) * 60_000
    const { Box, Button, Link, Text } = $.ui.resolve(e)
    const news = await read($, updates)
    // Avant la première recherche (ou juste après un rechargement), la version installée est lue ici.
    const seen = (await read($, check)) ?? { isLocal: false, ...(await snapshot($)) }
    const progress = await read($, install)
    const checks = await read($, checkClicks)
    const currentLang = await read($, lang)
    const { t, decimal, pct, money, short, duration, shortDuration, shortClock, resetClock } = LOCALES[currentLang]
    const compact = await read($, compaction)
    const isText = e.surface === 'terminal'
    const clicks = await read($, siteClicks)
    const wide = Math.max(10, Math.min(30, e.props.bodyColumns - 20))

    // Une barre en blocs fins (8 crans par case, de gauche à droite). Elle se raccourcit pour laisser
    // la place au chiffre qui la suit : le chiffre reste lisible même dans un panneau étroit.
    // Le rouge ne vaut que pour un quota (`isQuota`) : une part de répartition ou de coût garde sa couleur.
    const level = (label: string, color: string, used: number, note: string, cells = wide, isQuota = false, mark: number | null = null) => {
      const room = Math.max(4, Math.min(cells, e.props.bodyColumns - 2 - 12 - 1 - note.length))
      const runs = blockRuns(used, mark, room, isQuota && used >= HIGH ? BAD : color)

      return (
        <Text wrap="truncate-end">
          <Text bold mono>
            {label.padEnd(12)}
          </Text>
          {runs.map(r => (
            <Text color={r.color} mono>
              {r.text}
            </Text>
          ))}
          <Text bold> {note}</Text>
        </Text>
      )
    }

    /** Le tracker fait renouveler son jeton tout seul : l'alerte ne sort que si un relevé a échoué avec un jeton expiré. */
    const alerts = () => {
      const isExpired = data?.tokenExpiresAt ? Date.parse(data.tokenExpiresAt) <= time : false
      const text = !data?.error ? '' : isExpired ? t.tokenExpired : `${t.trackerError}${data.error}`

      return text === ''
        ? []
        : [
            <Box marginBottom={1}>
              <Text color={OVER} wrap="wrap">
                {text}
              </Text>
            </Box>,
          ]
    }

    const title = (text: string) => (
      <Box marginTop={1}>
        <Text bold>{text}</Text>
      </Box>
    )

    // Largeur des graphiques : celle du panneau, à peu près (une colonne fait environ 7 px).
    const chartWidth = Math.round(Math.max(230, Math.min(560, (e.props.bodyColumns - 2) * 7.2)))

    /** Un graphique sous son titre, le chiffre à retenir en face. Un terminal, qui ne dessine pas d'image, garde `plain`. */
    const chart = (name: string, figure: string, svg: Drawing, plain: string, color: string) => {
      const drawing = () => {
        if (e.surface === 'terminal') {
          return <Text color={color} mono wrap="truncate-end">{plain}</Text>
        }

        const { Svg } = $.ui.resolve(e)

        // Taille annoncée : sans elle, l'image fait 0 px le temps de se charger, et le panneau remonte tout seul.
        return <Svg source={svg.source} width={svg.width} height={svg.height} alt={figure === '' ? name : `${name} : ${figure}`} />
      }

      rows.push(
        <Box flexDirection="column" marginTop={1}>
          <Box flexDirection="row" justifyContent="space-between" columnGap={2}>
            <Text bold>{name}</Text>
            <Text bold>{figure}</Text>
          </Box>
          {drawing()}
        </Box>,
      )
    }

    const legend = (parts: { name: string; color: string; value: string }[]) => (
      <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
        {parts.map(p => (
          <Text>
            <Text color={p.color}>■ </Text>
            <Text dimColor>{p.name} </Text>
            <Text>{p.value}</Text>
          </Text>
        ))}
      </Box>
    )

    // Les mêmes colonnes que la bande : nom, utilisé, heure du reset (temps restant), écart au rythme, arrivée au reset.
    const quotas = [
      ...(now.fiveHour ? [{ name: t.fiveHour, color: BLUE, w: now.fiveHour, span: FIVE_HOURS, unit: '%⁵', withDay: false }] : []),
      ...(now.sevenDay ? [{ name: t.week, color: CLAY, w: now.sevenDay, span: SEVEN_DAYS, unit: '%⁷', withDay: true }] : []),
    ].map(q => {
      const ms = q.w.resetsAt ? Date.parse(q.w.resetsAt) - time : NaN
      const isLive = q.w.resetsAt !== undefined && Number.isFinite(ms) && ms > 0

      return { ...q, at: isLive ? shortClock(q.w.resetsAt ?? '', q.withDay) : '', left: isLive ? `(${shortDuration(ms)})` : '' }
    })
    const atWidth = Math.max(0, ...quotas.map(q => q.at.length))
    const leftWidth = Math.max(0, ...quotas.map(q => q.left.length))

    const quota = (q: (typeof quotas)[number]) => {
      const used = clamp(q.w.percentUsed)
      const mark = pace(q.w, q.span, time)
      const end = endAt(q.w, q.span, time)
      const isOver = mark !== null && used > mark
      const gap = used >= 100 ? t.full : mark === null ? '' : `${`${isOver ? '-' : '+'}${Math.abs(mark - used)}`.padStart(3)}${q.unit}${e.props.bodyColumns < 46 ? '' : ` ${t.margin}`}`
      const isNarrow = e.props.bodyColumns < 52

      rows.push(
        <Text wrap="truncate-end">
          <Text color={q.color}>■ </Text>
          <Text bold mono>{`${q.name.padEnd(isNarrow ? 8 : 9)}${String(used).padStart(3)}${q.unit}`}</Text>
          <Text dimColor mono>{`  ${q.at.padStart(atWidth)}${isNarrow ? '' : ` ${q.left.padEnd(leftWidth)}`}`}</Text>
          <Text color={used >= 100 || isOver ? OVER : UNDER} mono>{`  ${gap}`}</Text>
          {end === null || used >= 100 || e.props.bodyColumns < 64 ? null : (
            <Text dimColor mono>{`  → ${Math.round(end)}${q.unit}`}</Text>
          )}
        </Text>,
      )
    }

    // Ce qui empêche les chiffres d'être à jour passe en premier : en bas d'un long panneau, personne ne le voit.
    const rows = [...alerts()]

    const copyButton = (key: string, label: string, command: string) => (
      <Button
        key={key}
        label={label}
        variant="secondary"
        onPress={async press => {
          const isCopied = await $.ui.copy({ text: command, surface: press.surface }).then(r => r.isCopied, () => false)
          $.ui.toast(isCopied ? t.copied : t.copyFailed(command))
        }}
      />
    )

    /** Un avis de nouvelle version : ce qui est sorti, la commande, et de quoi la copier. */
    const notice = (key: string, what: string, how: string, command: string) => (
      <Box flexDirection="column" marginBottom={1}>
        {what === '' ? null : <Text bold wrap="wrap">{what}</Text>}
        <Text dimColor wrap="wrap">{how}</Text>
        <Text mono wrap="wrap">{command}</Text>
        <Box flexDirection="row">{copyButton(key, t.copyCommand, command)}</Box>
      </Box>
    )

    // La version à proposer, et ce que l'installation demandée par un clic est devenue.
    const latest = news.mod && (seen.current === null || isNewer(news.mod.latest, seen.current)) ? news.mod.latest : null
    const isDone = progress?.state === 'done' && seen.current !== null && isNewer(progress.version, seen.current) && !(latest && isNewer(latest, progress.version))

    if (progress?.state === 'installing' && isInstalling) {
      rows.push(<Text bold wrap="wrap">{t.installing(progress.version)}</Text>)
    } else if (isDone && progress) {
      rows.push(
        <Box marginBottom={1}>
          <Text bold color={UNDER} wrap="wrap">{t.installed(progress.version)}</Text>
        </Box>,
      )
    } else if (news.mod && latest) {
      rows.push(
        <Box flexDirection="column" marginBottom={1}>
          <Text bold wrap="wrap">{t.newMod(latest, news.mod.current)}</Text>
          {seen.isLocal ? (
            <Text dimColor wrap="wrap">{t.localCopy}</Text>
          ) : (
            <Box flexDirection="row">
              <Button
                key="install-mod"
                label={t.updateTo(latest)}
                variant="primary"
                onPress={async () => {
                  await startInstall($, latest)
                }}
              />
            </Box>
          )}
        </Box>,
      )

      if (!seen.isLocal && progress?.state === 'failed' && progress.version === latest) {
        rows.push(<Text color={OVER} wrap="wrap">{t.installFailed(progress.reason)}</Text>)
        rows.push(notice('copy-mod', '', t.newModHow, UPDATE_COMMAND))
      }
    }

    if (news.site) {
      rows.push(notice('copy-site', t.newSite(news.site.latest, news.site.current), t.newSiteHow, SITE_UPDATE_COMMAND))
    }

    if (now.fiveHour === null && now.sevenDay === null && now.contextPercent === null) {
      rows.push(<Text dimColor wrap="wrap">{t.noQuota}</Text>)
    }

    // L'anneau du tracker, partout où une image peut se dessiner (pas dans un terminal : les barres y restent).
    const hasRing = e.surface !== 'terminal' && (now.fiveHour !== null || now.sevenDay !== null)

    if (e.surface !== 'terminal' && hasRing) {
      const { Svg } = $.ui.resolve(e)
      const { fiveHour, sevenDay } = now
      const ring = (w: Window, span: number, color: string, isInner: boolean, marks: number[]): Ring => ({
        r: isInner ? 82 : 114,
        width: 16,
        used: w.percentUsed,
        pace: pace(w, span, time),
        end: endAt(w, span, time),
        color,
        isInner,
        marks,
      })
      const seventh = [1, 2, 3, 4, 5, 6].map(d => (d * 100) / 7)
      const rings = [
        ...(sevenDay ? [ring(sevenDay, SEVEN_DAYS, CLAY, false, seventh)] : []),
        ...(fiveHour ? [ring(fiveHour, FIVE_HOURS, BLUE, sevenDay !== null, [20, 40, 60, 80])] : []),
      ]
      const figures = [
        ...(fiveHour ? [{ text: `${clamp(fiveHour.percentUsed)}%`, color: BLUE }] : []),
        ...(sevenDay ? [{ text: `${clamp(sevenDay.percentUsed)}%`, color: CLAY }] : []),
      ].map((f, i, all) => ({ ...f, y: all.length === 1 ? RING.y + 12 : RING.y - 8 + i * 40 }))
      const said = [
        ...(sevenDay ? [`${t.week} ${pct(clamp(sevenDay.percentUsed))}`] : []),
        ...(fiveHour ? [`${t.fiveHour} ${pct(clamp(fiveHour.percentUsed))}`] : []),
      ]

      rows.push(
        <Box flexDirection="row" justifyContent="center" marginBottom={1}>
          <Svg source={ringSvg(rings, figures)} alt={t.ringAlt(said.join(', '))} width={300} height={ringHeight(rings)} />
        </Box>,
      )
    }

    // Dans un terminal, sans anneau, chaque quota garde sa barre.
    for (const q of quotas) {
      if (isText) {
        rows.push(level(q.name, q.color, q.w.percentUsed, pct(clamp(q.w.percentUsed), q.unit), wide, true, pace(q.w, q.span, time)))
      }

      quota(q)
    }

    if (now.contextPercent !== null) {
      const used = clamp(now.contextPercent)
      const cells = Math.max(6, Math.min(24, e.props.bodyColumns - 22))
      const color = used >= HIGH ? BAD : VIOLET
      const max = now.contextWindow ?? 0
      const auto = compact && compact.window < max ? compact : null
      const mark = auto ? Math.min(100, (auto.at / max) * 100) : null
      const name = (
        <Text wrap="truncate-end">
          <Text color={VIOLET}>■ </Text>
          <Text bold mono>{`${t.context.padEnd(e.props.bodyColumns < 52 ? 8 : 9)}${String(used).padStart(3)}%   `}</Text>
          {isText
            ? blockRuns(used, mark, cells, color).map(r => (
                <Text color={r.color} mono>
                  {r.text}
                </Text>
              ))
            : null}
        </Text>
      )

      if (e.surface === 'terminal') {
        rows.push(name)
      } else {
        const { Svg } = $.ui.resolve(e)
        const bar = levelSvg(cells * 8, used, color, mark)
        rows.push(
          <Box flexDirection="row" alignItems="center">
            {name}
            <Svg source={bar.source} width={bar.width} height={bar.height} alt={`${t.context} : ${pct(used)}`} />
          </Box>,
        )
      }

      if (max && now.contextTokens !== undefined) {
        const size = t.contextSize(short(now.contextTokens), short(auto?.window ?? max), auto ? short(max) : null)
        rows.push(<Text dimColor wrap="truncate-end">{`  ${size}`}</Text>)
      }
    }

    const promo = promoAt(data?.promo ?? null, time)

    if (promo) {
      rows.push(<Text color={VIOLET} bold>{t.promo(String(promo.mult), resetClock(promo.end, true))}</Text>)
    }

    if (data === null) {
      rows.push(title('Claude Usage'))
      rows.push(<Text dimColor wrap="wrap">{t.noTrackerPane}</Text>)
      rows.push(<Text wrap="wrap">{t.installWhat}</Text>)
      rows.push(
        <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
          {copyButton('copy-install', t.installCopy, INSTALL_COMMAND)}
          <Link href={GUIDE_URL} label={t.installGuide} />
        </Box>,
      )
    } else {
      const left = windowsLeft(data, now.sevenDay)

      if (left !== null && data.ratio !== null) {
        const all = 100 / data.ratio
        chart(t.windows, `≈ ${decimal(left)}`, pipsSvg(chartWidth, left, all), '■'.repeat(Math.round(left)) + '□'.repeat(Math.max(0, Math.round(all) - Math.round(left))), CLAY)
      }

      if (data.products.length > 0) {
        // Trois produits au plus, puis « Autres » en gris : au-delà, les couleurs ne se distinguent plus.
        const rest = data.products.slice(3)
        const parts = [
          ...data.products.slice(0, 3).map((p, i) => ({ name: p.name, value: p.pct, color: [CLAY, BLUE, SAGE][i] ?? MUTED })),
          ...(rest.length > 0 ? [{ name: t.others, value: rest.reduce((s, p) => s + p.pct, 0), color: AXIS }] : []),
        ]
        chart(t.breakdown, '', shareSvg(chartWidth, parts), '', CLAY)
        rows.push(legend(parts.map(p => ({ name: p.name, color: p.color, value: pct(Math.round(p.value)) }))))
      }

      const day = lastDay(data.hourly, time)

      if (day.some(v => v > 0)) {
        const peak = pct(Math.round(Math.max(...day)), '%⁵')
        const hourOf = (i: number) => `${new Date(time - (23 - i) * 3600_000).getHours()}${currentLang === 'fr' ? ' h' : 'h'}`
        chart(t.perHour, '', hoursSvg(chartWidth, day, hourOf, peak), spark(day), BLUE)
      }

      if (data.api.total > 0) {
        const families = FAMILY_ORDER.map(f => ({ f, usd: data.api.days.reduce((s, d) => s + (d.usd[f] ?? 0), 0) })).filter(x => x.usd > 0)
        const initial = (d: string) =>
          new Intl.DateTimeFormat(currentLang === 'fr' ? 'fr-FR' : 'en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)).replace('.', '')
        chart(
          t.costPerDay,
          money(data.api.total),
          daysSvg(
            chartWidth,
            data.api.days.map(d => ({
              name: initial(d.day),
              total: money(Math.round(d.usd.total ?? 0)).replace(/[.,]\d+/, ''),
              parts: families.map(x => ({ value: d.usd[x.f] ?? 0, color: FAMILY_COLOR[x.f] ?? AXIS })),
            })),
          ),
          spark(data.api.days.map(d => d.usd.total ?? 0)),
          CLAY,
        )
        rows.push(
          legend(families.map(x => ({ name: x.f === 'other' ? t.others : `${x.f[0]?.toUpperCase()}${x.f.slice(1)}`, color: FAMILY_COLOR[x.f] ?? AXIS, value: money(x.usd) }))),
        )
      }

      const known = data.ratioDaily.filter(d => d.ratio !== null)

      if (data.ratio !== null && known.length > 1) {
        const date = (d: string | undefined) =>
          d ? new Intl.DateTimeFormat(currentLang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`)) : ''
        chart(
          t.windowCost,
          pct(decimal(data.ratio), '%⁷'),
          dotsSvg(chartWidth, data.ratioDaily.map(d => d.ratio), data.ratio, v => pct(Math.round(v)), [date(data.ratioDaily[0]?.day), date(data.ratioDaily[data.ratioDaily.length - 1]?.day)]),
          data.ratioDaily.map(d => (d.ratio === null ? ' ' : spark([d.ratio, Math.max(...known.map(k => k.ratio ?? 0))])[0])).join(''),
          CLAY,
        )
      }
    }

    const age = data?.fetchedAt ? time - Date.parse(data.fetchedAt) : NaN

    // La ligne discrète des mises à jour : version installée, dernière recherche, résultat.
    const sinceCheck = seen.checkedAt === null ? NaN : time - seen.checkedAt
    const versionLine = [
      `${t.paneTitle} ${seen.current ?? '?'}`,
      ...(pendingCheck !== null
        ? [t.checking]
        : seen.checkedAt === null
          ? [t.neverChecked]
          : [
              sinceCheck < 60_000 ? t.checkedNow : t.checkedAgo(duration(sinceCheck)),
              seen.isFailed ? t.checkFailed : latest && !isDone ? t.isAvailable(latest) : t.isUpToDate,
            ]),
    ].join(' · ')

    return (
      <Box flexDirection="column" paddingX={1}>
        {rows}
        <Box marginTop={1} flexDirection="row" flexWrap="wrap" columnGap={1}>
          {/* Un bouton cliqué garde le focus, et l'app maintient à l'écran ce qui a le focus : le panneau ne pouvait plus
              défiler. L'API n'a rien pour rendre le focus ; une nouvelle clé en fait un autre bouton, sans focus. */}
          <Button
            key={`site-${clicks}`}
            label={t.openSite}
            variant="primary"
            onPress={async () => {
              await update($, siteClicks, n => n + 1)
              $.ui.invalidate('ui.render')
              await openSite($)
            }}
          />
          <Button
            key="reload"
            label={t.reload}
            variant="secondary"
            onPress={async () => {
              await loadTracker($)
              $.ui.invalidate('ui.render')
            }}
          />
          {Number.isFinite(age) ? <Text dimColor>{t.readAgo(duration(age))}</Text> : null}
        </Box>
        <Box marginTop={1} flexDirection="row" flexWrap="wrap" columnGap={1}>
          <Text dimColor wrap="wrap">{versionLine}</Text>
          <Button
            key={`check-${checks}`}
            label={t.checkButton}
            variant="secondary"
            onPress={async () => {
              await update($, checkClicks, n => n + 1)
              $.clock.after(0, () => checkUpdates($, true))
            }}
          />
        </Box>
        <Box marginTop={1} flexDirection="row" flexWrap="wrap" columnGap={1}>
          <Text dimColor>{t.band}</Text>
          {VARIANTS.map(v => (
            <Button
              key={`set-${v}`}
              label={t.names[v]}
              variant={v === which ? 'primary' : 'secondary'}
              onPress={() => setVariant($, v)}
            />
          ))}
        </Box>
        <Box marginTop={1} flexDirection="row" flexWrap="wrap" columnGap={1}>
          <Text dimColor>{t.language}</Text>
          {LANGS.map(l => (
            <Button
              key={`lang-${l}`}
              label={LANG_NAMES[l]}
              variant={l === currentLang ? 'primary' : 'secondary'}
              onPress={() => setLang($, l)}
            />
          ))}
        </Box>
      </Box>
    )
  })
}
