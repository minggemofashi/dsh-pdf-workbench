/**
 * Approved chapter overview renderer + automatic old-bank section rendering.
 *
 *   node test/chapter-exercise-bank.test.mjs
 *
 * Pure Node, synthetic canonical index. Pins: only the galaxy atlas is ever
 * rendered for the chapter page; each galaxy is a link to `?section=`; title
 * captions use KaTeX; desktop viewport is locked against scroll chaining; and
 * `?section=` is the mature old-bank homepage built from canonical questions.
 */
import {
  CHAPTER_BANK_RENDERER_VERSION,
  CHAPTER_EXERCISES_TITLE,
  chapterExerciseSectionsOf,
  renderChapterExerciseHtml,
  renderChapterSectionHtml,
} from '../src/host/chapter-exercise-bank.js'
import { renderExerciseBankHtml } from '../src/host/exercise-bank.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}
const counts = [5, 11, 8, 12, 8, 6, 4]
const titles = ['与傅里叶$^{\\text{①}}$级数有关的概念', '傅里叶三角级数', '傅里叶变换', '含参数 $t$ 的积分', '欧拉积分', '卷积', '广义函数']
const groups = []
const questions = []
const answers = {}
const meta = {}
const scaffolds = {}
for (let g = 0; g < counts.length; g += 1) {
  const addresses = []
  for (let i = 0; i < counts[g]; i += 1) {
    const address = `q-${g + 1}-${i + 1}`
    addresses.push(address)
    questions.push({
      address, sectionId: `s-${g + 1}`, position: i, number: String(i + 1),
      page: g + 2,
      statement: g === 0 && i === 1
        ? `UNIQUE_STATEMENT_1_2 第一段证明 $x^2\\ge 0$。\na) 第一小问。\nb) 第二小问。`
        : `UNIQUE_STATEMENT_${g + 1}_${i + 1} 证明 $x^2\\ge 0$。`,
    })
  }
  groups.push({ sectionId: `s-${g + 1}`, label: `习题${'一二三四五六七'[g]}`, order: g, number: String(g + 1), title: titles[g], addresses })
}
answers['q-1-1'] = { body: 'CANONICAL_FIRST_ANSWER 由定义可得 $a+b=b+a$。', origin: 'canonical' }
answers['q-1-2'] = { body: '::: prf\nSECOND_ANSWER_FIRST 第一段。\nSECOND_ANSWER_SECOND 第二段。\n:::', origin: 'canonical' }
meta['q-1-1'] = { shortTitle: '傅里叶系数', stars: 4, tags: ['Fourier', '系数'], summary: 'META_SUMMARY_FIRST' }
scaffolds['q-1-1'] = { same: { steps: [{ title: '第一步', statement: 'SAME_STATEMENT', proof: 'SAME_PROOF' }] } }
const index = {
  format: 1, version: 1, kind: 'chapter-exercise-index', book: 'book1', code: 'c01',
  source: { sha256: 'x' }, groups, questions, answers, meta, scaffolds,
  generatedAt: '2026-12-19T00:00:00.000Z', hash: 'synthetic',
}
const options = { bookTitle: '傅里叶分析', chapterTitle: '第十八章 傅里叶级数', book: 'book1', code: 'c01', assetDir: '', theme: 'light' }
const html = await renderChapterExerciseHtml(index, options)
const htmlAgain = await renderChapterExerciseHtml({ ...index, generatedAt: '2099-01-01T00:00:00.000Z' }, options)
const htmlDark = await renderChapterExerciseHtml(index, { ...options, theme: 'dark' })

ok('renderer version is bumped for the final architecture and the title is 章节习题',
  CHAPTER_BANK_RENDERER_VERSION === 16 && CHAPTER_EXERCISES_TITLE === '章节习题')
