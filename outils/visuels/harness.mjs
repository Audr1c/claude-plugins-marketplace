// Runs a mod's real ui.render handlers against a fake engine and prints the tree as HTML.
// A scenario can first replay events through the mod's handlers (sc.events), against a simulated clock,
// and load the mod's Client modules (sc.clients) so they are drawn too.
// Usage: node harness.js <bundle.mjs> <scenario.json>  → JSON { surfaceName: html }
import { readFileSync } from 'node:fs'

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// JSX factory: plain element objects.
globalThis.h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) })
globalThis.Fragment = 'Fragment'

const C = { Box: 'Box', Text: 'Text', Button: 'Button', Link: 'Link', Svg: 'Svg', Client: 'Client', Select: 'Select' }

// Theme keys follow the app's mode; any other colour is raw.
const KEYS = { text: 'var(--fg)', inactive: 'var(--dim)', promptBorder: 'var(--line)' }
const paint = c => KEYS[c] ?? (['error', 'success', 'warning'].includes(c) ? `var(--${c})` : c)

// Client modules by the path the mod gives them, loaded from the scenario.
const clients = {}
// A scrolling image (the activity curve) is frozen on its first frame: every run gives the same picture.
const still = svg => svg.replace(/animation:[^;}]*;?/g, '')
// What a Client module gets besides its props. A still frame: no timer, no motion.
const surface = () => ({ elements: C, state: undefined, setState: () => {}, every: () => {}, isWindowFocused: true, isMotionReduced: true })

// sc.app: { cell } in px, the app's cell around the icon buttons (equipe). Unset: nothing changes.
let app
const kidsOf = n => (n?.children?.length ? n.children : [n?.props?.children].flat()).filter(Boolean)
// The box of an icon alone, and the button around it: no frame, no margin, as the app draws a plain card.
const isIconBox = n => n?.type === 'Box' && typeof n.props?.width === 'number' && kidsOf(n).length === 1 && kidsOf(n)[0].type === 'Svg'
const isIconButton = n => n?.type === 'Button' && kidsOf(n).length === 1 && isIconBox(kidsOf(n)[0])

