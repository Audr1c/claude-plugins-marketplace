import type { Lang, Status } from '../types'
import { LOCALES } from './locales'

/** Le gris des tokens lus et des agents sans couleur propre. */
export const GREY = '#8A8A8A'
/** La palette « Douce » ; l'ordre est celui de la section « Couleurs ». */
export const ROLE_COLOR: Record<string, string> = {
  lead: '#8B6FD0',
  'equipe:scout': '#4E92DC',
  'equipe:researcher': '#2A9D8F',
  'equipe:coder': '#E07A3F',
  'equipe:maker': '#B58A1C',
  'equipe:writer': '#DB6A9B',
  'equipe:ghostwriter': '#A9559F',
  'equipe:checker': '#5E9A4B',
  'equipe:critic': '#CC4B4B',
}

/**
 * Pour les membres ajoutés. Mesurées : écart OKLab d'au moins 11 avec chaque rôle et de 12 entre elles,
 * contraste d'au moins 3 en clair et en sombre. Au-delà de cinq membres présents, elles se répètent.
 */
export const MEMBER_COLORS = ['#2F6BFF', '#D633D6', '#8A3FFC', '#0078A8', '#D80084']

/** Un membre ajouté par l'utilisateur : `~/.claude/agents/equipe-<nom>.md`. */
export const isMember = (name: string) => name.startsWith('equipe-')

/** La couleur tirée du nom ; `taken`, celles des autres membres présents, est évité tant qu'il en reste. */
export const memberColor = (name: string, taken: string[] = []) => {
  let hash = 0

  for (const c of name) {
    hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  }

  const order = MEMBER_COLORS.map((_, i) => MEMBER_COLORS[(hash + i) % MEMBER_COLORS.length]!)

  return order.find(c => !taken.includes(c)) ?? order[0]!
}

/** `own` : la couleur retenue au lancement d'un membre. */
export const colorOf = (name: string, own?: string) => own ?? ROLE_COLOR[name] ?? (isMember(name) ? memberColor(name) : GREY)

/** La colonne des noms de la frise. */
export const NAME_WIDTH = 12

const title = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`

/** Le nom d'un membre est coupé au-delà : le journal et la taille du panneau en dépendent. */
const MEMBER_NAME_MAX = 28

const memberName = (type: string) => {
  const bare = type.slice('equipe-'.length).replace(/-+/g, ' ').trim()

  return bare.length > MEMBER_NAME_MAX ? `${bare.slice(0, MEMBER_NAME_MAX - 1)}…` : bare
}

/** Le nom tel qu'on l'affiche, à partir du type d'agent gardé dans l'état. */
export const displayName = (lang: Lang, name: string) => {
  const roles: Record<string, string> = LOCALES[lang].roles
  const bare = isMember(name) ? memberName(name) : name.replace(/^equipe:/, '')

  return roles[name] ?? title(bare || name)
}

/** Un modèle prend la couleur d'un rôle : Opus le lead, Sonnet le codeur, Haiku l'éclaireur. */
const MODEL_ROLE: Record<string, string> = { Opus: 'lead', Sonnet: 'equipe:coder', Haiku: 'equipe:scout' }

export const modelColor = (family: string, chosen: Record<string, string> = {}) => {
  const role = MODEL_ROLE[family]

  return role === undefined ? GREY : colorOf(role, chosen[role])
}

export const STATUS: Record<Status, { icon: string; color: string }> = {
  running: { icon: '●', color: 'text' },
  waiting: { icon: '◌', color: 'inactive' },
  done: { icon: '✓', color: 'success' },
  failed: { icon: '✗', color: 'error' },
  stopped: { icon: '■', color: 'warning' },
}

/** Mélange deux couleurs #RRGGBB : 0 donne la première, 1 la seconde. */
export const mix = (a: string, b: string, t: number) => {
  const part = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)

  return `#${[0, 1, 2]
    .map(i =>
      Math.round(part(a, i) + (part(b, i) - part(a, i)) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}