ok('the chapter page renders only the approved overview: 7 galaxy links across two pages (5 + 2), no retired inner views',
  (html.match(/class="cx-galaxy"/gu) ?? []).length === 7
  && (html.match(/data-cx-page="[01]"/gu) ?? []).length === 2
  && html.includes('data-cx-page="1" hidden')
  && !html.includes('class="tb-view') && !html.includes('class="tb-planet"') && !html.includes('class="tb-question"')
  && !html.includes('data-textbook-question=') && !html.includes('data-textbook-section-view='),
  { galaxies: (html.match(/class="cx-galaxy"/gu) ?? []).length })
ok('the overview contains no statement, answer, metadata summary or generatedAt from the index',
  !html.includes('UNIQUE_STATEMENT_') && !html.includes('CANONICAL_FIRST_ANSWER') && !html.includes('META_SUMMARY_FIRST')
  && !html.includes('2026-12-19T00:00:00.000Z'))
ok('same index/options render byte-identically; generatedAt is ignored; dark is only a theme change',
  html === htmlAgain && htmlDark !== html && htmlDark.includes('<html lang="zh" data-theme="dark">')
  && html.includes('<html lang="zh" data-theme="light">'))
ok('the chapter title and seven groups reuse large title/stats without question content',
  html.includes('class="cx-title"') && html.includes('>章节习题</h1>') && html.includes('<strong>07</strong><span>GROUPS</span>')
  && html.includes('<strong>54</strong><span>EXERCISES</span>') && html.includes('<strong>02</strong><span>PAGES</span>'))
ok('every galaxy is a real link to its old-bank section view, not a button switching retired tb-section views',
  html.includes('href="?book=book1&amp;code=c01&amp;section=s-1"') && html.includes('href="?book=book1&amp;code=c01&amp;section=s-7"')
  && /<a class="cx-galaxy"[^>]+href="\?book=book1&amp;code=c01&amp;section=s-1"/u.test(html)
  && /<a class="cx-shortcut"[^>]+href="\?book=book1&amp;code=c01&amp;section=s-1"[^>]*>⊛<\/a>/u.test(html)
  && htmlDark.includes('section=s-1') && htmlDark.includes('theme=dark'), html.slice(html.indexOf('class="cx-galaxy"'), html.indexOf('class="cx-galaxy"') + 240))
ok('top shortcuts follow pagination: five on the first page and two on the hidden second page',
  (html.match(/class="cx-shortcut"/gu) ?? []).length === 7
  && (html.match(/data-cx-shortcuts-page="0"/gu) ?? []).length === 1 && (html.match(/data-cx-shortcuts-page="1"/gu) ?? []).length === 1)
