import type { ClientSurface } from 'claude-code'

import { GREY, mix } from './format'

export type LinkProps = {
  color: string
  label: string
  /** Quand la tâche est partie vers l'agent, et quand son rapport est revenu. */
  sentAt: number
  returnedAt: number | null
}

type State = { live: { props: LinkProps; drawn: string; isStill: boolean }; frame: number }

const TRAVEL_MS = 2200
/** Après l'arrivée, le fil revient à sa couleur normale. */
const FADE_MS = 1500
const FADE_STEPS = 6
const TRACK = 14
/** La traînée : le retard de chaque point sur le jeton, du plus proche au plus loin. */
const TRAIL = [
  { lag: 110, dot: '•', pale: 0.2 },
  { lag: 220, dot: '•', pale: 0.4 },
  { lag: 330, dot: '·', pale: 0.55 },
  { lag: 440, dot: '·', pale: 0.7 },
]

/** Départ et arrivée doux. */
const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2

/** Le trajet en cours : le retour l'emporte sur l'aller. */
const leg = (props: LinkProps, now: number) => {
  const isBack = props.returnedAt !== null && now >= props.returnedAt

  return { isBack, t: now - (isBack ? props.returnedAt! : props.sentAt) }
}

/** La place après `t` ms de trajet : de 0 (parent) à 1 (agent), ou null hors du trajet. */
const place = (t: number, isBack: boolean) => {
  if (t < 0 || t >= TRAVEL_MS) {
    return null
  }

  return isBack ? 1 - ease(t / TRAVEL_MS) : ease(t / TRAVEL_MS)
}

/** Où est le jeton : de 0 (parent) à 1 (agent), ou null s'il ne voyage pas. */
export const position = (props: LinkProps, now: number): number | null => {
  const { t, isBack } = leg(props, now)

  return place(t, isBack)
}

/** La partie colorée du fil, `fade` de 0 (couleur de l'agent) vers 1 ; null : le fil est normal. */
export const wire = (props: LinkProps, now: number) => {
  const { t, isBack } = leg(props, now)

  if (t < 0 || t >= TRAVEL_MS + FADE_MS) {
    return null
  }

  const at = place(t, isBack)

  if (at === null) {
    return { from: 0, to: 1, fade: Math.floor(((t - TRAVEL_MS) * FADE_STEPS) / FADE_MS) / FADE_STEPS }
  }

  return isBack ? { from: at, to: 1, fade: 0 } : { from: 0, to: at, fade: 0 }
}

/** Tout ce qui bouge à cet instant. */
const look = (props: LinkProps, now: number) => {
  const { t, isBack } = leg(props, now)

  return { at: place(t, isBack), trail: TRAIL.map(p => place(t - p.lag, isBack)), wire: wire(props, now) }
}

export default function Link(props: LinkProps, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  const live = surface.state?.live ?? { props, drawn: '', isStill: false }

  live.props = props
  live.isStill = surface.isMotionReduced

  if (surface.state === undefined) {
    surface.setState({ live, frame: 0 })
    surface.every(40, () => {
      // Une image seulement si le dessin change : rien après le trajet et le retour du fil.
      if (!live.isStill && JSON.stringify(look(live.props, Date.now())) !== live.drawn) {
        surface.setState({ live, frame: Date.now() })
      }
    })
  }

  const now = Date.now()
  const shown = surface.isMotionReduced ? null : look(props, now)
  live.drawn = JSON.stringify(look(props, now))

  const cell = (at: number) => at * (TRACK - 1)
  const line = `╰${'─'.repeat(TRACK - 1)}`
  const lit = shown?.wire
  const first = lit ? Math.round(cell(lit.from)) : 0
  const last = lit ? Math.round(cell(lit.to)) + 1 : 0
  const dot = (at: number, glyph: string, color: string) => (
    <Box position="absolute" top={0} left={cell(at)}>
      <Text color={color}>{glyph}</Text>
    </Box>
  )

  return (
    <Box flexDirection="row" columnGap={1} height={1}>
      <Box mono width={TRACK} height={1} position="relative">
        {lit ? (
          <Text color="promptBorder">
            {line.slice(0, first)}
            <Text color={mix(props.color, GREY, lit.fade)}>{line.slice(first, last)}</Text>
            {line.slice(last)}
          </Text>
        ) : (
          <Text color="promptBorder">{line}</Text>
        )}
        {TRAIL.map((p, i) => ({ ...p, at: shown?.trail[i] ?? null }))
          .reverse()
          .map(p => p.at !== null && dot(p.at, p.dot, mix(props.color, GREY, p.pale)))}
        {shown && shown.at !== null && dot(shown.at, '●', props.color)}
      </Box>
      <Text dimColor size="caption" wrap="truncate-end">
        {props.label}
      </Text>
    </Box>
  )
}
