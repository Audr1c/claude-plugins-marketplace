// Stand-in for the 'claude-code' module: atoms backed by $.state.
export const atom = (def, init) => ({ key: `${def.plugin}.${def.key}`, init })
export const read = async ($, a) => ($.state.has(a.key) ? $.state.get(a.key) : a.init)
export const update = async ($, a, fn) => {
  $.state.set(a.key, fn(await read($, a)))
}
