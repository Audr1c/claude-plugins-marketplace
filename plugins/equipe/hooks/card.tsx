import type { ClientSurface } from 'claude-code'

import type { Agent, Call, Lang } from '../types'
import { bubble, effortBars, facts, figures, stepText } from './facts'
import type { Line } from './facts'
import { STATUS, colorOf, displayName, mix } from './format'
import { LOCALES } from './locales'
import { callText } from './team'

/** `room` : la place laissée au bout de la première ligne pour les boutons que le panneau pose par-dessus. */
export type CardProps = { lang: Lang; agent: Agent; model: string | null; waitsFor: string | null; hasBars: boolean; room: number }

// `live` garde les dernières valeurs reçues : la minuterie, lancée une seule fois, lit toujours les bonnes.
type Live = { props: CardProps; isFocused: boolean; isBreathing: boolean; drawn: string }
type State = { live: Live; frame: number }

const FRAME_MS = 100
const BREATH_MS = 1600
/** La respiration en quatre paliers : le panneau n'est redessiné que quand la couleur change. */
const BREATH = [0, 0.5, 1, 0.5]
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

const breathAt = (now: number) => BREATH[Math.floor((now % BREATH_MS) / (BREATH_MS / BREATH.length))] ?? 0

/** Ce qui change avec le temps : les secondes affichées et le palier. Vide pour un agent terminé. */
const stamp = ({ agent }: CardProps, now: number, isBreathing: boolean) => {
  if (agent.status !== 'running' && agent.status !== 'waiting') {
    return ''
  }

  const current = agent.active[agent.active.length - 1]
  // Comptées depuis le départ, comme les durées affichées : la frise change au même moment.
  const seconds = (since: number) => Math.floor((now - since) / 1000)

  return `${seconds(agent.startedAt)} ${seconds(current ? current.since : agent.lastAt)} ${isBreathing ? breathAt(now) : 0}`
}

export default function Card(props: CardProps, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  const { lang, agent, model, waitsFor } = props
  const tx = LOCALES[lang]
  const live: Live = surface.state?.live ?? {
    props,
    isFocused: true,
    isBreathing: false,
    drawn: '',
  }

  live.props = props
  live.isFocused = surface.isWindowFocused

  if (surface.state === undefined) {
    surface.setState({ live, frame: 0 })
    surface.every(FRAME_MS, () => {
      const now = Date.now()

      if (stamp(live.props, now, live.isBreathing && live.isFocused) !== live.drawn) {
        surface.setState({ live, frame: now })
      }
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
  const breath = isBreathing ? breathAt(now) : 0

  live.isBreathing = isBreathing
  live.drawn = stamp(props, now, isBreathing && surface.isWindowFocused)

  const bars = props.hasBars && isRunning ? activity(agent.recent, now) : []
  const thought = agent.phase === 'thinking' ? agent.steps.find(s => s.think !== undefined && s.until === null) : undefined

  const doing = waitsFor
    ? tx.waitingFor(waitsFor)
    : current
      ? callText(lang, current.what)
      : isQuiet
        ? tx.quiet(tx.duration(now - agent.lastAt))
        : isWaiting
          ? word
          : thought
            ? stepText(lang, thought)
            : agent.phase
              ? tx.phase[agent.phase]
              : tx.waitingForModel

  // Une délégation part en arrière-plan : sa durée ne dit rien.
  const timeOf = ({ what, since }: { what?: Call; since: number }, until: number) => (what?.kind === 'delegate' ? '' : tx.duration(until - since))
  const past = (steps: typeof agent.steps): Line[] => steps.map(s => ({ text: stepText(lang, s), time: timeOf(s, s.until ?? now), isCurrent: false }))
  let lines: Line[] = past(agent.steps)

  if (isRunning || isWaiting) {
    const running = waitsFor ? undefined : (current ?? thought)
    const before = past(agent.steps.filter(s => s.id !== running?.id).slice(-2))

    lines = [
      // Dès la première étape connue, trois lignes : la carte ne change plus de hauteur.
      ...(agent.steps.length > 0 ? Array.from({ length: 2 - before.length }, () => null) : []),
      ...before,
      { text: doing, time: running ? timeOf(running, now) : '', isCurrent: true, isWarning: isQuiet },
    ]
  }

  return (
    <Box flexDirection="column" width="100%">
      <Box flexDirection="row" justifyContent="space-between" columnGap={1} paddingRight={props.room}>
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
      {lines.length > 0 && bubble(surface.elements, lines, props.hasBars)}
      {!isRunning && !isWaiting && (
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