const toHtml = node => {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return esc(node)
  if (Array.isArray(node)) return node.map(toHtml).join('')
  const p = node.props ?? {}
  const kids = (node.children?.length ? node.children : p.children !== undefined ? [p.children].flat() : []).map(toHtml).join('')
  if (node.type === 'Fragment') return kids
  if (node.type === 'Text') {
    const st = []
    if (p.color) st.push(`color:${paint(p.color)}`)
    if (p.backgroundColor) st.push(`background:${p.backgroundColor}`)
    if (p.bold || p.weight === 'bold') st.push('font-weight:700')
    if (p.italic) st.push('font-style:italic')
    if (p.dimColor) st.push('color:var(--dim)')
    if (p.weight === 'semibold') st.push('font-weight:600')
    if (p.size === 'caption') st.push('font-size:.88em')
    if (p.tabular) st.push('font-variant-numeric:tabular-nums')
    if (p.maxLines > 1) st.push(`display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:${p.maxLines};overflow:hidden`)
    // Text made only of grid glyphs (braille, blocks, box drawing, ▸) is drawn in the monospace font: it is built to align.
    const glyphs = node.children.every(c => typeof c === 'string' && /^[\s⠀-⣿─-▟▸●⚙]*$/.test(c))
    const cls = ['t', p.mono || glyphs ? 'mono' : '', p.wrap === 'truncate-end' ? 'trunc' : ''].filter(Boolean).join(' ')
    return `<span class="${cls}" style="${st.join(';')}">${kids}</span>`
  }
  // Drawn by the application: simulated as a frame, the chosen label and a chevron.
  if (node.type === 'Select') return `<span class="sel">${esc(p.options.find(o => o.value === p.value)?.label ?? p.value)}<i></i></span>`
  if (node.type === 'Client') return toHtml(clients[p.module](p.props, surface()))
  // An image without a width takes the whole line, as the activity curve does in the app.
  if (node.type === 'Svg') return `<img alt="${esc(p.alt)}" width="${p.width ?? ''}" height="${p.height ?? ''}"${p.width === undefined && p.height ? ` style="width:100%;height:${p.height}px"` : ''} src="data:image/svg+xml;base64,${Buffer.from(still(p.source)).toString('base64')}">`
  if (node.type === 'Link') return `<span class="t" style="text-decoration:underline">${esc(p.label ?? p.href)}</span>`
  if (node.type === 'Button') {
    // With children, they are what is drawn; the label is then only the accessible name.
    const label = kids || (p.label !== undefined ? esc(p.label) : '')
    const fixed = app && isIconButton(node) ? ' style="flex-shrink:0"' : ''
    return `<span class="btn${p.plain ? ' plain' : ''}${p.variant ? ' ' + p.variant : ''}${p.dimColor ? ' dim' : ''}"${fixed}>${label}</span>`
  }
  if (node.type === 'Box') {
    const st = [`flex-direction:${p.flexDirection ?? 'row'}`]
    const u = v => typeof v === 'string' ? ({ xs: '4px', sm: '6px' }[v] ?? '8px') : `${v * 0.5}em`
    if (p.columnGap) st.push(`column-gap:${p.columnGap * 0.6}em`)
    if (p.rowGap) st.push(`row-gap:${u(p.rowGap)}`)
    if (p.gap) st.push(`gap:${u(p.gap)}`)
    if (p.marginTop) st.push(`margin-top:${p.marginTop * 1.2}em`)
    if (p.marginBottom) st.push(`margin-bottom:${p.marginBottom * 1.2}em`)
    if (p.paddingX) st.push(`padding-left:${p.paddingX * 0.6}em;padding-right:${p.paddingX * 0.6}em`)
    if (p.paddingY) st.push(`padding-top:${u(p.paddingY)};padding-bottom:${u(p.paddingY)}`)
    if (p.borderStyle || p.borderColor) st.push(`border:1px solid ${p.borderColor ? paint(p.borderColor) : 'var(--line)'};border-radius:6px;padding:.4em .6em`)
    if (p.alignSelf) st.push(`align-self:${p.alignSelf}`)
    if (p.alignItems) st.push(`align-items:${p.alignItems}`)
    if (p.justifyContent) st.push(`justify-content:${p.justifyContent}`)
    if (p.flexWrap) st.push(`flex-wrap:${p.flexWrap}`)
    // Heights are in text lines.
    if (p.height !== undefined) st.push(`height:${p.height * 1.4}em;flex-shrink:0`)
    if (p.marginLeft) st.push(`margin-left:${p.marginLeft * 0.6}em`)
    if (p.flexGrow) st.push(`flex-grow:${p.flexGrow}`)
    if (p.flexShrink !== undefined) st.push(`flex-shrink:${p.flexShrink}`)
    if (p.backgroundColor) st.push(`background:${paint(p.backgroundColor)}`)
    if (p.position) st.push(`position:${p.position}`)
    if (p.top !== undefined) st.push(`top:${p.top}`)
    if (p.left !== undefined) st.push(`left:${p.left}ch`)
    if (p.right !== undefined) st.push(`right:${p.right}`)
    if (p.bottom !== undefined) st.push(`bottom:${p.bottom}`)
    if (p.paddingRight) st.push(`padding-right:${p.paddingRight * 0.6}em`)
    if (p.paddingLeft) st.push(`padding-left:${p.paddingLeft * 0.6}em`)
    if (p.minWidth !== undefined) st.push(`min-width:${typeof p.minWidth === 'number' ? p.minWidth + 'ch' : p.minWidth}`)
    if (p.overflow) st.push(`overflow:${p.overflow}`)
    if (p.width) st.push(`width:${typeof p.width === 'number' ? p.width + 'ch' : p.width}`)
    // A later declaration wins: the box of the icon buttons, and the room a line keeps for them.
    if (app && (isIconBox(node) || kidsOf(node).some(isIconButton))) {
      if (p.columnGap) st.push(`column-gap:${p.columnGap * app.cell}px`)
      if (typeof p.width === 'number') st.push(`width:${p.width * app.cell}px`)
    }
    if (app && p.paddingRight) st.push(`padding-right:${p.paddingRight * app.cell}px`)
    return `<div class="box${p.mono ? ' mono' : ''}" style="${st.join(';')}">${kids}</div>`
  }
  if (typeof node.type === 'function') return toHtml(node.type({ ...p, children: node.children }))
  return kids
}

