import type { Activity, Agent, LogEntry, Status, Team } from '../types'

// Le modèle de données du panneau, sans affichage : une autre vue (compacte, par exemple) pourra le lire tel quel.

export const LEAD = 'lead'
export const WINDOW_MS = 60_000
const MAX_AGENTS = 40
const LOG_SIZE = 5
/** Délai laissé à un agent en attente pour être réveillé, une fois ses enfants finis. */
const WAKE_MS = 15_000
/** Un agent fini reste déplié ce temps, pour voir son rapport revenir. */
const FOLD_MS = 5000
/** Fenêtre de redessin après une fin, pour que le repli ait lieu. */
const REDRAW_MS = 7000
const REPORT_MAX = 600
const FAMILIES = ['Opus', 'Sonnet', 'Haiku']

/** Les débuts de texte que l'application envoie elle-même pour réveiller un agent. */
const TECHNICAL = /^(<agent-message|<task-notification|<system-reminder|\[SYSTEM NOTIFICATION|Another Claude session sent a message)/

export const EMPTY: Team = { agents: [], log: [], open: {}, spent: {} }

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
  tokens: null,
  used: 0,
  toolCalls: 0,
  active: [],
  lastAt: now,
  recent: [],
  report: null,
})

/** Les noms de fichiers sont sans accent ; l'affichage les remet. */
const ACCENTED: Record<string, string> = { eclaireur: 'éclaireur', controleur: 'contrôleur' }

/** « equipe:eclaireur » devient « éclaireur ». */
export const shortName = (type: string) => {
  const name = type.replace(/^equipe:/, '')

  return ACCENTED[name] ?? name
}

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

export type Row = { agent: Agent; depth: number; isOpen: boolean; hidden: number }

/** Les lignes de l'arbre : un sous-agent replié cache ses descendants, sauf si l'un travaille ou a échoué. */
export const visibleRows = (team: Team, now: number): Row[] => {
  const tree = flatten(team.agents)
  const rows: Row[] = []

  for (let i = 0; i < tree.length; i++) {
    const { agent, depth } = tree[i]!
    const open = isOpen(team, agent, now)
    let end = i + 1

    while (end < tree.length && tree[end]!.depth > depth) {
      end++
    }

    const below = tree.slice(i + 1, end)
    const hides = !open && agent.id !== LEAD && below.every(r => !isActive(r.agent) && r.agent.status !== 'failed')

    rows.push({ agent, depth, isOpen: open, hidden: hides ? below.length : 0 })

    if (hides) {
      i = end - 1
    }
  }

  return rows
}

/** Faut-il redessiner à la seconde : une fin récente, ou un agent actif replié à la main. */
export const needsRedraw = (team: Team, now: number) =>
  team.agents.some(a => (a.endedAt !== null && now - a.endedAt < REDRAW_MS) || (isActive(a) && team.open[a.id] === false))

/** « claude-opus-5-6 » devient « Opus » ; un modèle inconnu garde son nom. */
export const family = (model: string | null | undefined) => {
  const found = /opus|sonnet|haiku|fable/i.exec(model ?? '')?.[0]

  return found ? `${found[0]!.toUpperCase()}${found.slice(1).toLowerCase()}` : model || 'Autre'
}

export type Usage = { model?: string; input_tokens: number; output_tokens: number; cache_creation_input_tokens: number }

/** Compte les tokens neufs d'un tour : à l'agent et à la famille de son modèle. */
export const charge = (team: Team, id: string, now: number, usage: Usage | undefined): Team => {
  const fresh = usage ? (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0) + (usage.output_tokens || 0) : 0

  if (fresh <= 0) {
    return team
  }

  const next = patch(team, id, now, a => ({ ...a, used: a.used + fresh }))
  const key = family(usage?.model ?? next.agents.find(a => a.id === id)?.model)

  return { ...next, spent: { ...next.spent, [key]: (next.spent[key] ?? 0) + fresh } }
}

/** Les tokens affichés d'un agent ; null tant qu'on ne sait rien. */
export const shownTokens = (a: Agent): number | null => {
  if (a.id === LEAD) {
    return a.used || null
  }

  // Au travail : l'estimation de l'application ; fini : la mesure comptée dans la répartition.
  return (isActive(a) ? Math.max(a.used, a.tokens ?? 0) : a.used || (a.tokens ?? 0)) || null
}

