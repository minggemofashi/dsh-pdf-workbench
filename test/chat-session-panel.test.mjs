/**
 * The chat session panel (`session-panel.js`), a pure presentational overlay.
 *
 *   node test/chat-session-panel.test.mjs
 *
 * Three groups: an SSR render of the closed/open/empty/hostile states (no
 * `window` in Node, so this also proves the first paint does not need one), the
 * label contract (every visible string comes from `labels`, never the locale),
 * and the static contract (inline `--pdf-*` styles, aria-current, Escape, no
 * local state). Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-session-panel
 */
import { readFileSync } from 'node:fs'

import { bookSessionGroups } from '../src/client/features/chat/session-groups.js'
import { ChatSessionPanel } from '../src/client/features/chat/session-panel.js'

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

/* ----------------------------------------------------------- fixtures -- */
const BOOK = 'book-1'
const chapters = [
  { code: 'c01', title: '第一章 集合' },
  { code: 'c02', title: '第二章 函数' },
]

/** One Record the grouping model accepts. */
function rec(sessionId, code, mode, updatedAt, extra = {}) {
  return {
    sessionId,
    bookId: BOOK,
    code,
    artifact: '',
    mode,
    listed: true,
    title: `[书 ${code}] ${mode}`,
    displayTitle: '',
    running: false,
    updatedAt,
    ...extra,
  }
}

const records = [
  rec('s-gen', 'c01', 'general', 100, { title: '会话 A' }),
  rec('s-qa-2', 'c01', 'qa', 300, { title: '答疑 二', running: true }),
  rec('s-qa-1', 'c01', 'qa', 200, { title: '答疑 一', displayTitle: '答疑 一（显示名）' }),
  rec('s-ex', 'c02', 'exercise', 80, { title: '习题 B' }),
]
const tree = bookSessionGroups(records, chapters, '', BOOK)
const labels = {
  title: '选择会话',
  search: '搜索会话',
  close: '关闭',
  empty: '当前书还没有会话',
  running: '运行中',
  modes: { qa: '问答' },
}

/** The `<button>` element of one rendered session row, children included. */
function buttonTag(html, sessionId) {
  const at = html.indexOf(`data-session-id="${sessionId}"`)
  if (at === -1) return ''
  const start = html.lastIndexOf('<button', at)
  const end = html.indexOf('</button>', at)
  if (start === -1 || end === -1) return ''
  return html.slice(start, end + '</button>'.length)
}

/** How many times a literal appears. */
function countOf(html, literal) {
  return html.split(literal).length - 1
}

/* --------------------------------------------------------------- render -- */
let renderToStaticMarkup = null
let createElement = null
try {
  const server = await import('react-dom/server')
  const react = await import('react')
  renderToStaticMarkup = server.renderToStaticMarkup ?? null
  createElement = react.createElement ?? null
} catch {
  console.log('SKIP  react-dom/server is not installed; the SSR checks are skipped')
}
const canRender = renderToStaticMarkup !== null && createElement !== null

/** Render the panel with the given props. */
function render(props) {
  return renderToStaticMarkup(createElement(ChatSessionPanel, props))
}

