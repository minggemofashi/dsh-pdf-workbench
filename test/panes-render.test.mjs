/**
 * Render probe: every pane must execute with a dummy props object. A page-level
 * name a pane reads but does not bind shows up as a `ReferenceError`, which is
 * exactly the class of bug `check-client-modules` cannot see (the name is not
 * declared in any module, so the cross-module scan has nothing to compare).
 *
 * The panes import `h` from `shared/react`, which asks the host for `react`; we
 * hand it a fake one, so the modules run in plain Node.
 *
 * usage: node test/panes-render.test.mjs
 * exit: 0 = every pane renders, 1 = a pane throws
 * @module dsh-pdf-workbench/test/panes-render
 */
const React = {
  createElement: () => null,
  useState: value => [value, () => {}],
  useEffect() {},
  useCallback: fn => fn,
  useMemo: fn => fn(),
  useRef: value => ({ current: value }),
  useLayoutEffect() {},
  useContext: () => false,
  createContext: () => ({ Provider: null, Consumer: null }),
  forwardRef: render => render,
  memo: component => component,
  Fragment: null,
  version: '18.0.0',
}
globalThis.require = name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
}

const callable = () => null
const truthy = new Proxy(callable, {
  get(target, key) {
    if (key === Symbol.toPrimitive) return () => ''
    if (key === 'then') return undefined
    return truthy
  },
  apply: () => null,
})

const panes = ['shelf', 'dialogs', 'reader']
const results = []
let failed = 0
for (const name of panes) {
  const module = await import(new URL(`../src/client/app/panes/${name}.js`, import.meta.url).href)
  const exportName = `${name[0].toUpperCase()}${name.slice(1)}Pane`
  const component = module[exportName]
  if (typeof component !== 'function') {
    results.push([false, `${exportName} is exported`])
    failed += 1
    continue
  }
  results.push([true, `${exportName} is exported`])
  try {
    component(truthy)
    results.push([true, `${exportName} renders with a dummy props object`])
  } catch (error) {
    results.push([false, `${exportName} renders: ${error.constructor.name}: ${error.message}`])
    failed += 1
  }
}

// A pane that forgets a binding must be caught: drop one necessary name and call it.
const shelf = await import(new URL('../src/client/app/panes/shelf.js', import.meta.url).href)
const { body: _unused, ...withoutBody } = truthy
let caught = false
try {
  shelf.ShelfPane(new Proxy(withoutBody, { get: target => (key in target ? target[key] : undefined) }))
} catch {
  caught = true
}
results.push([caught, 'negative control: a pane without its bindings throws'])

for (const [ok, text] of results) console.log(`${ok ? 'PASS' : 'FAIL'}  ${text}`)
if (failed > 0) {
  console.log(`${failed} pane render failure(s)`)
  process.exitCode = 1
} else {
  console.log('PANES RENDER OK')
}
