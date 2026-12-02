/**
 * The settings-tab registry (Phase 4 of docs/REFACTOR-PLAN-2026-12.md).
 *
 * Runs with plain Node, no fixtures and no filesystem beyond reading sources:
 *
 *   node test/settings-tabs.test.mjs
 *
 * Every tab is one row in `SETTINGS_TABS` plus one pane branch in the dialog,
 * and its label lives in both dictionaries. Adding a tab without a pane, or
 * renaming a tab id out from under the stylesheet, fails here instead of
 * showing an empty page in the app.
 */
import { readFileSync } from 'node:fs'

import { DEFAULT_SETTINGS_TAB, SETTINGS_TABS } from '../src/client/features/settings/tabs.js'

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

const dialog = readFileSync(new URL('../src/client/features/settings/dialog.js', import.meta.url), 'utf8')
const locale = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')

const ids = SETTINGS_TABS.map(tab => tab.id)
const labelKeys = SETTINGS_TABS.map(tab => tab.labelKey)

ok('the registry is a non-empty list', Array.isArray(SETTINGS_TABS) && SETTINGS_TABS.length > 0)
ok('the registry is frozen', Object.isFrozen(SETTINGS_TABS) && SETTINGS_TABS.every(Object.isFrozen))
ok('tab ids are unique', new Set(ids).size === ids.length, ids)
ok('label keys are unique', new Set(labelKeys).size === labelKeys.length, labelKeys)
ok('the default tab is registered', ids.includes(DEFAULT_SETTINGS_TAB), DEFAULT_SETTINGS_TAB)

for (const tab of SETTINGS_TABS) {
  // The last tab is the dispatch's final `: about` fallback, so it is the one
  // pane with no `tab ===` branch of its own.
  const isFallback = tab === SETTINGS_TABS[SETTINGS_TABS.length - 1]
  ok(`tab ${tab.id} has a pane branch in the dialog`,
    isFallback
      ? /:\s*about\b/u.test(dialog)
      : dialog.includes(`tab === '${tab.id}'`) || dialog.includes(`'${tab.id}':`))
  const occurrences = locale.split(`      ${tab.labelKey}:`).length - 1
  ok(`tab ${tab.id} has a label in both dictionaries (${occurrences})`, occurrences >= 2)
}

ok('the dialog draws the registry, not a private list',
  dialog.includes('SETTINGS_TABS.map('),
  'dialog.js no longer imports SETTINGS_TABS')

// Negative control: the pre-registry shape (an inline array of labels) must fail
// the "draws the registry" check above.
const inlineList = dialog.replace('SETTINGS_TABS.map(item => ({ id: item.id, label: format(item.labelKey) }))', "const tabs = [{ id: 'reading', label: format('settingsTabReading') }]")
ok('negative control: an inline tab list is caught',
  !inlineList.includes('SETTINGS_TABS.map(') && inlineList !== dialog)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`SETTINGS TABS FAILED (${failures})`)
  process.exit(1)
}
console.log('settings tabs ok')
