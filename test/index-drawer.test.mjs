/**
 * Reader index entry + one shared left drawer: grouping logic, static render,
 * and the replacement of the old theorem dropdown / bookmark popup mounts.
 *
 *   node test/index-drawer.test.mjs
 */
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { IndexDrawer, currentSectionOf, groupIndexRows } from '../src/client/features/reader/index-drawer.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
}

const rows = [
  { id: 'sec-1', type: 'section', page: 1, title: '第一节', order: 0 },
  { id: 'thm-1', type: 'theorem', page: 1, pageEnd: 2, title: '定理一', order: 1 },
  { id: 'sec-2', type: 'section', page: 3, title: '第二节', order: 2 },
  { id: 'thm-2', type: 'theorem', page: 3, pageEnd: 4, title: '定理二', order: 3 },
]
const groups = groupIndexRows(rows)
ok('sections group their following theorem rows in reading order',
  groups.length === 2 && groups[0].section.id === 'sec-1' && groups[0].items.map(row => row.id).join(',') === 'thm-1'
  && groups[1].section.id === 'sec-2' && groups[1].items[0].id === 'thm-2', groups)
ok('rows before any section stay visible in an orphan group',
  groupIndexRows([rows[1], rows[0]])[0].key === '__orphans'
  && groupIndexRows([rows[1], rows[0]])[1].section.id === 'sec-1')
ok('the current theorem selects its owning section; outside one the nearest previous section is used',
  currentSectionOf(groups, { id: 'thm-2' }) === 'sec-2'
  && currentSectionOf(groups, { id: 'none' }) === 'sec-1'
  && currentSectionOf(groups, null) === 'sec-1')

const html = renderToStaticMarkup(React.createElement(IndexDrawer, {
  bookId: 'book', code: 'c01', page: 3, pages: '11-17', origin: 'reader',
}))
ok('the single icon trigger renders with an SVG, accessible name, and dialog popup state',
  html.includes('md-index-trigger') && html.includes('<svg') && html.includes('aria-label="indexToggle"')
  && html.includes('aria-haspopup="dialog"') && html.includes('aria-expanded="false"') && !html.includes('md-address-chip'))
ok('closed state mounts no drawer until the trigger opens', !html.includes('md-index-drawer') && !html.includes('md-index-search'))

const reader = readFileSync(new URL('../src/client/features/reader/reader.js', import.meta.url), 'utf8')
const side = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const drawer = readFileSync(new URL('../src/client/features/reader/index-drawer.js', import.meta.url), 'utf8')
const dialogs = readFileSync(new URL('../src/client/app/panes/dialogs.js', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')
const locale = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')
ok('main reader and split pane both mount the same IndexDrawer and no old AddressChip',
  reader.includes('h(IndexDrawer, {') && !reader.includes('h(AddressChip, {')
  && side.includes('h(IndexDrawer, {') && !side.includes('h(AddressChip, {'))
ok('the main reader index SVG trigger sits inside the annotation drawbar, not in the top bar', (() => {
  const drawbar = reader.indexOf("className: 'md-reader-drawbar'")
  const index = reader.indexOf('h(IndexDrawer, {')
  const nextSection = reader.indexOf("format('chatTabLabel')", drawbar)
  return drawbar >= 0 && index > drawbar && nextSection > drawbar && index < nextSection
    && /\.md-reader \.md-reader-drawbar \.md-index-trigger/u.test(theme)
    && !theme.includes('.md-reader .md-reader-bar .md-index-trigger')
})())
ok('the split pane / right preview index SVG trigger sits inside the annotation section, not the top row', (() => {
  const top = side.indexOf("className: 'md-side-row md-side-row-top'")
  const annot = side.indexOf("className: 'md-side-row md-side-row-annot'")
  const index = side.indexOf('indexEntry,', top)
  return top >= 0 && annot > top && index > annot
})())
ok('the old bookmark toolbar button and centered BookmarkDialog mount are retired',
  !reader.includes('format(\'bookmarksToggle\')') && !dialogs.includes('h(BookmarkDialog, {'))
ok('directory single click selects/toggles while double click and Enter jump, and jumps keep the drawer open',
  /onClick: \(\) => \{\s*setSelectedId\(row\.id\)/u.test(drawer)
  && drawer.includes('onDoubleClick: () => jump(row)') && drawer.includes("if (event.key !== 'Enter') return")
  && !drawer.includes('jump(row); setOpen(false)') && !drawer.includes('setOpen(false); jump'))
ok('bookmark tab supports add, rename, delete through the existing chapter bookmark API',
  drawer.includes('loadChapterBookmarks(bookId, code)') && drawer.includes('saveChapterBookmarks(bookId, code, list)')
  && drawer.includes('const addBookmark = async () =>') && drawer.includes('const commitRename = async () =>')
  && drawer.includes("format('bookmarkDelete')"))
ok('search shows a combined result area with toc/bookmark/text tags and local-only API',
  drawer.includes('const tocHits = useMemo') && drawer.includes('const bookmarkHits = useMemo')
  && drawer.includes('searchChapterText(bookId, code, q)')
  && ['indexTocTag', 'indexBookmarkTag', 'indexTextTag'].every(key => drawer.includes(`format('${key}')`)))
ok('Ctrl/Cmd+F opens the focused reading area drawer and selects the search input without stealing the browser shortcut outside it',
  drawer.includes("String(event.key).toLowerCase() !== 'f'")
  && drawer.includes('event.ctrlKey || event.metaKey')
  && drawer.includes("node.closest('.md-reader, .md-side')")
  && drawer.includes('root.contains(active)')
  && drawer.includes('searchRef.current?.select?.()'))
ok('the drawer portals inside its own reader/side root so it overlays without resizing the page',
  drawer.includes("node.closest('.md-reader, .md-side')") && drawer.includes('createPortal(')
  && drawer.includes("className: 'md-index-drawer', role: 'dialog'"))
ok('new drawer CSS uses only existing --pdf-* tokens, no new hard-coded colour',
  (() => {
    const start = theme.indexOf('/* Reader index:')
    const end = theme.indexOf('@media (prefers-reduced-motion: reduce)', start)
    const css = theme.slice(start, end)
    return start >= 0 && /--pdf-bg/.test(css) && !/#[0-9a-f]{3,8}\b/iu.test(css) && !/rgb\(/u.test(css)
      && !/\bmd-address\b/u.test(css)
  })())
ok('all new locale keys exist in both zh and en tables',
  ['indexToggle', 'indexTitle', 'indexTabToc', 'indexTabBookmarks', 'indexSearchPlaceholder', 'indexEmptySearch']
    .every(key => (locale.match(new RegExp(`^\\s{6}${key}:`, 'gmu')) ?? []).length === 2))

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
