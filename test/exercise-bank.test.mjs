/**
 * The exercise-bank document (2026-12-16): star-map home, planet interaction
 * contract, single-question subpages, print rules, and the metadata/auto-mode
 * wire protocol that feeds it.
 *
 *   node test/exercise-bank.test.mjs
 *
 * Pure Node: the real `renderExerciseBankHtml` output is inspected with plain
 * string/regex assertions (no browser needed for the structural checks).
 */
import {
  createCatalog,
  makeMysterySummary,
  mergeCatalog,
} from '../src/host/exercise-catalog.js'
import { renderExerciseBankHtml } from '../src/host/exercise-bank.js'
import { BANK_CSS, BANK_SCRIPT } from '../src/host/exercise-bank-assets.js'
import { extractExerciseMetaFence, stripSolutionsFence } from '../src/client/features/chat/solutions.js'
import { stripCardFence } from '../src/client/features/chat/card.js'
import { htmlActRequest, scaffoldTurnOf } from '../src/client/features/chat/pane.js'
import { pickerActBody } from '../src/client/features/notes/exercise-picker.js'
import { artifactHtmlUrl } from '../src/client/shared/api.js'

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

const bodyOf = html => {
  const start = html.indexOf('<body')
  return start < 0 ? html : html.slice(start)
}
const bankDataOf = html => {
  const match = /<script type="application\/json" id="bank-data">([\s\S]*?)<\/script>/u.exec(html)
  return match === null ? null : JSON.parse(match[1])
}

const TAGS = [['基础', '证明'], ['计算'], ['递推', '反例']]
const ITEMS = ['环上的加法', '一个未知的极限', '反例的构造'].map((shortTitle, index) => ({
  address: `thm-exr-${index + 1}`, shortTitle, stars: index === 1 ? 0 : index + 2, tags: TAGS[index],
  ...makeMysterySummary({ address: `thm-exr-${index + 1}`, shortTitle, tags: TAGS[index] }),
}))
const MARKDOWN = [
  '## 第 1 题', '', '::: stmt', '证明 $1+1=2$。', ':::', '', '::: prf', '由环的定义直接得到。', ':::', '',
  '## 第 2 题', '', '::: stmt', '求一个未完成的极限。', ':::', '', '（解答待生成）', '',
  '## 第 3 题', '', '::: stmt', '构造一个反例。', ':::', '', '::: prf', '取 $n=1$ 即可。', ':::', '',
].join('\n')
const SCAFFOLDS = [
  { headingIndex: 0, mode: 'same', steps: [
    { title: '先证较弱命题', statement: '弱命题的题干。', proof: '弱命题的证明。' },
    { title: '回到原题', statement: '原题随之成立。', proof: '' },
  ] },
  { headingIndex: 1, mode: 'steps', steps: [
    { title: '第一步', statement: '先算辅助极限。', proof: '辅助证明。' },
  ] },
  { headingIndex: 2, mode: 'auto', steps: [
    { title: '旧的自动拆解', statement: '旧数据里的一份自动拆解。', proof: '' },
  ] },
]
const catalog = mergeCatalog(createCatalog('书', 'c01', 'bankseed12345678'), ITEMS, {
  book: '书', code: 'c01', knownAddresses: ITEMS.map(item => item.address), count: 3,
}).catalog
const OPTIONS = {
  title: '书 · 第一章 · 习题一', assetDir: '',
  headingAnchors: ITEMS.map((item, index) => ({ headingIndex: index, address: item.address })),
  scaffolds: SCAFFOLDS, catalog, pageStem: '书 第一章 习题一 解答',
  bookTitle: '书', chapterTitle: '第一章 环与域', chapterCode: 'c01', groupLabel: '习题一',
}
const rendered = await renderExerciseBankHtml(MARKDOWN, OPTIONS)
const text = rendered
const docBody = bodyOf(text).split('<script')[0]
const payload = bankDataOf(text)
const planetButtons = [...docBody.matchAll(/<button type="button" class="bank-planet"[^>]*>[\s\S]*?<\/button>/gu)].map(match => match[0])

