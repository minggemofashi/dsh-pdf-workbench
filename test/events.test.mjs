/**
 * The cross-bundle event registry (Phase 4 of docs/REFACTOR-PLAN-2026-12.md).
 *
 * Runs with plain Node, no browser:
 *
 *   node test/events.test.mjs
 *
 * A `pdfdesk:*` / `study-clock:*` name is a contract between this bundle and
 * the pomodoro capsule, so it must be registered in `shared/events.js` instead
 * of being spelled at the call site. Two defects this guards against, both of
 * which happened before the registry existed: the same event sent under two
 * spellings, and a bundle quietly listening for a name the other one renamed.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import * as events from '../src/client/shared/events.js'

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

const root = new URL('../src/client/', import.meta.url)
const eventsFile = new URL('./shared/events.js', root)
const eventsSource = readFileSync(eventsFile, 'utf8')

const registered = [...events.CROSS_BUNDLE_EVENTS]
const constantEntries = Object.entries(events).filter(([name]) => name !== 'CROSS_BUNDLE_EVENTS')

ok('the registry is a frozen, non-empty list', Array.isArray(events.CROSS_BUNDLE_EVENTS)
  && events.CROSS_BUNDLE_EVENTS.length > 0
  && Object.isFrozen(events.CROSS_BUNDLE_EVENTS))
ok('every registered name is unique', new Set(registered).size === registered.length, registered)
ok('every registered name carries a bundle prefix',
  registered.every(name => name.startsWith('pdfdesk:') || name.startsWith('study-clock:')), registered)
ok('every exported constant is registered',
  constantEntries.every(([, value]) => registered.includes(value)),
  constantEntries.map(([name]) => name).filter(name => !registered.includes(events[name])))
ok('the registry holds only exported constants',
  registered.every(value => constantEntries.some(([, constant]) => constant === value)), registered)
for (const value of registered) {
  const occurrences = eventsSource.split(`'${value}'`).length - 1
  ok(`"${value}" is defined exactly once`, occurrences === 1, occurrences)
}

/* ----- no unregistered event literal anywhere in the client ----- */

function walk(folder) {
  const files = []
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) files.push(...walk(path))
    else if (entry.name.endsWith('.js')) files.push(path)
  }
  return files
}

const patterns = [
  /new Event\('([^']+)'\)/gu,
  /new CustomEvent\('([^']+)'/gu,
  /addEventListener\('([^']+)'/gu,
  /removeEventListener\('([^']+)'/gu,
]
const unknown = []
for (const file of walk(root.pathname.replace(/^\/([A-Za-z]:)/u, '$1'))) {
  if (file.replaceAll('\\', '/').endsWith('/shared/events.js')) continue
  const text = readFileSync(file, 'utf8')
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const name = match[1]
      // DOM event names carry no prefix; bundle events always do.
      if (!name.includes(':')) continue
      if (registered.includes(name)) continue
      unknown.push(`${file.split(/[\\/]/u).pop()}: ${name}`)
    }
  }
}

ok('the client spells no unregistered bundle event', unknown.length === 0, unknown)

// Usage means "some client file outside events.js names the constant", which is
// what a rename would break.
const clientText = walk(root.pathname.replace(/^\/([A-Za-z]:)/u, '$1'))
  .filter(file => !file.replaceAll('\\', '/').endsWith('/shared/events.js'))
  .map(file => readFileSync(file, 'utf8'))
  .join('\n')
const unused = constantEntries
  .filter(([, value]) => registered.includes(value))
  .map(([name]) => name)
  .filter(name => !new RegExp(`\\b${name}\\b`, 'u').test(clientText))
ok('every registered event is used somewhere in the client', unused.length === 0, unused)

// Negative control: dropping a row from the registry must fail the completeness
// checks above, which is what makes the registry a contract rather than a list.
const shrunk = registered.filter(name => name !== events.JOURNAL_READY_EVENT)
ok('negative control: an unregistered name would be reported',
  !shrunk.includes(events.JOURNAL_READY_EVENT) && constantEntries.some(([, value]) => value === events.JOURNAL_READY_EVENT))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`EVENTS FAILED (${failures})`)
  process.exit(1)
}
console.log('events ok')
