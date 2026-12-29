// Les pistes de la frise au bureau : une image par agent, qui se resserre seule au fil du temps.
import type { Span } from '../types'

const WIDTH = 600
const HEIGHT = 10
/** Au-delà, la piste est redessinée même sans nouvelle période. */
const KEEP_MS = 50_000
const AHEAD_MS = 60_000
/** Écart entre deux images clés : l'interpolation linéaire reste à moins de 0,1 unité sur 600. */
const RATIO = 1.026

const round = (n: number, digits = 2) => Number(n.toFixed(digits))

/**
 * La durée couverte par l'animation. Au tout début d'une demande, l'échelle change très vite :
 * couvrir 60 s demanderait des centaines d'images clés, on redessine plus tôt.
 */
const horizon = (age: number) => Math.min(AHEAD_MS, 2 * age)

/** `scaleX` de durée/durée à durée/(durée + `ahead`), les images clés suivant l'hyperbole. */
const frames = (age: number, ahead: number) => {
  const total = (age + ahead) / age
  const count = Math.max(12, Math.ceil(Math.log(total) / Math.log(RATIO)))

  return Array.from({ length: count + 1 }, (_, i) => {
    const scale = total ** (-i / count)

    return `${round(((age / scale - age) * 100) / ahead, 3)}%{transform:scaleX(${round(scale, 5)})}`
  }).join('')
}

/** `end` null tant qu'un agent travaille : l'image s'anime, et les périodes ouvertes débordent à droite. */
export const trackSvg = (spans: Span[], from: number, now: number, end: number | null, color: string) => {
  const age = Math.max(1000, (end ?? now) - from)
  const ahead = end === null ? horizon(age) : 0
  const x = (at: number) => ((Math.max(at, from) - from) * WIDTH) / age

  const bars = spans
    .filter(s => s.to === null || s.to > from)
    .map(s => {
      const left = x(s.from)
      const right = x(s.to ?? from + age + ahead + 1000)
      // Travail : une barre ; attente : un trait. Le contour, qui ne se déforme pas, garde 2 px au moins.
      const [y, height] = s.kind === 'running' ? [2, 6] : [4.9, 0.2]

      const width = round(Math.max(0.01, right - left))

      // Un rectangle écrit comme tracé : bien plus court qu'un élément par période.
      return `M${round(left)} ${y}h${width}v${height}h-${width}z`
    })
    .join('')

  const motion =
    ahead === 0
      ? ''
      : `g{transform-origin:0 0;animation:s ${ahead / 1000}s linear forwards}@keyframes s{${frames(age, ahead)}}` +
        '@media (prefers-reduced-motion:reduce){g{animation:none}}'
  const style = motion && `<style>${motion}</style>`

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="2000" height="${HEIGHT}" preserveAspectRatio="none">` +
    `${style}<g fill="${color}" stroke="${color}" stroke-width="2"><path d="${bars}" vector-effect="non-scaling-stroke"/></g></svg>`
  )
}

const drawn = new Map<string, { key: string; at: number; until: number; source: string }>()

export const keepTracks = (ids: Set<string>) => {
  for (const id of drawn.keys()) {
    if (!ids.has(id)) {
      drawn.delete(id)
    }
  }
}

/**
 * La même source tant que les périodes ne changent pas ; `until` : quand il faudra la redessiner. `alt` est dans la
 * clé : une légende qui change (la langue) recharge l'image, qui doit alors repartir de l'heure présente.
 */
export const keptTrack = (id: string, spans: Span[], from: number, now: number, end: number | null, color: string, alt = '') => {
  const key = `${from} ${end} ${color} ${alt} ${spans.map(s => `${s.from}:${s.to}:${s.kind}`).join(' ')}`
  const last = drawn.get(id)

  if (last && last.key === key && now >= last.at && now < last.until) {
    return last
  }

  const until = end === null ? now + Math.min(KEEP_MS, horizon(Math.max(1000, now - from))) : Infinity
  const next = { key, at: now, until, source: trackSvg(spans, from, now, end, color) }

  drawn.set(id, next)

  return next
}
