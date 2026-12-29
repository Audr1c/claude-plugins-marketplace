import type { ClientSurface } from 'claude-code'

import type { Lang, Span } from '../types'
import { NAME_WIDTH, colorOf, displayName } from './format'
import { LOCALES } from './locales'
import { track } from './team'

export type TimelineProps = {
  lang: Lang
  /** Les pistes du terminal. Au bureau, le panneau les dessine lui-même en images : liste vide. */
  rows: { name: string; color?: string; spans: Span[] }[]
  from: number
  /** La dernière fin ; null tant qu'un agent travaille. */
  end: number | null
}

type State = { live: { props: TimelineProps; isFocused: boolean }; frame: number }

export default function Timeline(props: TimelineProps, surface: ClientSurface<State>) {
  const { Box, Text } = surface.elements
  const live = surface.state?.live ?? { props, isFocused: true }

  live.props = props
  live.isFocused = surface.isWindowFocused

  if (surface.state === undefined) {
    surface.setState({ live, frame: 0 })
    surface.every(1000, () => {
      if (live.props.end === null && live.isFocused) {
        surface.setState({ live, frame: Date.now() })
      }
    })
  }

  const end = props.end ?? Date.now()

  return (
    <Box flexDirection="column" width="100%">
      <Box flexDirection="row" justifyContent="space-between">
        <Text weight="semibold">{LOCALES[props.lang].timeline}</Text>
        <Text dimColor tabular>
          {LOCALES[props.lang].duration(end - props.from)}
        </Text>
      </Box>
      {props.rows.map(row => (
        <Box flexDirection="row" columnGap={1} height={1} alignItems="center">
          <Box width={NAME_WIDTH} flexShrink={0}>
            <Text color={colorOf(row.name, row.color)} wrap="truncate-end">
              {displayName(props.lang, row.name)}
            </Text>
          </Box>
          <Box flexDirection="row" flexGrow={1} minWidth={0} alignItems="center">
            {track(row.spans, props.from, end).map(p => {
              // Au terminal, une case ne s'amincit pas : l'attente est un trait dessiné.
              // Une case ne se coupe pas : une période affichée en prend au moins une, le vide cède la place.
              if (p.kind === 'waiting') {
                return (
                  <Box width={`${p.width}%`} minWidth={1} flexShrink={0} height={1} overflow="hidden">
                    <Text color={colorOf(row.name, row.color)} wrap="clip">
                      {'─'.repeat(200)}
                    </Text>
                  </Box>
                )
              }

              return p.kind === null ? (
                <Box width={`${p.width}%`} height={1} />
              ) : (
                <Box width={`${p.width}%`} minWidth={1} flexShrink={0} height={1} backgroundColor={colorOf(row.name, row.color)} />
              )
            })}
          </Box>
        </Box>
      ))}
    </Box>
  )
}
