/**
 * 片 B: the chapter textbook-exercise HTML renderer (2026-12-19).
 *
 *   node test/chapter-exercise-bank.test.mjs
 *
 * Plain Node, no browser: `renderChapterExerciseHtml` is a pure deterministic
 * function over A's canonical index. The assertions pin the fixed three
 * levels (chapter galaxies → section star map → one question), the fact that
 * every statement is present from the first byte, the answer/暂无解答 split,
 * the metadata rules, escaping, the 1s blur + reduced-motion hook, deep-link
 * and bank-view support, the no-network promise and byte determinism.
 * The browser interactions (posting the two acts, hash focus, transition)
 * are exercised by the out-of-tree headless check.
 *
 * @module dsh-pdf-workbench/test/chapter-exercise-bank
 */
import {
  CHAPTER_BANK_RENDERER_VERSION,
  CHAPTER_EXERCISES_TITLE,
  chapterAnswerBodyOf,
  chapterGalaxyGeometry,
  renderChapterExerciseHtml,
} from '../src/host/chapter-exercise-bank.js'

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

/** The text of one question article, or ''. */
function articleOf(html, address) {
  const at = html.indexOf(`data-textbook-question="${address}"`)
  if (at < 0) return ''
  const start = html.lastIndexOf('<article', at)
  const end = html.indexOf('</article>', at)
  return start < 0 || end < 0 ? '' : html.slice(start, end + '</article>'.length)
}

/** The text of one section view, or ''. */
function sectionOf(html, sectionId) {
  const at = html.indexOf(`data-textbook-section-view="${sectionId}"`)
  if (at < 0) return ''
  const end = html.indexOf('</section>', at)
  return end < 0 ? html.slice(at) : html.slice(at, end + '</section>'.length)
}

/* -------------------------------------------------------------- fixture -- */
const groups = [
  { sectionId: 's-1', label: '习题一', order: 1, number: '1.1', title: '集合与映射', addresses: ['thm-exr-1', 'thm-exr-2'] },
  {
    sectionId: 's-2', label: '习题二', order: 2, number: '1.2', title: '群与子群',
    addresses: Array.from({ length: 12 }, (_, index) => `thm-exr-${index + 3}`),
  },
]
const statements = new Map([
  ['thm-exr-1', '设 $x>0$，证明 $x+\\frac{1}{x}\\ge 2$。'],
  ['thm-exr-2', '证明：<script>alert("x")</script> 与 <img src=x onerror="boom()"> 都不能执行。'],
  ['thm-exr-3', '计算 $\\frac{1}{2}+\\frac{1}{3}$，并说明理由。'],
  ['thm-exr-4', '判断命题“若 $a>b$ 则 $a^2>b^2$”是否正确。'],
  ['thm-exr-5', '写出旧框答案中的结论。'],
  ['thm-exr-6', '第 6 题：证明子群的交仍是子群。'],
  ['thm-exr-7', '第 7 题：写出一个三阶群的例子。'],
])
const numbers = new Map([['thm-exr-13', '11*'], ['thm-exr-14', '12']])
const questions = []
for (const group of groups) {
  group.addresses.forEach((address, position) => {
    questions.push({
      address,
      sectionId: group.sectionId,
      position,
      number: numbers.get(address) ?? String(position + 1),
      page: position + 1,
      statement: statements.get(address) ?? `第 ${position + 1} 题：这是第 ${group.label} 的第 ${position + 1} 道合成习题。`,
    })
  })
}
const index = {
  format: 1,
  version: 1,
  kind: 'chapter-exercise-index',
  book: 'book-b',
  code: 'c09',
  source: { sha256: 'a'.repeat(64), size: 1234, mtimeMs: 77, parserVersion: 9 },
  groups,
  questions,
  answers: {
    'thm-exr-3': {
      body: '::: stmt\nOLD-FAKE-STEM 不应出现在新题干里\n:::\n\n**证明**：由旧答案正文可得 $1+2=3$。',
      updatedAt: '2026-01-02T00:00:00.000Z',
      origin: 'md',
    },
    'thm-exr-4': {
      body: '（解答待生成）',
      updatedAt: '2026-01-02T00:00:00.000Z',
      origin: 'solutions',
    },
    'thm-exr-5': {
      body: '## 第 1 题\n\n::: prf\n旧框内正文：$\\pi>3$。\n:::',
      updatedAt: '2026-01-02T00:00:00.000Z',
      origin: 'solutions',
    },
  },
  orphanAnswers: {},
  meta: {
    'thm-exr-2': { shortTitle: '<b>短标题</b>', stars: 5, tags: ['<i>标签</i>'], summary: '<u>摘要</u>', summaryTemplate: 2 },
    'thm-exr-3': { shortTitle: '短标题甲', stars: 4, tags: ['不等式', '构造'], summary: '这是摘要甲。', summaryTemplate: 0 },
    'thm-exr-6': { shortTitle: '', stars: 0, tags: [], summary: '', summaryTemplate: 0 },
    'thm-exr-7': { shortTitle: '零星期短标题', stars: 0, tags: [], summary: '', summaryTemplate: 0 },
  },
  scaffolds: {},
  legacy: {
    products: [{ stem: '旧 习题一 解答', label: '习题一', addresses: ['thm-exr-1'], answers: 1, meta: 1, scaffolds: 0, unmapped: [], warnings: ['OLD-LEGACY-STMT 不应显示'] }],
    unmapped: [], warnings: [],
  },
  generatedAt: '2026-01-01T00:00:00.000Z',
  hash: 'b'.repeat(64),
}
const before = JSON.stringify(index)
const options = { bookTitle: '一本书', chapterTitle: '第一章 群', book: 'book-b', code: 'c09', theme: 'light' }

