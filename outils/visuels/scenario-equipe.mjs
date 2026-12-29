// A fictitious team session for the equipe images: the events that harness.mjs replays through the mod's real handlers.
// Nothing here is real data; the panel then shows whatever the mod's code makes of these events.

// Model windows, as the application's agent list gives them; each agent sheet then sets its own compaction limit.
const WINDOWS = { opus: 1_000_000, sonnet: 1_000_000, haiku: 200_000 }
const MODELS = { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5' }
const PLAN = 'mcp__ccd_turn__update_plan'

// Everything the session says, in both of the mod's languages. `translator` is a member added by the user (equipe-<name>).
const TEXTS = {
  en: {
    request: 'Add a CSV export and update the documentation',
    plan: ['Find the existing export code', 'Choose the CSV file format', 'Write the export and its tests', 'Update the documentation'],
    scout: 'Find the existing export code',
    translator: ['equipe-translator', 'Translate the report help into Spanish', 'docs/help.md', 'docs/help.es.md'],
    coder: 'Write the CSV export for reports, with its tests',
    writer: 'Document the CSV export',
    checker: 'Run the whole test suite',
    tests: 'Run the export tests',
    types: 'Check the types',
    guide: 'docs/reports.md',
  },
  fr: {
    request: 'Ajoute un export CSV et mets à jour la documentation',
    plan: ["Repérer le code d'export existant", 'Choisir le format du fichier CSV', "Écrire l'export et ses tests", 'Mettre à jour la documentation'],
    scout: "Trouver le code d'export existant",
    translator: ['equipe-traducteur', "Traduire l'aide des rapports en anglais", 'docs/aide.md', 'docs/aide.en.md'],
    coder: "Écrire l'export CSV des rapports, avec ses tests",
    writer: "Documenter l'export CSV",
    checker: 'Lancer toute la suite de tests',
    tests: "Lance les tests de l'export",
    types: 'Vérifie les types',
    guide: 'docs/rapports.md',
  },
}

/** `now`: the time of the picture (ms). Returns the parts of a harness scenario, told in `lang`. */
export const equipeScenario = (now, lang) => {
  const tx = TEXTS[lang]
  const [translator, translation, source, translated] = tx.translator
  const START = now - 250_000
  const events = []
  const agents = []
  let serial = 0

  const add = (s, event, e, more = {}) => events.push({ at: START + s * 1000, event, e, ...more })
  const who = id => (id === null ? {} : { agentId: id })

  /** One model response: new tokens read (`fresh`), written (`wrote`), and re-read from the cache. */
  const step = (s, id, effort, fresh, wrote, cached, sum) => {
    const usage = { input_tokens: 20, cache_creation_input_tokens: fresh - 20, cache_read_input_tokens: cached, output_tokens: wrote }
    if (sum) {
      sum.fresh += fresh
      sum.wrote += wrote
    }
    add(s, 'turn.step', { ...who(id), effort }, { chunks: [{ kind: 'thinking' }, { kind: 'tool' }], result: { usage } })
  }

  const tool = (s, id, name, input, more) => add(s, 'tool.call', { ...who(id), tool: name, tool_use_id: `call-${++serial}`, ...input }, more)

  /** An Edit or a Write with its patch: `added` lines in, `removed` lines out. */
  const edit = (s, id, path, added, removed = 0, name = 'Edit') =>
    tool(s, id, name, { file_path: `/demo/${path}` }, {
      result: { result: { filePath: `/demo/${path}`, structuredPatch: [{ lines: [...Array(added).fill('+ '), ...Array(removed).fill('- ')] }] } },
    })

  const read = (s, id, path) => tool(s, id, 'Read', { file_path: `/demo/${path}` })
  const bash = (s, id, description, isError = false) => tool(s, id, 'Bash', { description, command: 'npm test' }, { result: { result: {}, isError } })

  const spawn = (s, id, type, family, description, parent = null) => {
    agents.push({ id, type, parentId: parent ?? 'lead', model: MODELS[family], contextWindowSize: WINDOWS[family], taskStatus: 'running' })
    tool(s, parent, 'Agent', { subagent_type: type, description })
    add(s, 'agent.spawn', { subagentType: type, description, prompt: description, ...(parent === null ? {} : { parentAgentId: parent }) }, { result: { agentId: id, model: MODELS[family] } })
    add(s + 0.5, 'turn.start', { agentId: id, text: description, turnId: `turn-${id}` })
  }

  const complete = (s, id, family, sum, answer = 'Terminé.') => {
    add(s, 'turn.complete', {
      ...who(id), reason: 'answer', answer,
      usage: { model: MODELS[family], input_tokens: 40, cache_creation_input_tokens: sum.fresh - 40, cache_read_input_tokens: 0, output_tokens: sum.wrote },
    })
  }

  const tally = () => ({ fresh: 0, wrote: 0 })

  // ---------- the lead takes the request ----------

  add(0, 'turn.start', { text: tx.request, turnId: 'turn-1' })
  const first = tally()
  step(3, null, 'high', 11_200, 640, 9_000, first)
  tool(4, null, PLAN, {
    items: tx.plan.map((content, i) => ({ content, status: i === 0 ? 'in_progress' : 'pending' })),
  })
  step(7, null, 'high', 2_100, 480, 20_200, first)
  spawn(8, 'ec', 'equipe:scout', 'haiku', tx.scout)
  spawn(10, 'tr', translator, 'sonnet', translation)
  complete(14, null, 'opus', first)

  // ---------- a search and a translation in parallel ----------

  const scout = tally()
  step(12, 'ec', 'low', 3_900, 260, 0, scout)
  tool(14, 'ec', 'Grep', { pattern: 'export' }, { took: 7 })
  step(22, 'ec', 'low', 4_800, 310, 3_900, scout)
  tool(24, 'ec', 'Read', { file_path: '/demo/src/reports/export.ts' }, { took: 8 })
  step(33, 'ec', 'low', 3_100, 540, 8_700, scout)
  complete(52, 'ec', 'haiku', scout, lang === 'fr' ? "L'export existant est dans src/reports/export.ts." : 'The existing export is in src/reports/export.ts.')

  const language = tally()
  step(16, 'tr', 'medium', 6_800, 420, 0, language)
  read(20, 'tr', source)
  step(34, 'tr', 'medium', 7_400, 380, 6_800, language)
  read(37, 'tr', tx.guide)
  step(58, 'tr', 'medium', 4_300, 1_150, 14_200, language)
  edit(60, 'tr', translated, 38, 0, 'Write')
  complete(77, 'tr', 'sonnet', language)

  // ---------- the lead wakes up and delegates the writing ----------

  add(80, 'turn.start', { text: '<task-notification>', turnId: 'turn-2' })
  const second = tally()
  step(82, null, 'high', 5_600, 700, 22_300, second)
  tool(83, null, PLAN, { done: [1, 2], start: 3 })
  spawn(86, 'co', 'equipe:coder', 'sonnet', tx.coder)
  spawn(88, 'pl', 'equipe:writer', 'sonnet', tx.writer)
  step(92, null, 'high', 1_800, 260, 28_000, second)
  complete(94, null, 'opus', second)

  // ---------- the coder ----------

  const code = tally()
  let cached = 0
  /** A response then the call it asked for, 1,5 s later. `fresh` also grows the cache for the next one. */
  const work = (s, fresh, wrote, call) => {
    step(s, 'co', 'medium', fresh, wrote, cached, code)
    cached += fresh
    call(s + 1.5)
  }
  work(89, 9_800, 310, s => read(s, 'co', 'src/reports/export.ts'))
  work(97, 6_200, 240, s => read(s, 'co', 'src/reports/toolbar.tsx'))
  work(104, 3_900, 220, s => tool(s, 'co', 'Grep', { pattern: 'toCsv|delimiter' }))
  work(111, 2_700, 300, s => read(s, 'co', 'src/lib/format.ts'))
  work(119, 1_400, 1_450, s => edit(s, 'co', 'src/export/csv.ts', 64, 0, 'Write'))
  work(131, 2_300, 520, s => edit(s, 'co', 'src/export/index.ts', 4, 1))
  work(139, 1_900, 1_100, s => edit(s, 'co', 'src/reports/toolbar.tsx', 27, 6))
  work(150, 2_200, 1_320, s => edit(s, 'co', 'tests/csv.test.ts', 52, 0, 'Write'))
  work(160, 1_600, 260, s => bash(s, 'co', tx.tests, true))
  work(167, 3_300, 830, s => edit(s, 'co', 'src/export/csv.ts', 9, 4))
  work(175, 1_200, 240, s => bash(s, 'co', tx.tests, true))
  work(184, 3_600, 980, s => edit(s, 'co', 'src/export/csv.ts', 12, 7))
  work(191, 1_100, 230, s => bash(s, 'co', tx.tests))
  step(196, 'co', 'medium', 1_300, 420, cached, code)
  cached += 1_300
  spawn(198, 'ct', 'equipe:checker', 'haiku', tx.checker, 'co')
  work(203, 1_500, 690, s => edit(s, 'co', 'src/reports/toolbar.tsx', 6, 3))
  work(209, 900, 260, s => read(s, 'co', 'src/lib/format.ts'))
  work(214, 2_400, 1_250, s => edit(s, 'co', 'tests/csv.test.ts', 18, 2))
  work(222, 1_100, 310, s => bash(s, 'co', tx.types))
  work(227, 2_900, 880, s => edit(s, 'co', 'src/export/csv.ts', 7, 2))
  work(233, 800, 240, s => read(s, 'co', 'tests/csv.test.ts'))
  work(236, 1_900, 760, s => tool(s, 'co', 'Edit', { file_path: '/demo/tests/csv.test.ts' }, { took: 2, result: { result: { filePath: '/demo/tests/csv.test.ts', structuredPatch: [{ lines: Array(11).fill('+ ') }] } } }))
  // The last response fills the context to 83k of the coder's 200k; its call is still running in the picture.
  const rest = 83_000 - cached - 2_600 - 640
  step(240, 'co', 'medium', 2_600, 640, cached + rest, code)
  events[events.length - 1].chunks = [
    { kind: 'thinking', index: 0, text: lang === 'fr' ? "reprendre l'en-tête existant\n" : 'reuse the existing header\n' },
    { kind: 'tool', at: START + 244_000 },
  ]
  tool(246, 'co', 'Edit', { file_path: '/demo/src/export/csv.ts' }, { isPending: true })

  const check = tally()
  step(199.5, 'ct', 'low', 5_200, 210, 0, check)
  bash(202, 'ct', tx.checker)
  step(212, 'ct', 'low', 2_900, 380, 5_200, check)
  complete(218, 'ct', 'haiku', check)

  // ---------- the writer ----------

  const doc = tally()
  step(91, 'pl', 'medium', 8_300, 350, 0, doc)
  read(93, 'pl', tx.guide)
  step(106, 'pl', 'medium', 2_600, 280, 8_300, doc)
  tool(108, 'pl', 'Read', { file_path: '/demo/docs/export.md' }, { result: { result: {}, isError: true } })
  step(130, 'pl', 'medium', 1_900, 1_200, 10_900, doc)
  edit(133, 'pl', 'docs/export.md', 46, 0, 'Write')
  step(176, 'pl', 'medium', 2_400, 620, 12_800, doc)
  edit(179, 'pl', tx.guide, 12, 3)
  step(228, 'pl', 'medium', 1_700, 540, 15_200, doc)
  tool(243, 'pl', 'Edit', { file_path: '/demo/README.md' }, { isPending: true })

  events.sort((a, b) => a.at - b.at)
  add(250, 'tick', {})

  return { events, agents, model: MODELS.opus }
}
