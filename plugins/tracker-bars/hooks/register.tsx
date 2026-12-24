import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionContextUsage, SessionRateLimit } from 'claude-code'

import type { Api, Family, Lang, Levels, Promo, Rate, Tokens, Tracker, Variant, Window } from '../types'

// Palette de claude-usage-tracker (app/web/css/style.css).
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

const PANE = 'tracker-bars'
const VARIANTS: Variant[] = ['mini', 'rythme', 'detail', 'off']
// `rythme` reste le nom interne de la version Pace, gardé dans le store depuis la 0.1.0.
const ALIASES: Record<string, Variant> = { pace: 'rythme', hidden: 'off' }
/** Source d'un relevé lu sur le serveur local ; traduite à l'affichage. */
const LOCAL_SERVER = 'local-server'

const levels = atom({ plugin: 'tracker-bars', key: 'levels' } as const, null)
const variant = atom({ plugin: 'tracker-bars', key: 'variant' } as const, 'rythme')
const tracker = atom({ plugin: 'tracker-bars', key: 'tracker' } as const, null)
const lang = atom({ plugin: 'tracker-bars', key: 'lang' } as const, 'en')

// ---------- langue ----------
// Anglais par défaut ; `/bars lang fr` ou le panneau passe en français (gardé dans le store).
// Tout texte affiché vit ici : un texte ajouté dans EN manque à la compilation tant qu'il n'est pas dans FR.

const LANGS: Lang[] = ['en', 'fr']
const LANG_NAMES: Record<Lang, string> = { en: 'English', fr: 'Français' }

const EN = {
  paneTitle: 'Claude usage',
  names: { mini: 'Mini', rythme: 'Pace', detail: 'Detail', off: 'Hidden' } as Record<Variant, string>,
  // Bande
  fiveHour: '5h',
  week: 'Week',
  weekMini: 'Wk',
  context: 'Context',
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
  toastFive: '5-hour window',
  toastWeek: 'Week',
  // Commande
  commandDescription: 'Usage bars: pick a version (mini, pace, detail, off), open the panel, set the language or the tracker folder',
  commandHint: 'mini | pace | detail | off | panel | lang [en|fr] | tracker [path]',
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
  quota: 'Quota',
  resetIn: (d: string) => `resets in ${d}`,
  resetUnknown: 'reset unknown',
  full: (d: string, at: string) => `full · back in ${d}${at ? ` · ${at}` : ''}`,
  atReset: (v: string) => `at this pace, ${v} at the reset`,
  ringAlt: (list: string) => `Two rings, week outside and 5 hours inside: ${list}`,
  noQuota: 'No quota figures yet: they arrive with the first reply of the session.',
  overPace: (v: string) => `${v} over pace`,
  underPace: (v: string) => `${v} of slack`,
  noTrackerPane: 'No reading found. Start the tracker server (python app/run.py start), or set its folder: /bars tracker <path>.',
  budget: 'Remaining budget',
  windowsLeft: 'full 5-hour windows before the weekly reset',
  oneWindow: (v: string) => `one full window ≈ ${v}`,
  ratioPerDay: 'ratio per day',
  breakdown: 'Weekly breakdown',
  tokenCost: 'Token cost this week (Claude Code)',
  tokenCostNote: 'share of cost · price per token · number of tokens',
  input: 'Input',
  cacheWrite: 'Cache write',
  cacheRead: 'Cache read',
  output: 'Output',
  saving: (p: string) => `Caching saves ${p} of the cost`,
  cacheHit: (p: string) => `cache hit rate ${p}`,
  thinking: (p: string) => `thinking ${p} of output`,
  subagents: (p: string) => `subagents ${p}`,
  messages: (n: number) => (n === 1 ? '1 message' : `${n.toLocaleString('en-GB')} messages`),
  tokensPerPoint: (n: string) => `${n} tok per %⁷`,
  costPerDay: (n: number) => `Cost per day (last ${n} active days)`,
  today: 'Today',
  inputEquivalent: (day: string, n: string) => `${day}: ${n} input-token equivalent`,
  perHour: '5-hour window used per hour (24h)',
  peak: (v: string) => `Peak: ${v} in one hour`,
  apiCost: 'Cost at API prices (Claude Code)',
  last7: 'Last 7 days: ',
  why: { usage: "not measurable: never a quarter of a day's cost", fit: 'not measurable: the days contradict each other' },
  promo: (mult: string, end: string) => `Promotion ×${mult} until ${end}: one %⁷ is worth ${mult} times its usual value`,
  pointValue: 'Value of 1 %⁷ (├─●─┤ = 95% interval)',
  dayUnit: 'd',
  remaining: (five: boolean) => `Remaining at API prices · ${five ? '5-hour window · ' : ''}week`,
  fitted: (kept: number, days: number) => `fitted on ${kept} of ${days} days`,
  priceNote: "API list prices; the quota's real weighting is not published",
  readingAge: (d: string) => `Tracker reading from ${d} ago`,
  readingUndated: 'Undated tracker reading',
  tokenExpired: 'Tracker token expired: run `claude` once in a terminal.',
  tokenExpires: (d: string) => `Tracker token: expires in ${d}.`,
  trackerError: 'Tracker error: ',
  band: 'Band:',
  language: 'Language:',
  reload: 'Reload tracker ↻',
}