const [bundle, scenarioPath] = process.argv.slice(2)
const sc = JSON.parse(readFileSync(scenarioPath, 'utf8'))
app = sc.app
const mod = await import(bundle)
for (const [name, path] of Object.entries(sc.clients ?? {})) clients[name] = (await import(path)).default

// Simulated time: the mods' clock, and Date.now() for the Client modules.
// A recorded session starts at its first event.
let clock = sc.events?.[0]?.at ?? sc.now
if (sc.clients) Date.now = () => clock
const tickers = []
// Delayed calls: the equipe hooks queue their writes and space them with clock.after.
const timers = []

const handlers = []
const on = (event, a, b) => {
  const [matcher, fn] = typeof a === 'function' ? [{}, a] : [a, b]
  handlers.push({ event, matcher, fn })
  // on(...).catch(...): the mod's fallback when its handler fails; here a failure must show, so it is not kept.
  return { catch: () => {} }
}
mod.register(on)

const log = []
const state = new Map()
const store = new Map(Object.entries(sc.store ?? {}))
const $ = {
  state,
  plugin: { root: '/plugin/x' },
  store: { get: async k => store.get(k), set: async (k, v) => store.set(k, v) },
  clock: { now: async () => clock, every: (_, fn) => tickers.push(fn), after: (ms, fn) => timers.push({ due: clock + ms, fn }) },
  fs: {
    // sc.files: { chemin: fichier } exact ; sinon sc.latest répond à tout chemin.
    read: async path => {
      log.push(`fs.read ${path}`)
      if (sc.files) {
        if (!(path in sc.files)) throw new Error('ENOENT')
        return readFileSync(sc.files[path], 'utf8')
      }
      if (!sc.latest) throw new Error('none')
      return readFileSync(sc.latest, 'utf8')
    },
  },
  http: {
    // sc.server : fichier servi par le faux serveur local du tracker ; absent, la connexion échoue.
    fetch: async url => {
      log.push(`http.fetch ${url}`)
      // sc.routes: { part of a URL: file } answers those (GitHub, simulated: nothing leaves this process).
      const file = Object.entries(sc.routes ?? {}).find(([part]) => url.includes(part))?.[1] ?? sc.server
      if (!file) throw new Error('ECONNREFUSED')
      return { ok: true, status: 200, headers: {}, text: readFileSync(file, 'utf8') }
    },
  },
  session: { usage: async () => sc.usage, append: async () => {}, model: async () => sc.model },
  agent: { list: async () => sc.agents ?? [], register: async spec => (log.push(`agent.register ${spec.name} ${spec.autoCompactWindow}`), { dispose: async () => {} }) },
  env: { get: async () => undefined },
  command: { register: async () => {} },
  ui: { resolve: () => C, invalidate: () => {}, open: async () => {}, toast: m => log.push(`toast ${m}`), panes: async () => [] },
}

const fire = async (event, e, matchOn = {}) => {
  const hs = handlers.filter(x => x.event === event && Object.entries(x.matcher).every(([k, v]) => matchOn[k] === v))
  let i = 0
  const next = async ev => (i < hs.length ? hs[i++].fn($, ev, next) : sc.engine ?? null)
  return next(e)
}

const idle = () => new Promise(done => setTimeout(done, 0))
// Lets the pending work finish, moving the clock forward to each delayed call until none is left.
const settled = async () => {
  await idle()
  while ((sc.events || sc.timers) && timers.length) {
    const { due, fn } = timers.shift()
    clock = Math.max(clock, due)
    fn()
    await idle()
  }
}

