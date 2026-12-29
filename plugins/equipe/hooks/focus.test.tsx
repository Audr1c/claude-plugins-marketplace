// Un contrôle cliqué garde le focus, qui peut contribuer aux sauts sans les expliquer tous (voir `steady.ts`) : lui seul change de clé.
import { expect, test } from 'claude-code/testing'

import { NO_PRESSES, PRESSED_MAX, countPress, freshControls } from './fresh'

test('un appui renouvelle la clé du contrôle, et d’aucun autre', () => {
  const once = countPress(NO_PRESSES, 'older')
  const drawn = freshControls(once, async () => {})

  expect([drawn.button('older', () => {}).key, drawn.button('newer', () => {}).key]).toEqual(['older~1', 'newer'])
  expect(freshControls(countPress(once, 'newer'), async () => {}).button('older', () => {}).key).toBe('older~1')
  expect(freshControls(countPress(once, 'older'), async () => {}).select('older', () => {}).key).toBe('older~2')
})

test('la mémoire des appuis reste bornée, et une clé servie ne revient pas', () => {
  let presses = NO_PRESSES

  for (let i = 0; i <= PRESSED_MAX + 5; i++) {
    presses = countPress(presses, `fold-${i}`)
  }

  expect(Object.keys(presses.keys).length).toBe(PRESSED_MAX)
  expect(presses.keys['fold-0']).toBe(undefined)
  expect(countPress(presses, 'fold-0').keys['fold-0']).toBe(PRESSED_MAX + 7)
})

test('la clé est renouvelée avant une action qui échoue, et jamais au terminal', async () => {
  const renewed: string[] = []
  const fresh = freshControls(NO_PRESSES, async key => void renewed.push(key))
  const press = fresh.button('view', () => {
    throw new Error('non')
  }).onPress

  await expect(press({ surface: 'desktop' } as any)).rejects.toThrow('non')
  await fresh.button('fold', () => {}).onPress({ surface: 'terminal' } as any)
  await fresh.select('parallel', () => {}).onSelect('2', { surface: 'desktop' } as any)
  expect(renewed).toEqual(['view', 'parallel'])
})
