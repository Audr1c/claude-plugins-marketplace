import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Agent, Brief, Check, Install, Lang, LogEntry, NewVersion, Phase, Prefs, Status, Team } from '../types'
import { contrast, findRole, isDefaultWord, isHex, parseColor } from './colors'
import type { Chosen } from './colors'
import { forgetCurve, keepCurves, keptCurve } from './curve'
import { columns } from './entries'
import { bubble, effortBars, facts, figures, isMeasured, stepText } from './facts'
import { NO_PRESSES, countPress, freshControls } from './fresh'
import { NAME_WIDTH, ROLE_COLOR, STATUS, colorOf, displayName, isMember, memberColor, modelColor } from './format'
import { BROOM, CHEVRON_DOWN, CHEVRON_UP, GLASSES, SETTINGS } from './icons'
import { admit, delegation, forgetSlots, release, releaseAgent } from './limit'
import type { Slot } from './limit'
import { BRIEF_NOTES, NO_PREFS, REPORT_NOTES, declareWindow, isBrief, isParallel, isReport, isTeamType, limitDeny, windowsFrom } from './prefs'
import { LOCALES, isLang } from './locales'
import { EMPTY, LEAD, OTHER, STYLE_NOTE, activeChildren, append, begin, callEnds, callOutcome, callStarts, describeCall, endThink, excerpt, finish, flowed, foldAll, hear, isActive, isDelegating, isUnnamed, modelName, nameOf, needsRedraw, patch, patchKnown, revive, setOpen, settle, shares, suspend, sweep, tag, think, timeline, tokensOf, visibleRows } from './team'
import { MEMBERS_MAX, settingsSection } from './settings'
import { updateLine } from './update-line'
import { UPDATE_WORDS, answerUpdate, checkUpdates, isBusy, startInstall, watchUpdates } from './updates'
import type { Heard, Note, Row } from './team'
import { keepTracks, keptTrack } from './tracks'
import { steady } from './steady'

const PANE = 'equipe'
const POLL_MS = 1000
/** Pause entre deux écritures : ce qui arrive entre-temps part en une fois. */
const GAP_MS = 100
/** Attentes avant de réessayer une écriture ratée. */
const RETRY_MS = [200, 1000]
/** Relevés de suite sans l'agent, ou le disant fini, avant de le terminer. */
const MISSES = 3
/** Agents terminés gardés à l'écran, en plus de ceux qui travaillent. */
const KEPT = 8

/** Lignes du journal dessinées à la fois : un panneau a une taille limitée. */
const PAGE = 100
/** Caractères de SVG que se partagent la frise et les courbes d'un panneau ; au-delà, pas de courbe. */
const SVG_MAX = 24_000
/** Au-delà de ce nombre d'agents actifs, le panneau s'allège pour tenir sa limite de taille. */
const CROWD = 12
/** Nom et tâche d'une ligne repliée : elle est tronquée à l'écran, inutile d'en envoyer davantage. */
const LINE_TEXT = 80
/** La tâche d'une carte, quand les agents sont nombreux. */
const CARD_TASK = 90
/** Au plus une écriture de l'extrait de pensée par intervalle. */
const THINK_MS = 1000

const team = atom({ plugin: 'equipe', key: 'team' } as const, EMPTY, { shape: 'team-7' })
// À part : le journal est long, l'équipe est réécrite plusieurs fois par réponse.
const journal = atom({ plugin: 'equipe', key: 'log' } as const, [] as LogEntry[], { shape: 'log-2' })
const page = atom({ plugin: 'equipe', key: 'page' } as const, 0)
/** Le balai du journal cache sans rien détruire : seuls les événements après cette heure s'affichent. */
const logSince = atom({ plugin: 'equipe', key: 'logSince' } as const, 0, { shape: 'since-1' })
// Anglais par défaut ; `/equipe lang fr` passe en français, gardé dans le store.
const language = atom({ plugin: 'equipe', key: 'lang' } as const, 'en' as Lang)

const palette = atom({ plugin: 'equipe', key: 'colors' } as const, {} as Chosen)
const settings = atom({ plugin: 'equipe', key: 'settings' } as const, false)
/** Ne sert qu'à redessiner : `picked`, plus bas, fait foi. */
const prefs = atom({ plugin: 'equipe', key: 'prefs' } as const, NO_PREFS, { shape: 'prefs-1' })
/** Une seule grille de couleurs ouverte à la fois. */
const grid = atom({ plugin: 'equipe', key: 'grid' } as const, null as string | null)
const announced = atom({ plugin: 'equipe', key: 'members' } as const, [] as string[])
// Les mêmes références que dans `updates.ts` : l'application exige qu'elles soient écrites dans le fichier qui les lit.
const newVersion = atom({ plugin: 'equipe', key: 'update' } as const, null as NewVersion | null)
const lastCheck = atom({ plugin: 'equipe', key: 'check' } as const, null as Check | null)
const installState = atom({ plugin: 'equipe', key: 'install' } as const, null as Install | null)
/** Les contrôles déjà utilisés, pour leur donner une nouvelle clé (voir `fresh.ts`). */
const presses = atom({ plugin: 'equipe', key: 'presses' } as const, NO_PRESSES, { shape: 'presses-1' })

/** L'heure de l'application (les tests peuvent la piloter) ; celle du système à défaut. */
const timeNow = async ($: EngineInterface) => {
  try {
    return await $.clock.now()
  } catch {
    return Date.now()
  }
}

// ---------- la file d'écriture ----------

// Le panneau observe : les hooks déposent leurs changements ici et n'attendent jamais.

type Change = (t: Team, now: number, note: Note) => Team
/** `at` : l'heure de l'événement, demandée à son arrivée. `change` null : tout effacer. */
type Job = { at: Promise<number>; change: Change | null }

let pending: Job[] = []
let isWriting = false
/** Écrit avec le `$` de `session.start` : il dure plus longtemps que celui d'un hook, qui peut être interrompu. */
let startDrain: (() => void) | null = null

const pause = ($: EngineInterface, ms: number) =>
  new Promise<void>(done => {
    try {
      $.clock.after(ms, () => done())
    } catch {
      done()
    }
  })

/** Réessaie une écriture ratée, puis l'abandonne : la suite ne doit pas rester bloquée. */
const attempt = async ($: EngineInterface, write: () => Promise<unknown>) => {
  for (const wait of [...RETRY_MS, null]) {
    try {
      await write()

      return
    } catch {
      if (wait !== null) {
        await pause($, wait)
      }
    }
  }
}

/** Applique les changements dans l'ordre : une écriture d'équipe, au plus une de journal. */
const flush = async ($: EngineInterface, jobs: Job[]) => {
  const times = await Promise.all(jobs.map(j => j.at))
  const isWiped = jobs.some(j => j.change === null)
  let events: LogEntry[] = []

  await attempt($, async () => {
    const written = await update($, team, before => {
      // `update` rejoue la fonction si une autre écriture est passée devant : seul le dernier passage compte.
      events = []

      return jobs.reduce((t, { change }, i) => {
        if (change === null) {
          events = []

          return EMPTY
        }

        try {
          return change(t, times[i]!, e => events.push(e))
        } catch {
          return t
        }
      }, before)
    })

    keepCurves(new Set(written.agents.filter(isActive).map(a => a.id)))
    keepTracks(new Set(written.agents.map(a => a.id)))
  })

  if (isWiped || events.length > 0) {
    await attempt($, () => update($, journal, j => events.reduce(append, isWiped ? [] : j)))
  }

  if (isWiped) {
    await attempt($, () => update($, page, () => 0))
    await attempt($, () => update($, logSince, () => 0))
  }
}

/** Un seul écrivain à la fois. */
const drain = async ($: EngineInterface) => {
  isWriting = true

  while (pending.length > 0) {
    await flush($, pending.splice(0)).catch(() => undefined)
    await pause($, GAP_MS)
  }

  isWriting = false
}

const push = ($: EngineInterface, change: Change | null) => {
  pending.push({ at: timeNow($), change })

  if (!isWriting) {
    if (startDrain) {
      startDrain()
    } else {
      void drain($)
    }
  }
}

// ---------- la langue ----------

const langNow = async ($: EngineInterface): Promise<Lang> => {
  try {
    return await read($, language)
  } catch {
    return 'en'
  }
}

