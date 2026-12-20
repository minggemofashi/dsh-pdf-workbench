/**
 * G5 neutral question-HTML rendering: the real Host Markdown renderer, a
 * self-contained page, and the star-map / single-question shell that reuses the
 * exercise-bank interaction with neutral question wording.
 *
 *   node test/general-document-html.test.mjs
 */
import { renderGeneralAnswerHtml, renderGeneralDocumentHtml, renderGeneralDocumentPrintHtml } from '../src/host/general-document-html.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const articleOf = html => {
  const start = html.indexOf('<article')
  const end = html.lastIndexOf('</article>')
  return start < 0 || end < 0 ? '' : html.slice(start, end + 10)
}
const visibleOf = html => html.replace(/<script\b[\s\S]*?<\/script>/giu, '').replace(/<style\b[\s\S]*?<\/style>/giu, '')
const bankDataOf = html => {
  const match = /<script type="application\/json" id="bank-data">([\s\S]*?)<\/script>/u.exec(html)
  return match === null ? null : JSON.parse(match[1])
}

const answerOne = await renderGeneralAnswerHtml('## 步骤\n\n先 **下载**，再运行 `install`。\n\n```js\nconst ready = true\n```\n\n| 项目 | 状态 |\n| --- | --- |\n| 下载 | 完成 |\n\n<script>alert(1)</script>')
ok('answer Markdown becomes safe rendered HTML with heading, emphasis, inline code, fenced code and a table',
  answerOne.includes('<h2') && answerOne.includes('<strong>下载</strong>') && answerOne.includes('<code>install</code>')
    && answerOne.includes('<pre><code') && answerOne.includes('<table>') && !answerOne.includes('<script>alert(1)</script>')
    && answerOne.includes('&lt;script&gt;'))
const answerTwo = await renderGeneralAnswerHtml('当 $x^2 + y^2 = 1$ 时，使用列表：\n\n- 第一点\n- 第二点')
ok('math and lists are rendered by the shared renderer, with real KaTeX markup',
  answerTwo.includes('class="katex') && answerTwo.includes('<ul>') && answerTwo.includes('<li>第一点</li>'), answerTwo.slice(0, 300))

const questions = [
  {
    id: 'q-install',
    prompt: '如何安装 PS？',
    answerHtml: answerOne,
  },
  {
    id: 'q-remove',
    prompt: '怎样卸载并保留 <img src=x onerror=alert(1)> 设置？',
    answerHtml: answerTwo,
  },
]
const document = {
  id: 'doc-example',
  title: 'Photoshop 安装 <指南> & 清理',
  questions,
  map: {
    keywords: [
      { id: 'kw-install', label: '安装准备', questions: ['q-install', 'q-remove'] },
      { id: 'kw-clean', label: '清理', questions: ['q-remove'] },
      { id: 'kw-orphan', label: '已失效', questions: ['q-missing'] },
    ],
    relations: [
      { from: 'kw-install', to: 'kw-clean', label: '先后配合' },
      { from: 'kw-install', to: 'kw-orphan' },
    ],
  },
}
const html = await renderGeneralDocumentHtml(document, { inlineFonts: false })
const article = articleOf(html)
const visibleArticle = visibleOf(article)
const data = bankDataOf(html)
ok('the standalone page carries the escaped title and a complete doctype', html.startsWith('<!doctype html>')
  && html.includes('<title>Photoshop 安装 &lt;指南&gt; &amp; 清理</title>'))
ok('the document uses the bank shell classes and keeps the bank CSS and interaction script',
  html.includes('class="pdfdesk-doc pdfdesk-bank gd-doc"') && html.includes('class="pdfdesk-bank-body gd-body"')
    && html.includes('.pdfdesk-bank.gd-doc .bank-title') && html.includes('data-bank-shortcut'))
ok('the real rendered answers stay inside per-question answer panels',
  article.includes('data-bank-panel="answer"') && article.includes('data-bank-existing="true"')
    && article.includes('<pre><code') && article.includes('<table>') && article.includes('class="katex')
    && article.includes('data-bank-reveal') && article.includes('>显示解答</button>'))
ok('prompt and answer raw HTML stay escaped text, never executable markup in the document body',
  !visibleArticle.includes('<script>alert(1)</script>') && !visibleArticle.includes('<img src=x')
    && visibleArticle.includes('&lt;img src=x onerror=alert(1)&gt;'))
