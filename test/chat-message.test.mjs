/**
 * T-20261211-02: chat content shows only what a person can read.
 *
 *   node test/chat-message.test.mjs
 *
 * Groups:
 *   1. the reducer drops the runtime's injected `user/message` rows (instruction
 *      files, the hidden `pdfdesk-` base session) and keeps real/unknown ones;
 *   2. formulas: inline `$…$`, display `$$…$$`, KaTeX when loaded, source text
 *      when it is not — and the same inline Markdown (`$…$`, code, links) when
 *      it sits inside `**bold**`, which is tokenised recursively;
 *   3. lightweight Markdown: paragraphs, headings, bold/italic/code, lists,
 *      quotes, fenced code, pipe tables and links;
 *   4. safety: raw HTML is text, images are not rendered, only http(s) becomes
 *      a link, and a model-supplied path is never an href;
 *   5. file cards: only a reference resolved against this chapter's products
 *      becomes a button, and the click hands over the resolved product name.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-message
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  chatFileProduct,
  chatFileReference,
  chatFirstImageOf,
  chatInlineNodes,
  chatInlineParts,
  chatMessageBlocks,
  chatMessageNodes,
} from '../src/client/features/chat/message.js'
import { ChatBubble, chatMessages } from '../src/client/features/chat/pane.js'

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

/** Static HTML for one chat message. */
function htmlOf(text, options) {
  return renderToStaticMarkup(createElement('div', null, ...chatMessageNodes(text, options)))
}

/* ---------------------------------------------------------- 1. filtering -- */
const userEntry = (seq, text, data = {}) => ({
  type: 'event',
  event: {
    type: 'user/message',
    seq,
    time: seq,
    data: { content: [{ type: 'text', text }], ...data },
  },
})
const assistantEntry = (seq, text, source = { kind: 'model' }) => ({
  type: 'event',
  event: {
    type: 'assistant/message',
    seq,
    time: seq,
    data: {
      turn: 1,
      step: 1,
      message: { role: 'assistant', content: [{ type: 'text', text }], source },
    },
  },
})
const windowOf = entries => ({ entries, hasMore: false, revision: 1, change: { kind: 'replace', entries: [] } })

const injectedInstruction = chatMessages(windowOf([
  userEntry(1, '<system-reminder>AGENTS.md rules</system-reminder>', { id: 'u1', source: { kind: 'agent-instructions' } }),
  userEntry(2, '真正的问题', { id: 'u2', source: { kind: 'user' } }),
]))
ok('an agent-instructions user message is filtered out',
  injectedInstruction.messages.length === 1 && !injectedInstruction.messages.some(item => item.text.includes('system-reminder')),
  injectedInstruction.messages)
ok('the real user message after it survives',
  injectedInstruction.messages[0].role === 'user' && injectedInstruction.messages[0].text === '真正的问题',
  injectedInstruction.messages)

const hiddenBase = chatMessages(windowOf([
  userEntry(1, 'hidden base seed', { id: 'pdfdesk-5f0c', source: { kind: 'user' } }),
  userEntry(2, '可见提问', { id: 'u2', source: { kind: 'user' } }),
]))
ok('a pdfdesk- hidden base-session row is filtered out',
  hiddenBase.messages.length === 1 && hiddenBase.messages[0].text === '可见提问', hiddenBase.messages)
ok('a user row whose id merely contains pdfdesk- is kept',
  chatMessages(windowOf([userEntry(1, 'ok', { id: 'u-pdfdesk-1' })])).messages.length === 1)

const unknownSource = chatMessages(windowOf([
  userEntry(1, '旧投影没有 source', { content: '旧投影没有 source' }),
  userEntry(2, '空 source', { source: {} }),
  userEntry(3, 'kind 不是字符串', { source: { kind: 7 } }),
  userEntry(4, '别的 kind', { source: { kind: 'other' } }),
]))
ok('a missing source is kept (flat/old projection)',
  unknownSource.messages.some(item => item.text === '旧投影没有 source'), unknownSource.messages)
ok('a source object without a string kind is kept',
  unknownSource.messages.some(item => item.text === '空 source')
  && unknownSource.messages.some(item => item.text === 'kind 不是字符串'), unknownSource.messages)
ok('a different string kind is dropped', !unknownSource.messages.some(item => item.text === '别的 kind'))

const assistantKept = chatMessages(windowOf([
  userEntry(1, '问题', { source: { kind: 'user' } }),
  assistantEntry(2, '答案', { provider: 'p', model: 'm', kind: 'model' }),
]))
ok('assistant messages are never filtered by their model source', assistantKept.messages.length === 2)