/** Reprend la langue gardée d'une conversation à l'autre. */
const loadLang = async ($: EngineInterface) => {
  const kept = await $.store.get('lang')

  if (isLang(kept)) {
    await update($, language, () => kept)
  }
}

const openPane = async ($: EngineInterface) => $.ui.open({ id: PANE, title: LOCALES[await langNow($)].paneTitle })
/** Sans attendre : l'ouverture ne retient ni un outil ni une commande. */
const showPane = ($: EngineInterface) => void openPane($).catch(() => undefined)

// ---------- les commandes du menu ----------

const SKILL = 'equipe:equipe'

/** Déclare les commandes dans la langue donnée ; un nouvel appel les remplace. Un refus n'arrête pas les autres. */
const registerCommands = async ($: EngineInterface, lang: Lang) => {
  const { add, lang: language, panel, off, color, style, update: updating } = LOCALES[lang].commands
  const specs = [
    { name: 'equipe-add', description: add.description, argumentHint: add.hint },
    { name: 'equipe-lang', description: language.description, argumentHint: language.hint },
    { name: 'equipe-panel', description: panel.description },
    { name: 'equipe-off', description: off.description },
    { name: 'equipe-color', description: color.description, argumentHint: color.hint },
    { name: 'equipe-style', description: style.description, argumentHint: style.hint },
    { name: 'equipe-update', description: updating.description, argumentHint: updating.hint },
  ]

  for (const spec of specs) {
    try {
      await $.command.register(spec)
    } catch {
      // Les formes `/equipe …` restent.
    }
  }
}

/** Envoie au skill, hors de tout hook : `command.run` attend que la session soit libre. */
const sendToSkill = ($: EngineInterface, args: string) => {
  $.clock.after(0, () => {
    void $.command.run({ command: SKILL, args }).catch(async () => $.ui.toast(LOCALES[await langNow($)].sendFailed(args)))
  })
}

/** Avec le `$` de `session.start`, qui dure plus longtemps que celui d'un hook. */
let startSend: ((args: string) => void) | null = null

const setLang = async ($: EngineInterface, to: Lang) => {
  try {
    await update($, language, () => to)
    await $.store.set('lang', to)
  } catch {
    // Sans store, le choix vaut au moins pour cette session.
  }

  await registerCommands($, to)

  try {
    // Un panneau déjà ouvert garde son titre : le rouvrir le renomme.
    if ((await $.ui.panes()).some(p => p.id === PANE)) {
      await openPane($)
    }
  } catch {
    // Le titre suivra à la prochaine ouverture.
  }
}

// Communs à `/equipe lang|panel` et à `/equipe-lang|panel`.
const answerLang = async ($: EngineInterface, asked: string | undefined) => {
  if (asked === undefined) {
    return { text: LOCALES[await langNow($)].langSet }
  }

  if (!isLang(asked)) {
    return { text: LOCALES[await langNow($)].langUnknown(asked) }
  }

  await setLang($, asked)

  return { text: LOCALES[asked].langSet }
}

// ---------- le dossier de style ----------

