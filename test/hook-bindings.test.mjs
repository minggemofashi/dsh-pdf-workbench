/**
 * Hook-binding guard.
 *
 *   node test/hook-bindings.test.mjs
 *
 * `check-hook-bindings.mjs` exists because `openBook is not defined` reached the
 * user twice: a domain hook returned a name the page read but did not
 * destructure. This test pins the guard itself: the real tree is clean, the ten
 * domain hooks are actually examined (so a silent parse failure cannot pass as
 * "clean"), and both finding kinds fire on synthetic input.
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkHookBindings, checkPaneBindings, hookReturnNames, importMap, pageBindings, panePropsKeys } from '../scripts/check-hook-bindings.mjs'
import { clientFiles } from '../scripts/client-source.mjs'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const pagePath = fileURLToPath(new URL('../src/client/app/use-workbench.js', import.meta.url))
const pageText = readFileSync(pagePath, 'utf8')
const modules = new Map()
for (const path of clientFiles()) modules.set(path, readFileSync(path, 'utf8'))

/* ------------------------------------------------------------- real tree -- */
const bindings = pageBindings(pageText)
const HOOKS = [
  'useAddons',
  'useArtifactPanel',
  'useDigest',
  'useImportFlow',
  'useLibrarySwitch',
  'useReaderPanel',
  'useSessionFactory',
  'useSessionNavigation',
  'useSessionPanel',
  'useShelfPanel',
  'useUpdateCenter',
]
ok('the page destructures eleven hooks', bindings.length === HOOKS.length, bindings.map(item => item.hook))
ok('every known domain hook is one of them', HOOKS.every(hook => bindings.some(item => item.hook === hook)), bindings.map(item => item.hook))

const imports = importMap(pageText, pagePath)
for (const hook of HOOKS) {
  const target = imports.get(hook)
  const text = target === undefined ? '' : modules.get(target) ?? ''
  ok(`${hook} resolves to an exporting module`, /^[ ]{0,4}export\s+function\s+\w+/mu.test(text) && new RegExp(`^[ ]{0,4}export\\s+function\\s+${hook}\\b`, 'mu').test(text), target)
}
ok('every hook return block parses', HOOKS.every(hook => hookReturnNames(modules.get(imports.get(hook)) ?? '').found), HOOKS)

const findings = checkHookBindings({ pageText, pagePath, modules })
ok('the real page binds every hook name it reads', findings.length === 0, findings.slice(0, 5))

// The historical regression, replayed: S57-FIX4 shipped because the destructure
// list omitted `openBook` while the shelf branch still read it.
const withoutOpenBook = pageText.replace(/\n\s*openBook,/u, '\n')
const regressed = checkHookBindings({ pageText: withoutOpenBook, pagePath, modules })
ok('the checker catches the openBook regression', regressed.length === 1 && regressed[0].kind === 'missing-binding' && regressed[0].name === 'openBook', regressed)

/* ------------------------------------------------------ synthetic controls -- */
const syntheticPage = path => resolve(dirname(pagePath), path)
/** Build one page/module pair under a virtual tree rooted at the real page. */
function fixture(pageBody, moduleBody) {
  const page = syntheticPage('synthetic/app/use-workbench.js')
  const alpha = syntheticPage('synthetic/features/alpha.js')
  return {
    pagePath: page,
    pageText: `import { useAlpha } from '../features/alpha.js'\nexport function useWorkbench() {\n${pageBody}\n}\n`,
    modules: new Map([[alpha, moduleBody]]),
  }
}

const cleanModule = 'export function useAlpha(deps) {\n  return {\n    alpha,\n    beta,\n  }\n}\n'
const missing = checkHookBindings(fixture('  const {\n    alpha,\n  } = useAlpha({})\n  return h(\'div\', { onOpen: beta })', cleanModule))
ok('a returned-and-read name that is not destructured is reported', missing.length === 1 && missing[0].kind === 'missing-binding' && missing[0].name === 'beta', missing)

const stale = checkHookBindings(fixture('  const {\n    alpha,\n    gamma,\n  } = useAlpha({})', cleanModule))
ok('a destructured name the hook no longer returns is reported', stale.length === 1 && stale[0].kind === 'stale-binding' && stale[0].name === 'gamma', stale)

const bound = checkHookBindings(fixture('  const {\n    alpha,\n    beta,\n  } = useAlpha({})', cleanModule))
ok('a fully bound page is clean', bound.length === 0, bound)

const property = checkHookBindings(fixture('  const {\n    alpha,\n  } = useAlpha({})\n  return item.beta', cleanModule))
ok('a property read is not a free variable', property.length === 0, property)