if (canRender) {
  /* -------------------------------------------------------------- closed -- */
  ok('a closed panel renders nothing', render({ open: false, groups: tree, labels }) === '')
  ok('a panel without open renders nothing', render({ groups: tree, labels }) === '')
  ok('only the literal true opens the panel', render({ open: 'true', groups: tree, labels }) === '')
  ok('a closed panel with no props at all renders nothing', render({}) === '')

  /* ---------------------------------------------------------------- open -- */
  const contextCalls = []
  const html = render({
    open: true,
    groups: tree,
    query: '答疑',
    current: 's-qa-2',
    labels,
    contextOf: id => {
      contextCalls.push(id)
      return id === 's-qa-2' ? { percent: 42, text: '42%' } : null
    },
    onQuery: () => {},
    onPick: () => {},
    onClose: () => {},
  })
  ok('the open panel is one dialog element',
    html.includes('class="md-chat-session-panel"') && html.includes('role="dialog"'), html.slice(0, 160))
  ok('the dialog is labelled by the caller\'s title', html.includes('aria-label="选择会话"'))
  ok('the title text is visible', html.includes('>选择会话<'))
  ok('the search input is controlled and labelled by the caller',
    html.includes('placeholder="搜索会话"') && html.includes('aria-label="搜索会话"')
    && html.includes('value="答疑"'), html.slice(0, 600))
  ok('the close button is labelled by the caller',
    /<button[^>]*title="关闭"[^>]*aria-label="关闭"[^>]*>×<\/button>/u.test(html), html.slice(0, 800))
  ok('the chapter headings keep the caller\'s chapter order',
    html.indexOf('>第一章 集合</h3>') !== -1
    && html.indexOf('>第一章 集合</h3>') < html.indexOf('>第二章 函数</h3>'), html.slice(0, 2000))
  ok('chapters and modes nest in data attributes',
    html.indexOf('data-code="c01"') < html.indexOf('data-code="c02"')
    && html.indexOf('data-mode="general"') < html.indexOf('data-mode="qa"')
    && html.indexOf('data-mode="qa"') < html.indexOf('data-mode="exercise"'))
  ok('the mode heading uses the caller\'s mode mapping',
    html.includes('>问答</h4>') && html.includes('>会话</h4>') && html.includes('>习题</h4>'))
  ok('rows keep the tree order',
    html.indexOf('data-session-id="s-gen"') < html.indexOf('data-session-id="s-qa-2"')
    && html.indexOf('data-session-id="s-qa-2"') < html.indexOf('data-session-id="s-qa-1"')
    && html.indexOf('data-session-id="s-qa-1"') < html.indexOf('data-session-id="s-ex"'))
  ok('the row shows the display title when present, else the title',
    buttonTag(html, 's-qa-1').includes('答疑 一（显示名）') && buttonTag(html, 's-qa-2').includes('答疑 二'))
  ok('the row shows its mode word',
    buttonTag(html, 's-qa-2').includes('md-chat-session-mode-text') && buttonTag(html, 's-qa-2').includes('问答'))

  // Current row: one highlight, only on the current session.
  ok('exactly one row is current', countOf(html, 'aria-current="true"') === 1, countOf(html, 'aria-current="true"'))
  const currentTag = buttonTag(html, 's-qa-2')
  const otherTag = buttonTag(html, 's-qa-1')
  ok('the current session carries aria-current', currentTag.includes('aria-current="true"'), currentTag.slice(0, 200))
  ok('the current row uses the FLUX blue wash',
    currentTag.includes('background:var(--flux-blue-wash)'), currentTag.slice(0, 400))
  ok('a non-current row carries no aria-current and no highlight',
    !otherTag.includes('aria-current') && !otherTag.includes('background:var(--flux-blue-wash)'), otherTag.slice(0, 200))

  // Running dot: exactly the running row, and only for the literal true.
  ok('the running row carries one dot', countOf(html, 'data-running="true"') === 1
    && currentTag.includes('data-running="true"'), countOf(html, 'data-running="true"'))
  ok('a non-running row carries no dot', !otherTag.includes('data-running'), otherTag.slice(0, 200))
  ok('the dot uses the FLUX blue token', currentTag.includes('background:var(--flux-blue)'), currentTag.slice(0, 400))

  // Context: only when the lookup answers.
  ok('the context text is rendered once for the matching row',
    countOf(html, '42%') === 1 && currentTag.includes('42%'), countOf(html, '42%'))
  ok('a row without context renders no context span',
    !buttonTag(html, 's-gen').includes('md-chat-session-context'))
  ok('the context lookup receives every row id in display order',
    contextCalls.join('|') === 's-gen|s-qa-2|s-qa-1|s-ex', contextCalls)
  ok('the empty copy is not shown while rows exist', !html.includes('当前书还没有会话'))

  // Labels are the only copy: an English label set changes every chrome word.
  const english = render({
    open: true,
    groups: tree,
    current: '',
    labels: { title: 'Select conversation', search: 'Search', close: 'Close', empty: 'Nothing here' },
    onClose: () => {},
  })
  ok('caller labels replace every chrome string',
    english.includes('Select conversation') && english.includes('aria-label="Search"')
    && english.includes('aria-label="Close"') && english.includes('>Close') === false
    && !english.includes('选择会话') && !english.includes('搜索会话'), english.slice(0, 700))
  ok('a missing mode map falls back to the data mode word',
    english.includes('>答疑</h4>') && !english.includes('>问答</h4>'), english.slice(0, 1200))

  /* ---------------------------------------------------------- empty state -- */
  const emptyTree = { total: 0, groups: [] }
  const emptyHtml = render({
    open: true,
    groups: emptyTree,
    query: '',
    labels,
    onQuery: () => {},
    onClose: () => {},
  })
  ok('an empty tree shows the caller\'s empty copy',
    emptyHtml.includes('当前书还没有会话') && emptyHtml.includes('md-chat-session-empty'), emptyHtml.slice(0, 600))
  ok('an empty tree renders no chapter heading',
    !emptyHtml.includes('md-chat-session-chapter'), emptyHtml.slice(0, 600))
  ok('the search stays available in the empty state',
    emptyHtml.includes('aria-label="搜索会话"'), emptyHtml.slice(0, 600))
  ok('an empty bare group array is the empty state',
    render({ open: true, groups: [], labels }).includes('当前书还没有会话'))
  ok('chapter rows carrying no session are the empty state',
    render({
      open: true,
      groups: { total: 0, groups: [{ code: 'c01', title: '第一章', modes: [{ mode: 'qa', modeText: '答疑', rows: [] }] }] },
      labels,
    }).includes('当前书还没有会话'))
  ok('missing groups are the empty state',
    render({ open: true, labels }).includes('当前书还没有会话'))

  /* ------------------------------------------------------- hostile input -- */
  const xssTree = {
    total: 1,
    groups: [{
      code: 'c01',
      title: '<b>章</b>',
      modes: [{
        mode: 'qa',
        modeText: '答疑',
        rows: [{
          sessionId: 's-x', mode: 'qa', title: '<img src=x>', displayTitle: '', running: false, updatedAt: 0, modeText: '答疑',
        }],
      }],
    }],
  }
  const xss = render({ open: true, groups: xssTree, labels })
  ok('chapter and row titles are escaped, never injected',
    xss.includes('&lt;b&gt;章&lt;/b&gt;') && xss.includes('&lt;img src=x&gt;')
    && !xss.includes('<img') && !xss.includes('<b>章</b>'), xss.slice(0, 900))
  ok('a non-true running value is not a running row',
    countOf(render({
      open: true,
      groups: {
        total: 2,
        groups: [{
          code: 'c01',
          title: '第一章',
          modes: [{
            mode: 'qa',
            modeText: '答疑',
            rows: [
              { sessionId: 's-a', mode: 'qa', title: '真值', displayTitle: '', running: 1, updatedAt: 0, modeText: '答疑' },
              { sessionId: 's-b', mode: 'qa', title: '真', displayTitle: '', running: true, updatedAt: 1, modeText: '答疑' },
            ],
          }],
        }],
      },
      labels,
    }), 'data-running="true"') === 1)
  let throwingHtml = ''
  try {
    throwingHtml = render({
      open: true,
      groups: tree,
      labels,
      contextOf: () => { throw new Error('usage request raced a closed session') },
    })
  } catch {
    throwingHtml = ''
  }
  ok('a throwing contextOf does not break the panel', throwingHtml.includes('md-chat-session-panel'))
  const percentZero = render({
    open: true,
    groups: {
      total: 1,
      groups: [{
        code: 'c01',
        title: '第一章',
        modes: [{ mode: 'qa', modeText: '答疑', rows: [{ sessionId: 's-p', mode: 'qa', title: '行', displayTitle: '', running: false, updatedAt: 0, modeText: '答疑' }] }],
      }],
    },
    labels,
    contextOf: () => ({ percent: 0 }),
  })
  ok('a numeric zero percent still renders its context text',
    percentZero.includes('md-chat-session-context') && percentZero.includes('0%'), percentZero.slice(0, 900))
  const stringContext = render({
    open: true,
    groups: tree,
    labels,
    contextOf: () => '42%',
  })
  ok('a non-object context answer renders nothing',
    !stringContext.includes('md-chat-session-context'), stringContext.slice(0, 900))
  let missingIdCalls = 0
  const missingId = render({
    open: true,
    groups: {
      total: 1,
      groups: [{
        code: 'c01',
        title: '第一章',
        modes: [{ mode: 'qa', modeText: '答疑', rows: [{ mode: 'qa', title: '无 id', displayTitle: '', running: false, updatedAt: 0, modeText: '答疑' }] }],
      }],
    },
    labels,
    contextOf: () => { missingIdCalls += 1; return null },
  })
  ok('the context lookup is not called for a row without a session id',
    missingId.includes('无 id') && missingIdCalls === 0, missingIdCalls)
  ok('missing labels do not throw and still render the rows',
    render({ open: true, groups: tree }).includes('data-session-id="s-gen"'))
}