/** Un chemin (`/…`, `~/…`, `./…`, `C:\…`, guillemets admis) ou `off`. « style the page » reste une tâche. */
const isStyleValue = (text: string) => /^(off$|["']?(~?[\\/]|\.{1,2}[\\/]|[a-z]:[\\/]))/i.test(text)

/** Sans argument : le dossier actuel. L'écriture du réglage revient au skill, qui vérifie et demande l'accord. */
const answerStyle = async ($: EngineInterface) => {
  const words = LOCALES[await langNow($)]
  let folder: string | undefined

  try {
    folder = (await $.env.get('EQUIPE_STYLE'))?.trim()
  } catch {
    // Illisible : répondu comme non réglé.
  }

  return { text: folder ? words.styleSet(folder) : words.styleHelp }
}

// ---------- les couleurs ----------

/** Seuls les codes bien formés d'un store sont repris. */
const chosenFrom = (kept: unknown): Chosen | null =>
  typeof kept === 'object' && kept !== null ? Object.fromEntries(Object.entries(kept).filter((pair): pair is [string, string] => isHex(pair[1]))) : null

const loadColors = async ($: EngineInterface) => {
  const kept = chosenFrom(await $.store.get('colors'))

  if (kept) {
    await update($, palette, () => kept)
  }
}

/** Applique tout de suite, puis garde. Le store est relu : une autre conversation a pu y écrire. */
const changeColors = async ($: EngineInterface, change: (c: Chosen) => Chosen) => {
  try {
    await update($, palette, change)
  } catch {
    // L'écran suivra à la prochaine session.
  }

  try {
    const kept = chosenFrom(await $.store.get('colors'))

    await $.store.set('colors', change(kept ?? (await read($, palette))))
  } catch {
    // Sans store, le choix vaut pour cette session.
  }
}

/** `color` null : retour au défaut. */
const chooseColor = ($: EngineInterface, name: string, color: string | null) =>
  changeColors($, chosen => {
    const { [name]: _, ...others } = chosen

    return color === null ? others : { ...others, [name]: color }
  })

/** Les membres connus : annoncés par l'application, présents dans l'équipe, ou déjà colorés. */
const knownMembers = (listed: string[], t: Team, chosen: Chosen) =>
  [...new Set([...listed, ...t.agents.map(a => a.name), ...Object.keys(chosen)].filter(isMember))].sort()

const showSettings = async ($: EngineInterface, isShown: boolean) => {
  try {
    await update($, grid, () => null)
    await update($, settings, () => isShown)
  } catch {
    // Le panneau reste tel qu'il est.
  }
}

// ---------- les réglages ----------

/** En mémoire du module : `/clear` vide l'état de la session sans relancer `session.start`. */
let picked: Prefs = NO_PREFS

const savePrefs = async ($: EngineInterface, change: (p: Prefs) => Prefs) => {
  picked = change(picked)

  try {
    await update($, prefs, () => picked)
  } catch {
    // L'écran suivra au prochain dessin.
  }
}

const choosePref = async <K extends 'report' | 'brief' | 'parallel'>($: EngineInterface, key: K, value: Prefs[K]) => {
  await savePrefs($, p => ({ ...p, [key]: value }))

  try {
    await $.store.set(key, value)
  } catch {
    // Sans store, le choix vaut pour cette session.
  }
}

/** Une redéclaration à la fois : deux choix rapprochés arrivent dans l'ordre. */
let declaring: Promise<unknown> = Promise.resolve()

/** `size` null : la valeur de la fiche. Rien n'est affiché ni gardé si l'application refuse. */
const chooseWindow = ($: EngineInterface, type: string, size: number | null) => {
  const applied = ({ [type]: _, ...others }: Record<string, number>): Record<string, number> => (size === null ? others : { ...others, [type]: size })
  const done = declaring.then(async () => {
    try {
      await declareWindow($, type, size)
    } catch {
      const tx = LOCALES[await langNow($)]

      $.ui.toast(tx.windowFailed(tx.roles[type as keyof typeof tx.roles] ?? type))

      return
    }

    await savePrefs($, p => ({ ...p, windows: applied(p.windows) }))

    try {
      // Le store est relu : une autre conversation a pu y écrire.
      await $.store.set('windows', applied(windowsFrom(await $.store.get('windows'))))
    } catch {
      // Sans store, le choix vaut pour cette session.
    }
  })

  declaring = done.catch(() => undefined)

  return done
}

/** Attendu au démarrage : un agent lancé dès le premier tour a déjà sa fenêtre. */
const loadPrefs = async ($: EngineInterface) => {
  const [report, brief, parallel, stored] = await Promise.all(
    ['report', 'brief', 'parallel', 'windows'].map(async key => {
      try {
        return await $.store.get(key)
      } catch {
        return undefined
      }
    }),
  )
  const windows: Record<string, number> = {}

  for (const [type, size] of Object.entries(windowsFrom(stored))) {
    try {
      await declareWindow($, type, size)
      windows[type] = size
    } catch {
      // Cet agent garde sa fiche, et le panneau le montre.
    }
  }

  await savePrefs($, () => ({
    windows,
    report: isReport(report) ? report : NO_PREFS.report,
    brief: isBrief(brief) ? brief : NO_PREFS.brief,
    parallel: isParallel(parallel) ? parallel : NO_PREFS.parallel,
  }))
}

/** `told` : la consigne que le lead a reçue en dernier, tant que le mode est actif. */
const lead: { isOn: boolean; told: Brief } = { isOn: false, told: 'full' }

/** `/equipe color …` et `/equipe-color …` : sans argument, la section du panneau. */
const answerColor = async ($: EngineInterface, words: string[]) => {
  const lang = await langNow($)
  const tx = LOCALES[lang]

  if (words.length === 0) {
    await showSettings($, true)
    await openPane($)

    return { text: tx.paneOpened }
  }

  if (words.length === 1) {
    if (words[0]!.toLowerCase() !== 'reset') {
      return { text: tx.colorHelp }
    }

    await changeColors($, () => ({}))

    return { text: tx.colorsReset }
  }

  const wanted = words[words.length - 1]!
  const typed = words.slice(0, -1).join(' ')
  const name = findRole(typed, knownMembers(await read($, announced), await read($, team), await read($, palette)))

  if (name === null) {
    return { text: tx.unknownRole(typed) }
  }

  if (isDefaultWord(wanted)) {
    await chooseColor($, name, null)

    return { text: tx.colorDefault(displayName(lang, name)) }
  }

  const color = parseColor(wanted)

  if (color === null) {
    return { text: tx.unknownColor(wanted) }
  }

  await chooseColor($, name, color)
  const set = tx.colorSet(displayName(lang, name), color)

  return { text: contrast(color) < 2 ? `${set} ${tx.faintColor}` : set }
}

/** Une tâche peut commencer par « color » : au-delà de deux mots, il faut qu'un rôle soit nommé. */
const isColorCommand = (words: string[]) => words.length <= 2 || findRole(words.slice(0, -1).join(' '), []) !== null

const answerPanel = async ($: EngineInterface) => {
  await showSettings($, false)
  await openPane($)

  return { text: LOCALES[await langNow($)].paneOpened }
}

const send = ($: EngineInterface, args: string) => {
  if (startSend) {
    startSend(args)
  } else {
    sendToSkill($, args)
  }
}

// ---------- les relevés ----------

const misses = new Map<string, number>()
let isListing = false
/** Quand redessiner la frise, dont les images ne couvrent qu'une durée limitée. */
let tracksDue = Infinity
/** De même pour les courbes, au plus tard à la fin de leur durée de garde. */
let curvesDue = Infinity

const listAgents = async ($: EngineInterface) => {
  isListing = true

  try {
    return await $.agent.list()
  } finally {
    isListing = false
  }
}

/** Relit ce que seuls les relevés de l'application donnent : modèle, agent fini sans le dire. */
const sync = async ($: EngineInterface) => {
  const before = await read($, team)

  if (before.agents.length === 0) {
    return
  }

  const now = await timeNow($)

  // Le repli dépend de l'heure : il faut redessiner même si plus rien ne bouge.
  if (needsRedraw(before, now) || now >= tracksDue || now >= curvesDue) {
    tracksDue = Infinity
    curvesDue = Infinity
    $.ui.invalidate('ui.render')
  }

  // Le lead n'est jamais dans la liste de l'application.
  const followed = before.agents.filter(a => a.id !== LEAD && isActive(a))
  const infos = followed.length > 0 && !isListing ? await listAgents($) : null
  const seen = (id: string) => infos?.find(i => i.id === id)
  const ended = new Map<string, 'done' | 'failed' | 'stopped'>()
  let isStale = false

  // Un agent qui n'est plus suivi repart de zéro s'il revient.
  for (const id of misses.keys()) {
    if (!followed.some(a => a.id === id)) {
      misses.delete(id)
    }
  }

  for (const a of infos === null ? [] : followed) {
    const info = seen(a.id)
    // En attente, un agent est « completed » à juste titre : `settle` s'en charge.
    const isGone = a.status === 'running' && (info === undefined || info.taskStatus === 'completed')
    const missed = isGone ? (misses.get(a.id) ?? 0) + 1 : 0

    misses.set(a.id, missed)

    if (info?.taskStatus === 'failed') {
      ended.set(a.id, 'failed')
    } else if (info?.taskStatus === 'killed') {
      ended.set(a.id, 'stopped')
    } else if (missed >= MISSES) {
      ended.set(a.id, info === undefined ? 'stopped' : 'done')
    }

    isStale ||= info !== undefined && ((info.model ?? a.model) !== a.model || (info.parentId ?? a.parentId) !== a.parentId)
  }

  if (!isStale && ended.size === 0 && settle(before, now) === before) {
    return
  }

  push($, (t, at, note) => {
    let next = t

    for (const a of followed) {
      const info = seen(a.id)
      const status = ended.get(a.id)

      next = patchKnown(next, a.id, x => (isActive(x) ? { ...x, parentId: info?.parentId ?? x.parentId, model: info?.model ?? x.model } : x))
      const known = next.agents.find(x => x.id === a.id)

      // Rien si un autre événement l'a déjà fait changer : un seul événement par fin.
      if (status && known?.status === a.status) {
        misses.delete(a.id)
        note({ at, id: a.id, ...tag(known), kind: status, text: known.task })
        next = finish(next, a.id, at, status, '')
      }
    }

    return settle(next, at, note)
  })
}

/** Numérote les pensées, pour les distinguer d'une requête à l'autre. */
let thoughts = 0

const PHASES: Record<string, Phase> = { thinking: 'thinking', text: 'text', tool: 'tool', input: 'tool' }

/** `autoCompactWindow` par type d'agent, lu dans son fichier ; une lecture ratée n'est pas retenue. */
const compactions = new Map<string, Promise<number | undefined>>()

/** Les fichiers où un type d'agent peut être défini, le premier lisible l'emporte ; aucun pour les types de l'application. */
const agentFiles = async ($: EngineInterface, type: string) => {
  const own = /^equipe:([\w-]+)$/.exec(type)

  if (own) {
    return [`${$.plugin.root}/agents/${own[1]}.md`]
  }

  if (!/^equipe-[^/\\]+$/.test(type)) {
    return []
  }

  // Un membre du projet passe avant celui de l'utilisateur.
  const home = await $.env.get('HOME').catch(() => undefined)

  return [`.claude/agents/${type}.md`, ...(home ? [`${home}/.claude/agents/${type}.md`] : [])]
}

const readCompaction = async ($: EngineInterface, type: string) => {
  for (const path of await agentFiles($, type)) {
    let text: string

    try {
      text = await $.fs.read(path)
    } catch {
      continue
    }

    // L'en-tête seul : le corps de la fiche peut citer le réglage.
    const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''

    return Number(/^autoCompactWindow:[ \t]*(\d+)/m.exec(header)?.[1]) || undefined
  }

  throw new Error(`aucune définition lisible pour ${type}`)
}

const compactionOf = ($: EngineInterface, type: string) => {
  let found = compactions.get(type)

  if (!found) {
    found = readCompaction($, type).catch(() => {
      compactions.delete(type)

      return undefined
    })
    compactions.set(type, found)
  }

  return found
}

/** La fenêtre de compaction du lead, à défaut celle de son modèle. */
const leadWindow = async ($: EngineInterface) => {
  try {
    // `summary` estime sur place, sans requête ; `full` en enverrait.
    const { context } = await $.session.usage({ breakdown: 'summary' })

    return context.breakdown?.isAutoCompactEnabled ? context.breakdown.rawMaxTokens : context.window
  } catch {
    return (await $.session.usage()).context.window
  }
}

/** La fenêtre choisie au lancement de chaque agent (null : sa fiche) : un changement ne touche pas ceux qui tournent. */
const launched = new Map<string, number | null>()

/** La limite de l'agent : sa fenêtre de compaction, à défaut celle de son modèle, si l'application la donne. */
const windowOf = async ($: EngineInterface, id: string) => {
  if (id === LEAD) {
    return leadWindow($)
  }

  const info = (await $.agent.list()).find(i => i.id === id)
  const size = info?.contextWindowSize

  if (!info?.type || !size) {
    return size
  }

  const wanted = launched.has(id) ? launched.get(id) : picked.windows[info.type]

  return Math.min(wanted ??(await compactionOf($, info.type)) ?? size, size)
}

export const register: Register = on => {
  steady(on, PANE)
  on('session.start', async ($, e, next) => {
    // Sans attendre : une panne du store laisse l'anglais, sans rien retenir.
    void loadLang($)
      .catch(() => undefined)
      .then(async () => registerCommands($, await langNow($)))
    void loadColors($).catch(() => undefined)
    await loadPrefs($).catch(() => undefined)
    watchUpdates($)
    startSend = args => sendToSkill($, args)
    startDrain = () => void drain($)

    $.clock.every(POLL_MS, () => {
      void sync($).catch(() => undefined)
    })

    return next(e)
  })

  // /clear et /resume vident l'état de la session sans relancer `session.start` : la langue et les couleurs sont relues.
  on('classic.SessionStart', async ($, e, next) => {
    if (e.source === 'clear' || e.source === 'resume') {
      // Sans attendre, comme au démarrage.
      void loadLang($).catch(() => undefined)
      void loadColors($).catch(() => undefined)
    }

    return next(e)
  })

  // /clear et /resume changent de conversation : l'équipe repart de zéro.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear' || e.reason === 'resume') {
      misses.clear()
      compactions.clear()
      launched.clear()
      forgetSlots()
      lead.isOn = false
      push($, null)
    }

    return next(e)
  })

  // ---------- les commandes et l'ouverture du panneau ----------

  // Le skill ouvre le panneau, qu'il soit tapé (/equipe) ou chargé par Claude, sans rien retenir.
  const isSkill = (name: string) => /^(equipe:)?equipe$/.test(name)
  const isStyleRequest = (args: string) => /^\s*style\s/i.test(args) && isStyleValue(args.trim().slice(5).trim())
  // Arrêter le mode, gérer l'équipe ou la langue : pas besoin du panneau.
  const isQuiet = (args: string | undefined) => /^\s*(off|stop|arr[eê]te|add|ajoute|lang|color)(\s|$)/i.test(args ?? '') || isStyleRequest(args ?? '')

  // Les membres que l'application propose au modèle : de quoi les colorer avant leur premier lancement.
  on('agent.offer', async ($, e, next) => {
    if (isMember(e.agent)) {
      void update($, announced, list => (list.includes(e.agent) ? list : [...list, e.agent])).catch(() => undefined)
    }

    return next(e)
  })

  on('command.run', { command: 'equipe-update' }, async ($, e) => answerUpdate($, (e.args ?? '').trim().toLowerCase() || undefined))

  on('command.run', { command: 'equipe-color' }, async($, e) => answerColor($, (e.args ?? '').trim().split(/\s+/).filter(Boolean)))

  on('command.run', { command: 'equipe-lang' }, async ($, e) => answerLang($, (e.args ?? '').trim().toLowerCase() || undefined))

  on('command.run', { command: 'equipe-panel' }, async $ => answerPanel($))

  on('command.run', { command: 'equipe-add' }, async ($, e) => {
    const member = (e.args ?? '').trim()

    if (member === '') {
      return { text: LOCALES[await langNow($)].addHelp }
    }

    send($, `add ${member}`)

    return {}
  })

  on('command.run', { command: 'equipe-style' }, async ($, e) => {
    const value = (e.args ?? '').trim()

    if (value === '') {
      return answerStyle($)
    }

    if (!isStyleValue(value)) {
      return { text: LOCALES[await langNow($)].styleHelp }
    }

    send($, `style ${value}`)

    return {}
  })

  on('command.run', { command: 'equipe-off' }, async $ => {
    send($, 'off')

    return {}
  })

  // Pendant la frappe : les mots de `/equipe`, puis les langues. Rien ailleurs.
  on('prompt.autocomplete', async ($, e, next) => {
    const result = await next(e)
    const found = /^\/(?:equipe:)?equipe\s+(?:(lang|update|maj)\s+)?$/.exec(e.text.slice(0, e.start))

    if (!found) {
      return result
    }

    const { commands } = LOCALES[await langNow($)]
    const typed = e.token.toLowerCase()
    const rows = found[1]
      ? (found[1] === 'lang' ? ['en', 'fr'] : ['install', 'on', 'off']).map(word => ({ text: word }))
      : (['add', 'lang', 'panel', 'off', 'color', 'style', 'update'] as const).map(word => ({
          // Un espace après les mots qui attendent une suite.
          text: word === 'panel' || word === 'off' ? word : `${word} `,
          label: word,
          description: commands[word].description,
        }))
    const mine = rows.filter(r => r.text.startsWith(typed) && r.text.trim() !== typed)

    return { ...result, suggestions: [...result.suggestions, ...mine] }
  })

  on('command.run', async ($, e, next) => {
    if (!isSkill(e.command)) {
      return next(e)
    }

    const [first = '', ...rest] = (e.args ?? '').trim().split(/\s+/)
    const word = first.toLowerCase()

    // `lang` et `panel` sont répondus ici, sans `next` : aucun appel au modèle, et le mode reste tel quel.
    if (word === 'lang' && rest.length <= 1) {
      return answerLang($, rest[0]?.toLowerCase())
    }

    if ((word === 'panel' || word === 'panneau') && rest.length === 0) {
      return answerPanel($)
    }

    const asked = rest[0]?.toLowerCase()

    // « update the README » reste une tâche.
    if ((word === 'update' || word === 'maj') && rest.length <= 1 && (asked === undefined || UPDATE_WORDS.includes(asked))) {
      return answerUpdate($, asked)
    }

    if (word === 'color' && isColorCommand(rest)) {
      return answerColor($, rest)
    }

    if (word === 'style' && rest.length === 0) {
      return answerStyle($)
    }

    if (!isQuiet(e.args)) {
      void showSettings($, false)
      showPane($)
    }

    return next(e)
  })

  // ---------- la consigne donnée par le lead ----------

  // Le texte du skill n'arrive que lorsque le mode est demandé : le réglage l'accompagne, sans toucher au fichier.
  on('skill.prompt', async ($, e, next) => {
    const result = await next(e)

    if (!isSkill(e.skill)) {
      return result
    }

    const asked = /^Request received:[ \t]*(\S*)/m.exec(result.text)?.[1]?.toLowerCase() ?? ''

    if (/^(off|stop|arr[eê]te)$/.test(asked)) {
      lead.isOn = false

      return result
    }

    // Régler le dossier de style ne change rien au mode.
    if (isStyleRequest(/^Request received:[ \t]*(.*)$/m.exec(result.text)?.[1] ?? '')) {
      return result
    }

    // « add » ajoute un membre ou commence une tâche, seul le lead le sait : la consigne part dans les deux cas, sans effet sur un ajout.
    lead.isOn = true
    lead.told = picked.brief

    return lead.told === 'full' ? result : { ...result, text: `${result.text}\n\n${BRIEF_NOTES[lead.told]}` }
  })

  // Changé en cours de mode : le lead l'apprend avec le message suivant, sans rien d'ajouté à l'écran.
  on('prompt.submit', async (_$, e, next) => {
    const { brief } = picked

    // Une commande passe telle quelle : `/equipe` porte déjà le réglage.
    if (!lead.isOn || e.command !== undefined || lead.told === brief) {
      return next(e)
    }

    lead.told = brief

    return next({ ...e, context: [...(e.context ?? []), BRIEF_NOTES[brief]] })
  })

  // ---------- suivre les agents ----------

  on('turn.start', async ($, e, next) => {
    const id = e.agentId ?? LEAD

    push($, (t, now) => begin(t, id, now, e.text))

    if (id === LEAD) {
      void $.session.model().then(
        model => push($, t => patchKnown(t, LEAD, a => ({ ...a, model: model ?? a.model }))),
        () => undefined,
      )
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const id = e.agentId ?? LEAD
    const status: Status = e.reason === 'answer' ? 'done' : e.reason === 'aborted' ? 'stopped' : 'failed'

    releaseAgent(id)
    push($, (t, now, note) => {
      const known = t.agents.find(a => a.id === id)

      if (!known) {
        return t
      }

      const waiting = e.reason === 'answer' ? suspend(t, id, now) : null

      if (waiting !== null) {
        return waiting
      }

      // Un agent déjà terminé par un relevé a son événement ; la fin normale du lead n'en est pas un.
      if (isActive(known) && (id !== LEAD || status !== 'done')) {
        note({ at: now, id, ...tag(known), kind: status === 'done' ? 'done' : status === 'failed' ? 'failed' : 'stopped', text: known.task })
      }

      return finish(t, id, now, status, e.answer)
    })

    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    let input = e
    let slot: Slot | undefined
    const isTeam = isTeamType(e.subagentType)
    const { parallel, report, windows } = picked

    // Une reprise n'est pas refusée : elle peut réveiller un agent qui attend les siens.
    if (isTeam && !e.resume && parallel > 0) {
      const asked = { type: e.subagentType, description: e.description, parentId: e.parentAgentId }
      const got = await admit($, parallel, asked, await timeNow($))

      if (got.slot === undefined) {
        return { deny: limitDeny(parallel, got.running) }
      }

      slot = got.slot
    }

    // Les rôles qui écrivent reçoivent le dossier de style, s'il est réglé.
    if (/^equipe:(writer|ghostwriter)$/.test(e.subagentType)) {
      try {
        const folder = await $.env.get('EQUIPE_STYLE')

        if (folder?.trim()) {
          input = { ...e, prompt: `${e.prompt}\n\n${STYLE_NOTE}${folder}` }
        }
      } catch {
        // Sans dossier, l'agent part quand même.
      }
    }

    const note = REPORT_NOTES[report]

    if (isTeam && !e.resume && note !== null) {
      input = { ...input, prompt: `${input.prompt}\n\n${note}` }
    }

    let id: string | undefined
    let started: Awaited<ReturnType<typeof next>>

    try {
      started = await next(input)
      id = started.deny === undefined ? started.agentId : undefined
    } finally {
      // Sans agent, la place est rendue ; avec, elle le suit jusqu'à ce que la liste le montre.
      if (id === undefined) {
        release(slot)
      } else if (slot) {
        slot.id = id
      }
    }

    if (id !== undefined) {
      const name = e.subagentType

      if (!e.resume) {
        launched.set(id, windows[name] ?? null)
      }

      push($, (t, now, note) => {
        const parent = t.agents.find(a => a.id === (e.parentAgentId ?? LEAD))
        // Un membre garde sa couleur ; un nouveau venu évite celles des membres présents.
        const color = isMember(name)
          ? (t.agents.find(a => a.name === name && a.color)?.color ?? memberColor(name, t.agents.flatMap(a => a.color ?? [])))
          : undefined

        note({
          at: now,
          id,
          name,
          ...(color !== undefined && { color }),
          kind: 'spawn',
          text: e.description,
          by: nameOf(t, e.parentAgentId ?? LEAD),
          ...(parent?.color !== undefined && { byColor: parent.color }),
        })

        return patch(t, id, now, a => ({
          ...a,
          name,
          ...(color !== undefined && { color }),
          parentId: e.parentAgentId ?? LEAD,
          model: started.model ?? a.model,
          task: e.description,
        }))
      })
    }

    return started
  })

  // La réponse du modèle passe telle quelle : on n'en lit que le type des morceaux et un court extrait de la pensée, gardé en mémoire de session seulement.
  on('turn.step', async function* ($, e, next) {
    const id = e.agentId ?? LEAD
    const effort = typeof e.effort === 'string' ? e.effort : null
    const write = (fields: Partial<Agent>) => push($, (t, now) => patchKnown(t, id, a => ({ ...a, ...fields, lastAt: now })))
    let phase: Phase | null = null
    let thought: { step: string; block: number; heard: Heard; sent: string; sentAt: number } | null = null

    const send = () => {
      if (!thought) {
        return
      }

      const { step, heard, sent } = thought
      const text = excerpt(heard)

      if (text !== '' && text !== sent) {
        thought.sent = text
        thought.sentAt = Date.now()
        push($, (t, now) => think(t, id, now, step, text))
      }
    }

    const endThought = () => {
      if (thought) {
        send()
        thought = null
        push($, (t, now) => endThink(t, id, now))
      }
    }

    // Un agent donné pour fini qui envoie une requête repart.
    push($, (t, now) => patchKnown(revive(t, id, now), id, a => ({ ...a, phase: null, effort, lastAt: now })))

    const stream = next(e)
    let isRead = false

    try {
      for (;;) {
        const item = await stream.next()

        if (item.done) {
          isRead = true
          const usage = item.value?.usage

          if (usage) {
            const tokens = usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens + usage.output_tokens

            push($, (t, now) => flowed(t, id, now, usage))
            // La limite de l'agent se lit à côté : ni la réponse ni les tokens n'en dépendent.
            void windowOf($, id).then(
              window => push($, t => patchKnown(t, id, a => ({ ...a, context: tokens > 0 && window ? { tokens, window } : null }))),
              () => undefined,
            )
          }

          return item.value
        }

        const seen = PHASES[item.value.kind]

        if (seen && seen !== phase) {
          if (phase === 'thinking') {
            endThought()
          }

          phase = seen
          write({ phase })
        }

        if (item.value.kind === 'thinking' && item.value.text) {
          if (thought && thought.block !== item.value.index) {
            endThought()
          }

          thought ??= { step: `think:${++thoughts}`, block: item.value.index, heard: { line: '', last: '' }, sent: '', sentAt: 0 }
          thought.heard = hear(thought.heard, item.value.text)

          // Sans minuterie ni attente : le flux n'est jamais retardé.
          if (Date.now() - thought.sentAt >= THINK_MS) {
            send()
          }
        }

        yield item.value
      }
    } finally {
      // Lecture abandonnée en route : on referme aussi le flux du dessous.
      if (!isRead) {
        void stream.return(undefined as never).catch(() => undefined)
      }

      endThought()
      write({ phase: null })
    }
  })

  on('tool.call', async ($, e, next) => {
    const id = e.agentId ?? LEAD
    const input = e as unknown as Record<string, unknown>
    const what = describeCall(e.tool, input)

    if (e.tool === 'Skill' && isSkill(e.skill) && !isQuiet(e.args)) {
      showPane($)
    }

    push($, (t, now) => callStarts(t, id, now, { id: e.tool_use_id, what, since: now, isAgent: e.tool === 'Agent' }))

    // Pendant qu'il attend l'agent qu'il lance, il ne compte pas dans la limite.
    if (e.tool === 'Agent') {
      delegation(id, 1)
    }

    try {
      const ran = await next(e)
      const isFailed = ran.deny !== undefined || ran.isError === true

      push($, (t, now, note) => {
        if (isFailed && t.agents.some(a => a.id === id)) {
          note({ at: now, id, ...tag(t.agents.find(a => a.id === id)), kind: 'error', text: '', call: what })
        }

        return callOutcome(t, id, { tool: e.tool, what, input, isFailed, result: ran.result })
      })

      return ran
    } finally {
      push($, (t, now) => callEnds(t, id, now, e.tool_use_id))

      if (e.tool === 'Agent') {
        delegation(id, -1)
      }
    }
  })

  // ---------- à droite du pied du prompt ----------
  // ⁂ ouvre le panneau, toujours là. La zone est commune à tous les mods : ce que dessinent les autres reste, par next(e).

  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const beneath = await next(e)
    const { Box, Button } = $.ui.resolve(e)

    return (
      <Box flexDirection="row" columnGap={1}>
        {beneath}
        <Button
          key="footer-team"
          plain
          onPress={async () => {
            await openPane($)
          }}
        >
          ⁂
        </Button>
      </Box>
    )
  })

  // ---------- le panneau ----------

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const stored = await read($, team)
    const chosen = await read($, palette)
    /** La couleur choisie l'emporte sur tout. */
    const paint = <T extends { name: string }>(x: T): T => (chosen[x.name] === undefined ? x : { ...x, color: chosen[x.name] })
    const now = await timeNow($)
    // Tant que son nom n'est pas arrivé, un agent ne montre qu'une carte « Agent » et sa consigne brute.
    const t = { ...stored, agents: stored.agents.filter(a => !isUnnamed(a, now)).map(paint) }
    const logged = await read($, journal)
    const since = await read($, logSince)
    const events = since > 0 ? logged.filter(l => l.at > since) : logged
    const masked = logged.length - events.length
    // Sans Client, le journal est dessiné dans le panneau : pages plus courtes pour tenir sa limite.
    const isCrowded = t.agents.filter(isActive).length > CROWD
    const perPage = !isCrowded && (e.surface === 'desktop' || e.surface === 'terminal') ? PAGE : PAGE / 2
    const pages = Math.max(1, Math.ceil(events.length / perPage))
    const current = Math.min(await read($, page), pages - 1)
    const lang = await read($, language)
    const tx = LOCALES[lang]
    const { Box, Button, Text } = $.ui.resolve(e)
    const ended = t.agents.filter(a => a.id !== LEAD && !isActive(a)).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
    const hidden = new Set(ended.slice(KEPT).map(a => a.id))
    // Les agents balayés gardent leur place parmi les terminés : le balai n'en fait pas remonter de plus anciens.
    const listed = t.agents.filter(a => !a.isSwept)
    const older = listed.filter(a => hidden.has(a.id)).length
    const rows = visibleRows({ ...t, agents: listed.filter(a => !hidden.has(a.id)) }, now)
    const models = shares(t.spent)
    const working = t.agents.filter(a => a.id !== LEAD && a.status === 'running').length

    /** Le nom des agents que celui-ci attend, s'il ne fait rien d'autre. */
    const waitsFor = (a: Agent) => {
      const children = activeChildren(t.agents, a.id)
      const isIdle = a.status === 'waiting' || isDelegating(a.active)

      return children.length > 0 && isIdle ? children.map(c => displayName(lang, c.name)).join(', ') : null
    }

    const view = async (a: Agent) => {
      const shown = await $.ui.view(a.id === LEAD ? {} : { agentId: a.id })

      if (shown.deny !== undefined) {
        $.ui.toast(tx.unavailable(displayName(lang, a.name)))
      }
    }

    const fresh = freshControls(await read($, presses), key => update($, presses, p => countPress(p, key)))

    const fold = (a: Agent, value: boolean) => {
      forgetCurve(a.id)
      push($, s => setOpen(s, a.id, value))
    }

    const isDesktop = e.surface === 'desktop'
    /** Largeur de chaque bouton à icône, réservée même absent : rien ne bouge. */
    const slot = isDesktop ? 3 : 2
    /** Le retrait d'une ligne hors carte, celui du cadre et de sa marge : les boutons tombent au même endroit. */
    const inset = e.surface === 'terminal' ? 2 : 1
    const room = 2 * slot + 1
    /** Sur une carte, le temps finit contre cette place : au bureau une case de plus le détache du balai. */
    const cardRoom = isDesktop ? room + 1 : room

    /**
     * Au bureau une icône, en foule un caractère. Le bouton entoure une boîte : le bureau n'y met alors pas de cadre,
     * et la ligne garde la hauteur d'un texte. Ailleurs, le caractère seul. `label` est lu par les lecteurs d'écran.
     */
    const iconButton = (key: string, label: string, source: string, character: string, onPress: () => unknown) => {
      const control = fresh.button(key, onPress)

      if (e.surface !== 'desktop') {
        return (
          <Button {...control} plain dimColor label={label}>
            <Text>{character}</Text>
          </Button>
        )
      }

      // En foule, au plus court : des espaces élargissent la zone à cliquer, la limite de taille du panneau passe avant.
      if (isCrowded) {
        return (
          <Button {...control} plain dimColor label={label}>
            <Box>
              <Text>{` ${character} `}</Text>
            </Box>
          </Button>
        )
      }

      const { Svg } = $.ui.resolve(e)

      return (
        <Button {...control} plain label={label}>
          <Box width={slot} justifyContent="center">
            <Svg source={source} alt={label} width={14} height={14} />
          </Box>
        </Button>
      )
    }

    /** « Tout replier ». Au bureau autour d'une boîte, pour la même raison. */
    const foldEvery = () => (
      <Button {...fresh.button('fold-all', () => push($, s => foldAll(s, now)))} plain dimColor label={tx.foldAll}>
        {isDesktop ? (
          <Box>
            <Text dimColor>{tx.foldAll}</Text>
          </Box>
        ) : (
          tx.foldAll
        )}
      </Button>
    )

    /** Balai (terminés seulement) puis chevron, au même endroit sur une ligne repliée et sur une carte. */
    const controls = ({ agent: a, isOpen, below }: Row, isOver = false) => {
      const name = displayName(lang, a.name)

      // Une seule boîte, calée à droite : la place du balai reste, et le chevron ne bouge pas.
      // Sur une carte elle est posée par-dessus la première ligne, qui lui laisse la place.
      const hasBroom = a.id !== LEAD && !isActive(a)
      const place = isOver ? { position: 'absolute' as const, top: 0, right: 0 } : { width: room, flexShrink: 0, justifyContent: 'flex-end' as const }

      return (
        <Box {...place} flexDirection="row" columnGap={hasBroom ? 1 : undefined}>
          {hasBroom && iconButton(`sweep-${a.id}`, tx.sweep(name), BROOM, '⌫', () => push($, s => sweep(s, [a.id, ...below])))}
          {iconButton(`fold-${a.id}`, `${isOpen ? tx.collapse : tx.expand} ${name}`, isOpen ? CHEVRON_UP : CHEVRON_DOWN, isOpen ? '⌃' : '⌄', () => fold(a, !isOpen))}
        </Box>
      )
    }

    /** Un agent replié tient sur une ligne, cliquable en entier hors de ses boutons. */
    const line = (row: Row) => {
      const { agent: a, hidden: below } = row
      const s = STATUS[a.status]
      const tokens = tokensOf(a) || null
      const lasted = tx.duration((a.endedAt ?? now) - a.startedAt)
      const figures = [tokens === null ? null : tx.count(tokens), lasted].filter(Boolean).join(' · ')
      const extra = below > 0 ? ` +${below}` : ''
      const name = displayName(lang, a.name)
      const task = a.task.replace(/\s+/g, ' ').slice(0, (isCrowded ? LINE_TEXT - 35 : LINE_TEXT) - name.length)
      // Avec beaucoup d'agents, le libellé (celui du téléphone et de VS Code) se passe de la tâche et des chiffres.
      const label = [`${s.icon} ${name}${extra}`, ...(isCrowded ? [] : [task, tokens === null ? null : tx.tokens(tx.count(tokens)), lasted])]
        .filter(Boolean)
        .join(' · ')

      const whole = (content: any) => (
        <Box flexDirection="row" alignItems="center" columnGap={1} paddingX={inset}>
          {/* En colonne, le bouton est étiré sur la largeur au lieu de se réduire à son texte. */}
          <Box flexDirection="column" alignItems="stretch" flexGrow={1} flexShrink={1} minWidth={0}>
            <Button {...fresh.button(`line-${a.id}`, () => fold(a, true))} plain label={label}>
              {content}
            </Button>
          </Box>
          {controls(row)}
        </Box>
      )

      // Avec beaucoup d'agents, un seul texte, les chiffres avant la tâche pour que la troncature les épargne.
      if (isCrowded) {
        const text = (
          <Text wrap="truncate-end">
            <Text color={s.color}>{s.icon}</Text> <Text color={colorOf(a.name, a.color)}>{name}</Text>
            <Text dimColor>
              {extra} {figures} {task}
            </Text>
          </Text>
        )

        // En foule, un agent sans balai tient dans un seul bouton, sans chevron dessiné : la limite de taille du panneau passe avant.
        if (a.id !== LEAD && !isActive(a)) {
          return whole(text)
        }

        return (
          <Box paddingX={inset}>
            <Button {...fresh.button(`fold-${a.id}`, () => fold(a, true))} plain label={label}>
              {text}
            </Button>
          </Box>
        )
      }

      return whole(
        <Box flexDirection="row" justifyContent="space-between" columnGap={2} width="100%" flexGrow={1} minWidth={0}>
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Text wrap="truncate-end">
              <Text color={s.color}>{s.icon}</Text> <Text color={colorOf(a.name, a.color)}>{name}</Text>
              <Text dimColor>
                {extra} {task}
              </Text>
            </Text>
          </Box>
          <Box flexShrink={0}>
            <Text dimColor tabular>
              {figures}
            </Text>
          </Box>
        </Box>,
      )
    }

    const body = (row: Row) => {
      const a = row.agent
      const model = modelName(a.model)

      if (e.surface === 'desktop' || e.surface === 'terminal') {
        const { Client } = $.ui.resolve(e)

        const hasBars = e.surface === 'terminal'
        // La carte ne reçoit que ce qu'elle dessine : le panneau a une taille limitée.
        // La tâche tient sur deux lignes : avec beaucoup d'agents, un peu moins suffit.
        const task = isCrowded ? a.task.slice(0, CARD_TASK) : a.task
        // En foule, la bulle n'a que l'étape en cours.
        const steps = isCrowded ? [] : a.steps
        // Ce que la carte ne lit jamais ne part pas.
        const { flow, spans, files, parentId, ...drawn } = a
        const agent = { ...drawn, task,steps, active: a.active.slice(-1), recent: hasBars ? a.recent : [], failures: a.failures.filter(f => f.count >= 2).slice(-1) }

        return (
          <Box flexDirection="column" position="relative">
            <Client key={`card-${a.id}`} module="./card.tsx" width="100%" props={{ lang, agent, model, waitsFor: waitsFor(a), hasBars, room: cardRoom }} />
            {controls(row, true)}
          </Box>
        )
      }

      // Sans Client (téléphone, VS Code), les mêmes faits, sans mouvement ni chronomètre.
      const s = STATUS[a.status]
      const steps = isCrowded ? [] : a.steps
      const done = steps.map((step, i) => ({ text: stepText(lang, step), time: '', isCurrent: isActive(a) && step.until === null && i === steps.length - 1 }))

      return (
        <Box flexDirection="column" position="relative">
          <Box paddingRight={cardRoom}>
            <Text>
              <Text color={s.color}>{s.icon}</Text> <Text color={colorOf(a.name, a.color)}>{displayName(lang, a.name)}</Text>
              <Text dimColor> {model}</Text>
              {effortBars({ Box, Text }, a)}
              <Text dimColor>
                {' '}
                · {tx.status[a.status]}
                {a.endedAt !== null && ` · ${tx.duration(a.endedAt - a.startedAt)}`}
              </Text>
            </Text>
          </Box>
          <Text>{a.task}</Text>
          {done.length > 0 && bubble({ Box, Text }, done, false)}
          {facts({ Box, Text }, a, lang)}
          {isMeasured(a) && figures({ Box, Text }, a, lang)}
          {controls(row, true)}
        </Box>
      )
    }

    let svgLeft = isCrowded ? SVG_MAX / 2 : SVG_MAX

    /** La courbe d'activité, sur toute la largeur ; seul le bureau l'a, avec Svg. Elle reste en attente : la carte garde sa hauteur. */
    const curve = (a: Agent) => {
      if (!isActive(a) || e.surface !== 'desktop') {
        return null
      }

      const { Svg } = $.ui.resolve(e)
      // Beaucoup de courbes à la fois : un point par seconde, pour la limite de taille du panneau.
      const step = t.agents.filter(isActive).length > 3 ? 1000 : 500
      const keep = (every: number) => keptCurve(a.id, a, now, colorOf(a.name, a.color), every, lang, isMeasured(a))
      let kept = keep(step)

      // Une image gardée d'avant la foule peut être trop longue : la redessiner plutôt que la retirer.
      if (kept.source.length > svgLeft) {
        forgetCurve(a.id)
        kept = keep(1000)
      }

      if (kept.source.length > svgLeft) {
        // Une image qui reviendrait plus tard reculerait : la suivante sera neuve.
        forgetCurve(a.id)

        return null
      }

      svgLeft -= kept.source.length
      curvesDue = Math.min(curvesDue, kept.until)

      return <Svg source={kept.source} alt={kept.alt} height={48} />
    }

    /** La part de la limite de l'agent occupée par la dernière requête, et les deux nombres en dessous. */
    const context = (a: Agent) => {
      if (!a.context) {
        return null
      }

      const percent = Math.min(100, Math.round((a.context.tokens * 100) / a.context.window))
      const height = e.surface === 'terminal' ? 1 : 0.3
      // Un million rond s'écrit « 1M », pas « 1.0M ».
      const size = (n: number) => tx.count(n).replace(/[.,]0(?=\s?M)/, '')

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" alignItems="center" columnGap={1}>
            <Text dimColor size="caption">
              {tx.context}
            </Text>
            <Box flexDirection="row" flexGrow={1} height={height} backgroundColor="promptBorder">
              <Box width={`${percent}%`} height={height} backgroundColor={percent >= 80 ? 'warning' : colorOf(a.name, a.color)} />
            </Box>
            <Text dimColor tabular size="caption">
              {tx.percent(percent)}
            </Text>
          </Box>
          <Box flexDirection="row" justifyContent="center">
            <Text dimColor tabular size="caption">
              {tx.contextSize(size(a.context.tokens), size(a.context.window))}
            </Text>
          </Box>
        </Box>
      )
    }

    /** La ligne du bas : ce qui a changé à gauche, la conversation à droite. */
    const footer = (a: Agent) => {
      let voir = (
        <Button {...fresh.button(`view-${a.id}`, () => view(a))} plain dimColor>
          {tx.view}
        </Button>
      )

      if (e.surface === 'desktop' && !isCrowded) {
        const { Svg } = $.ui.resolve(e)

        voir = (
          <Button {...fresh.button(`view-${a.id}`, () => view(a))} plain label={tx.view}>
            <Box flexDirection="row" alignItems="center" columnGap={0.5}>
              <Svg source={GLASSES} alt={tx.glassesAlt} width={14} height={14} />
              <Text dimColor>{tx.view}</Text>
            </Box>
          </Button>
        )
      }

      return (
        <Box flexDirection="row" justifyContent={a.files.length > 0 ? 'space-between' : 'flex-end'} columnGap={2}>
          {a.files.length > 0 && (
            <Box flexDirection="row" columnGap={1}>
              <Text dimColor tabular>
                {tx.files(a.files.length)}
              </Text>
              {a.added > 0 && (
                <Text color="success" tabular>
                  +{a.added}
                </Text>
              )}
              {a.removed > 0 && (
                <Text color="error" tabular>
                  −{a.removed}
                </Text>
              )}
            </Box>
          )}
          {voir}
        </Box>
      )
    }

    const link = (a: Agent) => {
      if (a.id === LEAD || (e.surface !== 'desktop' && e.surface !== 'terminal')) {
        return null
      }

      const { Client } = $.ui.resolve(e)
      const parent = displayName(lang, t.agents.some(p => p.id === a.parentId) ? nameOf(t, a.parentId ?? LEAD) : LEAD)

      return (
        <Client
          key={`link-${a.id}`}
          module="./link.tsx"
          width="100%"
          height={1}
          props={{ color: colorOf(a.name, a.color), label: tx.delegatedBy(parent), sentAt: a.startedAt, returnedAt: a.status === 'done' ? a.endedAt : null }}
        />
      )
    }

    const frieze = () => {
      tracksDue = Infinity
      const data = timeline(listed, now)

      if (data === null || (e.surface !== 'desktop' && e.surface !== 'terminal')) {
        return null
      }

      const { Client } = $.ui.resolve(e)
      const { from, end } = data
      const header = <Client key="timeline" module="./timeline.tsx" width="100%" props={{ lang, from, end, rows: e.surface === 'terminal' ? data.rows.map(({ id: _, ...row }) => row) : [] }} />

      if (e.surface !== 'desktop') {
        return header
      }

      // Au bureau, une piste est une image : ses bords tombent juste et avancent sans redessin.
      const { Svg } = $.ui.resolve(e)

      return (
        <Box flexDirection="column" width="100%">
          {header}
          {data.rows.map(row => {
            const name = displayName(lang, row.name)
            const track = keptTrack(row.id, row.spans, from, now, end, colorOf(row.name, row.color), tx.trackAlt(name))

            tracksDue = Math.min(tracksDue, track.until)
            svgLeft -= track.source.length

            return (
              <Box key={`track-${row.id}`} flexDirection="row" columnGap={1} height={1} alignItems="center">
                <Box width={NAME_WIDTH} flexShrink={0}>
                  <Text color={colorOf(row.name, row.color)} wrap="truncate-end">
                    {name}
                  </Text>
                </Box>
                <Box flexDirection="column" flexGrow={1} minWidth={0}>
                  <Svg source={track.source} alt={tx.trackAlt(name)} height={10} />
                </Box>
              </Box>
            )
          })}
        </Box>
      )
    }

    // La page 0 est la plus récente et suit les nouveaux événements.
    const last = events.length - current * perPage
    const entries = events.slice(Math.max(0, last - perPage), last).reverse()

    const lines = () => {
      // L'identifiant de l'agent ne sert qu'à regrouper.
      const shown = entries.map(({ id: _, ...entry }) => entry)

      if (e.surface !== 'desktop' && e.surface !== 'terminal') {
        return columns({ Box, Text }, shown, lang, chosen)
      }

      const { Client } = $.ui.resolve(e)

      return <Client key="journal" module="./journal.tsx" width="100%" props={{ lang, entries: shown, chosen }} />
    }

    /** Cacher les événements jusqu'à maintenant, ou les remontrer : le journal reste entier. */
    const hideLog = async (from: number) => {
      await update($, logSince, () => from)
      await update($, page, () => 0)
    }

    const pager = () => {
      const go = (to: number) => update($, page, () => to)

      return (
        <Box flexDirection="row" columnGap={2}>
          {current < pages - 1 && (
            <Button {...fresh.button('older', () => go(current + 1))} plain dimColor>
              {tx.older}
            </Button>
          )}
          <Text dimColor tabular>
            {tx.range(current * perPage + 1, current * perPage + entries.length, events.length)}
          </Text>
          {current > 0 && (
            <Button {...fresh.button('newer', () => go(current - 1))} plain dimColor>
              {tx.newer}
            </Button>
          )}
        </Box>
      )
    }

    // La section prend tout le panneau : le reste revient à sa fermeture.
    if (await read($, settings)) {
      // Les courbes quittent l'écran : gardées, elles reculeraient à leur retour.
      keepCurves(new Set())
      curvesDue = Infinity

      const elements = $.ui.resolve(e) as { Select: any; Svg?: any }
      const roles = Object.keys(ROLE_COLOR)
      const members = knownMembers(await read($, announced), t, chosen)
      const names = [...roles, ...members.slice(0, MEMBERS_MAX)].filter(isTeamType)
      const sheets = Object.fromEntries(await Promise.all(names.map(async name => [name, await compactionOf($, name)] as const)))

      await read($, prefs)

      return settingsSection(
        { Box, Button, Text, Select: elements.Select, ...(e.surface !== 'terminal' && { Svg: elements.Svg }) },
        {
          fresh,
          lang,
          surface: e.surface,
          columns: e.props.bodyColumns,
          roles,
          members,
          chosen,
          grid: await read($, grid),
          prefs: picked,
          sheets,
          choose: async (name, color) => {
            await update($, grid, () => null)
            await chooseColor($, name, color)
          },
          openGrid: name => update($, grid, () => name),
          reset: () => changeColors($, () => ({})),
          chooseWindow: (type, size) => chooseWindow($, type, size),
          chooseReport: value => choosePref($, 'report', value),
          chooseBrief: value => choosePref($, 'brief', value),
          chooseParallel: async value => {
            if (isParallel(value)) {
              await choosePref($, 'parallel', value)
            }
          },
          chooseLang: to => setLang($, to),
          close: () => showSettings($, false),
        },
      )
    }

    const open = async () => {
      await showSettings($, true)
    }
    let settingsText: any = tx.settings

    // En foule, le texte seul : la limite de taille du panneau passe avant l'icône.
    if (e.surface === 'desktop' && !isCrowded) {
      const { Svg } = $.ui.resolve(e)

      settingsText = (
        <Box flexDirection="row" alignItems="center" columnGap={1}>
          <Svg source={SETTINGS} alt={tx.settings} width={14} height={14} />
          <Text>{tx.settings}</Text>
        </Box>
      )
    }

    // Dans une rangée : un bouton à cadre ne s'étire pas sur toute la largeur.
    const openSettings = (
      <Box flexDirection="row">
        <Button {...fresh.button('settings-open', open)} label={tx.settings}>
          {settingsText}
        </Button>
      </Box>
    )

    const updates = updateLine(
      { Box, Button, Text },
      {
        lang,
        // À la minute : la ligne ne change pas d'un dessin à l'autre.
        now: Math.floor(now / 60_000) * 60_000,
        found: await read($, newVersion),
        seen: await read($, lastCheck),
        progress: await read($, installState),
        ...isBusy(),
        fresh,
        // Sans attendre : la recherche peut durer, le bouton non.
        check: async () => {
          $.clock.after(0, () => void checkUpdates($, true))
        },
        install: version => startInstall($, version),
        copy: async (text, surface) => {
          const copied = await $.ui.copy({ text, surface: surface as typeof e.surface })

          $.ui.toast(copied.isCopied ? tx.update.copied : tx.update.copyFailed(text))
        },
      },
    )

    if (t.agents.length === 0) {
      return (
        <Box flexDirection="column" rowGap={1}>
          <Text>{tx.noAgent}</Text>
          <Text dimColor>{tx.noAgentHint}</Text>
          {openSettings}
          {updates}
        </Box>
      )
    }

    curvesDue = Infinity
    // Une carte repliée d'elle-même : sa courbe sera neuve à son retour.
    rows.filter(row => !row.isOpen).forEach(row => forgetCurve(row.agent.id))

    return (
      <Box flexDirection="column" rowGap={1}>
        <Box flexDirection="column">
          {/* Une seule ligne, avec ou sans le bouton : sa disparition ne décale rien. */}
          <Box flexDirection="row" justifyContent="space-between" columnGap={2} paddingRight={inset}>
            <Box flexShrink={1} minWidth={0}>
              <Text dimColor wrap="truncate-end">
                {tx.working(working)}
                {ended.length > 0 && ` · ${tx.finished(ended.length)}`}
              </Text>
            </Box>
            {rows.some(row => row.isOpen) && <Box flexShrink={0}>{foldEvery()}</Box>}
          </Box>
          {models.length > 0 && (
            <Box flexDirection="row" width="100%" height={e.surface === 'terminal' ? 1 : 0.3}>
              {models.map(m => (
                <Box key={`share-${m.name}`} width={`${m.percent}%`} height={e.surface === 'terminal' ? 1 : 0.3} backgroundColor={modelColor(m.name, chosen)} />
              ))}
            </Box>
          )}
          {models.length > 0 && (
            <Box flexDirection="row" flexWrap="wrap" columnGap={3}>
              {models.map(m => (
                <Text tabular>
                  <Text color={modelColor(m.name, chosen)}>{m.name === OTHER ? tx.otherModel : m.name}</Text> {tx.count(m.tokens)}
                </Text>
              ))}
            </Box>
          )}
        </Box>
        {frieze()}
        <Box flexDirection="column">
          {rows.map((row, i) => {
            const { agent, depth } = row
            // Les lignes repliées qui se suivent restent serrées ; le reste respire.
            const isSpaced = i > 0 && (row.isOpen || rows[i - 1]?.isOpen === true)

            return (
              <Box key={`row-${agent.id}`} flexDirection="column" marginLeft={Math.min(depth, 3) * 2 || undefined} marginTop={isSpaced ? 1 : undefined}>
                {!row.isOpen && line(row)}
                {row.isOpen && link(agent)}
                {row.isOpen && (
                  <Box
                    flexDirection="column"
                    borderStyle="round"
                    borderColor={agent.status === 'failed' ? 'error' : colorOf(agent.name, agent.color)}
                    paddingX={1}
                  >
                    {body(row)}
                    {curve(agent)}
                    {context(agent)}
                    {footer(agent)}
                  </Box>
                )}
              </Box>
            )
          })}
        </Box>
        {older > 0 && <Text dimColor>{tx.olderHidden(older)}</Text>}
        <Box flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" columnGap={1} paddingRight={inset}>
            <Text weight="semibold">{tx.recentEvents}</Text>
            <Box flexDirection="row" alignItems="center" columnGap={1}>
              {masked > 0 && (
                <Button {...fresh.button('log-restore', () => hideLog(0))} plain dimColor>
                  {tx.restore(masked)}
                </Button>
              )}
              <Box width={slot} flexShrink={0} justifyContent="center">
                {events.length > 0 && iconButton('log-clear', tx.clearLog, BROOM, '⌫', async () => hideLog(await timeNow($)))}
              </Box>
            </Box>
          </Box>
          {events.length === 0 && <Text dimColor>{tx.noEvent}</Text>}
          {events.length > 0 && lines()}
          {events.length > perPage && pager()}
        </Box>
        {openSettings}
        {updates}
      </Box>
    )
  })
}
