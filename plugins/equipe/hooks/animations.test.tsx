// Les animations du panneau : la courbe qui ne recule pas, le jeton qu'on voit passer, les cartes qui ne sautent pas.
import { expect, mock, test } from 'claude-code/testing'

import { keptCurve } from './curve'
import { position, wire } from './link'

const PANE = {
  plugin: 'equipe',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 50, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const world = (on: any) => {
  const clock = mock.clock(on, { now: Date.now() })

  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('agent.list', () => ({ value: [] }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('agent.spawn', (_: any, e: any) => ({ model: 'claude-sonnet-5-6', agentId: `id-${e.description}` }))
  on('tool.call', () => ({ result: {} }))

  return clock
}

/** Les écritures s'espacent sur l'horloge des tests : la faire avancer les laisse passer. */
const mount = async ($: any, clock: any) => {
  await clock.advance(400)

  return $.ui.mount({ ...PANE, surface: 'desktop' })
}
const curves = async (ui: any) => (await ui.findAll({ type: 'Svg' })).filter((s: any) => s.props.height === 48)

test('une bosse qui dépasse 60 s ne change ni la source ni la légende', () => {
  const activity = { recent: [1000], flow: [{ at: 1000, read: 500, wrote: 200 }] }
  const first = keptCurve('a', activity, 55_000, '#000000', 500, 'fr', true)
  const later = keptCurve('a', activity, 62_000, '#000000', 500, 'fr', true)

  expect(later.alt).toBe(first.alt)
  expect(later.source).toBe(first.source)
  // Le passage à un point par seconde attend le prochain dessin.
  expect(keptCurve('a', activity, 62_100, '#000000', 1000, 'fr', true).source).toBe(first.source)
  // La langue change la légende, donc aussi la source, qui repart de l'heure présente.
  const english = keptCurve('a', activity, 62_200, '#000000', 500, 'en', true)

  expect(english.alt === first.alt).toBe(false)
  expect(english.source === first.source).toBe(false)
})

test('le jeton part et arrive en douceur, à l’aller comme au retour', () => {
  const props = { color: '#123456', label: '', sentAt: 1000, returnedAt: null }
  const at = (ms: number) => position(props, 1000 + ms)!

  expect(position(props, 999)).toBe(null)
  expect(at(0)).toBe(0)
  expect(at(220)).toBeLessThan(0.05)
  expect(Math.round(at(1100) * 100)).toBe(50)
  expect(at(1980)).toBeGreaterThan(0.95)
  expect(position(props, 3200)).toBe(null)

  const back = { ...props, returnedAt: 10_000 }

  expect(position(back, 10_000)).toBe(1)
  expect(Math.round(position(back, 11_100)! * 100)).toBe(50)
  expect(position(back, 12_200)).toBe(null)
})

test('le fil reste coloré, revient en 1,5 s, puis plus rien ne bouge', () => {
  const props = { color: '#123456', label: '', sentAt: 1000, returnedAt: null }

  expect(wire(props, 2100)!.from).toBe(0)
  expect(wire(props, 2100)!.to).toBeGreaterThan(0.4)
  expect(wire(props, 3200)).toEqual({ from: 0, to: 1, fade: 0 })
  expect(wire(props, 4600)!.fade).toBeGreaterThan(0.7)
  expect(wire(props, 4700)).toBe(null)
  // Au retour, la partie parcourue est du côté de l'agent.
  const back = wire({ ...props, returnedAt: 10_000 }, 11_100)!

  expect(back.to).toBe(1)
  expect(back.from).toBeGreaterThan(0.4)
})

test('un agent pas encore nommé ne se montre pas, mais n’est jamais perdu', async ($: any, on: any) => {
  const clock = world(on)

  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await $.turn.start({ text: 'La consigne brute', turnId: 't2', agentId: 'seul' })
  const early = await mount($, clock)

  expect(await early.find({ key: 'card-seul' })).toBe(undefined)
  await early.unmount()
  await clock.advance(1500)
  const late = await mount($, clock)

  expect(await late.find({ key: 'card-seul' })).toBeDefined()
  await late.unmount()
})

test('un agent nommé se montre tout de suite', async ($: any, on: any) => {
  const clock = world(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  await $.turn.start({ text: 'La consigne brute', turnId: 't2', agentId: 'id-Exporteur' })
  await $.agent.spawn({ prompt: 'x', description: 'Exporteur', subagentType: 'equipe:coder' })
  const ui = await mount($, clock)

  expect(await ui.find({ key: 'card-id-Exporteur' })).toBeDefined()
  await ui.unmount()
})

test('en attente, la carte du lead garde sa courbe, donc sa hauteur', async ($: any, on: any) => {
  const clock = world(on)
  await $.turn.start({ text: 'Ajoute un export CSV', turnId: 't1' })
  const { agentId } = await $.agent.spawn({ prompt: 'x', description: 'Exporteur', subagentType: 'equipe:coder' })

  await $.turn.start({ text: 'x', turnId: 't2', agentId })
  const before = await mount($, clock)

  expect((await curves(before)).length).toBe(2)
  await before.unmount()
  await $.turn.complete({ answer: 'J’attends', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' })
  const after = await mount($, clock)

  expect((await curves(after)).length).toBe(2)
  await after.unmount()
})
