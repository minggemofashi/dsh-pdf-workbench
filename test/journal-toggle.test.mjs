/**
 * The journal add-on switch (T-20261201-T12).
 *
 *   node test/journal-toggle.test.mjs
 *
 * The pomodoro capsule's 感悟 entry and the heat map's note wall are attachments
 * to another plugin's pages, so they must be closable. This pins the preference
 * (default on, `'0'` off) and that all three surfaces honour it: the bridge, the
 * heat-map dialog and the Settings row.
 */
import { readFileSync } from 'node:fs'

const React = {
  createElement: () => null,
  useState: value => [typeof value === 'function' ? value() : value, () => {}],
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
const store = new Map()
const dispatched = []
globalThis.window = {
  localStorage: {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  },
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent(event) {
    dispatched.push(event.type)
    return true
  },
  setTimeout: () => 0,
  clearTimeout() {},
}

const { journalEnabled, writeJournalEnabled } = await import(new URL('../src/client/features/journal/journal.js', import.meta.url).href)

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

ok('the journal add-on is on by default', journalEnabled() === true)
writeJournalEnabled(false)
ok('off stores the pref', journalEnabled() === false && store.get('pdfdesk:journal-enabled') === '0')
ok('switching off tells the capsule to drop its 感悟 entry without a reload',
  dispatched.includes('pdfdesk:journal-disabled'), dispatched)
writeJournalEnabled(true)
ok('on clears the pref instead of storing a value', journalEnabled() === true && !store.has('pdfdesk:journal-enabled'))
ok('switching on re-sends the hello so the capsule can bring the entry back',
  dispatched.includes('study-clock:hello'), dispatched)

const bridge = readFileSync(new URL('../src/client/features/journal/journal.js', import.meta.url), 'utf8')
ok('the capsule bridge checks the switch before answering', /const answer = \(\) => \{\s*if \(journalEnabled\(\)\)/u.test(bridge))
ok('the bridge ignores an open request while off', /const openJournal = event => \{\s*if \(!journalEnabled\(\)\) return/u.test(bridge))

const heatmap = readFileSync(new URL('../src/client/features/heatmap/dialog.js', import.meta.url), 'utf8')
ok('the heat-map note wall is gated', heatmap.includes('journalOn') && heatmap.includes('journalEnabled'))
ok('the heat map does not fetch notes while off', /if \(!journalOn\) \{\s*setNoteDays\(\[\]\)/u.test(heatmap))

const settings = readFileSync(new URL('../src/client/features/settings/dialog.js', import.meta.url), 'utf8')
ok('Settings owns the switch', settings.includes("format('settingsJournal')") && settings.includes('onJournalToggle'))
const page = readFileSync(new URL('../src/client/app/use-workbench.js', import.meta.url), 'utf8')
ok('the page wires the toggle to the preference', page.includes('writeJournalEnabled(next)') && page.includes('journalOn,') && page.includes('toggleJournal,'))
const capsule = readFileSync(new URL('../packages/study-clock/client.js', import.meta.url), 'utf8')
ok('the capsule listens for the off signal and hides the entry',
  capsule.includes("addEventListener('pdfdesk:journal-disabled', drop)") && capsule.includes('const drop = () => setJournal(false)'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`JOURNAL TOGGLE FAILED (${failures})`)
  process.exit(1)
}
console.log('journal toggle ok')