const hiddenMid = chatMessages(windowOf([
  userEntry(1, '第一问', { source: { kind: 'user' } }),
  userEntry(2, '<system-reminder>x</system-reminder>', { source: { kind: 'agent-instructions' } }),
  assistantEntry(3, '第一答'),
]))
ok('filtering one row does not reorder or drop the neighbours',
  hiddenMid.messages.map(item => item.text).join('|') === '第一问|第一答', hiddenMid.messages)
ok('the filtered view carries the message keys plus the last turn/end marker',
  JSON.stringify(Object.keys(hiddenMid).sort()) === '["hasMore","lastTurnEndKind","lastTurnEndSeq","messages","streaming"]', Object.keys(hiddenMid))

/* ----------------------------------------------------------- 2. formulas -- */
const inlineMath = chatInlineParts('面积是 $a^2+b^2$ 吗')
ok('inline $…$ becomes one math part',
  inlineMath.some(part => part.type === 'math' && part.latex === 'a^2+b^2'), inlineMath)
const fakeKatex = { renderToString: (latex, options) => `<span class="katex" data-display="${options.displayMode === true}">${latex}</span>` }
const mathHtml = htmlOf('面积是 $a^2+b^2$', { katex: fakeKatex })
ok('a loaded KaTeX renders the formula', mathHtml.includes('class="katex"') && mathHtml.includes('a^2+b^2'), mathHtml)
ok('the formula keeps the reader’s overlay class', mathHtml.includes('md-ov-math'), mathHtml)
const sourceHtml = htmlOf('面积是 $a^2+b^2$', {})
ok('without KaTeX the formula source stays readable',
  sourceHtml.includes('a^2+b^2') && sourceHtml.includes('md-ov-math-source'), sourceHtml)
ok('without KaTeX no KaTeX markup is invented', !sourceHtml.includes('class="katex"'), sourceHtml)

const displayHtml = htmlOf('定义：\n\n$$\n\\int_0^1 x\\,dx = \\frac12\n$$', { katex: fakeKatex })
ok('a $$…$$ block renders as display maths',
  displayHtml.includes('data-chat-math="display"') && displayHtml.includes('data-display="true"'), displayHtml)
ok('display maths is not swallowed by a paragraph',
  displayHtml.includes('定义') && displayHtml.includes('katex'), displayHtml)

// 2026-12-14 T-117: models also write the LaTeX-style delimiters. The chat
// renderer uses the same normaliser as the Host HTML renderer, so the bubble
// renders exactly what a product page renders.
const bs = '\\'
const parenMathHtml = htmlOf(`面积是 ${bs}(a^2+b^2${bs}) 吗`, { katex: fakeKatex })
ok('a \\(…\\) inline formula is normalised and rendered as KaTeX in chat',
  parenMathHtml.includes('class="katex"') && parenMathHtml.includes('a^2+b^2')
  && !parenMathHtml.includes(`${bs}(`) && !parenMathHtml.includes(`${bs})`), parenMathHtml)
const bracketMathHtml = htmlOf(['前文', '', `${bs}[`, 'x + y', `${bs}]`, '', '后文'].join('\n'), { katex: fakeKatex })
ok('a \\[…\\] display block is normalised and rendered as display maths in chat',
  bracketMathHtml.includes('data-chat-math="display"') && bracketMathHtml.includes('data-display="true"')
  && bracketMathHtml.includes('x + y') && !bracketMathHtml.includes(`${bs}[`), bracketMathHtml)
const latexLineBreakHtml = htmlOf(`第一行${bs}${bs}[2pt]\n第二行`)
ok('an escaped \\\\[2pt] line-break command stays literal text, not a formula',
  latexLineBreakHtml.includes('2pt') && !latexLineBreakHtml.includes('class="katex"')
  && !latexLineBreakHtml.includes('data-chat-math'), latexLineBreakHtml)
const codeParenHtml = htmlOf(`\`${bs}(x${bs})\``)
ok('an inline code span keeps a literal \\(…\\) source',
  codeParenHtml.includes('<code') && codeParenHtml.includes('(x') && !codeParenHtml.includes('class="katex"'), codeParenHtml)
const codeBracketHtml = htmlOf(['```', `${bs}[x${bs}]`, '```'].join('\n'))
ok('a fenced code block keeps a literal \\[…\\] source',
  codeBracketHtml.includes('<code') && codeBracketHtml.includes(`${bs}[x${bs}]`)
  && !codeBracketHtml.includes('class="katex"'), codeBracketHtml)

