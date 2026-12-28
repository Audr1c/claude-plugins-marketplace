import type { ClientSurface } from 'claude-code'

import type { Agent } from '../types'
import { STATUS, colorOf, count, duration, mix } from './format'

export type CardProps = { agent: Agent; model: string | null; tokens: number | null; waitsFor: string | null }

// `live` garde les dernières valeurs reçues : la minuterie, lancée une seule fois, lit toujours les bonnes.
type Live = { props: CardProps; tokens: number; isFocused: boolean; isStill: boolean; drawnSecond: number }
type State = { live: Live; frame: number }

const FRAME_MS = 100
const BREATH_MS = 1600
const QUIET_MS = 90_000
const BARS = 30
const BAR_MS = 2000

/** Une barre par tranche de 2 s sur la dernière minute, la plus récente à droite. */
const activity = (recent: number[], now: number) => {
  const bars = Array.from({ length: BARS }, () => 0)

  for (const at of recent) {
    const i = BARS - 1 - Math.floor((now - at) / BAR_MS)

    if (i >= 0 && i < BARS) {
      bars[i] = (bars[i] ?? 0) + 1
    }
  }

  return bars
}

export default function Card(props: CardProps, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  const { agent, model, waitsFor } = props
  const live: Live = surface.state?.live ?? {
    props,
    tokens: props.tokens ?? 0,
    isFocused: true,
    isStill: false,
    drawnSecond: 0,
  }

  live.props = props
  live.isFocused = surface.isWindowFocused
  live.isStill = surface.isMotionReduced

  if (surface.state === undefined) {
    surface.setState({ live, frame: 0 })
    surface.every(FRAME_MS, () => {
      const target = live.props.tokens ?? 0
      const isCounting = Math.abs(target - live.tokens) > 1
      const second = Math.floor(Date.now() / 1000)
      const isRunning = live.props.agent.status === 'running'
      const isOpen = isRunning || live.props.agent.status === 'waiting'
      const isAnimated = live.isFocused && !live.isStill && (isRunning || isCounting)

      // Sans animation, une seconde suffit pour la durée ; un agent terminé ne redessine plus rien.
      if (!isAnimated && !((isOpen || isCounting) && second !== live.drawnSecond)) {
        return
      }

      live.tokens = isAnimated && isCounting ? live.tokens + (target - live.tokens) * 0.25 : target
      live.drawnSecond = second
      surface.setState({ live, frame: Date.now() })
    })
  }

  const now = Date.now()
  const color = colorOf(agent.name)
  const isRunning = agent.status === 'running'
  const isWaiting = agent.status === 'waiting'
  const status = STATUS[agent.status]
  const current = agent.active[agent.active.length - 1]
  const isQuiet = isRunning && !current && !waitsFor && now - agent.lastAt > QUIET_MS
  const isBreathing = isRunning && !isQuiet && !surface.isMotionReduced
  const breath = isBreathing ? (1 - Math.cos((2 * Math.PI * (now % BREATH_MS)) / BREATH_MS)) / 2 : 0
  const bars = isRunning ? activity(agent.recent, now) : []
  const peak = Math.max(1, ...bars)

  const doing = waitsFor
    ? `Attend ${waitsFor}`
    : current
      ? `${current.label} · ${duration(now - current.since)}`
      : isQuiet
        ? `Aucun signe depuis ${duration(now - agent.lastAt)}`
        : isWaiting
          ? status.word
          : 'Réfléchit ou rédige'

  const figures = [
    `${agent.toolCalls} ${agent.toolCalls > 1 ? 'appels' : 'appel'}`,
    props.tokens === null ? null : `${count(live.tokens)} tokens`,
  ].filter(Boolean)

  return (
    <Box flexDirection="column" width="100%">
      <Box flexDirection="row" justifyContent="space-between" columnGap={1}>
        <Text wrap="truncate-end">
          <Text color={isRunning ? mix(color, '#8A8A8A', breath * 0.8) : status.color}>{status.icon}</Text>{' '}
          <Text color={color} weight="semibold">
            {agent.name}
          </Text>
          {model && <Text dimColor> {model}</Text>}
        </Text>
        <Text tabular dimColor={!isRunning}>
          {duration((agent.endedAt ?? now) - agent.startedAt)}
        </Text>
      </Box>
      {agent.task !== '' && <Text maxLines={2}>{agent.task}</Text>}
      {isRunning || isWaiting ? (
        <Text tabular dimColor={!isQuiet} color={isQuiet ? 'warning' : undefined} maxLines={1} wrap="truncate-end">
          {doing}
        </Text>
      ) : (
        <Box flexDirection="column">
          <Text color={status.color}>{status.word}</Text>
          {agent.report && (
            <Text dimColor maxLines={6}>
              {agent.report}
            </Text>
          )}
        </Box>
      )}
      <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" columnGap={1}>
        <Text dimColor tabular size="caption" wrap="truncate-end">
          {figures.join(' · ')}
        </Text>
        {isRunning && (
          <Box flexDirection="row" alignItems="flex-end" height={1}>
            {bars.map(n => (
              <Box width={0.5} height={n === 0 ? 0.1 : 0.3 + (0.7 * n) / peak} backgroundColor={n === 0 ? 'promptBorder' : color} />
            ))}
          </Box>
        )}
      </Box>
    </Box>
  )
}
