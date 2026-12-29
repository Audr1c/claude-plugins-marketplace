export type Window = { percentUsed: number; resetsAt?: string }

export type Levels = {
  fiveHour: Window | null
  sevenDay: Window | null
  contextPercent: number | null
  /** Tokens dans le contexte (suit la même règle que `contextPercent`) et fenêtre du modèle. */
  contextTokens?: number
  contextWindow?: number
  /**
   * Posé par un /compact, jusqu'au prochain vrai relevé : `staleTokens` est le chiffre d'avant, à ignorer ;
   * `before` et `after` la taille compactée, si les deux sont connues et que ça a réduit.
   */
  compacted?: { staleTokens?: number; before?: number; after?: number }
}

/** La fenêtre de compaction automatique, en tokens : `window` pour le texte, `at` pour le repère (le déclenchement exact). */
export type Compaction = { window: number; at: number }

/** Les versions de la bande : `off` la masque (la commande /bars la ramène). */
export type Variant = 'mini' | 'rythme' | 'detail' | 'off'

/** La langue de l'affichage. */
export type Lang = 'en' | 'fr'

/** Compteurs de tokens par type ; `cacheWrite1h` est la part de `cacheWrite` gardée 1 h. */
export type Tokens = { input: number; cacheWrite: number; cacheWrite1h: number; cacheRead: number; output: number }

/** Coût au prix de l'API des 7 derniers jours (UTC), par famille de modèles (`total` compris). */
export type Api = { total: number; days: { day: string; usd: Record<string, number> }[] }

/** Une promotion en cours : `mult` fois plus d'usage par point de quota, entre deux dates ISO. */
export type Promo = { mult: number; start: string; end: string }

/** Ce que le mod garde du `latest.json` de claude-usage. */
export type Tracker = {
  fetchedAt: string | null
  ratio: number | null
  promo: Promo | null
  /** `ratio` null : pas de mesure ce jour-là. */
  ratioDaily: { day: string; ratio: number | null }[]
  tokens: Tokens | null
  tokenExpiresAt: string | null
  api: Api
  products: { name: string; pct: number }[]
  hourly: [string, number][]
  error: string | null
  /** Où le relevé a été lu : `local-server` ou le chemin du fichier. */
  source: string
}

/** Une nouvelle version publiée, et celle qui est installée. */
export type NewVersion = { current: string; latest: string }

/** Les nouvelles versions connues, du mod et du tracker ; null : à jour, ou pas su. */
export type Updates = { mod: NewVersion | null; site: NewVersion | null }

/** La version installée du mod et la dernière recherche ; `isLocal` : la copie ne vient pas de la marketplace. */
export type Check = { current: string | null; checkedAt: number | null; isFailed: boolean; isLocal: boolean }

/** L'installation demandée par un clic : `version` visée ou installée, `reason` courte en cas d'échec. */
export type Install = { state: 'installing' | 'done' | 'failed'; version: string; reason: string }

declare module 'claude-code' {
  interface PluginState {
    'usage-bars': {
      levels: Levels | null
      compaction: Compaction | null
      variant: Variant
      lang: Lang
      tracker: Tracker | null
      siteClicks: number
      updates: Updates
      check: Check | null
      install: Install | null
      checkClicks: number
    }
  }
}
