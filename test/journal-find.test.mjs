/**
 * Journal search: the heat map's search button opens the 感悟 window.
 *
 *   node test/journal-find.test.mjs
 *
 * The old in-dialog find bar is gone. The window lists the most recent notes
 * before anything is typed (preview + date), narrows the same list through the
 * journal route when a term is typed, highlights the hit, and opens one day's
 * note when a row is picked. The reminder-quote editor is not part of it: that
 * lives in Settings → 番茄钟.
 */
import { readFileSync } from 'node:fs'

const dialog = readFileSync(new URL('../src/client/features/heatmap/dialog.js', import.meta.url), 'utf8')
const window = readFileSync(new URL('../src/client/features/insights/window.js', import.meta.url), 'utf8')
const settings = readFileSync(new URL('../src/client/features/settings/messages.js', import.meta.url), 'utf8')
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

ok('the year bar keeps one search button', dialog.includes('md-journal-find-btn') && dialog.includes('journalSearch'))
ok('the search button asks the workbench for the window', dialog.includes('props.onSearch()'))
ok('the old in-dialog find panel is gone', !dialog.includes('md-journal-find-list') && !dialog.includes('findOpen') && !dialog.includes('findRef'))
ok('the window lists recent notes before a search',
  window.includes("request('GET', 'journal')") && window.includes('setNotes(')
  && window.includes('localeCompare(String(left.day))') && window.includes('RECENT_LIMIT'))
ok('a typed term searches the journal route',
  window.includes('journal?q=') && window.includes('SEARCH_DELAY_MS'))
ok('results are rows with the date on the right',
  window.includes('md-insights-row') && window.includes('md-insights-row-date'))
ok('the hit is highlighted', window.includes('md-insights-hit') && window.includes("h('mark'"))
ok('the empty state has one primary action',
  window.includes('md-insights-empty') && window.includes('insightsOpenToday'))
ok('picking a row opens that day', /CustomEvent\(OPEN_JOURNAL_EVENT, \{ detail: \{ day: value \} \}\)/u.test(window))
ok('the window reuses the settings shell',
  window.includes('md-settings-modal md-insights-modal') && window.includes('md-settings-content md-insights-content'))
ok('the reminder editor is not part of this window',
  !window.includes('writeClockMessages') && !window.includes('insightsTabMessages')
  && !window.includes('md-clock-msg')
  && settings.includes('function ClockMessagesRow'))
ok('both languages label the window and the empty state',
  locale.includes("insightsTitle: '感悟'") && locale.includes("insightsTitle: 'Notes'")
  && locale.includes("insightsSearchPlaceholder: '搜索感悟内容'") && locale.includes("insightsSearchPlaceholder: 'Search note text'")
  && locale.includes("insightsCount: '{n} 天有感悟'") && locale.includes("insightsNoNotes: '还没有感悟'"))
ok('the insights styles exist and the old popover styles are gone',
  theme.includes('.md-insights-row ') && theme.includes('.md-insights-row-date') && theme.includes('.md-insights-hit')
  && theme.includes('.md-insights-searchbar') && !theme.includes('.md-journal-find {') && !theme.includes('.md-journal-find-hit'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`JOURNAL FIND FAILED (${failures})`)
  process.exit(1)
}
console.log('journal find ok')
