// Stand-in for the 'claude-code' module: atoms backed by $.state.
export const atom = (def, init) => ({ key: `${def.plugin}.${def.key}`, init })
export const read = async ($, a) => ($.state.has(a.key) ? $.state.get(a.key) : a.init)
// Like the engine's, returns what it wrote.
export const update = async ($, a, fn) => {
  const next = fn(await read($, a))
  $.state.set(a.key, next)
  return next
}
