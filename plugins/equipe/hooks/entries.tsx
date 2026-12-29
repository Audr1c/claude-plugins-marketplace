// Les lignes des derniers événements, dessinées par le journal animé et par le panneau statique.
import type { ClientElements } from 'claude-code'

import type { Lang, LogEntry, LogKind } from '../types'
import { colorOf, displayName } from './format'
import { LOCALES } from './locales'
import { callText } from './team'

type Elements = Pick<ClientElements, 'Box' | 'Text'>

export type Entry = Omit<LogEntry, 'id'>

const LOG_COLOR: Record<LogKind, string> = {
  spawn: 'inactive',
  done: 'success',
  failed: 'error',
  stopped: 'warning',
  // Un outil raté n'arrête pas l'agent.
  error: 'warning',
}

const clock = (at: number) => {
  const d = new Date(at)

  return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0')).join(':')
}

/** Une colonne par champ : les largeurs s'ajustent seules. */
export const columns = ({ Box, Text }: Elements, entries: Entry[], lang: Lang, chosen: Record<string, string> = {}) => {
  const tx = LOCALES[lang]
  const detail = (l: Entry) => {
    const text = l.call ? callText(lang, l.call) : l.text

    return (
      <Text wrap="truncate-end">
        {l.by !== undefined && <Text color={colorOf(l.by, chosen[l.by] ?? l.byColor)}>{tx.by(displayName(lang, l.by))}</Text>}
        <Text dimColor>
          {l.by !== undefined && text !== '' ? ' · ' : ''}
          {text || (l.by === undefined ? ' ' : '')}
        </Text>
      </Text>
    )
  }

  return (
    <Box flexDirection="row" columnGap={2}>
      <Box flexDirection="column" flexShrink={0}>
        {entries.map(l => (
          <Text dimColor tabular wrap="truncate-end">
            {clock(l.at)}
          </Text>
        ))}
      </Box>
      <Box flexDirection="column" flexShrink={0}>
        {entries.map(l => (
          <Text color={colorOf(l.name, chosen[l.name] ?? l.color)} wrap="truncate-end">
            {displayName(lang, l.name)}
          </Text>
        ))}
      </Box>
      <Box flexDirection="column" flexShrink={0}>
        {entries.map(l => (
          <Text color={LOG_COLOR[l.kind]} wrap="truncate-end">
            {tx.log[l.kind]}
          </Text>
        ))}
      </Box>
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
        {entries.map(l =>
          l.times === undefined ? (
            detail(l)
          ) : (
            // Le compteur a sa propre case : la troncature du texte ne l'atteint pas.
            <Box flexDirection="row" columnGap={1}>
              <Box flexShrink={1} minWidth={0}>
                {detail(l)}
              </Box>
              <Box flexShrink={0}>
                <Text weight="semibold">×{l.times}</Text>
              </Box>
            </Box>
          ),
        )}
      </Box>
    </Box>
  )
}
