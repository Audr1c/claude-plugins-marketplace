// Le garde-fou de défilement : les deux sauts corrigés, et tout ce qui doit passer tel quel.
import { expect, test } from 'claude-code/testing'

import { steady } from './steady'

const PANE = 'usage-bars'

// Un banc avec une horloge à la main : chaque geste est joué à l'instant `at`.
const bench = () => {
  let now = 0
  const hooks = new Map<string, any>()
  steady(((event: string, a: any, b?: any) => hooks.set(event, b ?? a)) as any, PANE, () => now)
  const run = async (name: string, at: number, e: object) => {
    let got: any
    now = at
    await hooks.get(name)({}, { component: 'Pane', requestId: PANE, ...e }, async (x: unknown) => ((got = x), {}))

    return got
  }

  return {
    press: (at: number, more: object = {}) => run('ui.press', at, { plugin: PANE, element: 'k', ...more }),
    // Sans `element` : un clic dans le vide.
    focus: (at: number, more: object = {}) => run('ui.focus', at, { origin: { kind: 'person' }, ...more }),
    // Rend l'offset transmis à `next`.
    scroll: async (at: number, offset: number, by: number, more: object = {}): Promise<number> =>
      (await run('ui.scroll', at, { offset, by, bodyRows: 10, contentRows: 40, origin: { kind: 'person' }, ...more })).offset,
  }
}

test('steady : le saut après un clic est ramené à la position d’avant', async () => {
  const { press, scroll } = bench()
  await scroll(0, 6, 6)
  await press(1000)

  expect(await scroll(1040, 0, -6)).toBe(6)
})

test('steady : sans position connue, l’offset moins `by` sert, borné au contenu', async () => {
  const first = bench()
  await first.press(1000)

  expect(await first.scroll(1030, 1, -3)).toBe(4)

  // `0 - (-50)` dépasse la dernière position possible, 40 - 10.
  const second = bench()
  await second.press(1000)

  expect(await second.scroll(1030, 0, -50)).toBe(30)
})

test('steady : le saut après un clic dans le vide est corrigé, pas après un focus de plugin', async () => {
  const { focus, scroll } = bench()
  await scroll(0, 6, 6)
  await focus(1000, { origin: { kind: 'plugin', name: 'x' } })

  expect(await scroll(1100, 5, -1)).toBe(5)

  await focus(2000)

  expect(await scroll(2100, 0, -5)).toBe(5)
})

test('steady : Tab vers un élément, la remontée passe', async () => {
  const { focus, scroll } = bench()
  await scroll(0, 6, 6)
  await focus(1000, { plugin: PANE, element: 'k' })

  expect(await scroll(1040, 0, -6)).toBe(0)
})

test('steady : 300 ms après le clic, ou vers le bas, rien ne change', async () => {
  const { press, scroll } = bench()
  await scroll(0, 6, 6)
  await press(1000)

  expect(await scroll(1300, 4, -2)).toBe(4)

  await press(2000)

  expect(await scroll(2050, 7, 3)).toBe(7)
})

test('steady : une seule correction par clic', async () => {
  const { press, scroll } = bench()
  await scroll(0, 6, 6)
  await press(1000)

  expect(await scroll(1030, 0, -6)).toBe(6)
  expect(await scroll(1060, 0, -6)).toBe(0)
})

test('steady : un retour 20 ms après une descente est corrigé, et le suivant aussi', async () => {
  const { scroll } = bench()
  await scroll(1000, 2, 2)

  expect(await scroll(1020, 0, -2)).toBe(2)
  // 110 ms après la descente, mais 90 ms après la correction.
  expect(await scroll(1110, 0, -2)).toBe(2)
})

test('steady : un demi-tour 300 ms après la descente passe tel quel', async () => {
  const { scroll } = bench()
  await scroll(1000, 2, 2)

  expect(await scroll(1300, 0, -2)).toBe(0)
})

test('steady : au plus 5 retours corrigés de suite, puis le suivant passe', async () => {
  const { scroll } = bench()
  await scroll(1000, 2, 2)

  // Descente sans progrès puis retour : le compteur continue.
  for (let i = 0; i < 5; i++) {
    expect(await scroll(1020 + i * 40, 0, -2)).toBe(2)
    await scroll(1040 + i * 40, 2, 2)
  }

  expect(await scroll(1220, 0, -2)).toBe(0)
  expect(await scroll(1240, 0, -1)).toBe(0)
  // Une descente au-delà de la position connue remet le compteur à zéro.
  await scroll(1260, 2, 2)

  expect(await scroll(1280, 0, -2)).toBe(2)
})

test('steady : après 300 ms sans correction, le compteur repart de zéro', async () => {
  const { scroll } = bench()
  await scroll(1000, 2, 2)

  for (let i = 0; i < 5; i++) {
    expect(await scroll(1020 + i * 20, 0, -2)).toBe(2)
  }

  await scroll(1500, 2, 2)

  expect(await scroll(1520, 0, -2)).toBe(2)
})

test('steady : une montée continue, sans descente avant, passe telle quelle', async () => {
  const { scroll } = bench()

  expect(await scroll(1000, 8, -2)).toBe(8)
  expect(await scroll(1020, 6, -2)).toBe(6)
  expect(await scroll(1040, 4, -2)).toBe(4)
})

test('steady : le panneau d’un autre plugin n’est jamais touché', async () => {
  const { press, focus, scroll } = bench()
  const other = { requestId: 'autre' }
  await scroll(0, 6, 6, other)
  await press(1000, other)
  await focus(1000, other)

  expect(await scroll(1030, 0, -6, other)).toBe(0)

  await scroll(2000, 6, 6, other)

  expect(await scroll(2020, 0, -6, other)).toBe(0)

  // Un clic sur le panneau du plugin n'arme rien chez le voisin.
  await press(3000)

  expect(await scroll(3030, 0, -6, other)).toBe(0)
})
