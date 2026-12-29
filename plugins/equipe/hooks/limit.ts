// La limite d'agents d'équipe au travail en même temps. L'application dit qui tourne ; on y ajoute ce qu'elle ne sait pas encore.
import type { AgentInfo, EngineInterface } from 'claude-code'

import { isTeamType } from './prefs'

/** Une place prise par un lancement que la liste de l'application ne montre pas encore. */
export type Slot = { type: string; description: string; before: Set<string>; at: number; id?: string }

/** Passé ce délai, une place dont l'agent n'est jamais apparu est rendue. */
const LOST_MS = 30_000

const slots = new Set<Slot>()
/** Appels Agent en cours, par agent appelant : il attend, il ne compte pas. */
const delegating = new Map<string, number>()
/** Un lancement à la fois passe le contrôle : deux départs simultanés ne prennent pas la même place. */
let gate: Promise<unknown> = Promise.resolve()

export const delegation = (id: string, change: 1 | -1) => {
  const calls = (delegating.get(id) ?? 0) + change

  if (calls > 0) {
    delegating.set(id, calls)
  } else {
    delegating.delete(id)
  }
}

export const release = (slot: Slot | undefined) => {
  if (slot) {
    slots.delete(slot)
  }
}

export const releaseAgent = (id: string) => {
  for (const slot of slots) {
    if (slot.id === id) {
      slots.delete(slot)
    }
  }
}

export const forgetSlots = () => {
  slots.clear()
  delegating.clear()
}

async function count($: EngineInterface, limit: number, asked: { type: string; description: string; parentId?: string }, at: number) {
  let list: AgentInfo[] = []

  try {
    list = await $.agent.list()
  } catch {
    // Sans liste, seules les places prises comptent.
  }

  // Celui qui lance, et ceux qui l'ont lancé, attendent ce nouvel agent : il ne se bloque jamais lui-même.
  const above = new Set<string>()

  for (let id = asked.parentId; id !== undefined && !above.has(id); id = list.find(a => a.id === id)?.parentId) {
    above.add(id)
  }

  const shown = new Set<string>()

  for (const slot of slots) {
    const info = list.find(a => (slot.id === undefined ? !slot.before.has(a.id) && !shown.has(a.id) && a.type === slot.type && a.description === slot.description : a.id === slot.id))

    if (info && slot.id !== undefined) {
      // La liste le montre : elle fait foi.
      slots.delete(slot)
    } else if (info) {
      shown.add(info.id)
    } else if (at - slot.at > LOST_MS) {
      slots.delete(slot)
    }
  }

  // « waiting » : il attend ses propres agents, ou un travail en fond.
  const listed = list.filter(a => isTeamType(a.type) && (a.status === 'running' || a.status === 'pending') && !shown.has(a.id) && !above.has(a.id) && !delegating.has(a.id))
  const running = listed.length + slots.size

  if (running >= limit) {
    return { running }
  }

  const slot: Slot = { type: asked.type, description: asked.description, before: new Set(list.map(a => a.id)), at }

  slots.add(slot)

  return { slot }
}

/** Une place pour ce lancement, ou le nombre d'agents qui les occupent toutes. */
export function admit($: EngineInterface, limit: number, asked: { type: string; description: string; parentId?: string }, at: number) {
  const turn = gate.then(() => count($, limit, asked, at))

  gate = turn.catch(() => undefined)

  return turn
}
