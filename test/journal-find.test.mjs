/**
 * Journal find bar (2.6): the heat-map search is a button, not an always-open box.
 *
 *   node test/journal-find.test.mjs
 *
 * The year bar owns a search icon; opening it floats a panel with the input and
 * the newest-first matches. Closing it (or picking a day) returns the year wall
 * without leaving a permanent input in the dialog.
 */
import { readFileSync } from 'node:fs'

const dialog = readFileSync(new URL('../src/client/features/heatmap/dialog.js', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')
const locale = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')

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

ok('the old always-visible box is gone', !dialog.includes('md-journal-search') && !dialog.includes('md-journal-hit'))
ok('the year bar has a search button', dialog.includes('md-journal-find-btn') && dialog.includes('journalSearch'))
ok('the find panel floats from the year bar', dialog.includes('md-journal-find') && dialog.includes('md-journal-find-list'))
ok('matches are sorted newest first', dialog.includes("localeCompare(String(left.day))") && dialog.includes('String(right.day).localeCompare'))
ok('picking a hit selects the day and closes the panel', /setPicked\(item\.day\)\s*\n\s*setFindOpen\(false\)/u.test(dialog))
ok('the input is focused when the panel opens', dialog.includes('findRef.current') && dialog.includes('node.focus()'))
ok('the panel has a close control and hint', dialog.includes('journalSearchClose') && dialog.includes('journalSearchHint'))
ok('new styles exist and the old ones are gone', theme.includes('.md-journal-find {') && theme.includes('.md-journal-find-hit') && !theme.includes('.md-journal-hits'))
ok('both languages label the new panel', locale.includes("journalSearchHint: '输入关键词，按时间倒序显示命中的感悟'")
  && locale.includes("journalSearchHint: 'Type a term; matches are newest first'")
  && locale.includes("journalSearchClose: '关闭搜索'") && locale.includes("journalSearchClose: 'Close search'"))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`JOURNAL FIND FAILED (${failures})`)
  process.exit(1)
}
console.log('journal find ok')
