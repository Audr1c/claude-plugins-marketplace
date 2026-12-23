import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionContextUsage, SessionRateLimit } from 'claude-code'

import type { Api, Family, Levels, Promo, Rate, Tokens, Tracker, Variant, Window } from '../types'

// Palette de claude-usage-tracker (app/web/css/style.css).
// Bleu = fenêtre de 5 h, clay = semaine, violet = contexte, rouge = presque plein.
const BLUE = '#6A9BCC'
const CLAY = '#D97757'
const VIOLET = '#8B6FB0'
const SAGE = '#6B8F4E'
const MUTED = '#A6A39A'
const FAMILY_COLOR: Record<string, string> = { opus: '#6A9BCC', sonnet: '#8B6FB0', haiku: '#6B8F4E', fable: '#D97757' }
const BAD = '#C2453B'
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

/** Heure du reset, en heure locale : « 17:45 » pour la fenêtre de 5 h, « sam. 6 déc. 14:00 » pour la semaine. */
const resetClock = (resetsAt: string | undefined, withDate: boolean): string => {
  const t = resetsAt ? Date.parse(resetsAt) : NaN

  if (!Number.isFinite(t)) {
    return ''
  }

  const d = new Date(t)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

  if (!withDate) {
    return hm
  }

  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).format(d)

  return `${day} ${hm}`
}

const HIGH = 85 // % consommé à partir duquel une barre passe au rouge
const ALERTS = [75, 90] // seuils qui déclenchent un toast
const TICK_MS = 60_000
const FIVE_HOURS = 5 * 3600_000
const SEVEN_DAYS = 7 * 24 * 3600_000

const PANE = 'tracker-bars'
const PANE_TITLE = 'Usage Claude'
const VARIANTS: Variant[] = ['mini', 'rythme', 'detail', 'off']
const NAMES: Record<Variant, string> = { mini: 'Mini', rythme: 'Rythme', detail: 'Détail', off: 'Masquée' }

const levels = atom({ plugin: 'tracker-bars', key: 'levels' } as const, null)
const variant = atom({ plugin: 'tracker-bars', key: 'variant' } as const, 'rythme')
const tracker = atom({ plugin: 'tracker-bars', key: 'tracker' } as const, null)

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

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)))

/** Part de la fenêtre déjà écoulée, en % : le « rythme » auquel comparer le consommé. */
const pace = (w: Window, span: number, now: number): number | null => {
  const left = w.resetsAt ? Date.parse(w.resetsAt) - now : NaN

  return Number.isFinite(left) && left > 0 && left <= span ? clamp((1 - left / span) * 100) : null
}

const duration = (ms: number): string => {
  const minutes = Math.max(0, Math.round(ms / 60000))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)

  if (days > 0) {
    return `${days} j ${hours} h`
  }

  return hours > 0 ? `${hours} h ${String(minutes % 60).padStart(2, '0')}` : `${minutes} min`
}

/** La même durée, sans espace, pour la bande : « 1h25 », « 5j2h », « 45min ». */
const shortDuration = (ms: number): string => duration(ms).replace(/ /g, '')

/** Heure du reset pour la bande : « 17h30 », ou « sam 19h00 » pour la semaine. */
const shortClock = (resetsAt: string, withDay: boolean): string => {
  const d = new Date(Date.parse(resetsAt))
  const hm = `${String(d.getHours()).padStart(2, '0')}h${String(d.getMinutes()).padStart(2, '0')}`

  return withDay ? `${['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'][d.getDay()]} ${hm}` : hm
}

const until = (resetsAt: string | undefined, now: number): string => {
  const ms = resetsAt ? Date.parse(resetsAt) - now : NaN

  return Number.isFinite(ms) && ms > 0 ? duration(ms) : ''
}