const FR: typeof EN = {
  paneTitle: 'Usage Claude',
  names: { mini: 'Mini', rythme: 'Rythme', detail: 'Détail', off: 'Masquée' },
  fiveHour: '5 h',
  week: 'Semaine',
  weekMini: 'Sem',
  context: 'Contexte',
  margin: 'marge',
  fullIn: d => `plein dans ~${d}`,
  left: 'reste',
  noTracker: "Tracker : aucun relevé trouvé (/bars tracker pour l'indiquer).",
  apiWeek: m => `${m} API sur 7 j`,
  cacheSaving: p => `cache −${p}`,
  readAgo: d => `relevé il y a ${d}`,
  trackerLine: e => `Tracker : ${e}`,
  toast: (label, n, unit) => `${label} : ${n} ${unit} utilisés`,
  toastFive: 'Fenêtre 5 h',
  toastWeek: 'Semaine',
  commandDescription: "Barres d'usage : choisir la version (mini, rythme, detail, off), ouvrir le panneau, changer la langue ou indiquer le dossier du tracker",
  commandHint: 'mini | rythme | detail | off | panneau | lang [en|fr] | tracker [chemin]',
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
  quota: 'Quota',
  resetIn: d => `reset dans ${d}`,
  resetUnknown: 'reset inconnu',
  full: (d, at) => `plein · reprise dans ${d}${at ? ` · ${at}` : ''}`,
  atReset: v => `à ce rythme, ${v} au reset`,
  ringAlt: list => `Deux anneaux, semaine dehors et 5 h dedans : ${list}`,
  noQuota: "Pas encore de chiffres de quota : ils arrivent avec la première réponse de la session.",
  overPace: v => `${v} au-dessus du rythme`,
  underPace: v => `${v} de marge`,
  noTrackerPane: 'Aucun relevé trouvé. Lance le serveur du tracker (python app/run.py start), ou indique son dossier : /bars tracker <chemin>.',
  budget: 'Budget restant',
  windowsLeft: 'fenêtres de 5 h pleines avant le reset de la semaine',
  oneWindow: v => `une fenêtre pleine ≈ ${v}`,
  ratioPerDay: 'ratio par jour',
  breakdown: 'Répartition de la semaine',
  tokenCost: 'Coût des tokens de la semaine (Claude Code)',
  tokenCostNote: "part du coût · prix d'un token · nombre de tokens",
  input: 'Entrée',
  cacheWrite: 'Écr. cache',
  cacheRead: 'Lect. cache',
  output: 'Sortie',
  saving: p => `Le cache économise ${p} du coût`,
  cacheHit: p => `taux de cache ${p}`,
  thinking: p => `réflexion ${p} de la sortie`,
  subagents: p => `sous-agents ${p}`,
  messages: n => (n === 1 ? '1 message' : `${n.toLocaleString('fr-FR')} messages`),
  tokensPerPoint: n => `${n} tok par %⁷`,
  costPerDay: n => `Coût par jour (${n} derniers jours actifs)`,
  today: "Aujourd'hui",
  inputEquivalent: (day, n) => `${day} : ${n} en équivalent tokens d'entrée`,
  perHour: 'Fenêtre 5 h utilisée par heure (24 h)',
  peak: v => `Pic : ${v} en une heure`,
  apiCost: "Coût au prix de l'API (Claude Code)",
  last7: '7 derniers jours : ',
  why: { usage: "pas mesurable : jamais un quart du coût d'une journée", fit: 'pas mesurable : les jours se contredisent' },
  promo: (mult, end) => `Promotion ×${mult} jusqu'au ${end} : un %⁷ vaut ${mult} fois plus que d'habitude`,
  pointValue: 'Valeur de 1 %⁷ (├─●─┤ = intervalle à 95 %)',
  dayUnit: 'j',
  remaining: five => `Reste au prix de l'API · ${five ? 'fenêtre 5 h · ' : ''}semaine`,
  fitted: (kept, days) => `ajustement sur ${kept} jours sur ${days}`,
  priceNote: 'prix catalogue de l’API ; la pondération réelle du quota n’est pas publiée',
  readingAge: d => `Relevé du tracker il y a ${d}`,
  readingUndated: 'Relevé du tracker sans date',
  tokenExpired: 'Jeton du tracker expiré : lance `claude` une fois dans un terminal.',
  tokenExpires: d => `Jeton du tracker : expire dans ${d}.`,
  trackerError: 'Erreur du tracker : ',
  band: 'Bande :',
  language: 'Langue :',
  reload: 'Relire le tracker ↻',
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

  const until = (resetsAt: string | undefined, now: number): string => {
    const ms = resetsAt ? Date.parse(resetsAt) - now : NaN

    return Number.isFinite(ms) && ms > 0 ? duration(ms) : ''
  }

  const times = (n: number, cost: number): string => {
    const v = n > 0 ? cost / n : 0

    return `×${Number.isInteger(v) ? v : decimal(v, v < 1 ? 1 : 2)}`
  }

  /** D'où vient le relevé, à afficher. */
  const sourceName = (source: string): string => (source === LOCAL_SERVER ? t.localServer : source)

  return { t, decimal, pct, money, count, duration, shortDuration, shortClock, resetClock, until, times, sourceName }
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
})

