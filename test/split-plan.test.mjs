/**
 * The split plan (T-20261201-U6): ranges, conflicts, output folders and the
 * panel's controls.
 *
 *   node test/split-plan.test.mjs
 *
 * Three halves:
 *
 *   - the Host's pure planning (`src/host/split-plan.js`): the range grammar,
 *     cut points to ranges, which files count as a previous split, and where a
 *     retry lands;
 *   - the panel's pure editor (`src/client/features/split/ranges.js`): the
 *     typed box must cover 1..N exactly, and Chinese punctuation is accepted;
 *   - the wiring: the job routes exist, the dialog starts/polls/cancels, the
 *     per-page mode, the conflict question and the "un-named splits" reveal are
 *     all reachable (plus a `react-dom/server` render of the panel).
 */
import { readFileSync } from 'node:fs'

const { parseSplitRanges, rangesFromCuts: hostRangesFromCuts, splitConflicts, splitFilePrefix, splitOutputDir } = await import('../src/host/split-plan.js')
const { parseRangeText, rangesByStep, rangesFromCuts: clientRangesFromCuts, rangesToSpec } = await import('../src/client/features/split/ranges.js')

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
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/* ------------------------------------------------------------- host rules -- */

same('ranges parse to pairs', parseSplitRanges('1-10,11-20').ranges, [[1, 10], [11, 20]])
same('a single page is a range', parseSplitRanges('7').ranges, [[7, 7]])
same('Chinese separators are accepted', parseSplitRanges('1-10，11-20、21-30；31').spec, '1-10,11-20,21-30,31')
ok('empty ranges are rejected', parseSplitRanges('').ok === false && parseSplitRanges('  ').ok === false)
ok('a malformed piece is rejected', parseSplitRanges('1-10,abc').ok === false)
ok('a range below page 1 is rejected', parseSplitRanges('0-3').ok === false && parseSplitRanges('5-3').ok === false)
ok('overlapping ranges are rejected', parseSplitRanges('1-10,10-20').ok === false && parseSplitRanges('1-10,5-20').ok === false)
ok('a descending range is rejected', parseSplitRanges('11-20,1-10').ok === false)

same('cuts become contiguous ranges', hostRangesFromCuts(20, [10]), [[1, 10], [11, 20]])
same('several cuts and an end cut', hostRangesFromCuts(20, [5, 10, 20]), [[1, 5], [6, 10], [11, 20]])
same('no cuts means one range', hostRangesFromCuts(9, []), [[1, 9]])
same('out-of-range cuts are dropped', hostRangesFromCuts(9, [0, 9, 12, -2]), [[1, 9]])
same('client cuts agree with the host', clientRangesFromCuts(20, [5, 10]), [[1, 5], [6, 10], [11, 20]])
same('client ranges serialize canonically', rangesToSpec([[1, 10], [11, 11], [12, 20]]), '1-10,11,12-20')
same('every-N chunks a book into N-page files', rangesByStep(25, 10), [[1, 10], [11, 20], [21, 25]])
same('every-N clamps a bad step to one page', rangesByStep(5, 0), [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]])
same('every-N on an empty book is empty', rangesByStep(0, 10), [])

same('only chapter files are conflicts', splitConflicts(['书_c00_甲_p001-010.pdf', '封面.jpg', '书_c01_乙_p011-020.PDF', '笔记.txt']),
  ['书_c00_甲_p001-010.pdf', '书_c01_乙_p011-020.PDF'])
same('a folder with no chapters has no conflict', splitConflicts(['notes.md']), [])

ok('the file prefix mirrors the tool', splitFilePrefix('线代_第一册') === '线代第一册', splitFilePrefix('线代_第一册'))
ok('a path-hostile stem falls back to book', splitFilePrefix('///') === 'book' && splitFilePrefix('') === 'book')
ok('a long stem is capped at 80 with an ellipsis', splitFilePrefix('书'.repeat(100)) === `${'书'.repeat(79)}…`
  && splitFilePrefix('书'.repeat(100)).length === 80)
ok('the cap keeps the distinguishing tail words', splitFilePrefix('数学分析 上册') === '数学分析上册'
  && splitFilePrefix('拓扑学 白皮书') === '拓扑学白皮书')

const exists = path => path.endsWith('已存在')
const outDir = splitOutputDir('D:\\分片', '书', false)
ok('a first split uses the plain folder', outDir === 'D:\\分片\\书' || outDir === 'D:/分片/书' || outDir.endsWith('分片\\书'), outDir)
ok('"another folder" picks a free suffix', /-2$/u.test(splitOutputDir('D:\\分片', '书', true)), splitOutputDir('D:\\分片', '书', true))
void exists

/* ----------------------------------------------------------- client rules -- */

