/** Les trois réglages de collaboration. */
export type Axis = 'implication' | 'explication' | 'challenge'

/** Un niveau par axe : 0 low, 1 medium, 2 high, 3 xhigh, 4 ultra. */
export type Levels = Record<Axis, number>

declare module 'claude-code' {
  interface PluginState {
    reglages: {
      levels: Levels
      /** Un changement fait à la souris attend d'être signalé à Claude au prochain message. */
      pending: boolean
    }
  }
}