/** Un nom trop long pour sa colonne : coupé avec « … », jamais en silence. */
const clip = (name: string, max: number) => (name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name)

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

// ---------- l'anneau de claude-usage-tracker (app/web/js/gauge.js), en image ----------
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

const ringSvg = (rings: Ring[], center: { text: string; color: string; y: number }[]): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 272" width="300" height="272" fill="none">${rings.map(ringMarkup).join('')}${center
    .map(
      c =>
        `<text x="${RING.x}" y="${c.y}" text-anchor="middle" font-family="Georgia, serif" font-size="36" fill="${c.color}">${c.text}</text>`,
    )
    .join('')}</svg>`

// Prix d'un token de chaque type, en « tokens d'entrée » : les rapports de prix publics de l'API,
// les mêmes que dans claude-usage-tracker (web/js/charts.js). La pondération réelle du quota n'est pas publiée.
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

/**
 * Une barre d'erreur en texte, sur `span` cases de 0 à `top` : ├ borne basse, ● estimation, ┤ borne haute ;
 * un haut non borné finit en ┄ jusqu'au bord.
 */
const whisker = (r: Rate, top: number, span: number): string => {
  const at = (v: number) => Math.max(0, Math.min(span - 1, Math.round((v / top) * (span - 1))))
  const lo = at(r.lo)
  const mid = at(r.usd)
  const open = !Number.isFinite(r.hi)
  const hi = open ? span - 1 : at(r.hi)
  const cells: string[] = Array.from({ length: span }, (_, i) => (i < lo || i > hi ? ' ' : open && i > mid ? '┄' : '─'))
  cells[lo] = '├'

  if (!open) {
    cells[hi] = '┤'
  }

  cells[mid] = '●'

  return cells.join('')
}

const SPARKS = '▁▂▃▄▅▆▇█'

const spark = (values: number[]): string => {
  const max = Math.max(...values, 0)

  return values
    .map(v => (max <= 0 || v <= 0 ? SPARKS[0] : SPARKS[Math.min(7, Math.ceil((v / max) * 7))]))
    .join('')
}

// ---------- données de claude-usage-tracker ----------

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

const toTokens = (x: any): Tokens => ({
  input: num(x?.input) ?? 0,
  cacheWrite: num(x?.cache_write) ?? 0,
  cacheWrite1h: num(x?.cache_write_1h) ?? 0,
  cacheRead: num(x?.cache_read) ?? 0,
  output: num(x?.output) ?? 0,
})

// ---------- coût au prix de l'API, et valeur d'un point de semaine ----------
// Même calcul que claude-usage-tracker (app/web/js/apicost.js) : garder les deux pareils.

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

const modelName = (id: string): string => {
  const m = /claude-(\w+)-(\d+)(?:-(\d+))?/.exec(id)

  return m && m[1] ? `${m[1][0]?.toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id
}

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