same('typed ranges cover 1..N', parseRangeText('1-10,11-20', 20).ranges, [[1, 10], [11, 20]])
same('typed ranges produce cut points', parseRangeText('1-10,11-20', 20).cuts, [10])
same('Chinese separators in the box', parseRangeText('1-10，11-20', 20).ok, true)
ok('a gap is refused', parseRangeText('1-10,12-20', 20).error === 'gap')
ok('an overlap is refused', parseRangeText('1-10,10-20', 20).error === 'gap')
ok('a short plan is refused', parseRangeText('1-10', 20).error === 'bounds')
ok('a plan past the end is refused', parseRangeText('1-30', 20).error === 'bounds')
ok('an empty box is refused', parseRangeText('', 20).error === 'empty')
ok('a bad piece is refused', parseRangeText('1-10,abc', 20).error === 'format')

/* ---------------------------------------------------------------- wiring -- */

const environment = readFileSync(new URL('../src/host/routes/environment.js', import.meta.url), 'utf8')
ok('the job status and cancel routes exist', environment.includes('${PREFIX}/split/status') && environment.includes('${PREFIX}/split/cancel'))
ok('a split returns a job instead of waiting', environment.includes('startSplitJob({') && environment.includes('splitJobStatus(job.id)'))
ok('a conflict is reported before writing', environment.includes("conflict: 'overwrite'") && environment.includes('splitConflicts(names)'))
ok('the output folder comes from the file stem', environment.includes('basename(source.path, extname(source.path))'))
ok('an index library is flagged', environment.includes('indexed') && environment.includes('索引.json'))

const dialog = readFileSync(new URL('../src/client/features/split/dialog.js', import.meta.url), 'utf8')
ok('the panel starts a job and polls it', dialog.includes("request('POST', 'split'") && dialog.includes('split/status?id=') && dialog.includes('SPLIT_POLL_MS'))
ok('the panel can cancel a job', dialog.includes("request('POST', 'split/cancel'") && dialog.includes('cancelJob'))
ok('a running job is confirmed before closing', dialog.includes('splitCloseRunning') && dialog.includes('runningRef.current'))
ok('the per-page mode ignores the scissors', dialog.includes("mode === 'pages'") && dialog.includes("everyPage ? format('splitModePagesHint')"))
ok('the range box is wired both ways', dialog.includes('typeRanges') && dialog.includes('parseRangeText(') && dialog.includes('splitRangeInvalid'))
ok('the conflict question has three answers', dialog.includes("startSplit('overwrite')") && dialog.includes("startSplit('suffix')") && dialog.includes('splitConflictCancel'))
ok('the preview counts beyond six', dialog.includes('splitPreviewMore') && dialog.includes('previewMore'))
ok('the panel traps focus and inerts the page', dialog.includes("panel.querySelectorAll(selector)") && dialog.includes('child.inert = true') && dialog.includes('previous.focus()'))
ok('the result reveals un-named splits', dialog.includes('splitShowLoose') && dialog.includes('looseHidden'))
ok('the result explains where it went', dialog.includes('splitResultFiled') && dialog.includes('splitIndexHint'))
const rangesModule = readFileSync(new URL('../src/client/features/split/ranges.js', import.meta.url), 'utf8')
ok('the range editor is a shared module', rangesModule.includes('export') && dialog.includes("from './ranges.js'"))

/* ------------------------------------------------------- rendered panel -- */

let renderToStaticMarkup
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  renderToStaticMarkup = null
}
if (renderToStaticMarkup === null) {
  console.log('SKIP  react-dom/server is not installed; the split panel render check is skipped')
} else {
  const { createElement } = await import('react')
  globalThis.window = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
    setTimeout: () => 0,
    clearTimeout() {},
    clearInterval() {},
    setInterval: () => 0,
  }
  const { bindLocale, en, zh } = await import('../src/client/shared/locale.js')
  bindLocale({ bind: () => key => zh[key] ?? en[key] ?? key }, 'pdfdesk')
  const { SplitDialog, SplitResultDialog } = await import('../src/client/features/split/dialog.js')
  const book = { id: '书', title: '书', chapters: [{ code: 'c00', file: '书', whole: true }] }
  let html = ''
  try {
    html = renderToStaticMarkup(createElement(SplitDialog, { book, libraryId: 'lib-test', onClose: () => {}, onDone: () => {} }))
  } catch (error) {
    failures += 1
    console.log(`FAIL  the split panel renders: ${error.constructor.name}: ${error.message}`)
  }
  checks += 1
  ok('the split panel renders both modes', html.includes(zh.splitModeCuts) && html.includes(zh.splitModePages))
  ok('the split panel renders the range box', html.includes(zh.splitRangeInput) && html.includes('md-split-range-input'))
  let resultHtml = ''
  try {
    resultHtml = renderToStaticMarkup(createElement(SplitResultDialog, {
      book,
      result: { files: 3, indexed: true },
      filed: 0,
      group: null,
      showLoose: false,
      onShowLoose: () => {},
      onClose: () => {},
    }))
  } catch (error) {
    failures += 1
    console.log(`FAIL  the result dialog renders: ${error.constructor.name}: ${error.message}`)
  }
  checks += 1
  ok('the result dialog offers the un-named reveal', resultHtml.includes(zh.splitShowLoose))
  ok('the result dialog explains the index library', resultHtml.includes(zh.splitIndexHint))
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SPLIT PLAN FAILED (${failures})`)
  process.exit(1)
}
console.log('split plan ok')
