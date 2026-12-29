import type { ClientSurface } from 'claude-code'

import type { Lang } from '../types'
import { columns } from './entries'
import type { Entry } from './entries'

/** `chosen` : les couleurs choisies, envoyées une fois plutôt qu'à chaque ligne. */
export type JournalProps = { lang: Lang; entries: Entry[]; chosen: Record<string, string> }

// Dessiné à part : le panneau ne transporte que les données, bien plus courtes que leur dessin.
export default function Journal(props: JournalProps, surface: ClientSurface) {
  return columns(surface.elements, props.entries, props.lang, props.chosen)
}
