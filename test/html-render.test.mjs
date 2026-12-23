/**
 * The HTML renderer: self-contained output, notes callouts, math, TOC, images,
 * print CSS and the old `print.js` contract.
 *
 *   node test/html-render.test.mjs
 *
 * The renderer is the Host half of the HTML product (S1). It must not depend on
 * the network: the parser and KaTeX come from `vendor/`, images are inlined,
 * and raw HTML from a note is escaped. Real artifacts are rendered when the
 * local library is readable, so a synthetic sample cannot hide a regression in
 * the callout/math syntax the models actually write.
 */
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import { printPageHtml } from '../src/host/print.js'
import { normalizeMathDelimiters, renderMarkdownFragment, renderMarkdownHtml } from '../src/host/html-render.js'
import { createChapterRoutes } from '../src/host/routes/chapter.js'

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

/** Body between `<article>` and `</article>`. */
function article(html) {
  const start = html.indexOf('<article class="pdfdesk-doc">')
  const end = html.indexOf('</article>')
  if (start < 0 || end < 0) return ''
  return html.slice(start + '<article class="pdfdesk-doc">'.length, end)
}

/**
 * The text of the last `<script>` block of a document: the bridge when the
 * document was rendered with `bridge: true`, the print helper otherwise.
 * @param {string} html - complete document.
 * @returns {string} the script body.
 */
function lastScriptOf(html) {
  const open = html.lastIndexOf('<script>')
  const close = html.lastIndexOf('</script>')
  return open < 0 || close < open ? '' : html.slice(open + '<script>'.length, close)
}

/**
 * The fixed interaction bridge among a document's scripts. Since renderer 24
 * a bridge document also ships the independent geometry-only inner-scroll
 * reporter after it, so "last script" no longer names the bridge.
 * @param {string} html - complete document.
 * @returns {string} the bridge script body, or '' when the document has none.
 */
function bridgeScriptOf(html) {
  for (const match of html.matchAll(/<script>\n([\s\S]*?)<\/script>/gu)) {
    if (match[1].includes("'pdfdesk:open-address'")) return match[1]
  }
  return ''
}

/**
 * The first CSS block whose header matches, braces balanced.
 * @param {string} css - stylesheet text.
 * @param {string} header - opening text, e.g. `@media print {`.
 * @returns {{ start: number, end: number, body: string } | null} offsets and inner text.
 */
function cssBlock(css, header) {
  const start = css.indexOf(header)
  const open = start < 0 ? -1 : css.indexOf('{', start)
  if (open < 0) return null
  let depth = 0
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === '{') depth += 1
    else if (css[index] === '}') {
      depth -= 1
      if (depth === 0) return { start, end: index + 1, body: css.slice(open + 1, index) }
    }
  }
  return null
}

/**
 * Whether one fake element matches one simple selector. Only the shapes the
 * fixed bridge uses are understood (`tag`, `.class`, `[attr]`, `[attr="v"]`,
 * `[attr^="v"]`), which is exactly what its click path asks for.
 * @param {object} node - fake element.
 * @param {string} rule - one selector from a comma list.
 * @returns {boolean} whether it matches.
 */
function fakeMatches(node, rule) {
  const valued = /\[([A-Za-z-]+)(\^?)=\s*"([^"]*)"\]/u.exec(rule)
  const present = valued === null ? /\[([A-Za-z-]+)\]/u.exec(rule) : null
  const rest = rule.replace(valued !== null ? valued[0] : present !== null ? present[0] : '', '')
  const tag = (/^[a-z0-9]+/u.exec(rest) ?? [''])[0]
  if (tag !== '' && node.tag !== tag) return false
  for (const match of rest.matchAll(/\.([A-Za-z0-9_-]+)/gu)) {
    if (!String(node.attrs.class ?? '').split(/\s+/u).includes(match[1])) return false
  }
  if (valued !== null) {
    const value = node.attrs[valued[1]]
    if (value === undefined) return false
    return valued[2] === '^' ? String(value).startsWith(valued[3]) : String(value) === valued[3]
  }
  if (present !== null) return node.attrs[present[1]] !== undefined
  return true
}

/** Every fake element this run created, so a descendant query can find them. */
const fakeNodes = []

/**
 * Whether one fake element sits anywhere under another, by its `parent` chain.
 * @param {object} candidate - the element to place.
 * @param {object} ancestor - the element it should sit under.
 * @returns {boolean} true when `ancestor` is one of its ancestors.
 */
function fakeDescends(candidate, ancestor) {
  let cursor = candidate.parent
  while (cursor !== null && cursor !== undefined) {
    if (cursor === ancestor) return true
    cursor = cursor.parent
  }
  return false
}

/**
 * A minimal element for the bridge harness, with a `closest` that walks parents
 * the way a browser does, records `scrollIntoView` and exposes the visible text
 * the action button path reads.
 * @param {{ tag: string, attrs?: object, parent?: object | null, text?: string }} input - element shape.
 * @returns {object} the fake element.
 */
function fakeElement({ tag, attrs = {}, parent = null, text = '' }) {
  const node = {
    tag,
    nodeType: 1,
    attrs,
    parent,
    scrolled: null,
    disabled: false,
    innerText: text,
    getAttribute(name) {
      const value = node.attrs[name]
      return value === undefined ? null : String(value)
    },
    setAttribute(name, value) {
      node.attrs[name] = String(value)
    },
    removeAttribute(name) {
      delete node.attrs[name]
    },
    closest(selector) {
      let cursor = node
      while (cursor !== null && cursor !== undefined) {
        if (selector.split(',').some(rule => fakeMatches(cursor, rule.trim()))) return cursor
        cursor = cursor.parent
      }
      return null
    },
    querySelectorAll(selector) {
      return fakeNodes.filter(candidate => fakeDescends(candidate, node)
        && selector.split(',').some(rule => fakeMatches(candidate, rule.trim())))
    },
    scrollIntoView(options) {
      node.scrolled = options
    },
  }
  fakeNodes.push(node)
  return node
}

/**
 * A fake `Selection` for the bridge's selection report: its text and the node
 * the selection starts in. `rangeCount` is 0 for the empty selection a plain
 * click leaves behind.
 * @param {{ text: string, anchor?: object | null }} input - the passage and its first node.
 * @returns {object} the fake selection.
 */
function fakeSelection({ text, anchor = null }) {
  return {
    rangeCount: text === '' ? 0 : 1,
    anchorNode: anchor,
    // The bridge reads the range's start, not the anchor, so a backwards drag
    // still names the element the passage starts in.
    getRangeAt() { return { startContainer: anchor } },
    toString() { return text },
  }
}

/**
 * Run one fixed bridge script against the fake DOM it meets in the pane.
 *
 * The script is the exact text the renderer shipped, so this covers the click
 * reporting, the focus scroll, the scroll report/restore pair, the finished
 * selection report and the "not in an iframe" early return instead of trusting
 * a substring of the HTML. `requestAnimationFrame` runs its callback at once, so
 * a scroll report is observable without a timer; `Date.now` is a settable clock
 * so the selection throttle is testable without waiting 200 ms.
 * @param {string} script - the bridge body from the document.
 * @param {{ inIframe?: boolean, anchors?: Map<string, object>, scrollingElement?: object, selection?: object, now?: number }} [setup] - whether `window.parent` differs, which ids exist, the element the page scrolls, the current selection and the starting clock.
 * @returns {object} the harness: posted messages, listeners, the dispatchers and the clock.
 */
function bridgeHarness(script, setup = {}) {
  const byId = setup.anchors ?? new Map()
  const posted = []
  const listeners = { click: [], message: [], scroll: [], mouseup: [] }
  const clock = { now: typeof setup.now === 'number' ? setup.now : 1000 }
  const parent = { postMessage(message) { posted.push(message) } }
  /** Timers the bridge armed, run only when a test asks for them. */
  const timers = []
  const windowObject = {
    parent: parent,
    addEventListener(type, handler) {
      if (Array.isArray(listeners[type])) listeners[type].push(handler)
    },
    setTimeout(callback) {
      timers.push(callback)
      return timers.length
    },
    requestAnimationFrame(callback) {
      callback()
      return 1
    },
  }
  if (setup.selection !== undefined) {
    windowObject.getSelection = () => (setup.selection === null ? null : setup.selection)
  }
  if (setup.inIframe === false) windowObject.parent = windowObject
  const documentObject = {
    scrollingElement: setup.scrollingElement ?? null,
    addEventListener(type, handler) {
      if (Array.isArray(listeners[type])) listeners[type].push(handler)
    },
    getElementById(id) {
      return byId.get(id) ?? null
    },
    // The one document-wide query the bridge makes is an example run's fold
    // list (`details[data-pdfdesk-run="…"]`). The fake DOM matches it the same
    // way every other selector is matched here.
    querySelectorAll(selector) {
      return fakeNodes.filter(candidate => selector.split(',').some(rule => fakeMatches(candidate, rule.trim())))
    },
  }
  vm.runInNewContext(script, { window: windowObject, document: documentObject, Date: { now: () => clock.now } })
  return {
    posted,
    listeners,
    clock,
    /** Run every armed timer, oldest first (the bridge's self-heal). */
    flush() {
      while (timers.length > 0) {
        const callback = timers.shift()
        callback()
      }
    },
    /**
     * Dispatch one click, with the two event methods the bridge may call.
     * @param {object} target - fake element the click lands on.
     * @returns {{ target: object, prevented: number, stopped: number }} the event.
     */
    click(target) {
      const event = {
        target,
        prevented: 0,
        stopped: 0,
        preventDefault() { event.prevented += 1 },
        stopPropagation() { event.stopped += 1 },
      }
      for (const handler of listeners.click) handler(event)
      return event
    },
    message(data) {
      for (const handler of listeners.message) handler({ data })
    },
    scroll() {
      for (const handler of listeners.scroll) handler({ type: 'scroll' })
    },
    mouseup() {
      for (const handler of listeners.mouseup) handler({ type: 'mouseup' })
    },
  }
}

