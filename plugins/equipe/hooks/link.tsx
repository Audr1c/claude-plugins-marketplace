import type { ClientSurface } from 'claude-code'

export type LinkProps = {
  color: string
  label: string
  /** Quand la tâche est partie vers l'agent, et quand son rapport est revenu. */
  sentAt: number
  returnedAt: number | null
}

type State = { live: { props: LinkProps; wasMoving: boolean; isStill: boolean }; frame: number }

const TRAVEL_MS = 900
const TRACK = 14

/** Où est le point : de 0 (parent) à 1 (agent), ou null s'il ne voyage pas. */
export const position = (props: LinkProps, now: number): number | null => {
  const back = props.returnedAt === null ? Infinity : now - props.returnedAt
  const out = now - props.sentAt
  const ease = (t: number) => 1 - (1 - t) ** 3

  if (back >= 0 && back < TRAVEL_MS) {
    return 1 - ease(back / TRAVEL_MS)
  }

  return out >= 0 && out < TRAVEL_MS ? ease(out / TRAVEL_MS) : null
}

export default function Link(props: LinkProps, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  const live = surface.state?.live ?? { props, wasMoving: false, isStill: false }

  live.props = props
  live.isStill = surface.isMotionReduced

  if (surface.state === undefined) {
    surface.setState({ live, frame: 0 })
    surface.every(40, () => {
      const isMoving = !live.isStill && position(live.props, Date.now()) !== null

      // Une image de plus à l'arrivée, pour retirer le point.
      if (isMoving || live.wasMoving) {
        live.wasMoving = isMoving
        surface.setState({ live, frame: Date.now() })
      }
    })
  }

  const at = surface.isMotionReduced ? null : position(props, Date.now())

  return (
    <Box flexDirection="row" columnGap={1} height={1}>
      <Box mono width={TRACK} height={1} position="relative">
        <Text color="promptBorder">╰{'─'.repeat(TRACK - 1)}</Text>
        {at !== null && (
          <Box position="absolute" top={0} left={at * (TRACK - 1)}>
            <Text color={props.color}>●</Text>
          </Box>
        )}
      </Box>
      <Text dimColor size="caption" wrap="truncate-end">
        {props.label}
      </Text>
    </Box>
  )
}