const forbidden = /习题|题库|同逻辑|按逻辑|自动拆解|星级|难度|在笔记中查看|生成解答|掌握度|WANTED|STUDY SHEET|EXERCISE SET|BREAKDOWNS|悬赏单|开始调查/u
ok('no math-only exercise furniture or old bank wording is visible in the article', !forbidden.test(visibleArticle),
  visibleArticle.slice(0, 600))

ok('the home is the star map: one planet per question and per-question star shortcuts',
  article.includes('aria-label="问题星图"') && (article.match(/class="bank-planet"/gu) ?? []).length === 2
    && article.includes('data-bank-planet="0"') && article.includes('data-bank-planet="1"')
    && (article.match(/class="bank-shortcut"/gu) ?? []).length === 2
    && article.includes('data-bank-shortcut="1"') && !visibleArticle.includes('gd-node') && !visibleArticle.includes('gd-map'))
ok('the home titles the document, replaces exercise wording and drops the break-down statistic',
  article.includes('<h1 class="bank-title">Photoshop 安装 &lt;指南&gt; &amp; 清理</h1>')
    && article.includes('QUESTION SET') && article.includes('问题数') && article.includes('已解答数')
    && !visibleArticle.includes('BREAKDOWNS') && article.includes('点击星球预览题目'))
ok('the question preview is neutral, names the question, enters the question and has no star/tag state markup',
  article.includes('aria-label="题目预览"') && article.includes('data-bank-investigate') && article.includes('>进入本题')
    && article.includes('data-bank-bounty-tags') && article.includes('class="gd-bounty-keywords"')
    && !article.includes('data-bank-bounty-stars') && !visibleArticle.includes('同逻辑')
    && !article.includes('bank-qstars') && !article.includes('bank-qtag'))
ok('keywords from this document’s AI map live in the preview payload, not in a keyword-link star map',
  data !== null && data.questions.length === 2
    && data.questions[0].tags === '关键词：安装准备'
    && data.questions[1].tags === '关键词：安装准备 · 清理'
    && !JSON.stringify(data.questions).includes('已失效') && !visibleArticle.includes('查看关键词'))
ok('the preview payload holds each question’s prompt excerpt and solved state',
  data !== null && data.questions[0].summary.includes('如何安装 PS') && data.questions[1].summary.includes('怎样卸载')
    && data.questions.every(question => question.solved === true)
    && data.questions.every(question => question.statusItems.length === 1)
    && data.questions.every(question => question.stars === ''))
ok('each single-question page keeps the question number, statement, answer and feedback form',
  article.includes('id="gd-q-q-install"') && article.includes('data-bank-question="0"')
    && article.includes('id="gd-qtitle-0"') && article.includes('Q</span><strong>01')
    && article.includes('class="bank-statement"') && article.includes('data-bank-panel="answer"')
    && article.includes('data-gd-feedback-send') && article.includes('data-gd-feedback-input')
    && article.includes('>发送消息</button>') && article.includes('data-gd-question-id="q-remove"')
    && (visibleArticle.match(/data-gd-feedback-send/gu) ?? []).length === 2)
ok('the single-question page replaces tabs/scaffold actions with the four question actions and their forms',
  (visibleArticle.match(/data-gd-action="reanswer"/gu) ?? []).length === 2
    && (visibleArticle.match(/data-gd-action="edit"/gu) ?? []).length === 2
    && (visibleArticle.match(/data-gd-action="supplement"/gu) ?? []).length === 2
    && (visibleArticle.match(/data-gd-action="remove"/gu) ?? []).length === 2
    && article.includes('不满意之处（可以留空）') && article.includes('修改后的完整问题')
    && article.includes('对回答的补充要求') && article.includes('修改问题后重答')
    && article.includes('补充要求后重答') && article.includes('确认移除')
    && !visibleArticle.includes('data-bank-tab') && !visibleArticle.includes('bank-tabs')
    && !visibleArticle.includes('让模型自动选择'))
ok('the reader keeps the neutral toolbar, directory, progress, previous/next and print controls',
  article.includes('>返回星图<') && article.includes('data-bank-toc-open') && article.includes('>目录</button>')
    && article.includes('题目进度') && article.includes('data-bank-prev') && article.includes('data-bank-next')
    && article.includes('data-bank-print-all') && article.includes('data-bank-print-current')
    && article.includes('data-bank-jump="1"'))
