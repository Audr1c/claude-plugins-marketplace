/** `waiting` : son tour est fini, mais des agents qu'il a lancés travaillent encore. */
export type Status = 'running' | 'waiting' | 'done' | 'failed' | 'stopped'

/** Un appel d'outil en cours. */
export type Activity = { id: string; label: string; since: number; isAgent: boolean }

/** Un agent, tel que les événements de la session le décrivent. `lead` est la conversation. */
export type Agent = {
  id: string
  parentId: string | null
  name: string
  model: string | null
  status: Status
  task: string
  startedAt: number
  endedAt: number | null
  /** Tokens lus et écrits, selon l'application ; null si elle ne le dit pas. */
  tokens: number | null
  /** Tokens neufs des tours finis (cache relu exclu). */
  used: number
  toolCalls: number
  /** Les appels en cours, du plus ancien au plus récent. */
  active: Activity[]
  /** Dernier signe de vie. */
  lastAt: number
  /** Heures des appels d'outils de la dernière minute. */
  recent: number[]
  /** Début du rapport rendu. */
  report: string | null
}

export type LogKind = 'spawn' | 'done' | 'failed' | 'stopped' | 'error'

export type LogEntry = { at: number; name: string; kind: LogKind; text: string }

export type Team = {
  agents: Agent[]
  log: LogEntry[]
  /** Choix de l'utilisateur : agent déplié ou replié. */
  open: Record<string, boolean>
  /** Tokens neufs par famille de modèle, gardés même quand l'agent quitte la liste. */
  spent: Record<string, number>
}

declare module 'claude-code' {
  interface PluginState {
    equipe: { team: Shaped<Team> }
  }
}
