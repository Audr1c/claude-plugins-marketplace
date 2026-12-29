// Les réglages hors couleurs et langue : valeurs admises, relecture du store, fiche d'un rôle. Et la fenêtre de contexte, qui s'applique en redéclarant l'agent.
import type { AgentSpec, EngineInterface } from 'claude-code'

import type { Brief, Prefs, Report } from '../types'
import { ROLE_COLOR, isMember } from './format'

/** Les fenêtres proposées. L'application exige au moins 100 000, et la valeur ne peut que baisser celle du modèle. */
export const WINDOWS = [100_000, 150_000, 200_000, 300_000, 400_000]
/** Les rôles fournis par le plugin : seuls à pouvoir être redéclarés sous leur propre nom. */
export const PLUGIN_ROLES = Object.keys(ROLE_COLOR).filter(type => type.startsWith('equipe:'))
/** 0 : sans limite. */
export const PARALLELS = [0, 1, 2, 3, 4, 6, 8]
export const REPORTS: readonly Report[] = ['short', 'normal', 'long']
export const BRIEFS: readonly Brief[] = ['essential', 'full']

export const NO_PREFS: Prefs = { windows: {}, report: 'normal', brief: 'full', parallel: 0 }

export const isTeamType = (type: string) => type.startsWith('equipe:') || isMember(type)

/** Ajoutées au prompt d'un agent d'équipe : le panneau ne les montre jamais. */
export const REPORT_NOTES: Record<Report, string | null> = {
  short: 'Keep your final report to the lead very short: the outcome, the files touched and anything blocking, in a few lines.',
  normal: null,
  long: 'Make your final report to the lead detailed: what you did and why, what you checked with the results, and what remains open.',
}

/** Ajoutées à ce que lit le lead. `full` ne sert qu'à revenir sur `essential` en cours de conversation. */
export const BRIEF_NOTES: Record<Brief, string> = {
  essential: 'User setting for team mode: keep each task message to an agent to the essentials (goal, files, constraints, finish criterion), in as few words as possible.',
  full: 'User setting for team mode: write complete task messages to the agents again, as the skill describes.',
}

export const limitDeny = (limit: number, running: number) =>
  `Not launched: the user limited team agents working at the same time to ${limit}, and ${running} are working. Wait for one of them to finish before launching another; if you cannot wait, do this part yourself.`

// ---------- ce que rend le store ----------

export const windowsFrom = (kept: unknown): Record<string, number> =>
  typeof kept === 'object' && kept !== null
    ? Object.fromEntries(Object.entries(kept).filter((pair): pair is [string, number] => PLUGIN_ROLES.includes(pair[0]) && WINDOWS.includes(pair[1] as number)))
    : {}

export const isReport = (v: unknown): v is Report => REPORTS.includes(v as Report)
export const isBrief = (v: unknown): v is Brief => BRIEFS.includes(v as Brief)
export const isParallel = (v: unknown): v is number => PARALLELS.includes(v as number)

// ---------- la fenêtre de contexte ----------

/**
 * La fiche d'un rôle, telle que `$.agent.register` l'attend. Seules des lignes `clé: valeur` sont comprises :
 * au moindre doute, échec, plutôt qu'un agent qui ne serait plus celui de sa fiche.
 */
export const sheetSpec = (text: string): AgentSpec => {
  const found = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text)

  if (!found) {
    throw new Error('fiche sans en-tête')
  }

  const fields: Record<string, unknown> = {}

  for (const line of found[1]!.split(/\r?\n/).filter(l => l.trim() !== '')) {
    const [, key, value] = /^([A-Za-z]+):[ \t]*([^"'[{|>\s].*?)\s*$/.exec(line) ?? []

    if (!key || value === undefined) {
      throw new Error(`ligne de fiche non comprise : ${line}`)
    }

    fields[key] = key === 'tools' || key === 'disallowedTools' ? value.split(',').map(t => t.trim()) : key === 'maxTurns' || key === 'autoCompactWindow' ? Number(value) : value
  }

  if (typeof fields.name !== 'string' || typeof fields.description !== 'string') {
    throw new Error('fiche sans nom ou sans description')
  }

  return { ...fields, prompt: found[2]!.trim() } as AgentSpec
}

/** Ce qui retire une redéclaration, par type : l'agent redevient alors celui de sa fiche. */
const declared = new Map<string, () => Promise<void>>()

/** `size` null : la fiche. Ne lit que celle du plugin, et n'écrit aucun fichier. */
export async function declareWindow($: EngineInterface, type: string, size: number | null) {
  if (size === null) {
    await declared.get(type)?.()
    declared.delete(type)

    return
  }

  const spec = sheetSpec(await $.fs.read(`${$.plugin.root}/agents/${type.slice('equipe:'.length)}.md`))
  const { dispose } = await $.agent.register({ ...spec, autoCompactWindow: size })

  declared.set(type, dispose)
}