/* ------------------------------------------------------------- static -- */
const source = readFileSync(new URL('../src/client/features/chat/session-panel.js', import.meta.url), 'utf8')
ok('the panel imports only the kit and the React aliases',
  /from '\.\.\/\.\.\/shared\/kit\.js'/u.test(source)
  && /from '\.\.\/\.\.\/shared\/react\.js'/u.test(source)
  && (source.match(/^import /gmu) ?? []).length === 2)
ok('the panel imports neither the locale nor the theme',
  !/shared\/locale|shared\/session-modes|app\/theme/u.test(source))
ok('the panel holds no local state', !/\buseState\b/u.test(source) && !/useReducer/u.test(source))
ok('the panel is a pane-scoped absolute overlay',
  /position: 'absolute'/u.test(source) && /inset: '8px'/u.test(source) && /zIndex: 70/u.test(source))
ok('the overlay carries the FLUX ink border, blue hard shadow and square corner',
  /border: '1.5px solid var\(--flux-ink\)'/u.test(source)
  && /boxShadow: '5px 5px 0 var\(--flux-blue\)'/u.test(source)
  && /borderRadius: '3px'/u.test(source))
ok('the current row is highlighted with the FLUX blue wash',
  /background: 'var\(--flux-blue-wash\)'/u.test(source))
