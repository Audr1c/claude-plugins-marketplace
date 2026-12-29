// La courbe d'activité d'un agent : des fonctions pures, des tokens et des heures d'appels au SVG.
import type { Flow, Lang } from '../types'
import { GREY } from './format'
import { LOCALES } from './locales'

const TAU = 1500
/** L'écart entre deux points ; le panneau l'élargit quand il a beaucoup de courbes. */
const STEP_MS = 500
/** 60 s = 600 unités, « maintenant » au bord droit. */
const SPAN_MS = 60_000
const WIDTH = 600
const HEIGHT = 48
const MIDDLE = HEIGHT / 2
const TOP = 2
const TICK = 10

/** Échelles fixes : tokens d'une réponse, écrits au-dessus de l'origine, lus en dessous. */
const WROTE_SCALE = 1500
const READ_SCALE = 8000

export type Weighted = { at: number; weight: number }

/** Activité à l'instant `at`, entre 0 et 1. Seuls les événements déjà arrivés comptent, à échelle fixe. */
export const level = (events: Weighted[], at: number, scale: number) => {
  let sum = 0

  for (const e of events) {
    if (e.at <= at) {
      const d = (at - e.at) / TAU
      sum += e.weight * d * Math.exp(1 - d)
    }
  }

  return 1 - Math.exp(-sum / scale)
}

export type Activity = { recent: number[]; flow: Flow[] }

/** La légende de l'image ; sans réponse mesurée, seuls les appels sont connus. */
export const curveAlt = (lang: Lang, { recent, flow }: Activity, now: number, isMeasured: boolean) => {
  const tx = LOCALES[lang]
  const calls = recent.filter(at => now - at < SPAN_MS).length
  const last = flow.filter(f => now - f.at < SPAN_MS)
  const sum = (key: 'read' | 'wrote') => tx.count(last.reduce((s, f) => s + f[key], 0))
  const parts = [...(isMeasured ? [tx.tokensWritten(sum('wrote')), tx.tokensRead(sum('read'))] : []), tx.toolCalls(calls)]

  return tx.lastMinute(parts.join(', '))
}

/** Au-delà, la courbe est redessinée même sans rien de nouveau. */
const KEEP_MS = 10_000
type Kept = { key: string; source: string; alt: string; until: number; at: number }
const drawn = new Map<string, Kept>()

export const forgetCurve = (id: string) => {
  drawn.delete(id)
}

/** Libère les courbes des agents qui ne travaillent plus. */
export const keepCurves = (ids: Set<string>) => {
  for (const id of drawn.keys()) {
    if (!ids.has(id)) {
      drawn.delete(id)
    }
  }
}

/**
 * La même source et la même légende tant que rien ne change : le bureau recharge l'image dès que l'une des deux
 * change, et l'animation repart alors de l'heure du dessin (la courbe recule). La légende, qui compte la dernière
 * minute, est donc figée avec la source. `step` n'est pas dans la clé : il attend le prochain dessin.
 * `until` : quand il faudra redessiner, pour qu'un rechargement imprévu ne recule jamais de plus.
 */
export const keptCurve = (id: string, activity: Activity, now: number, color: string, step = STEP_MS, lang: Lang = 'en', isMeasured = false) => {
  const key = `${color} ${lang} ${isMeasured} ${activity.recent.join(' ')} ${activity.flow.map(f => `${f.at}:${f.read}:${f.wrote}`).join(' ')}`
  const last = drawn.get(id)

  if (last && last.key === key && now >= last.at && now < last.until) {
    return last
  }

  const next = { key, at: now, until: now + KEEP_MS, source: curveSvg(activity, now, color, step), alt: curveAlt(lang, activity, now, isMeasured) }

  drawn.set(id, next)

  return next
}

/** La partie après `now` est la retombée déjà connue : cachée à droite, le défilement la révèle. */
export const curveSvg = ({ recent, flow }: Activity, now: number, color: string, step = STEP_MS) => {
  // `at` et `now` arrondis chacun de leur côté : d'un dessin à l'autre tous les points glissent d'autant, sans trembler.
  const unit = SPAN_MS / WIDTH
  const toX = (at: number) => WIDTH + Math.round(at / unit) - Math.round(now / unit)
  // Multiples absolus de `step` : un point passé est le même d'un dessin à l'autre.
  const first = Math.ceil((now - SPAN_MS - 1000) / step)
  const last = Math.floor((now + SPAN_MS + 1000) / step)

  /** Une aire depuis l'origine ; `side` : -1 au-dessus, 1 en dessous. */
  const area = (events: Weighted[], scale: number, side: number, paint: string, id: string) => {
    const ys: number[] = []

    for (let i = first; i <= last; i++) {
      ys.push(Math.round((MIDDLE + side * level(events, i * step, scale) * (MIDDLE - TOP)) * 10) / 10)
    }

    // Au milieu d'un palier, un point n'apporte rien.
    const points = ys.flatMap((y, i) => (y === ys[i - 1] && y === ys[i + 1] ? [] : [`${toX((first + i) * step)},${y}`]))
    const d = `M${toX(first * step)},${MIDDLE}L${points.join('L')}L${toX(last * step)},${MIDDLE}`
    const edge = side < 0 ? 0 : HEIGHT

    return [
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${edge}" x2="0" y2="${MIDDLE}">`,
      `<stop offset="0" stop-color="${paint}" stop-opacity="0.45"/><stop offset="1" stop-color="${paint}" stop-opacity="0.04"/></linearGradient>`,
      `<path d="${d}" fill="url(#${id})" stroke="${paint}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`,
    ].join('')
  }

  const ticks = [...new Set(recent.filter(at => now - at < SPAN_MS + 1000).map(toX))]
    .map(x => `M${x} ${MIDDLE - TICK / 2}v${TICK}`)
    .join('')
  const scroll = `scroll ${SPAN_MS / 1000}s`

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="2000" height="${HEIGHT}" preserveAspectRatio="none">`,
    `<style>g{animation:${scroll} linear forwards}@keyframes scroll{from{transform:translateX(0)}to{transform:translateX(-${WIDTH}px)}}`,
    `@media (prefers-reduced-motion:reduce){g{animation:${scroll} steps(30) forwards}}</style>`,
    `<line x1="0" y1="${MIDDLE}" x2="${WIDTH}" y2="${MIDDLE}" stroke="${color}" stroke-opacity="0.3" vector-effect="non-scaling-stroke"/>`,
    '<g>',
    area(flow.map(f => ({ at: f.at, weight: f.wrote })), WROTE_SCALE, -1, color, 'up'),
    area(flow.map(f => ({ at: f.at, weight: f.read })), READ_SCALE, 1, GREY, 'down'),
    ticks && `<path d="${ticks}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/>`,
    '</g></svg>',
  ].join('')
}
