import { expect, test } from 'claude-code/testing'

import { parseLevel } from './register'

const PANE = {
  plugin: 'reglages',
  component: 'Pane',
  requestId: 'reglages',
  props: {
    title: 'Réglages',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('les arguments des skills donnent le bon niveau', async () => {
  expect(parseLevel('implication', 'high', 1)).toBe(2)
  expect(parseLevel('implication', 'très élevé', 1)).toBe(3)
  expect(parseLevel('implication', 'Extra High', 1)).toBe(3)
  expect(parseLevel('explication', 'à fond', 1)).toBe(4)
  expect(parseLevel('explication', 'plus', 1)).toBe(2)
  expect(parseLevel('explication', 'beaucoup moins', 3)).toBe(1)
  expect(parseLevel('explication', 'moins', 0)).toBe(0)
  expect(parseLevel('challenge', '50 %', 1)).toBe(1)
  expect(parseLevel('challenge', '3', 1)).toBe(3)
  expect(parseLevel('challenge', 'pas de débat', 2)).toBe(0)
  expect(parseLevel('challenge', '', 2)).toBe(null)
})

test('un skill chargé change le pied du prompt', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('tool.call', () => ({ result: {} }))
  on('session.append', (_, e, next) => next(e))

  await $.tool.call({ tool: 'Skill', skill: 'challenge', args: 'high' })
  await $.tool.call({ tool: 'Skill', skill: 'implication', args: 'très élevé' })

  const ui = await $.ui.mount({
    plugin: 'reglages',
    component: 'SessionMode',
    requestId: 'mode',
    surface: 'desktop',
    props: { modes: [] },
  })
  // Implication xhigh, explication medium, challenge high ; ⚙ ouvre le panneau.
  expect((await ui.find({ type: 'Text', text: '⡇' }))?.text).toBe('⡇')
  expect((await ui.find({ type: 'Text', text: '⡄' }))?.text).toBe('⡄')
  expect((await ui.find({ type: 'Text', text: '⡆' }))?.text).toBe('⡆')
  expect((await ui.find({ key: 'footer-panel' }))?.text).toBe('⚙')
  await ui.unmount()
})

test('un clic prévient Claude, un skill non', async ($, on) => {
  const notes: string[] = []
  on('tool.call', () => ({ result: {} }))
  on('prompt.submit', (_, e) => e)
  on('session.append', (_, e, next) => {
    notes.push(JSON.stringify(e))

    return next(e)
  })

  await $.tool.call({ tool: 'Skill', skill: 'challenge', args: 'ultra' })
  expect(notes.length).toBe(0)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^Challenge/ }))?.text).toBe('Challenge · ultra (80 %)')
  await ui.press({ key: 'challenge-low' })
  await ui.press({ key: 'implication-high' })
  await ui.press({ key: 'challenge-xhigh' })
  expect((await ui.find({ type: 'Text', text: /^Challenge/ }))?.text).toBe('Challenge · xhigh (70 %)')
  // Rien n'est envoyé avant le message de l'utilisateur, puis une seule note avec l'état final.
  expect(notes.length).toBe(0)
  await $.prompt.submit({ text: 'suite' })
  expect(notes.length).toBe(1)
  expect(notes[0]).toContain('Implication high · Explication medium · Challenge xhigh (70 %)')
  await ui.unmount()
})
