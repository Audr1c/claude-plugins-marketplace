// Les morceaux de carte dessinés par la carte animée et par la carte statique.
import type { ClientElements } from 'claude-code'

import type { Agent, Lang } from '../types'
import { GREY, colorOf } from './format'
import { LOCALES } from './locales'
import { callText } from './team'

type Elements = Pick<ClientElements, 'Box' | 'Text'>

/** Vrai dès qu'une réponse de cet agent a été mesurée. */
export const isMeasured = (a: Agent) => a.read + a.wrote + a.reread > 0

/** « 14 appels · ↑ 7,1 k écrits · ↓ 39 k lus · 351 k relus », aussi la légende de la courbe. */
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