ok('the document script keeps the feedback protocol and sends the new question action messages to its parent',
  html.includes("type: 'pdfdesk:general-question-feedback'") && html.includes("type: 'pdfdesk:general-question-action'")
    && html.includes('pdfdesk:general-question-action-result')
    && html.includes('window.parent === window') && html.includes('请在通用会话的文档页签里使用。')
    && html.includes('window.location.origin'))
ok('the deep link uses the existing #gd-q-<questionId> hash to open the matching single-question page',
  html.includes("hash.indexOf('#gd-q-')") && html.includes('decodeURIComponent(id)')
    && html.includes("window.addEventListener('hashchange', openFromHash)")
    && html.includes('data-bank-shortcut="\' + index + \'"'))
ok('the page is self-contained and keeps the fixed print helper',
  !/(?:src|href)=["']https?:/iu.test(html) && !html.includes('url(http')
    && html.includes('window.addEventListener(\'beforeprint\'') && html.includes('@media print')
    && article.includes('data-bank-print-all') && article.includes('data-bank-print-current'))
ok('打印本页 on a general question includes its answer even though there is no tab strip',
  html.includes('.pdfdesk-bank.gd-doc[data-print="current"] .bank-question[data-bank-print-current="true"] .bank-panel[data-bank-panel="answer"] { display: block !important; }'))
ok('the reader exposes a button that asks its same-origin parent to export the document as PDF',
  article.includes('data-gd-export-pdf') && html.includes("type: 'pdfdesk:general-export-pdf'")
    && html.includes("message.type === 'pdfdesk:general-export-pdf-result'"))
ok('the two reader scrollbars use quiet slim thumbs that only appear while that pane scrolls',
  html.includes('html.gd-page-scrolling::-webkit-scrollbar-thumb') && html.includes('.gd-doc .bank-toc.gd-toc-scrolling::-webkit-scrollbar-thumb')
    && html.includes('html:has(body.gd-body)::-webkit-scrollbar-thumb { background: transparent;')
    && html.includes("classList.add('gd-page-scrolling')") && html.includes("classList.add('gd-toc-scrolling')")
    && html.includes('window.clearTimeout(pageScrollTimer)') && html.includes('window.clearTimeout(tocScrollTimer)'))
const printHtml = await renderGeneralDocumentPrintHtml(document)
ok('the print/export page is static, prints all questions with answers, and runs no reader script',
  printHtml.includes('data-print="all"') && printHtml.includes('data-print-tab="all"')
    && printHtml.includes('data-bank-question="0"') && printHtml.includes('data-bank-question="1"')
    && printHtml.includes('class="katex') && printHtml.includes('data-bank-panel="answer"')
    && !printHtml.includes('function printCurrent()') && !printHtml.includes('pdfdesk:general-export-pdf'))
const many = Array.from({ length: 20 }, (_, index) => ({ id: `q-${index + 1}`, prompt: `问题 ${index + 1}`, answerHtml: '<p>回答</p>' }))
const manyHtml = await renderGeneralDocumentHtml({ title: '很多问题', questions: many }, { inlineFonts: false })
const manyArticle = articleOf(manyHtml)
const manyData = bankDataOf(manyHtml)
ok('twenty questions make twenty planets, twenty shortcuts and two galaxy pages',
  (manyArticle.match(/class="bank-planet"/gu) ?? []).length === 20
    && (manyArticle.match(/class="bank-shortcut"/gu) ?? []).length === 20
    && manyArticle.includes('data-bank-galaxy="0"') && manyArticle.includes('data-bank-galaxy="1"')
    && manyData !== null && manyData.pages.length === 2
    && many.every((_, index) => manyArticle.includes(`id="gd-q-q-${index + 1}"`))
    && (manyArticle.match(/data-bank-shortcut=/gu) ?? []).length === 20)
ok('twenty questions keep their order and unique anchors in document markup',
  many.every((_, index) => manyHtml.includes(`id="gd-q-q-${index + 1}"`))
    && manyHtml.indexOf('id="gd-q-q-1"') < manyHtml.indexOf('id="gd-q-q-20"')
    && (manyHtml.match(/class="bank-planet"/gu) ?? []).length === 20)

const empty = await renderGeneralDocumentHtml({ title: '空白文档', questions: [] }, { inlineFonts: false })
ok('an empty document renders a quiet empty state with no star map',
  empty.includes('这份文档还没有问题。') && !articleOf(empty).includes('aria-label="问题星图"'))

if (failures > 0) { console.log(`GENERAL DOCUMENT HTML FAILED (${failures}/${checks})`); process.exit(1) }
console.log(`general document html ok (${checks} checks)`)