const html = await renderChapterExerciseHtml(index, options)
const htmlAgain = await renderChapterExerciseHtml(index, options)
const htmlDark = await renderChapterExerciseHtml(index, { ...options, theme: 'dark' })

/* ----------------------------------------------------------- the layers -- */
ok('the document is a complete self-contained HTML page with the light theme',
  html.startsWith('<!doctype html>') && html.includes('<html lang="zh" data-theme="light">') && html.includes('</html>'))
ok('dark theme stamps data-theme="dark" and differs from the light page',
  htmlDark.includes('<html lang="zh" data-theme="dark">') && htmlDark !== html && htmlDark.length > 1000)
ok('there is one home view, two section views and one star map per section',
  (html.match(/data-textbook-view="home"/gu) ?? []).length === 1
  && (html.match(/data-textbook-section-view="/gu) ?? []).length === 2
  && (html.match(/data-section-id="s-1"/gu) ?? []).length === 1
  && (html.match(/data-section-id="s-2"/gu) ?? []).length === 1)
ok('the home shows one orbital-map galaxy per section with its label, title and exercise count',
  (html.match(/class="cx-galaxy"/gu) ?? []).length === 2
  && html.includes('data-textbook-section="s-1"') && html.includes('data-textbook-section="s-2"')
  && html.includes('习题一') && html.includes('习题二') && html.includes('集合与映射') && html.includes('群与子群')
  && html.includes('进入习题二星图：群与子群，12 道习题')
  && (html.match(/class="cx-glyph"/gu) ?? []).length === 2
  && html.includes('class="cx-orbit-map"'))
ok('every question of a section has a planet — 12 in 习题二, not paged down to 10',
  (sectionOf(html, 's-2').match(/class="tb-planet"/gu) ?? []).length === 12
  && (sectionOf(html, 's-1').match(/class="tb-planet"/gu) ?? []).length === 2
  && (html.match(/class="tb-planet"/gu) ?? []).length === 14)
ok('a section with more than ten questions gets a deterministic multi-band layout',
  chapterGalaxyGeometry('seed', 12).rings.length === 12
  && chapterGalaxyGeometry('seed', 13).rings.length === 13
  && chapterGalaxyGeometry('seed', 20).rings.length === 20
  && chapterGalaxyGeometry('seed', 5).rings.length === 5)
ok('all 14 questions have a hidden single-question article with both anchors',
  (html.match(/class="tb-view tb-question"/gu) ?? []).length === 14
  && questions.every(question => html.includes(`id="addr-${question.address}"`)
    && html.includes(`data-pdfdesk-address="${question.address}"`)))

/* -------------------------------------------------------- all statements -- */
ok('the chapter overview is navigation only: no question stems, lists, answers or print button appear inside it',
  (() => {
    const start = html.indexOf('data-textbook-view="home"')
    const end = html.indexOf('data-textbook-section-view=', start)
    const home = html.slice(start, end < 0 ? undefined : end)
    return home.includes('data-cx-page="0"')
      && !home.includes('data-textbook-jump')
      && !home.includes('class="tb-qitem"')
      && !home.includes('data-textbook-question=')
      && !home.includes('data-textbook-print')
      && !questions.some(question => home.includes(question.statement))
  })())
ok('the section star-map view also lists every question of that section',
  (() => {
    const section = sectionOf(html, 's-2')
    return questions.filter(question => question.sectionId === 's-2')
      .every(question => section.includes(`data-textbook-jump="${question.address}"`))
  })())
ok('a plain statement appears only below the overview: section list, question article and print sheet, plus the data block',
  ['thm-exr-6', 'thm-exr-7', 'thm-exr-8'].every(address => {
    const text = questions.find(question => question.address === address)?.statement ?? ''
    return html.split(text).length - 1 === 4
  }))
ok('long statements are never collapsed behind <details> or hidden', !html.includes('<details'))
ok('the source statement is used verbatim (only index.questions[].statement)',
  (() => {
    const match = /<script type="application\/json" id="textbook-data">([\s\S]*?)<\/script>/u.exec(html)
    if (match === null) return false
    const data = JSON.parse(match[1])
    return data.questions.length === 14
      && data.questions.every((item, position) => item.address === index.questions[position].address
        && item.statement === index.questions[position].statement)
      && data.questions.some(item => item.statement === '证明：<script>alert("x")</script> 与 <img src=x onerror="boom()"> 都不能执行。')
  })())
ok('raw HTML in a statement is escaped, never executed: script/img/onerror stay text',
  !html.includes('<script>alert("x")</script>') && !html.includes('<img src=x onerror=')
  && html.includes('&lt;script&gt;alert(') && html.includes('&lt;img src=x onerror='))

/* --------------------------------------------------- answer / no answer -- */
ok('a pending question shows 暂无解答; a solved one shows its answer instead',
  (html.match(/data-textbook-answer="pending"/gu) ?? []).length === 12
  && (html.match(/data-textbook-answer="present"/gu) ?? []).length === 2
  && articleOf(html, 'thm-exr-4').includes('暂无解答')
  && !articleOf(html, 'thm-exr-3').includes('暂无解答')
  && articleOf(html, 'thm-exr-5').includes('旧框内正文'))
ok('the pending answer body （解答待生成） is treated as no answer, not rendered as a proof',
  !articleOf(html, 'thm-exr-4').includes('（解答待生成）') && articleOf(html, 'thm-exr-4').includes('暂无解答'))
ok('an old ::: prf / ## heading wrapper is cleaned off the answer body',
  articleOf(html, 'thm-exr-5').includes('旧框内正文') && !articleOf(html, 'thm-exr-5').includes('::: prf') && !articleOf(html, 'thm-exr-5').includes('## 第 1 题'))
ok('a leading old ::: stmt block in the answer is not shown and never becomes the statement',
  !html.includes('OLD-FAKE-STEM') && !articleOf(html, 'thm-exr-3').includes('OLD-FAKE-STEM'))
ok('the answer section is separate from the statement: the statement block has only the source text',
  (() => {
    const article = articleOf(html, 'thm-exr-3')
    const statementAt = article.indexOf('class="tb-statement"')
    const answerAt = article.indexOf('class="tb-answer"')
    if (statementAt < 0 || answerAt < 0 || answerAt < statementAt) return false
    const statement = article.slice(statementAt, answerAt)
    return statement.includes('计算') && statement.includes('class="katex"') && !statement.includes('由旧答案正文可得')
      && article.slice(answerAt).includes('由旧答案正文可得')
  })())
ok('legacy report strings are never rendered into the page',
  !html.includes('OLD-LEGACY-STMT') && !html.includes('旧 习题一 解答'))
ok('chapterAnswerBodyOf is pure and reusable: prf wrapper, pending placeholder, stmt block',
  chapterAnswerBodyOf('::: prf\n**证明**：正文。\n:::') === '正文。'
  && chapterAnswerBodyOf('（解答待生成）') === ''
  && chapterAnswerBodyOf('') === ''
  && chapterAnswerBodyOf('::: stmt\n旧题干\n:::\n\n正文。') === '正文。'
  && chapterAnswerBodyOf('### 思路\n\n正文。', 'canonical') === '### 思路\n\n正文。'
  && chapterAnswerBodyOf('::: stmt\n旧题干\n:::\n\n正文。', 'canonical') === '正文。')

/* ------------------------------------------------------------- metadata -- */
ok('stars, short title, tags and summary come from index.meta[address]',
  articleOf(html, 'thm-exr-3').includes('★★★★☆') && articleOf(html, 'thm-exr-3').includes('短标题甲')
  && articleOf(html, 'thm-exr-3').includes('#不等式') && articleOf(html, 'thm-exr-3').includes('#构造')
  && articleOf(html, 'thm-exr-3').includes('这是摘要甲。'))
ok('a zero rating and empty fields show no star / tag / summary at all',
  !articleOf(html, 'thm-exr-6').includes('class="tb-stars"')
  && !articleOf(html, 'thm-exr-6').includes('★') && !articleOf(html, 'thm-exr-6').includes('class="tb-tag"')
  && !articleOf(html, 'thm-exr-6').includes('class="tb-summary"'))
ok('a non-empty shortTitle with zero stars still shows as the heading, without a star row',
  articleOf(html, 'thm-exr-7').includes('零星期短标题') && !articleOf(html, 'thm-exr-7').includes('class="tb-stars"'))
ok('metadata text is escaped: <b>/<i>/<u> never become markup',
  !html.includes('<b>短标题</b>') && !html.includes('<i>标签</i>') && !html.includes('<u>摘要</u>')
  && html.includes('&lt;b&gt;短标题&lt;/b&gt;') && html.includes('&lt;i&gt;标签&lt;/i&gt;') && html.includes('&lt;u&gt;摘要&lt;/u&gt;'))

/* --------------------------------------------------------- motion / JS -- */
ok('the section transition is a one-second blur keyframe with backdrop-filter',
  html.includes('@keyframes tb-veil') && html.includes('1000ms') && html.includes('backdrop-filter: blur(16px)')
  && html.includes('data-textbook-transition'))
ok('reduced motion is honoured in both CSS and JS (skip the transition)',
  html.includes('@media (prefers-reduced-motion: reduce)') && html.includes("matchMedia('(prefers-reduced-motion: reduce)')")
  && html.includes('reducedMotion()') && html.includes('tb-transition is-active'))
ok('programmatic focus is gated on a real user activation (no focus-without-user-activation policy log)',
  html.includes('navigator.userActivation') && html.includes('function canFocus()')
  && html.includes('if (!canFocus()) return;')
  && !/addEventListener\('load'[\s\S]{0,120}\.focus\(/u.test(html))
ok('deep links work from #addr-/#section- and ?address=/?section=, with hashchange',
  html.includes("indexOf('#addr-')") && html.includes("indexOf('#section-')")
  && html.includes('URLSearchParams') && html.includes("addEventListener('hashchange'"))
ok('the page speaks the existing bank-view / focus / restore / refresh protocol',
  html.includes("type: 'pdfdesk:bank-view'") && html.includes('pdfdesk:restore-bank-view')
  && html.includes('pdfdesk:focus-address') && html.includes('pdfdesk:focus-section') && html.includes('pdfdesk:refresh-bank'))
ok('the solve button posts the existing exercise-solve act with the selected address and whole-group scope',
  html.includes("type: 'pdfdesk:act', action: 'exercise-solve'")
  && html.includes('exercises: question.address') && html.includes('group: all')
  && html.includes('bookId: data.bookId || \'\', code: data.code || \'\''))
ok('the ask button carries the frozen ask-ai contract fields and only the current statement',
  html.includes("action: 'ask-ai', source: 'textbook-exercise'")
  && html.includes("label: '问 AI 这道题'") && html.includes('ref: { bookId: data.bookId || \'\', code: data.code || \'\', address: question.address }')
  && html.includes('prompt: prompt'))
ok('every question offers both question actions; standalone pages disable them with a hint',
  (html.match(/data-textbook-solve/gu) ?? []).length >= 14
  && (html.match(/data-textbook-ask/gu) ?? []).length >= 14
  && html.includes('data-textbook-standalone-note') && html.includes("root.setAttribute('data-standalone', 'true')"))

/* ------------------------------------------- overview pagination / print -- */
const sevenGroups = [
  ...groups,
  ...Array.from({ length: 5 }, (_, i) => ({
    sectionId: `s-x${i + 3}`, label: `习题${'三四五六七'[i]}`, order: i + 3, number: `1.${i + 3}`,
    title: `补充分节${i + 1}`, addresses: [`extra-${i + 1}`],
  })),
]
const sevenQuestions = [
  ...questions,
  ...sevenGroups.slice(2).map((group, i) => ({
    address: `extra-${i + 1}`, sectionId: group.sectionId, position: 0, number: '1', page: i + 1,
    statement: `补充第 ${i + 1} 题：这题不能出现在章级星系总览里。`,
  })),
]
const sevenHtml = await renderChapterExerciseHtml({ ...index, groups: sevenGroups, questions: sevenQuestions, answers: {}, meta: {} }, options)
const sevenHome = (() => {
  const start = sevenHtml.indexOf('data-textbook-view="home"')
  const end = sevenHtml.indexOf('data-textbook-section-view=', start)
  return sevenHtml.slice(start, end < 0 ? undefined : end)
})()
const firstPageOnly = (() => {
  const start = sevenHome.indexOf('data-cx-page="0"')
  const end = sevenHome.indexOf('<div class="cx-page" data-cx-page="1"', start)
  return start < 0 || end < 0 ? '' : sevenHome.slice(start, end)
})()
ok('seven groups become two overview pages: five galaxies on page one and the remaining two on page two',
  (sevenHtml.match(/<div class="cx-page"/gu) ?? []).length === 2
  && (sevenHtml.match(/class="cx-galaxy"/gu) ?? []).length === 7
  && (firstPageOnly.match(/class="cx-galaxy"/gu) ?? []).length === 5
  && sevenHtml.includes('<div class="cx-page" data-cx-page="1" hidden>')
  && !sevenHome.includes('补充第 5 题：这题不能出现在章级星系总览里。')
  && sevenHtml.includes('补充第 5 题'))
ok('top map shortcuts are circled-star ⊛ entries scoped to each page (five, then two)',
  (sevenHtml.match(/>⊛<\/button>/gu) ?? []).length === 7
  && /data-cx-shortcuts-page="0">(?:[^<]|<[^\/])*?data-cx-shortcut="s-1"[\s\S]*?data-cx-shortcut="s-x5"/u.test(sevenHtml)
  && /data-cx-shortcuts-page="1" hidden>[\s\S]{0,900}data-cx-shortcut="s-x6"[\s\S]{0,900}data-cx-shortcut="s-x7"/u.test(sevenHtml)
  && !sevenHtml.includes('class="shortcut"') && !sevenHtml.includes('> * </button>') && !sevenHtml.includes('>*</button>'))
ok('the overview pager exists exactly when needed, starts disabled on page one and announces 01 / 02',
  sevenHtml.includes('data-cx-page-prev aria-label="上一页" title="上一页" disabled>←</button>')
  && sevenHtml.includes('data-cx-page-position aria-live="polite">01 / 02</span>')
  && sevenHtml.includes('data-cx-page-next aria-label="下一页" title="下一页">→</button>')
  && sevenHtml.includes('05 GALAXIES · ONE SYSTEM EACH')
  && !html.includes('class="cx-pager"'))
ok('pagination is client-side on the same self-contained page with no extra request/route',
  sevenHtml.includes('data-cx-page-prev') && sevenHtml.includes('function paintHomePage()')
  && sevenHtml.includes("state.page = clampPage(state.page)")
  && sevenHtml.includes("report();") && sevenHtml.includes("return { view: 'home', galaxy: state.page };")
  && sevenHtml.includes("addEventListener('click'"))
ok('the home omits chapter print; each section owns one print button and a hidden answer-bearing print sheet',
  (html.match(/class="tb-btn tb-print-btn" data-textbook-print/gu) ?? []).length === 2
  && (html.match(/class="tb-print-sheet"/gu) ?? []).length === 2
  && (html.match(/class="tb-print-q"/gu) ?? []).length === 14
  && sectionOf(html, 's-2').includes('打印本节')
  && sectionOf(html, 's-2').includes('由旧答案正文可得')
  && html.includes('.tb-print-sheet { display: none; }')
  && html.includes('.pdfdesk-textbook .tb-section:not([hidden]) { display: block !important;')
  && html.includes('.pdfdesk-textbook .cx-home { display: none !important; }'))
ok('the pagination controls are small round neighbors of the existing star-map footer, with the ⊛ hint',
  html.includes('点击星系进入分节星图 · 点 <b>⊛</b> 直达') && sevenHtml.includes('class="cx-nav-btn"')
  && html.includes('class="cx-home-foot"') && html.includes('class="cx-field-foot"')
  && sevenHtml.includes('07 个分节')
  && sevenHtml.includes('<strong>07</strong><span>GROUPS</span>')
  && sevenHtml.includes('<strong>02</strong><span>PAGES</span>'),
  { hint: html.includes('点击星系进入分节星图 · 点 <b>⊛</b> 直达'), nav: sevenHtml.includes('class="cx-nav-btn"'), foot: html.includes('class="cx-home-foot"'), field: html.includes('class="cx-field-foot"'), sevenNote: sevenHtml.includes('07 个分节'), groups: sevenHtml.includes('<strong>07</strong><span>GROUPS</span>'), pages: sevenHtml.includes('<strong>02</strong><span>PAGES</span>') })

/* --------------------------------------------------------- containment -- */
ok('no external resource or link is referenced (KaTeX fonts stay inline data URIs)',
  !/(?:src|href)="(?:https?:)?\/\//u.test(html) && !html.includes('<link ')
  && !/@import\s/u.test(html) && !/url\(\s*['"]?https?:/u.test(html))
ok('KaTeX math is rendered and its inline font stylesheet is present',
  html.includes('class="katex"') && html.includes('data:font/woff2;base64,')
  && html.includes('.katex-display'))
ok('the old BANK_SCRIPT state machine is not imported or inlined',
  !html.includes('data-bank-root') && !html.includes('data-bank-galaxy') && !html.includes('bank-bounty'))

/* ------------------------------------------------------- determinism -- */
ok('the same index + renderer + theme produce byte-identical HTML', html === htmlAgain)
ok('generatedAt is not rendered; changing it alone does not change a byte',
  !html.includes('2026-01-01T00:00:00.000Z')
  && await renderChapterExerciseHtml({ ...index, generatedAt: '2099-12-31T23:59:59.000Z' }, options) === html)
ok('the renderer leaves the canonical index untouched', JSON.stringify(index) === before)
ok('renderer version and unified page title are exported for the service and the route',
  CHAPTER_BANK_RENDERER_VERSION === 2 && CHAPTER_EXERCISES_TITLE === '章节习题'
  && html.includes('<title>一本书 · 第一章 群 · 章节习题</title>'))

/* ------------------------------------------------------------- empty -- */
const empty = {
  ...index, groups: [], questions: [], answers: {}, meta: {}, legacy: { products: [], unmapped: [], warnings: [] },
}
const emptyHtml = await renderChapterExerciseHtml(empty, options)
ok('a chapter with no exercises still renders a valid home with 本章暂无习题',
  emptyHtml.startsWith('<!doctype html>') && emptyHtml.includes('本章暂无习题')
  && !emptyHtml.includes('data-textbook-section-view=') && (emptyHtml.match(/class="tb-view tb-question"/gu) ?? []).length === 0
  && emptyHtml.includes('data-textbook-view="home"'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAPTER EXERCISE BANK FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter exercise bank ok')