ok('the running dot is the accent token only for running === true',
  /'data-running': 'true'/u.test(source) && /row\.running === true/u.test(source)
  && /background: 'var\(--flux-blue\)'/u.test(source))
ok('the current row sets aria-current',
  /'aria-current': isCurrent \? 'true' : undefined/u.test(source))
ok('the panel exposes the three verbs and names the picked chapter',
  /props\.onQuery\(value\)/u.test(source) && /props\.onPick\(row, chapter\)/u.test(source)
  && /onClose !== null\) onClose\(\)/u.test(source)
  && /onClick: \(\) => onPick\(row, chapterRef\)/u.test(source))
ok('Escape closes and the listener is removed',
  /event\.key !== 'Escape'/u.test(source) && /removeEventListener\('keydown'/u.test(source))
ok('the Escape listener is SSR-safe',
  /typeof window === 'undefined'/u.test(source))
ok('the search input is controlled by the caller',
  /value: query,/u.test(source) && /onChange: onQuery,/u.test(source))
ok('the panel never writes storage and never fetches',
  !/localStorage|sessionStorage|\bfetch\s*\(/u.test(source))
ok('the styles carry no hardcoded colour, gradient or rgb()',
  !/#[0-9a-f]{3,8}\b/iu.test(source) && !/\brgba?\(/u.test(source)
  && !/hsl\(/u.test(source) && !/gradient/iu.test(source))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT SESSION PANEL FAILED (${failures})`)
  process.exit(1)
}
console.log('chat session panel ok')
