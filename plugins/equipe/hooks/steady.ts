// L'application remonte parfois le panneau 30 à 100 ms après un clic, ou ramène chaque descente en haut.
// La cause est du côté de l'application et n'est pas établie : ce module remet seulement la position d'avant.
// Deux sauts vers le haut que personne n'a demandés sont corrigés : juste après un clic, et juste après une
// descente. Tout le reste passe tel quel, et seul le panneau de ce plugin est concerné.
import type { Register } from 'claude-code'

export const GUARD_MS = 250
export const BOUNCE_MS = 100
export const MAX_BOUNCES = 5
const BOUNCE_RESET_MS = 300

/**
 * Dernière position connue et instant du clic qui arme le garde-fou. `downAt` : dernière descente, tant
 * qu'aucun autre mouvement n'a été accepté. `bounces` : retours corrigés de suite.
 */
type Guard = { offset?: number; armedAt?: number; downAt?: number; bounces: number; bouncedAt?: number }

/** `pane` : le `requestId` du panneau à garder. `now` : l'horloge, remplaçable dans les tests. */
export const steady = (on: Parameters<Register>[0], pane: string, now: () => number = () => Date.now()) => {
  const guard: Guard = { bounces: 0 }

  const isOwn = (e: { component: string; requestId: string }) => e.component === 'Pane' && e.requestId === pane

  // Sans filtre : l'événement ne porte pas de nom de plugin.
  on('ui.scroll', async (_$, e, next) => {
    if (!isOwn(e)) {
      return next(e)
    }

    const t = now()
    let fixedTo: number | undefined

    try {
      if (guard.bouncedAt !== undefined && t - guard.bouncedAt >= BOUNCE_RESET_MS) {
        guard.bounces = 0
        guard.bouncedAt = undefined
      }

      if (e.origin.kind === 'person' && e.by < 0) {
        const isAfterClick = guard.armedAt !== undefined && t - guard.armedAt < GUARD_MS
        const isBounce = guard.downAt !== undefined && t - guard.downAt < BOUNCE_MS && guard.bounces < MAX_BOUNCES
        const before = guard.offset ?? e.offset - e.by
        const target = Math.max(0, Math.min(before, e.contentRows - e.bodyRows))

        if ((isAfterClick || isBounce) && target !== e.offset) {
          fixedTo = target

          if (isAfterClick) {
            guard.armedAt = undefined
          } else {
            guard.bounces += 1
            guard.bouncedAt = t
            guard.downAt = t
          }
        }
      }
    } catch {
      // Le garde-fou ne doit casser aucun défilement.
    }

    const result = await next(fixedTo === undefined ? e : { ...e, offset: fixedTo })

    if (!result?.deny) {
      // Une correction ne change pas le sens ; tout autre mouvement accepté, si.
      if (fixedTo === undefined) {
        const isDown = e.origin.kind === 'person' && e.by > 0

        if (isDown && guard.offset !== undefined && e.offset > guard.offset) {
          guard.bounces = 0
        }

        guard.downAt = isDown ? t : undefined
      }

      guard.offset = fixedTo ?? e.offset
    }

    return result
  })

  // Un clic dans le vide seulement : au clavier, le focus porte un `element`, et Tab vers un bouton plus
  // haut doit pouvoir faire remonter le panneau.
  on('ui.focus', { plugin: '*' }, async (_$, e, next) => {
    if (isOwn(e) && e.origin.kind === 'person' && e.element === undefined) {
      guard.armedAt = now()
    }

    return next(e)
  })

  // Armé avant `next` : l'action du bouton peut durer.
  on('ui.press', { plugin: '*' }, async (_$, e, next) => {
    if (isOwn(e)) {
      guard.armedAt = now()
    }

    return next(e)
  })
}
