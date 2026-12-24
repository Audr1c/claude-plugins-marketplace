// Runs a mod's real ui.render handlers against a fake engine and prints the tree as HTML.
// Usage: node harness.js <bundle.mjs> <scenario.json>  → JSON { surfaceName: html }
import { readFileSync } from 'node:fs'

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// JSX factory: plain element objects.
globalThis.h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) })
globalThis.Fragment = 'Fragment'

const C = { Box: 'Box', Text: 'Text', Button: 'Button', Link: 'Link', Svg: 'Svg' }

// Theme keys follow the app's mode; any other colour is raw.
const paint = c => (c === 'text' ? 'var(--fg)' : ['error', 'success', 'warning'].includes(c) ? `var(--${c})` : c)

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
    if (p.bold) st.push('font-weight:700')
    if (p.italic) st.push('font-style:italic')
    if (p.dimColor) st.push('color:var(--dim)')
    // Text made only of grid glyphs (braille, blocks, box drawing, ▸) is drawn in the monospace font: it is built to align.
    const glyphs = node.children.every(c => typeof c === 'string' && /^[\s⠀-⣿─-▟▸●⚙]*$/.test(c))
    const cls = ['t', p.mono || glyphs ? 'mono' : '', p.wrap === 'truncate-end' ? 'trunc' : ''].filter(Boolean).join(' ')
    return `<span class="${cls}" style="${st.join(';')}">${kids}</span>`
  }
  if (node.type === 'Svg') return `<img alt="${esc(p.alt)}" width="${p.width ?? ''}" height="${p.height ?? ''}" src="data:image/svg+xml;base64,${Buffer.from(p.source).toString('base64')}">`
  if (node.type === 'Link') return `<span class="t" style="text-decoration:underline">${esc(p.label ?? p.href)}</span>`
  if (node.type === 'Button') {
    const label = p.label !== undefined ? esc(p.label) : kids
    return `<span class="btn${p.plain ? ' plain' : ''}${p.variant ? ' ' + p.variant : ''}">${label}</span>`
  }
  if (node.type === 'Box') {
    const st = [`flex-direction:${p.flexDirection ?? 'column'}`]
    const u = v => `${v * 0.5}em`
    if (p.columnGap) st.push(`column-gap:${p.columnGap * 0.6}em`)
    if (p.rowGap) st.push(`row-gap:${u(p.rowGap)}`)
    if (p.gap) st.push(`gap:${u(p.gap)}`)
    if (p.marginTop) st.push(`margin-top:${p.marginTop * 1.2}em`)
    if (p.marginBottom) st.push(`margin-bottom:${p.marginBottom * 1.2}em`)
    if (p.paddingX) st.push(`padding-left:${p.paddingX * 0.6}em;padding-right:${p.paddingX * 0.6}em`)
    if (p.paddingY) st.push(`padding-top:${u(p.paddingY)};padding-bottom:${u(p.paddingY)}`)
    if (p.borderStyle || p.borderColor) st.push(`border:1px solid ${p.borderColor ?? 'var(--line)'};border-radius:6px;padding:.4em .6em`)
    if (p.alignItems) st.push(`align-items:${p.alignItems}`)
    if (p.justifyContent) st.push(`justify-content:${p.justifyContent}`)
    if (p.flexWrap) st.push(`flex-wrap:${p.flexWrap}`)
    if (p.width) st.push(`width:${typeof p.width === 'number' ? p.width + 'ch' : p.width}`)
    return `<div class="box" style="${st.join(';')}">${kids}</div>`
  }
  if (typeof node.type === 'function') return toHtml(node.type({ ...p, children: node.children }))
  return kids
}

const [bundle, scenarioPath] = process.argv.slice(2)
const sc = JSON.parse(readFileSync(scenarioPath, 'utf8'))
const mod = await import(bundle)

const handlers = []
const on = (event, a, b) => {
  const [matcher, fn] = typeof a === 'function' ? [{}, a] : [a, b]
  handlers.push({ event, matcher, fn })
}
mod.register(on)

const log = []
const state = new Map()
const store = new Map(Object.entries(sc.store ?? {}))
const $ = {
  state,
  plugin: { root: '/plugin/x' },
  store: { get: async k => store.get(k), set: async (k, v) => store.set(k, v) },
  clock: { now: async () => sc.now, every: () => {}, after: () => {} },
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
      if (!sc.server) throw new Error('ECONNREFUSED')
      return { ok: true, status: 200, headers: {}, text: readFileSync(sc.server, 'utf8') }
    },
  },
  session: { usage: async () => sc.usage, append: async () => {} },
  command: { register: async () => {} },
  ui: { resolve: () => C, invalidate: () => {}, open: async () => {}, toast: () => {} },
}

const fire = async (event, e, matchOn = {}) => {
  const hs = handlers.filter(x => x.event === event && Object.entries(x.matcher).every(([k, v]) => matchOn[k] === v))
  let i = 0
  const next = async ev => (i < hs.length ? hs[i++].fn($, ev, next) : sc.engine ?? null)
  return next(e)
}

await fire('session.start', {})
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
  const tree = await fire('ui.render', { props: s.props, component: s.component }, { component: s.component, requestId: s.requestId })
  out[s.name] = toHtml(tree)
}
if (sc.log) out.log = log
process.stdout.write(JSON.stringify(out))
