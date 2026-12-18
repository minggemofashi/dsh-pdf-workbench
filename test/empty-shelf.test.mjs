/**
 * The empty shelf and its import entry (T-20261201-T10).
 *
 *   node test/empty-shelf.test.mjs
 *
 * Rendered through `react-dom/server`, so this is the real component tree, not a
 * string grep. Pins the user-visible shape: an empty library shows the same
 * "+ 导入 PDF" card as the shelf grid (not a bare button), and a library whose
 * books are all hidden behind the switches offers a button to reveal them.
 */
import { createElement } from 'react'

// `react-dom` is only a test-time renderer; a checkout that did not install it
// still gets a green run (the dev node_modules here has it).
let renderToStaticMarkup
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the empty-shelf render check needs it')
  process.exit(0)
}

globalThis.window = {
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {},
  removeEventListener() {},
  setTimeout: () => 0,
  clearTimeout() {},
}

const { shelfView, reorderTopOrder, displayTopOrder } = await import('../src/client/features/shelf/view.js')
const { Shelf } = await import('../src/client/features/shelf/shelf.js')
const { bindLocale, en, zh } = await import('../src/client/shared/locale.js')

// The plugin binds the host locale service at apply time; tests get the bundled
// dictionaries so the rendered text is the real copy, not raw keys.
bindLocale({ bind: () => key => zh[key] ?? en[key] ?? key }, 'pdfdesk')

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

/** The view of one shelf, as the page computes it. */
function viewOf(books, options = {}) {
  return shelfView({
    books,
    groups: { hidden: [], shelves: [], main: [] },
    group: options.group ?? null,
    showWhole: options.showWhole === true,
    showLoose: options.showLoose === true,
    wholeAlways: [],
    hiddenLabel: '隐藏',
  })
}

/** The full props object `Shelf` destructures. */
function propsOf(view, overrides = {}) {
  const noop = () => {}
  return {
    view,
    showWhole: false,
    showLoose: false,
    onToggleWhole: noop,
    onToggleLoose: noop,
    cardRefs: new Map(),
    selected: new Set(),
    covers: new Set(),
    generated: new Set(),
    group: null,
    showAddPdf: true,
    canAddToShelf: false,
    wholeFormApplicable: false,
    wholeFormAllPinned: false,
    onSelect: noop,
    onToggle: noop,
    onOpen: noop,
    registerRef: noop,
    onOpenGroup: noop,
    onDeleteGroup: noop,
    onCreateShelf: noop,
    onAddToShelf: noop,
    onHide: noop,
    onUnhide: noop,
    onRemoveFromShelf: noop,
    onWholeForm: noop,
    onResetWholeForms: noop,
    onTrashSelected: noop,
    onTrashBook: noop,
    onClear: noop,
    onImportPdf: noop,
    showHeatmap: false,
    topOrder: [],
    onOpenHeatmap: noop,
    onReorderDrop: noop,
    onReorderTop: noop,
    ...overrides,
  }
}

const render = props => renderToStaticMarkup(createElement(Shelf, props))

/* --------------------------------------------------------------- empty shelf -- */
const empty = viewOf([])
const html = render(propsOf(empty))
ok('an empty shelf keeps the empty-state title', html.includes('md-empty-title') && html.includes('这个书架还没有书'))
ok('an empty shelf shows the add-PDF card', html.includes('md-empty-cards') && html.includes('md-card-add'), html.slice(0, 160))
ok('the card carries the import copy', html.includes('导入 PDF'))
ok('a library without an import handler hides the card', !render(propsOf(empty, { onImportPdf: undefined })).includes('md-card-add'))

/* ------------------------------------------------------ only hidden books -- */
const hiddenBooks = viewOf([{ id: 'B', title: 'B', author: '', whole: true, loose: true, chapters: [] }])
const hiddenHtml = render(propsOf(hiddenBooks))
ok('only-hidden books show the reveal state', hiddenHtml.includes('这里只有未识别书籍'))
ok('the reveal state offers the whole-book switch', hiddenHtml.includes('md-empty-actions') && hiddenHtml.includes('整本书 (1)'), hiddenHtml.slice(0, 200))

/* ------------------------------------------------------------ normal shelf -- */
const one = viewOf([{ id: 'B', title: 'B', author: '', whole: true, loose: true, chapters: [] }], { showWhole: true })
const oneHtml = render(propsOf(one, { showWhole: true }))
ok('a visible shelf renders its grid', oneHtml.includes('md-grid'))
ok('the grid still ends with the import card', oneHtml.includes('md-card-add'))
const generalHtml = render(propsOf(one, { showWhole: true, onOpenGeneral: () => {} }))
ok('the main shelf renders the general-conversation tile with the heat-map paper cover and its chat subtitle',
  generalHtml.includes('md-card md-gen-shelf-tile') && generalHtml.includes('md-cover') && generalHtml.includes('md-cover-rule')
    && generalHtml.includes('通用会话') && generalHtml.includes('与书库自由聊'))
ok('the general tile joins top-card dragging but is not a book-drop shelf or deletable collection',
  generalHtml.includes('data-top-id="__general"') && !generalHtml.includes('data-shelf-id="__general"'))
ok('a legacy saved top-card order places general right beside the heat map; explicit/new orders are preserved',
  displayTopOrder(['heatmap', 'shelf-a', 'hidden']).join('|') === 'heatmap|__general|shelf-a|hidden'
    && displayTopOrder(['shelf-a', 'heatmap', 'shelf-b']).join('|') === 'shelf-a|heatmap|__general|shelf-b'
    && displayTopOrder(['shelf-a', 'hidden']).join('|') === '__general|shelf-a|hidden'
    && displayTopOrder(['__general', 'heatmap', 'shelf-a']).join('|') === '__general|heatmap|shelf-a'
    && displayTopOrder([]).length === 0)
ok('the shared top-card reorder helper can move the general tile anywhere and preserves every other item',
  reorderTopOrder(['heatmap', '__general', 'shelf-a'], '__general', null).join('|') === 'heatmap|shelf-a|__general'
    && reorderTopOrder(['heatmap', '__general', 'shelf-a'], '__general', 'shelf-a').join('|') === 'heatmap|__general|shelf-a'
    && reorderTopOrder(['heatmap', '__general', 'shelf-a'], 'shelf-a', 'heatmap').join('|') === 'shelf-a|heatmap|__general'
    && reorderTopOrder(['heatmap', '__general', 'shelf-a'], '__general', 'heatmap').join('|') === '__general|heatmap|shelf-a')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`EMPTY SHELF FAILED (${failures})`)
  process.exit(1)
}
console.log('empty shelf ok')
