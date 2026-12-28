import type { Status } from '../types'

export const TERRACOTTA = '#D97757'
const ROLE_COLOR: Record<string, string> = {
  lead: '#8B6FB0',
  codeur: TERRACOTTA,
  artisan: '#C99A2E',
  plume: '#C2648C',
  éclaireur: '#6A9BCC',
  chercheur: '#3E9C9C',
  contrôleur: '#788C5D',
  critique: '#C0504D',
  // Anciens rôles, encore présents dans l'historique affiché.
  builder: TERRACOTTA,
  scout: '#6A9BCC',
  runner: '#788C5D',
}

export const colorOf = (name: string) => ROLE_COLOR[name] ?? '#8A8A8A'

const MODEL_COLOR: Record<string, string> = {
  Opus: '#8B6FB0',
  Sonnet: TERRACOTTA,
  Haiku: '#6A9BCC',
}

export const modelColor = (family: string) => MODEL_COLOR[family] ?? '#8A8A8A'

export const STATUS: Record<Status, { icon: string; word: string; color: string }> = {
  running: { icon: '●', word: 'En cours', color: 'text' },
  waiting: { icon: '◌', word: 'En attente', color: 'inactive' },
  done: { icon: '✓', word: 'Terminé', color: 'success' },
  failed: { icon: '✗', word: 'Échec', color: 'error' },
  stopped: { icon: '■', word: 'Arrêté', color: 'warning' },
}

export const duration = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')

  if (s < 60) {
    return `${s} s`
  }

  return s < 3600 ? `${Math.floor(s / 60)} min ${pad(s % 60)}` : `${Math.floor(s / 3600)} h ${pad(Math.floor((s % 3600) / 60))}`
}

export const count = (n: number) => (n < 1000 ? String(Math.round(n)) : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace('.', ',')} k`)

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