const boldMathHtml = htmlOf('结论是 **特征公式 $\\mathrm{Ind}_H^G W$** 结束', { katex: fakeKatex })
const boldOpen = boldMathHtml.indexOf('<strong>')
const boldClose = boldMathHtml.indexOf('</strong>')
const boldKatex = boldMathHtml.indexOf('class="katex"')
ok('a formula inside **…** is typeset, not left as source',
  boldOpen !== -1 && boldKatex > boldOpen && boldKatex < boldClose && !boldMathHtml.includes('$'), boldMathHtml)
const boldCodeHtml = htmlOf('用 **`npm i`** 安装')
ok('inline code inside **…** stays a code span',
  boldCodeHtml.indexOf('<strong>') !== -1 && boldCodeHtml.indexOf('<code') > boldCodeHtml.indexOf('<strong>')
  && boldCodeHtml.includes('</code>') && !boldCodeHtml.includes('`'), boldCodeHtml)
const boldLinkHtml = htmlOf('**[文档](https://example.com/a)**')
ok('a bold http(s) link keeps the same whitelist and href',
  boldLinkHtml.indexOf('<strong>') !== -1
  && boldLinkHtml.indexOf('href="https://example.com/a"') > boldLinkHtml.indexOf('<strong>')
  && boldLinkHtml.indexOf('href="https://example.com/a"') < boldLinkHtml.indexOf('</strong>'), boldLinkHtml)
const boldBadLinkHtml = htmlOf('**[x](javascript:alert(1))**')
ok('a bold non-http(s) link is still not a link', !boldBadLinkHtml.includes('href'), boldBadLinkHtml)
const nestedBoldHtml = htmlOf('**a **b** c**')
ok('a nested-ish **a **b** c** keeps every character and no marker',
  nestedBoldHtml.replace(/<[^>]+>/gu, '') === 'a b c', nestedBoldHtml)
const depthCapped = chatInlineNodes('**公式 $x$**', {}, 'cap', 3)
ok('at the depth cap the run is emitted verbatim, with no markup',
  depthCapped.length === 1 && depthCapped[0] === '**公式 $x$**', depthCapped)
const depthTwo = chatInlineNodes('**公式 $x$**', { katex: fakeKatex }, 'd2', 2)
ok('just below the depth cap inline markup still renders',
  depthTwo.some(node => node !== null && typeof node === 'object' && node.type === 'strong'), depthTwo)

const streamingHtml = renderToStaticMarkup(createElement(ChatBubble, {
  role: 'assistant',
  text: '正在写 $x^2$ 和 **粗体**',
  streaming: true,
  seconds: 5,
}))
ok('a streaming row stays plain text (no re-typeset per chunk)',
  streamingHtml.includes('$x^2$') && streamingHtml.includes('**粗体**')
  && !streamingHtml.includes('<strong>') && !streamingHtml.includes('class="katex"'), streamingHtml)
ok('a streaming row keeps the elapsed-seconds note', streamingHtml.includes('chatGeneratingElapsed'), streamingHtml)
// 2026-12-13: the stopwatch start now lives in a module Map. A remount that
// cannot adopt the running turn has no start, and a false 「0 秒」 would read as
// if the answer had just begun; no start means no note, not a zero.
const unknownClockHtml = renderToStaticMarkup(createElement(ChatBubble, {
  role: 'assistant',
  text: '正在写',
  streaming: true,
}))
ok('a streaming row without a known start paints no elapsed note',
  !unknownClockHtml.includes('chatGeneratingElapsed'), unknownClockHtml)

/* ---------------------------------------------------------- 3. Markdown -- */
const rich = htmlOf([
  '# 一级标题',
  '',
  '普通段落，**粗体**、*斜体*、`行内代码`。',
  '',
  '- 第一项',
  '- 第二项',
  '',
  '1. 第一步',
  '2. 第二步',
  '',
  '> 引用一句',
  '',
  '```js',
  'const x = 1 < 2',
  '```',
  '',
  '| 列 A | 列 B |',
  '| --- | --- |',
  '| 1 | 2 |',
  '',
  '[示例链接](https://example.com/doc)',
].join('\n'))
for (const [name, tag] of [
  ['a heading', '<h1'],
  ['a paragraph', '<p'],
  ['bold', '<strong>'],
  ['italic', '<em>'],
  ['inline code', '<code>'],
  ['an unordered list', '<ul'],
  ['an ordered list', '<ol'],
  ['a quote', '<blockquote'],
  ['a fenced code block', '<pre'],
  ['a table', '<table'],
  ['a http(s) link', '<a href="https://example.com/doc"'],
]) {
  ok(`Markdown renders ${name}`, rich.includes(tag), rich.slice(0, 400))
}
ok('the fenced code keeps its text and is escaped',
  rich.includes('const x = 1 &lt; 2') && !rich.includes('const x = 1 < 2'), rich)