/** One 1×1 PNG, enough for the data-URL path. */
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082',
  'hex',
)

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-html-'))
try {
  await mkdir(join(work, '图 片'), { recursive: true })
  await writeFile(join(work, 'tiny.png'), TINY_PNG)
  await writeFile(join(work, '图 片', '空格.png'), TINY_PNG)
  await writeFile(join(work, 'big.png'), Buffer.alloc(2 * 1024 * 1024 + 1, 7))

  const source = [
    '# 第一章 结构',
    '',
    '段落里有 **粗体**、*斜体*、~~删除~~、`代码` 和 $\\frac{1}{2}$。',
    '',
    '- 列表一',
    '- 列表二',
    '',
    '1. 有序一',
    '2. 有序二',
    '',
    '| 列一 | 列二 |',
    '| --- | --- |',
    '| $a$ | b |',
    '| $|G|$ | c |',
    '',
    '~~~js',
    'const x = 1 < 2 && "$not math$"',
    '~~~',
    '',
    '> 普通引用，不是 callout。',
    '',
    '> [!定义] 迹',
    '> 设 $V$ 是复向量空间，$\\chi(s)=\\operatorname{Tr}(\\rho_s)$。',
    '> 第二段，含 ==高亮 $x^2$==。',
    '',
    '> [!定理] 命题 1（p.12）',
    '> $$\\sum_{i=1}^n i = \\frac{n(n+1)}{2}$$',
    '',
    '> [!答案]- 习题 1.1',
    '> 答案是 $42$。',
    '',
    '> [!提示]- 只看提示',
    '> 提示内容。',
    '',
    '> [!提示] 提示默认展开',
    '> 展开内容。',
    '',
    '> [!prf]',
    '> 由定义直接得到。',
    '',
    '> [!stmt] 习题 1.2',
    '> 求 $x$。',
    '',
    '> [!命题 18] 张量积刻画（p.54）',
    '> 张量积的刻画。',
    '',
    '> [!缺口] 本节没展开的（p.54）',
    '> 缺口正文。',
    '',
    '> [!出处] 本节（p.54–55）',
    '> 出处正文。',
    '',
    '> [!note] 说明一条',
    '> 说明正文。',
    '',
    '> [!aside] 补注一条',
    '> 补注正文。',
    '',
    '## 1.1 小节',
    '',
    '![本地图](tiny.png)',
    '',
    '![带空格](<图 片/空格.png>)',
    '',
    '![外部图](https://example.com/x.png)',
    '',
    '![超大图](big.png)',
    '',
    '![缺图](missing.png)',
    '',
    '## 1.1 小节',
    '',
    '##### 深层标题不进目录',
    '',
    '[跳到第一章](#第一章-结构) 与 [缺失](#nope) 与 [外链](https://example.com/a?b=1&c=2)。',
    '',
    '<script>alert(1)</script>',
    '',
    '> [!未知类型] 保留标题',
    '> 正文。',
    '',
    '> [!答案]- 相邻一',
    '> 一',
    '> [!答案]- 相邻二',
    '> 二',
    '> [!答案]- 相邻三',
    '> 三',
  ].join('\n')

  const safe = await renderMarkdownHtml('# 安全\n\n$z$ 与 **文本**', { title: '安全' })

  // ---- LaTeX-style math delimiters (\(…\) / \[…\]) -------------------------
  // Models write both pairs; the renderer's own rules only speak `$…$` and
  // `$$…$$`, so the source is normalised before parsing. Code (inline spans and
  // fenced blocks) and an escaped backslash must never be rewritten.
  const bs = '\\'
  const inlineMath = normalizeMathDelimiters(`行内 ${bs}(x^2${bs}) 结束`)
  ok('normalize: \\(…\\) becomes $…$', inlineMath === '行内 $x^2$ 结束', inlineMath)
  const displayMath = normalizeMathDelimiters(`单行 ${bs}[x${bs}]`)
  ok('normalize: \\[…\\] becomes $$…$$', displayMath === '单行 $$x$$', displayMath)
  const multilineMath = normalizeMathDelimiters(['行间', `${bs}[`, 'x + y', `${bs}]`, '结束'].join('\n'))
  ok('normalize: a display pair may span lines', multilineMath === '行间\n$$x + y$$\n结束', multilineMath)
  const quotedMath = normalizeMathDelimiters(['> ' + bs + '[', '> x + y', '> z', '> ' + bs + ']'].join('\n'))
  ok('normalize: a display pair inside a callout keeps its blockquote prefix',
    quotedMath === '> $$\n> x + y\n> z\n> $$', quotedMath)
  const codeSpanMath = '`' + bs + '(x' + bs + ')`'
  ok('normalize: inline code keeps \\(…\\)', normalizeMathDelimiters(codeSpanMath) === codeSpanMath, codeSpanMath)
  const fencedMath = ['```', bs + '[x' + bs + ']', '```'].join('\n')
  ok('normalize: a fence keeps \\[…\\]', normalizeMathDelimiters(fencedMath) === fencedMath, fencedMath)
  const existingMath = '已有 $y$ 与 ' + bs + '(x' + bs + ')'
  ok('normalize: existing $…$ is not rewritten', normalizeMathDelimiters(existingMath) === '已有 $y$ 与 $x$', existingMath)
  const existingDisplay = '已有 $$z$$ 与 ' + bs + '(x' + bs + ')'
  ok('normalize: existing $$…$$ is not rewritten',
    normalizeMathDelimiters(existingDisplay) === '已有 $$z$$ 与 $x$', existingDisplay)
  const escapedMath = bs + bs + '(x' + bs + bs + ')'
  ok('normalize: an escaped backslash is not a delimiter', normalizeMathDelimiters(escapedMath) === escapedMath, escapedMath)
  const unclosedMath = '未闭合 ' + bs + '(x'
  ok('normalize: an unclosed pair stays literal', normalizeMathDelimiters(unclosedMath) === unclosedMath, unclosedMath)

  const delimiterSource = [
    '行内 ' + bs + '(a^2+b^2=c^2' + bs + ') 结束。',
    '',
    bs + '[',
    bs + 'int_0^1 x' + bs + ',dx',
    bs + ']',
    '',
    '代码里的 `' + bs + '(x' + bs + ')` 不变。',
    '',
    '```',
    bs + '[fenced' + bs + ']',
    '```',
  ].join('\n')
  const delimiterBody = article(await renderMarkdownHtml(delimiterSource, { title: '定界符' }))
  ok('normalize: inline math renders KaTeX', delimiterBody.includes('class="katex"')
    && !delimiterBody.includes(bs + '(a^2'), delimiterBody)
  ok('normalize: display math renders KaTeX', delimiterBody.includes('katex-display')
    && delimiterBody.includes('pdfdesk-math-block'), delimiterBody)
  ok('normalize: code keeps its literal delimiters',
    delimiterBody.includes('<code>' + bs + '(x' + bs + ')</code>')
    && delimiterBody.includes(bs + '[fenced' + bs + ']'), delimiterBody)

  const bareMathSource = [
    '下面一行没有定界符：',
    '',
    '1 + ' + bs + 'frac{' + bs + 'cos x}{1!} + ' + bs + 'cdots = e^{' + bs + 'cos x} ' + bs + 'cos(' + bs + 'sin x),',
    '',
    '行内代码 `' + bs + 'frac{a}{b}` 保持原样。',
    '',
    '```',
    bs + 'frac{raw}{code}',
    '```',
  ].join('\n')
  const bareMathBody = article(await renderMarkdownHtml(bareMathSource, { title: '裸公式' }))
  ok('bare standalone formula line becomes display math',
    bareMathBody.includes('class="katex-display"')
    && !bareMathBody.includes('1 + ' + bs + 'frac{'), bareMathBody.slice(0, 1200))
  ok('bare formula repair leaves code spans and fences literal',
    bareMathBody.includes('<code>' + bs + 'frac{a}{b}</code>')
    && bareMathBody.includes(bs + 'frac{raw}{code}'), bareMathBody.slice(-800))
  const bareCasesBody = article(await renderMarkdownHtml([
    '设 $x$ 是初值问题',
    bs + 'begin{cases}',
    bs + 'dfrac{dx}{dt} = x + y, & x(0) = 1 + ' + bs + 'mu, ' + bs + bs,
    bs + 'dfrac{dy}{dt} = 2x + ' + bs + 'mu y^2, & y(0) = -2',
    bs + 'end{cases}',
    '的解.',
  ].join('\n'), { title: '裸 cases 环境' }))
  ok('bare multi-line cases environment becomes one KaTeX display block',
    bareCasesBody.includes('class="katex-display"')
    && bareCasesBody.includes('pdfdesk-math-block')
    && !bareCasesBody.includes('<p>' + bs + 'begin{cases}')
    && !bareCasesBody.includes(bs + 'dfrac{dx}{dt}'), bareCasesBody.slice(0, 1200))
  const bareQuotedBody = article(await renderMarkdownHtml([
    '> [!说明] 引理',
    '> 由定义可得',
    '> ' + bs + 'begin{aligned}',
    '> ' + bs + 'cos x &= O(1), ' + bs + ' x ' + bs + 'in ' + bs + 'mathbb{R}, ' + bs + bs,
    '> ' + bs + 'ln e^z &= 1 + z + o(z), ' + bs + ' z ' + bs + 'to 0.',
    '> ' + bs + 'end{aligned}',
    '> 附注 1. 后续正文。',
  ].join('\n'), { title: '笔记引用裸公式' }))
  ok('a bare aligned environment inside a note callout wraps whole with its quote markers outside math',
    bareQuotedBody.includes('class="katex-display"')
    && !bareQuotedBody.includes('katex-error')
    && !bareQuotedBody.includes('&gt; ' + bs + 'cos')
    && !bareQuotedBody.includes('&amp;=')
    && !bareQuotedBody.includes(bs + 'begin{aligned}')
    && bareQuotedBody.includes('附注 1. 后续正文。'), bareQuotedBody.slice(0, 1400))

  const html = await renderMarkdownHtml(source, { title: '基础 <测试>', assetDir: work })
  const body = article(html)

  // ---- document shell -----------------------------------------------------
  ok('starts as a complete HTML document', html.startsWith('<!doctype html>\n<html lang="zh">'))
  ok('has one inline style block', (html.match(/<style>/gu) ?? []).length === 1)
  ok('has exactly one fixed script', (html.match(/<script>/gu) ?? []).length === 1
    && (html.match(/<\/script>/gu) ?? []).length === 1)
  ok('title uses the passed title and escapes it', html.includes('<title>基础 &lt;测试&gt;</title>'))
  ok('no external stylesheet or CDN reference', !/cdn\.jsdelivr|<link\b|@import/iu.test(html)
    && !/katex@\d/u.test(html))
  ok('no http(s) resource reference', !/src="https?:|url\(https?:/u.test(html))
  ok('a math-only document has no network reference at all', !safe.includes('http')
    && safe.includes('data:font/woff2;base64,'))

  // ---- Markdown coverage --------------------------------------------------
  ok('heading has an id', /<h1 id="第一章-结构">第一章 结构<\/h1>/u.test(body))
  ok('paragraph inline strong/em/del/code', body.includes('<strong>粗体</strong>')
    && body.includes('<em>斜体</em>') && body.includes('<s>删除</s>') && body.includes('<code>代码</code>'))
  ok('unordered and ordered lists', body.includes('<ul>') && body.includes('<ol>')
    && body.includes('<li>列表一</li>') && body.includes('<li>有序一</li>'))
  ok('table with head and body', body.includes('<table>') && body.includes('<thead>')
    && body.includes('<td><span class="katex">'))
  ok('a | inside table math stays in one cell', (body.match(/<td>/gu) ?? []).length === 4
    && body.includes('<td>c</td>'))
  const tableHtml = body.slice(body.indexOf('<table>'), body.indexOf('</table>') + 8)
  ok('inline math in a table cell leaves no trailing dollar sign', tableHtml.includes('<td><span class="katex">')
    && !tableHtml.includes('$'), tableHtml.slice(0, 240))
  ok('fenced code keeps its language and escapes <', body.includes('<code class="language-js">')
    && body.includes('const x = 1 &lt; 2'))
  ok('a plain quote stays a blockquote', body.includes('<blockquote>') && body.includes('普通引用'))
  // Link contract v1: only note-internal `#heading` links stay `<a>`; an
  // external link is printed as its text so a click cannot navigate the pane.
  ok('inline format flattens the external link to its text', body.includes('外链')
    && !body.includes('example.com/a') && !/<a href="https?:/u.test(body))

  // ---- callouts -----------------------------------------------------------
  ok('definition callout becomes a card without a duplicate type prefix', body.includes('pdfdesk-co--definition')
    && body.includes('<p class="pdfdesk-co-title">迹</p>'))
  ok('definition body does not repeat the title line', !body.includes('迹\n设'))
  ok('theorem callout has its own class', body.includes('pdfdesk-co--theorem'))
  ok('answer callout is a <details> without open', /<details class="pdfdesk-co[^"]*pdfdesk-co--answer[^"]*"[^>]*>\s*<summary[^>]*>答案：习题 1\.1<\/summary>/u.test(body)
    && !/<details class="pdfdesk-co[^"]*pdfdesk-co--answer[^"]*" open/u.test(body))
  ok('hint callout with - is collapsed', /<details class="pdfdesk-co[^"]*pdfdesk-co--hint[^"]*"[^>]*>\s*<summary[^>]*>提示：只看提示<\/summary>/u.test(body))
  ok('hint callout without - is expanded', /<details class="pdfdesk-co[^"]*pdfdesk-co--hint[^"]*" open>/u.test(body))
  ok('proof callout is the blank layer and ends with □', body.includes('pdfdesk-co--proof')
    && body.includes('pdfdesk-co-qed') && body.includes('□'))
  ok('handout stmt alias reuses a card', body.includes('pdfdesk-co--stmt')
    && body.includes('<p class="pdfdesk-co-title">习题 1.2</p>'))
  ok('handout note/aside aliases reuse cards', body.includes('pdfdesk-co--remark')
    && body.includes('pdfdesk-co--aside'))
  ok('a numbered tag keeps its number before the title', body.includes('<p class="pdfdesk-co-title">命题 18 张量积刻画（p.54）</p>'))
  ok('命题 uses the proposition card', body.includes('pdfdesk-co--proposition'))
  ok('end markers 缺口/出处 get their own neutral cards', body.includes('pdfdesk-co--gap')
    && body.includes('pdfdesk-co--source'))
  ok('unknown callout type still renders its title', /pdfdesk-co--unknown[\s\S]{0,200}保留标题/u.test(body))
  ok('adjacent callouts split into separate blocks',
    (body.match(/pdfdesk-co--answer/gu) ?? []).length === 4)
  ok('highlight becomes <mark>', body.includes('<mark class="pdfdesk-mark">高亮'))

  // ---- printed types: one prefix at most, and the new card families ---------
  // The projection already writes the printed label into the headline
  // (`定理 18`, `引理 2`, `习题 6`); the style must not add `定理：` again.
  const typedSource = [
    '> [!定理] 定理 18',
    '> 定理正文。',
    '',
    '> [!引理] 引理 2',
    '> 引理正文。',
    '',
    '> [!推论] 推论 3',
    '> 推论正文。',
    '',
    '> [!命题] 命题 4',
    '> 命题正文。',
    '',
    '> [!公理] 公理 5',
    '> 公理正文。',
    '',
    '> [!定义] 定义 6',
    '> 定义正文。',
    '',
    '> [!例子] 例 1.1 例子',
    '> 例子正文。',
    '',
    '> [!习题] 习题 7',
    '> 习题正文。',
    '',
    '> [!引理]',
    '> 无标题引理。',
  ].join('\n')
  const typed = article(await renderMarkdownHtml(typedSource, { title: '类型' }))
  for (const [title, slug] of [
    ['定理 18', 'theorem'],
    ['引理 2', 'lemma'],
    ['推论 3', 'corollary'],
    ['命题 4', 'proposition'],
    ['公理 5', 'axiom'],
    ['定义 6', 'definition'],
    ['例 1.1 例子', 'example'],
    ['习题 7', 'exercise'],
  ]) {
    ok(`typed callout ${title} keeps its printed title once`,
      typed.includes(`<p class="pdfdesk-co-title">${title}</p>`) && typed.includes(`pdfdesk-co--${slug}`), typed)
  }
  ok('an empty typed title falls back to its label',
    typed.includes('<p class="pdfdesk-co-title">引理</p>'))
  ok('typed callouts add no second type prefix',
    !typed.includes('定理：定理') && !typed.includes('定义：定义') && !typed.includes('例子：例')
    && !typed.includes('引理：引理'))

  // ---- exercise lead words: how real handouts actually mark a problem ------
  // The local library's exercise products use no `> [!…]` callout: the lead is
  // a bold `**题.**` / `**解.**` at the start of an ordinary paragraph. The
  // renderer needs a screen card + a folded answer for that shape, while the
  // heading numbers above them stay exactly as written. A bare lead word
  // (`**证明**` alone) folds the blocks after it until the next boundary.
  const exerciseSource = [
    '## 1. 讲义题',
    '',
    '**题.** 设 $f$ 在 $R$ 上连续，求 $\\int_0^1 f$。',
    '',
    '**解.** 由 **Riemann** 和的定义，$\\int_0^1 f$ 存在。',
    '',
    '**答** 答案是 $42$。',
    '',
    '**分析** 先看右端函数的性质。',
    '',
    '**证明**',
    '',
    '证明第一段。',
    '',
    '$$a=b$$',
    '',
    '证明第二段。',
    '',
    '**题位**：书页 50，共 7 题。',
    '',
    '**命题** 张量积刻画（不在引导词表里，不能包装）。',
    '',
    '**注意** 这也不是引导词。',
    '',
    '- 解答后的列表一',
    '- 解答后的列表二',
    '',
    '## 2. 列表里的解答',
    '',
    '**解.**',
    '',
    '- 第一步',
    '- 第二步',
    '',
    '## 3. 下一节',
    '',
    '**题.** 下一题。',
  ].join('\n')
  const exerciseHtml = await renderMarkdownHtml(exerciseSource, { title: '习题' })
  const exerciseBody = article(exerciseHtml)
  const summaryOf = label => `<summary class="pdfdesk-co-title pdfdesk-ex-title">${label}</summary>`
  const closeAfter = start => exerciseBody.indexOf('</details>', start)
  const foldAt = start => {
    const end = closeAfter(start)
    return start === -1 || end === -1 ? '' : exerciseBody.slice(start, end)
  }
  const proofStart = exerciseBody.indexOf(summaryOf('证明'))
  const proofFold = foldAt(proofStart)
  const listLeadStart = exerciseBody.lastIndexOf(summaryOf('解.'))
  const listFold = foldAt(listLeadStart)
  ok('a bold 题 lead becomes a problem card with its bold word kept',
    exerciseBody.includes('<div class="pdfdesk-ex pdfdesk-ex--stem">')
    && exerciseBody.includes('<strong>题.</strong> 设'))
  ok('a bold 题位 lead becomes a card, colon intact',
    /pdfdesk-ex--stem">\s*<p><strong>题位<\/strong>：书页 50/u.test(exerciseBody))
  ok('each solution lead becomes a collapsed <details>',
    (exerciseBody.match(/<details class="pdfdesk-ex pdfdesk-ex--sol pdfdesk-co--details">/gu) ?? []).length === 5
    && !/<details class="pdfdesk-ex[^"]*" open/u.test(exerciseBody))
  ok('the summary shows the original lead word (解. / 答), not a renumbered label',
    /<summary class="pdfdesk-co-title pdfdesk-ex-title">解\.<\/summary>/u.test(exerciseBody)
    && /<summary class="pdfdesk-co-title pdfdesk-ex-title">答<\/summary>/u.test(exerciseBody)
    && !exerciseBody.includes('pdfdesk-ex-num'))
  ok('a non-bare 解. keeps its text in one paragraph inside the fold',
    /<summary class="pdfdesk-co-title pdfdesk-ex-title">解\.<\/summary>\s*<p class="pdfdesk-ex-body">由 <strong>Riemann<\/strong> 和的定义，<span class="katex">/u.test(exerciseBody)
    && exerciseBody.includes('答案是 <span class="katex">'))
  ok('a bare 证明 folds the paragraphs and display math that follow it',
    proofFold !== '' && proofFold.includes('证明第一段。')
    && proofFold.includes('katex-display') && proofFold.includes('证明第二段。'))
  ok('a bare 证明 closes before the next problem lead',
    proofStart > 0 && closeAfter(proofStart) < exerciseBody.indexOf('<p><strong>题位')
    && !proofFold.includes('题位'))
  ok('a bare 解. folds the list that follows it',
    listFold !== '' && listFold.includes('<ul>') && listFold.includes('<li>第一步</li>'))
  ok('a bare fold stops at the next section heading',
    !listFold.includes('下一节') && !listFold.includes('下一题')
    && exerciseBody.indexOf('<h2 id="3-下一节">') > (listLeadStart === -1 ? 0 : listLeadStart))
  ok('no exercise details is left empty',
    !/<details class="pdfdesk-ex[^"]*">\s*<summary[^>]*>[^<]*<\/summary>\s*<\/details>/u.test(exerciseBody))
  ok('the heading keeps its own number, nothing is added in front of it',
    exerciseBody.includes('<h2 id="1-讲义题">1. 讲义题</h2>')
    // Once in the TOC, once in the heading itself: no generated number anywhere.
    && (exerciseBody.match(/1\. 讲义题/gu) ?? []).length === 2)
  ok('bold paragraphs whose word is not a lead are left alone',
    exerciseBody.includes('<p><strong>命题</strong> 张量积刻画')
    && exerciseBody.includes('<p><strong>注意</strong> 这也不是引导词')
    && (exerciseBody.match(/class="pdfdesk-ex /gu) ?? []).length === 8)
  ok('a list after a solution is still rendered as a list', exerciseBody.includes('<ul>')
    && exerciseBody.includes('<li>解答后的列表一</li>'))
  ok('print CSS pins the exercise card and lets a long answer break',
    exerciseHtml.includes('.pdfdesk-ex--stem { break-inside: avoid')
    && exerciseHtml.includes('.pdfdesk-ex--sol { break-inside: auto'))

  // ---- math ---------------------------------------------------------------
  ok('inline math renders KaTeX', (body.match(/class="katex"/gu) ?? []).length >= 3)
  ok('display math is a display block', body.includes('pdfdesk-math-block')
    && body.includes('katex-display'))
  ok('KaTeX CSS is inlined with woff2 data URLs', html.includes('@font-face')
    && html.includes('data:font/woff2;base64,') && !html.includes('url(fonts/'))
  ok('the KaTeX script is not shipped', !html.includes('katex.min.js'))

  // ---- TOC and anchors ----------------------------------------------------
  ok('TOC is a collapsed <details> at the top of the article', body.includes('<details class="pdfdesk-toc">')
    && body.indexOf('pdfdesk-toc') < body.indexOf('<h1'))
  ok('TOC lists only h1–h4', !body.slice(0, body.indexOf('</details>')).includes('深层标题'))
  ok('repeated heading gets a -2 slug', body.includes('<h2 id="1-1-小节">') && body.includes('<h2 id="1-1-小节-2">'))
  ok('existing self link survives', /<a href="#[^"]+">跳到第一章<\/a>/u.test(body))
  ok('missing self link degrades to text', !body.includes('href="#nope"') && body.includes('缺失'))

  // ---- link contract v1: a note links only inside itself -------------------
  // The document is injected into the split pane's sandboxed iframe, so a
  // working `href` other than `#<heading id>` would navigate the pane itself
  // (or leave the product). v1 keeps self links and prints every other link —
  // http(s), protocol-relative, mailto, relative, absolute, javascript: — as
  // plain text. Images are rendered by their own rule and are not links.
  ok('every <a> in the rendered note is a #heading self link',
    [...body.matchAll(/<a href="([^"]*)"/gu)].every(match => match[1].startsWith('#')))

  const slugSource = [
    '# X',
    '',
    '## X',
    '',
    '## X 2',
    '',
    '[到第二个](#x-2) [到第三个](#x-2-2) [缺](#x-9)',
  ].join('\n')
  const slugBody = article(await renderMarkdownHtml(slugSource, { title: 'slug' }))
  const slugIds = [...slugBody.matchAll(/<h[1-6] id="([^"]+)"/gu)].map(match => match[1])
  const tocHrefs = [...slugBody.slice(0, slugBody.indexOf('</details>')).matchAll(/<a href="#([^"]+)"/gu)]
    .map(match => match[1])
  ok('duplicate headings get an unused suffix, none shadows a later heading',
    JSON.stringify(slugIds) === '["x","x-2","x-2-2"]', slugIds)
  ok('the TOC points at exactly those final slugs',
    JSON.stringify(tocHrefs) === '["x","x-2","x-2-2"]', tocHrefs)
  ok('self links to the final slugs survive; a missing id degrades to text',
    slugBody.includes('<a href="#x-2">到第二个</a>')
    && slugBody.includes('<a href="#x-2-2">到第三个</a>')
    && !slugBody.includes('href="#x-9"') && slugBody.includes('缺</p>'))
  const sectioned = await renderMarkdownFragment('##\n\n##\n\n### 空标题')
  ok('headings without text fall back to section, section-2',
    sectioned.headings.map(heading => heading.slug).join(',') === 'section,section-2,空标题',
    sectioned.headings.map(heading => heading.slug))

  // ---- explicit TOC (the note projection's list) --------------------------
  const noteSource = [
    '# 笔记',
    '',
    '## §1 集合',
    '',
    '> [!定理] 定理 1.1',
    '> 正文',
    '',
    '## §2 极限',
    '',
    '> [!问题] 缺口',
    '> 正文',
  ].join('\n')
  const noteCallouts = [
    { address: 'thm-thm-1.1', anchorId: true },
    { address: 's-2', anchorId: true },
  ]
  const noteEntries = [
    { level: 1, label: '§1 集合', anchor: '1-集合' },
    { level: 2, label: '定理 1.1', anchor: 'addr-thm-thm-1.1' },
    { level: 1, label: '§2 极限', anchor: '2-极限' },
  ]
  const noteFragment = await renderMarkdownFragment(noteSource, {
    callouts: noteCallouts,
    tocEntries: noteEntries,
  })
  const noteTocStart = noteFragment.body.indexOf('<details class="pdfdesk-toc"')
  const noteTocEnd = noteFragment.body.indexOf('</details>')
  const noteToc = noteTocStart < 0 || noteTocEnd < noteTocStart ? '' : noteFragment.body.slice(noteTocStart, noteTocEnd)
  ok('an explicit TOC replaces the heading TOC',
    noteToc.includes('href="#1-集合"') && noteToc.includes('href="#2-极限"')
    && !noteToc.includes('href="#笔记"'), noteToc)
  ok('an explicit TOC nests a reference card under its section',
    noteToc.includes('<li><a href="#1-集合">§1 集合</a><ol class="pdfdesk-toc-list"><li><a href="#addr-thm-thm-1.1">定理 1.1</a></li></ol></li>'),
    noteToc)
  // 2026-12-13: the main-line index was a whole page, so it starts collapsed —
  // the same one-line shell a plain document gets. `tocOpen: true` is the only
  // way to show it, and the heading-built TOC of every other document is
  // untouched by that flag.
  ok('an explicit TOC keeps the fixed details/summary shell at the top, collapsed',
    noteFragment.body.startsWith('<details class="pdfdesk-toc">\n<summary class="pdfdesk-toc-title">目录</summary>\n'))
  const openExplicitToc = await renderMarkdownFragment(noteSource, {
    callouts: noteCallouts,
    tocEntries: noteEntries,
    tocOpen: true,
  })
  ok('tocOpen shows the explicit list without changing its shell',
    openExplicitToc.body.startsWith('<details class="pdfdesk-toc" open>\n<summary class="pdfdesk-toc-title">目录</summary>\n')
    && openExplicitToc.body.includes('<a href="#addr-thm-thm-1.1">定理 1.1</a>'), openExplicitToc.body.slice(0, 300))
  const openDefaultToc = await renderMarkdownFragment(noteSource, { callouts: noteCallouts, tocOpen: true })
  ok('tocOpen never opens the heading-built TOC of a plain page',
    openDefaultToc.body.startsWith('<details class="pdfdesk-toc">'), openDefaultToc.body.slice(0, 200))
  ok('an explicit TOC link to a rendered card survives the self-link pass',
    noteFragment.body.includes('<a href="#addr-thm-thm-1.1">定理 1.1</a>'), noteFragment.body.slice(0, 500))

  const droppedEntries = await renderMarkdownFragment(noteSource, {
    callouts: noteCallouts,
    tocEntries: [
      { level: 1, label: '不存在的节', anchor: 'nope' },
      { level: 2, label: '没渲染的卡', anchor: 'addr-missing' },
      { level: 2, label: '注入', anchor: 'addr-"><script>' },
      { level: 1, label: '§1 集合', anchor: '1-集合' },
    ],
  })
  const droppedToc = droppedEntries.body.slice(0, droppedEntries.body.indexOf('</details>'))
  ok('an explicit TOC drops entries whose anchor was not rendered',
    !droppedToc.includes('不存在的节') && !droppedToc.includes('没渲染的卡')
    && !droppedToc.includes('<script>') && droppedToc.includes('§1 集合'), droppedToc)
  ok('an explicit TOC escapes its labels instead of injecting HTML',
    (await renderMarkdownFragment(noteSource, {
      tocEntries: [{ level: 2, label: '<img src=x onerror=alert(1)>', anchor: '1-集合' }],
    })).body.includes('&lt;img src=x onerror=alert(1)&gt;'))
  const emptyToc = await renderMarkdownFragment(noteSource, { callouts: noteCallouts, tocEntries: [] })
  ok('an empty explicit TOC renders no TOC at all',
    !emptyToc.body.includes('<details class="pdfdesk-toc"'))
  const cappedEntries = Array.from({ length: 250 }, (_, index) => ({
    level: 2, label: `条目 ${index + 1}`, anchor: '1-集合',
  }))
  const capped = await renderMarkdownFragment('# 笔记\n\n## §1 集合\n\n正文', { tocEntries: cappedEntries })
  ok('an explicit TOC is capped at 200 entries',
    (capped.body.slice(0, capped.body.indexOf('</details>')).match(/<li>/gu) ?? []).length === 200)

  const defaultToc = await renderMarkdownFragment(noteSource, { callouts: noteCallouts })
  ok('without tocEntries the heading TOC is unchanged',
    defaultToc.body.includes('href="#笔记"') && defaultToc.body.includes('href="#1-集合"')
    && defaultToc.body.includes('href="#2-极限"'))
  ok('an undefined tocEntries is exactly the old render', defaultToc.body
    === (await renderMarkdownFragment(noteSource, { callouts: noteCallouts, tocEntries: undefined })).body)
  const noteHtml = await renderMarkdownHtml(noteSource, {
    title: '显式目录',
    callouts: noteCallouts,
    tocEntries: noteEntries,
  })
  ok('renderMarkdownHtml passes an explicit TOC through',
    article(noteHtml).includes('<a href="#addr-thm-thm-1.1">定理 1.1</a>')
    && !article(noteHtml).includes('href="#笔记"'))

  // 2026-12-13: a produced exercise page is one TOC row with a bridge action
  // instead of an in-page anchor. The row has to survive `finalizeLinks` — it
  // has no `#id` of its own — and it names its own text so the Host bridge
  // dispatches the act from outside a `.pdfdesk-co`/`.pdfdesk-box`.
  const groupStem = '代数学基础 第四章 习题四 解答'
  const exerciseEntries = [
    ...noteEntries,
    { level: 2, label: '习题四', link: groupStem, address: 'thm-exr-1-s4.4' },
  ]
  const exerciseTocFragment = await renderMarkdownFragment(noteSource, {
    callouts: noteCallouts,
    tocEntries: exerciseEntries,
  })
  ok('a TOC row for a produced exercise page renders as its bridge action',
    exerciseTocFragment.body.includes('<li><a href="#" data-pdfdesk-action="open-exercise"'
      + ' data-pdfdesk-address="thm-exr-1-s4.4"'
      + ` data-pdfdesk-link="${groupStem}" data-pdfdesk-text="习题四">习题四</a></li>`),
    exerciseTocFragment.body.slice(0, 700))
  ok('the exercise TOC row is not degraded to text by the self-link pass',
    exerciseTocFragment.body.includes('>习题四</a>') && exerciseTocFragment.body.includes('data-pdfdesk-link='))
  ok('an anchored row keeps its old in-page link',
    exerciseTocFragment.body.includes('<a href="#addr-thm-thm-1.1">定理 1.1</a>'))
  const badLinkEntries = [
    { level: 2, label: '逃逸题', link: '../../逃逸', address: 'thm-exr-1-s4.4' },
    { level: 2, label: '坏地址题', link: groupStem, address: '坏 地址' },
    { level: 2, label: '缺地址题', link: groupStem },
    { level: 2, label: '缺链接题', anchor: '1-集合' },
    { level: 2, label: '好链接题', link: groupStem, address: 'thm-exr-2-s4.4' },
  ]
  const badLinkFragment = await renderMarkdownFragment(noteSource, {
    callouts: noteCallouts,
    tocEntries: badLinkEntries,
  })
  const badLinkToc = badLinkFragment.body.slice(0, badLinkFragment.body.indexOf('</details>'))
  ok('a TOC exercise row with a bad stem or address is dropped',
    !badLinkToc.includes('逃逸题') && !badLinkToc.includes('坏地址题') && !badLinkToc.includes('缺地址题'),
    badLinkToc)
  ok('a mixed list keeps the good exercise row and the anchored rows',
    badLinkToc.includes('好链接题') && badLinkToc.includes('缺链接题') && badLinkToc.includes('href="#1-集合"'),
    badLinkToc)
  ok('the bad rows never leave a stray action attribute behind',
    (badLinkToc.match(/data-pdfdesk-action="open-exercise"/gu) ?? []).length === 1, badLinkToc)
  const exerciseTocHtml = await renderMarkdownHtml(noteSource, {
    title: '习题目录',
    callouts: noteCallouts,
    tocEntries: exerciseEntries,
    bridge: true,
  })
  ok('renderMarkdownHtml carries the exercise TOC action into the document',
    article(exerciseTocHtml).includes('data-pdfdesk-action="open-exercise"')
    && article(exerciseTocHtml).includes('href="#"'))

  // ---- in-sentence $$…$$ display math (2026-12-15, R3) ---------------------
  // A display pair in the middle of a sentence used to fall through to the
  // single-`$` rule: the opening/closing dollars stayed literal and the content
  // went to KaTeX in inline mode, where `\tag` errors (real c17 定理 4).
  const inlineDisplaySource = [
    '设 $A$ 是线性算子：$$(T_{t_0} f)(t) := f(t - t_0).$$ 如果等式 $$A(T_{t_0} f) = T_{t_0}(Af)$$ 对于定义域中的每个 $f$ 都成立，则称 $A$ 是平移不变算子。',
    '',
    '并且 $$D^k(u * v) = u * (D^k v). \\tag{5}$$ 成立。',
    '',
    '跨行的一句 $$a +',
    'b = c$$ 后面还有文字。',
    '',
    '归一化：行内 \\[x^2\\] 结束。',
    '',
    '旧行为：单行 $x^2$ 与 $$y^2$$ 都还在。',
    '',
    '$$',
    'z = 1',
    '$$',
  ].join('\n')
  const inlineDisplayHtml = await renderMarkdownHtml(inlineDisplaySource, { title: '行内显示公式' })
  const inlineDisplayBody = article(inlineDisplayHtml)
  const inlineDisplayPlain = inlineDisplayBody.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gu, '')
  ok('an in-sentence $$…$$ becomes display math in a block span',
    (inlineDisplayBody.match(/<span class="pdfdesk-math-inline-display"><span class="katex-display">/gu) ?? []).length === 6,
    inlineDisplayBody.slice(0, 800))
  ok('the in-sentence display wrapper stays inside its paragraph',
    /<p>设 <span class="katex">[\s\S]*?<span class="pdfdesk-math-inline-display"><span class="katex-display">[\s\S]*?<\/span><\/span> 如果等式 <span class="pdfdesk-math-inline-display"><span class="katex-display">/u.test(inlineDisplayBody)
    && inlineDisplayBody.includes('后面还有文字') && inlineDisplayBody.includes('都还在'),
    inlineDisplayBody.slice(0, 900))
  ok('a mid-sentence \\tag is display math with a tag and no KaTeX error',
    inlineDisplayBody.includes('katex-tag') && !inlineDisplayBody.includes('katex-error')
    && inlineDisplayBody.replace(/<[^>]+>/gu, '').includes('(5)')
    && !inlineDisplayBody.includes('\\tag'),
    inlineDisplayBody.slice(inlineDisplayBody.indexOf('katex-tag') - 120, inlineDisplayBody.indexOf('katex-tag') + 160))
  ok('normalizing \\[…\\] in a sentence still reaches the display rule',
    inlineDisplayBody.includes('归一化：行内 <span class="pdfdesk-math-inline-display">'))
  ok('single $…$ keeps its inline rule; whole-line $$ remains a block',
    inlineDisplayBody.includes('<p>旧行为：单行 <span class="katex">')
    && (inlineDisplayBody.match(/pdfdesk-math-block/gu) ?? []).length === 1,
    inlineDisplayBody.slice(-700))
  ok('the in-sentence fix leaves no literal dollars outside code',
    (inlineDisplayPlain.match(/\$/gu) ?? []).length === 0, inlineDisplayPlain.match(/\$.{0,16}/gu))
  const unclosedDisplay = article(await renderMarkdownHtml('前文 $$a + b 未闭合，后面 $x^2$ 仍是行内。', { title: '未闭合' }))
  ok('an unclosed $$ never throws, stays literal and leaves the next $…$ to the inline rule',
    unclosedDisplay.includes('$$a + b 未闭合') && unclosedDisplay.includes('<span class="katex">')
    && !unclosedDisplay.includes('pdfdesk-math-inline-display') && !unclosedDisplay.includes('katex-error'),
    unclosedDisplay)
  const displayEdges = article(await renderMarkdownHtml([
    '$$u^2$$ 开头的一句话。',
    '',
    '**前文 $$x^2$$ 后文**',
  ].join('\n'), { title: '行内显示公式的边界' }))
  ok('a line opening with $$ plus text, and $$ inside <strong>, both use the inline display span',
    (displayEdges.match(/<span class="pdfdesk-math-inline-display"><span class="katex-display">/gu) ?? []).length === 2
    && /<p><span class="pdfdesk-math-inline-display">[\s\S]*?<\/span> 开头的一句话。<\/p>/u.test(displayEdges)
    && /<p><strong>前文 <span class="pdfdesk-math-inline-display">[\s\S]*?<\/span> 后文<\/strong><\/p>/u.test(displayEdges)
    && !displayEdges.includes('katex-error'),
    displayEdges.slice(0, 500))
  const escapedClose = article(await renderMarkdownHtml('转义：$$a + \\$\\$ + b$$ 结束。', { title: '转义定界符' }))
  ok('an escaped \\$\\$ inside $$…$$ does not close the pair',
    (escapedClose.match(/pdfdesk-math-inline-display/gu) ?? []).length === 1
    && !escapedClose.includes('katex-error') && escapedClose.includes('结束。')
    && escapedClose.replace(/<[^>]+>/gu, '').includes('a+$$+b'),
    escapedClose.replace(/<[^>]+>/gu, '').slice(0, 200))
  ok('the inline display span is a centred scrollable block; katex-display keeps margin 0',
    /\.pdfdesk-doc \.pdfdesk-math-inline-display \{ display: block; margin: \.75em 0; text-align: center;\s*overflow-x: auto; overflow-y: hidden; \}/u.test(inlineDisplayHtml)
    && inlineDisplayHtml.includes('.pdfdesk-doc .katex-display { margin: 0; }'))

  // Real c17 excerpts (卓里奇数分二 §4, 2026-12-15), shrunk to the cards the
  // user reported: `定义 1 平移不变算子` (thm-def-1) has two mid-sentence
  // `$$…$$` pairs, and `定理 4 卷积的可微性` (thm-thm-4-s4) has the `\tag{5}` one.
  const c17Def1 = [
    '> [!定义] 定义 1 平移不变算子 · 第 33 页',
    '> 设 $A$ 是作用在定义于 $\\mathbb{R}$ 的实值或复值函数的线性空间上的线性算子。用 $T_{t_0}$ 表示按照以下方式作用在同一个空间上的平移算子：$$(T_{t_0} f)(t) := f(t - t_0).$$ 如果等式 $$A(T_{t_0} f) = T_{t_0}(Af)$$ 对于算子 $A$ 的定义域中的任何一个函数 $f$ 都成立，我们就说，算子 $A$ 是**平移不变算子**（或**保位移算子**）。',
  ].join('\n')
  const c17Def1Body = article(await renderMarkdownHtml(c17Def1, { title: 'c17 thm-def-1' }))
  ok('real c17 thm-def-1: both mid-sentence $$…$$ render as display math, no dollars or errors',
    (c17Def1Body.match(/<span class="pdfdesk-math-inline-display"><span class="katex-display">/gu) ?? []).length === 2
    && c17Def1Body.includes('<strong>平移不变算子</strong>')
    && !c17Def1Body.includes('katex-error')
    && (c17Def1Body.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gu, '').match(/\$/gu) ?? []).length === 0,
    c17Def1Body.slice(0, 700))
  const c17Tag5 = [
    '> [!定理] 定理 4 卷积的可微性 · 第 37 页',
    '> 如果 $u$ 是**局部可积函数**，$v$ 是具有紧支撑集函数类 $C_0^{(m)}$（$0 \\leqslant m \\leqslant +\\infty$）中的函数，则 $(u * v) \\in C^{(m)}$，并且 $$D^k(u * v) = u * (D^k v). \\tag{5}$$',
  ].join('\n')
  const c17Tag5Body = article(await renderMarkdownHtml(c17Tag5, { title: 'c17 定理 4 卷积的可微性' }))
  ok('real c17 定理 4（卷积的可微性）: the mid-sentence $$…\\tag{5}$$ is display math, no KaTeX error',
    c17Tag5Body.includes('<span class="pdfdesk-math-inline-display"><span class="katex-display">')
    && c17Tag5Body.includes('katex-tag') && !c17Tag5Body.includes('katex-error')
    && c17Tag5Body.replace(/<[^>]+>/gu, '').includes('(5)')
    && !c17Tag5Body.includes('\\tag')
    && (c17Tag5Body.replace(/<(pre|code)\b[^>]*>[\s\S]*?<\/\1>/gu, '').match(/\$/gu) ?? []).length === 0,
    c17Tag5Body.slice(-700))

  // ---- enumerated lines keep their line breaks (2026-12-15, R3) ------------
  // Real c17 定理 4 积分与极限可交换 (thm-thm-4): `**如果**` / `a)` / `b)` /
  // `**则**` are lines of one paragraph. Markdown folds its soft breaks into
  // spaces, so the items ran together; they stay one paragraph with <br> at
  // the line boundaries and no list is created.
  const c17Theorem4 = [
    '> [!定理] 定理 4 积分与极限可交换 · 第 13 页',
    '> 设 $f(x, y)$ 是由依赖于参变量 $y \\in Y$ 并且至少在反常积分的意义下在区间 $a \\leqslant x < \\omega$ 上可积的函数构成的函数族，$B_Y$ 是 $Y$ 中的基。**如果**',
    '> a) 对于任何 $b \\in [a, \\omega[$，在 $[a, b]$ 和基 $B_Y$ 上 $f(x, y) \\rightrightarrows \\varphi(x)$，',
    '> b) 积分 $\\int_a^\\omega f(x, y)\\,dx$ 在 $Y$ 上一致收敛，',
    '> **则**极限函数 $\\varphi$ 在反常积分的意义下在 $[a, \\omega[$ 上可积，并且成立等式',
    '> $$\\lim_{B_Y}\\int_a^\\omega f(x, y)\\,dx=\\int_a^\\omega \\varphi(x)\\,dx.$$',
  ].join('\n')
  const c17Theorem4Body = article(await renderMarkdownHtml(c17Theorem4, { title: 'c17 定理 4' }))
  ok('real c17 定理 4: 如果 / a) / b) / 则 keep their lines with three <br>, no list',
    (c17Theorem4Body.match(/<br>/gu) ?? []).length === 3
    && /<strong>如果<\/strong><br>\s*a\) 对于任何/u.test(c17Theorem4Body)
    && /一致收敛，<br>\s*<strong>则<\/strong>极限函数/u.test(c17Theorem4Body)
    && !c17Theorem4Body.includes('<ol>') && !c17Theorem4Body.includes('<ul>') && !c17Theorem4Body.includes('<li>')
    && c17Theorem4Body.includes('b) 积分')
    && (c17Theorem4Body.match(/pdfdesk-math-block/gu) ?? []).length === 1,
    c17Theorem4Body.slice(0, 1000))
  const c17DigitRun = [
    '> [!定理] 定理 1 卷积存在充分条件 · 第 35 页',
    '> 在下面列举的三个条件中，每一个条件都是局部可积函数 $u: \\mathbb{R} \\to \\mathbb{C}$ 与 $v: \\mathbb{R} \\to \\mathbb{C}$ 的卷积 $u \\cdot v$ 存在的**充分条件**：',
    '> 1) 函数 $|u|^{2}$ 和 $|v|^{2}$ 在 $\\mathbb{R}$ 上可积；',
    '> 2) 函数 $|u|$，$|v|$ 之一在 $\\mathbb{R}$ 上可积，另一个在 $\\mathbb{R}$ 上有界；',
    '> 3) 函数 u, v 之一具有紧支撑集。',
  ].join('\n')
  const c17DigitList = article(await renderMarkdownHtml(c17DigitRun, { title: 'c17 1) 2) 3)' }))
  // `1)` at the start of a list context is a CommonMark ordered-list marker:
  // markdown-it already makes this a real <ol> (before and after the fix), so
  // those three lines never reach the paragraph rule and must stay untouched.
  ok('real c17 1) 2) 3) is already a Markdown ordered list and stays one (no <br> added)',
    (c17DigitList.match(/<ol>/gu) ?? []).length === 1
    && (c17DigitList.match(/<li>/gu) ?? []).length === 3
    && !c17DigitList.includes('<br>') && c17DigitList.includes('函数 u, v 之一具有紧支撑集。'),
    c17DigitList.slice(-800))
  // A digit run that is genuinely a paragraph (the list may only interrupt on
  // `1)`, so `2)` after a text line stays inline) is what the rule breaks.
  const digitContinuation = article(await renderMarkdownHtml([
    '条件：',
    '2) 甲成立；',
    '3) 乙成立；',
    '4) 丙成立。',
  ].join('\n'), { title: '2) 3) 4)' }))
  ok('2) 3) 4) paragraph lines (not a list) break before and between items',
    (digitContinuation.match(/<br>/gu) ?? []).length === 3
    && /条件：<br>\s*2\) 甲成立；<br>\s*3\) 乙成立；<br>\s*4\) 丙成立。/u.test(digitContinuation)
    && !digitContinuation.includes('<ol>') && !digitContinuation.includes('<li>'),
    digitContinuation)

  const parenRun = article(await renderMarkdownHtml([
    '以下三条等价：',
    '(a) 甲成立，',
    '(b) 乙成立，',
    '(c) 丙成立。',
  ].join('\n'), { title: '(a)(b)' }))
  ok('(a) (b) (c): one paragraph, <br> before and between items, no list',
    (parenRun.match(/<br>/gu) ?? []).length === 3
    && /以下三条等价：<br>\s*\(a\) 甲成立，<br>\s*\(b\) 乙成立，<br>\s*\(c\) 丙成立。/u.test(parenRun)
    && !parenRun.includes('<ol>') && !parenRun.includes('<li>'),
    parenRun)
  const romanRun = article(await renderMarkdownHtml([
    '**如果**',
    '(i) 条件一，',
    '(ii) 条件二，',
    '(iii) 条件三，',
    '**则**结论成立。',
  ].join('\n'), { title: '(i)(ii)(iii)' }))
  ok('(i) (ii) (iii) is read as one roman run, not alpha i + junk',
    (romanRun.match(/<br>/gu) ?? []).length === 4
    && /<strong>如果<\/strong><br>\s*\(i\) 条件一，<br>\s*\(ii\) 条件二，<br>\s*\(iii\) 条件三，<br>\s*<strong>则<\/strong>/u.test(romanRun)
    && !romanRun.includes('<ol>'),
    romanRun)
  const fullwidthRun = article(await renderMarkdownHtml([
    '（a）甲；',
    '（b）乙。',
    '',
    '（1）一；',
    '（2）二。',
    '',
    'a）甲；',
    'b）乙。',
  ].join('\n'), { title: '全角' }))
  ok('fullwidth （a）/（1）/ a） runs all break at their lines',
    (fullwidthRun.match(/<br>/gu) ?? []).length === 3
    && /（a）甲；<br>\s*（b）乙。/u.test(fullwidthRun)
    && /（1）一；<br>\s*（2）二。/u.test(fullwidthRun)
    && /a）甲；<br>\s*b）乙。/u.test(fullwidthRun)
    && !fullwidthRun.includes('<ol>') && !fullwidthRun.includes('<ul>'),
    fullwidthRun)
  const upperAndCircled = article(await renderMarkdownHtml([
    '条件：',
    'A) 甲；',
    'B) 乙；',
    'C) 丙。',
    '',
    '① 圈一；',
    '② 圈二；',
    '③ 圈三。',
  ].join('\n'), { title: '大写与圈号' }))
  ok('uppercase A) B) C) and circled ① ② ③ runs break too',
    (upperAndCircled.match(/<br>/gu) ?? []).length === 5
    && /条件：<br>\s*A\) 甲；<br>\s*B\) 乙；<br>\s*C\) 丙。/u.test(upperAndCircled)
    && /① 圈一；<br>\s*② 圈二；<br>\s*③ 圈三。/u.test(upperAndCircled),
    upperAndCircled)
  const roundDigitRun = article(await renderMarkdownHtml([
    '以下两条：',
    '(1) 第一条；',
    '(2) 第二条。',
  ].join('\n'), { title: '(1)(2)' }))
  ok('(1) (2) is digit enumeration too (real c05 shape), not a reference',
    (roundDigitRun.match(/<br>/gu) ?? []).length === 2
    && /以下两条：<br>\s*\(1\) 第一条；<br>\s*\(2\) 第二条。/u.test(roundDigitRun)
    && !roundDigitRun.includes('<ol>'),
    roundDigitRun)

  const nonRunBody = article(await renderMarkdownHtml([
    'a) 单独一条不换行。',
    '',
    '由条件 a) 可知',
    '再由条件 b) 可知。',
    '',
    'a. 不是枚举标记',
    'b. 也不是',
    '',
    '1. 有序一',
    '2. 有序二',
  ].join('\n'), { title: '不触发' }))
  ok('a lone marker, inline a) references and a. / ordered lists never get <br>',
    !nonRunBody.includes('<br>') && nonRunBody.includes('<ol>')
    && nonRunBody.includes('<li>有序一</li>') && nonRunBody.includes('a) 单独一条不换行。')
    && nonRunBody.includes('由条件 a) 可知\n再由条件 b) 可知。'),
    nonRunBody)
  const untouchedBlocks = article(await renderMarkdownHtml([
    '## a) 标题不换行',
    '',
    '| 列 |',
    '| --- |',
    '| a) 单元格一 |',
    '| b) 单元格二 |',
    '',
    '```text',
    'a) 代码一',
    'b) 代码二',
    '```',
    '',
    '$$',
    'a) 数学行一',
    'b) 数学行二',
    '$$',
  ].join('\n'), { title: '不触发块' }))
  ok('headings, table cells, fenced code and display math never trigger enum breaks',
    !untouchedBlocks.includes('<br>')
    && untouchedBlocks.includes('a) 标题不换行</h2>')
    && untouchedBlocks.includes('<td>a) 单元格一</td>') && untouchedBlocks.includes('<td>b) 单元格二</td>')
    && untouchedBlocks.includes('a) 代码一\nb) 代码二')
    && (untouchedBlocks.match(/pdfdesk-math-block/gu) ?? []).length === 1
    && untouchedBlocks.includes('katex-display'),
    untouchedBlocks.slice(0, 1200))
  const existingHardbreak = article(await renderMarkdownHtml([
    '前文',
    'a) 第一行\\',
    'b) 第二行',
    'c) 第三行',
    '后文',
  ].join('\n'), { title: '已有硬换行' }))
  ok('an existing hard break inside a run is kept once, never doubled',
    (existingHardbreak.match(/<br>/gu) ?? []).length === 4
    && !existingHardbreak.includes('<br>\n<br>')
    && /前文<br>\s*a\) 第一行<br>\s*b\) 第二行<br>\s*c\) 第三行<br>\s*后文/u.test(existingHardbreak),
    existingHardbreak)
  const mathNewlineBody = article(await renderMarkdownHtml([
    'a) 第一行 $$x +',
    'b) y$$ 尾巴',
    'c) 第二行',
  ].join('\n'), { title: '行内显示公式里的换行' }))
  ok('a line beginning with b) inside inline $$…$$ is not counted as an enum line',
    (mathNewlineBody.match(/<br>/gu) ?? []).length === 1
    && mathNewlineBody.indexOf('<br>') > mathNewlineBody.indexOf('尾巴')
    && mathNewlineBody.includes('a) 第一行') && mathNewlineBody.includes('c) 第二行')
    && !/<br>\s*b\)/u.test(mathNewlineBody) && !mathNewlineBody.includes('<ol>')
    && mathNewlineBody.includes('katex-display'),
    mathNewlineBody)

  // ---- explicit TOC labels render math safely (2026-12-15, R3) -------------
  // The real c17 TOC row for `定义 7` links a label with two `$…$` pairs; the
  // label was escaped as plain text, so the TOC showed raw dollars. Only math
  // is rendered: every other character stays escaped text, with no link/image/
  // Markdown capability added.
  const tocMathEntries = [{
    level: 2,
    label: "定义 7 空间 $\\mathcal{D}$ 和 $\\mathcal{D}'$ 检验函数空间",
    anchor: '1-集合',
  }]
  const tocMathFragment = await renderMarkdownFragment(noteSource, { callouts: noteCallouts, tocEntries: tocMathEntries })
  const tocMath = tocMathFragment.body.slice(0, tocMathFragment.body.indexOf('</details>'))
  ok('an explicit TOC label renders its $…$ math and leaves no bare dollars',
    (tocMath.match(/class="katex"/gu) ?? []).length === 2 && !tocMath.includes('$')
    && tocMath.includes('定义 7 空间') && tocMath.includes('检验函数空间')
    && !tocMath.includes('katex-error'),
    tocMath)
  const tocSafeFragment = await renderMarkdownFragment(noteSource, {
    callouts: noteCallouts,
    tocEntries: [
      { level: 2, label: '公式 $$x^2$$ 与 <img src=x onerror=alert(1)> 和 \\(z\\)', anchor: '1-集合' },
      { level: 2, label: '**粗体** [链接](https://example.com/x) ![图](tiny.png) $y$', anchor: '1-集合' },
    ],
  })
  const tocSafe = tocSafeFragment.body.slice(0, tocSafeFragment.body.indexOf('</details>'))
  ok('a TOC label renders $$…$$ and \\(…\\) math and still escapes raw HTML',
    tocSafe.includes('pdfdesk-math-inline-display') && tocSafe.includes('katex-display')
    && tocSafe.includes('&lt;img src=x onerror=alert(1)&gt;') && !tocSafe.includes('<img ')
    && !tocSafe.includes('$') && !tocSafe.includes('katex-error'),
    tocSafe)
  ok('a TOC label never gains Markdown link/image/emphasis capabilities',
    !tocSafe.includes('<strong>') && !tocSafe.includes('href="https://')
    && !tocSafe.includes('<img') && tocSafe.includes('**粗体**')
    && tocSafe.includes('[链接](https://example.com/x)') && tocSafe.includes('![图](tiny.png)')
    && tocSafe.includes('class="katex"'),
    tocSafe)

  const linkSource = [
    '# 内链',
    '',
    '[跳自己](#内链) [缺锚点](#nope)',
    '',
    '[外链](https://example.com/a?b=1&c=2) [协议相对](//example.com/y) [邮件](mailto:a@b.c)',
    '',
    '[相对](other.html) [深一层](a/b.md) [点斜杠](./x) [上一层](../x) [绝对](/abs)',
    '',
    '[脚本](javascript:alert(1)) [数据](data:text/html,x)',
    '',
    '[带标题](#内链 "标题 > 一个")',
    '',
    '[![图](tiny.png)](https://example.com/z)',
  ].join('\n')
  const linkHtml = await renderMarkdownHtml(linkSource, { title: '链接', assetDir: work })
  const linkBody = article(linkHtml)
  ok('a self link keeps its href, and a title containing > stays intact',
    /<a href="#[^"]+" title="标题 &gt; 一个">带标题<\/a>/u.test(linkBody))
  ok('http(s), protocol-relative and mailto links keep only their text',
    !/href="(?:https?:|\/\/|mailto:)/u.test(linkBody) && !linkBody.includes('example.com')
    && linkBody.includes('外链') && linkBody.includes('协议相对') && linkBody.includes('邮件'))
  ok('relative and absolute-path links keep only their text',
    !/href="(?:\.{0,2}\/|other\.html|a\/b\.md)/u.test(linkBody) && linkBody.includes('相对'))
  ok('javascript: and data: never become links, a missing anchor stays text',
    !/href="(?:javascript:|data:|#nope)/u.test(linkBody)
    && linkBody.includes('脚本') && linkBody.includes('数据') && linkBody.includes('缺锚点'))
  ok('an external link wrapping an image keeps the <img>, drops the <a>',
    /<img class="pdfdesk-image" src="data:image\/png;base64,[^"]+" alt="图">/u.test(linkBody)
    && !/<a [^>]*><img/u.test(linkBody))
  ok('external text has no <a> for the print URL rule to annotate',
    linkHtml.includes('a[href]::after') && linkBody.includes('外链')
    && !/<a [^>]*>外链<\/a>/u.test(linkBody))

  // ---- images -------------------------------------------------------------
  ok('local image becomes a data URL', body.includes('class="pdfdesk-image"')
    && body.includes('src="data:image/png;base64,'))
  ok('an image path with a space is decoded', (body.match(/src="data:image\/png;base64,/gu) ?? []).length >= 2)
  ok('http image is refused, alt text kept', body.includes('pdfdesk-image-missing')
    && body.includes('[图片：外部图]') && !body.includes('example.com/x.png'))
  ok('oversized image degrades with a reason', body.includes('[图片：超大图]')
    && body.includes('2MB'))
  ok('missing image degrades with a reason', body.includes('[图片：缺图]')
    && body.includes('读不到图片文件'))

  // ---- raw HTML and print CSS --------------------------------------------
  ok('raw HTML is escaped, no injected script', body.includes('&lt;script&gt;alert(1)&lt;/script&gt;')
    && !body.includes('<script'))
  ok('print CSS declares the page, margins and break rules', html.includes('@page')
    && html.includes('margin: 18mm') && html.includes('break-inside: avoid'))
  ok('print helper expands details before print and restores after', html.includes("addEventListener('beforeprint'")
    && html.includes("addEventListener('afterprint'") && html.includes('details'))
  ok('print CSS hides the URL suffix', html.includes('a[href]::after') && html.includes('content: ""'))
  ok('document stays under the 400KB target for a normal note', Buffer.byteLength(html) < 400 * 1024, Buffer.byteLength(html))

  // ---- theme: screen-only dark palette, print keeps white paper -----------
  // The client stamps `data-theme="light|dark"` on a note document's `<html>`
  // before it becomes an iframe's srcDoc. The Host answers with variables; every
  // dark value sits in `@media screen`, so a printed note still gets the light
  // `:root` palette on white paper.
  const styleText = html.slice(html.indexOf('<style>') + '<style>'.length, html.indexOf('</style>'))
  const rootBlock = cssBlock(styleText, ':root {')
  const screenBlock = cssBlock(styleText, '@media screen {')
  const printBlock = cssBlock(styleText, '@media print {')
  const darkAt = [...styleText.matchAll(/html\[data-theme="dark"\]/gu)].map(match => match.index)
  ok('the document declares the light palette on :root',
    rootBlock !== null
    && /--note-bg:\s*#fff/u.test(rootBlock.body)
    && /--note-text:\s*#1f2328/u.test(rootBlock.body)
    && /--note-heading:\s*#151a21/u.test(rootBlock.body)
    && /--note-border:\s*#e5e7eb/u.test(rootBlock.body)
    && /--note-link:\s*#1c5fd6/u.test(rootBlock.body),
    rootBlock === null ? 'no :root block' : rootBlock.body)
  const paletteVars = [...(rootBlock === null ? '' : rootBlock.body).matchAll(/(--note-[a-z-]+)\s*:/gu)]
    .map(match => match[1])
  ok('the light structural rules consume the palette variables',
    /(?:^|\n)html, body\s*\{[^}]*background:\s*var\(--note-bg\)/u.test(styleText)
    && /(?:^|\n)body\s*\{[^}]*color:\s*var\(--note-text\)/u.test(styleText)
    && /\.pdfdesk-doc a\s*\{[^}]*color:\s*var\(--note-link\)/u.test(styleText)
    && /\.pdfdesk-doc h2\s*\{[^}]*border-bottom:\s*1px solid color-mix\(in srgb, var\(--note-border\) 70%, transparent\)/u.test(styleText)
    && /\.pdfdesk-doc code\s*\{[^}]*background:\s*var\(--note-code-bg\)/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-toc\s*\{[^}]*background:\s*var\(--note-toc-bg\)/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-mark\s*\{[^}]*background:\s*var\(--note-highlight\)/u.test(styleText),
    paletteVars)
  const unusedVars = paletteVars.filter(name => !styleText.includes(`var(${name})`))
  ok('every declared palette variable is used', paletteVars.length >= 15 && unusedVars.length === 0, unusedVars)

  ok('the dark palette is entirely inside @media screen',
    screenBlock !== null && darkAt.length > 0
    && darkAt.every(index => index > screenBlock.start && index < screenBlock.end)
    && /color-scheme:\s*dark/u.test(screenBlock.body)
    && /--note-bg:\s*#151517/u.test(screenBlock.body)
    && /--note-text:\s*#f9fafb/u.test(screenBlock.body)
    && /--note-link:\s*#60a5fa/u.test(screenBlock.body)
    && /--note-border:\s*rgba\(255,\s*255,\s*255,\s*\.12\)/u.test(screenBlock.body),
    screenBlock === null ? 'no @media screen block' : screenBlock.body)
  ok('color-scheme: dark is declared only once and only on screen',
    (styleText.match(/color-scheme:\s*dark/gu) ?? []).length === 1
    && screenBlock !== null && screenBlock.body.includes('color-scheme: dark'))
  const darkTokens = ['#151517', '#f9fafb', '#60a5fa', '#232324', '#1e1f21', '#1b1c1f', '#5a4a12', '#93c5fd']
  ok('the print block keeps the paper palette and carries no dark token',
    printBlock !== null && /background:\s*#fff/u.test(printBlock.body)
    && !printBlock.body.includes('data-theme') && !/color-scheme/u.test(printBlock.body)
    && darkTokens.every(token => !printBlock.body.toLowerCase().includes(token)),
    printBlock === null ? 'no @media print block' : printBlock.body)
  ok('the print block is outside the dark screen block',
    printBlock !== null && screenBlock !== null
    && (printBlock.end < screenBlock.start || printBlock.start > screenBlock.end))

  const screen = screenBlock === null ? '' : screenBlock.body
  const darkRule = slug => new RegExp(`html\\[data-theme="dark"\\] \\.pdfdesk-co--${slug}\\b`, 'u').test(screen)
  const familyTint = name => new RegExp(`color-mix\\(in srgb, var\\(--note-co-${name}\\)`, 'u').test(screen)
  ok('dark callout blue family tints its card and title',
    darkRule('theorem') && darkRule('lemma') && darkRule('proposition') && darkRule('axiom')
    && darkRule('exercise') && darkRule('formula') && darkRule('chapter') && darkRule('proof')
    && familyTint('blue')
    && /--note-co-blue:\s*#60a5fa/u.test(screen) && /--note-co-blue-ink:\s*#93c5fd/u.test(screen))
  ok('dark callout green family tints its card and title',
    darkRule('answer') && darkRule('example') && familyTint('green')
    && /--note-co-green-ink:\s*#86efac/u.test(screen))
  ok('dark callout orange family tints its card and title',
    darkRule('scene') && familyTint('orange') && /--note-co-orange-ink:\s*#fdba74/u.test(screen))
  ok('dark callout amber family tints its card and title',
    darkRule('note') && darkRule('hint') && darkRule('gap')
    // 2026-12-14: 说明 moved from the grey family to amber — it read as a second
    // definition while it shared the grey. A Q&A card (qa → 说明) comes along.
    && darkRule('remark') && darkRule('unknown') && familyTint('amber')
    && /--note-co-amber-ink:\s*#fcd34d/u.test(screen))
  ok('dark callout purple family tints its card and title',
    darkRule('question') && familyTint('purple') && /--note-co-purple-ink:\s*#c4b5fd/u.test(screen))
  ok('dark callout red family tints its card and title',
    darkRule('important') && familyTint('red') && /--note-co-red-ink:\s*#fca5a5/u.test(screen))
  ok('dark callout gray family tints definition, remark and source',
    darkRule('definition')
    && familyTint('gray') && /--note-co-gray-ink:\s*#d1d5db/u.test(screen))
  ok('dark exercise cards tint the solution title row only',
    !/html\[data-theme="dark"\] \.pdfdesk-ex--stem/u.test(screen)
    && /html\[data-theme="dark"\] \.pdfdesk-ex--sol > \.pdfdesk-ex-title \{[^}]*color: var\(--note-co-blue-ink\)/u.test(screen)
    && /html\[data-theme="dark"\] \.pdfdesk-ex--sol > \.pdfdesk-ex-title \{[^}]*background: color-mix\(in srgb, var\(--note-co-blue\) 10%, var\(--note-co-bg\)\)/u.test(screen))

  // 2026-12-14: type colours are one value in two places — the title text and its
  // bar — carried by a custom property, so a 待写 row can keep a muted type bar
  // while its text stays secondary.
  ok('the light palette routes every type through one --co-ink value',
    (styleText.match(/--co-ink:/gu) ?? []).length >= 10
    && /--co-ink: color-mix\(in srgb, var\(--note-accent-ink\) 55%, var\(--note-text\)\);\s*color: var\(--co-ink\); border-left-color: var\(--co-ink\)/u.test(styleText)
    && /\.pdfdesk-co--definition > \.pdfdesk-co-title \{\s*--co-ink: color-mix\(in srgb, #828791 55%/u.test(styleText)
    && /\.pdfdesk-co--example > \.pdfdesk-co-title \{\s*--co-ink: color-mix\(in srgb, #34583a 55%/u.test(styleText)
    && /\.pdfdesk-co--question > \.pdfdesk-co-title \{\s*--co-ink: color-mix\(in srgb, #76608c 55%/u.test(styleText), styleText.match(/--co-ink:[^;]*/gu))
  ok('说明 is amber, not a second grey',
    /\.pdfdesk-co--remark > \.pdfdesk-co-title,[\s\S]{0,200}\.pdfdesk-co--unknown > \.pdfdesk-co-title \{\s*--co-ink: color-mix\(in srgb, #a8843a 55%/u.test(styleText)
    && /\.pdfdesk-co--definition > \.pdfdesk-co-title \{\s*--co-ink: color-mix\(in srgb, #828791 55%/u.test(styleText), styleText.match(/--co-ink:[^;]*/gu))
  ok('a 待写 row keeps a muted version of its type bar',
    /\.pdfdesk-note \.pdfdesk-co--skeleton > \.pdfdesk-co-title \{[^}]*border-left-color: color-mix\(in srgb, var\(--co-ink, var\(--note-border-strong\)\) 70%, var\(--note-border-strong\)\)/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co--skeleton > \.pdfdesk-co-title \{[^}]*color: var\(--note-text-sub\)/u.test(styleText),
    styleText.match(/\.pdfdesk-note \.pdfdesk-co--skeleton > \.pdfdesk-co-title \{[^}]*\}/u))

  // 2026-12-14: a folded 例子 card shows only its title row on the note page, so
  // that row carries the family colour at full strength instead of the 55% mix
  // the artifact pages keep. Both inks live in the two palettes and nowhere else.
  ok('the example row has its own ink token in both palettes',
    rootBlock !== null && /--note-co-example-ink:\s*#1d4d2b/u.test(rootBlock.body)
    && screenBlock !== null && /--note-co-example-ink:\s*#86efac/u.test(screenBlock.body)
    && (styleText.match(/#1d4d2b/gu) ?? []).length === 1,
    styleText.match(/--note-co-example-ink:[^;]*/gu))
  // The 待写 row of an example is not the folded card: it keeps the quiet mix
  // every skeleton row uses, so the strong ink is scoped away from it.
  const exampleNoteRule = '.pdfdesk-note .pdfdesk-co--example:not(.pdfdesk-co--skeleton) > .pdfdesk-co-title {'
  const framelessRule = '.pdfdesk-note .pdfdesk-co--example, .pdfdesk-note .pdfdesk-co--proof'
  const exampleNoteAt = styleText.indexOf(exampleNoteRule)
  const framelessAt = styleText.indexOf(framelessRule)
  ok('only the note page paints the example title row with the full-strength ink',
    exampleNoteAt > 0 && exampleNoteAt > framelessAt && framelessAt >= 0
    && /\.pdfdesk-note \.pdfdesk-co--example:not\(\.pdfdesk-co--skeleton\) > \.pdfdesk-co-title \{[^}]*--co-ink: var\(--note-co-example-ink\);[^}]*border-left-width: 3px;[^}]*background: color-mix\(in srgb, var\(--note-co-example-ink\) 8%, transparent\);/u.test(styleText),
    styleText.match(/\.pdfdesk-note \.pdfdesk-co--example[^}]*\}/gu))
  ok('the artifact pages keep the old 55% example ink',
    /\.pdfdesk-co--example > \.pdfdesk-co-title \{\s*--co-ink: color-mix\(in srgb, #34583a 55%/u.test(styleText))
  const foldedExample = await renderMarkdownFragment([
    '> [!例子]- 例 5.2 迭代序列不收敛 · 第 9 页：一句怎么用。',
    '> 正文。',
  ].join('\n'))
  ok('a folded example callout is a details whose summary keeps the whole sentence',
    /<details class="pdfdesk-co pdfdesk-co--example pdfdesk-co--details">/u.test(foldedExample.body)
    && foldedExample.body.includes('<summary class="pdfdesk-co-title">例 5.2 迭代序列不收敛 · 第 9 页：一句怎么用。</summary>')
    && !/<details[^>]*pdfdesk-co--example[^>]* open/u.test(foldedExample.body),
    foldedExample.body.slice(0, 300))

  // ---- `::: ` boxes: the handout's stmt/prf/note/aside fences --------------
  // Real exercise products open a box on its own line (`::: stmt`) and often
  // glue the closing `:::` to the last body line. markdown-it only sees a fence
  // that starts a line, so the renderer normalises the closer before parsing;
  // the body is ordinary Markdown (headings, math, lists), never plain text.
  const boxSource = [
    '## 8.1 轨道计数与度数平方和',
    '',
    '::: stmt',
    '设 $A$ 是群 $G$ 的正规子群，$a,h,h_i$ 分别为 $A,H,H_i$ 的阶。证明：',
    '(a) $a=\\sum_i h/h_i$；',
    '(b) 见下。',
    ':::',
    '',
    '::: prf',
    '(a) 令 $X=\\operatorname{Hom}(A,\\mathbb C^*)$，则 $|X|=a$。',
    '$$a=|X|=\\sum_i |H\\chi_i|=\\sum_i \\frac{h}{h_i}.$$',
    '- 第一条',
    '- 第二条',
    '',
    '由 $\\operatorname{Irr}(G)$ 得证。:::',
    '',
    '::: aside',
    '补注正文。',
    ':::',
    '',
    '::: note',
    '说明正文。',
    ':::',
    '',
    '::: thm',
    '定理类型复用同一张标签表。',
    ':::',
    '',
    '::: weird-box',
    '未知类型。',
    ':::',
  ].join('\n')
  const boxBody = article(await renderMarkdownHtml(boxSource, { title: '题框' }))
  ok('a ::: stmt fence becomes a real box with a label',
    boxBody.includes('<div class="pdfdesk-box pdfdesk-box-stmt"><span class="pdfdesk-box-label">题干</span><div class="pdfdesk-box-body">'),
    boxBody.slice(0, 400))
  ok('no literal ::: fence text survives in the body', !boxBody.includes(':::'), boxBody)
  ok('a glued closing fence keeps the last body line',
    /由 <span class="katex">[\s\S]*?得证。<\/p>\s*<\/div>\s*<\/div>/u.test(boxBody), boxBody)
  ok('the prf/aside/note fences use the handout labels',
    boxBody.includes('<div class="pdfdesk-box pdfdesk-box-proof"><span class="pdfdesk-box-label">证明</span>')
    && boxBody.includes('<div class="pdfdesk-box pdfdesk-box-aside"><span class="pdfdesk-box-label">补注</span>')
    && boxBody.includes('<div class="pdfdesk-box pdfdesk-box-remark"><span class="pdfdesk-box-label">说明</span>'))
  ok('a known type word reuses the callout alias table',
    boxBody.includes('pdfdesk-box-theorem"><span class="pdfdesk-box-label">定理</span>'))
  ok('an unknown type word keeps itself as label and slug',
    boxBody.includes('pdfdesk-box-weird-box"><span class="pdfdesk-box-label">weird-box</span>'))
  ok('the box body is parsed Markdown: display/inline math and a list',
    boxBody.includes('katex-display') && (boxBody.match(/class="katex"/gu) ?? []).length >= 3
    && boxBody.includes('<li>第一条</li>') && boxBody.includes('<li>第二条</li>')
    && /pdfdesk-box-stmt"><span class="pdfdesk-box-label">题干<\/span><div class="pdfdesk-box-body">\s*<p>/u.test(boxBody))

  const unclosedBody = article(await renderMarkdownHtml([
    '::: stmt',
    '未闭合的题干。',
    '',
    '## 之后的小节',
    '',
    '后文仍在框内。',
  ].join('\n'), { title: '未闭合' }))
  ok('an unclosed box runs to the end of the document',
    /pdfdesk-box-stmt[\s\S]*未闭合的题干。[\s\S]*<h2[^>]*>之后的小节<\/h2>[\s\S]*后文仍在框内。[\s\S]*<\/div>\s*<\/div>\s*$/u.test(unclosedBody)
    && !unclosedBody.includes(':::'), unclosedBody)

  const fencedBody = article(await renderMarkdownHtml([
    '```text',
    '::: stmt',
    ':::',
    '```',
  ].join('\n'), { title: '代码' }))
  ok('a ::: inside a fenced code block stays code',
    fencedBody.includes('<pre><code class="language-text">::: stmt\n:::')
    && !fencedBody.includes('pdfdesk-box'), fencedBody)

  const inlineBody = article(await renderMarkdownHtml('用 `::: stmt` 开框、`:::` 收尾。', { title: '行内' }))
  ok('a ::: inside a code span is not a fence',
    inlineBody.includes('<code>::: stmt</code>') && inlineBody.includes('<code>:::</code>')
    && !inlineBody.includes('pdfdesk-box'), inlineBody)

  const nestedBody = article(await renderMarkdownHtml([
    '::: stmt',
    '外壳',
    '::: aside',
    '内层',
    ':::',
    '结尾',
    ':::',
  ].join('\n'), { title: '嵌套' }))
  ok('a box nested directly inside a box keeps proper nesting',
    /pdfdesk-box-stmt[\s\S]*外壳[\s\S]*pdfdesk-box-aside[\s\S]*内层[\s\S]*<\/div>\s*<\/div>\s*<p>结尾<\/p>[\s\S]*<\/div>\s*<\/div>\s*$/u.test(nestedBody),
    nestedBody)

  const tableBoxBody = article(await renderMarkdownHtml([
    '::: stmt',
    '| a | b |',
    '| --- | --- |',
    '| 1 | 2 |',
    ':::',
    '',
    '框外。',
  ].join('\n'), { title: '表格' }))
  ok('a table inside a box ends at the closing fence',
    tableBoxBody.includes('</table>') && /<\/table>\s*<\/div>\s*<\/div>\s*<p>框外。<\/p>/u.test(tableBoxBody)
    && !tableBoxBody.includes(':::'), tableBoxBody)

  const colonRunBody = article(await renderMarkdownHtml([
    '::: stmt   ',
    '正文::::',
    ':::   ',
  ].join('\n'), { title: '冒号' }))
  ok('a longer colon run is text, not a closing fence',
    colonRunBody.includes('正文::::') && (colonRunBody.match(/pdfdesk-box /gu) ?? []).length === 1
    && /正文::::<\/p>\s*<\/div>\s*<\/div>/u.test(colonRunBody), colonRunBody)

  // A glued closer adds one source line after the fence; the sidecar's `##`
  // indexes must still land on the same heading.
  const boxAnchored = await renderMarkdownFragment([
    '## 1. 第一题',
    '',
    '::: stmt',
    '题干一。:::',
    '',
    '## 2. 第二题',
    '',
    '题干二。',
  ].join('\n'), { headingAnchors: [{ headingIndex: 1, address: 'thm-exr-2' }] })
  ok('a glued closer does not shift the ## line index used by heading anchors',
    boxAnchored.body.includes('<a id="addr-thm-exr-2"></a>\n<h2 id="2-第二题" data-pdfdesk-address="thm-exr-2">'),
    boxAnchored.body)

  // Box CSS is scoped to `.pdfdesk-doc` and reads the palette, so both themes
  // work. A card paints nothing at all: no frame and no body wash — the type
  // lives on the label row (a currentColor bar plus a light wash).
  ok('box CSS is scoped to the document and reads the palette variables',
    /\.pdfdesk-doc \.pdfdesk-box \{[^}]*border: 0;/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-box \{[^}]*background: transparent/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-box-label \{[^}]*color: var\(--note-co-title\)/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-box-label \{[^}]*border-left: 3px solid var\(--note-co-edge\)/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-box-stmt > \.pdfdesk-box-label,\n\.pdfdesk-doc \.pdfdesk-box-proof > \.pdfdesk-box-label \{[^}]*color: var\(--note-co-exercise-ink\)/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-box-proof > \.pdfdesk-box-label \{ font-weight: 600; border-left-width: 2px; \}/u.test(styleText))
  ok('the dark theme retints the box label row inside @media screen',
    screenBlock !== null
    && /html\[data-theme="dark"\] \.pdfdesk-box > \.pdfdesk-box-label \{[^}]*color: var\(--note-co-blue-ink\)/u.test(screenBlock.body)
    && /html\[data-theme="dark"\] \.pdfdesk-box > \.pdfdesk-box-label \{[^}]*background: color-mix\(in srgb, var\(--note-co-blue\) 10%, var\(--note-co-bg\)\)/u.test(screenBlock.body))
  // 2026-12-14 (T-119): only the exercise page's 题干 / 证明 title strips wear the
  // exercise family's ochre ink; the statement and proof bodies stay outside any
  // frame, and every other box (说明、补注、定理 …) keeps the blue-grey label.
  ok('the exercise stmt/proof title strips wear the ochre exercise ink in light mode',
    rootBlock !== null && /--note-co-exercise-ink:\s*#8b4a3b/u.test(rootBlock.body)
    && /\.pdfdesk-doc \.pdfdesk-box-stmt > \.pdfdesk-box-label,\n\.pdfdesk-doc \.pdfdesk-box-proof > \.pdfdesk-box-label \{[^}]*color: var\(--note-co-exercise-ink\);[^}]*border-left-color: currentColor;/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-box-label \{[^}]*background: color-mix\(in srgb, currentColor 8%, var\(--note-co-bg\)\)/u.test(styleText)
    && !/\.pdfdesk-doc \.pdfdesk-box-stmt \{[^}]*border:\s*1px/u.test(styleText)
    && !/\.pdfdesk-doc \.pdfdesk-box-proof \{[^}]*border:\s*1px/u.test(styleText),
    styleText.match(/\.pdfdesk-doc \.pdfdesk-box-(?:stmt|proof) > \.pdfdesk-box-label \{[^}]*\}/gu))
  const darkExerciseLabelAt = screenBlock === null
    ? -1
    : screenBlock.body.indexOf('html[data-theme="dark"] .pdfdesk-box-stmt > .pdfdesk-box-label')
  const darkBlueLabelAt = screenBlock === null
    ? -1
    : screenBlock.body.indexOf('html[data-theme="dark"] .pdfdesk-box > .pdfdesk-box-label')
  ok('the dark theme retints only the exercise stmt/proof strips to ochre, after the blue rule',
    screenBlock !== null && /--note-co-exercise-ink:\s*#e0a08c/u.test(screenBlock.body)
    && darkExerciseLabelAt > 0 && darkBlueLabelAt > 0 && darkExerciseLabelAt > darkBlueLabelAt
    && /pdfdesk-box-proof > \.pdfdesk-box-label \{[^}]*color: var\(--note-co-exercise-ink\);\s*background: color-mix\(in srgb, var\(--note-co-exercise-ink\) 10%, var\(--note-co-bg\)\);/u.test(screenBlock.body.slice(darkExerciseLabelAt))
    && /html\[data-theme="dark"\] \.pdfdesk-box > \.pdfdesk-box-label \{[^}]*color: var\(--note-co-blue-ink\)/u.test(screenBlock.body),
    darkExerciseLabelAt >= 0 ? screenBlock.body.slice(darkExerciseLabelAt, darkExerciseLabelAt + 420) : screenBlock)
  const boxRuleLines = styleText.split('\n').filter(line => line.includes('pdfdesk-box'))
  ok('the box rules add no hardcoded colour',
    boxRuleLines.length > 0 && boxRuleLines.every(line => !/#[0-9a-f]{3,8}\b/iu.test(line)),
    boxRuleLines.filter(line => /#[0-9a-f]{3,8}\b/iu.test(line)))
  // 2026-12-14 (片 C): the fold is drawn from the label row; paper drops the ▸
  // marker (the print helper opens every details, so the body still prints).
  ok('the box fold is drawn from its label row and loses the marker on paper',
    /\.pdfdesk-doc details\.pdfdesk-box-fold > \.pdfdesk-box-label \{ cursor: pointer; list-style: none; \}/u.test(styleText)
    && /\.pdfdesk-doc details\.pdfdesk-box-fold > \.pdfdesk-box-label::before \{ content: "▸"/u.test(styleText)
    && /\.pdfdesk-doc details\.pdfdesk-box-fold\[open\] > \.pdfdesk-box-label::before \{ transform: rotate\(90deg\); \}/u.test(styleText)
    && printBlock !== null
    && /details\.pdfdesk-box-fold > summary::before \{ content: none; \}/u.test(printBlock.body))

  // 2026-12-13 · 卡片再降噪: a screen card draws no ring and no body wash — the type
  // is the label/title row's 3px bar plus one light wash of it, and cards are
  // separated by space alone. Paper is the one place that wants an edge back.
  ok('a screen card draws no frame, only the title row bar and its light wash',
    /\.pdfdesk-doc \.pdfdesk-co \{[^}]*border: 0;/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-ex \{[^}]*border: 0;/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co-title \{[^}]*border-left: 3px solid var\(--note-co-edge\)/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co-title \{[^}]*background: color-mix\(in srgb, currentColor 8%, var\(--note-co-bg\)\)/u.test(styleText)
    && !/\.pdfdesk-doc \.pdfdesk-co \{[^}]*1px dashed/u.test(styleText),
    /\.pdfdesk-doc \.pdfdesk-co \{[^}]*\}/u.exec(styleText)?.[0] ?? '')
  ok('paper puts the 1px solid edge back on the frameless cards',
    printBlock !== null
    && (printBlock.body.match(/border: 1px solid color-mix\(in srgb, var\(--note-text\) 13%, transparent\)/gu) ?? []).length === 3
    && /\.pdfdesk-doc \.pdfdesk-co--solution \{ border: 0; \}/u.test(printBlock.body),
    printBlock === null ? 'no @media print block' : printBlock.body.slice(0, 600))

  // ---- 难度星标: the rating on the 题干 box's label row ---------------------
  // 用户 2026-12-13: 习题每题只要题干 + 难度星标（不要考点、不要预计时长），星标
  // 放在题干框的右上/标签行。A `★`/`☆` run that opens a `::: stmt` body is the
  // difficulty: it is stripped from the body and drawn as the label row's last
  // item. It is content, not an address — the boxes, the action buttons, the
  // anchors and the TOC stay exactly what they were without it.
  const starSource = [
    '::: stmt',
    '★★☆ 设 $A$ 是正规子群，证明 $a=1$。',
    ':::',
    '',
    '::: stmt',
    '★☆☆ 求最小的正整数。',
    ':::',
    '',
    '::: stmt',
    '★★★ 证明该群不是单群。',
    ':::',
    '',
    '::: stmt',
    '★ 一颗星没有补空心。',
    ':::',
    '',
    '::: stmt',
    '★★ 两颗实心星没有补空心。',
    ':::',
    '',
    '::: stmt',
    '★☆ 一实一空也算两颗的总数。',
    ':::',
  ].join('\n')
  const starBody = article(await renderMarkdownHtml(starSource, { title: '星标' }))
  // 2026-12-14: the rating became five slots. The three-slot run the first
  // products wrote is still read, converted by the level its filled stars
  // meant: ★☆☆ = 1 (易), ★★☆ = 3 (中), ★★★ = 5 (难).
  ok('an old three-slot run becomes a five-slot badge on the label row',
    starBody.includes('<span class="pdfdesk-box-label">题干<span class="pdfdesk-stars" title="难度：中">★★★☆☆</span></span><div class="pdfdesk-box-body">'),
    starBody.slice(0, 300))
  ok('the old short runs convert by meaning: 1→1, 2→3, 3→5 filled',
    starBody.includes('<span class="pdfdesk-stars" title="难度：易">★☆☆☆☆</span>')
    && starBody.includes('<span class="pdfdesk-stars" title="难度：中">★★★☆☆</span>')
    && starBody.includes('<span class="pdfdesk-stars" title="难度：难">★★★★★</span>')
    && (starBody.match(/class="pdfdesk-stars"/gu) ?? []).length === 6,
    (starBody.match(/class="pdfdesk-stars"[^>]*>[^<]*/gu) ?? []).join('\n'))
  ok('an unpadded run is the same level as the padded one',
    (starBody.match(/class="pdfdesk-stars"[^>]*>[^<]*/gu) ?? []).join('\n') === [
      'class="pdfdesk-stars" title="难度：中">★★★☆☆',
      'class="pdfdesk-stars" title="难度：易">★☆☆☆☆',
      'class="pdfdesk-stars" title="难度：难">★★★★★',
      'class="pdfdesk-stars" title="难度：易">★☆☆☆☆',
      'class="pdfdesk-stars" title="难度：中">★★★☆☆',
      'class="pdfdesk-stars" title="难度：易">★☆☆☆☆',
    ].join('\n'),
    (starBody.match(/class="pdfdesk-stars"[^>]*>[^<]*/gu) ?? []))
  ok('the rating is stripped from the body it opened',
    starBody.includes('<p>求最小的正整数。</p>') && starBody.includes('<p>证明该群不是单群。</p>')
    && starBody.includes('<p>一颗星没有补空心。</p>')
    && starBody.includes('<p>两颗实心星没有补空心。</p>')
    && starBody.includes('<p>一实一空也算两颗的总数。</p>')
    && starBody.includes('<div class="pdfdesk-box-body">\n<p>设 <span class="katex">')
    && !starBody.includes('<p>★'),
    starBody)
  // The new shape: five slots, two of them empty. The tooltip is read from the
  // filled count, so 1 is 易, 3 is 中 and 5 is 难.
  const fiveStarSource = [
    '::: stmt',
    '★★★★★ 五颗实心星。',
    ':::',
    '',
    '::: stmt',
    '★★★☆☆ 三颗实心星。',
    ':::',
    '',
    '::: stmt',
    '★☆☆☆☆ 一颗实心星。',
    ':::',
    '',
    '::: stmt',
    '★★★★☆ 四颗实心星。',
    ':::',
    '',
    '::: stmt',
    '★★☆☆☆ 两颗实心星。',
    ':::',
  ].join('\n')
  const fiveStarBody = article(await renderMarkdownHtml(fiveStarSource, { title: '五格', inlineFonts: false }))
  ok('a five-slot run renders as written with the 1–5 tooltip',
    fiveStarBody.includes('<span class="pdfdesk-stars" title="难度：难">★★★★★</span>')
    && fiveStarBody.includes('<span class="pdfdesk-stars" title="难度：中">★★★☆☆</span>')
    && fiveStarBody.includes('<span class="pdfdesk-stars" title="难度：易">★☆☆☆☆</span>')
    && fiveStarBody.includes('<span class="pdfdesk-stars" title="难度：较难">★★★★☆</span>')
    && fiveStarBody.includes('<span class="pdfdesk-stars" title="难度：较易">★★☆☆☆</span>')
    && (fiveStarBody.match(/class="pdfdesk-stars"/gu) ?? []).length === 5
    && (fiveStarBody.match(/<p>五颗实心星。<\/p>/u) !== null)
    && !fiveStarBody.includes('★★★★★ 五颗实心星'),
    (fiveStarBody.match(/class="pdfdesk-stars"[^>]*>[^<]*/gu) ?? []))
  // A rating alone on its line leaves the rating paragraph empty; the label
  // already shows the badge, so the body must not start with an empty <p>.
  const loneStarBody = article(await renderMarkdownHtml([
    '::: stmt',
    '★★☆',
    '',
    '求两个正整数的最大公约数。',
    ':::',
  ].join('\n'), { title: '单独一行', inlineFonts: false }))
  ok('a rating alone on its line leaves no empty paragraph behind',
    loneStarBody === '\n<div class="pdfdesk-box pdfdesk-box-stmt"><span class="pdfdesk-box-label">题干<span class="pdfdesk-stars" title="难度：中">★★★☆☆</span></span><div class="pdfdesk-box-body">\n<p>求两个正整数的最大公约数。</p>\n</div>\n</div>\n\n',
    loneStarBody)
  // Only a `stmt` body carries a rating: the same run in a proof, a 说明 or a
  // 补注 is that box's own text.
  const proofStarBody = article(await renderMarkdownHtml([
    '::: prf',
    '★★☆ 这是证明正文里的星号。',
    ':::',
    '',
    '::: aside',
    '★★★ 补注正文里的星号。',
    ':::',
    '',
    '::: note',
    '★ 说明正文里的星号。',
    ':::',
  ].join('\n'), { title: '别的框' }))
  ok('a star run in a prf / aside / note body stays that body\'s text',
    proofStarBody.includes('<p>★★☆ 这是证明正文里的星号。</p>')
    && proofStarBody.includes('<p>★★★ 补注正文里的星号。</p>')
    && proofStarBody.includes('<p>★ 说明正文里的星号。</p>')
    && !proofStarBody.includes('pdfdesk-stars'),
    proofStarBody)
  // The judgement is narrow: the run must open the body and a space or the line
  // end must follow it, so a `★` inside a sentence stays exactly as written.
  const middleStarBody = article(await renderMarkdownHtml([
    '::: stmt',
    '若 ★ 表示某种运算，求它的单位元。',
    ':::',
    '',
    '::: stmt',
    '★★☆若中间没有空格，也不是难度。',
    ':::',
    '',
    '::: stmt',
    '★★★★★★ 六颗星不是难度。',
    ':::',
    '',
    '::: stmt',
    '★★★★ 四颗星，我们从没写过四格，也不是难度。',
    ':::',
  ].join('\n'), { title: '中间星号' }))
  ok('a ★ inside the sentence, glued to text, four slots or six stars is not a rating',
    middleStarBody.includes('<p>若 ★ 表示某种运算，求它的单位元。</p>')
    && middleStarBody.includes('<p>★★☆若中间没有空格，也不是难度。</p>')
    && middleStarBody.includes('<p>★★★★ 四颗星，我们从没写过四格，也不是难度。</p>')
    && middleStarBody.includes('<p>★★★★★★ 六颗星不是难度。</p>')
    && !middleStarBody.includes('pdfdesk-stars'),
    middleStarBody)
  // The products are Chinese: an ideographic space after the run is a space.
  const wideStarBody = article(await renderMarkdownHtml('::: stmt\n★☆☆\u3000全角空格后面也算难度。\n:::', {
    title: '全角空格',
    inlineFonts: false,
  }))
  ok('an ideographic space after the run separates the rating too',
    wideStarBody.includes('title="难度：易">★☆☆☆☆</span></span><div class="pdfdesk-box-body">\n<p>全角空格后面也算难度。</p>'),
    wideStarBody)
  // The rating is not an address: the addressed section keeps its four buttons
  // (badge before them, on the same label line), and the TOC lists the headings
  // and nothing else.
  const starActSource = [
    '# 习题',
    '',
    '## 1. 第一题',
    '',
    '::: stmt',
    '★★☆ 求 $x$。',
    ':::',
    '',
    '::: prf',
    '证明一。',
    ':::',
    '',
    '## 2. 第二题',
    '',
    '::: stmt',
    '★☆☆ 求 $y$。',
    ':::',
  ].join('\n')
  const starActHtml = await renderMarkdownHtml(starActSource, {
    title: '星标按钮',
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
    bridge: true,
    inlineFonts: false,
  })
  const starActBody = article(starActHtml)
  const starButtons = [...starActBody.matchAll(/<button type="button" class="pdfdesk-act"([^>]*)>/gu)].map(match => match[1])
  ok('a rating takes no part in the address: the same four buttons ride on the box',
    starButtons.length === 4
    && starButtons.every(attrs => attrs.includes('data-pdfdesk-address="thm-exr-1"'))
    && starActBody.includes('<summary class="pdfdesk-box-label">题干<span class="pdfdesk-stars" title="难度：中">★★★☆☆</span></summary><span class="pdfdesk-act-group"><button type="button" class="pdfdesk-act"'),
    starButtons.length)
  ok('the unaddressed section keeps its rating and gets no button',
    starActBody.slice(starActBody.indexOf('<h2 id="2-第二题"')).includes('title="难度：易"')
    && !starActBody.slice(starActBody.indexOf('<h2 id="2-第二题"')).includes('pdfdesk-act'))
  const tocOf = text => (/<details class="pdfdesk-toc">[\s\S]*?<\/details>/u.exec(text) ?? [''])[0]
  const plainStarSource = starActSource.replace(/★+☆*/gu, '')
  const plainStarBody = article(await renderMarkdownHtml(plainStarSource, {
    title: '星标按钮',
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
    bridge: true,
    inlineFonts: false,
  }))
  ok('a rating never reaches the TOC',
    tocOf(starActBody) !== '' && !tocOf(starActBody).includes('★')
    && tocOf(starActBody) === tocOf(plainStarBody),
    tocOf(starActBody))
  // The badge's rules: the label row is a flex line only where it holds a badge,
  // so the stars sit at that row's right end in an existing palette token — and
  // the star rules ship only into a page that draws one.
  const starStyle = starActHtml.slice(starActHtml.indexOf('<style>') + '<style>'.length, starActHtml.indexOf('</style>'))
  const starCssAt = starStyle.indexOf('/* Difficulty stars')
  const starCss = starCssAt < 0
    ? ''
    : starStyle.slice(starCssAt, starStyle.indexOf('}', starStyle.indexOf('@media print {', starCssAt)) + 1)
  ok('the badge is the label row\'s right end in the existing caption token',
    /\.pdfdesk-doc \.pdfdesk-box > \.pdfdesk-box-label:has\(> \.pdfdesk-stars\) \{ display: flex; align-items: baseline; \}/u.test(starCss)
    && /\.pdfdesk-doc \.pdfdesk-stars \{ margin-left: auto;[^}]*color:\s*var\(--note-caption\)/u.test(starCss)
    && /\.pdfdesk-doc \.pdfdesk-stars \{ margin-left: auto;[^}]*font-weight:\s*400/u.test(starCss),
    starCss)
  ok('the badge prints: the print block keeps it at the printed label edge',
    /@media print \{[\s\S]*\.pdfdesk-box-label:has\(> \.pdfdesk-stars\) \{ padding-right: 32px; \}/u.test(starCss)
    && !/display:\s*none/u.test(starCss),
    starCss)
  ok('the star rules add no hardcoded colour and no new palette token',
    starCss.split('\n').filter(line => line.includes('pdfdesk-stars'))
      .every(line => !/#[0-9a-f]{3,8}\b/iu.test(line))
    && !/--note-[a-z-]+:/u.test(starCss),
    starCss)
  // Zero change without a rating: the body is the byte-exact markup it had
  // before, and the document carries no star rule at all.
  const plainBoxHtml = await renderMarkdownHtml('::: stmt\n求两个正整数的最大公约数。\n:::', { title: '无星标', inlineFonts: false })
  ok('a box without a rating keeps the exact bytes it had and ships no star rule',
    !plainBoxHtml.includes('pdfdesk-stars')
    && article(plainBoxHtml) === '\n<div class="pdfdesk-box pdfdesk-box-stmt"><span class="pdfdesk-box-label">题干</span><div class="pdfdesk-box-body">\n<p>求两个正整数的最大公约数。</p>\n</div>\n</div>\n\n',
    article(plainBoxHtml))
  const middleStarsHtml = await renderMarkdownHtml('::: stmt\n若 ★ 表示某种运算。\n:::', { title: '中间', inlineFonts: false })
  ok('a document whose only stars are body text ships no star rule either',
    article(middleStarsHtml).includes('<p>若 ★ 表示某种运算。</p>')
    && !middleStarsHtml.includes('pdfdesk-stars'),
    article(middleStarsHtml))

  // ---- the box action button (拆解 / 检验) ------------------------------------
  // A `::: stmt` box has no address of its own: the address of the exercise
  // section (`## …`, from the sidecar) is the one it belongs to. Only an
  // addressed stmt box renders the button, and only in a document that ships
  // the bridge — the print page gets neither, so it never shows a dead control.
  // The address family decides what the button asks for: `thm-exr-…` is a
  // problem to break down, every other addressed card is an understanding check.
  const actSource = [
    '# 习题',
    '',
    '## 1. 第一题',
    '',
    '::: stmt',
    '求 $x$。',
    ':::',
    '',
    '::: prf',
    '证明一。',
    ':::',
    '',
    '## 2. 第二题',
    '',
    '::: stmt',
    '求 $y$。',
    ':::',
  ].join('\n')
  const actHtml = await renderMarkdownHtml(actSource, {
    title: '按钮',
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
    bridge: true,
  })
  const actBody = article(actHtml)
  const actButtons = actBody.match(/class="pdfdesk-act"/gu) ?? []
  ok('only the stmt box under the addressed exercise section gets the action buttons',
    actButtons.length === 4
    && actBody.includes('<details class="pdfdesk-box pdfdesk-box-stmt pdfdesk-box-fold" open><summary class="pdfdesk-box-label">题干</summary><span class="pdfdesk-act-group"><button type="button" class="pdfdesk-act"'),
    actButtons.length)
  // 2026-12-14 (片 C): the 题干 and the 证明 are folds on the HTML product page.
  // The 题干 starts open, the 证明 folded, and the buttons sit outside the
  // summary so pressing one never toggles the fold.
  ok('the 题干 box is an open fold whose summary holds the label',
    actBody.includes('<details class="pdfdesk-box pdfdesk-box-stmt pdfdesk-box-fold" open><summary class="pdfdesk-box-label">题干</summary>')
    && /<summary class="pdfdesk-box-label">题干<\/summary><span class="pdfdesk-act-group">/u.test(actBody)
    && actBody.includes('</div>\n</details>'))
  ok('the 证明 box is a closed fold with the same label row',
    actBody.includes('<details class="pdfdesk-box pdfdesk-box-proof pdfdesk-box-fold"><summary class="pdfdesk-box-label">证明</summary><div class="pdfdesk-box-body">')
    && !actBody.includes('<details class="pdfdesk-box pdfdesk-box-proof pdfdesk-box-fold" open>'))
  const noteAsideAct = await renderMarkdownHtml([
    '## 1. 题',
    '',
    '::: stmt',
    '题干。',
    ':::',
    '',
    '::: note',
    '说明。',
    ':::',
    '',
    '::: aside',
    '补注。',
    ':::',
  ].join('\n'), {
    title: '旁注',
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
    bridge: true,
    inlineFonts: false,
  })
  const noteAsideBody = article(noteAsideAct)
  ok('note / aside boxes stay plain divs on an actions page',
    noteAsideBody.includes('<div class="pdfdesk-box pdfdesk-box-remark"><span class="pdfdesk-box-label">说明</span><div class="pdfdesk-box-body">')
    && noteAsideBody.includes('<div class="pdfdesk-box pdfdesk-box-aside"><span class="pdfdesk-box-label">补注</span><div class="pdfdesk-box-body">')
    && noteAsideBody.includes('<details class="pdfdesk-box pdfdesk-box-stmt pdfdesk-box-fold" open>')
    && (noteAsideBody.match(/pdfdesk-box-fold/gu) ?? []).length === 1)
  const actButtonTags = [...actBody.matchAll(/<button type="button" class="pdfdesk-act"([^>]*)>([^<]*)<\/button>/gu)]
  ok('the three exercise buttons carry the three 拆解 actions, a short name and the long title',
    actButtonTags.length === 4
    && actButtonTags.slice(0, 3).every((match, index) => match[1].includes(`data-pdfdesk-action="${['scaffold-same', 'scaffold-steps', 'scaffold-auto'][index]}"`)
      && match[1].includes('data-pdfdesk-address="thm-exr-1"')
      && match[1].includes('title="拆解（')
      && match[1].includes('aria-label="拆解（'))
    && actButtonTags.map(match => match[2]).join('|') === '同逻辑|按逻辑|自动|看笔记',
    actButtonTags.map(match => match[0]))
  // N3: the same row ends with the way into the notes, so a reader who came for
  // the break-down can go read what the notebook says about this address.
  ok('the exercise row ends with 在笔记中查看 for the same address',
    actButtonTags[3] !== undefined
    && actButtonTags[3][1].includes('data-pdfdesk-action="open-note"')
    && actButtonTags[3][1].includes('data-pdfdesk-address="thm-exr-1"')
    && actButtonTags[3][1].includes('title="在笔记中查看"')
    && actButtonTags[3][1].includes('aria-label="在笔记中查看"')
    && !actButtonTags[3][1].includes('data-pdfdesk-block')
    && !actButtonTags[3][1].includes('<svg'),
    actButtonTags[3]?.[0])
  const actGroup = /<span class="pdfdesk-act-group">([\s\S]*?)<\/span>/u.exec(actBody)
  ok('the four buttons are text controls in one group, so no icon rides on them',
    actGroup !== null && !actGroup[1].includes('<svg') && !actBody.includes('<img'))
  const secondSection = actBody.slice(actBody.indexOf('<h2 id="2-第二题"'))
  ok('a stmt box with no address renders no button',
    secondSection.includes('pdfdesk-box-stmt') && !secondSection.includes('pdfdesk-act'),
    secondSection)
  ok('proof and the other box types never get the button',
    actBody.includes('pdfdesk-box-proof')
    && actBody.includes('<details class="pdfdesk-box pdfdesk-box-proof pdfdesk-box-fold"><summary class="pdfdesk-box-label">证明</summary><div class="pdfdesk-box-body">'))
  const addresslessFragment = await renderMarkdownFragment(actSource, {
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
  })
  ok('a fragment that asks for no actions keeps the plain box bytes',
    addresslessFragment.body.includes('<div class="pdfdesk-box pdfdesk-box-stmt"><span class="pdfdesk-box-label">题干</span><div class="pdfdesk-box-body">'))
  const noBridgeHtml = await renderMarkdownHtml(actSource, {
    title: '无桥',
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
  })
  ok('a document without the bridge (the print page) renders no button',
    !article(noBridgeHtml).includes('pdfdesk-act') && !noBridgeHtml.includes('pdfdesk:act')
    && !article(noBridgeHtml).includes('pdfdesk-box-fold')
    && article(noBridgeHtml).includes('<div class="pdfdesk-box pdfdesk-box-stmt"><span class="pdfdesk-box-label">题干</span><div class="pdfdesk-box-body">'))
  const printedAct = await printPageHtml('打印', actSource, {})
  ok('printPageHtml renders no action button and no fold',
    !article(printedAct).includes('pdfdesk-act') && !printedAct.includes('pdfdesk:act')
    && !article(printedAct).includes('pdfdesk-box-fold')
    && article(printedAct).includes('<div class="pdfdesk-box pdfdesk-box-stmt"><span class="pdfdesk-box-label">题干</span><div class="pdfdesk-box-body">'))
  // N3: an exercise page is a product, so every action it offers names itself.
  // The chat's 加载习题 row can only open the artifact the round came from when
  // the act carried that stem; a note page is not a product and carries none.
  ok('an artifact page without a page stem adds no data-pdfdesk-link',
    !actBody.includes('data-pdfdesk-link') && article(printedAct).length > 0
    && !article(printedAct).includes('data-pdfdesk-link'))
  const stemmedAct = await renderMarkdownHtml(actSource, {
    title: '带产物',
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
    bridge: true,
    pageStem: '习题 3.1 · 解答',
  })
  const stemmedBody = article(stemmedAct)
  const stemmedButtons = [...stemmedBody.matchAll(/<button type="button" class="pdfdesk-act"([^>]*)>/gu)].map(match => match[1])
  ok('every action button of an artifact page repeats its product stem',
    stemmedButtons.length === 4
    && stemmedButtons.every(attrs => attrs.includes('data-pdfdesk-link="习题 3.1 · 解答"'))
    && stemmedButtons.every(attrs => attrs.includes('data-pdfdesk-address="thm-exr-1"')),
    stemmedButtons)
  ok('the stem rides on the buttons of the addressed section only',
    stemmedBody.slice(stemmedBody.indexOf('<h2 id="2-第二题"')).includes('data-pdfdesk-link') === false)
  const badStemAct = await renderMarkdownHtml(actSource, {
    title: '坏产物',
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
    bridge: true,
    pageStem: '../../etc/passwd',
  })
  ok('a page stem with path punctuation is dropped, not escaped through',
    !article(badStemAct).includes('data-pdfdesk-link') && !article(badStemAct).includes('passwd'))
  const nestedAct = await renderMarkdownHtml([
    '## 1. 题',
    '',
    '::: stmt',
    '外壳',
    '::: stmt',
    '内层',
    ':::',
    ':::',
  ].join('\n'), { title: '嵌套', headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], bridge: true })
  ok('a stmt box nested inside another gets no second button',
    (nestedAct.match(/class="pdfdesk-act"/gu) ?? []).length === 4
    && (nestedAct.match(/class="pdfdesk-act-group"/gu) ?? []).length === 1,
    (nestedAct.match(/class="pdfdesk-act"/gu) ?? []).length)
  const subsectionAct = await renderMarkdownHtml([
    '## 1. 题',
    '',
    '### 小问',
    '',
    '::: stmt',
    '求 $z$。',
    ':::',
  ].join('\n'), { title: '小问', headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], bridge: true })
  ok('a ### subsection inside an addressed exercise keeps the ## address',
    (subsectionAct.match(/class="pdfdesk-act"/gu) ?? []).length === 4
    && subsectionAct.includes('data-pdfdesk-address="thm-exr-1"'))
  // 2026-12-13: the in-page actions are circles (the boss picked the 淡底圆
  // sample): 30px across, a 15px icon, a 6% text-colour wash and no border, and
  // the wash doubles on hover. The words of the 拆解 row keep a word's box.
  ok('the action CSS is a 30px circle with a 6% wash, no border and a 15px icon',
    /\.pdfdesk-doc \.pdfdesk-act \{ position: absolute; top: 9px; right: 12px; display: inline-flex;/u.test(styleText)
    && /align-items: center;\s*\n?\s*justify-content: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 50%;/u.test(styleText)
    && /background: color-mix\(in srgb, var\(--note-text\) 6%, transparent\)/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-act:hover \{ background: color-mix\(in srgb, var\(--note-text\) 12%, transparent\); \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-act:focus-visible \{ outline: 2px solid var\(--note-link\); outline-offset: 1px; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-act > svg \{ display: block; width: 15px; height: 15px; \}/u.test(styleText),
    styleText.split('\n').filter(line => line.includes('pdfdesk-act')).join('\n'))
  ok('the 拆解 group is one anchored row that centers its word buttons on the line',
    /\.pdfdesk-doc \.pdfdesk-act-group \{ position: absolute; top: 9px; right: 12px; display: inline-flex;/u.test(styleText)
    && /align-items: center; gap: 4px; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-act-group > \.pdfdesk-act \{[^}]*position: static; width: 44px; height: 22px; padding: 0 4px;[^}]*border-radius: 6px; font-size: 12px/u.test(styleText)
    // 2026-12-14: 208px is the group's own width (4 x 44 + 3 x 4 = 188), the
    // 12px right inset and an 8px breath, so the difficulty stars can never
    // slide under 同逻辑 — a flat 184px was 16px short.
    && /\.pdfdesk-doc \.pdfdesk-box:has\(> \.pdfdesk-act-group\) > \.pdfdesk-box-label \{ padding-right: 208px; \}/u.test(styleText))
  const actRuleLines = styleText.split('\n').filter(line => line.includes('pdfdesk-act'))
  ok('the action rules add no hardcoded colour',
    actRuleLines.length >= 4 && actRuleLines.every(line => !/#[0-9a-f]{3,8}\b/iu.test(line)),
    actRuleLines.filter(line => /#[0-9a-f]{3,8}\b/iu.test(line)))
  ok('print CSS hides the action buttons and the 拆解 group',
    printBlock !== null && /\.pdfdesk-doc \.pdfdesk-act \{ display: none; \}/u.test(printBlock.body)
    && /\.pdfdesk-doc \.pdfdesk-act-group \{ display: none; \}/u.test(printBlock.body))
  // A hidden button still left its reserve behind: on paper the title row has to
  // give the 34/60/86 back to the text. The reset repeats the reserve selectors
  // because a media query adds no specificity of its own.
  ok('the printed title row takes the action reserve back',
    printBlock !== null
    && /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-co-title,\n  \.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act\) > \.pdfdesk-co-title,\n  \.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act-group\) > \.pdfdesk-co-title,\n  \.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act-block\):has\(> \.pdfdesk-act-group\) > \.pdfdesk-co-title \{\n    padding-right: 8px; \}/u.test(printBlock.body))
  ok('the action button leaves the ::: parsing and the addr anchor as they were',
    actBody.includes('<a id="addr-thm-exr-1"></a>\n<h2 id="1-第一题" data-pdfdesk-address="thm-exr-1">')
    && (actBody.match(/class="pdfdesk-box /gu) ?? []).length === 3
    && !actBody.includes(':::'))

  // The 15px stroke icon every circle button carries, spelled out here so the
  // sample's paths are pinned (a redrawn or replaced icon fails this block).
  const actIcon = paths => '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
    + ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
    + paths + '</svg>'
  const WALK_ICON = actIcon('<path d="M4 6h10M4 12h7M4 18h10"/><path d="M17 4v7l3-2-3 5"/>')
  const CHECK_ICON = actIcon('<path d="M5 4h9l5 5v11H5z"/><path d="M14 4v5h5"/><path d="M9 14h6M9 17h4"/>')
  const HIDE_ICON = actIcon('<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/>'
    + '<circle cx="12" cy="12" r="2.6"/><path d="M4 20 20 4"/>')
  const SHOW_ICON = actIcon('<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/>'
    + '<circle cx="12" cy="12" r="2.6"/>')

  // ---- the action buttons on note cards ------------------------------------
  // A note page renders each 条目 as a `> [!类型]` callout (`.pdfdesk-co`) and
  // the projection owns its address. The skeleton row of a statement-like card
  // — 定理/定义/引理/推论/命题/公理/例子/习题 — carries two actions: the proof
  // worked out by example (`walk`) and exercises on it (`check`). A proof, a
  // 说明/答案 card and a card the projection left unaddressed carry neither.
  const noteActSource = [
    '# 笔记',
    '',
    '> [!定理] 定理 1.1',
    '> 定理内容。',
    '',
    '> [!证明] 定理 1.1',
    '> 证明内容。',
    '',
    '> [!例子] 例 1.2',
    '> 例子内容。',
    '',
    '> [!说明] 说明卡',
    '> 说明内容。',
    '',
    '> [!答案]- 习题 1.1',
    '> 答案内容。',
  ].join('\n')
  const noteActDescriptors = [
    { address: 'thm-thm-1.1', anchorId: true },
    { address: 'thm-thm-1.1', anchorId: false },
    { address: 'thm-eg-1.2', anchorId: true },
    { address: 's-remark', anchorId: true },
    { address: 'thm-exr-1.1', anchorId: true },
  ]
  const noteActHtml = await renderMarkdownHtml(noteActSource, {
    title: '笔记按钮',
    callouts: noteActDescriptors,
    bridge: true,
  })
  const noteActBody = article(noteActHtml)
  ok('an addressed theorem card gets 按例子的证明 + 生成习题 as circles right after its title',
    noteActBody.includes('<div class="pdfdesk-co pdfdesk-co--theorem" id="addr-thm-thm-1.1" data-pdfdesk-address="thm-thm-1.1">\n<p class="pdfdesk-co-title">定理 1.1</p>\n<span class="pdfdesk-act-group">'
      + '<button type="button" class="pdfdesk-act" data-pdfdesk-action="walk" data-pdfdesk-address="thm-thm-1.1" title="按例子的证明" aria-label="按例子的证明">' + WALK_ICON + '</button>'
      + '<button type="button" class="pdfdesk-act" data-pdfdesk-action="check" data-pdfdesk-address="thm-thm-1.1" title="生成习题" aria-label="生成习题">' + CHECK_ICON + '</button>'
      + '</span>'), noteActBody.slice(0, 600))
  ok('the two buttons are inline SVG icons reading currentColor, not words or images',
    (noteActBody.match(/class="pdfdesk-act"[^>]*><svg /gu) ?? []).length === 4
    && (noteActBody.match(/class="pdfdesk-act"[^>]*>[^<]+<\/button>/gu) ?? []).length === 0
    && (noteActBody.match(/stroke="currentColor"/gu) ?? []).length === 4
    && !noteActBody.includes('<img'))
  ok('an addressed example card gets the pair, a proof and a remark card do not',
    (noteActBody.match(/class="pdfdesk-act"/gu) ?? []).length === 4
    && (noteActBody.match(/class="pdfdesk-act-group"/gu) ?? []).length === 2
    && noteActBody.includes('<div class="pdfdesk-co pdfdesk-co--proof" data-pdfdesk-address="thm-thm-1.1">\n<p class="pdfdesk-co-title">证明：定理 1.1</p>')
    && noteActBody.includes('<div class="pdfdesk-co pdfdesk-co--remark" id="addr-s-remark" data-pdfdesk-address="s-remark">\n<p class="pdfdesk-co-title">说明卡</p>'))
  const unaddressedNoteHtml = await renderMarkdownHtml(noteActSource, {
    title: '无地址',
    callouts: noteActDescriptors.map(() => ({ address: '', anchorId: false })),
    bridge: true,
  })
  ok('a theorem card without an address gets no button',
    !article(unaddressedNoteHtml).includes('pdfdesk-act'))
  const noBridgeNote = await renderMarkdownHtml(noteActSource, { title: '无桥', callouts: noteActDescriptors })
  ok('a note document without the bridge renders no card button',
    !article(noBridgeNote).includes('pdfdesk-act') && !noBridgeNote.includes('pdfdesk:act'))
  ok('the fixed bridge looks for the card container as well as the box',
    bridgeScriptOf(noteActHtml).includes("'.pdfdesk-box, .pdfdesk-co'"))
  ok('the card reports its own padding to the buttons in its title row',
    /\.pdfdesk-doc \.pdfdesk-co \{[^}]*position: relative;[^}]*--co-pad-y: 12px; --co-pad-x: 8px; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co--example, \.pdfdesk-doc \.pdfdesk-co--proof,[^}]*--co-pad-y: 0px; --co-pad-x: 0px; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co--chapter \{[^}]*--co-pad-y: \.7em; --co-pad-x: 1em; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co--details \{ padding-top: \.5em; --co-pad-y: \.5em; \}/u.test(styleText))
  ok('a card\'s two circles sit inside its 24px title row, which clears 60px for them',
    /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-group,\n\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-block \{\n  top: calc\(var\(--co-pad-y\) \+ 1px\); right: calc\(var\(--co-pad-x\) \+ 4px\); \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-group > \.pdfdesk-act \{ width: 22px; height: 22px; padding: 0;[^}]*border-radius: 50%; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act-group\) > \.pdfdesk-co-title \{ padding-right: 60px; \}/u.test(styleText))
  // 2026-12-14 (T-108): a div card's title is a p, and the body-paragraph rule
  // gave it an 8px top margin; the absolute circles stayed on the padding line,
  // so they looked slightly higher than on an example (whose title is a
  // summary). The title row keeps no top margin, which puts every card's
  // circles on the same +1px line inside the title row.
  ok('the title row keeps no body-paragraph top margin, so the circles align with it',
    /\.pdfdesk-doc \.pdfdesk-co > p \{ margin: 8px 0; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-co-title \{ margin-top: 0; \}/u.test(styleText))
  ok('an invisible anchor callout paints nothing but keeps its box',
    /\.pdfdesk-doc \.pdfdesk-co--anchor \{[^}]*height: 0/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co--anchor > \* \{ display: none; \}/u.test(styleText))

  // ---- block-level pruning and linked exercise cards (N2b) -----------------
  // An entry renders one callout per block, and the descriptor names the block
  // it came from: a visible one gets its 隐藏 control, a hidden one is marked and
  // gets 恢复 instead. A linked exercise card is the control that opens its own
  // product, so the action sits on the card itself.
  const pruneSource = [
    '# 笔记',
    '',
    '> [!定理] 定理 2.1',
    '> 定理内容。',
    '',
    '> [!推导]- 定理 2.1',
    '> 推导内容。',
    '',
    '> [!解] 习题 3.1',
    '> 习题结果。',
  ].join('\n')
  const pruneDescriptors = [
    { address: 'thm-thm-2.1', anchorId: true, block: 'blk-1', hidden: false, link: '' },
    { address: 'thm-thm-2.1', anchorId: false, block: 'blk-2', hidden: true, link: '' },
    { address: 'thm-exr-3.1', anchorId: true, block: 'blk-3', hidden: false, link: '习题 3.1 · 解答' },
  ]
  const pruneHtml = await renderMarkdownHtml(pruneSource, {
    title: '块剪枝',
    callouts: pruneDescriptors,
    bridge: true,
  })
  const pruneBody = article(pruneHtml)
  ok('a visible block carries the 隐藏 control naming its own block',
    pruneBody.includes('<button type="button" class="pdfdesk-act pdfdesk-act-block"'
      + ' data-pdfdesk-action="hide-block" data-pdfdesk-address="thm-thm-2.1" data-pdfdesk-block="blk-1"'
      + ' title="隐藏这一块" aria-label="隐藏这一块">' + HIDE_ICON + '</button>'), pruneBody.slice(0, 700))
  ok('a hidden block keeps its content but is marked and offers 恢复',
    pruneBody.includes('推导内容。')
    && /<details class="pdfdesk-co pdfdesk-co--proof pdfdesk-co--details pdfdesk-hidden" data-pdfdesk-address="thm-thm-2\.1">/u.test(pruneBody)
    && pruneBody.includes('<button type="button" class="pdfdesk-act pdfdesk-act-block"'
      + ' data-pdfdesk-action="restore-block" data-pdfdesk-address="thm-thm-2.1" data-pdfdesk-block="blk-2"'
      + ' title="恢复这一块" aria-label="恢复这一块">' + SHOW_ICON + '</button>'), pruneBody.slice(0, 900))
  ok('the restore control is drawn even though the card is the hidden one',
    (pruneBody.match(/class="pdfdesk-act pdfdesk-act-block"/gu) ?? []).length === 3
    && !pruneBody.includes('pdfdesk-hidden" data-pdfdesk-address="thm-thm-2.1">\n<p class="pdfdesk-co-title">定理 2.1'),
    (pruneBody.match(/class="pdfdesk-act pdfdesk-act-block"/gu) ?? []).length)
  ok('a linked exercise card is the control that opens its product',
    pruneBody.includes('<div class="pdfdesk-co pdfdesk-co--solution" id="addr-thm-exr-3.1"'
      + ' data-pdfdesk-address="thm-exr-3.1" data-pdfdesk-action="open-exercise"'
      + ' data-pdfdesk-link="习题 3.1 · 解答">'), pruneBody.slice(pruneBody.indexOf('习题')))
  ok('the hide/restore CSS keeps one row end and makes room for the pair',
    /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-block \{ width: 22px; height: 22px; padding: 0; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act-block\) > \.pdfdesk-act-group \{\n  right: calc\(var\(--co-pad-x\) \+ 30px\); \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act-block\):has\(> \.pdfdesk-act-group\) > \.pdfdesk-co-title \{\n  padding-right: 86px; \}/u.test(styleText))
  // The three reserves are one sum read from the row's right end, and the row's
  // height is the circle plus its air: the numbers must agree with each other,
  // not just with the comment next to them.
  const cardPad = /\.pdfdesk-doc \.pdfdesk-co \{[^}]*--co-pad-y: (\d+)px; --co-pad-x: (\d+)px; \}/u.exec(styleText)
  const actInset = /top: calc\(var\(--co-pad-y\) \+ (\d+)px\); right: calc\(var\(--co-pad-x\) \+ (\d+)px\)/u.exec(styleText)
  const circleSize = /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-group > \.pdfdesk-act \{ width: (\d+)px; height: (\d+)px/u.exec(styleText)
  const rowMin = /\.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act\) > \.pdfdesk-co-title \{ min-height: (\d+)px; \}/u.exec(styleText)
  const reserveOne = /\.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act\) > \.pdfdesk-co-title \{ padding-right: (\d+)px; \}/u.exec(styleText)
  const reservePair = /\.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act-group\) > \.pdfdesk-co-title \{ padding-right: (\d+)px; \}/u.exec(styleText)
  const reserveBoth = /:has\(> \.pdfdesk-act-block\):has\(> \.pdfdesk-act-group\) > \.pdfdesk-co-title \{\n  padding-right: (\d+)px; \}/u.exec(styleText)
  const px = (match, index = 1) => Number(match?.[index] ?? NaN)
  const padY = px(cardPad)
  const padX = px(cardPad, 2)
  const insetY = px(actInset)
  const insetX = px(actInset, 2)
  const circle = px(circleSize)
  const row = px(rowMin)
  ok('the circle fits the row, and every title reserve is the same gaps read from its end',
    padY === 12 && padX === 8 && insetY === 1 && insetX === 4 && circle === 22 && row === 24
    && insetY + circle + insetY === row
    && px(reserveOne) === insetX + circle + 8
    && px(reservePair) === insetX + circle * 2 + 4 + 8
    && px(reserveBoth) === insetX + circle * 2 + 4 + insetX + circle + 8,
    JSON.stringify({ padY, padX, insetY, insetX, circle, row, reserves: [px(reserveOne), px(reservePair), px(reserveBoth)] }))
  ok('a hidden block reads as hidden: dashed title bar and a quiet body, live control',
    /\.pdfdesk-doc \.pdfdesk-co\.pdfdesk-hidden > \.pdfdesk-co-title \{ border-left-style: dashed; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co\.pdfdesk-hidden > :not\(\.pdfdesk-act\):not\(\.pdfdesk-act-group\) \{ opacity: \.55; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co\[data-pdfdesk-link\] \{ cursor: pointer; \}/u.test(styleText))
  const badPrune = await renderMarkdownFragment('> [!推导]- 甲\n> 一', {
    actions: true,
    callouts: [{ address: 's-1', anchorId: true, block: 'blk-1" onmouseover="x', hidden: true, link: '../../etc' }],
  })
  ok('a block id or stem outside the accepted shape draws no control and no injection',
    !badPrune.body.includes('pdfdesk-act') && !badPrune.body.includes('onmouseover')
    && !badPrune.body.includes('data-pdfdesk-link') && !badPrune.body.includes('pdfdesk-hidden'),
    badPrune.body)
  const noBridgePrune = await renderMarkdownHtml(pruneSource, { title: '无桥块', callouts: pruneDescriptors })
  ok('a page without the bridge marks a hidden block but draws no dead control',
    !article(noBridgePrune).includes('pdfdesk-act')
    && article(noBridgePrune).includes('pdfdesk-hidden')
    && !article(noBridgePrune).includes('data-pdfdesk-link'))
  const printedPrune = await printPageHtml('打印块', pruneSource, {})
  ok('the print page knows nothing of blocks or links',
    !article(printedPrune).includes('pdfdesk-act') && !article(printedPrune).includes('pdfdesk-hidden')
    && !article(printedPrune).includes('data-pdfdesk-link') && !article(printedPrune).includes('data-pdfdesk-block')
    && !printedPrune.includes('pdfdesk:act'))

  // ---- the example run (2026-12-14, 片 I) -----------------------------------
  // Consecutive example 条目 are one visual card: the projection marks the run,
  // and the renderer turns the mark into a frame class per position plus one
  // 全部隐藏 / 全部恢复 circle on the first card. Every card outside a run keeps
  // its exact old markup.
  const runSource = [
    '# 笔记',
    '',
    '> [!例子] 例 1.1 甲',
    '> 怎么用甲。',
    '',
    '> [!例子] 例 1.2 乙',
    '> 怎么用乙。',
    '',
    '> [!例子] 例 1.3 丙',
    '> 怎么用丙。',
  ].join('\n')
  const runBlocks = ['blk-1', 'blk-2', 'blk-3']
  /** One descriptor of the run; every card names the whole run's blocks. */
  function runDescriptor(index, position, hidden = false) {
    return {
      address: `thm-ex-1.${index + 1}`,
      anchorId: true,
      block: `blk-${index + 1}`,
      hidden: false,
      link: '',
      exampleGroup: { blocks: runBlocks, hidden },
      exampleGroupPos: position,
    }
  }
  const runDescriptors = [runDescriptor(0, 'first'), runDescriptor(1, 'mid'), runDescriptor(2, 'last')]
  const runFragment = await renderMarkdownFragment(runSource, { actions: true, callouts: runDescriptors })
  const runBody = runFragment.body
  const groupButton = '<button type="button" class="pdfdesk-act"'
    + ' data-pdfdesk-action="hide-example-group" data-pdfdesk-address="thm-ex-1.1"'
    + ' data-pdfdesk-blocks="blk-1,blk-2,blk-3" title="全部隐藏" aria-label="全部隐藏">' + HIDE_ICON + '</button>'
  ok('the first card of an example run carries 全部隐藏 right after its title',
    runBody.includes('<p class="pdfdesk-co-title">例 1.1 甲</p>\n'
      + '<span class="pdfdesk-act-group pdfdesk-example-group-act">' + groupButton + '</span>'), runBody.slice(0, 900))
  ok('the run\'s cards name their position, one class per card',
    /class="pdfdesk-co pdfdesk-co--example pdfdesk-example-group pdfdesk-example-group--first"/u.test(runBody)
    && /class="pdfdesk-co pdfdesk-co--example pdfdesk-example-group pdfdesk-example-group--mid"/u.test(runBody)
    && /class="pdfdesk-co pdfdesk-co--example pdfdesk-example-group pdfdesk-example-group--last"/u.test(runBody),
    runBody.slice(0, 900))
  ok('only the first card draws the run control and every card keeps its own actions',
    (runBody.match(/data-pdfdesk-action="hide-example-group"/gu) ?? []).length === 1
    && (runBody.match(/data-pdfdesk-action="walk"/gu) ?? []).length === 3
    && (runBody.match(/class="pdfdesk-act pdfdesk-act-block"/gu) ?? []).length === 3, runBody)
  ok('the run control sits after the title and before the card body',
    runBody.indexOf('data-pdfdesk-action="hide-example-group"') > runBody.indexOf('</p>')
    && runBody.indexOf('data-pdfdesk-action="hide-example-group"') < runBody.indexOf('怎么用甲。'))

  const hiddenRun = await renderMarkdownFragment(runSource, {
    actions: true,
    callouts: runDescriptors.map(item => ({ ...item, exampleGroup: { blocks: runBlocks, hidden: true } })),
  })
  const restoreButton = '<button type="button" class="pdfdesk-act"'
    + ' data-pdfdesk-action="restore-example-group" data-pdfdesk-address="thm-ex-1.1"'
    + ' data-pdfdesk-blocks="blk-1,blk-2,blk-3" title="全部恢复" aria-label="全部恢复">' + SHOW_ICON + '</button>'
  ok('a fully hidden run draws 全部恢复 instead, with the open eye',
    hiddenRun.body.includes(restoreButton) && !hiddenRun.body.includes('data-pdfdesk-action="hide-example-group"'),
    hiddenRun.body.slice(0, 900))

  // A card the projection did not mark keeps the exact markup it always had.
  const plainDescriptors = runDescriptors.map(item => ({
    address: item.address, anchorId: item.anchorId, block: item.block, hidden: item.hidden, link: item.link,
  }))
  const plainRun = await renderMarkdownFragment(runSource, { actions: true, callouts: plainDescriptors })
  ok('a card outside an example run keeps its exact old markup',
    plainRun.body.includes('<div class="pdfdesk-co pdfdesk-co--example" id="addr-thm-ex-1.1"'
      + ' data-pdfdesk-address="thm-ex-1.1">\n<p class="pdfdesk-co-title">例 1.1 甲</p>\n<span class="pdfdesk-act-group">')
    && !plainRun.body.includes('pdfdesk-example-group'), plainRun.body.slice(0, 900))
  ok('without the bridge the run draws no group control at all',
    !(await renderMarkdownFragment(runSource, { callouts: runDescriptors })).body.includes('pdfdesk-act'))

  // The page validates the list it was given: the route would refuse an id the
  // block control already refuses, and one press can carry at most fifty.
  const cleanedGroup = await renderMarkdownFragment('> [!例子] 例 1.1\n> 甲', {
    actions: true,
    callouts: [{
      address: 'thm-ex-1.1',
      anchorId: true,
      block: 'blk-1',
      exampleGroup: { blocks: ['blk-1', 'blk-1', 'blk-1" onmouseover="x'], hidden: false },
      exampleGroupPos: 'first',
    }],
  })
  ok('a group list is de-duplicated and every id outside the block shape is dropped',
    cleanedGroup.body.includes('data-pdfdesk-blocks="blk-1"')
    && !cleanedGroup.body.includes('onmouseover'), cleanedGroup.body)
  const emptyGroup = await renderMarkdownFragment('> [!例子] 例 1.1\n> 甲', {
    actions: true,
    callouts: [{
      address: 'thm-ex-1.1',
      anchorId: true,
      block: 'blk-1',
      exampleGroup: { blocks: [], hidden: false },
      exampleGroupPos: 'first',
    }],
  })
  ok('a group that names no block draws no class and no dead control',
    !emptyGroup.body.includes('pdfdesk-example-group') && !emptyGroup.body.includes('hide-example-group'), emptyGroup.body)
  const hugeGroup = await renderMarkdownFragment('> [!例子] 例 1.1\n> 甲', {
    actions: true,
    callouts: [{
      address: 'thm-ex-1.1',
      anchorId: true,
      block: 'blk-1',
      exampleGroup: { blocks: Array.from({ length: 51 }, (_, index) => `blk-${index + 1}`), hidden: false },
      exampleGroupPos: 'first',
    }],
  })
  ok('a group past the one-request ceiling is dropped, never half-drawn',
    !hugeGroup.body.includes('pdfdesk-example-group') && !hugeGroup.body.includes('hide-example-group'), hugeGroup.body)

  // The stylesheet: one frame for the run, the first card's top corners, the
  // last card's bottom corners, and the run control's own seat in the row.
  ok('the note page closes the gap and the corners between a run\'s cards',
    /\.pdfdesk-note \.pdfdesk-co\.pdfdesk-example-group--mid,\n\.pdfdesk-note \.pdfdesk-co\.pdfdesk-example-group--last \{\n  margin-top: 0; \}/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co\.pdfdesk-example-group--first,\n\.pdfdesk-note \.pdfdesk-co\.pdfdesk-example-group--mid,\n\.pdfdesk-note \.pdfdesk-co\.pdfdesk-example-group--last \{[^}]*border-width: 0 1px 0 4px;[^}]*border-radius: 0;/u.test(styleText),
    styleText.match(/\.pdfdesk-note \.pdfdesk-co\.pdfdesk-example-group[^}]*\}/gu))
  ok('the first card keeps the top edge and its corners, the last the bottom ones',
    /\.pdfdesk-note \.pdfdesk-co\.pdfdesk-example-group--first \{\n  border-top-width: 1px;\n  border-top-left-radius: 8px; border-top-right-radius: 8px; \}/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co\.pdfdesk-example-group--last \{\n  border-bottom-width: 1px;\n  border-bottom-left-radius: 8px; border-bottom-right-radius: 8px; \}/u.test(styleText))
  ok('the run control takes a seat of its own, left of the entry\'s circles',
    /\.pdfdesk-note \.pdfdesk-co:has\(> \.pdfdesk-act-group:not\(\.pdfdesk-example-group-act\)\) > \.pdfdesk-act-group\.pdfdesk-example-group-act \{\n  right: calc\(var\(--co-pad-x\) \+ 56px\); \}/u.test(styleText)
    // 2026-12-14 (片 II): the 82px seat belongs to a card that carries BOTH the
    // pair and the eye, so its selector has to name the pair as well — at 0,6,0
    // the pair-alone rule above won the cascade and the run's circle landed on
    // the pair (30..78px) instead of beside it.
    && /\.pdfdesk-note \.pdfdesk-co:has\(> \.pdfdesk-act-block\):has\(> \.pdfdesk-act-group:not\(\.pdfdesk-example-group-act\)\) > \.pdfdesk-act-group\.pdfdesk-example-group-act \{\n  right: calc\(var\(--co-pad-x\) \+ 82px\); \}/u.test(styleText)
    && !/\.pdfdesk-note \.pdfdesk-co:has\(> \.pdfdesk-act-block\) > \.pdfdesk-act-group\.pdfdesk-example-group-act/u.test(styleText))
  ok('the first card\'s title reserves the run control\'s width',
    /\.pdfdesk-note \.pdfdesk-co:has\(> \.pdfdesk-example-group-act\) > \.pdfdesk-co-title \{\n  padding-right: 86px; \}/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co:has\(> \.pdfdesk-example-group-act\):has\(> \.pdfdesk-act-block\) > \.pdfdesk-co-title \{\n  padding-right: 112px; \}/u.test(styleText))

  // ---- 重载 is a 22px icon circle (2026-12-15) ------------------------------
  // The note card's 重载 control was a word pill; it is now the same 22px circle
  // as every other card action, wearing the ring arrow and carrying the whole
  // sentence in title/aria-label. The title row reserves exactly as many
  // circles as it draws: walk + check + companions + reload + the block eye,
  // plus an unfolded example run's own eye (8 + 26 x N from the row's end).
  const RELOAD_TITLE = '重载这张卡（只重生成这一卡的导读内容，不重跑整节）'
  const RELOAD_ICON = actIcon('<path d="M20 12a8 8 0 1 1-3.4-6.6"/><path d="M20 4v5h-5"/>')
  const reloadMarkup = address => '<button type="button" class="pdfdesk-act pdfdesk-act-reload"'
    + ` data-pdfdesk-action="reload-card" data-pdfdesk-address="${address}"`
    + ` title="${RELOAD_TITLE}" aria-label="${RELOAD_TITLE}">${RELOAD_ICON}</button>`
  const reloadOne = await renderMarkdownFragment('> [!定理] 定理 1.1\n> 正文', {
    actions: true,
    callouts: [{ address: 'thm-thm-1.1', anchorId: true, block: 'blk-1', hidden: false, link: '' }],
  })
  ok('重载 is the third 22px icon circle of a guide row: ring SVG, no word, full title/aria-label',
    reloadOne.body.includes('<span class="pdfdesk-act-group">'
      + '<button type="button" class="pdfdesk-act" data-pdfdesk-action="walk" data-pdfdesk-address="thm-thm-1.1" title="按例子的证明" aria-label="按例子的证明">' + WALK_ICON + '</button>'
      + '<button type="button" class="pdfdesk-act" data-pdfdesk-action="check" data-pdfdesk-address="thm-thm-1.1" title="生成习题" aria-label="生成习题">' + CHECK_ICON + '</button>'
      + reloadMarkup('thm-thm-1.1')
      + '</span>')
    && !reloadOne.body.includes('>重载</button>')
    && reloadOne.body.includes('class="pdfdesk-act pdfdesk-act-block"'),
    reloadOne.body.slice(0, 1000))
  const reloadNoBlock = await renderMarkdownFragment('> [!定理] 定理 1.1\n> 正文', {
    actions: true,
    callouts: [{ address: 'thm-thm-1.1', anchorId: true, block: '', hidden: false, link: '' }],
  })
  ok('a row without a single guide-card block id draws no reload circle',
    reloadNoBlock.body.includes('data-pdfdesk-action="walk"') && !reloadNoBlock.body.includes('reload-card'))
  const reloadNoBridge = await renderMarkdownFragment('> [!定理] 定理 1.1\n> 正文', {
    callouts: [{ address: 'thm-thm-1.1', anchorId: true, block: 'blk-1', hidden: false, link: '' }],
  })
  ok('a page without the bridge (print) draws no reload circle',
    !reloadNoBridge.body.includes('reload-card') && !reloadNoBridge.body.includes(RELOAD_ICON))
  const LOGIC_ACTION = { action: 'ext-demo-logic', label: '逻辑图', title: '生成逻辑图', icon: 'logic' }
  const SECOND_ACTION = { action: 'ext-demo-two', label: '第二张', title: '第二张逻辑图', icon: 'logic' }
  const groupButtonsOf = body => {
    const group = /<span class="pdfdesk-act-group">([\s\S]*?)<\/span>/u.exec(body)?.[1] ?? ''
    return { group, count: (group.match(/<button\b/gu) ?? []).length }
  }
  const reloadWithOne = await renderMarkdownFragment('> [!定理] 定理 1.1\n> 正文', {
    actions: true, entryActions: [LOGIC_ACTION],
    callouts: [{ address: 'thm-thm-1.1', anchorId: true, block: 'blk-1', hidden: false, link: '' }],
  })
  const oneGroup = groupButtonsOf(reloadWithOne.body)
  ok('a companion action adds a fourth circle before the reload circle, which keeps the last seat',
    oneGroup.count === 4
    && oneGroup.group.indexOf('data-pdfdesk-action="check"') < oneGroup.group.indexOf('data-pdfdesk-action="ext-demo-logic"')
    && oneGroup.group.indexOf('data-pdfdesk-action="ext-demo-logic"') < oneGroup.group.indexOf('data-pdfdesk-action="reload-card"')
    && oneGroup.group.endsWith(reloadMarkup('thm-thm-1.1')),
    oneGroup.group)
  const reloadWithTwo = await renderMarkdownFragment('> [!定理] 定理 1.1\n> 正文', {
    actions: true, entryActions: [LOGIC_ACTION, SECOND_ACTION],
    callouts: [{ address: 'thm-thm-1.1', anchorId: true, block: 'blk-1', hidden: false, link: '' }],
  })
  const twoGroup = groupButtonsOf(reloadWithTwo.body)
  ok('two companion actions make five circles, with reload still the last one',
    twoGroup.count === 5
    && twoGroup.group.indexOf('data-pdfdesk-action="ext-demo-two"') < twoGroup.group.indexOf('data-pdfdesk-action="reload-card"')
    && twoGroup.group.endsWith(reloadMarkup('thm-thm-1.1')),
    twoGroup.group)
  ok('the unfolded run\'s first card now draws the run eye, its 3 entry circles (with reload) and its block eye',
    runBody.slice(0, runBody.indexOf('怎么用甲。')).includes('class="pdfdesk-act-group pdfdesk-example-group-act"')
    && runBody.includes(reloadMarkup('thm-ex-1.1'))
    && (runBody.slice(0, runBody.indexOf('怎么用甲。')).match(/data-pdfdesk-action=/gu) ?? []).length === 5,
    runBody.slice(0, runBody.indexOf('怎么用甲。')))

  // The reserve is read from the title's right end and must agree with the
  // circles actually drawn: 4px inset + N x 22px + (N - 1) x 4px + 8px breath
  // = 8 + 26 x N. The old pill's 128..236px reserves are gone with its width.
  const reserveOf = selector => {
    const at = styleText.indexOf(`${selector} {`)
    if (at < 0) return NaN
    const close = styleText.indexOf('}', at)
    return Number(/padding-right: (\d+)px;/u.exec(styleText.slice(at, close))?.[1] ?? NaN)
  }
  const seatOf = selector => {
    const at = styleText.indexOf(`${selector} {`)
    if (at < 0) return NaN
    const close = styleText.indexOf('}', at)
    return Number(/right: calc\(var\(--co-pad-x\) \+ (\d+)px\);/u.exec(styleText.slice(at, close))?.[1] ?? NaN)
  }
  const plainReserveSelector = (n, eye) => `.pdfdesk-doc .pdfdesk-co${eye ? ':has(> .pdfdesk-act-block)' : ''}`
    + `:has(> .pdfdesk-act-group > .pdfdesk-act:nth-child(${n})) > .pdfdesk-co-title`
  const runReserveSelector = (n, eye) => `.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act)${eye ? ':has(> .pdfdesk-act-block)' : ''}`
    + `:has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(${n})) > .pdfdesk-co-title`
  const runSeatSelector = (n, eye) => `.pdfdesk-note .pdfdesk-co${eye ? ':has(> .pdfdesk-act-block)' : ''}`
    + `:has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act) > .pdfdesk-act:nth-child(${n})) > .pdfdesk-act-group.pdfdesk-example-group-act`
  const reserveRows = []
  const seatRows = []
  for (const n of [3, 4, 5, 6]) {
    for (const eye of [false, true]) {
      reserveRows.push({ name: `${n} circles${eye ? ' + eye' : ''}`, selector: plainReserveSelector(n, eye), want: 8 + 26 * (n + (eye ? 1 : 0)) })
      reserveRows.push({ name: `run eye + ${n} circles${eye ? ' + eye' : ''}`, selector: runReserveSelector(n, eye), want: 8 + 26 * (n + 1 + (eye ? 1 : 0)) })
      seatRows.push({ name: `run eye seat, ${n} circles${eye ? ' + eye' : ''}`, selector: runSeatSelector(n, eye), want: 26 * n + 4 + (eye ? 26 : 0) })
    }
  }
  ok('the title reserve is exact for 3–6 circles, with and without the block eye or a run eye (8 + 26 x N)',
    reserveRows.every(row => reserveOf(row.selector) === row.want),
    reserveRows.filter(row => reserveOf(row.selector) !== row.want).map(row => ({ ...row, got: reserveOf(row.selector) })))
  ok('the two-circle reserves stay untouched at 60px (86px with the eye) and the run\'s at 86px / 112px',
    reserveOf('.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group) > .pdfdesk-co-title') === 60
    && reserveOf('.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group) > .pdfdesk-co-title') === 86
    && reserveOf('.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act) > .pdfdesk-co-title') === 86
    && reserveOf('.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-example-group-act):has(> .pdfdesk-act-block) > .pdfdesk-co-title') === 112)
  ok('the run eye sits 26px further left per extra entry circle and never lands on one',
    seatOf('.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act)) > .pdfdesk-act-group.pdfdesk-example-group-act') === 56
    && seatOf('.pdfdesk-note .pdfdesk-co:has(> .pdfdesk-act-block):has(> .pdfdesk-act-group:not(.pdfdesk-example-group-act)) > .pdfdesk-act-group.pdfdesk-example-group-act') === 82
    && seatRows.every(row => seatOf(row.selector) === row.want),
    seatRows.filter(row => seatOf(row.selector) !== row.want).map(row => ({ ...row, got: seatOf(row.selector) })))
  ok('the 重载 word-pill sizing and its reload-only nth-child reserves are gone',
    !styleText.includes('min-width: 54px')
    && !styleText.includes('.pdfdesk-act-reload:nth-child(')
    && !/\.pdfdesk-act-reload[^{}]*\{[^{}]*(?:width: auto|font-size: 11px|line-height: 22px|white-space: nowrap)/u.test(styleText),
    styleText.split('\n').filter(line => line.includes('pdfdesk-act-reload')).join('\n'))
  ok('a busy 重载 icon turns in place, and prefers-reduced-motion stops the turn',
    /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-group > \.pdfdesk-act\.pdfdesk-act-reload\[data-pdfdesk-busy="true"\] > svg \{\n  animation: pdfdesk-reload-turn \.9s linear infinite; transform-origin: center; \}/u.test(styleText)
    && styleText.includes('@keyframes pdfdesk-reload-turn { to { transform: rotate(360deg); } }')
    && /@media \(prefers-reduced-motion: reduce\) \{\n  \.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-group > \.pdfdesk-act\.pdfdesk-act-reload\[data-pdfdesk-busy="true"\] > svg \{\n    animation: none; \}\n\}/u.test(styleText))
  ok('paper gives the whole title reserve back even with extra circles and the reload icon',
    printBlock !== null
    && printBlock.body.includes('.pdfdesk-doc .pdfdesk-co:has(> .pdfdesk-act-group > .pdfdesk-act-reload) > .pdfdesk-co-title')
    && /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-co-title \{ padding-right: 8px !important; \}/u.test(printBlock.body))

  // ---- one bigger card for a folded run (2026-12-14, 片 II) ------------------
  // A folded example (`[!例子]-`) is a `<details>`, so the run can no longer
  // carry the whole-run eye: hiding the cards would take away the rows the
  // reader just folded. The first card instead opens with a head row — the
  // projection's 「例 1–3 · 第 1–2 页」 and one 全部收起 / 全部展开 pill — and every
  // card of the run names the run in `data-pdfdesk-run`, which is how that one
  // press reaches all of them. Every card keeps its own eye and its own fold.
  const foldedSource = [
    '# 笔记',
    '',
    '> [!例子]- 例 1.1 甲',
    '> 怎么用甲。',
    '',
    '> [!例子]- 例 1.2 乙',
    '> 怎么用乙。',
    '',
    '> [!例子]- 例 1.3 丙',
    '> 怎么用丙。',
  ].join('\n')
  const runLabel = '例 1–3 · 第 1–2 页'
  /** A key the page must refuse: it would break out of the attribute selector. */
  const badRunKey = 'blk-1" onmouseover="x'
  /** One folded-run descriptor; `group` overrides the run's name or label. */
  function foldedDescriptor(index, position, group = {}) {
    return {
      address: `thm-ex-1.${index + 1}`,
      anchorId: true,
      block: `blk-${index + 1}`,
      hidden: false,
      link: '',
      exampleGroup: { blocks: runBlocks, hidden: false, label: runLabel, key: 'blk-1', ...group },
      exampleGroupPos: position,
    }
  }
  const foldedRun = await renderMarkdownFragment(foldedSource, {
    actions: true,
    callouts: [foldedDescriptor(0, 'first'), foldedDescriptor(1, 'mid'), foldedDescriptor(2, 'last')],
  })
  const headToggle = '<button type="button" class="pdfdesk-act pdfdesk-example-group-toggle"'
    + ' data-pdfdesk-action="toggle-example-group" data-pdfdesk-run="blk-1"'
    + ' title="全部展开" aria-label="全部展开">全部展开</button>'
  const headCaption = '<div class="pdfdesk-co-grouphead">'
    + `<span class="pdfdesk-co-grouphead-label">${runLabel}</span></div>`
  // 2026-12-14 (T-103): the caption is the first card's line under its title,
  // and the one control rides **inside** the title row — a summary is always
  // drawn first by Chromium, so a pill in the caption row would only ever show
  // under the title and over the card's circles.
  ok('a folded run opens with its caption under the title and its pill in the title row',
    foldedRun.body.includes('data-pdfdesk-run="blk-1">\n' + headCaption
      + '\n<summary class="pdfdesk-co-title"><span class="pdfdesk-co-title-text">例 1.1 甲</span>'
      + headToggle + '</summary>'),
    foldedRun.body.slice(0, 1200))
  ok('the pill names the run every card of it carries',
    (foldedRun.body.match(/data-pdfdesk-action="toggle-example-group"/gu) ?? []).length === 1
    && (foldedRun.body.match(/data-pdfdesk-run="blk-1"/gu) ?? []).length === 4,
    (foldedRun.body.match(/data-pdfdesk-run="blk-1"/gu) ?? []).length)
  ok('a folded run draws no whole-run eye: the pill took its seat',
    !foldedRun.body.includes('hide-example-group') && !foldedRun.body.includes('restore-example-group')
    && !foldedRun.body.includes('pdfdesk-example-group-act'), foldedRun.body.slice(0, 1200))
  ok('every card of the run keeps its own eye and its own two circles',
    (foldedRun.body.match(/class="pdfdesk-act pdfdesk-act-block"/gu) ?? []).length === 3
    && (foldedRun.body.match(/data-pdfdesk-action="walk"/gu) ?? []).length === 3
    && (foldedRun.body.match(/data-pdfdesk-action="check"/gu) ?? []).length === 3, foldedRun.body)
  ok('the caption and the pill are drawn once, on the first card only',
    (foldedRun.body.match(/class="pdfdesk-co-grouphead"/gu) ?? []).length === 1
    && foldedRun.body.indexOf('pdfdesk-example-group--mid') > foldedRun.body.indexOf('pdfdesk-co-grouphead'))

  // The projection owns the words and the key; the page drops what it cannot
  // carry instead of drawing a caption or a pill that would reach nothing.
  const noLabelRun = await renderMarkdownFragment(foldedSource, {
    actions: true,
    callouts: [foldedDescriptor(0, 'first', { label: '' }), foldedDescriptor(1, 'mid', { label: '' }),
      foldedDescriptor(2, 'last', { label: '' })],
  })
  ok('a run the projection named no label for draws no caption and no pill',
    !noLabelRun.body.includes('pdfdesk-co-grouphead') && !noLabelRun.body.includes('toggle-example-group'),
    noLabelRun.body.slice(0, 900))
  const longLabelRun = await renderMarkdownFragment(foldedSource, {
    actions: true,
    callouts: [foldedDescriptor(0, 'first', { label: `例 ${'1'.repeat(80)} · 第 1 页` }), foldedDescriptor(1, 'mid'), foldedDescriptor(2, 'last')],
  })
  ok('a label past the one-line ceiling draws no caption and no pill',
    !longLabelRun.body.includes('pdfdesk-co-grouphead'), longLabelRun.body.slice(0, 900))
  const badKeyRun = await renderMarkdownFragment(foldedSource, {
    actions: true,
    callouts: [foldedDescriptor(0, 'first', { key: badRunKey }), foldedDescriptor(1, 'mid', { key: badRunKey }),
      foldedDescriptor(2, 'last', { key: badRunKey })],
  })
  ok('a run key outside the accepted shape draws no caption, no pill and no run attribute',
    !badKeyRun.body.includes('pdfdesk-co-grouphead') && !badKeyRun.body.includes('data-pdfdesk-run')
    && !badKeyRun.body.includes('onmouseover'), badKeyRun.body.slice(0, 900))
  const wrappedLabelRun = await renderMarkdownFragment(foldedSource, {
    actions: true,
    callouts: [foldedDescriptor(0, 'first', { label: '例 1–3\n·  第 1–2 页' }), foldedDescriptor(1, 'mid'), foldedDescriptor(2, 'last')],
  })
  ok('a label\'s line breaks and runs of space become one space',
    wrappedLabelRun.body.includes('<span class="pdfdesk-co-grouphead-label">例 1–3 · 第 1–2 页</span>'),
    wrappedLabelRun.body.slice(0, 900))
  const plainFoldedRun = await renderMarkdownFragment(foldedSource, {
    callouts: [foldedDescriptor(0, 'first'), foldedDescriptor(1, 'mid'), foldedDescriptor(2, 'last')],
  })
  ok('without the bridge a folded run draws no caption and no run attribute',
    !plainFoldedRun.body.includes('pdfdesk-co-grouphead')
    && !plainFoldedRun.body.includes('data-pdfdesk-run'), plainFoldedRun.body.slice(0, 900))
  // A card that does not fold has no `<details>` to open, so its run keeps the
  // eye it always had instead of a head whose press could fold nothing.
  const unfoldedHeadRun = await renderMarkdownFragment([
    '# 笔记',
    '',
    '> [!例子] 例 1.1 甲',
    '> 怎么用甲。',
  ].join('\n'), { actions: true, callouts: [foldedDescriptor(0, 'first')] })
  ok('a run whose cards do not fold keeps the old whole-run eye',
    unfoldedHeadRun.body.includes('data-pdfdesk-action="hide-example-group"')
    && !unfoldedHeadRun.body.includes('pdfdesk-co-grouphead'), unfoldedHeadRun.body)

  // A run of one is still one folded example: it keeps the pill that says how to
  // open it, but no caption — the caption would repeat the title's own number.
  const singleFolded = await renderMarkdownFragment(['# 笔记', '', '> [!例子]- 例 1.1 甲', '> 怎么用甲。'].join('\n'), {
    actions: true,
    callouts: [foldedDescriptor(0, 'only')],
  })
  ok('a single folded example keeps the pill and draws no caption',
    singleFolded.body.includes('pdfdesk-example-group-toggle')
    && !singleFolded.body.includes('pdfdesk-co-grouphead')
    && singleFolded.body.includes('<span class="pdfdesk-co-title-text">例 1.1 甲</span>'),
    singleFolded.body.slice(0, 900))

  // The stylesheet: the caption under the title, and the pill inside the title
  // row at its right end (in real flow, before the circle reserve).
  ok('the caption is a quiet line under the title, not a flex row of its own',
    /\.pdfdesk-note \.pdfdesk-co-grouphead \{ margin: 0 0 8px; color: var\(--note-text-sub\);\n  font-size: 12px; line-height: 1.6;/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co-grouphead-label \{ display: block; min-width: 0;/u.test(styleText))
  ok('the pill rides the title row and the title row becomes one flex line',
    /\.pdfdesk-note \.pdfdesk-co-title > \.pdfdesk-example-group-toggle \{ position: static;\n  flex: none; width: auto; height: 22px;/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co--details > \.pdfdesk-co-title:has\(> \.pdfdesk-example-group-toggle\) \{\n  display: flex; align-items: center; \}/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co-title > \.pdfdesk-co-title-text \{ flex: 1 1 auto; min-width: 0; \}/u.test(styleText))
  ok('the card\'s own circles keep their usual seat: no extra row pushes them down',
    !/top: calc\(var\(--co-pad-y\) \+ 1px \+ 28px\)/u.test(styleText))

  // ---- 生成解答: the second way out of an exercise card (2026-12-14)
  // The card opens the produced product; the round that writes that group's
  // answers needs one more press, so the card's title row carries one circle of
  // its own. Every exercise group row gets it — linked, 待写 or plain — and only
  // on a page that ships the bridge: the circle is a page action.
  // 2026-12-14: the press is `exercise-solve` now (the client asks the Host for
  // the page and posts the model's answers back) and it wears the spark a
  // 生成本节 heading does; the old `exercise-ask` is no longer output.
  const SOLVE_ICON = actIcon('<path d="M4 20l9-9"/><path d="M15 4l.9 2.1L18 7l-2.1.9L15 10l-.9-2.1L12 7l2.1-.9z"/>'
    + '<path d="M19 12l.6 1.4L21 14l-1.4.6L19 16l-.6-1.4L17 14l1.4-.6z"/>')
  const askSource = [
    '# 笔记',
    '',
    '> [!习题] 习题一 · 第 8 页',
    '> 待写',
  ].join('\n')
  const linkedDescriptor = { address: 'thm-exr-3.1', link: '第三章习题3', anchorId: true, block: '' }
  const askFragment = await renderMarkdownFragment(askSource, {
    actions: true,
    callouts: [linkedDescriptor],
  })
  const askBody = askFragment.body
  const solveButton = '<button type="button" class="pdfdesk-act"'
    + ' data-pdfdesk-action="exercise-solve" data-pdfdesk-address="thm-exr-3.1"'
    + ' data-pdfdesk-text="习题" title="生成解答" aria-label="生成解答">' + SOLVE_ICON + '</button>'
  ok('a linked exercise card (HTML already exists) carries no 生成解答 circle',
    !askBody.includes('data-pdfdesk-action="exercise-solve"')
    && !askBody.includes('title="生成解答"')
    && !askBody.includes(SOLVE_ICON), askBody)
  ok('a linked exercise card is the whole-card open control, with no extra entry pair or reload circle',
    askBody.includes('<div class="pdfdesk-co pdfdesk-co--exercise" id="addr-thm-exr-3.1"'
      + ' data-pdfdesk-address="thm-exr-3.1" data-pdfdesk-action="open-exercise"'
      + ' data-pdfdesk-link="第三章习题3">\n<p class="pdfdesk-co-title">习题一 · 第 8 页</p>')
    && (askBody.match(/class="pdfdesk-act"/gu) ?? []).length === 0, askBody)
  const unlinkedAsk = await renderMarkdownFragment(askSource, {
    actions: true,
    callouts: [{ ...linkedDescriptor, link: '' }],
  })
  ok('a 习题 row that opens no product still gets the circle: link only decides the card press',
    unlinkedAsk.body.includes(solveButton) && !unlinkedAsk.body.includes('data-pdfdesk-link'), unlinkedAsk.body)
  // A 待写 group row is the common case on a fresh note page: it is what the
  // reader sees before the section is written, so it has to offer the round that
  // writes the page it names. Only `skeleton` + a non-exercise type keeps the
  // circle out (the theorem assertion right below).
  const skeletonAsk = await renderMarkdownFragment(askSource, {
    actions: true,
    callouts: [{ address: 'thm-exr-1.1', link: '', anchorId: true, block: '', skeleton: true }],
  })
  const skeletonAskBody = skeletonAsk.body
  const skeletonAskButton = solveButton.replace('thm-exr-3.1', 'thm-exr-1.1')
  ok('a 待写 exercise group row carries the solve circle after its title, with no card press',
    skeletonAskBody.includes('<p class="pdfdesk-co-title">习题一 · 第 8 页</p>\n<span class="pdfdesk-act-group">'
      + skeletonAskButton + '</span>')
    && !skeletonAskBody.includes('data-pdfdesk-link'), skeletonAskBody)
  ok('the circle is the only action a 待写 exercise row gets, and it sits before the body',
    (skeletonAskBody.match(/class="pdfdesk-act"/gu) ?? []).length === 1
    && skeletonAskBody.indexOf('data-pdfdesk-action="exercise-solve"') > skeletonAskBody.indexOf('</p>')
    && skeletonAskBody.indexOf('data-pdfdesk-action="exercise-solve"') < skeletonAskBody.indexOf('待写'), skeletonAskBody)
  // An ordinary 习题 card that owns no addr- id is still a group row: the address
  // is valid, so the circle is drawn even though nothing links it.
  const plainAsk = await renderMarkdownFragment(askSource, {
    actions: true,
    callouts: [{ address: 'thm-exr-4.2', link: '', anchorId: false }],
  })
  ok('an unlinked 习题 group row without the anchor id gets the circle too',
    plainAsk.body.includes(solveButton.replace('thm-exr-3.1', 'thm-exr-4.2'))
    && !plainAsk.body.includes('id="addr-thm-exr-4.2"'), plainAsk.body)
  const theoremAsk = await renderMarkdownFragment('> [!定理] 定理 1.1\n> 正文\n\n> [!定义] 定义 1.2\n> 正文', {
    actions: true,
    callouts: [{ address: 'thm-thm-1.1', anchorId: true }, { address: 'thm-def-1.2', anchorId: true }],
  })
  ok('a theorem card and a definition card never get the solve circle',
    !theoremAsk.body.includes('exercise-solve'), theoremAsk.body)
  const skeletonTheoremAsk = await renderMarkdownFragment('> [!定理] 定理 1.1\n> 待写', {
    actions: true,
    callouts: [{ address: 'thm-thm-1.1', link: '', anchorId: true, block: '', skeleton: true }],
  })
  ok('a 待写 theorem row is not an exercise group and gets no solve circle',
    !skeletonTheoremAsk.body.includes('exercise-solve') && !skeletonTheoremAsk.body.includes('生成解答')
    && skeletonTheoremAsk.body.includes('pdfdesk-co--skeleton"'), skeletonTheoremAsk.body)
  const noBridgeAsk = await renderMarkdownHtml(askSource, {
    title: '无桥',
    callouts: [linkedDescriptor],
  })
  ok('a page without the bridge draws no solve circle even for a linked descriptor',
    !article(noBridgeAsk).includes('exercise-solve') && !article(noBridgeAsk).includes('pdfdesk-act'),
    article(noBridgeAsk))
  // 2026-12-14 (scope fix): the circle now names its own row and its run, so the
  // chat round it starts writes that section's problems instead of 「本章习题」.
  const scopedAsk = await renderMarkdownFragment(askSource, {
    actions: true,
    callouts: [{
      address: 'thm-exr-1.1',
      link: '',
      anchorId: true,
      block: '',
      skeleton: true,
      label: '习题一',
      exercises: ['thm-exr-1.1', 'thm-exr-1.2'],
    }],
  })
  ok('a scoped exercise circle carries its run and its own label',
    scopedAsk.body.includes('data-pdfdesk-action="exercise-solve" data-pdfdesk-address="thm-exr-1.1"'
      + ' data-pdfdesk-text="习题一" data-pdfdesk-exercises="thm-exr-1.1,thm-exr-1.2"'), scopedAsk.body)
  const scopedUnlinked = await renderMarkdownFragment(askSource, {
    actions: true,
    callouts: [{
      address: 'thm-exr-3.1',
      link: '',
      anchorId: true,
      block: '',
      label: '习题三',
      exercises: ['thm-exr-3.1', 'thm-exr-3.1', 'bad address'],
    }],
  })
  ok('the run is de-duplicated and a bad address never reaches the markup',
    scopedUnlinked.body.includes('data-pdfdesk-text="习题三" data-pdfdesk-exercises="thm-exr-3.1"')
    && !scopedUnlinked.body.includes('bad address'), scopedUnlinked.body)
  const noScope = await renderMarkdownFragment(askSource, {
    actions: true,
    callouts: [{ address: 'thm-exr-1.1', link: '', anchorId: true, block: '', skeleton: true }],
  })
  ok('without a run the circle keeps the old request and the old label',
    noScope.body.includes('data-pdfdesk-text="习题"')
    && !noScope.body.includes('data-pdfdesk-exercises'), noScope.body)
  const longScope = await renderMarkdownFragment(askSource, {
    actions: true,
    callouts: [{
      address: 'thm-exr-1.1',
      link: '',
      anchorId: true,
      block: '',
      skeleton: true,
      exercises: Array.from({ length: 61 }, (_, index) => `thm-exr-${index}`),
    }],
  })
  ok('a run past the ceiling is dropped whole, never half-quoted',
    !longScope.body.includes('data-pdfdesk-exercises') && longScope.body.includes('data-pdfdesk-text="习题"'),
    longScope.body)

  // ---- the two generated answers (2026-12-14) ------------------------------
  // A note page's two buttons write their answer as a block, and the projection
  // prints it as a folded callout of its own type. The type reuses an existing
  // slug (按例子的证明 -> proof, 检验 -> answer) instead of inventing a colour. A
  // folded answer is closed by default, so its two controls have to ride inside
  // the <summary>: a control after it would be invisible until the reader opens
  // the answer.
  const answerSource = [
    '# 笔记',
    '',
    '> [!按例子的证明]- 按例子的证明',
    '> 按例子写出的证明。',
    '',
    '> [!检验]- 检验理解',
    '> 检验理解的问题。',
  ].join('\n')
  const answerDescriptors = [
    { address: 'thm-thm-1.1', anchorId: true, block: 'blk-1', hidden: false, link: '', answer: 'walk' },
    { address: 'thm-thm-1.1', anchorId: false, block: 'blk-2', hidden: false, link: '', answer: 'check' },
  ]
  const answerFragment = await renderMarkdownFragment(answerSource, {
    actions: true,
    callouts: answerDescriptors,
  })
  const answerCard = slug => {
    const start = answerFragment.body.indexOf(`<details class="pdfdesk-co pdfdesk-co--${slug} pdfdesk-co--details"`)
    const end = start < 0 ? -1 : answerFragment.body.indexOf('</details>', start)
    return start < 0 || end < 0 ? '' : answerFragment.body.slice(start, end)
  }
  const AGAIN_ICON = actIcon('<path d="M20 12a8 8 0 1 1-3.4-6.6"/><path d="M20 4v5h-5"/>')
  const walkCard = answerCard('proof')
  const walkSummary = /<summary class="pdfdesk-co-title">([\s\S]*?)<\/summary>/u.exec(walkCard)?.[1] ?? ''
  ok('the 按例子的证明 callout folds with the proof slug, the 检验 one with the answer slug',
    walkCard.startsWith('<details class="pdfdesk-co pdfdesk-co--proof pdfdesk-co--details"')
    && answerCard('answer').startsWith('<details class="pdfdesk-co pdfdesk-co--answer pdfdesk-co--details"'),
    answerFragment.body.slice(0, 600))
  ok('a 重新生成 + 隐藏/恢复 pair rides inside the <summary>, after the title',
    walkSummary.startsWith('按例子的证明<span class="pdfdesk-act-group pdfdesk-act-group-inline">')
    && walkSummary.includes('<button type="button" class="pdfdesk-act"'
      + ' data-pdfdesk-action="answer-again" data-pdfdesk-address="thm-thm-1.1"'
      + ' data-pdfdesk-answer="walk" data-pdfdesk-block="blk-1"'
      + ' title="重新生成" aria-label="重新生成">' + AGAIN_ICON + '</button>')
    && walkSummary.includes('<button type="button" class="pdfdesk-act pdfdesk-act-block"'
      + ' data-pdfdesk-action="hide-block" data-pdfdesk-address="thm-thm-1.1" data-pdfdesk-block="blk-1"'),
    walkSummary)
  ok('the two controls are drawn once: nothing repeats after </summary>',
    walkCard.includes('</summary>\n<p>按例子写出的证明。</p>')
    && !walkCard.slice(walkCard.indexOf('</summary>')).includes('pdfdesk-act')
    && (walkCard.match(/answer-again/gu) ?? []).length === 1
    && (walkCard.match(/pdfdesk-act-block/gu) ?? []).length === 1,
    walkCard.slice(walkCard.indexOf('</summary>')))
  ok('the 检验 answer names its own kind on the button',
    /<summary class="pdfdesk-co-title">检验理解<span class="pdfdesk-act-group pdfdesk-act-group-inline">/u.test(answerCard('answer'))
    && answerCard('answer').includes('data-pdfdesk-answer="check"')
    && answerCard('answer').includes('data-pdfdesk-block="blk-2"'))
  const oldAnswerMarkup = await renderMarkdownFragment('> [!按例子的证明]- 按例子的证明\n> 正文', {
    actions: true,
    callouts: [{ address: 's-1', anchorId: true, block: 'blk-2' }],
  })
  const emptyAnswer = await renderMarkdownFragment('> [!按例子的证明]- 按例子的证明\n> 正文', {
    actions: true,
    callouts: [{ address: 's-1', anchorId: true, block: 'blk-2', answer: '' }],
  })
  const bogusAnswer = await renderMarkdownFragment('> [!按例子的证明]- 按例子的证明\n> 正文', {
    actions: true,
    callouts: [{ address: 's-1', anchorId: true, block: 'blk-2', answer: 'bogus' }],
  })
  ok('an answer value outside walk/check is ignored and keeps the old markup',
    emptyAnswer.body === oldAnswerMarkup.body && bogusAnswer.body === oldAnswerMarkup.body
    && !emptyAnswer.body.includes('answer-again') && !bogusAnswer.body.includes('answer-again')
    && !bogusAnswer.body.includes('data-pdfdesk-answer'),
    bogusAnswer.body)
  // 2026-12-14 (T-103): a generated 按例子的证明 is a top-level answer card, not a
  // proof written inside a 条目, so its box takes the same frame as 检验理解; the
  // walk steps below it keep their own dashed boxes, untouched.
  ok('a walk answer takes the note card frame and the answer card\'s thin dashed title bar',
    /\.pdfdesk-note \.pdfdesk-co--proof:has\(> \.pdfdesk-walk\) \{[^}]*padding: 12px; border: 1px solid color-mix\(in srgb, var\(--note-text\) 12%, transparent\);[^}]*border-radius: 8px;/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co--proof:has\(> \.pdfdesk-walk\) > \.pdfdesk-co-title \{[^}]*font-weight: 550; border-left-width: 1px; border-left-style: dashed;/u.test(styleText),
    styleText.match(/\.pdfdesk-note \.pdfdesk-co--proof[^}]*\}/gu))
  ok('the walk steps keep their own dashed boxes after the card gained a frame',
    /\.pdfdesk-doc \.pdfdesk-walk-step \{[^}]*border: 1px dashed var\(--note-border-strong\)/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-walk \{ margin: 12px 0; \}/u.test(styleText))
  // 2026-12-14: a 习题 group row is its own family on the note page. It borrows
  // the walk answer's quiet frame (12px inset, a 1px edge, an 8px corner, a
  // 550-weight 1px dashed title bar) and paints that frame with a 赭红 ink of its
  // own — the 4px left bar and the title text — so it reads apart from the 证明
  // card's grey-blue accent. Paper keeps the plain note frame, and an artifact
  // page (no `.pdfdesk-note` ancestor) never matches the selector.
  const exerciseScreenAt = styleText.indexOf('@media screen {', screenBlock === null ? 0 : screenBlock.end)
  const exerciseScreenBlock = exerciseScreenAt < 0 ? null : cssBlock(styleText.slice(exerciseScreenAt), '@media screen {')
  ok('the exercise card has its own 赭红 ink in both palettes',
    rootBlock !== null && /--note-co-exercise-ink:\s*#8b4a3b/u.test(rootBlock.body)
    && screenBlock !== null && /--note-co-exercise-ink:\s*#e0a08c/u.test(screenBlock.body)
    && (styleText.match(/#8b4a3b/gu) ?? []).length === 1
    && (styleText.match(/#e0a08c/gu) ?? []).length === 1,
    styleText.match(/--note-co-exercise-ink:[^;]*/gu))
  ok('the exercise card takes the walk answer\'s frame with its own 4px left bar',
    /\.pdfdesk-note \.pdfdesk-co--exercise \{[^}]*padding: 12px; border: 1px solid color-mix\(in srgb, var\(--note-text\) 12%, transparent\);[^}]*border-left: 4px solid var\(--note-co-exercise-ink\);[^}]*border-radius: 8px;/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co--exercise > \.pdfdesk-co-title \{[^}]*font-weight: 550; border-left-width: 1px; border-left-style: dashed;[^}]*--co-ink: var\(--note-co-exercise-ink\);[^}]*color: var\(--co-ink\); border-left-color: var\(--co-ink\);/u.test(styleText),
    styleText.match(/\.pdfdesk-note \.pdfdesk-co--exercise[^}]*\}/gu))
  ok('the dark theme keeps the exercise title 赭红 with a wash of its own',
    /html\[data-theme="dark"\] \.pdfdesk-note \.pdfdesk-co--exercise > \.pdfdesk-co-title \{[^}]*--co-ink: var\(--note-co-exercise-ink\);[^}]*background: color-mix\(in srgb, var\(--note-co-exercise-ink\) 10%, var\(--note-co-bg\)\);/u.test(styleText),
    styleText.match(/html\[data-theme="dark"\] \.pdfdesk-note \.pdfdesk-co--exercise[^}]*\}/gu))
  ok('paper keeps the plain note frame: no 赭红 bar and no ink in the print block',
    exerciseScreenBlock !== null
    && /\.pdfdesk-note \.pdfdesk-co--exercise/u.test(exerciseScreenBlock.body)
    && printBlock !== null && !printBlock.body.includes('note-co-exercise-ink')
    && !/\.pdfdesk-note \.pdfdesk-co--exercise \{[^}]*border-left: 4px/u.test(printBlock.body)
    && !/\.pdfdesk-doc \.pdfdesk-co--exercise \{[^}]*border-left: 4px/u.test(styleText))
  // ---- a Q&A card's one button back to its answer (2026-12-14, T-105) -------
  // The card is a `答疑` callout (same grey `remark` colour), and the close hook
  // puts one 「跳到这条回答」 button at its bottom-right; a page without the bridge
  // draws none.
  const qaSource = [
    '# 笔记',
    '',
    '> [!答疑] 问题：例子有什么用？',
    '> **问题在哪**：不明确例子的作用',
    '>',
    '> **要点**：例子是渐近展开的简单示范，是为后文做准备。',
  ].join('\n')
  const qaPage = await renderMarkdownFragment(qaSource, {
    actions: true,
    callouts: [{ address: 'thm-ex-1', anchorId: true, block: 'blk-1', hidden: false, link: '' }],
  })
  ok('a 答疑 card is the grey card with one 跳到这条回答 button at its end',
    /<div class="pdfdesk-co pdfdesk-co--remark"[^>]*data-pdfdesk-address="thm-ex-1"/u.test(qaPage.body)
    && qaPage.body.includes('class="pdfdesk-co-chat-row"')
    && qaPage.body.includes('data-pdfdesk-action="open-chat"')
    && qaPage.body.includes('data-pdfdesk-address="thm-ex-1"')
    && qaPage.body.indexOf('pdfdesk-chat-jump') > qaPage.body.indexOf('例子是渐近展开的简单示范')
    && qaPage.body.slice(qaPage.body.indexOf('pdfdesk-chat-jump')).includes('跳到这条回答'),
    qaPage.body)
  const qaPrint = await renderMarkdownFragment(qaSource, {
    callouts: [{ address: 'thm-ex-1', anchorId: true, block: 'blk-1', hidden: false, link: '' }],
  })
  ok('without the bridge a 答疑 card draws no chat button',
    !qaPrint.body.includes('pdfdesk-chat-jump') && qaPrint.body.includes('pdfdesk-co--remark'), qaPrint.body)
  ok('the chat button is a quiet bordered word button at the card\'s bottom-right',
    /\.pdfdesk-doc \.pdfdesk-co-chat-row \{ display: flex; justify-content: flex-end;/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-chat-jump \{[^}]*border: 1px solid color-mix\(in srgb, var\(--note-text\) 14%, transparent\);[^}]*color: var\(--note-link\);/u.test(styleText))
  ok('paper drops the chat button row',
    /@media print \{[\s\S]*\.pdfdesk-doc \.pdfdesk-co-chat-row \{ display: none; \}/u.test(styleText))
  const plainDetails = await renderMarkdownFragment('> [!答案]- 习题\n> 解答内容', {
    actions: true,
    callouts: [{ address: 'thm-exr-1.1', anchorId: true, block: 'blk-3' }],
  })
  ok('a folded callout without an answer keeps its controls after </summary>',
    plainDetails.body.includes('</summary>\n<button type="button" class="pdfdesk-act pdfdesk-act-block"')
    && !plainDetails.body.includes('answer-again')
    && !plainDetails.body.includes('pdfdesk-act-group-inline'),
    plainDetails.body)
  ok('the answer row rides the summary line, and the print rules still hide every group',
    /\.pdfdesk-doc \.pdfdesk-co--details > \.pdfdesk-co-title \{ position: relative; cursor: pointer; list-style: none; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co-title > \.pdfdesk-act-group-inline \{\n  position: static; float: right; margin-left: 8px; \}/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-co--details > \.pdfdesk-co-title > \.pdfdesk-act-group-inline > \.pdfdesk-act \{\n  width: 22px; height: 22px; padding: 0; \}/u.test(styleText)
    && printBlock !== null && /\.pdfdesk-doc \.pdfdesk-act-group \{ display: none; \}/u.test(printBlock.body),
    styleText.split('\n').filter(line => line.includes('act-group-inline')).join('\n'))

  // ---- options and old print.js contract ----------------------------------
  const noFonts = await renderMarkdownHtml('$x$', { title: '无字体', inlineFonts: false })
  ok('inlineFonts:false drops @font-face and font bytes', !noFonts.includes('@font-face')
    && !noFonts.includes('data:font/woff2'))

  const printed = await printPageHtml('标题', '# 新标题\n\n$y$', {})
  ok('printPageHtml renders the self-contained document', printed.includes('<!doctype html>')
    && printed.includes('<h1 id="新标题">新标题</h1>') && printed.includes('class="katex"')
    && !printed.includes('cdn.jsdelivr'))
  ok('printPageHtml is gated off the bridge: one print script, no protocol',
    (printed.match(/<script>/gu) ?? []).length === 1
    && !printed.includes('pdfdesk:open-address') && !printed.includes('pdfdesk:focus-address'))

  const fragment = await renderMarkdownFragment('## 一\n\n## 一\n\ntext')
  ok('fragment API returns the body and de-duplicated anchors', fragment.body.includes('<h2 id="一">')
    && fragment.body.includes('<h2 id="一-2">') && fragment.headings.length === 2
    && fragment.headings[1].slug === '一-2')

  // ---- note-card anchors (N6b-1) ------------------------------------------
  const anchorMarkdown = [
    '# 锚',
    '',
    '> 普通引用，不是 callout。',
    '',
    '> [!说明] 卡片甲',
    '> 甲正文',
    '',
    '> [!问题] 卡片乙',
    '> 乙正文',
    '',
    '[看甲](#addr-thm-thm-1.1) [看无](#addr-missing)',
  ].join('\n')
  const anchorFragment = await renderMarkdownFragment(anchorMarkdown, {
    callouts: [
      { address: 'thm-thm-1.1', anchorId: true },
      { address: 's-1', anchorId: false },
    ],
  })
  ok('a projected first callout gets its address id and data attribute',
    anchorFragment.body.includes('id="addr-thm-thm-1.1" data-pdfdesk-address="thm-thm-1.1"'))
  ok('a later block of the same card keeps only the data attribute',
    anchorFragment.body.includes('data-pdfdesk-address="s-1"')
    && !anchorFragment.body.includes('id="addr-s-1"'))
  ok('a plain quote consumes no anchor',
    anchorFragment.body.indexOf('data-pdfdesk-address="thm-thm-1.1"') > anchorFragment.body.indexOf('普通引用'))
  ok('a link to a rendered card anchor survives',
    anchorFragment.body.includes('<a href="#addr-thm-thm-1.1">看甲</a>'))
  ok('a link to a missing card anchor degrades to text',
    !anchorFragment.body.includes('href="#addr-missing"') && anchorFragment.body.includes('看无'))
  ok('card anchors do not change the heading ids',
    anchorFragment.body.includes('<h1 id="锚">') && anchorFragment.headings.length === 1)

  const badAnchor = await renderMarkdownFragment('> [!说明] 坏地址\n> 正文', {
    callouts: [{ address: 'bad address" onmouseover="x', anchorId: true }],
  })
  ok('an invalid address adds no attribute and no injection',
    !badAnchor.body.includes('data-pdfdesk-address') && !badAnchor.body.includes('onmouseover'))

  const shortAnchor = await renderMarkdownFragment('> [!说明] 甲\n> 一\n\n> [!问题] 乙\n> 二', {
    callouts: [{ address: 's-1', anchorId: true }],
  })
  ok('a descriptor list shorter than the callouts renders no anchors',
    !shortAnchor.body.includes('data-pdfdesk-address') && !shortAnchor.body.includes('id="addr-'))

  const longAnchor = await renderMarkdownFragment('> [!说明] 甲\n> 一', {
    callouts: [{ address: 's-1', anchorId: true }, { address: 's-2', anchorId: true }],
  })
  ok('a descriptor list longer than the callouts renders no anchors',
    !longAnchor.body.includes('data-pdfdesk-address'))

  const splitAnchor = await renderMarkdownFragment(
    '> [!说明] 甲\n> 一\n> [!注意] 正文里的标签\n\n> [!问题] 乙\n> 二',
    { callouts: [{ address: 's-1', anchorId: true }, { address: 's-2', anchorId: true }] },
  )
  ok('a body line that opens an extra callout disables anchors instead of shifting them',
    (splitAnchor.body.match(/class="pdfdesk-co /gu) ?? []).length === 3
    && !splitAnchor.body.includes('data-pdfdesk-address'))

  const noAnchor = await renderMarkdownFragment('> [!说明] 甲\n> 一')
  ok('omitting callouts leaves the old callout HTML',
    !noAnchor.body.includes('data-pdfdesk-address') && !noAnchor.body.includes('id="addr-'))

  const nestedAnchor = await renderMarkdownFragment(
    '> [!说明] 外层\n> > [!问题] 内层\n> > 内文\n\n> [!提示] 第二个\n> 二',
    { callouts: [{ address: 's-1', anchorId: true }, { address: 's-2', anchorId: true }] },
  )
  ok('a nested callout does not consume the next card address',
    nestedAnchor.body.indexOf('data-pdfdesk-address="s-1"') < nestedAnchor.body.indexOf('内层')
    && nestedAnchor.body.indexOf('data-pdfdesk-address="s-2"') > nestedAnchor.body.indexOf('内层'))

  const anchorHtml = await renderMarkdownHtml('> [!说明] 甲\n> 正文\n\n[看](#addr-s-1)', {
    title: '锚',
    callouts: [{ address: 's-1', anchorId: true }],
  })
  ok('renderMarkdownHtml passes callouts through to the body',
    article(anchorHtml).includes('id="addr-s-1"')
    && article(anchorHtml).includes('<a href="#addr-s-1">看</a>'))

  const detailsAnchor = await renderMarkdownFragment('> [!答案]- 习题\n> 正文', {
    callouts: [{ address: 'thm-exr-1.1', anchorId: true }],
  })
  const detailsTag = /<details[^>]*>/u.exec(detailsAnchor.body)?.[0] ?? ''
  ok('a folded callout carries its anchor on <details>',
    detailsTag.includes('id="addr-thm-exr-1.1"') && detailsTag.includes('data-pdfdesk-address="thm-exr-1.1"'))

  // ---- exercise heading anchors (N6b-2b) ----------------------------------
  // The exercise sidecar maps a 0-based `^##\s` line index to a P4 address.
  // Only `##` headings take one; fenced code, `###`, indented and quoted
  // headings are outside the writer's numbering, so the renderer has to use the
  // same line rule when it decides where an anchor lands.
  const headingAnchorSource = [
    '# 习题',
    '',
    '```',
    '## 不是题节',
    '```',
    '',
    '### 三级不算题节',
    '',
    '  ## 缩进标题不算',
    '',
    '> ## 引用标题不算',
    '',
    '## 1. 第一题',
    '',
    '题干一。',
    '',
    '## 2. 第二题',
    '',
    '题干二。',
    '',
    '[到第一题](#addr-thm-exr-1) [到缺失](#addr-thm-exr-9)',
  ].join('\n')
  const headingAnchored = await renderMarkdownFragment(headingAnchorSource, {
    headingAnchors: [
      { headingIndex: 0, address: 'thm-exr-1' },
      { headingIndex: 1, address: 'thm-exr-2' },
      { headingIndex: 7, address: 'thm-exr-7' },
      { headingIndex: -1, address: 'thm-exr-neg' },
      { headingIndex: 1, address: 'bad address!' },
      { headingIndex: 1, address: 'thm-exr-1' },
    ],
  })
  ok('a sidecar index addresses the same ## line the writer counted',
    headingAnchored.body.includes('<a id="addr-thm-exr-1"></a>\n<h2 id="1-第一题" data-pdfdesk-address="thm-exr-1">')
    && headingAnchored.body.includes('<a id="addr-thm-exr-2"></a>\n<h2 id="2-第二题" data-pdfdesk-address="thm-exr-2">'),
    headingAnchored.body)
  ok('fenced, ###, indented and quoted headings never take an address',
    (headingAnchored.body.match(/data-pdfdesk-address=/gu) ?? []).length === 2
    && !headingAnchored.body.includes('addr-thm-exr-7')
    && !headingAnchored.body.includes('addr-thm-exr-neg')
    && !headingAnchored.body.includes('addr-bad'))
  ok('the heading keeps its original slug id for the TOC and #slug links',
    headingAnchored.body.includes('<a href="#1-第一题">1. 第一题</a>')
    && headingAnchored.headings.some(heading => heading.slug === '1-第一题'))
  ok('a link to a rendered exercise anchor survives',
    headingAnchored.body.includes('<a href="#addr-thm-exr-1">到第一题</a>'))
  ok('a link to a missing exercise anchor degrades to text',
    !headingAnchored.body.includes('href="#addr-thm-exr-9"') && headingAnchored.body.includes('到缺失'))

  const calloutShift = await renderMarkdownFragment([
    '# 习题',
    '',
    '> [!说明] 甲',
    '> 甲正文',
    '> [!提示] 乙',
    '> 乙正文',
    '',
    '## 1. 第一题',
    '',
    '题干一。',
  ].join('\n'), {
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
  })
  ok('callout preparation inserting blank lines does not shift the ## line map',
    calloutShift.body.includes('<a id="addr-thm-exr-1"></a>\n<h2 id="1-第一题" data-pdfdesk-address="thm-exr-1">'),
    calloutShift.body)

  const plainHeading = await renderMarkdownFragment('## 一\n\n正文')
  ok('omitting headingAnchors leaves exactly the old heading bytes',
    plainHeading.body === '<h2 id="一">一</h2>\n<p>正文</p>\n', plainHeading.body)
  const emptyHeadingAnchors = await renderMarkdownFragment('## 一\n\n正文', { headingAnchors: [] })
  ok('an empty headingAnchors list changes nothing', emptyHeadingAnchors.body === plainHeading.body)

  const h3Only = await renderMarkdownFragment('### 三\n\n正文', {
    headingAnchors: [{ headingIndex: 0, address: 's-1' }],
  })
  ok('only ## headings can take an exercise address',
    !h3Only.body.includes('addr-s-1') && !h3Only.body.includes('data-pdfdesk-address'))

  const headingAnchorHtml = await renderMarkdownHtml('## 一\n\n[看](#addr-s-1)', {
    title: '题锚',
    headingAnchors: [{ headingIndex: 0, address: 's-1' }],
  })
  ok('renderMarkdownHtml passes heading anchors through',
    article(headingAnchorHtml).includes('<a id="addr-s-1"></a>\n<h2 id="一" data-pdfdesk-address="s-1">')
    && article(headingAnchorHtml).includes('<a href="#addr-s-1">看</a>'))
  ok('heading anchors add no second script',
    (headingAnchorHtml.match(/<script>/gu) ?? []).length === 1)

  // ---- exercise break-down regions (S4) -----------------------------------
  // One 拆解 answer is rendered as a collapsed region at the end of its own
  // `##` section: the summary says which mode and how many steps, the steps are
  // sub-problems with folded proofs, and the three break-down buttons sit
  // outside the summary so pressing one never toggles the fold.
  const scaffoldMarkdown = [
    '# 习题',
    '',
    '## 3.1 最小二乘',
    '',
    '::: stmt',
    '求 $x$ 使 $\\|Ax-b\\|$ 最小。',
    ':::',
    '',
    '::: prf',
    '由 **正规方程** 得。',
    ':::',
    '',
    '## 3.2 下一题',
    '',
    '题干二。',
    '',
  ].join('\n')
  const scaffolds = [{
    headingIndex: 0,
    mode: 'same',
    steps: [
      { title: '3.1.1 先证更弱的命题', statement: '弱命题的题干。', proof: '弱命题的证明。' },
      { title: '', statement: '第二步 $y$。', proof: '' },
    ],
  }]
  const scaffoldOptions = {
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-3.1' }],
    actions: true,
    pageStem: '习题',
  }
  const anchoredScaffold = await renderMarkdownFragment(scaffoldMarkdown, scaffoldOptions)
  const scaffolded = await renderMarkdownFragment(scaffoldMarkdown, { ...scaffoldOptions, scaffolds })
  const scaffoldBody = scaffolded.body
  ok('a break-down region is appended only when the option names one',
    scaffolded.scaffolded === 1 && !anchoredScaffold.body.includes('pdfdesk-scaffold'))
  ok('an empty scaffolds list changes nothing',
    (await renderMarkdownFragment(scaffoldMarkdown, { ...scaffoldOptions, scaffolds: [] })).body === anchoredScaffold.body)
  ok('the region is one collapsed row whose summary names the mode and the step count',
    scaffoldBody.includes('<details class="pdfdesk-scaffold-fold"><summary>拆法：同逻辑 · 2 步</summary>')
    && scaffoldBody.includes('<div class="pdfdesk-scaffold">'))
  ok('the region lands after the section proof and before the next heading',
    scaffoldBody.indexOf('由 <strong>正规方程</strong> 得。') < scaffoldBody.indexOf('class="pdfdesk-scaffold"')
    && scaffoldBody.indexOf('class="pdfdesk-scaffold"') < scaffoldBody.indexOf('<h2 id="3-2-下一题">'))
  ok('every step renders its title and its statement box',
    scaffoldBody.includes('<p class="pdfdesk-scaffold-title">3.1.1 先证更弱的命题</p>')
    && (scaffoldBody.match(/class="pdfdesk-box pdfdesk-box-stmt/gu) ?? []).length === 3
    && scaffoldBody.includes('弱命题的题干。'))
  ok('a step proof is a folded prf box, and an empty proof adds no fold',
    scaffoldBody.includes('<details class="pdfdesk-scaffold-proof"><summary>证明</summary>')
    && (scaffoldBody.match(/class="pdfdesk-scaffold-proof"/gu) ?? []).length === 1
    && scaffoldBody.includes('pdfdesk-box-proof') && scaffoldBody.includes('弱命题的证明。'))
  ok('a step proof inside the break-down fold keeps the plain box',
    scaffoldBody.includes('<div class="pdfdesk-box pdfdesk-box-proof"><span class="pdfdesk-box-label">证明</span>')
    && scaffoldBody.includes('<div class="pdfdesk-box pdfdesk-box-proof"><span class="pdfdesk-box-label">证明</span><div class="pdfdesk-box-body">\n<p>弱命题的证明。'))
  ok('a step body reuses the one pipeline: math and bold render as on the page',
    scaffoldBody.includes('第二步 <span class="katex">')
    && scaffoldBody.includes('<strong>正规方程</strong>'))
  const regionStart = scaffoldBody.indexOf('<div class="pdfdesk-scaffold">')
  const regionEnd = scaffoldBody.indexOf('<h2 id="3-2-下一题">', regionStart)
  const regionHtml = regionStart < 0 || regionEnd < 0 ? '' : scaffoldBody.slice(regionStart, regionEnd)
  ok('the three break-down buttons stay outside the summary',
    regionHtml.indexOf('</details>') < regionHtml.indexOf('<span class="pdfdesk-act-group">')
    && !regionHtml.includes('</summary><span class="pdfdesk-act-group">')
    && (regionHtml.match(/<button type="button" class="pdfdesk-act" data-pdfdesk-action="scaffold-(?:same|steps|auto)"/gu) ?? []).length === 3)
  ok('a break-down button names the section address, the product stem and the section statement',
    regionHtml.includes('data-pdfdesk-address="thm-exr-3.1"')
    && regionHtml.includes('data-pdfdesk-link="习题"')
    && regionHtml.split('data-pdfdesk-text="求 $x$ 使 $\\|Ax-b\\|$ 最小。"').length - 1 === 4,
    regionHtml.slice(regionHtml.indexOf('pdfdesk-act-group')))
  // 2026-12-14 (T-122): one icon-only 重新生成 button repeats the card's own mode
  // through the same bridge action; the row now has four buttons in one group.
  const againTag = /<button type="button" class="pdfdesk-act pdfdesk-act-again"([^>]*)>(.*?)<\/button>/u.exec(regionHtml)
  ok('the break-down card carries one icon-only 重新生成 button in the action group',
    againTag !== null
    && againTag[1].includes('data-pdfdesk-action="scaffold-same"')
    && againTag[1].includes('data-pdfdesk-address="thm-exr-3.1"')
    && againTag[1].includes('data-pdfdesk-link="习题"')
    && againTag[1].includes('data-pdfdesk-text="求 $x$ 使 $\\|Ax-b\\|$ 最小。"')
    && againTag[1].includes('title="重新生成"')
    && againTag[1].includes('aria-label="重新生成"')
    && againTag[2].includes('<svg') && againTag[2].includes('M20 12a8 8 0 1 1-3.4-6.6'),
    againTag === null ? regionHtml.slice(regionHtml.indexOf('pdfdesk-act-group')) : againTag[0])
  const againActions = []
  for (const mode of ['same', 'steps', 'auto']) {
    const body = (await renderMarkdownFragment(scaffoldMarkdown, {
      ...scaffoldOptions,
      scaffolds: [{ ...scaffolds[0], mode }],
    })).body
    againActions.push(new RegExp(`class="pdfdesk-act pdfdesk-act-again"[^>]*data-pdfdesk-action="scaffold-${mode}"`, 'u').test(body))
  }
  ok('重新生成 repeats the mode the card was made with (same / steps / auto)',
    againActions.every(Boolean), againActions)
  ok('the break-down boxes themselves carry no second row of buttons',
    (regionHtml.match(/pdfdesk-box-stmt pdfdesk-box-fold" open><summary class="pdfdesk-box-label">题干<\/summary><div/gu) ?? []).length === 2)
  ok('the summary keeps its step count in the fold, not in a heading',
    !regionHtml.includes('<h1') && !regionHtml.includes('<h2') && !regionHtml.includes('<h3'))
  ok('an unknown mode or an out-of-range index renders nothing',
    (await renderMarkdownFragment(scaffoldMarkdown, {
      ...scaffoldOptions,
      scaffolds: [{ headingIndex: 0, mode: 'mixed', steps: scaffolds[0].steps }, { headingIndex: 9, mode: 'same', steps: scaffolds[0].steps }],
    })).scaffolded === 0)
  ok('a step without a statement drops that step, and a region without steps is not rendered',
    (await renderMarkdownFragment(scaffoldMarkdown, {
      ...scaffoldOptions,
      scaffolds: [{ headingIndex: 0, mode: 'same', steps: [{ title: '空', statement: '  ', proof: '' }] }],
    })).scaffolded === 0)

  // 2026-12-14 (T-123): one heading may carry several modes at once.
  const bothModes = await renderMarkdownFragment(scaffoldMarkdown, {
    ...scaffoldOptions,
    scaffolds: [
      { headingIndex: 0, mode: 'same', steps: scaffolds[0].steps },
      {
        headingIndex: 0, mode: 'steps',
        steps: [{ title: '3.1.2 按逻辑分步', statement: '按逻辑的题干。', proof: '按逻辑的证明。' }],
      },
    ],
  })
  const bothModesText = bothModes.body
  ok('two modes of one heading render as two cards, in the listed order',
    bothModes.scaffolded === 2
    && (bothModesText.match(/<div class="pdfdesk-scaffold">/gu) ?? []).length === 2
    && bothModesText.includes('<summary>拆法：同逻辑 · 2 步</summary>')
    && bothModesText.includes('<summary>拆法：按逻辑 · 1 步</summary>')
    && bothModesText.indexOf('<summary>拆法：同逻辑 · 2 步</summary>')
      < bothModesText.indexOf('<summary>拆法：按逻辑 · 1 步</summary>')
    && bothModesText.indexOf('<summary>拆法：按逻辑 · 1 步</summary>') < bothModesText.indexOf('<h2 id="3-2'),
    bothModesText.slice(bothModesText.indexOf('pdfdesk-scaffold'), bothModesText.indexOf('pdfdesk-scaffold') + 900))
  ok('each of the two cards\' 重新生成 repeats its own mode',
    /class="pdfdesk-act pdfdesk-act-again"[^>]*data-pdfdesk-action="scaffold-same"/u.test(bothModesText)
    && /class="pdfdesk-act pdfdesk-act-again"[^>]*data-pdfdesk-action="scaffold-steps"/u.test(bothModesText))
  ok('a repeated mode for one heading is still drawn only once',
    (await renderMarkdownFragment(scaffoldMarkdown, {
      ...scaffoldOptions,
      scaffolds: [
        { headingIndex: 0, mode: 'same', steps: scaffolds[0].steps },
        { headingIndex: 0, mode: 'same', steps: [{ title: '3.1.9 重复', statement: '不应出现。', proof: '' }] },
      ],
    })).scaffolded === 1)

  const scaffoldHtml = await renderMarkdownHtml(scaffoldMarkdown, { title: '拆解', ...scaffoldOptions, bridge: true, scaffolds })
  const plainHtml = await renderMarkdownHtml(scaffoldMarkdown, { title: '拆解', ...scaffoldOptions, bridge: true })
  ok('the icon-only 重新生成 circle and the wider summary reserve ship with the break-down stylesheet',
    /\.pdfdesk-doc \.pdfdesk-scaffold-head > \.pdfdesk-act-group > \.pdfdesk-act-again \{\s*width: 22px; height: 22px; padding: 0; border-radius: 50%; \}/u.test(scaffoldHtml)
    && /\.pdfdesk-doc \.pdfdesk-scaffold-fold > summary \{[^}]*padding-right: 182px;/u.test(scaffoldHtml))
  ok('the document ships the break-down stylesheet only when it renders one',
    scaffoldHtml.includes('.pdfdesk-scaffold-fold > summary') && scaffoldHtml.includes('.pdfdesk-scaffold-proof')
    && !plainHtml.includes('pdfdesk-scaffold'))
  ok('the print stylesheet expands the folds and drops the screen markers',
    scaffoldHtml.includes('.pdfdesk-scaffold-fold > summary::before,\n  .pdfdesk-doc .pdfdesk-scaffold-proof > summary::before { content: none; }')
    && scaffoldHtml.includes('document.querySelectorAll(\'details\')'))
  ok('the break-down region ships no script of its own',
    (scaffoldHtml.match(/<script>/gu) ?? []).length === 3)

  // ---- iframe bridge (N6b-3) ----------------------------------------------
  // The bridge is the page half of the cross-document link: a card/section click
  // reports an address to the parent pane, and a focus message from the parent
  // scrolls to that card. It is gated — only a caller that asks for
  // `bridge: true` (the note and artifact pages) gets it, so the print page
  // keeps its single print script. The script is fixed text: these checks read
  // it out of the document and run it in a tiny fake DOM.
  const bridgeMarkdown = [
    '# 桥',
    '',
    '> [!说明] 卡片甲',
    '> 甲正文',
    '',
    '## 1. 第一题',
    '',
    '**题.** 求 $x$。',
  ].join('\n')
  const bridgedHtml = await renderMarkdownHtml(bridgeMarkdown, {
    title: '桥',
    callouts: [{ address: 's-1', anchorId: true }],
    headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
    bridge: true,
  })
  const bridgeScript = bridgeScriptOf(bridgedHtml)
  ok('bridge:true ships the print helper, fixed bridge and independent inner-scroll reporter as the only three scripts',
    (bridgedHtml.match(/<script>/gu) ?? []).length === 3
    && (bridgedHtml.match(/<\/script>/gu) ?? []).length === 3
    && bridgedHtml.indexOf("addEventListener('beforeprint'") < bridgedHtml.indexOf("'pdfdesk:open-address'"))
  ok('without bridge the document keeps its single print script',
    (html.match(/<script>/gu) ?? []).length === 1
    && !html.includes('pdfdesk:open-address') && !html.includes('pdfdesk:focus-address'))
  ok('the bridge is the same fixed text in every document that asks for it',
    bridgeScript === bridgeScriptOf(await renderMarkdownHtml('## 别的\n\n正文', { title: '别的', bridge: true })))
  ok('the bridge declares the one message protocol and the P4 address rule',
    bridgeScript.includes("'pdfdesk:open-address'") && bridgeScript.includes("'pdfdesk:focus-address'")
    && bridgeScript.includes("'pdfdesk:act'") && bridgeScript.includes("'[data-pdfdesk-action]'")
    && bridgeScript.includes('/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/')
    && bridgeScript.includes('window.parent.postMessage') && bridgeScript.includes('scrollIntoView'))
  // 2026-12-14 (scope fix): the 习题 circle's run travels like `blocks` does —
  // read from the button, validated by the page's own rule, posted with the act.
  ok('the bridge forwards the 习题 circle\'s run to the pane',
    bridgeScript.includes("getAttribute('data-pdfdesk-exercises')")
    && bridgeScript.includes('message.exercises = exercises')
    && bridgeScript.includes('var EXERCISES = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}'), bridgeScript)
  ok('the bridge carries no eval, storage, outer URL or HTML sink',
    !/\beval\b|localStorage|sessionStorage|document\.cookie|innerHTML|https?:|fetch\(|XMLHttpRequest|import\(/u
      .test(bridgeScript), bridgeScript)
  // `preventDefault` belongs to the action button only: it must appear after the
  // button selector, never in the address/section click path above it.
  ok('the bridge cancels only the action button click',
    bridgeScript.indexOf('preventDefault') > bridgeScript.indexOf("var ACT_CLICKABLE"))
  ok('the bridge does not change the anchors the body already renders',
    article(bridgedHtml).includes('id="addr-s-1"')
    && article(bridgedHtml).includes('<a id="addr-thm-exr-1"></a>\n<h2 id="1-第一题" data-pdfdesk-address="thm-exr-1">'))
  const bridgedFragment = await renderMarkdownFragment(bridgeMarkdown, { bridge: true })
  ok('the fragment never ships a script, even when bridge is passed',
    !bridgedFragment.body.includes('<script') && !bridgedFragment.body.includes('pdfdesk:'))

  {
    const cardBody = fakeElement({ tag: 'p' })
    const card = fakeElement({
      tag: 'div',
      attrs: { class: 'pdfdesk-co pdfdesk-co--remark', id: 'addr-s-1', 'data-pdfdesk-address': 's-1' },
    })
    cardBody.parent = card
    const cardTitle = fakeElement({ tag: 'p', attrs: { class: 'pdfdesk-co-title' }, parent: card })
    const cardSummary = fakeElement({ tag: 'summary', attrs: { class: 'pdfdesk-co-title' }, parent: card })
    const linkToOther = fakeElement({ tag: 'a', attrs: { href: '#addr-s-2' }, parent: cardBody })
    const plainText = fakeElement({ tag: 'p', parent: null })
    const heading = fakeElement({ tag: 'h2', attrs: { 'data-pdfdesk-address': 'thm-exr-1' } })
    const badHeading = fakeElement({ tag: 'h2', attrs: { 'data-pdfdesk-address': '坏 地址' } })
    const emptyLink = fakeElement({ tag: 'a', attrs: { href: '#addr-' }, parent: null })
    const harness = bridgeHarness(bridgeScript, {
      anchors: new Map([['addr-s-1', card], ['addr-thm-exr-1', heading]]),
    })

    harness.click(cardTitle)
    ok('a card title click reports its address to the parent pane',
      harness.posted.length === 1 && harness.posted[0].type === 'pdfdesk:open-address'
      && harness.posted[0].address === 's-1', harness.posted)
    harness.click(cardSummary)
    ok('a folded card summary reports the same address',
      harness.posted.length === 2 && harness.posted[1].address === 's-1')
    harness.click(heading)
    ok('a section heading click reports its address too',
      harness.posted.length === 3 && harness.posted[2].address === 'thm-exr-1')
    const linkEvent = harness.click(linkToOther)
    ok('an #addr- link reports its target, not the card it sits in',
      harness.posted.length === 4 && harness.posted[3].address === 's-2')
    ok('an #addr- link keeps its default same-document jump',
      linkEvent.prevented === 0 && linkEvent.stopped === 0)
    harness.click(plainText)
    ok('a click on plain body text reports nothing', harness.posted.length === 4, harness.posted)
    harness.click(badHeading)
    ok('a card with an invalid address reports nothing', harness.posted.length === 4)
    harness.click(emptyLink)
    ok('an empty #addr- link reports nothing', harness.posted.length === 4)

    // The action half of the box: one click on the `::: stmt` button posts the
    // frozen `pdfdesk:act` message with the box's own text, and cancels both the
    // default action and the bubble so an enclosing `#addr-` jump cannot fire.
    const actBox = fakeElement({
      tag: 'div',
      attrs: { class: 'pdfdesk-box pdfdesk-box-stmt' },
      text: '  题干\n求 $x$。\n\n给简单题  ',
    })
    const actButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act',
        'data-pdfdesk-action': 'simple-exercise',
        'data-pdfdesk-address': 'thm-exr-1',
      },
      parent: actBox,
      text: '给简单题',
    })
    const actHarness = bridgeHarness(bridgeScript)
    const actEvent = actHarness.click(actButton)
    ok('an action button click reports pdfdesk:act with the address and the box text',
      actHarness.posted.length === 1 && actHarness.posted[0].type === 'pdfdesk:act'
      && actHarness.posted[0].action === 'simple-exercise' && actHarness.posted[0].address === 'thm-exr-1'
      && actHarness.posted[0].text === '题干 求 $x$。', actHarness.posted)
    ok('the action button click cancels its default action and its bubble',
      actEvent.prevented === 1 && actEvent.stopped === 1)

    const longBox = fakeElement({ tag: 'div', attrs: { class: 'pdfdesk-box' }, text: 'x'.repeat(5000) })
    const longButton = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-act', 'data-pdfdesk-action': 'simple-exercise', 'data-pdfdesk-address': 's-9' },
      parent: longBox,
    })
    const longHarness = bridgeHarness(bridgeScript)
    longHarness.click(longButton)
    ok('the action text is cut at 4000 characters',
      longHarness.posted.length === 1 && longHarness.posted[0].text.length === 4000,
      longHarness.posted.length === 1 ? longHarness.posted[0].text.length : longHarness.posted)

    const emojiBox = fakeElement({ tag: 'div', attrs: { class: 'pdfdesk-box' }, text: '😀'.repeat(5000) })
    const emojiButton = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-act', 'data-pdfdesk-action': 'simple-exercise', 'data-pdfdesk-address': 's-8' },
      parent: emojiBox,
    })
    const emojiHarness = bridgeHarness(bridgeScript)
    emojiHarness.click(emojiButton)
    ok('the cut counts characters, not UTF-16 units',
      emojiHarness.posted.length === 1
      && Array.from(emojiHarness.posted[0].text).length === 4000
      && Array.from(emojiHarness.posted[0].text).every(char => char === '😀'))

    const loneButton = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-act', 'data-pdfdesk-action': 'simple-exercise', 'data-pdfdesk-address': 's-1' },
    })
    const loneHarness = bridgeHarness(bridgeScript)
    const loneEvent = loneHarness.click(loneButton)
    ok('a button outside a .pdfdesk-box reports nothing and is not cancelled',
      loneHarness.posted.length === 0 && loneEvent.prevented === 0)

    const badActionButton = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-act', 'data-pdfdesk-action': 'Bad Action!', 'data-pdfdesk-address': 's-1' },
      parent: actBox,
    })
    const badAddressButton = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-act', 'data-pdfdesk-action': 'simple-exercise', 'data-pdfdesk-address': '坏 地址' },
      parent: actBox,
    })
    const guardHarness = bridgeHarness(bridgeScript)
    guardHarness.click(badActionButton)
    guardHarness.click(badAddressButton)
    ok('an invalid action or address posts nothing', guardHarness.posted.length === 0, guardHarness.posted)

    // A note card is the other container the button can live in.
    const noteCard = fakeElement({
      tag: 'div',
      attrs: { class: 'pdfdesk-co pdfdesk-co--theorem', id: 'addr-thm-thm-1.1', 'data-pdfdesk-address': 'thm-thm-1.1' },
      text: '定理 1.1 定理内容。',
    })
    const noteCardButton = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-act', 'data-pdfdesk-action': 'simple-exercise', 'data-pdfdesk-address': 'thm-thm-1.1' },
      parent: noteCard,
    })
    const noteCardHarness = bridgeHarness(bridgeScript)
    noteCardHarness.click(noteCardButton)
    ok('a note-card button reports the card text',
      noteCardHarness.posted.length === 1 && noteCardHarness.posted[0].type === 'pdfdesk:act'
      && noteCardHarness.posted[0].text === '定理 1.1 定理内容。', noteCardHarness.posted)
    // 2026-12-14 (T-105): the Q&A card's 「跳到这条回答」 button is a plain action
    // button (the link form had no working click), so it goes through the one
    // act path and names its card address.
    const chatButton = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-chat-jump', 'data-pdfdesk-action': 'open-chat', 'data-pdfdesk-address': 'thm-ex-1' },
      parent: noteCard,
      text: '跳到这条回答',
    })
    const chatHarness = bridgeHarness(bridgeScript)
    const chatEvent = chatHarness.click(chatButton)
    ok('the 跳到这条回答 button reports one open-chat act for its card address',
      chatHarness.posted.length === 1 && chatHarness.posted[0].type === 'pdfdesk:act'
      && chatHarness.posted[0].action === 'open-chat' && chatHarness.posted[0].address === 'thm-ex-1'
      && chatEvent.prevented === 1, chatHarness.posted)

    // An exercise box draws three short-name buttons, so the text the pane
    // receives must lose all three labels — not only the one that was clicked.
    const trioBox = fakeElement({
      tag: 'div',
      attrs: { class: 'pdfdesk-box pdfdesk-box-stmt' },
      text: '题干\n求 $x$。\n同逻辑按逻辑自动',
    })
    const trioGroup = fakeElement({ tag: 'span', attrs: { class: 'pdfdesk-act-group' }, parent: trioBox })
    const trioButtons = ['同逻辑', '按逻辑', '自动'].map((label, index) => fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act',
        'data-pdfdesk-action': ['scaffold-same', 'scaffold-steps', 'scaffold-auto'][index],
        'data-pdfdesk-address': 'thm-exr-1',
      },
      parent: trioGroup,
      text: label,
    }))
    const trioHarness = bridgeHarness(bridgeScript)
    trioHarness.click(trioButtons[1])
    ok('a three-button box sends its text without any of the three labels',
      trioHarness.posted.length === 1 && trioHarness.posted[0].action === 'scaffold-steps'
      && trioHarness.posted[0].text === '题干 求 $x$。', trioHarness.posted)

    // N2b: a block's 隐藏/恢复 control names the block in the message, and a
    // linked exercise card carries the stem of the product it opens. Both fields
    // are optional and re-validated, so a page cannot push an id or a path the
    // Host would refuse.
    const pruneCard = fakeElement({
      tag: 'div',
      attrs: {
        class: 'pdfdesk-co pdfdesk-co--theorem',
        id: 'addr-thm-thm-1.1',
        'data-pdfdesk-address': 'thm-thm-1.1',
      },
      text: '定理 1.1\n条件一条',
    })
    const hideButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act pdfdesk-act-block',
        'data-pdfdesk-action': 'hide-block',
        'data-pdfdesk-address': 'thm-thm-1.1',
        'data-pdfdesk-block': 'blk-12',
      },
      parent: pruneCard,
      text: '隐',
    })
    const hideHarness = bridgeHarness(bridgeScript)
    hideHarness.click(hideButton)
    ok('a hide-block button sends its block id and no product stem',
      hideHarness.posted.length === 1
      && hideHarness.posted[0].type === 'pdfdesk:act'
      && hideHarness.posted[0].action === 'hide-block'
      && hideHarness.posted[0].address === 'thm-thm-1.1'
      && hideHarness.posted[0].block === 'blk-12'
      && !('link' in hideHarness.posted[0]), hideHarness.posted)

    const badBlockButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act pdfdesk-act-block',
        'data-pdfdesk-action': 'restore-block',
        'data-pdfdesk-address': 'thm-thm-1.1',
        'data-pdfdesk-block': 'blk-1" onmouseover="x',
      },
      parent: pruneCard,
    })
    const badBlockHarness = bridgeHarness(bridgeScript)
    badBlockHarness.click(badBlockButton)
    ok('a block id outside the accepted shape is dropped from the message',
      badBlockHarness.posted.length === 1 && !('block' in badBlockHarness.posted[0]),
      badBlockHarness.posted)

    // 2026-12-14 (片 I): an example run's group action carries every block it
    // prunes in one comma-separated field, so the pane can write the whole run in
    // one notebook request. The bridge forwards it only in the route's own shape.
    const groupCard = fakeElement({
      tag: 'div',
      attrs: { class: 'pdfdesk-co pdfdesk-co--example', 'data-pdfdesk-address': 'thm-ex-1.1' },
      text: '例 1.1 甲\n怎么用甲。',
    })
    const groupActButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act',
        'data-pdfdesk-action': 'hide-example-group',
        'data-pdfdesk-address': 'thm-ex-1.1',
        'data-pdfdesk-blocks': 'blk-1,blk-2,blk-3',
      },
      parent: groupCard,
      text: '全部隐藏',
    })
    const groupHarness = bridgeHarness(bridgeScript)
    groupHarness.click(groupActButton)
    ok('an example-group press forwards the whole block list in one field',
      groupHarness.posted.length === 1
      && groupHarness.posted[0].action === 'hide-example-group'
      && groupHarness.posted[0].blocks === 'blk-1,blk-2,blk-3', groupHarness.posted)
    const badGroupButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act',
        'data-pdfdesk-action': 'restore-example-group',
        'data-pdfdesk-address': 'thm-ex-1.1',
        'data-pdfdesk-blocks': 'blk-1,../etc',
      },
      parent: groupCard,
      text: '全部恢复',
    })
    const badGroupHarness = bridgeHarness(bridgeScript)
    badGroupHarness.click(badGroupButton)
    ok('a malformed block list is dropped from the message',
      badGroupHarness.posted.length === 1 && !('blocks' in badGroupHarness.posted[0]),
      badGroupHarness.posted)

    // 2026-12-14 (片 II): a folded run's head row only folds it. The press finds
    // the run's own `<details>` by the shared key, closes them all when all of
    // them are open and opens them all otherwise — and it is the one page action
    // that posts nothing at all, because a fold writes no notebook block.
    const runFolds = [0, 1, 2].map(() => {
      const fold = fakeElement({ tag: 'details', attrs: { class: 'pdfdesk-co pdfdesk-co--example', 'data-pdfdesk-run': 'blk-1' } })
      fold.open = false
      return fold
    })
    const runHeadButton = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-act', 'data-pdfdesk-action': 'toggle-example-group', 'data-pdfdesk-run': 'blk-1' },
      text: '全部展开',
    })
    const runHeadHarness = bridgeHarness(bridgeScript)
    const runHeadEvent = runHeadHarness.click(runHeadButton)
    ok('an example run\'s head press opens every card of the run and posts nothing',
      runHeadHarness.posted.length === 0
      && runFolds.every(fold => fold.open === true)
      && runHeadButton.textContent === '全部收起'
      && runHeadEvent.prevented === 1, runHeadHarness.posted)
    runHeadHarness.click(runHeadButton)
    ok('a second press closes the whole run again and names it so',
      runHeadHarness.posted.length === 0
      && runFolds.every(fold => fold.open === false)
      && runHeadButton.textContent === '全部展开'
      && runHeadButton.attrs.title === '全部展开', runHeadHarness.posted)
    // A run the page cannot reach must not be renamed: the press is a no-op.
    const strayHeadButton = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-act', 'data-pdfdesk-action': 'toggle-example-group', 'data-pdfdesk-run': 'blk-9' },
      text: '全部展开',
    })
    const strayHarness = bridgeHarness(bridgeScript)
    strayHarness.click(strayHeadButton)
    const badRunHead = fakeElement({
      tag: 'button',
      attrs: { class: 'pdfdesk-act', 'data-pdfdesk-action': 'toggle-example-group', 'data-pdfdesk-run': 'blk-1" onmouseover="x' },
      text: '全部展开',
    })
    strayHarness.click(badRunHead)
    ok('a head whose run names nothing, or names it in the wrong shape, does nothing',
      strayHarness.posted.length === 0 && strayHeadButton.textContent === undefined
      && badRunHead.textContent === undefined && runFolds.every(fold => fold.open === false),
      strayHarness.posted)

    // 2026-12-14: the answer block's 重新生成 repeats one of the two generating
    // actions; the press carries which one, and only those two values travel.
    const againButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act',
        'data-pdfdesk-action': 'answer-again',
        'data-pdfdesk-address': 'thm-thm-1.1',
        'data-pdfdesk-answer': 'walk',
        'data-pdfdesk-block': 'blk-12',
      },
      parent: pruneCard,
    })
    const againHarness = bridgeHarness(bridgeScript)
    againHarness.click(againButton)
    ok('an answer-again press sends the answer kind and the block it replaces',
      againHarness.posted.length === 1
      && againHarness.posted[0].action === 'answer-again'
      && againHarness.posted[0].answer === 'walk'
      && againHarness.posted[0].block === 'blk-12', againHarness.posted)
    const badAgainButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act',
        'data-pdfdesk-action': 'answer-again',
        'data-pdfdesk-address': 'thm-thm-1.1',
        'data-pdfdesk-answer': 'bogus',
        'data-pdfdesk-block': 'blk-12',
      },
      parent: pruneCard,
    })
    const badAgainHarness = bridgeHarness(bridgeScript)
    badAgainHarness.click(badAgainButton)
    ok('an answer kind outside walk/check is dropped from the message',
      badAgainHarness.posted.length === 1 && !('answer' in badAgainHarness.posted[0]),
      badAgainHarness.posted)

    // A linked exercise card is its own control: the click lands on the card
    // (or on its title, which is inside it) and must report one act — never an
    // address jump as well.
    const linkCard = fakeElement({
      tag: 'div',
      attrs: {
        class: 'pdfdesk-co pdfdesk-co--solution',
        id: 'addr-thm-exr-3.1',
        'data-pdfdesk-address': 'thm-exr-3.1',
        'data-pdfdesk-action': 'open-exercise',
        'data-pdfdesk-link': '习题3.1 解答',
      },
      text: '习题\n结果一',
    })
    const linkTitle = fakeElement({ tag: 'p', attrs: { class: 'pdfdesk-co-title' }, parent: linkCard })
    const linkHarness = bridgeHarness(bridgeScript)
    linkHarness.click(linkTitle)
    ok('a linked exercise card reports one act with its stem, not an address',
      linkHarness.posted.length === 1
      && linkHarness.posted[0].type === 'pdfdesk:act'
      && linkHarness.posted[0].action === 'open-exercise'
      && linkHarness.posted[0].address === 'thm-exr-3.1'
      && linkHarness.posted[0].link === '习题3.1 解答', linkHarness.posted)
    const badLinkCard = fakeElement({
      tag: 'div',
      attrs: {
        class: 'pdfdesk-co pdfdesk-co--solution',
        'data-pdfdesk-address': 'thm-exr-3.2',
        'data-pdfdesk-action': 'open-exercise',
        'data-pdfdesk-link': '../../etc/passwd',
      },
      text: '习题',
    })
    const badLinkHarness = bridgeHarness(bridgeScript)
    badLinkHarness.click(badLinkCard)
    ok('a stem carrying path punctuation is dropped from the message',
      badLinkHarness.posted.length === 1 && !('link' in badLinkHarness.posted[0])
      && badLinkHarness.posted[0].address === 'thm-exr-3.2', badLinkHarness.posted)
    const openNoteButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act',
        'data-pdfdesk-action': 'open-note',
        'data-pdfdesk-address': 'thm-exr-3',
      },
      parent: fakeElement({ tag: 'div', attrs: { class: 'pdfdesk-box pdfdesk-box-stmt' }, text: '题干' }),
      text: '看笔记',
    })
    const openNoteHarness = bridgeHarness(bridgeScript)
    openNoteHarness.click(openNoteButton)
    ok('an open-note button sends its address and nothing else optional',
      openNoteHarness.posted.length === 1
      && openNoteHarness.posted[0].action === 'open-note'
      && openNoteHarness.posted[0].address === 'thm-exr-3'
      && !('block' in openNoteHarness.posted[0]) && !('link' in openNoteHarness.posted[0]),
      openNoteHarness.posted)

    const focus = bridgeHarness(bridgeScript, {
      anchors: new Map([['addr-thm-exr-1', heading]]),
    })
    focus.message({ type: 'pdfdesk:focus-address', address: 'thm-exr-1' })
    ok('a focus message scrolls to the matching anchor',
      heading.scrolled !== null && heading.scrolled.block === 'start', heading.scrolled)
    heading.scrolled = null
    // Two message listeners — the focus one and the restore one — and neither
    // may act on the other's messages.
    const messageCount = focus.listeners.message.length
    focus.message({ type: 'pdfdesk:focus-address', address: '坏 地址' })
    focus.message({ type: 'pdfdesk:focus-address', address: 'thm-exr-9' })
    focus.message({ type: 'pdfdesk:open-address', address: 'thm-exr-1' })
    focus.message('不是对象')
    focus.message(null)
    ok('only a valid focus address with a matching anchor scrolls',
      heading.scrolled === null && messageCount === 2, heading.scrolled)
    focus.message({ type: 'pdfdesk:restore-scroll', top: 400 })
    ok('the focus listener ignores a restore message', heading.scrolled === null, heading.scrolled)

    // The scroll half: the page reports where the reader is (at most one report
    // per animation frame, never the same position twice) and applies a restore
    // the parent sends, clamped to its own height.
    const scrolling = { scrollTop: 0, scrollHeight: 5000, clientHeight: 800 }
    const scrollHarness = bridgeHarness(bridgeScript, { scrollingElement: scrolling })
    scrolling.scrollTop = 1234
    scrollHarness.scroll()
    ok('a scroll reports the page position to the parent',
      scrollHarness.posted.length === 1 && scrollHarness.posted[0].type === 'pdfdesk:scroll'
      && scrollHarness.posted[0].top === 1234, scrollHarness.posted)
    scrollHarness.scroll()
    ok('a position that already went out is not sent again', scrollHarness.posted.length === 1)
    scrolling.scrollTop = 2000
    scrollHarness.scroll()
    ok('the next position is reported',
      scrollHarness.posted.length === 2 && scrollHarness.posted[1].top === 2000, scrollHarness.posted)
    const scrollMessageCount = scrollHarness.posted.length
    scrollHarness.message({ type: 'pdfdesk:restore-scroll', top: 1500 })
    ok('a restore message puts the page back where it was',
      scrolling.scrollTop === 1500, scrolling.scrollTop)
    ok('a restore message alone posts nothing — only a real scroll does',
      scrollHarness.posted.length === scrollMessageCount, scrollHarness.posted)
    scrollHarness.message({ type: 'pdfdesk:restore-scroll', top: 99999 })
    ok('a restore beyond the page is clamped to its height', scrolling.scrollTop === 4200, scrolling.scrollTop)
    scrollHarness.scroll()
    ok('the clamped place is reported back, so the parent stores what the page shows',
      scrollHarness.posted.length === scrollMessageCount + 1
      && scrollHarness.posted[scrollMessageCount].top === 4200, scrollHarness.posted)
    scrollHarness.message({ type: 'pdfdesk:restore-scroll', top: -5 })
    ok('a negative restore puts the page at its top', scrolling.scrollTop === 0, scrolling.scrollTop)
    scrollHarness.message({ type: 'pdfdesk:restore-scroll', top: '900' })
    ok('a restore without a number is ignored', scrolling.scrollTop === 0, scrolling.scrollTop)
    scrolling.scrollHeight = 5000
    scrollHarness.message({ type: 'pdfdesk:restore-scroll', top: 6000 })
    scrolling.scrollHeight = 9000
    scrollHarness.flush()
    ok('a restore retries after the page grows, so a temporarily clamped exercise reaches its saved place',
      scrolling.scrollTop === 6000, scrolling.scrollTop)
    scrolling.scrollTop = 0
    scrollHarness.message({ type: 'pdfdesk:focus-address', address: 'thm-exr-1' })
    scrollHarness.message({ type: 'pdfdesk:scroll', top: 10 })
    ok('neither a focus message nor a page-shaped one moves the page',
      scrolling.scrollTop === 0 && scrollHarness.posted.length === scrollMessageCount + 1,
      scrollHarness.posted)
    ok('the bridge declares the two scroll messages',
      bridgeScript.includes("'pdfdesk:scroll'") && bridgeScript.includes("'pdfdesk:restore-scroll'")
      && bridgeScript.includes('SCROLL_TYPE') && bridgeScript.includes('RESTORE_TYPE'))

    // The selection half (2026-12-13): a finished text selection reports its
    // text and the nearest addressed ancestor, at most once per 200 ms. An
    // empty selection is never reported, and the report adds no script tag.
    const quotedCard = fakeElement({ tag: 'div', attrs: { 'data-pdfdesk-address': 's-1' } })
    const quotedBody = fakeElement({ tag: 'p', parent: quotedCard })
    const plainBody = fakeElement({ tag: 'p' })
    const selectHarness = bridgeHarness(bridgeScript, {
      selection: fakeSelection({ text: '  设 f 在 [a,b]\n上连续  ', anchor: quotedBody }),
    })
    ok('the bridge declares the selection message and its 200 ms gap',
      bridgeScript.includes("'pdfdesk:selection'") && /SELECT_GAP = 200/u.test(bridgeScript)
      && bridgeScript.includes('mouseup'), bridgeScript.slice(0, 200))
    selectHarness.mouseup()
    ok('a finished selection reports its text and the nearest address',
      selectHarness.posted.length === 1
      && JSON.stringify(selectHarness.posted[0]) === JSON.stringify({
        type: 'pdfdesk:selection', text: '设 f 在 [a,b] 上连续', address: 's-1',
      }), selectHarness.posted)
    selectHarness.mouseup()
    ok('a second selection inside the 200 ms window is throttled',
      selectHarness.posted.length === 1, selectHarness.posted)
    selectHarness.clock.now += 200
    selectHarness.mouseup()
    ok('the next selection after the gap is reported',
      selectHarness.posted.length === 2, selectHarness.posted)
    const emptyHarness = bridgeHarness(bridgeScript, {
      selection: fakeSelection({ text: '', anchor: quotedBody }),
    })
    emptyHarness.mouseup()
    ok('a collapsed selection (a plain click) reports nothing', emptyHarness.posted.length === 0, emptyHarness.posted)
    const plainHarness = bridgeHarness(bridgeScript, {
      selection: fakeSelection({ text: '没有地址的一段', anchor: plainBody }),
    })
    plainHarness.mouseup()
    ok('a passage outside any addressed element reports an empty address',
      plainHarness.posted.length === 1 && plainHarness.posted[0].address === '', plainHarness.posted)
    ok('the selection report adds no script tag and no second listener set',
      (bridgedHtml.match(/<script>/gu) ?? []).length === 3
      && (bridgedHtml.match(/pdfdesk:selection/gu) ?? []).length === 1,
      (bridgedHtml.match(/pdfdesk:selection/gu) ?? []).length)

    const standalone = bridgeHarness(bridgeScript, { inIframe: false })
    ok('outside an iframe the bridge registers nothing and posts nothing',
      standalone.listeners.click.length === 0 && standalone.listeners.message.length === 0
      && standalone.listeners.scroll.length === 0 && standalone.listeners.mouseup.length === 0
      && standalone.posted.length === 0)
  }

  // ---- the existing print-page route wiring -------------------------------
  const artifactDir = join(work, '产物')
  await mkdir(join(artifactDir, 'b01', 'c01'), { recursive: true })
  await writeFile(join(artifactDir, 'b01', 'c01', '笔记.md'),
    '# 路由\n\n> [!答案]- 习题\n> $42$\n\n| a | b |\n| - | - |\n| $x$ | $|G|$ |\n\n![图](图.png)\n')
  await writeFile(join(artifactDir, 'b01', 'c01', '图.png'), TINY_PNG)
  const printRoute = createChapterRoutes({
    config: { artifactDir },
    options: {},
    catalog: async () => ({ books: [{ id: 'b01', chapters: [{ code: 'c01' }] }] }),
    activeLibrary: async () => ({ artifactDir }),
    mutationBody: async () => ({ book: 'b01', code: 'c01', name: '笔记.md' }),
  }).find(item => item.path.endsWith('/print-page'))
  const response = {
    writableEnded: false,
    destroyed: false,
    status: 0,
    headers: {},
    writeHead(status, headers) { this.status = status; this.headers = headers },
    end(body) { this.body = body; this.writableEnded = true },
  }
  await printRoute.handler({ method: 'POST' }, response, new URL('http://localhost/pdfdesk/print-page'))
  const payload = JSON.parse(response.body)
  ok('print-page route keeps its {ok,title,html} contract', response.status === 200
    && JSON.stringify(Object.keys(payload)) === '["ok","title","html"]' && payload.title === '笔记.md',
  JSON.stringify({ status: response.status, keys: Object.keys(payload) }))
  const routed = payload.html ?? ''
  const routedBody = article(routed)
  ok('print-page route renders with the artifact dir for images',
    routed.startsWith('<!doctype html>') && routedBody.includes('data:image/png;base64,')
    && routedBody.includes('class="katex"') && (routedBody.match(/<td>/gu) ?? []).length === 2
    && !/(?:src|url\()https?:/u.test(routed))
  ok('print-page route never ships the bridge script',
    (routed.match(/<script>/gu) ?? []).length === 1 && !routed.includes('pdfdesk:open-address'))

  // ---- real artifact: embedded excerpt from a library note ---------------
  // Excerpt from `Serre表示论 第六章 6.2 笔记.md` (2026-12-11): the callout,
  // `$$` and `==…==` shapes the model actually writes.
  const realExcerpt = [
    '> [!情景] 分解的出发点（p.48）',
    '> 取 $K=\\mathbb{C}$（任何特征 $0$ 的代数闭域都行）。设 $\\rho_i:G\\to GL(W_i)$ 是互不同构的不可约表示。',
    '',
    '> [!定理] 命题 10（p.48）',
    '> 上面定义的 $\\hat\\rho$ 是同构。',
    '> $$\\hat\\rho(a+bt)=(a+b,\\ a-b)\\in\\mathbb{C}\\times\\mathbb{C}.$$',
    '',
    '> [!证明] 命题 10（p.48）',
    '> 接上例。==$\\hat\\rho$ 是满射，再比维数==。',
    '',
    '> [!例子] 命题 11 的最小实例：$C_3$（p.49）',
    '> $G=C_3=\\{1,t,t^2\\}$，$\\omega=e^{2\\pi i/3}$。',
  ].join('\n')
  const real = await renderMarkdownHtml(realExcerpt, { title: '真实片段', assetDir: work })
  const realBody = article(real)
  ok('real excerpt: four callouts render', (realBody.match(/class="pdfdesk-co /gu) ?? []).length === 4)
  ok('real excerpt: math and highlight survive', realBody.includes('class="katex"')
    && realBody.includes('<mark class="pdfdesk-mark">')
    && realBody.includes('mathbb'))
  ok('real excerpt: proof ends with □ and no box', realBody.includes('pdfdesk-co--proof')
    && realBody.includes('□'))
  ok('real excerpt: no script and no network reference', !realBody.includes('<script')
    && !/(?:src|href)="https?:/u.test(real) && !/<a href="(?!#)/u.test(realBody))

  // ---- real artifact: a repo document ------------------------------------
  const features = await readFile(new URL('../docs/features.md', import.meta.url), 'utf8')
  const repoDoc = await renderMarkdownHtml(features, { title: 'features' })
  const repoBody = article(repoDoc)
  ok('repo doc: headings, table and TOC', repoBody.includes('<h1 id="功能全貌-features">')
    && repoBody.includes('<table>') && repoBody.includes('pdfdesk-toc'))
  ok('repo doc: no external resource reference', !/(?:src|url\()https?:/u.test(repoDoc))

  // ---- real artifacts from the local library (skipped when absent) ---------
  const library = await findLibrarySamples()
  if (library.note !== null) {
    const text = await readFile(library.note, 'utf8')
    const rendered = await renderMarkdownHtml(text, { title: '库内笔记', assetDir: dirname(library.note) })
    const noteBody = article(rendered)
    ok('library note: renders callouts and KaTeX', noteBody.includes('pdfdesk-co ')
      && noteBody.includes('class="katex"'))
    ok('library note: no script injection or network resources', !noteBody.includes('<script')
      && !/(?:src|url\()https?:/u.test(rendered) && !/<a href="(?!#)/u.test(noteBody))
    // The note page (`/pdfdesk/note-html`) describes every rendered callout, so
    // a real note can be rendered that way: this is the shape the button sees in
    // production, on a real library note rather than a synthetic one.
    const noteCalloutCount = (noteBody.match(/class="pdfdesk-co /gu) ?? []).length
    const noteFamilyCards = (noteBody.match(/class="pdfdesk-co pdfdesk-co--(?:theorem|definition|lemma|corollary|proposition|axiom|example)(?: pdfdesk-co--details)?"/gu) ?? []).length
    const noteDefinitionCards = (noteBody.match(/class="pdfdesk-co pdfdesk-co--definition(?: pdfdesk-co--details)?"/gu) ?? []).length
    const noteAsPage = await renderMarkdownHtml(text, {
      title: '库内笔记页',
      assetDir: dirname(library.note),
      callouts: Array.from({ length: noteCalloutCount }, (_, index) => ({
        address: `s-${index + 1}`,
        anchorId: true,
      })),
      bridge: true,
    })
    const notePageButtons = (article(noteAsPage).match(/class="pdfdesk-act"/gu) ?? []).length
    ok('library note as a note page: two buttons per addressed entry row except a definition (check only)',
      noteDefinitionCards > 0 && notePageButtons === noteFamilyCards * 2 - noteDefinitionCards,
      { noteFamilyCards, noteDefinitionCards, notePageButtons })
    console.log(`INFO  library note page: ${noteCalloutCount} cards, ${noteFamilyCards} theorem-family (${noteDefinitionCards} definition), ${notePageButtons} action buttons`)
    console.log(`INFO  library note: ${library.note} (${text.length} B → ${Buffer.byteLength(rendered)} B)`)
  } else {
    console.log('INFO  library note sample: not available on this machine')
  }
  if (library.image !== null) {
    const text = await readFile(library.image, 'utf8')
    const rendered = await renderMarkdownHtml(text, { title: '库内插图', assetDir: dirname(library.image) })
    ok('library note with a picture inlines it as a data URL', rendered.includes('src="data:image/'))
    console.log(`INFO  library image sample: ${library.image}`)
  } else {
    console.log('INFO  library image sample: not available on this machine')
  }

  // ---- real exercise products (bold 题./解. lead, no callout) --------------
  // The exercise products in the local library carry no `> [!…]` callout: the
  // problem starts with `**题.**` and the answer with `**解.**`. Render one or
  // two of them whole, so the shape the models actually write is covered.
  const exercises = await findExerciseSamples()
  if (exercises.length > 0) {
    for (const sample of exercises) {
      const name = sample.path.split(/[\\/]/u).pop()
      const rendered = await renderMarkdownHtml(sample.text, { title: name, assetDir: dirname(sample.path) })
      const sampleBody = article(rendered)
      const stems = (sampleBody.match(/pdfdesk-ex--stem/gu) ?? []).length
      const solutions = (sampleBody.match(/pdfdesk-ex--sol/gu) ?? []).length
      ok(`exercise sample ${name}: problem cards and folded answers`,
        stems > 0 && solutions > 0
        && !/<details class="pdfdesk-ex[^"]*">\s*<summary[^>]*>[^<]*<\/summary>\s*<\/details>/u.test(sampleBody),
        { stems, solutions })
      ok(`exercise sample ${name}: no external link or script`,
        !/(?:src|url\()https?:/u.test(rendered) && !/<a href="(?!#)/u.test(sampleBody)
        && !sampleBody.includes('<script'))
      console.log(`INFO  exercise sample: ${sample.path} (${sample.text.length} B → ${Buffer.byteLength(rendered)} B, ${stems} stems / ${solutions} solutions)`)
    }
  } else {
    console.log('INFO  exercise sample: not available on this machine')
  }

  // ---- figure cards open the illustration workbench (2026-12-15) -------------
  // A companion illustration's figure card is one whole-card control: the callout
  // carries `data-pdfdesk-figure` and `data-pdfdesk-action="ext-math-figure-open"`,
  // and its title row carries a native open button with the same attributes. Its
  // 隐藏/恢复 eye joins the same `.pdfdesk-act-group`, so the existing group CSS
  // (22px circles, 4px gap, 60px title reserve) lays the row out. Print and
  // no-bridge pages keep the old markup byte-for-byte.
  {
    const FIGURE_ID = 'fig-6f91ec74a5e346d9'
    const figureSource = [
      '# 笔记',
      '',
      '> [!图] 矩形上连续函数的含参积分连续性',
      '> ![图](fig-6f91ec74a5e346d9.svg)',
    ].join('\n')
    const figureDescriptor = {
      address: 'thm-thm-1', anchorId: true, block: 'blk-98', hidden: false, link: '', figure: FIGURE_ID,
    }
    const OPEN_TITLE = '在插图面板中打开'
    const FIGURE_ICON = actIcon('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/>'
      + '<path d="M21 15l-5-5L5 21"/>')
    const figureOpenMarkup = '<button type="button" class="pdfdesk-act pdfdesk-act-figure"'
      + ` data-pdfdesk-action="ext-math-figure-open" data-pdfdesk-address="thm-thm-1" data-pdfdesk-figure="${FIGURE_ID}"`
      + ` title="${OPEN_TITLE}" aria-label="${OPEN_TITLE}">${FIGURE_ICON}</button>`
    const figureHideMarkup = '<button type="button" class="pdfdesk-act pdfdesk-act-block"'
      + ' data-pdfdesk-action="hide-block" data-pdfdesk-address="thm-thm-1" data-pdfdesk-block="blk-98"'
      + ' title="隐藏这一块" aria-label="隐藏这一块">' + HIDE_ICON + '</button>'
    const figureHtml = await renderMarkdownHtml(figureSource, {
      title: '图卡', callouts: [figureDescriptor], bridge: true,
    })
    const figureBody = article(figureHtml)
    ok('a note page bridge ships the figure id rule',
      bridgeScript.includes('var FIGURE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;')
      && bridgeScript.includes("getAttribute('data-pdfdesk-figure')")
      && bridgeScript.includes('message.figure = figure'), bridgeScript.slice(0, 500))
    ok('a figure callout is a whole-card open action naming the illustration id',
      figureBody.includes('<div class="pdfdesk-co pdfdesk-co--figure" id="addr-thm-thm-1" data-pdfdesk-address="thm-thm-1"'
        + ' data-pdfdesk-action="ext-math-figure-open" data-pdfdesk-figure="fig-6f91ec74a5e346d9">'),
      figureBody.slice(0, 500))
    ok('the figure title row carries a keyboard-operable open button after the title',
      figureBody.includes('<p class="pdfdesk-co-title">矩形上连续函数的含参积分连续性</p>\n'
        + `<span class="pdfdesk-act-group">${figureOpenMarkup}`), figureBody.slice(0, 1400))
    ok('the open button is a native button with the whole action in title and aria-label',
      figureOpenMarkup.includes('type="button"') && figureOpenMarkup.includes(`title="${OPEN_TITLE}"`)
      && figureOpenMarkup.includes(`aria-label="${OPEN_TITLE}"`) && !figureOpenMarkup.includes('tabindex="-1"'),
      figureOpenMarkup)
    ok('the open and 隐藏 buttons share ONE action group, the eye keeping the right-most seat',
      figureBody.includes(`<span class="pdfdesk-act-group">${figureOpenMarkup}${figureHideMarkup}</span>`)
      && (figureBody.match(/class="pdfdesk-act-group"/gu) ?? []).length === 1
      && !figureBody.includes('</p>\n<button type="button" class="pdfdesk-act pdfdesk-act-block"'),
      figureBody.slice(0, 1600))
    ok('every action of the figure card is inside the group and the block eye still names its block',
      (figureBody.match(/class="pdfdesk-act pdfdesk-act-block"/gu) ?? []).length === 1
      && (figureBody.match(/class="pdfdesk-act pdfdesk-act-figure"/gu) ?? []).length === 1
      && (figureBody.match(/data-pdfdesk-block="blk-98"/gu) ?? []).length === 1, figureBody.slice(0, 1600))
    ok('the existing group CSS already sizes the figure row and reserves its 60px',
      /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-group,\n\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-block \{\n  top: calc\(var\(--co-pad-y\) \+ 1px\); right: calc\(var\(--co-pad-x\) \+ 4px\); \}/u.test(styleText)
      && /\.pdfdesk-doc \.pdfdesk-co > \.pdfdesk-act-group > \.pdfdesk-act \{ width: 22px; height: 22px; padding: 0;[^}]*border-radius: 50%; \}/u.test(styleText)
      && /\.pdfdesk-doc \.pdfdesk-co:has\(> \.pdfdesk-act-group\) > \.pdfdesk-co-title \{ padding-right: 60px; \}/u.test(styleText),
      styleText.split('\n').filter(line => line.includes('pdfdesk-co:has(> .pdfdesk-act-group)')).join('\n'))
    ok('a figure card reads as clickable wherever the pointer rests',
      /\.pdfdesk-doc \.pdfdesk-co\[data-pdfdesk-figure\] \{ cursor: pointer; \}/u.test(styleText))

    const figureRestoreMarkup = '<button type="button" class="pdfdesk-act pdfdesk-act-block"'
      + ' data-pdfdesk-action="restore-block" data-pdfdesk-address="thm-thm-1" data-pdfdesk-block="blk-98"'
      + ' title="恢复这一块" aria-label="恢复这一块">' + SHOW_ICON + '</button>'
    const figureHidden = await renderMarkdownFragment(figureSource, {
      actions: true, callouts: [{ ...figureDescriptor, hidden: true }],
    })
    ok('a hidden figure block keeps its open control and swaps the eye for 恢复 in the same group',
      /class="pdfdesk-co pdfdesk-co--figure pdfdesk-hidden"/u.test(figureHidden.body)
      && figureHidden.body.includes(`<span class="pdfdesk-act-group">${figureOpenMarkup}${figureRestoreMarkup}</span>`),
      figureHidden.body.slice(0, 1400))
    const figureNoBlock = await renderMarkdownFragment(figureSource, {
      actions: true, callouts: [{ ...figureDescriptor, block: '' }],
    })
    ok('a figure callout with no block id still opens the workbench from its one-button group',
      figureNoBlock.body.includes(`<span class="pdfdesk-act-group">${figureOpenMarkup}</span>`)
      && !figureNoBlock.body.includes('pdfdesk-act-block'), figureNoBlock.body.slice(0, 900))

    const figureNoActions = await renderMarkdownFragment(figureSource, { callouts: [figureDescriptor] })
    const withoutFigure = await renderMarkdownFragment(figureSource, {
      callouts: [{ address: 'thm-thm-1', anchorId: true, block: 'blk-98', hidden: false, link: '' }],
    })
    ok('a page without the bridge keeps the old figure markup byte-for-byte',
      figureNoActions.body === withoutFigure.body && !figureNoActions.body.includes('data-pdfdesk-figure')
      && !figureNoActions.body.includes('ext-math-figure-open') && !figureNoActions.body.includes('pdfdesk-act'),
      figureNoActions.body.slice(0, 700))
    const printedFigure = await printPageHtml('图卡打印', figureSource, {})
    ok('the print page knows nothing of the figure action',
      !article(printedFigure).includes('data-pdfdesk-figure') && !article(printedFigure).includes('ext-math-figure-open')
      && !article(printedFigure).includes('pdfdesk-act'))
    const badFigureIds = ['../evil', 'fig-a.svg', 'bad id', '1fig', 'a'.repeat(33), 'a/b', 'fig" onmouseover="x']
    const badFigureBodies = await Promise.all(badFigureIds.map(async figure => {
      const out = await renderMarkdownFragment(figureSource, {
        actions: true, callouts: [{ ...figureDescriptor, figure }],
      })
      return out.body
    }))
    const actionsWithoutFigure = await renderMarkdownFragment(figureSource, {
      actions: true, callouts: [{ address: 'thm-thm-1', anchorId: true, block: 'blk-98', hidden: false, link: '' }],
    })
    ok('an invalid figure id is dropped: markup equals the old no-figure card, with no injection',
      badFigureBodies.every(body => body === actionsWithoutFigure.body)
      && !badFigureBodies.some(body => body.includes('onmouseover')),
      badFigureIds.map((id, index) => [id, badFigureBodies[index] === actionsWithoutFigure.body]))
    const shortFigure = await renderMarkdownFragment(figureSource, {
      actions: true, callouts: [{ ...figureDescriptor, figure: 'a' }],
    })
    ok('a one-letter illustration id in the schema shape is accepted',
      shortFigure.body.includes('data-pdfdesk-figure="a"') && shortFigure.body.includes('pdfdesk-act-figure'),
      shortFigure.body.slice(0, 500))
    const theoremSource = '> [!定理] 定理 1.1\n> 正文'
    const theoremWithFigure = await renderMarkdownFragment(theoremSource, {
      actions: true,
      callouts: [{ address: 'thm-thm-1', anchorId: true, block: 'blk-1', hidden: false, link: '', figure: FIGURE_ID }],
    })
    const theoremWithout = await renderMarkdownFragment(theoremSource, {
      actions: true,
      callouts: [{ address: 'thm-thm-1', anchorId: true, block: 'blk-1', hidden: false, link: '' }],
    })
    ok('a figure field on a non-figure callout is ignored: the old card bytes stay',
      theoremWithFigure.body === theoremWithout.body
      && !theoremWithFigure.body.includes('data-pdfdesk-figure')
      && !theoremWithFigure.body.includes('ext-math-figure-open'),
      theoremWithFigure.body.slice(0, 700))

    // Run the shipped bridge against the attributes the page actually rendered:
    // the whole card and the open button post one figure-open act, a title click
    // no longer posts open-address, and the hide control is untouched.
    const figureCard = fakeElement({
      tag: 'div',
      attrs: {
        class: 'pdfdesk-co pdfdesk-co--figure',
        id: 'addr-thm-thm-1',
        'data-pdfdesk-address': 'thm-thm-1',
        'data-pdfdesk-action': 'ext-math-figure-open',
        'data-pdfdesk-figure': FIGURE_ID,
      },
      text: '矩形上连续函数的含参积分连续性',
    })
    const figureTitle = fakeElement({ tag: 'p', attrs: { class: 'pdfdesk-co-title' }, parent: figureCard })
    const figureImage = fakeElement({ tag: 'img', attrs: { class: 'pdfdesk-image' }, parent: figureCard })
    const figureOpenButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act pdfdesk-act-figure',
        'data-pdfdesk-action': 'ext-math-figure-open',
        'data-pdfdesk-address': 'thm-thm-1',
        'data-pdfdesk-figure': FIGURE_ID,
      },
      parent: figureCard,
    })
    const figureHideButton = fakeElement({
      tag: 'button',
      attrs: {
        class: 'pdfdesk-act pdfdesk-act-block',
        'data-pdfdesk-action': 'hide-block',
        'data-pdfdesk-address': 'thm-thm-1',
        'data-pdfdesk-block': 'blk-98',
      },
      parent: figureCard,
    })
    const figureBridge = bridgeHarness(bridgeScript)
    const figureCardEvent = figureBridge.click(figureTitle)
    const cardOpen = figureBridge.posted[0] ?? null
    ok('a figure card title click posts ONE figure-open act with address, figure and card text',
      figureBridge.posted.length === 1 && cardOpen !== null
      && cardOpen.type === 'pdfdesk:act' && cardOpen.action === 'ext-math-figure-open'
      && cardOpen.address === 'thm-thm-1' && cardOpen.figure === FIGURE_ID
      && cardOpen.text === '矩形上连续函数的含参积分连续性'
      && figureCardEvent.prevented === 1 && figureCardEvent.stopped === 1,
      figureBridge.posted)
    ok('a figure card title click no longer posts an open-address jump',
      figureBridge.posted.every(message => message.type !== 'pdfdesk:open-address'))
    figureBridge.click(figureImage)
    ok('a click on the figure image opens the same illustration',
      figureBridge.posted.length === 2 && JSON.stringify(figureBridge.posted[1]) === JSON.stringify(cardOpen),
      figureBridge.posted[1])
    figureBridge.click(figureOpenButton)
    ok('the keyboard open button posts the very same act as the card',
      figureBridge.posted.length === 3 && JSON.stringify(figureBridge.posted[2]) === JSON.stringify(cardOpen),
      figureBridge.posted[2])
    figureBridge.click(figureHideButton)
    ok('the hide control keeps reporting hide-block with its block and no figure field',
      figureBridge.posted.length === 4
      && figureBridge.posted[3].action === 'hide-block' && figureBridge.posted[3].block === 'blk-98'
      && figureBridge.posted[3].address === 'thm-thm-1' && !('figure' in figureBridge.posted[3])
      && !('link' in figureBridge.posted[3]), figureBridge.posted[3])
    const badFigureCard = fakeElement({
      tag: 'div',
      attrs: {
        class: 'pdfdesk-co pdfdesk-co--figure',
        'data-pdfdesk-address': 'thm-thm-1',
        'data-pdfdesk-action': 'ext-math-figure-open',
        'data-pdfdesk-figure': '../evil" onmouseover="x',
      },
      text: '图卡',
    })
    const badFigureBridge = bridgeHarness(bridgeScript)
    badFigureBridge.click(badFigureCard)
    ok('the bridge refuses an invalid figure id: the act is still sent, the field is not',
      badFigureBridge.posted.length === 1 && badFigureBridge.posted[0].action === 'ext-math-figure-open'
      && badFigureBridge.posted[0].address === 'thm-thm-1'
      && !('figure' in badFigureBridge.posted[0]), badFigureBridge.posted)
  }
} finally {
  await rm(work, { recursive: true, force: true })
}

/**
 * Find one note with callouts/math and one note with a local image under the
 * active library, bounded so the test never walks a whole disk.
 * @returns {Promise<{ note: string | null, image: string | null }>} sample paths.
 */
async function findLibrarySamples() {
  const registry = join(homedir(), '.dsh', 'pdfdesk', 'libraries.json')
  let data
  try {
    data = JSON.parse(await readFile(registry, 'utf8'))
  } catch {
    return { note: null, image: null }
  }
  const roots = (Array.isArray(data.items) ? data.items : [])
    .map(item => item?.artifactDir)
    .filter(root => typeof root === 'string' && root !== '')
  let note = null
  let image = null
  for (const root of roots) {
    let books
    try {
      books = await readdir(root, { withFileTypes: true })
    } catch {
      continue
    }
    for (const book of books.filter(entry => entry.isDirectory()).slice(0, 4)) {
      if (note !== null && image !== null) break
      let chapters
      try {
        chapters = await readdir(join(root, book.name), { withFileTypes: true })
      } catch {
        continue
      }
      for (const chapter of chapters.filter(entry => entry.isDirectory() && /^c\d{2,3}$/u.test(entry.name)).slice(0, 6)) {
        const dir = join(root, book.name, chapter.name)
        let names
        try {
          names = await readdir(dir)
        } catch {
          continue
        }
        for (const name of names.filter(entry => /\.md$/iu.test(entry)).slice(0, 40)) {
          const path = join(dir, name)
          let info
          try {
            info = await stat(path)
          } catch {
            continue
          }
          if (info.size > 80 * 1024) continue
          const text = await readFile(path, 'utf8').catch(() => '')
          if (text === '') continue
          if (note === null && /^>\s*\[![^\]]+\]/mu.test(text) && /\\?\$\\?[^$\n]+\\?\$/u.test(text)) note = path
          if (image === null && /!\[[^\]]*\]\([^)]*\.(?:png|jpe?g|webp|gif|bmp|avif)\)/iu.test(text)) image = path
          if (note !== null && image !== null) break
        }
      }
    }
    if (note !== null && image !== null) break
  }
  return { note, image }
}

/**
 * Find up to two real exercise products under the active library: Markdown that
 * leads a problem with a bold `题` word and answers with a bold `解`/`证明`
 * word. The walk is bounded like `findLibrarySamples`, so the test never scans
 * a whole disk.
 * @returns {Promise<Array<{ path: string, text: string }>>} samples, best first.
 */
async function findExerciseSamples() {
  const registry = join(homedir(), '.dsh', 'pdfdesk', 'libraries.json')
  let data
  try {
    data = JSON.parse(await readFile(registry, 'utf8'))
  } catch {
    return []
  }
  const roots = (Array.isArray(data.items) ? data.items : [])
    .map(item => item?.artifactDir)
    .filter(root => typeof root === 'string' && root !== '')
  const candidates = []
  for (const root of roots) {
    let books
    try {
      books = await readdir(root, { withFileTypes: true })
    } catch {
      continue
    }
    for (const book of books.filter(entry => entry.isDirectory()).slice(0, 12)) {
      let chapters
      try {
        chapters = await readdir(join(root, book.name), { withFileTypes: true })
      } catch {
        continue
      }
      for (const chapter of chapters.filter(entry => entry.isDirectory() && /^c\d{2,3}$/u.test(entry.name)).slice(0, 12)) {
        const dir = join(root, book.name, chapter.name)
        let names
        try {
          names = await readdir(dir)
        } catch {
          continue
        }
        for (const name of names.filter(entry => /\.md$/iu.test(entry)).slice(0, 40)) {
          const path = join(dir, name)
          const info = await stat(path).catch(() => null)
          if (info === null || !info.isFile() || info.size > 160 * 1024) continue
          const text = await readFile(path, 'utf8').catch(() => '')
          if (text === '') continue
          if (!/\*\*(?:题|题目|题位)[.．:：]?\*\*/u.test(text)) continue
          if (!/\*\*(?:解|答|答案|分析|证明|提示|讨论)[.．:：]?\*\*/u.test(text)) continue
          candidates.push({ path, text, literal: /\*\*题\.\*\*/u.test(text) ? 0 : 1 })
        }
      }
    }
  }
  return candidates
    .sort((left, right) => left.literal - right.literal || left.path.localeCompare(right.path))
    .slice(0, 2)
}

/* ------------------------------------- the note skeleton page (2026-12-13) -- */
{
  const NOTE_MD = [
    '# 笔记',
    '',
    '## §1 集合',
    '',
    '> [!定理] 定理 1.1 · 第 1 页',
    '> 待写',
    '',
    '## §2 极限',
    '',
    '> [!定义] 定义 2.1 · 第 2 页',
    '> 待写',
    '',
  ].join('\n')
  const sections = [
    { anchor: '1-集合', address: 's-1', label: '§1 集合' },
    { anchor: '2-极限', address: 's-2', label: '§2 极限' },
  ]
  const noteHtml = await renderMarkdownHtml(NOTE_MD, { title: '笔记', note: true, sectionActions: sections })
  const noteBody = noteHtml.slice(noteHtml.indexOf('<article'), noteHtml.indexOf('</article>'))
  ok('note:true marks the article as a note page',
    noteHtml.includes('<article class="pdfdesk-doc pdfdesk-note">'), noteHtml.slice(0, 400))
  ok('a page without note:true keeps the old article',
    (await renderMarkdownHtml(NOTE_MD)).includes('<article class="pdfdesk-doc">'))

  const sectionButtons = [...noteBody.matchAll(/<button type="button" class="pdfdesk-sec-act"[^>]*>/gu)].map(match => match[0])
  ok('one 发现并填充本节卡片 button rides each section heading',
    JSON.stringify(sectionButtons.map(tag => /data-pdfdesk-address="([^"]+)"/u.exec(tag)?.[1])) === '["s-1","s-2"]',
    sectionButtons)
  ok('the section button names the action, the section text and its label',
    sectionButtons.every(tag => tag.includes('data-pdfdesk-action="generate-section"'))
    && noteBody.includes('data-pdfdesk-text="§1 集合" title="发现并填充本节卡片" aria-label="发现并填充本节卡片"'), sectionButtons)
  ok('the section button is the 15px stroke icon of the bridge',
    (noteBody.match(/<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"/gu) ?? []).length === 2
    && (noteBody.match(/class="pdfdesk-sec-act"/gu) ?? []).length === 2
    && noteBody.includes('<h2 id="1-集合">§1 集合<button type="button" class="pdfdesk-sec-act"'), noteBody.slice(0, 900))
  ok('the button sits inside the heading line, never in the body text',
    /<h2 id="1-集合">§1 集合<button[^>]*>.*?<\/button><\/h2>/su.test(noteBody)
    && /<h2 id="2-极限">§2 极限<button[^>]*>.*?<\/button><\/h2>/su.test(noteBody), noteBody.slice(0, 900))

  const bad = [
    { anchor: 'missing', address: 's-9', label: '不存在的节' },
    { anchor: '1-集合', address: 'bad address!', label: '坏地址' },
    { anchor: '2-极限', address: 's-2', label: '' },
    { anchor: '', address: 's-3', label: '无锚点' },
    { anchor: '1-集合', address: 's-4', label: '重复锚点' },
  ]
  const badHtml = await renderMarkdownHtml(NOTE_MD, { note: true, sectionActions: [...sections, ...bad] })
  ok('a bad anchor or address is skipped, not an error',
    (badHtml.match(/class="pdfdesk-sec-act"/gu) ?? []).length === 2,
    (badHtml.match(/class="pdfdesk-sec-act"/gu) ?? []).length)
  ok('a bad section action never injects its label or address',
    !badHtml.includes('bad address!') && !badHtml.includes('无锚点') && !badHtml.includes('data-pdfdesk-address="s-9"'))

  const fragment = await renderMarkdownFragment(NOTE_MD, { actions: true })
  ok('the fragment path never injects the section button',
    !fragment.body.includes('pdfdesk-sec-act') && !fragment.body.includes('generate-section'))
  ok('an undefined sectionActions keeps the old HTML',
    (await renderMarkdownHtml(NOTE_MD)).includes('<h2 id="1-集合">§1 集合</h2>'))

  // 2026-12-13: a page with no address space at all (a chapter whose OCR is not
  // usable) can carry one page action: the pages it names are what the pane
  // re-recognises. It is a bridged page only — a button without the bridge would
  // be dead — and paper drops it like the section ones.
  const PAGE_ACTION = { action: 're-ocr', label: '重新识别第 39 页', pages: [39] }
  const pageActionHtml = await renderMarkdownHtml('# 笔记\n\n这一章还不能生成笔记。\n', {
    title: '笔记', note: true, bridge: true, pageAction: PAGE_ACTION,
  })
  const pageActionBody = pageActionHtml.slice(pageActionHtml.indexOf('<article'), pageActionHtml.indexOf('</article>'))
  ok('a page action renders one button naming its pages',
    pageActionBody.includes('class="pdfdesk-page-act-btn"')
    && pageActionBody.includes('data-pdfdesk-action="re-ocr"')
    && pageActionBody.includes('data-pdfdesk-pages="39"')
    && pageActionBody.includes('data-pdfdesk-text="重新识别第 39 页"')
    && pageActionBody.includes('>重新识别第 39 页</button>'), pageActionBody.slice(-600))
  ok('the page action is dropped without the bridge',
    !(await renderMarkdownHtml('# 笔记\n\nx\n', { title: '笔记', pageAction: PAGE_ACTION })).includes('data-pdfdesk-action="re-ocr"'))
  ok('a malformed page action is dropped',
    !(await renderMarkdownHtml('# 笔记\n\nx\n', {
      title: '笔记', bridge: true,
      pageAction: { action: 'Re OCR!', label: '重新识别', pages: [39] },
    })).includes('data-pdfdesk-action="re-ocr"')
    && !(await renderMarkdownHtml('# 笔记\n\nx\n', {
      title: '笔记', bridge: true,
      pageAction: { action: 're-ocr', label: '  ', pages: [39] },
    })).includes('data-pdfdesk-action="re-ocr"')
    && !(await renderMarkdownHtml('# 笔记\n\nx\n', {
      title: '笔记', bridge: true,
      pageAction: { action: 're-ocr', label: '重新识别', pages: [] },
    })).includes('data-pdfdesk-action="re-ocr"'))
  ok('paper hides the page action',
    /@media print \{[\s\S]*?\.pdfdesk-doc \.pdfdesk-page-act \{ display: none; \}/u.test(pageActionHtml),
    pageActionHtml.slice(pageActionHtml.indexOf('@media print'), pageActionHtml.indexOf('@media print') + 200))

  // 2026-12-15: the blocked note page carries two ways out in one page-action
  // row — re-recognise the flagged pages, or let the reader explicitly allow
  // the current OCR. `allow-ocr` names the chapter, not pages, so it is the
  // one page action valid with neither an address nor a page list.
  const allowAction = { action: 'allow-ocr', label: '仍然用当前 OCR 生成笔记' }
  const twoActionsHtml = await renderMarkdownHtml('# 笔记\n\n这一章还不能生成笔记。\n', {
    title: '笔记', note: true, bridge: true, pageAction: [PAGE_ACTION, allowAction],
  })
  const twoActionsBody = twoActionsHtml.slice(twoActionsHtml.indexOf('<article'), twoActionsHtml.indexOf('</article>'))
  ok('two page actions render in one row: re-ocr and the explicit allow override',
    twoActionsBody.includes('data-pdfdesk-action="re-ocr"')
    && twoActionsBody.includes('data-pdfdesk-action="allow-ocr"')
    && twoActionsBody.includes('>仍然用当前 OCR 生成笔记</button>'), twoActionsBody.slice(-700))
  ok('an allow-ocr action needs neither an address nor a page list',
    twoActionsBody.includes('data-pdfdesk-action="allow-ocr" data-pdfdesk-pages=""')
    && (await renderMarkdownHtml('# 笔记\n\nx\n', {
      title: '笔记', bridge: true, pageAction: allowAction,
    })).includes('data-pdfdesk-action="allow-ocr"'))
  const mixedActionsHtml = await renderMarkdownHtml('# 笔记\n\nx\n', {
    title: '笔记', bridge: true,
    pageAction: [{ action: 'Re OCR!', label: 'x', pages: [1] }, allowAction],
  })
  ok('a malformed entry in a page-action array is skipped while the valid entry renders',
    mixedActionsHtml.includes('data-pdfdesk-action="allow-ocr"')
    && !mixedActionsHtml.includes('data-pdfdesk-action="Re OCR!"'))
  const allowButton = fakeElement({
    tag: 'button',
    attrs: {
      'data-pdfdesk-action': 'allow-ocr',
      'data-pdfdesk-pages': '',
      'data-pdfdesk-text': '仍然用当前 OCR 生成笔记',
    },
    text: '仍然用当前 OCR 生成笔记',
  })
  const allowBridge = bridgeHarness(bridgeScriptOf(twoActionsHtml), {})
  allowBridge.click(allowButton)
  ok('the allow-ocr page action posts without an address or a page list',
    allowBridge.posted.length === 1 && allowBridge.posted[0].action === 'allow-ocr'
    && allowBridge.posted[0].address === '' && allowBridge.posted[0].pages === undefined, allowBridge.posted)
  ok('the allow-ocr press greys itself out at once',
    allowButton.disabled === true && allowButton.getAttribute('data-pdfdesk-busy') === 'true'
    && allowButton.getAttribute('aria-busy') === 'true', allowButton.attrs)

  // 2026-12-14: while the chapter's OCR job runs, the Host renders the button
  // already disabled — a page rebuilt after switching tabs must not offer a
  // press that would only join the job in flight.
  const busyHtml = await renderMarkdownHtml('# 笔记\n\n这一章还不能生成笔记。\n', {
    title: '笔记', note: true, bridge: true, pageAction: { ...PAGE_ACTION, busy: true },
  })
  ok('a busy page action is rendered disabled with the bridge busy attributes',
    busyHtml.includes('data-pdfdesk-pages="39" data-pdfdesk-text="重新识别第 39 页" disabled data-pdfdesk-busy="true" aria-busy="true">重新识别第 39 页</button>'),
    busyHtml.slice(busyHtml.indexOf('pdfdesk-page-act'), busyHtml.indexOf('pdfdesk-page-act') + 420))
  ok('a page action that is not busy stays enabled in the markup',
    pageActionHtml.includes('data-pdfdesk-text="重新识别第 39 页">')
      && !pageActionBody.includes('data-pdfdesk-busy'), pageActionBody.slice(-400))
  const busyButton = fakeElement({
    tag: 'button',
    attrs: {
      'data-pdfdesk-action': 're-ocr',
      'data-pdfdesk-pages': '39',
      'data-pdfdesk-text': '重新识别第 39 页',
      'data-pdfdesk-busy': 'true',
    },
    text: '重新识别第 39 页',
  })
  busyButton.disabled = true
  const busyBridge = bridgeHarness(bridgeScriptOf(busyHtml), {})
  busyBridge.click(busyButton)
  ok('a Host-rendered busy button posts nothing',
    busyBridge.posted.length === 0, busyBridge.posted)

  // One press, one bill: the press reports the pages and greys the button until
  // the pane re-renders the page. 2026-12-14: the old 60 s self-heal made a
  // long OCR pressable again while it was still running; the Host's job state
  // (and this pressed state) is what keeps it disabled for the whole job.
  const pageButton = fakeElement({
    tag: 'button',
    attrs: {
      'data-pdfdesk-action': 're-ocr',
      'data-pdfdesk-pages': '39',
      'data-pdfdesk-text': '重新识别第 39 页',
    },
    text: '重新识别第 39 页',
  })
  const pageBridge = bridgeHarness(bridgeScriptOf(pageActionHtml), {})
  pageBridge.click(pageButton)
  ok('a page action reports the pages it names, with no address',
    pageBridge.posted.length === 1 && pageBridge.posted[0].action === 're-ocr'
    && pageBridge.posted[0].pages === '39' && pageBridge.posted[0].address === '', pageBridge.posted)
  ok('a page action greys itself out at once',
    pageButton.disabled === true && pageButton.getAttribute('data-pdfdesk-busy') === 'true'
    && pageButton.getAttribute('aria-busy') === 'true', pageButton.attrs)
  pageBridge.click(pageButton)
  ok('a greyed page action cannot spend again', pageBridge.posted.length === 1, pageBridge.posted.length)
  pageBridge.flush()
  ok('a pressed page action stays disabled — no timer re-enables it while OCR runs',
    pageButton.disabled === true && pageButton.getAttribute('data-pdfdesk-busy') === 'true'
      && pageButton.getAttribute('aria-busy') === 'true', pageButton.attrs)

  // A 待写 descriptor makes the renderer draw the quiet row and no action at
  // all — no entry pair, no block control — even on a bridged note page.
  const skeletonCallouts = [
    { address: 'thm-thm-1.1', anchorId: true, block: 'blk-1', hidden: false, link: '', skeleton: true },
    { address: 'thm-def-2.1', anchorId: true, block: 'blk-2', hidden: false, link: '', skeleton: true },
  ]
  const skeletonHtml = await renderMarkdownHtml(NOTE_MD, { note: true, bridge: true, callouts: skeletonCallouts })
  const skeletonBody = skeletonHtml.slice(skeletonHtml.indexOf('<article'), skeletonHtml.indexOf('</article>'))
  ok('a skeleton row is marked with its own class and keeps its address id',
    skeletonBody.includes('pdfdesk-co--skeleton" id="addr-thm-thm-1.1"')
    && skeletonBody.includes('pdfdesk-co--skeleton" id="addr-thm-def-2.1"'), skeletonBody.slice(0, 900))
  ok('a skeleton row offers neither the entry pair nor a block control',
    !skeletonBody.includes('pdfdesk-act-group') && !skeletonBody.includes('pdfdesk-act-block'))
  const bridged = await renderMarkdownHtml(NOTE_MD, {
    note: true,
    bridge: true,
    callouts: skeletonCallouts.map(item => ({ ...item, skeleton: false })),
  })
  ok('the same row with content gets the entry actions back',
    bridged.includes('pdfdesk-act-group') && bridged.includes('data-pdfdesk-action="walk"'))

  const styleText = noteHtml.slice(noteHtml.indexOf('<style>') + '<style>'.length, noteHtml.indexOf('</style>'))
  const printBlock = cssBlock(styleText, '@media print {')
  ok('the note card frame is a visible edge, wash and 8px corner',
    /\.pdfdesk-note \.pdfdesk-co:not\([^}]*\{[^}]*border: 1px solid color-mix\(in srgb, var\(--note-text\) 12%, transparent\)/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co:not\([^}]*\{[^}]*border-radius: 8px; background: var\(--note-co-bg\)/u.test(styleText),
    styleText.slice(styleText.indexOf('.pdfdesk-note'), styleText.indexOf('.pdfdesk-note') + 500))
  ok('a skeleton row is dashed, unfilled and quieter',
    /\.pdfdesk-note \.pdfdesk-co--skeleton \{[^}]*border: 1px dashed/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co--skeleton \{[^}]*background: transparent/u.test(styleText)
    && /\.pdfdesk-note \.pdfdesk-co--skeleton > p \{ color: var\(--note-text-sub\)/u.test(styleText))
  ok('the section button CSS is a 22px circle with a 15px icon',
    /\.pdfdesk-doc \.pdfdesk-sec-act \{[^}]*width: 22px; height: 22px/u.test(styleText)
    && /\.pdfdesk-doc \.pdfdesk-sec-act > svg \{[^}]*width: 15px; height: 15px/u.test(styleText))
  ok('print hides the section button and drops the note wash',
    printBlock !== null && /\.pdfdesk-doc \.pdfdesk-sec-act \{ display: none; \}/u.test(printBlock.body)
    && /\.pdfdesk-note \.pdfdesk-co--skeleton \{ border-style: solid; \}/u.test(printBlock.body)
    && printBlock.body.includes('background: transparent;'))
  ok('the print rules still hide the entry buttons and restore the title row',
    printBlock !== null
    && /\.pdfdesk-doc \.pdfdesk-act \{ display: none; \}/u.test(printBlock.body)
    && /\.pdfdesk-doc \.pdfdesk-act-group \{ display: none; \}/u.test(printBlock.body)
    && /padding-right: 8px; \}/u.test(printBlock.body))
}

/* -------------------------- the note quiz (2026-12-14, 片 E) -- */
{
  // A 检验理解 block's text is one ```pdfdesk-quiz fence of JSON; the note page
  // turns it into an interactive quiz. The whole face is generated here (radio
  // groups, the submit button, the hidden key), and the page script is the only
  // half that lives in the browser: it preselects a saved submission, sends one
  // `pdfdesk:quiz` message per press, and opens every key for the print pass.
  const SPEC = {
    questions: [
      { type: 'judge', stem: '对任意集合 $A$，都有 $A\\subseteq A$。', answer: 0, why: '自反性' },
      { type: 'choice', stem: '哪个是空集的性质？', options: ['不含元素', '含一个元素', '不能判断'], answer: 0, why: '定义如此' },
    ],
  }
  const MARK = '```'
  const fenceOf = spec => `${MARK}pdfdesk-quiz\n${JSON.stringify(spec)}\n${MARK}`
  const quoted = text => text.split('\n').map(line => `> ${line}`)
  const QUIZ_MD = ['## 10 检验', '', '> [!检查] 检验理解', '> 先自己答，再看答案。', '>', ...quoted(fenceOf(SPEC)), ''].join('\n')
  const DESCRIPTOR = {
    address: 'thm-thm-10.1', anchorId: true, block: 'blk-2', hidden: false, link: '',
    answer: 'check', quiz: { answers: [1, 0], submitted: true },
  }

  /**
   * The quiz script of one document, found by the marker it is the only script
   * to carry.
   * @param {string} html - complete document.
   * @returns {string} the script body, or ''.
   */
  function quizScriptOf(html) {
    for (const match of html.matchAll(/<script>\n([\s\S]*?)<\/script>/gu)) {
      if (match[1].includes("'pdfdesk:quiz'")) return match[1]
    }
    return ''
  }

  /**
   * A fake element of the quiz page. It adds the three members `fakeElement`
   * has no reason to carry: the radio's `checked`, the button's `disabled` and
   * its label, and an `addEventListener` that records handlers for the harness.
   * @param {{ tag: string, attrs?: object, parent?: object | null, text?: string, checked?: boolean, disabled?: boolean }} input - element shape.
   * @returns {object} the fake element.
   */
  function quizNode(input) {
    const node = fakeElement(input)
    node.checked = input.checked === true
    node.disabled = input.disabled === true
    node.textContent = input.text ?? ''
    node.listeners = {}
    node.addEventListener = (type, handler) => {
      if (!Array.isArray(node.listeners[type])) node.listeners[type] = []
      node.listeners[type].push(handler)
    }
    return node
  }

  /**
   * Run the shipped quiz script against a fake note page.
   *
   * The fake page is the markup `renderQuizFence` emits: one card (with the quiz
   * attributes the descriptor asked for), one quiz, its question rows, the submit
   * button and the hidden key. Every member a test needs is returned, so a press
   * can be dispatched and its message read without a browser.
   * @param {{ address?: string, block?: string, submitted?: boolean, answers?: number[],
   *   questions?: Array<{ answer: number, options?: string[] }> }} [setup] - the card's attributes and the questions to draw.
   * @returns {object} the harness.
   */
  function quizHarness(setup = {}) {
    const root = quizNode({ tag: 'body' })
    const posted = []
    const listeners = { beforeprint: [], afterprint: [] }
    const parent = { postMessage(message) { posted.push(message) } }
    const windowObject = {
      parent,
      addEventListener(type, handler) {
        if (Array.isArray(listeners[type])) listeners[type].push(handler)
      },
    }
    const documentObject = { querySelectorAll: selector => root.querySelectorAll(selector) }
    const cardAttrs = { class: 'pdfdesk-co pdfdesk-co--check' }
    if (setup.address !== undefined) cardAttrs['data-pdfdesk-address'] = setup.address
    if (setup.block !== undefined) cardAttrs['data-pdfdesk-quiz-block'] = setup.block
    if (setup.submitted === true) {
      cardAttrs['data-pdfdesk-quiz-answers'] = (setup.answers ?? []).join(',')
      cardAttrs['data-pdfdesk-quiz-submitted'] = '1'
    }
    const card = quizNode({ tag: 'div', parent: root, attrs: cardAttrs })
    const quiz = quizNode({ tag: 'div', parent: card, attrs: { class: 'pdfdesk-quiz' } })
    const questions = []
    const labels = []
    const inputs = []
    for (const question of setup.questions ?? []) {
      const node = quizNode({ tag: 'div', parent: quiz, attrs: { class: 'pdfdesk-quiz-q', 'data-answer': String(question.answer) } })
      for (const [value, option] of (question.options ?? ['对', '错']).entries()) {
        const label = quizNode({ tag: 'label', parent: node, attrs: { class: 'pdfdesk-quiz-opt' }, text: option })
        const input = quizNode({ tag: 'input', parent: label, attrs: { type: 'radio', name: 'q', value: String(value) } })
        labels.push(label)
        inputs.push(input)
      }
      questions.push(node)
    }
    const button = quizNode({ tag: 'button', parent: quiz, attrs: { class: 'pdfdesk-quiz-submit', disabled: '' }, text: '提交答案', disabled: true })
    const key = quizNode({ tag: 'div', parent: quiz, attrs: { class: 'pdfdesk-quiz-key', hidden: '' } })
    vm.runInNewContext(quizScript, { window: windowObject, document: documentObject })
    return {
      posted, listeners, card, quiz, questions, labels, inputs, button, key,
      /** Dispatch one of the quiz's own events. @param {string} type - event name. */
      fire(type) {
        for (const handler of quiz.listeners[type] ?? []) handler({ target: quiz })
      },
      /** Dispatch the submit press. */
      press() {
        for (const handler of button.listeners.click ?? []) handler({ target: button, preventDefault() {}, stopPropagation() {} })
      },
      /** Dispatch one print event. @param {string} type - `beforeprint` or `afterprint`. */
      print(type) {
        for (const handler of listeners[type]) handler({ type })
      },
    }
  }

  const quizHtml = await renderMarkdownHtml(QUIZ_MD, { title: '检验', bridge: true, callouts: [DESCRIPTOR] })
  const quizScript = quizScriptOf(quizHtml)
  const quizBody = quizHtml.slice(quizHtml.indexOf('<article'), quizHtml.indexOf('</article>'))
  ok('a quiz fence renders one interactive panel',
    quizBody.includes('<div class="pdfdesk-quiz" data-quiz>')
    && quizBody.includes('<div class="pdfdesk-quiz-q" data-answer="0">'), quizBody.slice(0, 600))
  ok('the judge question draws two radios and the choice question its own options',
    quizBody.includes('<label class="pdfdesk-quiz-opt"><input type="radio" name="pdfdesk-quiz-1-q0" value="0"> 对</label>')
    && quizBody.includes('<label class="pdfdesk-quiz-opt"><input type="radio" name="pdfdesk-quiz-1-q0" value="1"> 错</label>')
    && quizBody.includes('name="pdfdesk-quiz-1-q1" value="2"> 不能判断'), quizBody.slice(0, 900))
  ok('the submit button starts disabled and the key starts hidden',
    quizBody.includes('<button type="button" class="pdfdesk-quiz-submit" disabled>提交答案</button>')
    && quizBody.includes('<div class="pdfdesk-quiz-key" hidden>'), quizBody.slice(0, 1200))
  ok('the key prints each answer with its one-sentence reason',
    quizBody.includes('答案：对（自反性）') && quizBody.includes('答案：A. 不含元素（定义如此）'), quizBody.slice(0, 1600))
  ok('a stem formula goes through the inline math rule',
    /class="pdfdesk-quiz-stem"><span class="pdfdesk-quiz-no">1\.<\/span>[^<]*<span class="katex"/u.test(quizBody),
    quizBody.slice(0, 900))
  const twoQuizzes = await renderMarkdownFragment(`${fenceOf(SPEC)}\n\n${fenceOf(SPEC)}`)
  ok('two quizzes on one page never share a radio group',
    twoQuizzes.body.includes('name="pdfdesk-quiz-1-q0"')
    && twoQuizzes.body.includes('name="pdfdesk-quiz-2-q0"'), twoQuizzes.body.slice(0, 400))

  // A fence that is not a complete quiz keeps its escaped source on the page: the
  // renderer must not throw, drop the block, or print half a quiz.
  const brokenJson = await renderMarkdownHtml(`${MARK}pdfdesk-quiz\n{"questions":[}. not json\n${MARK}\n`, { title: '坏' })
  const wrongShape = await renderMarkdownHtml(`${MARK}pdfdesk-quiz\n${JSON.stringify({ questions: [{ type: 'choice', stem: '', options: [], answer: 9 }] })}\n${MARK}\n`, { title: '坏' })
  ok('bad json renders as the escaped-source block, not an error',
    brokenJson.includes('<pre class="pdfdesk-quiz-bad"><code>') && brokenJson.includes('{"questions":[}. not json')
    && !brokenJson.includes('class="pdfdesk-quiz" data-quiz'), brokenJson.slice(0, 400))
  ok('a wrong question shape renders the same block and keeps the raw json',
    wrongShape.includes('<pre class="pdfdesk-quiz-bad"><code>')
    && wrongShape.includes('"questions"'), wrongShape.slice(0, 400))
  const plainFence = await renderMarkdownFragment(`${MARK}js\nconst a = 1\n${MARK}\n`)
  ok('every other fence keeps the parser\'s own code block',
    plainFence.body.includes('<pre><code class="language-js">const a = 1\n</code></pre>'), plainFence.body)

  // The descriptor's quiz becomes the card's attributes: the block id always, the
  // answers only once the reader has submitted. A callout without a quiz keeps
  // exactly the old markup.
  const plainCard = await renderMarkdownHtml(QUIZ_MD, { title: '检验', bridge: true })
  const plainCardBody = plainCard.slice(plainCard.indexOf('<article'), plainCard.indexOf('</article>'))
  ok('a card with no saved quiz carries no quiz attribute',
    !plainCardBody.includes('data-pdfdesk-quiz-block') && !plainCardBody.includes('data-pdfdesk-quiz-answers'))
  const unsubmitted = await renderMarkdownHtml(QUIZ_MD, {
    title: '检验',
    callouts: [{ ...DESCRIPTOR, quiz: { answers: [1, 0], submitted: false } }],
  })
  const unsubmittedBody = unsubmitted.slice(unsubmitted.indexOf('<article'), unsubmitted.indexOf('</article>'))
  ok('an unsent quiz names its block but carries no answers',
    unsubmittedBody.includes('data-pdfdesk-quiz-block="blk-2"')
    && !unsubmittedBody.includes('data-pdfdesk-quiz-answers')
    && !unsubmittedBody.includes('data-pdfdesk-quiz-submitted'))
  ok('a submitted quiz adds the answers and the submitted flag',
    quizHtml.includes('data-pdfdesk-quiz-block="blk-2"')
    && quizHtml.includes('data-pdfdesk-quiz-answers="1,0"')
    && quizHtml.includes('data-pdfdesk-quiz-submitted="1"'), quizHtml.slice(0, 500))

  // Nothing a model writes may become markup: the stem, the options and the
  // reason are escaped by the parser (`html: false`), never emitted raw.
  const HOSTILE = {
    questions: [
      { type: 'judge', stem: '<script>alert(1)</script> 是标签吗？', answer: 0, why: '<img src=x onerror=1>' },
      { type: 'choice', stem: '选一个', options: ['<b>粗</b>', '普通'], answer: 1, why: '看得出' },
    ],
  }
  const hostile = await renderMarkdownFragment(fenceOf(HOSTILE))
  ok('a hostile stem, option and reason are escaped text',
    hostile.body.includes('&lt;script&gt;alert(1)&lt;/script&gt;')
    && hostile.body.includes('&lt;b&gt;粗&lt;/b&gt;')
    && !hostile.body.includes('<script>') && !hostile.body.includes('<b>粗')
    && !hostile.body.includes('<img'), hostile.body.slice(0, 900))

  // A proof / choice is full of inequalities. The quiz fields are parsed as
  // written (no pre-escape), so `<`, `>` and `&` reach KaTeX rather than
  // `&lt;` / `&amp;` — the parser still escapes raw HTML as text above.
  const INEQUALITY = {
    questions: [
      {
        type: 'choice',
        stem: '当 $|y-y_0|<\\delta$ 且 $0<x<1$ 时，哪项成立？',
        options: [
          '对每个 $y$，函数 $x\\mapsto f(x,y)$ 在 $[a,b]$ 上连续，因此 $f(x,y)\\le M$ 且 $x\\ne y$',
          '当 $a<b$ 时，$a\\le b$',
        ],
        answer: 0,
        why: '由 $|F(y)-F(y_0)|<\\varepsilon$ 可知。',
      },
    ],
  }
  const inequality = await renderMarkdownFragment(fenceOf(INEQUALITY))
  ok('inequalities inside quiz math render instead of becoming KaTeX errors',
    !inequality.body.includes('katex-error')
    && !inequality.body.includes('&amp;lt;')
    && (inequality.body.match(/class="katex"/gu) ?? []).length === 15
    && /<label class="pdfdesk-quiz-opt"><input type="radio" name="pdfdesk-quiz-1-q0" value="0"> 对每个 <span class="katex"/u.test(inequality.body),
    inequality.body.slice(0, 1600))

  // The script ships only into a page that draws a quiz; every other page keeps
  // its old bytes (one print helper, no quiz script).
  const plainHtml = await renderMarkdownHtml('## 普通\n\n正文，没有检验块。', { title: '普通' })
  const plainAgain = await renderMarkdownHtml('## 普通\n\n正文，没有检验块。', { title: '普通' })
  ok('a page without a quiz ships no quiz script and stays byte-identical',
    quizScriptOf(plainHtml) === '' && plainHtml === plainAgain
    && plainHtml.split('<script>').length === 2, { scripts: plainHtml.split('<script>').length - 1 })
  ok('a page with a quiz ships the script next to the fixed print helper',
    quizScript !== '' && quizHtml.includes('pdfdesk-quiz-key') && quizHtml.indexOf(quizScript) > quizHtml.indexOf('<script>'))

  // Text assertions on the shipped script: the message shape, the three states
  // it must handle (restore, submit, print) and the one address it reports.
  ok('the script reports type, address, block and answers through the parent',
    quizScript.includes("var TYPE = 'pdfdesk:quiz'")
    && quizScript.includes('{ type: TYPE, address: address, block: block, answers: chosen }')
    && quizScript.includes("var ADDRESS_ATTR = 'data-pdfdesk-address'")
    && quizScript.includes('window.parent.postMessage'), quizScript.slice(0, 400))
  ok('the script restores a saved submission from the card attributes',
    quizScript.includes("var SUBMITTED_ATTR = 'data-pdfdesk-quiz-submitted'")
    && quizScript.includes("var ANSWERS_ATTR = 'data-pdfdesk-quiz-answers'")
    && quizScript.includes("var DONE_TEXT = '已提交'"))
  ok('the script opens every key for the print pass and puts it back after',
    quizScript.includes("window.addEventListener('beforeprint'")
    && quizScript.includes("window.addEventListener('afterprint'")
    && quizScript.includes('expand: function ()') && quizScript.includes('restore: function ()'))
  ok('the script uses no storage, no eval and no innerHTML',
    !quizScript.includes('localStorage') && !quizScript.includes('eval(')
    && !quizScript.includes('innerHTML'))

  // The stylesheet half: the disabled submit, the two mark colours and the print
  // rules that keep the button off paper while the answer key still prints.
  const quizCss = quizHtml.slice(quizHtml.indexOf('<style>') + '<style>'.length, quizHtml.indexOf('</style>'))
  const quizPrint = cssBlock(quizCss, '@media print {\n  .pdfdesk-doc .pdfdesk-quiz-submit')
  ok('the quiz panel is one 1px card with an 8px corner and 12px inset',
    /\.pdfdesk-doc \.pdfdesk-quiz \{[^}]*border: 1px solid var\(--note-border\)/u.test(quizCss)
    && /\.pdfdesk-doc \.pdfdesk-quiz \{[^}]*border-radius: 8px; \}/u.test(quizCss)
    && /\.pdfdesk-doc \.pdfdesk-quiz \{[^}]*padding: 12px;/u.test(quizCss))
  ok('the submit button greys out while it is disabled',
    /\.pdfdesk-doc \.pdfdesk-quiz-submit\[disabled\] \{[^}]*opacity: \.5; cursor: default; \}/u.test(quizCss))
  ok('a right and a wrong choice carry their own colour',
    /\.pdfdesk-doc \.pdfdesk-quiz-opt\[data-correct="1"\] \{ color: var\(--note-quiz-right\)/u.test(quizCss)
    && /\.pdfdesk-doc \.pdfdesk-quiz-opt\[data-wrong="1"\] \{ color: var\(--note-quiz-wrong\)/u.test(quizCss))
  ok('a quiz option is ordinary inline flow with its radio out of the text, never a flex row of math fragments',
    /\.pdfdesk-doc \.pdfdesk-quiz-opt \{ display: block; position: relative; padding: 2px 0 2px 24px;/u.test(quizCss)
    && /\.pdfdesk-doc \.pdfdesk-quiz-opt > input \{ position: absolute; left: 0; top: 5px; margin: 0; \}/u.test(quizCss)
    && !/\.pdfdesk-doc \.pdfdesk-quiz-opt \{[^}]*display: flex/u.test(quizCss))
  ok('print hides the submit button and still prints the answers',
    quizPrint !== null
    && /\.pdfdesk-doc \.pdfdesk-quiz-submit \{ display: none; \}/u.test(quizPrint.body)
    && /\.pdfdesk-doc \.pdfdesk-quiz-key\[hidden\] \{ display: block; \}/u.test(quizPrint.body))

  // The script, run against the markup: a saved submission comes back preselected
  // and marked; a fresh quiz enables only when complete, sends one message, and
  // survives a print pass.
  const QUESTIONS = [{ answer: 0 }, { answer: 0, options: ['不含元素', '含一个元素', '不能判断'] }]
  const saved = quizHarness({ address: 'thm-thm-10.1', block: 'blk-2', submitted: true, answers: [0, 2], questions: QUESTIONS })
  ok('a saved submission preselects its radios and opens the key',
    saved.inputs[0].checked === true && saved.inputs[4].checked === true
    && saved.key.getAttribute('hidden') === null, saved.inputs.map(input => input.checked))
  ok('a saved submission marks each chosen option right or wrong and greys the button',
    saved.labels[0].getAttribute('data-correct') === '1' && saved.labels[1].getAttribute('data-correct') === null
    && saved.labels[4].getAttribute('data-wrong') === '1' && saved.labels[4].getAttribute('data-correct') === null
    && saved.button.disabled === true && saved.button.textContent === '已提交', saved.labels.map(label => label.attrs))
  ok('restoring a submission reports nothing', saved.posted.length === 0, saved.posted)

  const fresh = quizHarness({ address: 'thm-thm-10.1', block: 'blk-2', questions: QUESTIONS })
  ok('a fresh quiz starts with a disabled button and a hidden key',
    fresh.button.disabled === true && fresh.button.textContent === '提交答案'
    && fresh.key.getAttribute('hidden') === '')
  fresh.inputs[1].checked = true
  fresh.fire('change')
  ok('one unanswered question keeps the button off', fresh.button.disabled === true)
  fresh.inputs[1].checked = false
  fresh.inputs[0].checked = true
  fresh.inputs[3].checked = true
  fresh.fire('change')
  ok('a complete quiz enables the button', fresh.button.disabled === false)
  fresh.press()
  ok('the press reports type, address, block and the answers',
    JSON.stringify(fresh.posted) === JSON.stringify([{ type: 'pdfdesk:quiz', address: 'thm-thm-10.1', block: 'blk-2', answers: [0, 1] }]),
    fresh.posted)
  ok('the press settles the quiz locally as well',
    fresh.key.getAttribute('hidden') === null && fresh.button.disabled === true
    && fresh.button.textContent === '已提交' && fresh.labels[0].getAttribute('data-correct') === '1'
    && fresh.labels[3].getAttribute('data-wrong') === '1')
  fresh.press()
  ok('a settled quiz reports nothing twice', fresh.posted.length === 1, fresh.posted.length)

  const printing = quizHarness({ address: 'thm-thm-10.1', block: 'blk-2', questions: QUESTIONS })
  printing.inputs[0].checked = true
  printing.fire('change')
  printing.print('beforeprint')
  ok('printing opens the key and disables the button',
    printing.key.getAttribute('hidden') === null && printing.button.disabled === true)
  printing.print('afterprint')
  ok('after the print pass an unsubmitted quiz is hidden again and usable',
    printing.key.getAttribute('hidden') === '' && printing.button.disabled === true)
  printing.inputs[3].checked = true
  printing.fire('change')
  ok('an answered quiz gets its button back after printing', printing.button.disabled === false)

  const noCard = quizHarness({ questions: [{ answer: 0 }] })
  noCard.inputs[0].checked = true
  noCard.fire('change')
  noCard.press()
  ok('a quiz outside a card settles locally and reports nothing',
    noCard.posted.length === 0 && noCard.key.getAttribute('hidden') === null, noCard.posted)
}

/* -------------------------- the walk fence (2026-12-14, 片 H) -- */
{
  // A 按例子的证明 answer is one ```pdfdesk-walk fence of JSON — 1–8 numbered
  // steps — and the page draws them as folded details: the first step open, the
  // rest folded, so the block reads as a short proof inside a note card. A step
  // that is not a step (no title, no body, not an object) keeps the fence's own
  // text on the page, exactly like a broken quiz.
  const MARK = '```'
  const STEPS = {
    steps: [
      { title: '算出 α', body: '先取 $A=\\{1\\}$，代入得 $\\alpha=2$。' },
      { title: '定界', body: '于是 $\\alpha<3$，上界成立。' },
      { title: '回到一般', body: '任意满足条件的 $A$ 同样成立。' },
    ],
  }
  const walkSource = `${MARK}pdfdesk-walk\n${JSON.stringify(STEPS)}\n${MARK}\n`
  const walk = await renderMarkdownFragment(walkSource)
  const walkHtml = await renderMarkdownHtml(walkSource, { title: '按例子的证明' })

  ok('a walk fence renders one walk block',
    walk.body.includes('<div class="pdfdesk-walk">') && walk.body.trimEnd().endsWith('</div>'),
    walk.body.slice(0, 400))
  ok('every step is its own details and only the first one starts open',
    (walk.body.match(/<details class="pdfdesk-walk-step">/gu) ?? []).length === 2
    && (walk.body.match(/<details class="pdfdesk-walk-step" open>/gu) ?? []).length === 1
    && walk.body.indexOf('<details class="pdfdesk-walk-step" open>') < walk.body.indexOf('<details class="pdfdesk-walk-step">'),
    walk.body)
  ok('each title carries its step number',
    walk.body.includes('<summary class="pdfdesk-walk-title">1. 算出 α</summary>')
    && walk.body.includes('<summary class="pdfdesk-walk-title">2. 定界</summary>')
    && walk.body.includes('<summary class="pdfdesk-walk-title">3. 回到一般</summary>'),
    walk.body.slice(0, 700))
  ok('a step body goes through the inline math rule',
    /<div class="pdfdesk-walk-body">先取[^<]*<span class="katex"/u.test(walk.body), walk.body.slice(0, 700))
  // A proof is full of inequalities: `$…$` must reach KaTeX as written, or every
  // comparison prints as a red parse error. The parser escapes raw HTML itself
  // (`html: false`), so the next case also checks that a hostile body is text.
  ok('a comparison inside a step formula renders instead of a KaTeX error',
    !walk.body.includes('katex-error')
    && /<div class="pdfdesk-walk-body">于是[^<]*<span class="katex"/u.test(walk.body),
    walk.body.slice(0, 900))
  const hostileWalk = await renderMarkdownFragment(`${MARK}pdfdesk-walk\n${JSON.stringify({
    steps: [{ title: '<b>粗</b>', body: '<script>alert(1)</script> 与 <img src=x onerror=1> 都是文字。' }],
  })}\n${MARK}\n`)
  ok('raw html in a walk title and body stays text',
    hostileWalk.body.includes('&lt;script&gt;alert(1)&lt;/script&gt;')
    && hostileWalk.body.includes('&lt;b&gt;粗&lt;/b&gt;')
    && !hostileWalk.body.includes('<script>') && !hostileWalk.body.includes('<img')
    && !hostileWalk.body.includes('<b>粗'), hostileWalk.body.slice(0, 500))

  // Bad JSON and a wrong shape keep the escaped source: the renderer must not
  // throw, drop the block, or draw half a walk.
  const badJson = await renderMarkdownHtml(`${MARK}pdfdesk-walk\n{"steps":[}. nope\n${MARK}\n`, { title: '坏' })
  const emptySteps = await renderMarkdownHtml(`${MARK}pdfdesk-walk\n${JSON.stringify({ steps: [] })}\n${MARK}\n`, { title: '坏' })
  const missingBody = await renderMarkdownHtml(`${MARK}pdfdesk-walk\n${JSON.stringify({ steps: [{ title: '只有标题' }] })}\n${MARK}\n`, { title: '坏' })
  ok('bad json renders as the escaped-source block, not an error',
    badJson.includes('<pre class="pdfdesk-walk-bad"><code>') && badJson.includes('{"steps":[}. nope')
    && !badJson.includes('class="pdfdesk-walk"'), badJson.slice(0, 400))
  ok('a walk with no steps or a step with no body renders the same block',
    emptySteps.includes('<pre class="pdfdesk-walk-bad"><code>')
    && missingBody.includes('<pre class="pdfdesk-walk-bad"><code>')
    && missingBody.includes('只有标题'),
    { empty: emptySteps.slice(0, 200), missing: missingBody.slice(0, 200) })

  // A model that overshoots writes a long step, not a broken fence: the title and
  // the body are cut (with an ellipsis) instead of the whole block being rejected.
  const longSource = `${MARK}pdfdesk-walk\n${JSON.stringify({ steps: [{ title: '一'.repeat(60), body: '二'.repeat(1200) }] })}\n${MARK}\n`
  const long = await renderMarkdownFragment(longSource)
  ok('an over-long title and body are cut, not rejected',
    long.body.includes('<div class="pdfdesk-walk">')
    && long.body.includes(`${'一'.repeat(24)}…`) && long.body.includes(`${'二'.repeat(600)}…`)
    && !long.body.includes('一'.repeat(25)) && !long.body.includes('二'.repeat(601)),
    long.body.slice(0, 200))

  // The prompt excludes formulas from its 200-character budget, so a compliant
  // body can exceed the old 240-character raw cut once its `$…$` markup is
  // counted. That cut could land inside a formula and print the rest of the
  // proof as raw `$…$` source (the real c17 按例子的证明 did exactly this).
  const formulaBody = '先取 $x=1$，这时 $|F(y)-\\frac14|<\\frac1{10}$；'
    + '对每个 $x\\in[0,1]$ 都有 $|\\varphi_y(x)-\\varphi_{1/2}(x)|=|y-\\tfrac12|$；'
    + '每个 $\\varphi_y$ 在 $[0,1]$ 上连续，故可积。'
    + '由 $|F(y)-F(\\tfrac12)|\\le\\int_0^1 x|y-\\tfrac12|dx=\\frac12|y-\\tfrac12|$ 积分后得 $F(\\tfrac12)=\\frac14$；'
    + '所以 $\\lim_{y\\to1/2}F(y)=\\frac14=F(\\tfrac12)$，证明完毕。'
  const formulaWalk = await renderMarkdownFragment(`${MARK}pdfdesk-walk\n${JSON.stringify({
    steps: [{ title: '完整证明', body: formulaBody }],
  })}\n${MARK}\n`)
  ok('a 240–600-character step body is kept whole and every formula still renders',
    formulaBody.length > 240 && formulaBody.length < 600
    && formulaWalk.body.includes('证明完毕。') && !formulaWalk.body.includes('…')
    && !formulaWalk.body.includes('katex-error')
    && (formulaWalk.body.match(/class="katex"/gu) ?? []).length === 9
    && !formulaWalk.body.includes('$'),
    formulaWalk.body.slice(-500))

  // A body longer than the generous limit is still cut, but the cut may land
  // inside a formula. It must include that whole formula rather than print an
  // opening `$` and turn the rest into source.
  const cutInside = '甲'.repeat(597) + '$x<1$' + '乙'.repeat(50)
  const cutInsideWalk = await renderMarkdownFragment(`${MARK}pdfdesk-walk\n${JSON.stringify({
    steps: [{ title: '超长', body: cutInside }],
  })}\n${MARK}\n`)
  ok('a cut that lands inside inline math carries the whole formula and ends with an ellipsis',
    cutInsideWalk.body.includes(`${'甲'.repeat(597)}<span class="katex"`)
    && !cutInsideWalk.body.includes('katex-error')
    && !cutInsideWalk.body.includes('$') && !cutInsideWalk.body.includes('乙')
    && (cutInsideWalk.body.match(/<div class="pdfdesk-walk-body">/gu) ?? []).length === 1
    && cutInsideWalk.body.includes('</span>…</div>'),
    cutInsideWalk.body.slice(-500))

  // An unclosed formula that starts before the cut is dropped, never printed
  // as a raw opening `$`.
  const cutOpen = '丙'.repeat(597) + '$x<1'
  const cutOpenWalk = await renderMarkdownFragment(`${MARK}pdfdesk-walk\n${JSON.stringify({
    steps: [{ title: '未闭合', body: cutOpen }],
  })}\n${MARK}\n`)
  ok('a cut inside an unclosed formula drops that formula and leaves no raw dollar',
    cutOpenWalk.body.includes(`${'丙'.repeat(597)}…`)
    && !cutOpenWalk.body.includes('$') && !cutOpenWalk.body.includes('x&lt;1')
    && !cutOpenWalk.body.includes('katex-error'), cutOpenWalk.body.slice(-300))

  const cutDisplay = '丁'.repeat(595) + '$$x<1$$' + '戊'.repeat(40)
  const cutDisplayWalk = await renderMarkdownFragment(`${MARK}pdfdesk-walk\n${JSON.stringify({
    steps: [{ title: '行内独立式子', body: cutDisplay }],
  })}\n${MARK}\n`)
  ok('a cut that lands inside inline display math carries the whole display formula',
    cutDisplayWalk.body.includes('pdfdesk-math-inline-display')
    && !cutDisplayWalk.body.includes('katex-error') && !cutDisplayWalk.body.includes('$')
    && !cutDisplayWalk.body.includes('戊'), cutDisplayWalk.body.slice(-500))
  const manySource = `${MARK}pdfdesk-walk\n${JSON.stringify({
    steps: Array.from({ length: 10 }, (_, index) => ({ title: `第 ${index + 1} 步`, body: '一句话。' })),
  })}\n${MARK}\n`
  const many = await renderMarkdownFragment(manySource)
  ok('a walk with more steps than it may carry keeps the first eight',
    (many.body.match(/<details class="pdfdesk-walk-step/gu) ?? []).length === 8
    && many.body.includes('8. 第 8 步') && !many.body.includes('9. 第 9 步'),
    many.body.slice(0, 300))

  // Print: the steps are plain details, so the fixed print helper every page
  // carries opens them all for the print pass — no walk-only script is shipped.
  const walkScripts = [...walkHtml.matchAll(/<script>\n([\s\S]*?)<\/script>/gu)].map(match => match[1])
  const printHelper = walkScripts.find(script => script.includes("querySelectorAll('details')")) ?? ''
  ok('the fixed print helper opens every walk step on beforeprint and closes them after',
    printHelper.includes("window.addEventListener('beforeprint', openAll)")
    && printHelper.includes('list[index].open = true')
    && printHelper.includes("window.addEventListener('afterprint', closeRestored)"),
    printHelper.slice(0, 300))
  ok('a walk page ships no walk-only script',
    walkScripts.length === 1 && walkHtml.includes('<details class="pdfdesk-walk-step" open>'),
    walkScripts.length)

  // The stylesheet half: one dashed fold per step, the shared marker on its title,
  // and the note page's 例子 card painted green while paper keeps the old card.
  const walkCss = walkHtml.slice(walkHtml.indexOf('<style>') + '<style>'.length, walkHtml.indexOf('</style>'))
  ok('a walk step is one dashed 1px fold with a 6px corner and an 8px/12px inset',
    /\.pdfdesk-doc \.pdfdesk-walk-step \{[^}]*padding: 8px 12px;/u.test(walkCss)
    && /\.pdfdesk-doc \.pdfdesk-walk-step \{[^}]*border: 1px dashed var\(--note-border-strong\)/u.test(walkCss)
    && /\.pdfdesk-doc \.pdfdesk-walk-step \{[^}]*border-radius: 6px;/u.test(walkCss))
  ok('the step title is a 600 clickable row with the shared fold marker',
    /\.pdfdesk-doc \.pdfdesk-walk-title \{[^}]*font-weight: 600; cursor: pointer;/u.test(walkCss)
    && /\.pdfdesk-doc \.pdfdesk-walk-title::before \{ content: "▸"/u.test(walkCss)
    && /\.pdfdesk-doc \.pdfdesk-walk-step\[open\] > \.pdfdesk-walk-title::before \{ transform: rotate\(90deg\); \}/u.test(walkCss))
  ok('the step body starts 8px under its title',
    /\.pdfdesk-doc \.pdfdesk-walk-body \{ margin-top: 8px; \}/u.test(walkCss))
  ok('print turns the step edge solid and drops the fold marker',
    /@media print \{[\s\S]*\.pdfdesk-doc \.pdfdesk-walk-step \{ border-style: solid; \}/u.test(walkCss)
    && /\.pdfdesk-doc \.pdfdesk-walk-title::before \{ content: none; \}/u.test(walkCss))
  ok('the note page paints the example card with a light green wash',
    /\.pdfdesk-note \.pdfdesk-co--example \{[^}]*background: color-mix\(in srgb, var\(--note-co-example-ink\) 8%, transparent\)/u.test(walkCss))
  ok('the example card carries a 4px left bar, an 8px corner and a 10px/12px inset',
    /\.pdfdesk-note \.pdfdesk-co--example \{[^}]*border-left: 4px solid var\(--note-co-example-ink\)/u.test(walkCss)
    && /\.pdfdesk-note \.pdfdesk-co--example \{[^}]*border-radius: 8px/u.test(walkCss)
    && /\.pdfdesk-note \.pdfdesk-co--example \{[^}]*padding: 10px 12px/u.test(walkCss))
  ok('the artifact pages keep the frameless example card',
    /\.pdfdesk-doc \.pdfdesk-co--example, \.pdfdesk-doc \.pdfdesk-co--proof,\s*\.pdfdesk-doc \.pdfdesk-co--stmt, \.pdfdesk-doc \.pdfdesk-co--solution \{\s*padding: 0; border: 0; border-radius: 0; background: none;/u.test(walkCss))
  ok('the print rules still drop the example card frame and keep the note wash rule intact',
    /\.pdfdesk-doc \.pdfdesk-co--example, \.pdfdesk-doc \.pdfdesk-co--proof,\s*\.pdfdesk-doc \.pdfdesk-co--stmt, \.pdfdesk-doc \.pdfdesk-co--solution \{ border: 0; \}/u.test(walkCss)
    && /\.pdfdesk-note \.pdfdesk-co:not\(\.pdfdesk-co--anchor\):not\(\.pdfdesk-co--example\)/u.test(walkCss))
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HTML RENDER FAILED (${failures})`)
  process.exit(1)
}
console.log('html render ok')
