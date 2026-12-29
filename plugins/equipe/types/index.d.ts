/** La langue du panneau. */
export type Lang = 'en' | 'fr'

/** `waiting` : son tour est fini, mais des agents qu'il a lancés travaillent encore. */
export type Status = 'running' | 'waiting' | 'done' | 'failed' | 'stopped'

/**
 * Ce que fait un appel d'outil, en données : la phrase est composée à l'affichage, dans la langue du moment.
 * `arg` : type d'agent, description, programme, fichier, motif, requête, domaine ou nom d'outil.
 */
export type Call = { kind: 'delegate' | 'said' | 'run' | 'read' | 'edit' | 'write' | 'search' | 'web' | 'fetch' | 'tool'; arg: string }

/** Un appel d'outil en cours. */
export type Activity = { id: string; what: Call; since: number; isAgent: boolean }

/** Ce que le modèle est en train d'envoyer. */
export type Phase = 'thinking' | 'text' | 'tool'

/** Une période au travail ou en attente ; `to` null tant qu'elle dure. */
export type Span = { from: number; to: number | null; kind: 'running' | 'waiting' }

/** Une ligne de la liste de tâches de l'application. */
export type Task = { content: string; status: 'pending' | 'in_progress' | 'completed' }

/** Un appel raté sans réussite depuis. */
export type Failure = { key: string; what: Call; count: number }

/** Les tokens d'une réponse du modèle. */
export type Flow = { at: number; read: number; wrote: number }

/** Un agent, tel que les événements de la session le décrivent. `lead` est la conversation. */
export type Agent = {
  id: string
  parentId: string | null
  /** Le type de l'agent (`equipe:coder`, `equipe-…`, `Explore`) ou `lead` ; le nom affiché en est tiré. */
  name: string
  /** La couleur d'un membre ajouté par l'utilisateur, fixée à son lancement. */
  color?: string
  model: string | null
  status: Status
  task: string
  startedAt: number
  endedAt: number | null
  toolCalls: number
  /** Les appels en cours, du plus ancien au plus récent. */
  active: Activity[]
  /** Dernier signe de vie. */
  lastAt: number
  /** Heures des appels d'outils des 75 dernières secondes. */
  recent: number[]
  /** Début du rapport rendu. */
  report: string | null
  /** null : la requête est partie, rien n'est encore arrivé. */
  phase: Phase | null
  /** Effort de la dernière requête, s'il est nommé. */
  effort: string | null
  /** Tokens de la dernière requête et limite de l'agent : fenêtre de compaction, à défaut celle du modèle. */
  context: { tokens: number; window: number } | null
  /** 30 périodes au plus : au-delà, les plus anciennes sont fusionnées. */
  spans: Span[]
  tasks: Task[]
  /** Empreintes des fichiers modifiés ou écrits, chacun une fois. */
  files: string[]
  added: number
  removed: number
  failures: Failure[]
  /** Tokens des réponses des 75 dernières secondes. */
  flow: Flow[]
  /** Cumuls mesurés à chaque réponse : lus pour la première fois, écrits, relus en cache. */
  read: number
  wrote: number
  reread: number
}

export type LogKind = 'spawn' | 'done' | 'failed' | 'stopped' | 'error'

/**
 * `id` : l'agent concerné. `by` : celui qui l'a lancé. `call` : l'appel raté, à la place de `text`.
 * `times` : à partir de 2 quand l'événement s'est répété.
 */
export type LogEntry = {
  at: number
  id: string
  name: string
  color?: string
  kind: LogKind
  text: string
  call?: Call
  by?: string
  byColor?: string
  times?: number
}

export type NewVersion = { current: string; latest: string }

/** La version installée et la dernière recherche ; `isLocal` : la copie ne vient pas de la marketplace. */
export type Check = { current: string | null; checkedAt: number | null; isFailed: boolean; isLocal: boolean }

/** L'installation demandée : `version` visée ou installée, `reason` courte en cas d'échec. */
export type Install = { state: 'installing' | 'done' | 'failed'; version: string; reason: string }

export type Team = {
  agents: Agent[]
  /** Choix de l'utilisateur : agent déplié ou replié. */
  open: Record<string, boolean>
  /** Tokens neufs par famille de modèle, gardés même quand l'agent quitte la liste. */
  spent: Record<string, number>
}

declare module 'claude-code' {
  interface PluginState {
    /** `log` : le journal, du plus ancien au plus récent. `page` : la page du journal affichée, 0 la plus récente. */
    /** `colors` : les couleurs choisies, par type d'agent. `settings` : la section « Couleurs » est ouverte. `members` : les membres annoncés. */
    equipe: { team: Shaped<Team>; log: Shaped<LogEntry[]>; page: number; lang: Lang; colors: Record<string, string>; settings: boolean; members: string[]; update: NewVersion | null; check: Check | null; install: Install | null; checkClicks: number }
  }
}