/** La répartition : les tours finis, plus ce que les sous-agents actifs ont en cours. */
export const byModel = (team: Team): Record<string, number> =>
  team.agents
    .filter(a => a.id !== LEAD && isActive(a))
    .reduce<Record<string, number>>(
      (acc, a) => {
        const extra = Math.max(0, (a.tokens ?? 0) - a.used)

        return extra === 0 ? acc : { ...acc, [family(a.model)]: (acc[family(a.model)] ?? 0) + extra }
      },
      { ...team.spent },
    )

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

export const log = (team: Team, entry: LogEntry): Team => ({
  ...team,
  log: [...team.log, { ...entry, text: oneLine(entry.text, 160) }].slice(-LOG_SIZE),
})

export const nameOf = (team: Team, id: string) => team.agents.find(a => a.id === id)?.name ?? 'agent'

export const begin = (team: Team, id: string, now: number, text: string, model?: string): Team => {
  const trimmed = text.trim()
  const isWake = trimmed === '' || TECHNICAL.test(trimmed)
  // Une commande emballe la demande dans des balises : seuls ses arguments comptent.
  const args = id === LEAD ? /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim() : undefined
  const task = isWake ? '' : oneLine(args || text, 200)

  // Un agent qui repart retrouve la règle automatique.
  const { [id]: _, ...open } = team.open

  return patch({ ...team, open }, id, now, a => ({
    ...a,
    model: model ?? a.model,
    status: 'running',
    // La tâche d'un sous-agent est la description de son lancement ; celle du lead, le message reçu.
    task: id === LEAD ? task || a.task : a.task || task,
    // La durée d'un sous-agent court depuis son lancement ; un réveil ne remet pas celle du lead à zéro.
    startedAt: id === LEAD && !isWake ? now : a.startedAt,
    endedAt: null,
    active: [],
    lastAt: now,
    report: null,
  }))
}

/** Fin de tour avec des enfants actifs : l'agent les attend. Null s'il n'en a pas. */
export const suspend = (team: Team, id: string, now: number): Team | null =>
  activeChildren(team.agents, id).length === 0
    ? null
    : patch(team, id, now, a => ({ ...a, status: 'waiting', endedAt: null, active: [], lastAt: now, report: null }))

/** Termine les agents en attente que rien n'a réveillés. Rend la même équipe si rien ne change. */
export const settle = (team: Team, now: number): Team =>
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

    const next = patch(acc, id, now, x => ({ ...x, status: 'done', endedAt }))

    // La fin normale du lead n'est pas un événement de l'équipe.
    return id === LEAD ? next : log(next, { at: now, name: a.name, kind: 'done', text: a.task })
  }, team)

export const finish = (team: Team, id: string, now: number, status: Status, report: string): Team =>
  patch(team, id, now, a => ({
    ...a,
    status,
    endedAt: now,
    active: [],
    lastAt: now,
    report: clip(plain(report), REPORT_MAX) || null,
  }))

export const callStarts = (team: Team, id: string, now: number, call: Activity): Team =>
  patch(team, id, now, a => ({
    ...a,
    toolCalls: a.toolCalls + 1,
    active: [...a.active, call],
    lastAt: now,
    recent: [...a.recent.filter(t => now - t < WINDOW_MS), now].slice(-120),
  }))

export const callEnds = (team: Team, id: string, now: number, callId: string): Team =>
  patch(team, id, now, a => ({ ...a, active: a.active.filter(c => c.id !== callId), lastAt: now }))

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

/** Ce que fait un appel d'outil, en quelques mots. */
export const describeCall = (tool: string, input: Record<string, unknown>): string => {
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '')

  switch (tool) {
    case 'Agent':
      return oneLine(`Délègue à ${shortName(text('subagent_type')) || 'un agent'}`, 100)
    case 'Bash':
      return oneLine(text('description') || text('command') || 'Bash', 100)
    case 'Read':
      return `Lit ${file(input.file_path)}`
    case 'Edit':
      return `Modifie ${file(input.file_path)}`
    case 'Write':
      return `Écrit ${file(input.file_path)}`
    case 'Grep':
    case 'Glob':
      return oneLine(`Cherche ${text('pattern')}`, 100)
    case 'WebSearch':
      return oneLine(`Cherche sur le web : ${text('query')}`, 100)
    case 'WebFetch':
      return oneLine(`Consulte ${domain(text('url')) || 'une page'}`, 100)
    default:
      return oneLine(tool.replace(/^mcp__/, '').replace(/__/g, ' · '), 100)
  }
}