/** Les familles que l'ajustement sépare. */
const FITTED: Family[] = ['opus', 'sonnet', 'fable', 'haiku']

/** Inverse d'une petite matrice carrée (Gauss-Jordan, pivot partiel) ; null si elle est singulière. */
const invert = (M: number[][]): number[][] | null => {
  const n = M.length
  const A = M.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))])

  for (let c = 0; c < n; c += 1) {
    let p = c

    for (let r = c + 1; r < n; r += 1) {
      if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) {
        p = r
      }
    }

    if (Math.abs(A[p]![c]!) < 1e-12) {
      return null
    }

    ;[A[c], A[p]] = [A[p]!, A[c]!]
    const d = A[c]![c]!
    A[c] = A[c]!.map(v => v / d)

    for (let r = 0; r < n; r += 1) {
      if (r !== c) {
        const k = A[r]![c]!
        A[r] = A[r]!.map((v, j) => v - k * A[c]![j]!)
      }
    }
  }

  return A.map(row => row.slice(n))
}

/** t de Student bilatéral à 95 %, selon les degrés de liberté. */
const T95 = [12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.1, 2.09, 2.09]
const t95 = (dof: number) => (dof < 1 ? Infinity : (T95[dof - 1] ?? 1.96 + 2.4 / dof))

/**
 * Chaque jour donne une équation : points = somme, sur Opus, Sonnet, Fable et Haiku, de $ / ($ par point).
 * Les points sont ceux de Claude Code quand la répartition par produit existe, sinon ceux de la semaine entière,
 * qui comptent aussi Cowork et les chats : ceux-là ne font qu'ajouter des points, donc les jours qui en ont nettement
 * plus que prévu sont écartés et le calcul est refait. Jours sous 3 points écartés aussi.
 * Pendant une promotion (« usage ×2 »), un point paie plus de travail : le tracker (1.2.0) donne aussi les points
 * ramenés au tarif normal (`d7_base`, `d7_code_base`), et marque les jours d'un ancien forfait (`old_plan`), écartés.
 * Les valeurs obtenues sont donc hors promotion ; `atRate` les remet au taux du moment pour l'affichage.
 * Moindres carrés pondérés (poids 1 / points) ; l'intervalle est celui à 95 % de l'ajustement (t de Student).
 */
