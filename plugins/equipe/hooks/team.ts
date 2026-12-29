import type { Activity, Agent, Call, Lang, LogEntry, Span, Status, Step, Task, Team } from '../types'
import { LOCALES } from './locales'
import { displayName } from './format'

// Le modèle de données du panneau, sans affichage : une autre vue (compacte, par exemple) pourra le lire tel quel.

export const LEAD = 'lead'
// Plus que la minute affichée : la retombée d'un appel ne disparaît pas d'un coup au bord gauche.
export const WINDOW_MS = 75_000
const MAX_AGENTS = 40
export const LOG_MAX = 1000
const LOG_TEXT_MAX = 120
/** La ligne ajoutée au prompt des rôles qui écrivent ; le panneau ne la montre jamais. */
export const STYLE_NOTE = "User's writing style folder: "
/** Délai laissé à un agent en attente pour être réveillé, une fois ses enfants finis. */
const WAKE_MS = 15_000
/** Un agent fini reste déplié ce temps, pour voir son rapport revenir. */
const FOLD_MS = 5000
/** Fenêtre de redessin après une fin, pour que le repli ait lieu. */
const REDRAW_MS = 7000
/** Temps laissé à `agent.spawn` pour nommer un agent avant de le montrer quand même. */
const NAME_WAIT_MS = 1500
const REPORT_MAX = 600
const FAMILIES = ['Opus', 'Sonnet', 'Haiku']

