// Les morceaux de carte dessinés par la carte animée et par la carte statique.
import type { ClientElements } from 'claude-code'

import type { Agent, Lang, Step } from '../types'
import { GREY, colorOf } from './format'
import { LOCALES } from './locales'
import { callText } from './team'

type Elements = Pick<ClientElements, 'Box' | 'Text'>

/** Vrai dès qu'une réponse de cet agent a été mesurée. */
export const isMeasured = (a: Agent) => a.read + a.wrote + a.reread > 0

/** « 14 appels · ↑ 7,1 k écrits · ↓ 39 k lus · 351 k cache read », aussi la légende de la courbe. */
export const figures = ({ Text }: Elements, agent: Agent, lang: Lang) => {
  const tx = LOCALES[lang]
  const calls = tx.calls(agent.toolCalls)

  if (!isMeasured(agent)) {
    return (
      <Text dimColor tabular size="caption" wrap="truncate-end">
        {calls}
      </Text>
    )
  }

  return (
    <Text tabular size="caption" wrap="truncate-end">
      <Text dimColor>{calls}</Text>
      {agent.wrote > 0 && (
        <Text>
          <Text dimColor> · </Text>
          <Text color={colorOf(agent.name, agent.color)}>↑</Text>
          <Text dimColor> {tx.written(tx.count(agent.wrote))}</Text>
        </Text>
      )}
      {agent.read > 0 && (
        <Text>
          <Text dimColor> · </Text>
          <Text color={GREY}>↓</Text>
          <Text dimColor> {tx.readTokens(tx.count(agent.read))}</Text>
        </Text>
      )}
      {agent.reread > 0 && <Text dimColor> · {tx.reread(tx.count(agent.reread))}</Text>}
    </Text>
  )
}

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

/** Cinq petites barres, autant de colorées que le niveau ; rien si le niveau est inconnu. */
export const effortBars = ({ Text }: Elements, agent: Agent) => {
  const level = EFFORTS.indexOf(agent.effort ?? '') + 1

  return level === 0 ? null : (
    <Text>
      {' '}
      {EFFORTS.map((_, i) => (
        <Text color={i < level ? colorOf(agent.name, agent.color) : 'promptBorder'}>▮</Text>
      ))}
    </Text>
  )
}

/** Gris très léger, lisible sur fond clair comme sombre. */
const BUBBLE = '#8A8A8A1F'

export const stepText = (lang: Lang, step: Step) => (step.think !== undefined ? LOCALES[lang].thinks(step.think) : step.what ? callText(lang, step.what) : '')

/** Une ligne de la bulle ; null : une place réservée, pour que la carte garde sa hauteur. */
export type Line = { text: string; time: string; isCurrent: boolean; isWarning?: boolean } | null

/** Ce que l'agent pense et fait, à part : fond léger, chasse fixe, en retrait. Le terminal n'a que le retrait. */
export const bubble = ({ Box, Text }: Elements, lines: Line[], isTerminal: boolean) => (
  <Box flexDirection="column" marginLeft={2} marginBottom={isTerminal ? 1 : 0.5} paddingX={1} backgroundColor={isTerminal ? undefined : BUBBLE}>
    {lines.map(line =>
      line === null ? (
        <Text mono> </Text>
      ) : (
        <Box flexDirection="row" columnGap={1}>
          <Box width={1} flexShrink={0}>
            <Text mono dimColor={!line.isCurrent}>
              {line.isCurrent ? '›' : '·'}
            </Text>
          </Box>
          <Box flexGrow={1} flexShrink={1} minWidth={0}>
            <Text mono tabular dimColor={!line.isCurrent} color={line.isWarning ? 'warning' : undefined} maxLines={1} wrap="truncate-end">
              {line.text}
            </Text>
          </Box>
          {line.time !== '' && (
            <Box flexShrink={0}>
              <Text mono tabular dimColor={!line.isCurrent}>
                {line.time}
              </Text>
            </Box>
          )}
        </Box>
      ),
    )}
  </Box>
)

/** L'alerte d'échec répété, puis la liste de tâches. */
export const facts = ({ Box, Text }: Elements, agent: Agent, lang: Lang) => {
  const failure = [...agent.failures].reverse().find(f => f.count >= 2)

  return (
    <Box flexDirection="column">
      {failure && (
        <Text color="warning" wrap="truncate-end">
          {LOCALES[lang].sameFailure(failure.count, callText(lang, failure.what))}
        </Text>
      )}
      {agent.tasks.map(t => (
        <Text wrap="truncate-end">
          {t.status === 'completed' ? (
            <Text color="success">☑</Text>
          ) : t.status === 'in_progress' ? (
            <Text color={colorOf(agent.name, agent.color)}>☐</Text>
          ) : (
            <Text dimColor>☐</Text>
          )}{' '}
          <Text dimColor={t.status === 'completed'} weight={t.status === 'in_progress' ? 'semibold' : 'regular'}>
            {t.content.replace(/\s+/g, ' ')}
          </Text>
        </Text>
      ))}
    </Box>
  )
}
