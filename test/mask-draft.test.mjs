/**
 * Box-translation masks: the draft must survive a fast pointer drag, must not
 * commit from inside a state updater, and must not turn into native drag/select.
 *
 *   node test/mask-draft.test.mjs
 *
 * Regression guard for the reported "second box / page turn does not draw"
 * failure: the old maskUp read the draft through `setMaskDraft(draft => ...)`
 * and called savePageMasks from inside that updater (a side effect during
 * React's render phase, racing masksRef). The draft now lives in a ref next to
 * state and commits after the state update.
 */
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
}

ok('the mask draft has a ref beside its state', source.includes('const maskDraftRef = useRef(null)'))
ok('a pointerdown refuses non-primary buttons and blocks native drag/selection',
  source.includes('if (!overlay || (event.button !== undefined && event.button !== 0)) return')
  && source.includes("if (typeof event.preventDefault === 'function') event.preventDefault()"))
ok('maskDown seeds state from the same draft object as the ref',
  /const maskDown = event => \{[\s\S]{0,600}?maskDraftRef\.current = draft[\s\S]{0,80}?setMaskDraft\(draft\)/.test(source))
ok('maskMove updates the ref before state', /const maskMove = event => \{[\s\S]{0,650}?maskDraftRef\.current = draft[\s\S]{0,80}?setMaskDraft\(draft\)/.test(source))
ok('maskUp no longer saves from inside a state updater', !source.includes('setMaskDraft(draft =>'))
ok('maskUp reads the ref, clears state, then saves outside', /const maskUp = \(\) => \{[\s\S]{0,700}?const draft = maskDraftRef\.current[\s\S]{0,140}?setMaskDraft\(null\)[\s\S]{0,220}?savePageMasks\(\[\.\.\.masksRef\.current, draft\]\)/.test(source))
ok('pointercancel ends a mask drag through the same path', source.includes('onPointerCancel: maskUp'))
ok('a page change drops an in-flight draft', /useEffect\(\(\) => \{\s*overlayStart\.current = null\s*maskDraftRef\.current = null\s*setMaskDraft\(null\)\s*\}, \[reader\.page, reader\.bookId, reader\.code\]\)/.test(source))

console.log(`\n${checks} checks`)
if (failures > 0) { console.log(`MASK DRAFT FAILED (${failures})`); process.exit(1) }
console.log('mask draft ok')