const count = (n: number): string => {
  if (n >= 1e6) {
    return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1).replace('.', ',')} M`
  }

  return n >= 1e4 ? `${Math.round(n / 1e3)} k` : String(Math.round(n))
}

const decimal = (n: number, digits = 1) => n.toFixed(digits).replace('.', ',')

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

/** Un montant en dollars, à la française : 2,90 $, 57,9 $, 168 $. */
const money = (v: number): string =>
  Number.isFinite(v) ? `${decimal(v, v >= 100 ? 0 : v >= 10 ? 1 : 2)} $` : '∞'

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

const times = (n: number, cost: number): string => {
  const v = n > 0 ? cost / n : 0

  return `×${Number.isInteger(v) ? v : decimal(v, v < 1 ? 1 : 2)}`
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
      return { text: res.text, source: 'serveur local' }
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
      const usage = await $.session.usage()
      await update($, levels, () => toLevels(usage.context, usage.rateLimits))
    } catch {
      // session.measure apportera les chiffres.
    }

    await loadTracker($)
    await $.command.register({
      name: 'bars',
      description: "Barres d'usage : choisir la version (mini, rythme, detail, off), ouvrir le panneau, ou indiquer le dossier du tracker",
      argumentHint: 'mini | rythme | detail | off | panneau | tracker [chemin]',
    })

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

    const crossed = (label: string, unit: string, was: Window | null | undefined, is: Window | null) => {
      const hit = ALERTS.filter(a => is && is.percentUsed >= a && was && was.percentUsed < a).pop()

      if (hit !== undefined) {
        $.ui.toast(`${label} : ${hit} ${unit} utilisés`)
      }
    }

    crossed('Fenêtre 5 h', '%⁵', before?.fiveHour, after.fiveHour)
    crossed('Semaine', '%⁷', before?.sevenDay, after.sevenDay)

    return next(e)
  })

  on('command.run', { command: 'bars' }, async ($, e) => {
    const raw = e.args.trim()
    const arg = raw.toLowerCase().replace('é', 'e')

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
      const where = data ? `relevé lu depuis ${data.source}` : 'aucun relevé trouvé'

      return {
        text: dir
          ? `Tracker : dossier ${dir} · ${where}. /bars tracker auto revient à la recherche automatique.`
          : `Tracker : recherche automatique (serveur local ${TRACKER_URL}) · ${where}. /bars tracker <chemin> indique son dossier.`,
      }
    }

    if (arg === 'panneau' || arg === 'pane') {
      await $.ui.open({ id: PANE, title: PANE_TITLE })

      return { text: "Panneau d'usage ouvert." }
    }

    const to = (VARIANTS as string[]).includes(arg) ? (arg as Variant) : following(await read($, variant))
    await setVariant($, to)

    return {
      text:
        to === 'off'
          ? 'Barres masquées. /bars (ou le panneau, /bars panneau) les ramène.'
          : `Barres : version ${NAMES[to]}. Autres : /bars mini | rythme | detail | off | panneau.`,
    }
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
          <Text color={over ? BAD : SAGE} mono>
            {`  ${`${over ? '-' : '+'}${Math.abs(mark - used)}`.padStart(3)}${unit} marge`}
          </Text>,
        )
      }

      if (which === 'detail' && eta !== null) {
        parts.push(<Text color={BAD} mono>{`  plein dans ~${shortDuration(eta)}`}</Text>)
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
          '5 h',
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
          isMini ? 'Sem' : 'Semaine',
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
      const ctx = bar(isMini ? 'Ctx' : 'Contexte', VIOLET, '%', clamp(now.contextPercent), null, '')

      bars.push(
        isMini || windows === null ? (
          ctx
        ) : (
          <Text wrap="truncate-end">
            {ctx}
            <Text dimColor mono>{'  reste '}</Text>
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
        extras.push(<Text dimColor>Tracker : aucun relevé trouvé (/bars tracker pour l'indiquer).</Text>)
      } else {
        const top = data.products[0]
        const age = data.fetchedAt ? time - Date.parse(data.fetchedAt) : NaN
        const cost = data.tokens ? costs(data.tokens) : null
        const parts = [
          data.api.week.total > 0 ? `${money(data.api.week.total)} API sur 7 j` : '',
          cost && cost.saving !== null ? `cache −${Math.round(cost.saving)} %` : '',
          top ? `${top.name} ${Math.round(top.pct)} %` : '',
          Number.isFinite(age) ? `relevé il y a ${duration(age)}` : '',
        ].filter(p => p !== '')

        extras.push(
          <Text dimColor wrap="truncate-end">
            {parts.join(' · ')}
          </Text>,
        )

        if (data.error) {
          extras.push(<Text color={BAD}>Tracker : {data.error}</Text>)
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
            await $.ui.open({ id: PANE, title: PANE_TITLE })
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
          <Text color={color} bold mono>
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
      rows.push(level(label, color, w.percentUsed, `${used} ${unit}`, wide, true, mark))
      rows.push(
        <Text wrap="wrap">
          <Text dimColor>{left ? `reset dans ${left}${at ? ` · ${at}` : ''}` : 'reset inconnu'}</Text>
          {mark === null ? null : (
            <Text color={used > mark ? BAD : SAGE}>
              {' · '}
              {used > mark ? `${used - mark} ${unit} au-dessus du rythme` : `${mark - used} ${unit} de marge`}
            </Text>
          )}
          {eta === null ? null : <Text color={BAD}> · plein dans ~{duration(eta)}</Text>}
        </Text>,
      )
    }

    const rows = [<Text bold>Quota</Text>]

    if (now.fiveHour) {
      quota('5 h', BLUE, now.fiveHour, FIVE_HOURS, '%⁵', false)
    }

    if (now.sevenDay) {
      quota('Semaine', CLAY, now.sevenDay, SEVEN_DAYS, '%⁷', true)
    }

    if (now.contextPercent !== null) {
      rows.push(level('Contexte', VIOLET, now.contextPercent, `${clamp(now.contextPercent)} %`, wide, true))
    }

    if (data === null) {
      rows.push(title('claude-usage-tracker'))
      rows.push(<Text dimColor>Aucun relevé trouvé. Lance le serveur du tracker (python app/run.py start), ou indique son dossier : {'/bars tracker <chemin>'}.</Text>)
    } else {
      if (data.ratio !== null && data.ratio > 0 && now.sevenDay) {
        const windows = (100 - now.sevenDay.percentUsed) / data.ratio
        rows.push(title('Budget restant'))
        rows.push(
          <Text wrap="wrap">
            ≈ <Text bold>{decimal(windows)}</Text> fenêtres de 5 h pleines avant le reset de la semaine
          </Text>,
        )
        rows.push(dim([`une fenêtre pleine ≈ ${decimal(data.ratio, 2)} %⁷`]))

        if (data.ratioDaily.length > 1) {
          rows.push(
            <Text wrap="truncate-end">
              <Text color={CLAY} mono>
                {spark(data.ratioDaily)}
              </Text>
              <Text dimColor> ratio par jour</Text>
            </Text>,
          )
        }
      }

      if (data.products.length > 0) {
        rows.push(title('Répartition de la semaine'))

        for (const p of data.products) {
          rows.push(level(p.name.slice(0, 11), CLAY, p.pct, `${Math.round(p.pct)} %`))
        }
      }

      if (data.tokens) {
        const t = data.tokens
        const c = costs(t)
        const share = (n: number) => (c.total > 0 ? (n / c.total) * 100 : 0)
        const line = (label: string, color: string, n: number, cost: number) =>
          level(label, color, share(cost), `${Math.round(share(cost))} % · ${times(n, cost)} · ${count(n)}`, narrow)

        rows.push(title('Coût des tokens de la semaine (Claude Code)'))
        rows.push(<Text dimColor>part du coût · prix d'un token · nombre de tokens</Text>)
        rows.push(line('Entrée', BLUE, t.input, c.input))
        rows.push(line('Écr. cache', VIOLET, t.cacheWrite, c.write))
        rows.push(line('Lect. cache', SAGE, t.cacheRead, c.read))
        rows.push(line('Sortie', CLAY, t.output, c.output))
        rows.push(
          dim([
            c.saving === null ? '' : `Le cache économise ${Math.round(c.saving)} % du coût`,
            data.cacheHit === null ? '' : `taux de cache ${decimal(data.cacheHit)} %`,
            data.thinking !== null && t.output > 0 ? `réflexion ${Math.round((data.thinking / t.output) * 100)} % de la sortie` : '',
            data.subShare === null ? '' : `sous-agents ${Math.round(data.subShare)} %`,
          ]),
        )
        rows.push(
          dim([
            data.messages === null ? '' : `${data.messages} messages`,
            data.tokensPerPct === null ? '' : `${count(data.tokensPerPct)} tok par %⁷`,
          ]),
        )
      }

      if (data.days.length > 1) {
        const perDay = data.days.map(d => costs(d.tokens).total)
        const last = data.days[data.days.length - 1]
        const isToday = last?.day === new Date(time).toISOString().slice(0, 10)
        rows.push(title(`Coût par jour (${data.days.length} derniers jours actifs)`))
        rows.push(
          <Text color={CLAY} mono>
            {spark(perDay)}
          </Text>,
        )

        if (last) {
          rows.push(
            dim([
              `${isToday ? "Aujourd'hui" : last.day} : ${count(perDay[perDay.length - 1] ?? 0)} en équivalent tokens d'entrée`,
              last.points === null ? '' : `${decimal(last.points, 0)} %⁷`,
            ]),
          )
        }
      }

      const day = lastDay(data.hourly, time)

      if (day.some(v => v > 0)) {
        rows.push(title('Fenêtre 5 h utilisée par heure (24 h)'))
        rows.push(
          <Text color={BLUE} mono>
            {spark(day)}
          </Text>,
        )
        rows.push(<Text dimColor>Pic : {Math.round(Math.max(...day))} %⁵ en une heure</Text>)
      }

      const api = data.api

      if (api.week.total > 0 || Object.values(api.rates).some(Boolean)) {
        rows.push(title("Coût au prix de l'API (Claude Code)"))

        if (api.week.total > 0) {
          rows.push(
            <Text>
              7 derniers jours : <Text bold>{money(api.week.total)}</Text>
            </Text>,
          )

          for (const m of api.week.models) {
            rows.push(
              level(m.name, FAMILY_COLOR[m.family] ?? MUTED, (m.usd / api.week.total) * 100, money(m.usd), narrow),
            )
          }
        }

        const NAME: Record<Family, string> = { opus: 'Opus', sonnet: 'Sonnet', fable: 'Fable', haiku: 'Haiku' }
        const WHY = { usage: "pas mesurable : jamais un quart du coût d'une journée", fit: 'pas mesurable : les jours se contredisent' }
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
                Promotion ×{mult} jusqu'au {resetClock(promo.end, true)} : un %⁷ vaut {mult} fois plus que d'habitude
              </Text>,
            )
          }

          rows.push(<Text dimColor>Valeur de 1 %⁷ (├─●─┤ = intervalle à 95 %)</Text>)

          for (const [label, color, r, why] of fams) {
            if (!r) {
              rows.push(
                <Text wrap="truncate-end">
                  <Text color={color} bold mono>
                    {label.padEnd(12)}
                  </Text>
                  <Text dimColor>{WHY[why ?? 'usage']}</Text>
                </Text>,
              )
            } else {
              rows.push(
                <Text wrap="truncate-end">
                  <Text color={color} bold mono>
                    {label.padEnd(12)}
                  </Text>
                  <Text color={color} mono>
                    {whisker(r, top * 1.05, span)}
                  </Text>
                  <Text bold> {money(r.usd)}/%⁷</Text>
                  <Text dimColor>
                    {' '}
                    {money(r.lo)} – {money(r.hi)} · {r.days} j{r.days < 3 ? ' ⚠' : ''}
                  </Text>
                </Text>,
              )
            }
          }

          const hasFive = now.fiveHour !== null && data.ratio !== null
          rows.push(<Text dimColor>Reste au prix de l'API · {hasFive ? 'fenêtre 5 h · ' : ''}semaine</Text>)
          const left5 =
            now.fiveHour && data.ratio !== null ? ((100 - now.fiveHour.percentUsed) / 100) * data.ratio : null
          const left7 = now.sevenDay ? 100 - now.sevenDay.percentUsed : null
          const span$ = (r: Rate, pts: number | null) =>
            pts === null ? '—' : `${money(r.usd * pts)} (${money(r.lo * pts)} – ${money(r.hi * pts)})`

          for (const [label, color, r] of fams) {
            if (r) {
              rows.push(
                <Text wrap="wrap">
                  <Text color={color} bold mono>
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
              `ajustement sur ${api.kept} jours sur ${api.days}`,
              'prix catalogue de l’API ; la pondération réelle du quota n’est pas publiée',
            ]),
          )
        }
      }

      const age = data.fetchedAt ? time - Date.parse(data.fetchedAt) : NaN
      const expiry = data.tokenExpiresAt ? Date.parse(data.tokenExpiresAt) - time : NaN
      rows.push(
        <Box marginTop={1}>
          <Text dimColor>
            {Number.isFinite(age) ? `Relevé du tracker il y a ${duration(age)}` : 'Relevé du tracker sans date'}
            {data.source ? ` · ${data.source}` : ''}
          </Text>
        </Box>,
      )

      // Le tracker ne peut plus lire le quota une fois son jeton expiré : prévenir une heure avant.
      if (Number.isFinite(expiry) && expiry < 3600_000) {
        rows.push(
          <Text color={BAD} wrap="wrap">
            {expiry <= 0
              ? 'Jeton du tracker expiré : lance `claude` une fois dans un terminal.'
              : `Jeton du tracker : expire dans ${duration(expiry)}.`}
          </Text>,
        )
      }

      if (data.error) {
        rows.push(
          <Text color={BAD} wrap="wrap">
            Erreur du tracker : {data.error}
          </Text>,
        )
      }
    }

    return (
      <Box flexDirection="column" paddingX={1}>
        {rows}
        <Box marginTop={1} flexDirection="row" flexWrap="wrap" columnGap={1}>
          <Text dimColor>Bande :</Text>
          {VARIANTS.map(v => (
            <Button
              key={`set-${v}`}
              label={NAMES[v]}
              variant={v === which ? 'primary' : 'secondary'}
              onPress={() => setVariant($, v)}
            />
          ))}
        </Box>
        <Box marginTop={1}>
          <Button
            key="reload"
            label="Relire le tracker ↻"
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