/** Les débuts de texte que l'application envoie elle-même pour réveiller un agent. */
const TECHNICAL = /^(<agent-message|<task-notification|<system-reminder|\[SYSTEM NOTIFICATION|Another Claude session sent a message)/

export const EMPTY: Team = { agents: [], open: {}, spent: {} }

const oneLine = (s: string, max: number) => {
  const flat = s.replace(/\s+/g, ' ').trim()

  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

export const blank = (id: string, now: number): Agent => ({
  id,
  parentId: id === LEAD ? null : LEAD,
  name: id === LEAD ? 'lead' : 'agent',
  model: null,
  status: 'running',
  task: '',
  startedAt: now,
  endedAt: null,
  toolCalls: 0,
  active: [],
  steps: [],
  lastAt: now,
  recent: [],
  report: null,
  phase: null,
  effort: null,
  context: null,
  spans: [],
  tasks: [],
  files: [],
  added: 0,
  removed: 0,
  failures: [],
  flow: [],
  read: 0,
  wrote: 0,
  reread: 0,
})

const SPANS_MAX = 30

const closeSpans = (spans: Span[], at: number) => spans.map(s => (s.to === null ? { ...s, to: Math.max(s.from, at) } : s))

/** Au-delà de la limite, les deux plus anciennes n'en font qu'une, du type de la plus longue. */
const merged = (spans: Span[]): Span[] => {
  if (spans.length <= SPANS_MAX) {
    return spans
  }

  const [a, b, ...rest] = spans as [Span, Span, ...Span[]]
  const length = (s: Span) => (s.to ?? s.from) - s.from

  return merged([{ from: a.from, to: b.to, kind: length(a) >= length(b) ? a.kind : b.kind }, ...rest])
}

/** Ouvre une période, sauf si celle en cours est déjà du même type. */
const openSpan = (spans: Span[], kind: Span['kind'], now: number): Span[] => {
  const last = spans[spans.length - 1]

  return last && last.to === null && last.kind === kind ? spans : merged([...closeSpans(spans, now), { from: now, to: null, kind }])
}

/** La bulle d'une carte : l'étape en cours et les deux précédentes. */
const STEPS_MAX = 3
const THINK_MAX = 80
/** La ligne de pensée en cours de réception, bornée. */
const THINK_BUFFER = 200

const closeSteps = (steps: Step[], at: number, isClosed: (s: Step) => boolean = () => true) =>
  steps.map(s => (s.until === null && isClosed(s) ? { ...s, until: Math.max(s.since, at) } : s))

const isThought = (s: Step) => s.think !== undefined

const addStep = (steps: Step[], step: Step, now: number) => [...closeSteps(steps, now, isThought), step].slice(-STEPS_MAX)

/** La pensée reçue : la ligne en cours et la dernière complète, rien d'autre. */
export type Heard = { line: string; last: string }

export const hear = ({ line, last }: Heard, text: string): Heard => {
  const parts = `${line}${text.slice(-4 * THINK_BUFFER)}`.split('\n')
  const rest = parts.pop()!.slice(0, THINK_BUFFER)

  return { line: rest, last: [...parts].reverse().find(p => p.trim() !== '')?.slice(0, THINK_BUFFER) ?? last }
}

/** Une ligne courte ; la ligne qui commence à peine laisse la précédente. */
export const excerpt = ({ line, last }: Heard) => oneLine(plain(line.trim().length >= 16 || last === '' ? line : last), THINK_MAX)

/** Ajoute la pensée en cours, ou en change l'extrait. */
export const think = (team: Team, id: string, now: number, stepId: string, text: string): Team =>
  patchKnown(team, id, a => ({
    ...a,
    lastAt: now,
    steps: a.steps.some(s => s.id === stepId)
      ? a.steps.map(s => (s.id === stepId ? { ...s, think: text } : s))
      : addStep(a.steps, { id: stepId, think: text, since: now, until: null }, now),
  }))

export const endThink = (team: Team, id: string, now: number): Team => patchKnown(team, id, a => ({ ...a, steps: closeSteps(a.steps, now, isThought) }))

/** N'avoir en cours que des lancements d'agents, c'est attendre. */
export const isDelegating = (active: Activity[]) => active.length > 0 && active.every(c => c.isAgent)

/** Au travail, la période suit les appels en cours. */
const following = (a: Agent, active: Activity[], now: number): Agent => ({
  ...a,
  active,
  lastAt: now,
  spans: a.status === 'running' ? openSpan(a.spans, isDelegating(active) ? 'waiting' : 'running', now) : a.spans,
})

/** Un agent fini qui donne signe de vie repart, avec une nouvelle période ; balayé, il réapparaît. */
const resumed = (a: Agent, now: number): Agent =>
  isActive(a) ? a : { ...a, status: 'running', endedAt: null, report: null, isSwept: false, spans: openSpan(a.spans, 'running', now) }

/** Retire de l'affichage des agents terminés ; jamais le lead ni un agent actif. Tokens et comptes restent. */
export const sweep = (team: Team, ids: string[]): Team => ({
  ...team,
  agents: team.agents.map(a => (a.id !== LEAD && !isActive(a) && ids.includes(a.id) ? { ...a, isSwept: true } : a)),
})

/** Termine un agent sans toucher à son rapport. */
export const halt = (a: Agent, status: Status, at: number): Agent => ({
  ...a,
  status,
  endedAt: at,
  active: [],
  phase: null,
  steps: closeSteps(a.steps, at),
  spans: closeSpans(a.spans, at),
})

/** Comme `patch`, mais ne crée pas d'agent. */
export const patchKnown = (team: Team, id: string, fn: (a: Agent) => Agent): Team =>
  team.agents.some(a => a.id === id) ? { ...team, agents: team.agents.map(a => (a.id === id ? fn(a) : a)) } : team

export const revive = (team: Team, id: string, now: number): Team => patchKnown(team, id, a => resumed(a, now))

/** « claude-opus-5-6 » devient « Opus 5.6 ». */
export const modelName = (id: string | null) => {
  const m = id === null ? null : /(opus|sonnet|haiku|fable)(?:-(\d{1,2})(?!\d))?(?:-(\d{1,2})(?!\d))?/i.exec(id)

  if (!m?.[1]) {
    return id
  }

  const version = [m[2], m[3]].filter(Boolean).join('.')

  return `${m[1][0]?.toUpperCase()}${m[1].slice(1).toLowerCase()}${version && ` ${version}`}`
}

/** Au travail, ou en attente de ses agents : pas encore fini. */
export const isActive = (a: Agent) => a.status === 'running' || a.status === 'waiting'

/** Son premier tour peut précéder `agent.spawn`, qui le nomme. */
export const isUnnamed = (a: Agent, now: number) => a.id !== LEAD && a.name === 'agent' && now - a.startedAt < NAME_WAIT_MS

/** Les agents lancés directement par celui-ci ; sans parent connu, c'est le lead. */
const childrenOf = (agents: Agent[], id: string) => agents.filter(a => a.id !== LEAD && (a.parentId ?? LEAD) === id)

export const activeChildren = (agents: Agent[], id: string) => childrenOf(agents, id).filter(isActive)

/** Garde le lead, les agents en cours et les derniers terminés. */
const trim = (agents: Agent[]) => {
  let extra = agents.length - MAX_AGENTS

  return extra <= 0 ? agents : agents.filter(a => a.id === LEAD || isActive(a) || extra-- <= 0)
}

/** Modifie un agent, en le créant s'il n'est pas encore connu. */
export const patch = (team: Team, id: string, now: number, fn: (a: Agent) => Agent): Team => {
  const isKnown = team.agents.some(a => a.id === id)

  if (isKnown) {
    return { ...team, agents: team.agents.map(a => (a.id === id ? fn(a) : a)) }
  }

  const agents = trim([...team.agents, fn(blank(id, now))])
  const open = Object.fromEntries(Object.entries(team.open).filter(([key]) => agents.some(a => a.id === key)))

  return { ...team, agents, open }
}

/** Garde le choix de l'utilisateur, qui l'emporte sur la règle automatique. */
export const setOpen = (team: Team, id: string, value: boolean): Team => ({ ...team, open: { ...team.open, [id]: value } })

export const isOpen = (team: Team, agent: Agent, now: number): boolean =>
  team.open[agent.id] ?? (isActive(agent) || agent.status === 'failed' || agent.endedAt === null || now - agent.endedAt < FOLD_MS)

/** Replie tout ce qui est ouvert, y compris les cartes que la foule tient repliées : elles ne se rouvrent pas à leur place. */
export const foldAll = (team: Team, now: number): Team => ({
  ...team,
  open: { ...team.open, ...Object.fromEntries(team.agents.filter(a => isOpen(team, a, now)).map(a => [a.id, false])) },
})

/** `below` : les agents que cette ligne repliée cache. */
export type Row = { agent: Agent; depth: number; isOpen: boolean; hidden: number; below: string[] }

/** Au-delà de ce nombre de cartes, les plus anciens agents actifs sont repliés : le panneau a une taille limitée. */
const OPEN_MAX = 12

const crowdedOut = (team: Team, now: number) => {
  const extra = team.agents.filter(a => isOpen(team, a, now)).length - OPEN_MAX
  // Le lead et les choix de l'utilisateur ne sont pas touchés.
  const candidates = team.agents
    .filter(a => a.id !== LEAD && isActive(a) && team.open[a.id] === undefined)
    .sort((a, b) => a.startedAt - b.startedAt)

  return new Set(candidates.slice(0, Math.max(0, extra)).map(a => a.id))
}

/** Les lignes de l'arbre : un sous-agent replié cache ses descendants, sauf si l'un travaille ou a échoué. */
export const visibleRows = (team: Team, now: number): Row[] => {
  const tree = flatten(team.agents)
  const rows: Row[] = []
  const folded = crowdedOut(team, now)

  for (let i = 0; i < tree.length; i++) {
    const { agent, depth } = tree[i]!
    const open = isOpen(team, agent, now) && !folded.has(agent.id)
    let end = i + 1

    while (end < tree.length && tree[end]!.depth > depth) {
      end++
    }

    const below = tree.slice(i + 1, end)
    const hides = !open && agent.id !== LEAD && below.every(r => !isActive(r.agent) && r.agent.status !== 'failed')

    rows.push({ agent, depth, isOpen: open, hidden: hides ? below.length : 0, below: hides ? below.map(r => r.agent.id) : [] })

    if (hides) {
      i = end - 1
    }
  }

  return rows
}

/** Faut-il redessiner à la seconde : une fin récente, un agent pas encore nommé, ou un agent actif replié. */
export const needsRedraw = (team: Team, now: number) =>
  crowdedOut(team, now).size > 0 ||
  team.agents.some(
    a =>
      (a.endedAt !== null && now - a.endedAt < REDRAW_MS) ||
      (a.name === 'agent' && now - a.startedAt < REDRAW_MS) ||
      (isActive(a) && team.open[a.id] === false),
  )

/** « claude-opus-5-6 » devient « Opus » ; un modèle inconnu garde son nom. */
export const family = (model: string | null | undefined) => {
  const found = /opus|sonnet|haiku|fable/i.exec(model ?? '')?.[0]

  return found ? `${found[0]!.toUpperCase()}${found.slice(1).toLowerCase()}` : model || OTHER
}

/** La famille d'un modèle non donné ; son nom est traduit à l'affichage. */
export const OTHER = 'other'

export type Usage = {
  model?: string
  input_tokens: number
  output_tokens: number
  cache_creation_input_tokens: number
  cache_read_input_tokens: number
}

/** Les tokens d'un agent : lus pour la première fois plus écrits, sans le cache relu. */
export const tokensOf = (a: Agent) => a.read + a.wrote

/** Les segments de la barre, dans un ordre fixe, avec leur part entière en pourcentage. */
export const shares = (totals: Record<string, number>) => {
  const rank = (name: string) => (FAMILIES.includes(name) ? FAMILIES.indexOf(name) : FAMILIES.length)
  const entries = Object.entries(totals)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => rank(a) - rank(b))
  const sum = entries.reduce((s, [, n]) => s + n, 0)

  return entries.map(([name, tokens]) => ({ name, tokens, percent: Math.round((tokens * 100) / sum) }))
}

/** Un rapport en Markdown devient du texte simple, ligne par ligne. */
export const plain = (markdown: string): string => {
  let isFence = false

  return markdown
    .split('\n')
    .flatMap(line => {
      if (/^\s*(```|~~~)/.test(line)) {
        isFence = !isFence

        return []
      }

      if (isFence) {
        return [line.trimEnd()]
      }

      // Lignes de séparation (titres soulignés, tableaux).
      if (/^\s*[-=*_|:\s]{3,}$/.test(line)) {
        return []
      }

      // Le code en ligne est mis de côté : ses `_` et `*` ne sont pas de la mise en forme.
      const codes: string[] = []
      const text = line
        .replace(/`([^`]*)`/g, (_, code: string) => `\u0000${codes.push(code) - 1}\u0000`)
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/(?<![\w])__(\S(?:.*?\S)?)__(?![\w.])/g, '$1')
        .replace(/(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g, '$1')
        .replace(/\u0000(\d+)\u0000/g, (_, i: string) => codes[Number(i)] ?? '')

      return [text.trimEnd()]
    })
    .filter(line => line.trim() !== '')
    .join('\n')
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

/** Ajoute au journal ; identique au dernier événement du même agent, il remonte avec son compteur. */
export const append = (journal: LogEntry[], entry: LogEntry): LogEntry[] => {
  const added = { ...entry, text: oneLine(entry.text, LOG_TEXT_MAX) }
  const last = [...journal].reverse().find(l => l.id === added.id)
  const isSame =
    last &&
    last.name === added.name &&
    last.kind === added.kind &&
    last.text === added.text &&
    last.by === added.by &&
    last.call?.kind === added.call?.kind &&
    last.call?.arg === added.call?.arg

  return (isSame ? [...journal.filter(l => l !== last), { ...added, times: (last.times ?? 1) + 1 }] : [...journal, added]).slice(-LOG_MAX)
}

/** Reçoit les événements qu'une transformation de l'équipe découvre. */
export type Note = (entry: LogEntry) => void

/** Les tokens d'une réponse : à l'agent qui l'a reçue et à la famille du modèle qui a répondu. */
export const flowed = (team: Team, id: string, now: number, usage: Usage): Team => {
  const read = (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0)
  const wrote = usage.output_tokens || 0
  const reread = usage.cache_read_input_tokens || 0
  const agent = team.agents.find(a => a.id === id)

  if (!agent || read + wrote + reread <= 0) {
    return team
  }

  const key = family(usage.model || agent.model)
  const next = patchKnown(team, id, a => ({
    ...a,
    flow: [...a.flow.filter(f => now - f.at < WINDOW_MS), { at: now, read, wrote }].slice(-300),
    read: a.read + read,
    wrote: a.wrote + wrote,
    reread: a.reread + reread,
  }))

  return { ...next, spent: { ...next.spent, [key]: (next.spent[key] ?? 0) + read + wrote } }
}

export const nameOf = (team: Team, id: string) => team.agents.find(a => a.id === id)?.name ?? 'agent'

/** Ce qu'une ligne du journal retient d'un agent pour l'afficher. */
export const tag = (a: Agent | undefined) => ({ name: a?.name ?? 'agent', ...(a?.color !== undefined && { color: a.color }) })

export const begin = (team: Team, id: string, now: number, text: string): Team => {
  const trimmed = text.trim()
  const isWake = trimmed === '' || TECHNICAL.test(trimmed)
  // Une commande emballe la demande dans des balises : seuls ses arguments comptent.
  const args = id === LEAD ? /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim() : undefined
  const task = isWake ? '' : oneLine((args || text).split(STYLE_NOTE)[0]!, 200)

  // Un agent qui repart retrouve la règle automatique.
  const { [id]: _, ...open } = team.open

  return patch({ ...team, open }, id, now, a => ({
    ...a,
    status: 'running',
    // La tâche d'un sous-agent est la description de son lancement ; celle du lead, le message reçu.
    task: id === LEAD ? task || a.task : a.task || task,
    // Le lead repart de zéro à chaque demande, pas à un réveil ; un sous-agent, quand il repart après sa fin.
    startedAt: (id === LEAD ? !isWake : !isActive(a)) ? now : a.startedAt,
    endedAt: null,
    active: [],
    // Une nouvelle demande au lead repart d'une bulle vide.
    steps: !isWake && id === LEAD ? [] : closeSteps(a.steps, now),
    isSwept: false,
    lastAt: now,
    report: null,
    phase: null,
    spans: openSpan(a.spans, 'running', now),
    // Une nouvelle demande repart sans les alertes ni la liste de la précédente.
    failures: isWake ? a.failures : [],
    tasks: !isWake && id === LEAD ? [] : a.tasks,
  }))
}

/** Fin de tour avec des enfants actifs : l'agent les attend. Null s'il n'en a pas. */
export const suspend = (team: Team, id: string, now: number): Team | null =>
  activeChildren(team.agents, id).length === 0
    ? null
    : patch(team, id, now, a => ({ ...a, status: 'waiting', endedAt: null, active: [], steps: closeSteps(a.steps, now), lastAt: now, report: null, phase: null, spans: openSpan(a.spans, 'waiting', now) }))

/** Termine les agents en attente que rien n'a réveillés. Rend la même équipe si rien ne change. */
export const settle = (team: Team, now: number, note: Note = () => {}): Team =>
  team.agents.reduce((acc, { id }) => {
    const a = acc.agents.find(x => x.id === id)

    if (a?.status !== 'waiting' || activeChildren(acc.agents, id).length > 0) {
      return acc
    }

    const ends = childrenOf(acc.agents, id).flatMap(c => (c.endedAt === null ? [] : [c.endedAt]))
    const endedAt = ends.length > 0 ? Math.max(...ends) : a.lastAt

    if (now - Math.max(a.lastAt, endedAt) <= WAKE_MS) {
      return acc
    }

    const next = patch(acc, id, now, x => ({ ...x, status: 'done', endedAt, spans: closeSpans(x.spans, endedAt) }))

    // La fin normale du lead n'est pas un événement de l'équipe.
    if (id !== LEAD) {
      note({ at: now, id, ...tag(a), kind: 'done', text: a.task })
    }

    return next
  }, team)

export const finish = (team: Team, id: string, now: number, status: Status, report: string): Team =>
  patch(team, id, now, a => ({ ...halt(a, status, now), lastAt: now, report: clip(plain(report), REPORT_MAX) || null }))

export const callStarts = (team: Team, id: string, now: number, call: Activity): Team =>
  patch(team, id, now, a => ({
    ...following(resumed(a, now), [...a.active, call], now),
    toolCalls: a.toolCalls + 1,
    steps: addStep(a.steps, { id: call.id, what: call.what, since: now, until: null }, now),
    recent: [...a.recent.filter(t => now - t < WINDOW_MS), now].slice(-300),
  }))

// `patchKnown` : après un /clear, la fin d'un appel ne recrée pas d'agent.
export const callEnds = (team: Team, id: string, now: number, callId: string): Team =>
  patchKnown(team, id, a => ({ ...following(a, a.active.filter(c => c.id !== callId), now), steps: closeSteps(a.steps, now, s => s.id === callId) }))

/** L'arbre à plat, chaque agent sous celui qui l'a lancé. */
export const flatten = (agents: Agent[]): { agent: Agent; depth: number }[] => {
  const known = new Set(agents.map(a => a.id))
  const parentOf = (a: Agent) => (a.id === LEAD ? null : a.parentId !== null && known.has(a.parentId) ? a.parentId : LEAD)
  const seen = new Set<string>()
  const walk = (parent: string | null, depth: number): { agent: Agent; depth: number }[] =>
    agents
      .filter(a => parentOf(a) === parent && !seen.has(a.id))
      .flatMap(agent => {
        seen.add(agent.id)

        return [{ agent, depth }, ...walk(agent.id, depth + 1)]
      })

  const tree = walk(null, 0)

  return known.has(LEAD) ? tree : [...tree, ...walk(LEAD, 0)]
}

const file = (path: unknown) => (typeof path === 'string' ? (path.split(/[\\/]/).pop() ?? path) : '')

/** Le nom de domaine seul : ni identifiants, ni chemin, ni paramètres. */
const domain = (url: string) => /^(?:[a-z][\w+.-]*:\/\/)?(?:[^/?#]*@)?([^/?#:]+)/i.exec(url.trim())?.[1] ?? ''

// La valeur d'une affectation `X=…` ; les formes plus compliquées ne sont pas reconnues.
const ASSIGNMENT = /^\s*[A-Za-z_]\w*\+?=(?:"[^"$`\\]*"|'[^']*'|\$\{?\w+\}?|[^\s"'`$;|&()<>\\])*(?=\s)/

/** Le nom du programme d'une commande, sans chemin ni argument : le reste peut contenir un secret. */
const program = (command: string) => {
  let rest = command

  while (ASSIGNMENT.test(rest)) {
    rest = rest.replace(ASSIGNMENT, '')
  }

  const word = rest.trim().split(/\s+/)[0] ?? ''
  // Une affectation non reconnue reste entière : rien n'en est montré.
  const name = word.includes('=') ? '' : (word.split('/').pop() ?? '')

  return /^[\w.+-]+$/.test(name) ? name : ''
}

/** Ce que fait un appel d'outil, en données. */
export const describeCall = (tool: string, input: Record<string, unknown>): Call => {
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '')
  const call = (kind: Call['kind'], arg: string): Call => ({ kind, arg: oneLine(arg, 100) })

  switch (tool) {
    case 'Agent':
      return call('delegate', text('subagent_type'))
    case 'Bash':
      return text('description') ? call('said', text('description')) : call('run', program(text('command')))
    case 'Read':
      return call('read', file(input.file_path))
    case 'Edit':
      return call('edit', file(input.file_path))
    case 'Write':
      return call('write', file(input.file_path))
    case 'Grep':
    case 'Glob':
      return call('search', text('pattern'))
    case 'WebSearch':
      return call('web', text('query'))
    case 'WebFetch':
      return call('fetch', domain(text('url')))
    default: {
      if (!tool.startsWith('mcp__')) {
        return call('tool', tool)
      }

      const [server = '', ...rest] = tool.slice(5).split('__')
      // Un serveur nommé par un identifiant ne dit rien.
      const parts = UUID.test(server) && rest.length > 0 ? rest : [server, ...rest]

      return call('tool', parts.join(' · ').replace(/_/g, ' '))
    }
  }
}

/** La phrase d'un appel, dans la langue demandée. */
export const callText = (lang: Lang, { kind, arg }: Call) =>
  oneLine(LOCALES[lang].calling[kind](kind === 'delegate' && arg ? displayName(lang, arg) : arg), 100)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const PLAN = 'mcp__ccd_turn__update_plan'
const WRAP_UP = 'mcp__ccd_turn__wrap_up'

/** La liste après un appel de l'application : `items` la remplace, sinon on avance dedans (base 1). */
const planned = (tasks: Task[], input: Record<string, unknown>): Task[] => {
  if (Array.isArray(input.items)) {
    return (input.items as Partial<Task>[]).flatMap(i =>
      typeof i?.content === 'string' ? [{ content: i.content, status: i.status ?? 'pending' }] : [],
    )
  }

  const done = Array.isArray(input.done) ? (input.done as number[]) : []
  const start = typeof input.start === 'number' ? input.start - 1 : null
  let next = tasks.map((t, i): Task => {
    if (done.includes(i + 1)) {
      return { ...t, status: 'completed' }
    }

    if (start === null || start >= tasks.length) {
      return t
    }

    return i === start ? { ...t, status: 'in_progress' } : t.status === 'in_progress' ? { ...t, status: 'pending' } : t
  })

  if (input.advance === true) {
    next = next.map(t => (t.status === 'in_progress' ? { ...t, status: 'completed' } : t))
    const first = next.findIndex(t => t.status === 'pending')

    next = next.map((t, i) => (i === first ? { ...t, status: 'in_progress' } : t))
  }

  return next
}

type Patch = { additions?: number; deletions?: number }
type Edited = { filePath?: unknown; staged?: boolean; type?: string; content?: unknown; gitDiff?: Patch; structuredPatch?: { lines: string[] }[] }

/** Une empreinte courte (FNV-1a) : de quoi distinguer deux textes sans les garder. */
const print = (text: string) => {
  let hash = 0x811c9dc5

  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  }

  return (hash >>> 0).toString(36)
}

/** Lignes ajoutées et retirées par un Edit ou un Write. */
const changedLines = (r: Edited): [number, number] => {
  // Le patch décrit cet appel seul ; `gitDiff` ne sert qu'à défaut.
  const lines = (r.structuredPatch ?? []).flatMap(h => h.lines)

  if (lines.length > 0) {
    return [lines.filter(l => l.startsWith('+')).length, lines.filter(l => l.startsWith('-')).length]
  }

  if (r.type === 'create' && typeof r.content === 'string') {
    return [r.content === '' ? 0 : r.content.replace(/\n$/, '').split('\n').length, 0]
  }

  // Un Write qui réécrit à l'identique : `gitDiff` compterait les changements d'avant.
  if (r.type === 'update') {
    return [0, 0]
  }

  return [r.gitDiff?.additions ?? 0, r.gitDiff?.deletions ?? 0]
}

/** Ce qu'un appel fini apprend : échecs répétés, liste de tâches, fichiers modifiés. */
export const callOutcome = (
  team: Team,
  id: string,
  call: { tool: string; what: Call; input: Record<string, unknown>; isFailed: boolean; result: unknown },
): Team =>
  patchKnown(team, id, a => {
    const target = call.input.file_path ?? call.input.command ?? ''
    const key = `${call.tool}\n${call.what.arg}\n${print(String(target))}`
    const others = a.failures.filter(f => f.key !== key)

    if (call.isFailed) {
      const count = (a.failures.find(f => f.key === key)?.count ?? 0) + 1

      return { ...a, failures: [...others, { key, what: call.what, count }].slice(-20) }
    }

    const next = { ...a, failures: others }

    if (call.tool === PLAN) {
      return { ...next, tasks: planned(a.tasks, call.input) }
    }

    if (call.tool === WRAP_UP) {
      return { ...next, tasks: a.tasks.map(t => ({ ...t, status: 'completed' as const })) }
    }

    const r = (call.result ?? {}) as Edited

    if ((call.tool !== 'Edit' && call.tool !== 'Write') || typeof r.filePath !== 'string' || r.staged === true) {
      return next
    }

    const [added, removed] = changedLines(r)

    const path = print(r.filePath)

    return { ...next, files: a.files.includes(path) ? a.files : [...a.files, path], added: a.added + added, removed: a.removed + removed }
  })

const TIMELINE_ROWS = 8

/** La frise : les agents qui ont travaillé depuis la demande en cours. `end` null tant qu'un travaille. */
export const timeline = (agents: Agent[], now: number) => {
  const lead = agents.find(a => a.id === LEAD)

  if (!lead) {
    return null
  }

  const from = lead.startedAt
  const worked = agents.filter(a => a.spans.some(s => (s.to ?? now) > from))
  const first = worked.filter(a => a.id === LEAD)
  const subs = worked.filter(a => a.id !== LEAD)

  if (subs.length === 0) {
    return null
  }

  // Les actifs d'abord, puis les plus récents ; l'ordre d'affichage reste celui des lancements.
  const kept = new Set([...subs.filter(a => !isActive(a)), ...subs.filter(isActive)].slice(-(TIMELINE_ROWS - first.length)))
  const rows = [...first, ...subs.filter(a => kept.has(a))]
  const end = worked.some(isActive) ? null : Math.max(...worked.flatMap(a => a.spans.map(s => s.to ?? from)))

  return { from, end, rows: rows.map(a => ({ id: a.id, ...tag(a), spans: a.spans })) }
}

/** Au terminal : la piste d'un agent en morceaux, en % entiers (100 au total) ; `kind` null : rien. */
export const track = (spans: Span[], from: number, to: number) => {
  // L'application n'accepte que des pourcentages entiers : les positions sont arrondies, les largeurs en découlent.
  const at = (t: number) => Math.round(((Math.min(Math.max(t, from), to) - from) * 100) / Math.max(1, to - from))
  const pieces: { width: number; kind: Span['kind'] | null }[] = []
  let done = 0

  // Une période très courte est gardée : elle occupera au moins une case.
  for (const s of spans.filter(s => s.to === null || s.to > from)) {
    const start = Math.max(at(s.from), done)
    const stop = Math.max(start, at(s.to ?? to))

    if (start > done) {
      pieces.push({ width: start - done, kind: null })
    }

    pieces.push({ width: stop - start, kind: s.kind })
    done = stop
  }

  if (done < 100) {
    pieces.push({ width: 100 - done, kind: null })
  }

  return pieces
}