/* ------------------------------------------------------------ cover/home -- */
ok('the exercise product gets the self-contained bank document with no network URL',
  text.startsWith('<!doctype html>') && text.includes('class="pdfdesk-doc pdfdesk-bank"')
  && text.includes('data-bank-root data-view="home"') && !/(?:src|href|url\()["'(]?https?:/u.test(text))
ok('the top-left shows exactly one * shortcut per question, before the giant title',
  (docBody.match(/class="bank-shortcut"/gu) ?? []).length === 3
  && docBody.indexOf('class="bank-shortcuts"') < docBody.indexOf('class="bank-title"')
  && (docBody.match(/data-bank-shortcut="(\d+)"/gu) ?? []).join(',') === 'data-bank-shortcut="0",data-bank-shortcut="1",data-bank-shortcut="2"')
ok('the kicker / chapter subtitle / stats reproduce the reference typographic hierarchy',
  docBody.includes('EXERCISE SET') && docBody.includes('/</span><span>习题一 · 环与域')
  && docBody.includes('<p class="bank-chapter"><span>环与域</span></p>')
  && docBody.includes('<div class="bank-stats"')
  && docBody.includes('STUDY SHEET') && docBody.includes('点击星球拾取悬赏单'))
ok('the orbit is decorative SVG behind HTML planet buttons; one ring per question',
  (docBody.match(/<ellipse class="bank-ring/gu) ?? []).length === 3
  && docBody.includes('viewBox="0 0 1000 680"')
  && docBody.includes('role="img" aria-label="第 1 个星系，3 道题，3 条星环"'))
ok('each planet is a small solid dot inside a frame with no printed number',
  planetButtons.length === 3
  && planetButtons.every(button => /<span aria-hidden="true"><\/span><\/button>/u.test(button))
  && planetButtons.every(button => /aria-label="第 \d 题，[^，]+，[^，]+，[^"]+"/u.test(button)))
ok('planet colour is decided only by generated-solution state',
  (planetButtons.filter(button => button.includes('data-solved="true"')).length === 2)
  && (planetButtons.filter(button => button.includes('data-solved="false"')).length === 1))
ok('one galaxy page hides the prev/next controls when all questions fit',
  !docBody.includes('data-bank-galaxy-next') && !docBody.includes('data-bank-galaxy-prev'))
ok('the bank CSS still uses the deep-space lime / light blue-grey tokens and separate planet colours',
  BANK_CSS.includes('--bk-orbit: #6f92ba') && BANK_CSS.includes('--bk-orbit: #c6ef62')
  && BANK_CSS.includes('--bk-star-solved: #8ebbef') && BANK_CSS.includes('--bk-star-solved: #d7ff55')
  && BANK_CSS.includes('.bank-core-halo') && BANK_CSS.includes('radial-gradient(circle, rgba(201, 241, 90, .26)')
  && BANK_CSS.includes('.bank-planet::before') && BANK_CSS.includes('scale(1.5)'))
ok('the split-width title is reduced and leaves room above the chapter subtitle (2026-12-16)',
  docBody.includes('--bank-title-size:clamp(88px, 11vw, 200px);--bank-title-size-sm:clamp(54px, 12vw, 88px)')
  && /@media \(max-width: 1100px\) \{[\s\S]*?\.pdfdesk-bank \.bank-title \{ margin: 0 0 12px; font-size: var\(--bank-title-size-sm, clamp\(54px, 12vw, 88px\)\); line-height: \.95; \}/u.test(BANK_CSS))

/* ----------------------------------------------------------- interaction -- */
ok('the bounty starts hidden and carries the exact status labels/data slots',
  docBody.includes('class="bank-bounty" data-bank-bounty hidden data-bank-pinned="false"')
  && docBody.includes('data-bank-bounty-title') && docBody.includes('data-bank-investigate')
  && docBody.includes('开始调查'))
ok('the script wires hover preview, click-only selection and investigate separation',
  BANK_SCRIPT.includes("button.addEventListener('pointerenter', function () { hoverPlanet(index); })")
  && BANK_SCRIPT.includes('function selectPlanet(index)')
  && BANK_SCRIPT.includes('function investigate(index)')
  && BANK_SCRIPT.includes("target.closest('[data-bank-shortcut]')")
  && BANK_SCRIPT.includes("goQuestion(Number(shortcut.getAttribute('data-bank-shortcut')), { focus: true })")
  && !/function selectPlanet\(index\) \{[\s\S]{0,500}showQuestion\(/.test(BANK_SCRIPT.split('function selectPlanet(index)')[1].split('function ')[0]))
ok('the bounty and planet frame ease in slowly, and a click replays the entrance after hover',
  BANK_CSS.includes('@keyframes bank-bounty-in')
  && /animation: bank-bounty-in \.46s cubic-bezier\(\.22, \.61, \.36, 1\) both/u.test(BANK_CSS)
  && /transition: transform \.32s cubic-bezier\(\.22, \.61, \.36, 1\)/u.test(BANK_CSS)
  && /transition: transform \.36s cubic-bezier\(\.22, \.61, \.36, 1\)/u.test(BANK_CSS)
  && BANK_SCRIPT.includes("bounty.style.animation = 'none'")
  && BANK_SCRIPT.includes('void bounty.offsetWidth')
  && BANK_CSS.includes('animation-duration: .01ms !important')
  && BANK_CSS.includes('transition-duration: .01ms !important'))
ok('the arrival overlay is about 1.3s, bounded below 2s and skipped for reduced motion',
  BANK_SCRIPT.includes('prefers-reduced-motion: reduce')
  && BANK_SCRIPT.includes('duration: 1280') && BANK_SCRIPT.includes('setTimeout(finish, 1850)')
  && BANK_SCRIPT.includes('function runArrival(button, done)')
  && BANK_CSS.includes('.bank-arrival-planet') && BANK_CSS.includes('repeating-conic-gradient'))
ok('shortcut stars are direct entries; the bank script never turns them into selection',
  !/function goQuestion\(index, options\) \{[\s\S]{0,260}selectPlanet/.test(BANK_SCRIPT)
  && BANK_SCRIPT.includes('state.selected = -1;'))

/* -------------------------------------------------------- question pages -- */
ok('all question pages start hidden and no subpage is open by default',
  (docBody.match(/<article class="bank-question"[^>]* hidden /gu) ?? []).length === 3
  && !docBody.includes('aria-selected="true"')
  && docBody.includes('data-bank-reveal aria-expanded="false">显示解答'))
ok('a solved question has an answer tab present and content in a hidden answer panel',
  (docBody.match(/data-bank-tab="answer" data-bank-present="true"/gu) ?? []).length === 2
  && (docBody.match(/data-bank-tab="answer" data-bank-present="false"/gu) ?? []).length === 1
  && docBody.includes('id="bank-panel-0-answer"')
  && docBody.includes('由环的定义直接得到。'))
ok('an unsolved question offers the original generate-answer entry instead of inventing a proof',
  docBody.includes('解答待生成') && docBody.includes('data-bank-generate-answer')
  && BANK_SCRIPT.includes("postAct('exercise-solve', q, data.groupLabel || '')"))
ok('the stored same/steps scaffolds live in independent hidden panels, not folded at the question tail',
  docBody.includes('id="bank-panel-0-same"') && docBody.includes('弱命题的证明。')
  && docBody.includes('id="bank-panel-1-steps"') && docBody.includes('先算辅助极限。')
  && docBody.includes('data-bank-tab="same" data-bank-present="true"')
  && docBody.includes('data-bank-tab="steps" data-bank-present="true"'))
ok('legacy auto data remains readable in its own auto tab, but never adds a third bounty status',
  docBody.includes('旧的自动拆解') && docBody.includes('data-bank-tab="auto" data-bank-present="true"')
  && !JSON.stringify(payload.questions).includes('自动拆解')
  && payload.questions[0].statusItems.map(item => item.label).join(',') === '已生成解答,有同逻辑拆解'
  && payload.questions[1].statusItems.map(item => item.label).join(',') === '待生成解答,有按逻辑拆解')
const chooseStart = BANK_SCRIPT.indexOf('function chooseTab(tab)')
const chooseEnd = BANK_SCRIPT.indexOf('function closeToc()', chooseStart)
const chooseBody = chooseStart < 0 || chooseEnd < 0 ? '' : BANK_SCRIPT.slice(chooseStart, chooseEnd)
ok('opening a missing scaffold tab only shows its quiet panel; a request waits for its explicit button',
  chooseBody !== '' && !chooseBody.includes('requestScaffold(')
  && /switchTab\(tab\)/u.test(chooseBody)
  && chooseBody.includes("if (tab === 'answer' || hasContent(question, tab))")
  && BANK_SCRIPT.includes("target.closest('[data-bank-request-scaffold]')"))
ok('a waiting scaffold panel offers 「查看生成过程」 through the same request button',
  BANK_SCRIPT.includes("requestButton.textContent = waiting ? '查看生成过程' :")
  && BANK_SCRIPT.includes("if (state.waiting !== null && state.waiting.index === state.index && state.waiting.tab === tab)")
  && docBody.includes('data-bank-idle-label="请求同逻辑拆解"'))
ok('scaffold step proofs are collapsed disclosures by default',
  docBody.includes('<details class="bank-step-proof"><summary class="bank-step-proof-label">证明 / PROOF</summary>')
  && !docBody.includes('<details class="bank-step-proof" open'))
ok('only the print buttons open the print dialog; the question article\'s print-state attribute is not a click target',
  BANK_SCRIPT.includes("if (target.closest('button[data-bank-print-all]') !== null) { printAll(); return; }")
  && BANK_SCRIPT.includes("if (target.closest('button[data-bank-print-current]') !== null) { printCurrent(); return; }")
  && !/target\.closest\('\[data-bank-print-current\]'\)/u.test(BANK_SCRIPT))
ok('the embedded payload carries the short title, stars, script summary, tags and act text',
  payload.questions[0].title === '环上的加法' && payload.questions[0].stars === '★★☆☆☆'
  && payload.questions[0].summary === ITEMS[0].summary && payload.questions[0].tags === '#基础  #证明'
  && payload.questions[1].stars === '暂无星级' && payload.questions[0].actText === '证明 $1+1=2$。'
  && payload.groupLabel === '习题一' && payload.pageStem === '书 第一章 习题一 解答')
ok('the page shows honest placeholders for a catalog without an item (no invented title/stars/summary)',
  await renderExerciseBankHtml('## 第 1 题\n\n::: stmt\n只给出题干。\n:::\n', {
    title: 't', headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], scaffolds: [],
    catalog: null, pageStem: '习题 解答', bookTitle: '书', chapterTitle: '第一章', groupLabel: '习题',
  }).then(html => html.includes('题目信息待生成') && html.includes('暂无星级')
    && bankDataOf(html).questions[0].title === '题目信息待生成'
    && bankDataOf(html).questions[0].summary === '题目信息待生成'))
const pageMarkerHtml = await renderExerciseBankHtml('## 第 1 题\n\n::: stmt\n第一句。\n\n· 454 ·\n\n则：第二句。\n:::\n', {
  title: 't', headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], scaffolds: [],
  catalog: null, pageStem: '习题 解答', bookTitle: '书', chapterTitle: '第一章', groupLabel: '习题',
})
ok('a printed page-number line inside a question is dropped at render time, never stored back to the Markdown',
  !pageMarkerHtml.includes('· 454 ·') && pageMarkerHtml.includes('第二句')
  && !bankDataOf(pageMarkerHtml).questions[0].actText.includes('454'),
  bankDataOf(pageMarkerHtml).questions[0].actText)

/* ------------------------------------------------------------- print/JS -- */
ok('print CSS hides the star-map home, bounty, arrival and reader chrome; all/current rules exist',
  BANK_CSS.includes('@media print') && BANK_CSS.includes('.bank-home, .bank-bounty, .bank-arrival, .bank-toc')
  && BANK_CSS.includes('.pdfdesk-bank[data-print="all"] .bank-question { display: block !important; }')
  && BANK_CSS.includes('.pdfdesk-bank[data-print="all"] .bank-panel[data-bank-panel="answer"] { display: block !important; }')
  && BANK_CSS.includes('.pdfdesk-bank[data-print="current"] .bank-question[data-bank-print-current="true"] { display: block !important; }')
  && BANK_CSS.includes('background: #fff !important') && BANK_CSS.includes('break-before: page'))
ok('the print buttons drive all/current modes, open all answers for all, and hide map on home',
  BANK_SCRIPT.includes('function printCurrent()') && BANK_SCRIPT.includes('function printAll()')
  && BANK_SCRIPT.includes("root.setAttribute('data-print', 'current')")
  && BANK_SCRIPT.includes("root.setAttribute('data-print-tab', state.tab === '' ? 'statement' : state.tab)")
  && BANK_SCRIPT.includes('window.addEventListener(\'beforeprint\'') && BANK_SCRIPT.includes('window.addEventListener(\'afterprint\', clearPrint)'))
ok('saving a bank view reports home/question/tab plus pending auto-before signatures to the parent',
  BANK_SCRIPT.includes("type: 'pdfdesk:bank-view'") && BANK_SCRIPT.includes("message.type === 'pdfdesk:restore-bank-view'")
  && BANK_SCRIPT.includes('beforeSame: state.pendingAutoBefore') && BANK_SCRIPT.includes('beforeSteps: state.pendingAutoBefore')
  && BANK_SCRIPT.includes('function applyRemoteView(view, announce)'))

/* ------------------------------------------------------ multi-galaxy pages */
const many = Array.from({ length: 11 }, (_, index) => `## 第 ${index + 1} 题\n\n::: stmt\n第 ${index + 1} 题的题干。\n:::\n`).join('\n')
const manyItems = Array.from({ length: 11 }, (_, index) => ({
  address: `thm-exr-${index + 1}`, shortTitle: `短题${index + 1}`, stars: 3, tags: ['综合'],
  ...makeMysterySummary({ address: `thm-exr-${index + 1}`, shortTitle: `短题${index + 1}`, tags: ['综合'] }),
}))
const manyCatalog = mergeCatalog(createCatalog('书', 'c01', 'manyseed12345678'), manyItems, {
  book: '书', code: 'c01', knownAddresses: manyItems.map(item => item.address), count: 11,
}).catalog
const manyHtml = await renderExerciseBankHtml(many, {
  title: '多星系', headingAnchors: manyItems.map((item, index) => ({ headingIndex: index, address: item.address })),
  scaffolds: [], catalog: manyCatalog, pageStem: '书 习题 解答', bookTitle: '书', chapterTitle: '第一章',
  groupLabel: '习题', inlineFonts: false,
})
const manyBody = bodyOf(manyHtml).split('<script')[0]
const manyPayload = bankDataOf(manyHtml)
ok('11 questions become two galaxies: 10 rings first, then 1; no page exceeds ten rings',
  manyPayload.pages.length === 2 && manyPayload.pages[0].count === 10 && manyPayload.pages[1].count === 1
  && (manyBody.match(/<section class="bank-galaxy"/gu) ?? []).length === 2
  && (manyBody.match(/<ellipse class="bank-ring/gu) ?? []).length === 11)
ok('only multiple galaxies show prev/next buttons, and the * shortcuts switch with the page',
  manyBody.includes('data-bank-galaxy-prev') && manyBody.includes('data-bank-galaxy-next')
  && (manyBody.match(/data-bank-shortcuts-page="0"/gu) ?? []).length === 1
  && (manyBody.match(/data-bank-shortcuts-page="1"/gu) ?? []).length === 1
  && /data-bank-shortcuts-page="0"[^>]*>([\s\S]*?)<\/div>/u.exec(manyBody)[1].match(/class="bank-shortcut"/gu).length === 10
  && /data-bank-shortcuts-page="1"[^>]*>([\s\S]*?)<\/div>/u.exec(manyBody)[1].match(/class="bank-shortcut"/gu).length === 1
  && manyPayload.questions[10].number === '11'
  && manyBody.includes('data-bank-shortcut="10"'))

/* ---------------------------------------------- metadata / auto protocol -- */
const mixed = [
  '已解完。',
  '```pdfdesk-solutions',
  '<!-- 地址：thm-exr-1 -->',
  '解答。',
  '```',
  '```pdfdesk-exercise-meta',
  '[{"address":"thm-exr-1","shortTitle":"短题","stars":4,"tags":["证明"]}]',
  '```',
].join('\n')
ok('the meta fence is parsed as array or {items} and never painted with the solution fence',
  JSON.stringify(extractExerciseMetaFence(mixed)) === JSON.stringify([{ address: 'thm-exr-1', shortTitle: '短题', stars: 4, tags: ['证明'] }])
  && extractExerciseMetaFence('```pdfdesk-exercise-meta\n{"items":[{"address":"x"}]}\n```\n')?.[0]?.address === 'x'
  && !stripSolutionsFence(mixed).includes('pdfdesk-exercise-meta')
  && !stripCardFence(mixed).includes('pdfdesk-exercise-meta'))
ok('broken, empty, non-array or unclosed metadata fences read as no metadata',
  extractExerciseMetaFence('```pdfdesk-exercise-meta\n[bad\n```') === null
  && extractExerciseMetaFence('```pdfdesk-exercise-meta\n{"x":1}\n```') === null
  && extractExerciseMetaFence('```pdfdesk-exercise-meta\n[]') === null
  && extractExerciseMetaFence('none') === null)
const solvePrompt = htmlActRequest({
  action: 'exercise-solve', address: 'thm-exr-1', exercises: 'thm-exr-2', text: '习题一',
  group: 'thm-exr-1,thm-exr-2,thm-exr-3', link: '书 第一章 习题一 解答',
})
ok('a solving prompt asks for one metadata fence covering the whole group, including unsolved picks',
  solvePrompt.includes('pdfdesk-exercise-meta') && solvePrompt.includes('这次要覆盖整组的全部地址：thm-exr-1、thm-exr-2、thm-exr-3。')
  && solvePrompt.includes('只解上面这些题') && solvePrompt.includes('thm-exr-2') && solvePrompt.includes('不要写摘要字段')
  && solvePrompt.includes('stars 是 1–5 的整数') && solvePrompt.includes('tags 是 1–3 个题型标签'))
ok('the picker act carries the full group as an additive field; old calls keep their old shape',
  pickerActBody('b', 'c', 'thm-exr-1', '习题一', ['thm-exr-2'], 'stem', ['thm-exr-1', 'thm-exr-2', 'bad address']).group === 'thm-exr-1,thm-exr-2'
  && !('group' in pickerActBody('b', 'c', 'thm-exr-1', '习题一', ['thm-exr-2'], 'stem')))
const autoPrompt = htmlActRequest({ action: 'scaffold-auto', address: 'thm-exr-1', text: '原题' })
ok('the scaffold prompt tells the model to store the real mode (same/steps), never auto',
  autoPrompt.includes('若本次是「自动」，先选定一种再写实际选中的 "same" 或 "steps"，永远不要写 "auto"。'))
const scaffoldTarget = { kind: 'scaffold', bookId: 'b', code: 'c01', address: 'thm-exr-1', link: 'stem' }
const cardWith = (mode) => ({ address: 'thm-exr-1', scaffold: { mode, steps: [{ title: 't', statement: 's', proof: 'p' }] } })
ok('a direct same/steps scaffold continues to post its own mode',
  scaffoldTurnOf(scaffoldTarget, cardWith('same')).mode === 'same'
  && scaffoldTurnOf(scaffoldTarget, cardWith('steps')).mode === 'steps')
ok('an auto scaffold is stored under the real mode it chose (fallback from the declared line), never as a third mode',
  scaffoldTurnOf(scaffoldTarget, cardWith('auto'), '拆法：自动（本次用按逻辑）\n已收到你的指令。').mode === 'steps'
  && scaffoldTurnOf(scaffoldTarget, cardWith('auto'), '拆法：自动（本次用同逻辑）\n已收到你的指令。').mode === 'same'
  && scaffoldTurnOf(scaffoldTarget, cardWith('auto'), '没有声明选了哪一种。') === null)
ok('artifactHtmlUrl appends only the two whitelisted themes',
  artifactHtmlUrl('b', 'c01', 'a.html', 'dark') === '/pdfdesk/artifact-html?book=b&code=c01&name=a.html&theme=dark'
  && artifactHtmlUrl('b', 'c01', 'a.html', 'light').endsWith('&theme=light')
  && artifactHtmlUrl('b', 'c01', 'a.html') === '/pdfdesk/artifact-html?book=b&code=c01&name=a.html'
  && artifactHtmlUrl('b', 'c01', 'a.html', 'dark" onclick') === '/pdfdesk/artifact-html?book=b&code=c01&name=a.html')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`EXERCISE BANK FAILED (${failures})`)
  process.exit(1)
}
console.log('exercise bank ok')