const toApi = (d: any, now: number): Api => {
  const cc = new Map<string, number>()

  for (const r of Array.isArray(d.breakdown?.rows) ? d.breakdown.rows : []) {
    if (r?.key === 'claude_code' && Array.isArray(r.days)) {
      for (const x of r.days) {
        const pts = num(x?.pts)

        if (typeof x?.day === 'string' && pts !== null) {
          cc.set(x.day, pts)
        }
      }
    }
  }

  const all: any[] = Array.isArray(d.tokens?.days) ? d.tokens.days : []
  const since = new Date(now - 6 * 24 * 3600_000).toISOString().slice(0, 10)
  const week = new Map<string, number>()

  for (const x of all.filter(x => typeof x?.day === 'string' && x.day >= since)) {
    for (const [id, v] of Object.entries(x?.models ?? {})) {
      week.set(id, (week.get(id) ?? 0) + usd(id, v))
    }
  }

  const rows: { pts: number; x: number[]; total: number }[] = []

  for (const x of all) {
    const d7 = num(x?.d7)
    const base = num(x?.d7_base)
    const code = num(x?.d7_code)
    const shown = code ?? cc.get(x?.day) ?? d7
    const factor = d7 !== null && d7 > 0 && base !== null && base > 0 ? base / d7 : 1
    const pts = shown === null ? null : code !== null ? (num(x?.d7_code_base) ?? shown * factor) : shown * factor
    const c = byFamily(x?.models)
    const total = c.total ?? 0

    if (!x?.old_plan && shown !== null && shown >= 3 && pts !== null && total > 0 && (c.other ?? 0) <= total * 0.05) {
      rows.push({ pts, x: FITTED.map(f => c[f] ?? 0), total })
    }
  }

  // Une famille n'est mesurée que si elle a fait au moins un quart du coût d'une journée.
  const has = FITTED.map((_, j) => j).filter(j => rows.some(r => (r.x[j] ?? 0) >= 0.25 * r.total))

  const solve = (kept: typeof rows) => {
    const M = has.map(() => has.map(() => 0))
    const b = has.map(() => 0)

    for (const r of kept) {
      const w = 1 / r.pts
      has.forEach((a, i) => {
        b[i] = (b[i] ?? 0) + w * (r.x[a] ?? 0) * r.pts
        has.forEach((c, j) => {
          const row = M[i]!
          row[j] = (row[j] ?? 0) + w * (r.x[a] ?? 0) * (r.x[c] ?? 0)
        })
      })
    }

    const inv = invert(M)

    return inv ? { inv, coef: inv.map(row => row.reduce((s, v, j) => s + v * (b[j] ?? 0), 0)) } : null
  }

  const models = [...week.entries()]
    .map(([id, v]) => ({ id, name: modelName(id), family: familyOf(id), usd: v }))
    .filter(m => m.usd > 0)
    .sort((a, b) => b.usd - a.usd)
  const out: Api = {
    week: { total: models.reduce((s, m) => s + m.usd, 0), models },
    rates: { opus: null, sonnet: null, fable: null, haiku: null },
    why: { opus: 'usage', sonnet: 'usage', fable: 'usage', haiku: 'usage' },
    kept: 0,
    days: rows.length,
  }

  if (has.length === 0 || rows.length <= has.length) {
    return out
  }

  let kept = rows
  let fit = solve(kept)
  const fitted = (r: (typeof rows)[number]) =>
    fit ? has.reduce((s, j, i) => s + (fit!.coef[i] ?? 0) * (r.x[j] ?? 0), 0) : 0

  for (let i = 0; i < 5 && fit; i += 1) {
    const next = rows.filter(r => {
      const p = fitted(r)

      return p > 0 && (r.pts - p) / p < 0.6
    })

    if (next.length === kept.length || next.length <= has.length) {
      break
    }

    kept = next
    fit = solve(kept)
  }

  if (!fit) {
    return out
  }

  const { coef, inv } = fit
  const dof = kept.length - has.length
  const s2 = dof > 0 ? kept.reduce((s, r) => s + (r.pts - fitted(r)) ** 2 / r.pts, 0) / dof : NaN

  has.forEach((a, i) => {
    const f = FITTED[a]!
    const c = coef[i] ?? 0

    if (!(c > 0)) {
      out.why[f] = 'fit'

      return
    }

    const se = Math.sqrt(s2 * (inv[i]?.[i] ?? NaN))
    const t = t95(dof)
    // Points par $ : c ± t·se, retournés en $ par point (l'intervalle n'est donc pas symétrique).
    out.rates[f] = {
      usd: 1 / c,
      lo: Number.isFinite(se) ? 1 / (c + t * se) : 0,
      hi: Number.isFinite(se) && c - t * se > 0 ? 1 / (c - t * se) : Infinity,
      days: kept.filter(r => (r.x[a] ?? 0) >= 0.25 * r.total).length,
    }
    delete out.why[f]
  })

  return { ...out, kept: kept.length }
}

/** La promotion du dernier relevé si elle court encore (`now` en ms), sinon null. */
const promoAt = (p: Promo | null, now: number): Promo | null =>
  p !== null && Date.parse(p.start) <= now && now < Date.parse(p.end) ? p : null

/** Une valeur mesurée hors promotion, au taux du moment. */
const atRate = (r: Rate | null, mult: number): Rate | null =>
  r === null ? null : { ...r, usd: r.usd * mult, lo: r.lo * mult, hi: r.hi * mult }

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
    ratioDaily: daily.map((r: any) => num(r?.ratio) ?? 0).slice(-21),
    cacheHit: num(week?.cache_hit),
    messages: num(week?.messages),
    tokensPerPct: num(week?.tokens_per_pct),
    tokens: week ? toTokens(week) : null,
    thinking: num(week?.thinking),
    subShare: num(week?.sub_share),
    days: (Array.isArray(d.tokens?.days) ? (d.tokens.days as unknown[]) : [])
      .slice(-7)
      .map((x: any) => ({ day: String(x?.day ?? ''), tokens: toTokens(x), points: num(x?.d7) })),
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

