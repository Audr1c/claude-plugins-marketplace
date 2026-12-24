export type Window = { percentUsed: number; resetsAt?: string }

export type Levels = {
  fiveHour: Window | null
  sevenDay: Window | null
  contextPercent: number | null
}

/** Les versions de la bande : `off` la masque (la commande /bars la ramène). */
export type Variant = 'mini' | 'rythme' | 'detail' | 'off'

/** La langue de l'affichage. */
export type Lang = 'en' | 'fr'

/** Compteurs de tokens par type ; `cacheWrite1h` est la part de `cacheWrite` gardée 1 h. */
export type Tokens = { input: number; cacheWrite: number; cacheWrite1h: number; cacheRead: number; output: number }

/** Dollars par point de semaine, avec l'intervalle à 95 % (`hi` peut être Infinity), et le nombre de jours. */
export type Rate = { usd: number; lo: number; hi: number; days: number }

export type Family = 'opus' | 'sonnet' | 'fable' | 'haiku'

export type Api = {
  /** Les 7 derniers jours (UTC), par modèle, du plus cher au moins cher. */
  week: { total: number; models: { id: string; name: string; family: string; usd: number }[] }
  /** Par famille de modèle ; null quand les jours ne permettent pas de la mesurer (raison dans `why`). */
  rates: Record<Family, Rate | null>
  why: Partial<Record<Family, 'usage' | 'fit'>>
  /** Jours retenus par l'ajustement, sur les jours utilisables. */
  kept: number
  days: number
}

/** Une promotion en cours : `mult` fois plus d'usage par point de quota, entre deux dates ISO. */
export type Promo = { mult: number; start: string; end: string }

/** Ce que le mod garde du `latest.json` de claude-usage-tracker. */
export type Tracker = {
  fetchedAt: string | null
  ratio: number | null
  promo: Promo | null
  ratioDaily: number[]
  cacheHit: number | null
  messages: number | null
  tokensPerPct: number | null
  tokens: Tokens | null
  thinking: number | null
  subShare: number | null
  /** Les derniers jours actifs (jours UTC), du plus ancien au plus récent. */
  days: { day: string; tokens: Tokens; points: number | null }[]
  tokenExpiresAt: string | null
  /** Coût au prix de l'API et valeur d'un point de semaine, par modèle. */
  api: Api
  products: { name: string; pct: number }[]
  hourly: [string, number][]
  error: string | null
  /** Où le relevé a été lu : `local-server` ou le chemin du fichier. */
  source: string
}

declare module 'claude-code' {
  interface PluginState {
    'tracker-bars': {
      levels: Levels | null
      variant: Variant
      lang: Lang
      tracker: Tracker | null
    }
  }
}
