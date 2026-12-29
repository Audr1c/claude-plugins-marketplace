import type { ClientSurface } from 'claude-code'

import type { Agent, Lang } from '../types'
import { effortBars, facts, figures } from './facts'
import { STATUS, colorOf, displayName, mix } from './format'
import { LOCALES } from './locales'
import { callText } from './team'

export type CardProps = { lang: Lang; agent: Agent; model: string | null; waitsFor: string | null; hasBars: boolean }

// `live` garde les dernières valeurs reçues : la minuterie, lancée une seule fois, lit toujours les bonnes.
type Live = { props: CardProps; isFocused: boolean; isStill: boolean; drawnSecond: number }
type State = { live: Live; frame: number }

const FRAME_MS = 100
const BREATH_MS = 1600
const QUIET_MS = 90_000
const BARS = 30
const BAR_MS = 2000

/** Terminal : une barre par tranche de 2 s sur la dernière minute, la plus récente à droite. */
const activity = (recent: number[], now: number) => {
  const bars = Array.from({ length: BARS }, () => 0)

  for (const at of recent) {
    // Tranches ancrées sur l'heure absolue : les écarts entre appels ne changent pas d'un dessin à l'autre.
    const i = BARS - 1 - (Math.floor(now / BAR_MS) - Math.floor(at / BAR_MS))

    if (i >= 0 && i < BARS) {
      bars[i] = (bars[i] ?? 0) + 1
    }
  }

  return bars
}

export default function Card(props: CardProps, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  const { lang, agent, model, waitsFor } = props
  const tx = LOCALES[lang]
  const live: Live = surface.state?.live ?? {
    props,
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
      const second = Math.floor(Date.now() / 1000)
      const isRunning = live.props.agent.status === 'running'
      const isOpen = isRunning || live.props.agent.status === 'waiting'
      const isAnimated = live.isFocused && !live.isStill && isRunning

      // Sans animation, une seconde suffit pour la durée ; un agent terminé ne redessine plus rien.
      if (!isAnimated && !(isOpen && second !== live.drawnSecond)) {
        return
      }

      live.drawnSecond = second
      surface.setState({ live, frame: Date.now() })
    })
  }

  const now = Date.now()
  const color = colorOf(agent.name, agent.color)
  const isRunning = agent.status === 'running'
  const isWaiting = agent.status === 'waiting'
  const status = STATUS[agent.status]
  const word = tx.status[agent.status]
  const current = agent.active[agent.active.length - 1]
  // Une phase connue veut dire que le flux est ouvert : le modèle travaille.
  const isQuiet = isRunning && !current && !waitsFor && !agent.phase && now - agent.lastAt > QUIET_MS
  const isBreathing = isRunning && !isQuiet && !surface.isMotionReduced
  const breath = isBreathing ? (1 - Math.cos((2 * Math.PI * (now % BREATH_MS)) / BREATH_MS)) / 2 : 0
  const bars = props.hasBars && isRunning ? activity(agent.recent, now) : []

  const doing = waitsFor
    ? tx.waitingFor(waitsFor)
    : current
      ? `${callText(lang, current.what)} · ${tx.duration(now - current.since)}`
      : isQuiet
        ? tx.quiet(tx.duration(now - agent.lastAt))
        : isWaiting
          ? word
          : agent.phase
            ? tx.phase[agent.phase]
            : tx.waitingForModel

  return (
    <Box flexDirection="column" width="100%">
      <Box flexDirection="row" justifyContent="space-between" columnGap={1}>
        <Text wrap="truncate-end">
          <Text color={isRunning ? mix(color, '#8A8A8A', breath * 0.8) : status.color}>{status.icon}</Text>{' '}
          <Text color={color} weight="semibold">
            {displayName(lang, agent.name)}
          </Text>
          {model && <Text dimColor> {model}</Text>}
          {effortBars(surface.elements, agent)}
        </Text>
        <Text tabular dimColor={!isRunning}>
          {tx.duration((agent.endedAt ?? now) - agent.startedAt)}
        </Text>
      </Box>
      {agent.task !== '' && <Text maxLines={2}>{agent.task}</Text>}
      {isRunning || isWaiting ? (
        <Text tabular dimColor={!isQuiet} color={isQuiet ? 'warning' : undefined} maxLines={1} wrap="truncate-end">
          {doing}
        </Text>
      ) : (
        <Box flexDirection="column">
          <Text color={status.color}>{word}</Text>
          {agent.report && (
            <Text dimColor maxLines={6}>
              {agent.report}
            </Text>
          )}
        </Box>
      )}
      {facts(surface.elements, agent, lang)}
      <Box flexDirection="row" justifyContent="space-between" alignItems="flex-end" columnGap={1}>
        {figures(surface.elements, agent, lang)}
        {bars.length > 0 && (
          <Box flexDirection="row" alignItems="flex-end" height={1}>
            {bars.map(n => (
              <Box width={0.5} height={n === 0 ? 0.1 : 0.3 + 0.7 * Math.min(1, n / 3)} backgroundColor={n === 0 ? 'promptBorder' : color} />
            ))}
          </Box>
        )}
      </Box>
    </Box>
  )
}
