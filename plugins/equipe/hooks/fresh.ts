// Un contrôle cliqué garde le focus, et l'application maintient à l'écran ce qui a le focus : le panneau
// tremblait au défilement. L'API n'a rien pour rendre le focus ; une nouvelle clé en fait un autre contrôle.
// Elle n'a rien non plus pour distinguer le clavier de la souris : seul le terminal, qui se pilote au clavier, est épargné.
import type { UiPressArgument, UiSelectArgument } from 'claude-code'

import type { Presses } from '../types'

/** Contrôles retenus ; au-delà, le plus ancien reprend sa clé d'origine. */
export const PRESSED_MAX = 64
export const NO_PRESSES: Presses = { total: 0, keys: {} }

/** Le numéro vient d'un total : une clé déjà servie ne revient pas. */
export const countPress = ({ total, keys }: Presses, key: string): Presses => {
  const { [key]: _, ...others } = keys

  return { total: total + 1, keys: { ...Object.fromEntries(Object.entries(others).slice(1 - PRESSED_MAX)), [key]: total + 1 } }
}

/** La clé et le geste d'un contrôle, à étaler sur un `Button` ou un `Select`. */
export const freshControls = ({ keys }: Presses, renew: (key: string) => Promise<unknown>) => {
  const keyed = (key: string) => (keys[key] === undefined ? key : `${key}~${keys[key]}`)

  /** Avant l'action : une action longue ou qui échoue renouvelle aussi la clé. */
  const used = async (key: string, surface: string | undefined) => {
    if (surface === 'terminal') {
      return
    }

    try {
      await renew(key)
    } catch {
      // L'action passe avant.
    }
  }

  return {
    button: (key: string, act: (press: UiPressArgument) => unknown) => ({
      key: keyed(key),
      onPress: async (press: UiPressArgument) => {
        await used(key, press?.surface)
        await act(press)
      },
    }),
    select: (key: string, act: (value: string) => unknown) => ({
      key: keyed(key),
      onSelect: async (value: string, e: UiSelectArgument) => {
        await used(key, e?.surface)
        await act(value)
      },
    }),
  }
}

export type Fresh = ReturnType<typeof freshControls>