// Où trouver le relevé de claude-usage-tracker, dans l'ordre :
// 1. le dossier choisi avec `/bars tracker <chemin>` (gardé dans le store) ;
// 2. le serveur local du tracker (run.py start, ou le serveur lancé à la connexion) ;
// 3. un dossier claude-usage-tracker rangé à côté de celui du mod (copie de développement).
// Un plugin installé par une marketplace est copié dans le cache de Claude Code : seuls 1 et 2 le trouvent.
const TRACKER_URL = 'http://127.0.0.1:8765/data/latest.json'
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

  for (const path of candidates(`${$.plugin.root}/../claude-usage-tracker`)) {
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

const setVariant = async ($: EngineInterface, to: Variant): Promise<void> => {
  await update($, variant, () => to)

  try {
    await $.store.set('variant', to)
  } catch {
    // Le choix vaut au moins pour cette session.
  }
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

    await loadTracker($)
    await registerCommand($, await read($, lang))

    // Le compte à rebours et le relevé du tracker avancent même sans activité.
    $.clock.every(TICK_MS, async () => {
      await loadTracker($)
      $.ui.invalidate('ui.render')
    })

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const before = await read($, levels)
    const after = toLevels(e.context, e.rateLimits)
    await update($, levels, () => after)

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

    // /bars tracker [chemin | auto] : où lire le relevé de claude-usage-tracker.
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
    const { t, decimal, pct, money, duration, shortDuration, shortClock } = LOCALES[await read($, lang)]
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

      if (!isMini && mark !== null) {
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

    const reset = (w: Window, withDay: boolean) => {
      const r = resetParts(w, withDay)

      return r ? `  ${r.at.padStart(atWidth)} ${r.left.padEnd(leftWidth)}` : ''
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
      const ctx = bar(isMini ? 'Ctx' : t.context, VIOLET, '%', clamp(now.contextPercent), null, '')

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
          data.api.week.total > 0 ? t.apiWeek(money(data.api.week.total)) : '',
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

    const time = await $.clock.now()
    const { Box, Button, Text } = $.ui.resolve(e)
    const currentLang = await read($, lang)
    const { t, decimal, pct, money, count, duration, resetClock, until, times, sourceName } = LOCALES[currentLang]
    const wide = Math.max(10, Math.min(30, e.props.bodyColumns - 20))
    const narrow = Math.max(8, Math.min(22, e.props.bodyColumns - 34))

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

    /** Jeton expiré (ou dans moins d'une heure) : une seule ligne, qui dit quoi faire. Sinon, l'erreur du tracker. */
    const alerts = () => {
      const expiry = data?.tokenExpiresAt ? Date.parse(data.tokenExpiresAt) - time : NaN
      const text =
        Number.isFinite(expiry) && expiry < 3600_000
          ? expiry <= 0
            ? t.tokenExpired
            : t.tokenExpires(duration(expiry))
          : data?.error
            ? `${t.trackerError}${data.error}`
            : ''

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

    const dim = (parts: string[]) => (
      <Text dimColor wrap="wrap">
        {parts.filter(p => p !== '').join(' · ')}
      </Text>
    )

    // Sous une barre de quota : le reset, l'écart au rythme et, au-dessus du rythme, l'heure du plein.
    const quota = (label: string, color: string, w: Window, span: number, unit: string, withDate: boolean) => {
      const used = clamp(w.percentUsed)
      const left = until(w.resetsAt, time)
      const at = resetClock(w.resetsAt, withDate)
      const mark = pace(w, span, time)
      const eta = fullIn(w, span, time)
      const isFull = used >= 100 && left !== ''
      const end = endAt(w, span, time)

      if (hasRing) {
        // La barre est remplacée par l'anneau : la ligne garde le nom, la couleur et le chiffre.
        rows.push(
          <Text wrap="truncate-end">
            <Text color={color}>■ </Text>
            <Text bold mono>
              {label.padEnd(10)}
            </Text>
            <Text bold>{pct(used, unit)}</Text>
          </Text>,
        )
      } else {
        rows.push(level(label, color, w.percentUsed, pct(used, unit), wide, true, mark))
      }

      rows.push(
        <Text wrap="wrap">
          {isFull ? (
            <Text color={OVER}>{t.full(left, at)}</Text>
          ) : (
            <Text dimColor>{left ? `${t.resetIn(left)}${at ? ` · ${at}` : ''}` : t.resetUnknown}</Text>
          )}
          {mark === null || isFull ? null : (
            <Text color={used > mark ? OVER : UNDER}>
              {' · '}
              {used > mark ? t.overPace(pct(used - mark, unit)) : t.underPace(pct(mark - used, unit))}
            </Text>
          )}
          {eta === null ? null : <Text color={OVER}>{` · ${t.fullIn(duration(eta))}`}</Text>}
          {end === null || isFull ? null : <Text dimColor>{` · ${t.atReset(pct(Math.round(end), unit))}`}</Text>}
        </Text>,
      )
    }

    // Ce qui empêche les chiffres d'être à jour passe en premier : en bas d'un long panneau, personne ne le voit.
    const rows = [...alerts(), <Text bold>{t.quota}</Text>]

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
          <Svg source={ringSvg(rings, figures)} alt={t.ringAlt(said.join(', '))} width={300} height={272} />
        </Box>,
      )
    }

    if (now.fiveHour) {
      quota(t.fiveHour, BLUE, now.fiveHour, FIVE_HOURS, '%⁵', false)
    }

    if (now.sevenDay) {
      quota(t.week, CLAY, now.sevenDay, SEVEN_DAYS, '%⁷', true)
    }

    if (now.contextPercent !== null) {
      rows.push(level(t.context, VIOLET, now.contextPercent, pct(clamp(now.contextPercent)), wide, true))
    }

    if (data === null) {
      rows.push(title('claude-usage-tracker'))
      rows.push(<Text dimColor>{t.noTrackerPane}</Text>)
    } else {
      if (data.ratio !== null && data.ratio > 0 && now.sevenDay) {
        const windows = (100 - now.sevenDay.percentUsed) / data.ratio
        rows.push(title(t.budget))
        rows.push(
          <Text wrap="wrap">
            ≈ <Text bold>{decimal(windows)}</Text> {t.windowsLeft}
          </Text>,
        )
        rows.push(dim([t.oneWindow(pct(decimal(data.ratio, 2), '%⁷'))]))

        if (data.ratioDaily.length > 1) {
          rows.push(
            <Text wrap="truncate-end">
              <Text color={CLAY} mono>
                {spark(data.ratioDaily)}
              </Text>
              <Text dimColor> {t.ratioPerDay}</Text>
            </Text>,
          )
        }
      }

      if (data.products.length > 0) {
        rows.push(title(t.breakdown))

        for (const p of data.products) {
          rows.push(level(clip(p.name, 11), CLAY, p.pct, pct(Math.round(p.pct))))
        }
      }

      if (data.tokens) {
        const tok = data.tokens
        const c = costs(tok)
        const share = (n: number) => (c.total > 0 ? (n / c.total) * 100 : 0)
        const line = (label: string, color: string, n: number, cost: number) =>
          level(label, color, share(cost), `${pct(Math.round(share(cost)))} · ${times(n, cost)} · ${count(n)}`, narrow)

        rows.push(title(t.tokenCost))
        rows.push(<Text dimColor>{t.tokenCostNote}</Text>)
        rows.push(line(t.input, BLUE, tok.input, c.input))
        rows.push(line(t.cacheWrite, VIOLET, tok.cacheWrite, c.write))
        rows.push(line(t.cacheRead, SAGE, tok.cacheRead, c.read))
        rows.push(line(t.output, CLAY, tok.output, c.output))
        rows.push(
          dim([
            c.saving === null ? '' : t.saving(pct(Math.round(c.saving))),
            data.cacheHit === null ? '' : t.cacheHit(pct(decimal(data.cacheHit))),
            data.thinking !== null && tok.output > 0 ? t.thinking(pct(Math.round((data.thinking / tok.output) * 100))) : '',
            data.subShare === null ? '' : t.subagents(pct(Math.round(data.subShare))),
          ]),
        )
        rows.push(
          dim([
            data.messages === null ? '' : t.messages(data.messages),
            data.tokensPerPct === null ? '' : t.tokensPerPoint(count(data.tokensPerPct)),
          ]),
        )
      }

      if (data.days.length > 1) {
        const perDay = data.days.map(d => costs(d.tokens).total)
        const last = data.days[data.days.length - 1]
        const isToday = last?.day === new Date(time).toISOString().slice(0, 10)
        rows.push(title(t.costPerDay(data.days.length)))
        rows.push(
          <Text color={CLAY} mono>
            {spark(perDay)}
          </Text>,
        )

        if (last) {
          rows.push(
            dim([
              t.inputEquivalent(isToday ? t.today : last.day, count(perDay[perDay.length - 1] ?? 0)),
              last.points === null ? '' : pct(decimal(last.points, 0), '%⁷'),
            ]),
          )
        }
      }

      const day = lastDay(data.hourly, time)

      if (day.some(v => v > 0)) {
        rows.push(title(t.perHour))
        rows.push(
          <Text color={BLUE} mono>
            {spark(day)}
          </Text>,
        )
        rows.push(<Text dimColor>{t.peak(pct(Math.round(Math.max(...day)), '%⁵'))}</Text>)
      }

      const api = data.api

      if (api.week.total > 0 || Object.values(api.rates).some(Boolean)) {
        rows.push(title(t.apiCost))

        if (api.week.total > 0) {
          rows.push(
            <Text>
              {t.last7}<Text bold>{money(api.week.total)}</Text>
            </Text>,
          )

          for (const m of api.week.models) {
            rows.push(
              level(m.name, FAMILY_COLOR[m.family] ?? MUTED, (m.usd / api.week.total) * 100, money(m.usd), narrow),
            )
          }
        }

        const NAME: Record<Family, string> = { opus: 'Opus', sonnet: 'Sonnet', fable: 'Fable', haiku: 'Haiku' }
        const promo = promoAt(data.promo, time)
        const mult = promo?.mult ?? 1
        const fams = FITTED.map(f => [NAME[f], FAMILY_COLOR[f] ?? MUTED, atRate(api.rates[f], mult), api.why[f]] as const)

        if (fams.some(([, , r]) => r)) {
          // Une échelle commune aux barres d'erreur : de 0 au plus haut des bornes finies.
          const top = Math.max(
            ...fams.flatMap(([, , r]) => (r ? [r.usd, Number.isFinite(r.hi) ? r.hi : r.usd * 2] : [])),
            0.01,
          )
          const span = Math.max(12, Math.min(26, e.props.bodyColumns - 36))

          if (promo) {
            rows.push(
              <Text color={VIOLET} wrap="wrap">
                {t.promo(String(mult), resetClock(promo.end, true))}
              </Text>,
            )
          }

          rows.push(<Text dimColor>{t.pointValue}</Text>)

          for (const [label, color, r, why] of fams) {
            if (!r) {
              rows.push(
                <Text wrap="wrap">
                  <Text bold mono>
                    {label.padEnd(12)}
                  </Text>
                  <Text dimColor>{t.why[why ?? 'usage']}</Text>
                </Text>,
              )
            } else {
              rows.push(
                <Text wrap="truncate-end">
                  <Text bold mono>
                    {label.padEnd(12)}
                  </Text>
                  <Text color={color} mono>
                    {whisker(r, top * 1.05, span)}
                  </Text>
                  <Text bold> {money(r.usd)}/%⁷</Text>
                </Text>,
              )
              rows.push(
                <Text dimColor mono wrap="truncate-end">
                  {' '.repeat(12)}{money(r.lo)} – {money(r.hi)} · {pct(r.days, t.dayUnit)}{r.days < 3 ? ' ⚠' : ''}
                </Text>,
              )
            }
          }

          const hasFive = now.fiveHour !== null && data.ratio !== null
          rows.push(<Text dimColor>{t.remaining(hasFive)}</Text>)
          const left5 =
            now.fiveHour && data.ratio !== null ? ((100 - now.fiveHour.percentUsed) / 100) * data.ratio : null
          const left7 = now.sevenDay ? 100 - now.sevenDay.percentUsed : null
          const span$ = (r: Rate, pts: number | null) =>
            pts === null ? '—' : `${money(r.usd * pts)} (${money(r.lo * pts)} – ${money(r.hi * pts)})`

          for (const [label, , r] of fams) {
            if (r) {
              rows.push(
                <Text wrap="wrap">
                  <Text bold mono>
                    {label.padEnd(12)}
                  </Text>
                  {hasFive ? <Text>{span$(r, left5)}</Text> : null}
                  {hasFive ? <Text dimColor> · </Text> : null}
                  <Text>{span$(r, left7)}</Text>
                </Text>,
              )
            }
          }

          rows.push(
            dim([
              t.fitted(api.kept, api.days),
              t.priceNote,
            ]),
          )
        }
      }

      const age = data.fetchedAt ? time - Date.parse(data.fetchedAt) : NaN
      rows.push(
        <Box marginTop={1}>
          <Text dimColor>
            {Number.isFinite(age) ? t.readingAge(duration(age)) : t.readingUndated}
            {data.source ? ` · ${sourceName(data.source)}` : ''}
          </Text>
        </Box>,
      )
    }

    return (
      <Box flexDirection="column" paddingX={1}>
        {rows}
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
        <Box marginTop={1}>
          <Button
            key="reload"
            label={t.reload}
            variant="secondary"
            onPress={async () => {
              await loadTracker($)
              $.ui.invalidate('ui.render')
            }}
          />
        </Box>
      </Box>
    )
  })
}