const nested = hookReturnNames('export function useAlpha(deps) {\n  return {\n    alpha: wrap({ beta: 1 }),\n    gamma,\n  }\n}\n')
ok('the return parser handles nested calls', nested.names.join(',') === 'alpha,gamma' && !nested.dynamic, nested)

const spread = hookReturnNames('export function useAlpha(deps) {\n  return {\n    alpha,\n    ...rest,\n  }\n}\n')
const spreadPage = checkHookBindings(fixture('  const {\n  } = useAlpha({})\n  return rest', 'export function useAlpha(deps) {\n  return {\n    alpha,\n    ...rest,\n  }\n}\n'))
ok('a spread marks the return set dynamic and suppresses stale findings', spread.dynamic && spreadPage.length === 0, { spread, spreadPage })

const utility = checkHookBindings(fixture('  const {\n    t,\n  } = useT()\n  return t', 'export const useT = () => ({ t: 1 })\n'))
ok('a non-hook utility destructure is ignored', utility.length === 0, utility)

/* -------------------------------------------------------------- page → pane -- */
const paneFiles = clientFiles().filter(path => /[\\/]app[\\/]panes[\\/][^\\/]+\.js$/u.test(path))
const panes = new Map(paneFiles.map(path => [path, modules.get(path)]))
const props = panePropsKeys(pageText)
ok('the page exposes a props surface', props.found && props.keys.size > 120, props.keys.size)
ok('the three panes are examined', panes.size === 3, [...panes.keys()])
ok('every pane prop the page passes exists', checkPaneBindings({ pageText, panes }).length === 0, checkPaneBindings({ pageText, panes }).slice(0, 5))

const paneFixture = (pageBody, paneBody) => ({
  pageText: `const body = null\nconst bookWizard = null\nexport function useWorkbench() {\n  const paneProps = {\n${pageBody}\n  }\n  return { paneProps }\n}\n`,
  panes: new Map([[resolve(dirname(pagePath), 'panes/synthetic.js'), paneBody]]),
})
const missingProp = checkPaneBindings(paneFixture('    body,', 'export function ShelfPane(paneProps) {\n  const {\n    body,\n    ghost,\n  } = paneProps\n  return body\n}\n'))
ok('a pane prop the page does not pass is reported', missingProp.length === 1 && missingProp[0].kind === 'missing-prop' && missingProp[0].name === 'ghost', missingProp)

const freeName = checkPaneBindings(paneFixture('    body,', 'export function ShelfPane(paneProps) {\n  return body\n}\n'))
ok('a page-scope name read without destructuring is reported', freeName.length === 1 && freeName[0].kind === 'free-page-name' && freeName[0].name === 'body', freeName)

const boundPane = checkPaneBindings(paneFixture('    body,', 'export function ShelfPane(paneProps) {\n  const {\n    body,\n  } = paneProps\n  return body\n}\n'))
ok('a fully bound pane is clean', boundPane.length === 0, boundPane)

const paneLocals = checkPaneBindings(paneFixture('    body,', 'export function ShelfPane(paneProps) {\n  return item.body ?? { body: 1 }\n}\n'))
ok('pane property reads and object keys are not free variables', paneLocals.length === 0, paneLocals)

const spreadProps = checkPaneBindings(paneFixture('    body,\n    ...extra,', 'export function ShelfPane(paneProps) {\n  const {\n    ghost,\n  } = paneProps\n  return ghost\n}\n'))
ok('a spread props surface suppresses missing-prop findings', spreadProps.every(finding => finding.kind !== 'missing-prop'), spreadProps)

// The historical regression, replayed: S57-FIX1 shipped because a pane read
// `body` from the page's scope instead of destructuring it from paneProps.
const shelfPath = paneFiles.find(path => path.endsWith(`shelf.js`))
const shelfWithoutBody = panes.get(shelfPath).replace(/\n\s*body,/u, '\n')
const fix1 = checkPaneBindings({ pageText, panes: new Map([[shelfPath, shelfWithoutBody]]) })
ok('the checker catches the S57-FIX1 regression', fix1.length === 1 && fix1[0].kind === 'free-page-name' && fix1[0].name === 'body', fix1)

// A prop forwarded one hop too few: `onTraceProducts` reached BookSheet but was
// not passed to ChapterRow, so the artifacts panel read `undefined`, its effect
// bailed on the first line, and the trace request was never sent — the UI just
// looked like the feature did nothing. Every hop inside this file must forward.
const rowText = readFileSync(new URL('../src/client/features/env/diagnostics.js', import.meta.url), 'utf8')
const forwards = [...rowText.matchAll(/onTraceProducts:\s*props\.onTraceProducts/gu)].length
ok('the chapter row forwards onTraceProducts to the artifacts panel', forwards === 2, { forwards })

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HOOK BINDINGS FAILED (${failures})`)
  process.exit(1)
}
console.log('hook bindings ok')
