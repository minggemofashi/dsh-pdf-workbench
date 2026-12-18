/**
 * The library home's "向作者反馈" link (2026-12-18):
 *
 *   node test/home-feedback.test.mjs
 *
 * The link sits in the deck's existing top-right utility row (设置 / 刷新 /
 * 向作者反馈 | 书库 01 / 02), on page 1 only. It opens the same prefilled GitHub
 * issue as Settings → 关于: version + browser string only, no files or paths.
 */
import { readFileSync } from 'node:fs'
import { createElement } from 'react'

let renderToStaticMarkup
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; home-feedback render check skipped')
  process.exit(0)
}

globalThis.window = {
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {},
  removeEventListener() {},
  setTimeout: () => 0,
  clearTimeout() {},
  open: () => null,
}
globalThis.document = {
  addEventListener() {},
  removeEventListener() {},
  body: { appendChild() {}, removeChild() {} },
  createElement: () => ({ style: {}, setAttribute() {}, click() {}, remove() {} }),
}

const { LibrariesDeck } = await import('../src/client/features/shelf/deck.js')
const { bindLocale, zh, en } = await import('../src/client/shared/locale.js')
const { feedbackIssueUrl, openExternalLink } = await import('../src/client/shared/feedback.js')
const { GITHUB_URL } = await import('../src/client/shared/links.js')

bindLocale({ bind: () => key => zh[key] ?? key }, 'pdfdesk')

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

/* --------------------------------------------------------------- URL text -- */
const url = feedbackIssueUrl('2.0.2')
const parsed = new URL(url)
const body = parsed.searchParams.get('body') ?? ''
ok('feedback URL targets the project issues/new page', url.startsWith(`${GITHUB_URL}/issues/new?title=`))
ok('feedback URL carries the localized title', parsed.searchParams.get('title') === zh.feedbackTitle)
ok('feedback body carries the plugin version and every section', body.includes('### 插件版本\n2.0.2')
  && body.includes('### 环境（系统 / 浏览器）') && body.includes('### 问题描述')
  && body.includes('### 复现步骤') && body.includes(zh.feedbackBodyNote))
ok('feedback body does not include files or local paths', !/C:\\|D:\\|\.dsh|file:\/\//u.test(body))
ok('feedback URL is the GitHub repo issues endpoint, not a token login', parsed.origin === 'https://github.com'
  && parsed.pathname === '/minggemofashi/dsh-pdf-workbench/issues/new')

/* ---------------------------------------------------------- link fallback -- */
let clicked = null
let windowOpens = 0
globalThis.window.open = () => { windowOpens += 1; return null }
globalThis.document.createElement = tag => ({
  tag, style: {}, href: '', target: '', rel: '',
  setAttribute() {}, click() { clicked = { tag, href: this.href, target: this.target, rel: this.rel } }, remove() {},
})
globalThis.document.body.appendChild = () => {}
openExternalLink('https://github.com/minggemofashi/dsh-pdf-workbench/issues/new?title=x')
ok('an external link opens with exactly one anchor click (target _blank, noopener noreferrer); no window.open duplicate',
  windowOpens === 0 && clicked !== null
    && clicked.href.startsWith('https://github.com/minggemofashi/dsh-pdf-workbench/issues/new')
    && clicked.target === '_blank' && clicked.rel === 'noopener noreferrer', { windowOpens, clicked })

/* ------------------------------------------------------------ SSR layout -- */
const base = {
  libraries: [
    { id: 'l1', name: '数学文件拆分稿', libraryDir: 'D:\\PDF\\数学文件' },
    { id: 'l2', name: '论文库', libraryDir: 'D:\\PDF\\论文' },
  ],
  activeId: 'l1', busy: false, error: '', envTools: { python: true, tex: false }, canRender: false,
  books: [], libraryDir: 'D:\\PDF\\数学文件', workspaceLabel: '',
  sample: { book: { title: '怎样解题', chapters: 12, bytes: 4300000 } }, sampleBusy: false, importBusy: false,
  onToolkitReady: () => {}, onUse: () => {}, onRemove: () => {}, onReveal: () => {}, onAdd: () => {},
  onPick: () => Promise.resolve(''), onSplit: () => {}, onSplitNew: () => {}, onSplitBook: () => {},
  onImportPdf: () => {}, onImport: () => {}, onChooseWorkspace: () => {}, onLoadSample: () => {},
  onCopyPrompt: () => {}, onSettings: () => {}, onReload: () => {},
}
// React SSR warns about the deck's pre-existing SVG attribute spelling
// (stroke-width, …); they are not what this test is about. Keep the output
// readable while still rendering the real component.
const report = console.error
console.error = () => {}
const withFeedback = renderToStaticMarkup(createElement(LibrariesDeck, { ...base, onFeedback: () => {} }))
const without = renderToStaticMarkup(createElement(LibrariesDeck, base))
console.error = report
const topStart = withFeedback.indexOf('md-deck-top')
const topEnd = withFeedback.indexOf('md-deck-home-grid', topStart)
const top = topStart < 0 || topEnd < 0 ? '' : withFeedback.slice(topStart, topEnd)
const labels = [...top.matchAll(/class="md-deck-topbtn"[^>]*>([^<]+)</gu)].map(match => match[1])
ok('the feedback button joins the top-right utility row after 设置 and 刷新, before the page meta',
  labels.length === 3 && labels[0] === '设置' && labels[1] === '刷新' && labels[2] === zh.feedbackHome
    && top.indexOf('向作者反馈') < top.indexOf('md-deck-meta'), { labels, top: top.slice(0, 420) })
ok('the feedback button carries the same hint as Settings → 关于', top.includes(`title="${zh.feedbackHint}"`.replace(/&/g, '&amp;')) || top.includes(zh.feedbackHint))
ok('a deck with no onFeedback callback renders no feedback button', (without.match(/向作者反馈/gu) ?? []).length === 0
  && (without.match(/md-deck-topbtn/gu) ?? []).length === 2)
ok('the feedback button exists on page 1 only', (withFeedback.match(/向作者反馈/gu) ?? []).length === 1)
ok('the top row keeps its existing buttons and no new CSS class is needed', top.includes('md-deck-topbtn')
  && readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8').includes('.md-deck-topbtn {'))

/* --------------------------------------------------------- source wiring -- */
const deckSource = readFileSync(new URL('../src/client/features/shelf/deck.js', import.meta.url), 'utf8')
const workbenchSource = readFileSync(new URL('../src/client/app/use-workbench.js', import.meta.url), 'utf8')
const settingsSource = readFileSync(new URL('../src/client/features/settings/dialog.js', import.meta.url), 'utf8')
ok('use-workbench passes onFeedback wired to the shared issue builder with the catalog version',
  workbenchSource.includes("import { openFeedbackIssue } from '../shared/feedback.js'")
    && workbenchSource.includes("onFeedback: () => openFeedbackIssue(catalog === null ? '' : String(catalog.version ?? ''))"))
ok('Settings → 关于 uses the same shared issue builder (no second copy of the body)',
  settingsSource.includes("import { openExternalLink, openFeedbackIssue } from '../../shared/feedback.js'")
    && settingsSource.includes('const openFeedback = () => openFeedbackIssue(props.version)')
    && !settingsSource.includes('feedbackBodySteps'))
ok('deck renders the feedback affordance from an optional callback (presentation only)',
  deckSource.includes("typeof props.onFeedback === 'function'") && deckSource.includes("format('feedbackHome')")
    && deckSource.includes("format('feedbackHint')"))
ok('locale has the new label in both languages', zh.feedbackHome === '向作者反馈' && en.feedbackHome === 'Send feedback')

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