const glyphs = html.split('<svg class="cx-glyph"').slice(1).map(chunk => chunk.slice(0, chunk.indexOf('</svg>')))
ok('each galaxy is a miniature star map: rings saturate at 12 and dots follow the exercise count',
  glyphs.length === 7
  && JSON.stringify(glyphs.map(g => (g.match(/class="cx-g-ring/gu) ?? []).length)) === JSON.stringify([5, 11, 8, 12, 8, 6, 4])
  && JSON.stringify(glyphs.map(g => (g.match(/class="cx-g-dot/gu) ?? []).length)) === JSON.stringify(counts))
const firstCaption = html.slice(html.indexOf('<span class="cx-cap-sub">'), html.indexOf('</a>', html.indexOf('<span class="cx-cap-sub">')))
ok('the real c18 caption pattern is rendered by KaTeX: its visible caption has .katex and no raw $^{...}$',
  firstCaption.includes('class="katex"') && firstCaption.includes('傅里叶') && !firstCaption.includes('$^{') && !firstCaption.includes('\\text'),
  firstCaption.slice(0, 280))
ok('section captions come from source titles; non-math captions remain ordinary text',
  html.includes('>傅里叶三角级数</span>') && html.indexOf('class="katex"') > 0
  && (html.match(/class="cx-cap-sub"/gu) ?? []).length === 7)
ok('bottom pager, live counters and field labels are present only for the two-page state',
  html.includes('data-cx-page-prev') && html.includes('data-cx-page-next') && html.includes('data-cx-page-position')
  && html.includes('05 GALAXIES · ONE SYSTEM EACH') && html.includes('ORBITAL FIELD / 01'))
ok('the overview page locks the desktop viewport and disables overscroll wheel chaining (the bounce fix)',
  html.includes('overscroll-behavior-y: none') && html.includes('@media (min-width: 861px) and (min-height: 720px)')
  && html.includes('body.pdfdesk-textbook-body { height: 100%; min-height: 0; overflow: hidden;')
  && html.includes('.pdfdesk-textbook .cx-home { height: 100%; min-height: 0; overflow: hidden; }'))
ok('the home script remembers its galaxy page and section target through the existing bank-view/restore messages, never through retired views',
  html.includes('data-cx-current-page') && !html.includes('goSection(')
  && html.includes("type: 'pdfdesk:bank-view'") && html.includes("'pdfdesk:restore-bank-view'")
  && html.includes("view: { view: 'home', galaxy: page }")
  && html.includes("view: { view: 'section', sectionId: sid }")
  && html.includes("typeof view.sectionId === 'string'")
  && html.includes("window.location.replace(link.getAttribute('href'))")
  && html.includes('target.closest(\'[data-cx-page-next]\')'))
ok('⊛ is kept above both the full-page layer and the large title line box, with pointer hit-testing fixed in CSS',
  html.includes('.cx-page { pointer-events: none; }') && html.includes('.cx-page .cx-galaxy { pointer-events: auto; }')
  && html.includes('.cx-shortcuts { position: relative; z-index: 4; }')
  && html.includes('.cx-shortcut { position: relative; z-index: 5; }'))
ok('print rules keep all chapter overview chrome out of any print job',
  html.includes('.pdfdesk-textbook .cx-home { display: none !important; }'))

const onePage = await renderChapterExerciseHtml({ ...index, groups: [groups[0]], questions: questions.slice(0, 5), answers: {}, meta: {}, scaffolds: {} }, options)
ok('single-page chapter omits prev/next controls; empty chapter shows its honest empty state',
  !/<button[^>]*data-cx-page-next/u.test(onePage) && !/<button[^>]*data-cx-page-prev/u.test(onePage)
  && (onePage.match(/class="cx-galaxy"/gu) ?? []).length === 1
  && await renderChapterExerciseHtml({ ...index, groups: [], questions: [], answers: {}, meta: {}, scaffolds: {} }, options).then(text => text.includes('本章暂无习题') && !/<a class="cx-galaxy"/u.test(text)))
const emptyGuide = await renderChapterExerciseHtml({ ...index, groups: [], questions: [], answers: {}, meta: {}, scaffolds: {} }, options)
ok('the empty state states the normal workflow explicitly: open PDF → chat → prefix/OCR → generate notes → extract source into cards',
  emptyGuide.includes('一般流程：打开 PDF → 聊天 → 建立前缀与 OCR → 生成笔记 → 提取原文为卡片。')
  && emptyGuide.includes('完成上述流程后重新打开本页即可。'))
ok('the empty exercise page also offers the note preparation entry sharing prefix and OCR',
  emptyGuide.includes('data-cx-open-note-prep') && emptyGuide.includes('准备笔记：建立前缀与 OCR')
  && emptyGuide.includes("action: 'open-note-prep'"))
ok('below 860px the empty-state card stays in flow with the intro/stat/footer stack instead of floating over them',
  emptyGuide.includes('@media (max-width: 860px)')
  && emptyGuide.includes('.pdfdesk-textbook .cx-empty-state { position: relative; left: auto; top: auto; transform: none; margin: 8px auto 0; }'))
ok('an empty atlas footer does not tell the reader to click a galaxy that does not exist',
  emptyGuide.includes('先在笔记页建立前缀并 OCR，再回来查看') && !emptyGuide.includes('点击星系进入分节星图'))

const sections = chapterExerciseSectionsOf(index)
ok('every canonical group has a deterministic old-bank section page target', sections.length === 7
  && sections[0].fileName === 'section-01.html' && sections[6].fileName === 'section-07.html'
  && sections[0].sectionId === 's-1' && sections[6].sectionId === 's-7')
const section = await renderChapterSectionHtml(index, 's-1', options)
const sectionDark = await renderChapterSectionHtml(index, 's-1', { ...options, theme: 'dark' })
ok('the section page is the mature old exercise-bank homepage, not the retired tb-section view',
  section.includes('data-bank-root') && section.includes('class="bank-home"') && section.includes('class="bank-title"')
  && section.includes('>习题一</h1>') && !section.includes('class="tb-section"') && !section.includes('class="tb-question"'))
ok('generated section pages stamp the requested light/dark data-theme so the existing bank dark rules activate',
  section.includes('<html lang="zh" data-theme="light">')
  && sectionDark.includes('<html lang="zh" data-theme="dark">')
  && sectionDark.includes('href="?book=book1&amp;code=c01&amp;theme=dark&amp;reset=1"'),
  { light: section.slice(0, 100), dark: sectionDark.slice(0, 100) })
ok('old-bank planets match canonical questions; answers are shown on the right problem and pending remains honest',
  (section.match(/class="bank-planet"/gu) ?? []).length === 5
  && (section.match(/data-bank-planet="[^"]*" data-solved="true"/gu) ?? []).length === 2
  && section.includes('CANONICAL_FIRST_ANSWER') && section.includes('SECOND_ANSWER') && section.includes('解答待生成'))
ok('statements remain source verbatim via KaTeX and the old bank controls exist (ask AI / generate / print / catalog)',
  section.includes('UNIQUE_STATEMENT_1_1') && section.includes('class="katex"')
  && section.includes('data-bank-ask-ai') && section.includes('data-bank-generate-answer')
  && section.includes('data-bank-print-all') && section.includes('data-bank-print-current'))
const bankRaw = /<script type="application\/json" id="bank-data">([\s\S]*?)<\/script>/u.exec(section)
const bankData = bankRaw === null ? null : JSON.parse(bankRaw[1])
ok('old-bank metadata/scaffolds come from the canonical index (title, stars, tags, summary, same-steps)',
  bankData !== null && bankData.questions[0].title === '傅里叶系数' && bankData.questions[0].stars === '★★★★☆'
  && bankData.questions[0].tags.includes('#Fourier') && bankData.questions[0].summary === 'META_SUMMARY_FIRST'
  && bankData.questions[0].same === true && bankData.questions[1].solved === true)
ok('an existing same/steps scaffold exposes its own 重新生成 control while missing modes keep the request button',
  section.includes('data-bank-regenerate-scaffold="same"')
  && section.includes('aria-label="重新生成同逻辑拆解"')
  && section.includes('data-bank-idle-label="重新生成"')
  && !section.includes('data-bank-regenerate-scaffold="steps"')
  && section.includes('data-bank-request-scaffold="steps"'))
ok('the bank script reopens the running task, distinguishes regenerate, and names the canonical section in scaffold acts',
  section.includes("if (hasExisting && regenerate !== true) return;")
  && section.includes("postAct('scaffold-' + tab, question, question.actText || question.title || '', hasExisting);")
  && section.includes("if (data.canonicalSolve === true && action.indexOf('scaffold') === 0) {")
  && section.includes("if (regenerate === true) payload.regenerate = true;")
  && section.includes("regenButton.textContent = taskWaiting ? '查看生成过程'")
  && section.includes("var regenerate = target.closest('[data-bank-regenerate-scaffold]');"))
ok('generated old-bank section pages carry canonical solve scope so 生成解答 still reaches the unified collection',
  bankData?.canonicalSolve === true
  && bankData?.canonicalExercises === 'q-1-1,q-1-2,q-1-3,q-1-4,q-1-5'
  && section.includes('payload.exercises = String(data.canonicalExercises')
  && section.includes('payload.group = String(data.groupLabel'))
ok('generated sections also report canonicalSectionId/address and restore their old homepage without changing plain old products',
  bankData?.canonicalSectionId === 's-1'
  && section.includes("var canonicalSection = data.canonicalSolve === true ? String(data.canonicalSectionId || '') : ''")
  && section.includes("return { view: 'section', sectionId: canonicalSection, galaxy: state.galaxy }")
  && section.includes('payload.sectionId = canonicalSection')
  && section.includes("if (view.view === 'home' || view.view === 'section')")
  && section.includes("if (typeof view.address === 'string' && view.address !== '')")
  && section.includes("if (data.canonicalSolve === true && action === 'exercise-solve')"))
ok('a canonical section export carries its section id so the Host can print that exact section',
  section.includes("var message = { type: 'pdfdesk:artifact-export-pdf' };")
  && section.includes("var canonicalSection = data.canonicalSolve === true ? String(data.canonicalSectionId || '') : '';")
  && section.includes("if (canonicalSection !== '') message.section = canonicalSection;")
  && section.includes("host.postMessage(message, '*');"))
const sectionPrint = await renderChapterSectionHtml(index, 's-1', { ...options, print: 'all' })
ok('a canonical section renders a static print-all page for PDF export without reader script or back link',
  sectionPrint.includes('data-print="all"') && sectionPrint.includes('data-print-tab="all"')
  && sectionPrint.includes('CANONICAL_FIRST_ANSWER') && sectionPrint.includes('SECOND_ANSWER')
  && !sectionPrint.includes('function printAll()') && !sectionPrint.includes('data-bank-export-pdf-result')
  && !sectionPrint.includes('class="bank-atlas-back"'))
ok('single-newline multi-part statements and answers are kept as separate prose paragraphs while math structure survives',
  section.includes('UNIQUE_STATEMENT_1_2') && /<\/p>\s*<p>a\) 第一小问/u.test(section)
  && /<\/p>\s*<p>b\) 第二小问/u.test(section)
  && /<p>SECOND_ANSWER_FIRST/u.test(section)
  && /<\/p>\s*<p>SECOND_ANSWER_SECOND/u.test(section),
  { a: /<\/p>\s*<p>a\) 第一小问/u.test(section), b: /<\/p>\s*<p>b\) 第二小问/u.test(section), ans1: /<p>SECOND_ANSWER_FIRST/u.test(section), ans2: /<\/p>\s*<p>SECOND_ANSWER_SECOND/u.test(section) })
const plainOld = await renderExerciseBankHtml('## 第 1 题\n\n正文。\n', { headingAnchors: [{ headingIndex: 0, address: 'x' }] })
ok('generated section pages add a return link to 章节习题 with explicit reset while regular old products remain unchanged by default',
  section.includes('class="bank-atlas-back"') && section.includes('href="?book=book1&amp;code=c01&amp;reset=1"')
  && section.includes('title="返回章节习题总览"') && plainOld !== '' && plainOld.includes('<html lang="zh">')
  && !plainOld.includes('class="bank-atlas-back"'),
  { generated: section.includes('class="bank-atlas-back"'), href: section.includes('href="?book=book1&amp;code=c01&amp;reset=1"'), plainLength: plainOld.length, plainHasBack: plainOld.includes('class="bank-atlas-back"') })
ok('the old-bank section pages are deterministic and unknown section ids fail explicitly',
  section === await renderChapterSectionHtml(index, 's-1', options)
  && await renderChapterSectionHtml(index, 'missing', options).then(() => false, error => /unknown exercise section/u.test(error.message)))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`CHAPTER EXERCISE BANK FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter exercise bank ok')
