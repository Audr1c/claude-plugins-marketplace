// La section « Couleurs » du panneau.
import type { ClientElements } from 'claude-code'

import type { Lang } from '../types'
import { SWATCHES } from './colors'
import type { Chosen } from './colors'
import { colorOf, displayName } from './format'
import { LOCALES } from './locales'

type Elements = Pick<ClientElements, 'Box' | 'Button' | 'Text'>

/** Au-delà, les membres se règlent par commande : le panneau a une taille limitée. */
const MEMBERS_MAX = 10

export const colorSettings = (
  { Box, Button, Text }: Elements,
  { lang, roles, members, chosen, choose, reset, close }: {
    lang: Lang
    roles: string[]
    members: string[]
    chosen: Chosen
    choose: (name: string, color: string | null) => Promise<void>
    reset: () => Promise<void>
    close: () => Promise<unknown>
  },
) => {
  const tx = LOCALES[lang]

  return (
    <Box flexDirection="column" rowGap={1}>
      <Box flexDirection="row" justifyContent="space-between" alignItems="center">
        <Text weight="semibold">{tx.colors}</Text>
        <Button key="colors-close" onPress={close}>
          {tx.close}
        </Button>
      </Box>
      {[...roles, ...members.slice(0, MEMBERS_MAX)].map(name => {
        const active = colorOf(name, chosen[name])

        return (
          <Box key={`colors-${name}`} flexDirection="column">
            <Box flexDirection="row" alignItems="center" columnGap={2}>
              <Text color={active} weight="semibold">
                {displayName(lang, name)}
              </Text>
              {/* Une couleur tapée à la main n'a pas de pastille : son code la désigne. */}
              {!SWATCHES.includes(active) && <Text dimColor>✓ {active}</Text>}
              {chosen[name] !== undefined && (
                <Button key={`default-${name}`} onPress={() => choose(name, null)}>
                  {tx.byDefault}
                </Button>
              )}
            </Box>
            <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
              {SWATCHES.map(color => (
                <Button key={`swatch-${name}-${color}`} plain onPress={() => choose(name, color)}>
                  {/* La couleur active se reconnaît aussi à sa forme. */}
                  <Text color={color}>{color === active ? '✓' : '●'}</Text>
                </Button>
              ))}
            </Box>
          </Box>
        )
      })}
      {members.length > MEMBERS_MAX && <Text dimColor>{tx.moreMembers(members.length - MEMBERS_MAX)}</Text>}
      {Object.keys(chosen).length > 0 && (
        <Box flexDirection="row">
          <Button key="reset-colors" onPress={reset}>
            {tx.resetColors}
          </Button>
        </Box>
      )}
    </Box>
  )
}