ok('the table keeps its header and cells', rich.includes('列 A') && rich.includes('列 B') && rich.includes('>2<'), rich)
ok('h2/h3 are supported too',
  htmlOf('## 二级\n\n### 三级').includes('<h2') && htmlOf('### 三级').includes('<h3'))
ok('a heading only goes up to h3',
  !chatMessageBlocks('#### 四级').some(block => block.kind === 'heading'
    && block.level > 3), chatMessageBlocks('#### 四级'))

const blocks = chatMessageBlocks([
  '段落',
  '',
  '- 列表',
  '',
  '```ts',
  'let a = 1',
  '```',
  '',
  '| A |',
  '| --- |',
  '| 1 |',
].join('\n'))
ok('the block parser reports kinds in source order',
  blocks.map(block => block.kind).join('|') === 'paragraph|list|code|table', blocks.map(block => block.kind))
ok('the fenced code keeps its language', blocks.find(block => block.kind === 'code')?.lang === 'ts', blocks)

/* ------------------------------------------------------------ 4. safety -- */
const escaped = htmlOf('原样文本 <script>alert(1)</script> <img src=x onerror=alert(1)>')
ok('raw HTML is shown as text, never injected',
  escaped.includes('&lt;script&gt;') && !escaped.includes('<script>') && !escaped.includes('<img'), escaped)
const imageHtml = htmlOf('![图注](C:/tmp/x.png)')
ok('Markdown images are not rendered', !imageHtml.includes('<img') && imageHtml.includes('图注'), imageHtml)
const attachmentPath = 'C:/Users/18346/.dsh/attachments/v1/objects/1a/1a75401b9bf8b68553071150e8b8460fc4827ad1339c1c69e3145d101d99c432'
const localImageHtml = htmlOf(`![函数序列 f_n(x)=x^n 在 [0,1] 上的图像](${attachmentPath})`)
ok('a DSH attachment image renders through the local-image route',
  localImageHtml.includes('<img')
  && localImageHtml.includes('/pdfdesk/local-image?path=')
  && localImageHtml.includes('函数序列'), localImageHtml)
const firstImage = chatFirstImageOf(`前言\n\n![图 [0,1]](${attachmentPath})\n\n后文`)
ok('the note-card helper finds a local image whose alt contains brackets',
  firstImage !== null && firstImage.src === attachmentPath && firstImage.alt === '图 [0,1]', firstImage)

const linkHtml = htmlOf('[文档](https://example.com/a)')
ok('an explicit http(s) link is clickable and isolated',
  linkHtml.includes('href="https://example.com/a"') && linkHtml.includes('target="_blank"')
  && linkHtml.includes('rel="noopener noreferrer"'), linkHtml)
ok('a bare http(s) URL is clickable',
  htmlOf('见 https://example.com/x 结尾').includes('href="https://example.com/x"'))
