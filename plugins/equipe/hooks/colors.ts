// Les couleurs réglables : lire un rôle et une couleur tapés, juger la lisibilité. Fonctions pures.
import { MEMBER_COLORS, ROLE_COLOR, displayName, isMember } from './format'

/** Les choix de l'utilisateur, par type d'agent. */
export type Chosen = Record<string, string>

/** Les pastilles du panneau : la palette, les couleurs des membres et un gris. */
export const SWATCHES = [...Object.values(ROLE_COLOR), ...MEMBER_COLORS, '#8A8A8A']

/** Les noms de couleur reconnus, sans accent, dans les deux langues. */
const NAMED: Record<string, string> = {
  red: '#CC4B4B', rouge: '#CC4B4B',
  orange: '#E07A3F',
  yellow: '#D9A400', jaune: '#D9A400',
  gold: '#B58A1C', or: '#B58A1C',
  green: '#5E9A4B', vert: '#5E9A4B',
  teal: '#2A9D8F', turquoise: '#2A9D8F',
  blue: '#4E92DC', bleu: '#4E92DC',
  purple: '#8B6FD0', violet: '#8B6FD0',
  magenta: '#D633D6',
  pink: '#DB6A9B', rose: '#DB6A9B',
  brown: '#8D6040', marron: '#8D6040',
  grey: '#8A8A8A', gray: '#8A8A8A', gris: '#8A8A8A',
  black: '#000000', noir: '#000000',
  white: '#FFFFFF', blanc: '#FFFFFF',
}

/** Sans accents, majuscules, tirets ni espaces. */
const plainWord = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '')

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9A-F]{6}$/.test(v)

/** « #abc », « #AABBCC » ou un nom courant ; null sinon. */
export const parseColor = (typed: string): string | null => {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(typed)?.[1]

  if (hex) {
    return `#${hex.length === 3 ? [...hex].map(c => c + c).join('') : hex}`.toUpperCase()
  }

  const word = plainWord(typed)

  return Object.hasOwn(NAMED, word) ? NAMED[word]! : null
}

export const isDefaultWord = (typed: string) => ['default', 'defaut'].includes(plainWord(typed))

/** Le type d'agent désigné : un rôle dans l'une ou l'autre langue, ou un membre connu (ou écrit `equipe-…`). */
export const findRole = (typed: string, members: string[]): string | null => {
  const wanted = plainWord(typed)
  const found = [...Object.keys(ROLE_COLOR), ...members].find(type =>
    [type, type.replace(/^equipe[:-]/, ''), displayName('en', type), displayName('fr', type)].some(name => plainWord(name) === wanted),
  )
  const written = typed.toLowerCase()

  return found ?? (isMember(written) && /^[\w-]+$/.test(written) && written.length > 'equipe-'.length ? written : null)
}

/** Les fonds clair et sombre de l'application. */
const BACKGROUNDS = ['#FFFFFF', '#262624']

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255

    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Le contraste (1 à 21) sur le fond où la couleur se voit le moins. */
export const contrast = (color: string) =>
  Math.min(
    ...BACKGROUNDS.map(back => {
      const [dark, light] = [luminance(color), luminance(back)].sort((a, b) => a - b) as [number, number]

      return (light + 0.05) / (dark + 0.05)
    }),
  )