// One recorded event, at its own time, through the mod's handlers; `result` is what the engine answers.
const play = async ({ at, event, e = {}, result, chunks = [], isPending, took }) => {
  clock = at
  if (event === 'tick') {
    for (const fn of tickers) fn()
  } else if (event === 'turn.step') {
    // A model response is a stream: the handler wraps it, and is read to the end.
    async function* response() {
      for (const { at: when, ...chunk } of chunks) {
        if (when !== undefined) clock = when
        yield chunk
      }
      return result
    }
    const { fn } = handlers.find(x => x.event === event)
    for await (const _ of fn($, e, response)) await settled()
  } else {
    const hs = handlers.filter(x => x.event === event && Object.entries(x.matcher).every(([k, v]) => e[k] === v))
    // isPending: the engine never answers, so the call is still running in the picture.
    const engine = isPending ? () => new Promise(() => {}) : async () => {
      if (took) clock = at + took * 1000
      return result ?? {}
    }
    let i = 0
    const next = async ev => (i < hs.length ? hs[i++].fn($, ev, next) : engine(ev))
    const done = next(e)
    if (!isPending) await done
  }
  await settled()
}

// The node with this key in a tree, or null.
const find = (node, key) => {
  if (Array.isArray(node)) return node.reduce((found, n) => found ?? find(n, key), null)
  if (!node || typeof node !== 'object') return null
  return node.props?.key === key ? node : find(node.children, key)
}

// The node one of whose children has this key, or null.
const holder = (node, key) => {
  if (Array.isArray(node)) return node.reduce((found, n) => found ?? holder(n, key), null)
  if (!node || typeof node !== 'object') return null
  return node.children?.some(n => n?.props?.key === key) ? node : holder(node.children, key)
}

await fire('session.start', {})
// What session.start reads in the background (the kept language) is there before the first event.
// sc.timers: also run what it delays (usage-bars' first update check), then come back to the picture's time.
if (sc.events || sc.timers) await settled()
if (sc.timers) clock = sc.now
for (const ev of sc.events ?? []) await play(ev)
if (sc.events) clock = sc.now
for (const [k, v] of Object.entries(sc.state ?? {})) state.set(k, v)
if (sc.skills) {
  for (const s of sc.skills) await fire('tool.call', { skill: s[0], args: s[1] }, { tool: 'Skill' })
}

const out = {}
for (const [i, args] of (sc.commands ?? []).entries()) {
  const r = await fire('command.run', { args }, { command: sc.commandName })
  out[`command${i}`] = r?.text ?? ''
}
for (const s of sc.surfaces) {
  if (s.state) for (const [k, v] of Object.entries(s.state)) state.set(k, v)
  const render = () => fire('ui.render', { props: s.props, component: s.component, surface: s.surface }, { component: s.component, requestId: s.requestId })
  let tree = await render()
  // press: the keys of buttons to press first, through their real handlers.
  for (const key of s.press ?? []) {
    await find(tree, key).props.onPress({})
    await settled()
    clock = sc.now
    tree = await render()
  }
  // select: [key, value] pairs chosen in a Select, through its real handler.
  for (const [key, value] of s.select ?? []) {
    find(tree, key).props.onSelect(value)
    await settled()
    clock = sc.now
    tree = await render()
  }
  // pick: only the element with this key; frame: only the bordered box inside it (a card).
  // parent: the element that holds it instead (the timeline: its header and its tracks).
  if (s.pick) tree = s.parent ? holder(tree, s.pick) : find(tree, s.pick)
  if (s.frame) tree = tree.children.find(n => n?.props?.borderStyle)
  // without: leaves out the child with this key.
  if (s.without) tree = { ...tree, children: tree.children.filter(n => n?.props?.key !== s.without) }
  out[s.name] = toHtml(tree)
}
if (sc.log) out.log = log
process.stdout.write(JSON.stringify(out))