for (const [name, text] of [
  ['javascript:', '[点我](javascript:alert(1))'],
  ['data:', '[点我](data:text/html,<b>x</b>)'],
  ['file:', '[点我](file:///C:/x.pdf)'],
  ['a local absolute path', '[产物](<C:/Users/x/产物/a.pdf>)'],
  ['a bare absolute path', '已生成 C:/Users/x/产物/a.pdf'],
]) {
  const html = htmlOf(text)
  ok(`${name} never becomes a link`,
    !/href="(?:javascript:|data:|file:|[A-Za-z]:)/u.test(html), html)
}
ok('an unsupported scheme keeps only its label', htmlOf('[点我](javascript:alert(1))').includes('点我'))

/* --------------------------------------------------------- 5. file cards -- */
const canonical = chatFileReference('文件：[代数学 讲义.pdf](<C:/书库/产物/代数学 讲义.pdf>)')
ok('the canonical file line parses, including spaces in the angle path',
  canonical !== null && canonical.name === '代数学 讲义.pdf'
  && canonical.path === 'C:/书库/产物/代数学 讲义.pdf', canonical)
ok('a non-file line is not a reference', chatFileReference('这句话里没有文件') === null)
ok('an http(s) line is not a file reference', chatFileReference('文件：[x](<https://example.com/x.pdf>)') === null)
ok('a sentence that merely contains a URL ending in .pdf is not a file reference',
  chatFileReference('见 https://example.com/x.pdf') === null, chatFileReference('见 https://example.com/x.pdf'))
ok('a bare produced path is a reference',
  chatFileReference('产物/c01/笔记.pdf')?.name === '笔记.pdf', chatFileReference('产物/c01/笔记.pdf'))
ok('an inline-code path is a reference',
  chatFileReference('`产物/c01/笔记.pdf`')?.name === '笔记.pdf', chatFileReference('`产物/c01/笔记.pdf`'))

const products = [{ name: '代数学 讲义.pdf' }, { name: '习题解答.pdf' }]
ok('a product matches by exact name',
  chatFileProduct(canonical, products)?.name === '代数学 讲义.pdf', chatFileProduct(canonical, products))
ok('a product matches by stem', chatFileProduct(chatFileReference('文件：[代数学 讲义](<C:/x/代数学 讲义>)'), products)?.name === '代数学 讲义.pdf')
ok('another chapter’s file does not match', chatFileProduct(chatFileReference('文件：[别的.pdf](<C:/x/别的.pdf>)'), products) === null)
ok('a missing product list matches nothing', chatFileProduct(canonical, undefined) === null)

const opened = []
const cardHtml = htmlOf('文件：[代数学 讲义.pdf](<C:/书库/产物/代数学 讲义.pdf>)', {
  products,
  onOpenFile: product => opened.push(product),
  openLabel: '打开',
})
ok('a resolved reference renders a file card button',
  cardHtml.includes('md-chat-file') && cardHtml.includes('data-chat-file="代数学 讲义.pdf"'), cardHtml)
ok('the card shows the produced file name and the existing 打开 verb',
  cardHtml.includes('代数学 讲义.pdf') && cardHtml.includes('打开') && cardHtml.includes('PDF'), cardHtml)
ok('the card does not leak the model-supplied path', !cardHtml.includes('C:/书库'), cardHtml)
const cardNodes = chatMessageNodes('文件：[代数学 讲义.pdf](<C:/书库/产物/代数学 讲义.pdf>)', {
  products,
  onOpenFile: product => opened.push(product),
  openLabel: '打开',
})
const cardButton = cardNodes.find(node => node !== null && typeof node === 'object' && node.type === 'button')
ok('the clickable node is a button', cardButton !== undefined, cardNodes.map(node => node?.type))
cardButton?.props.onClick()
ok('the click hands over only the resolved product name',
  opened.length === 1 && opened[0].name === '代数学 讲义.pdf' && Object.keys(opened[0]).join(',') === 'name', opened)

const missingHtml = htmlOf('文件：[别的.pdf](<C:/秘密/别的.pdf>)', {
  products,
  onOpenFile: () => {},
  openLabel: '打开',
})
ok('an unresolved reference stays plain text',
  !missingHtml.includes('md-chat-file') && missingHtml.includes('别的.pdf'), missingHtml)
ok('an unresolved reference has no href and no button',
  !missingHtml.includes('href=') && !missingHtml.includes('<button'), missingHtml)
ok('the unresolved line does not leak the path as a link',
  !missingHtml.includes('C:/秘密') || !missingHtml.includes('href="C:/秘密'), missingHtml)

const noCallbackHtml = htmlOf('文件：[代数学 讲义.pdf](<C:/x/代数学 讲义.pdf>)', { products })
ok('a product with no open verb is not a dead button',
  !noCallbackHtml.includes('<button') && noCallbackHtml.includes('代数学 讲义.pdf'), noCallbackHtml)

const stemCard = htmlOf('产物/习题解答.pdf', { products, onOpenFile: () => {}, openLabel: '打开' })
ok('a fallback produced path becomes a card when it resolves', stemCard.includes('md-chat-file'), stemCard)
const unresolvedPath = htmlOf('产物/不存在.pdf', { products, onOpenFile: () => {}, openLabel: '打开' })
ok('a fallback path that does not resolve stays text with no dead link',
  !unresolvedPath.includes('md-chat-file') && !unresolvedPath.includes('href='), unresolvedPath)

ok('two file lines yield two blocks and two cards',
  chatMessageNodes('文件：[a.pdf](<C:/x/a.pdf>)\n\n文件：[b.pdf](<C:/x/b.pdf>)', {
    products: [{ name: 'a.pdf' }, { name: 'b.pdf' }],
    onOpenFile: () => {},
    openLabel: '打开',
  }).filter(node => node !== null && typeof node === 'object' && node.type === 'button').length === 2)

/* -------------------------------------------------------------- summary -- */
console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT MESSAGE FAILED (${failures})`)
  process.exit(1)
}
console.log('chat message ok')
