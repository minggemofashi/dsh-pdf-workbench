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

/* ---------------------------------------- legacy bold-lead exercise pages -- */
// 2026-12-17: real old 袁荣 第五章 习题五 解答 pages use no `::: stmt` / `::: prf`
// boxes at all: `**题.** ★★★☆☆ …` is the problem and `**解.** …` is the answer
// (38/38 questions on the reported page). The bank must split them so the answer
// lands in the 解答 panel, and the five-slot stars move from the statement to the
// header/home payload. The fixture below is that shape with a catalog that has
// no stars; the `::: stmt/prf` path must not regress and marker-less old drafts
// must keep the old statement fallback.
const LEGACY_MARKDOWN = [
  '## 5.1.1 存在区间与第三次近似解', '',
  '**题.** ★★☆☆☆ 在矩形区域上考虑方程。', '',
  '**解.** 在 $R$ 上取 Picard 序列。', '',
  '## 5.1.2 二阶方程的第二次近似解', '',
  '**题.** ★★★☆☆ 求第二次近似解。', '',
  '**解.** 令 $y_1=y$，化为方程组。', '',
  '## 5.1.3 高阶方程的解数', '',
  '**题.** ★★★☆☆ 设 $a,b$ 为常数，讨论解数。', '',
  '**解.** 右端连续可微，故解唯一。', '',
].join('\n')
const LEGACY_OPTIONS = {
  title: '书 · 第五章 · 习题五', assetDir: '', scaffolds: [],
  headingAnchors: ['thm-exr-1', 'thm-exr-2', 'thm-exr-3'].map((address, index) => ({ headingIndex: index, address })),
  catalog: { items: [], galaxy: { seed: 'legacyseed12345678', layoutCount: 3 } },
  pageStem: '书 第五章 习题五 解答', bookTitle: '书', chapterTitle: '第五章', groupLabel: '习题五',
}
const legacyHtml = await renderExerciseBankHtml(LEGACY_MARKDOWN, LEGACY_OPTIONS)
const legacyBody = bodyOf(legacyHtml).split('<script')[0]
const legacyPayload = bankDataOf(legacyHtml)
const bankArticles = html => [...html.matchAll(/<article class="bank-question"[^>]*data-bank-question="(\d+)"[^>]*>[\s\S]*?<\/article>/gu)].map(match => match[0])
const statementHtmlOf = article => {
  const marker = article.indexOf('bank-statement-prose')
  return marker < 0 ? '' : article.slice(article.indexOf('>', marker) + 1, article.indexOf('</section>', marker))
}
const answerHtmlOf = article => {
  const marker = article.indexOf('bank-proof-prose')
  return marker < 0 ? '' : article.slice(marker, article.indexOf('</section>', marker))
}
const legacyArticles = bankArticles(legacyHtml)
const legacyStatements = legacyArticles.map(statementHtmlOf)
const legacyAnswers = legacyArticles.map(answerHtmlOf)
ok('a legacy **题.** + **解.** page is split into statement and answer, every answer solved',
  legacyPayload.questions.length === 3
  && legacyPayload.questions.every(question => question.solved === true)
  && legacyPayload.questions.map(question => question.title).join('|') === '5.1.1 存在区间与第三次近似解|5.1.2 二阶方程的第二次近似解|5.1.3 高阶方程的解数'
  && legacyPayload.questions.map(question => question.number).join(',') === '01,02,03'
  && legacyArticles.length === 3
  && (legacyBody.match(/data-bank-tab="answer" data-bank-present="true"/gu) ?? []).length === 3
  && (legacyBody.match(/class="bank-panel bank-panel-answer"[^>]*data-bank-existing="true"/gu) ?? []).length === 3,
  legacyPayload.questions.map(question => question.solved))
ok('the legacy statement keeps 题. and the problem, and holds no answer, star or fold',
  legacyStatements.length === 3
  && legacyStatements[0].includes('<strong>题.</strong>')
  && legacyStatements[0].includes('在矩形区域上考虑方程')
  && legacyStatements[1].includes('求第二次近似解')
  && legacyStatements[2].includes('设')
  && legacyStatements.every((html, index) => !html.includes(['Picard', '化为方程组', '连续可微'][index]))
  && legacyStatements.every(html => !html.includes('pdfdesk-ex--sol') && !html.includes('<details') && !html.includes('★'))
  && !/<summary[^>]*>\s*解\.?\s*<\/summary>/u.test(legacyStatements.join('\n')),
  legacyStatements.map(html => html.slice(0, 100)))
ok('the answer panel shows the whole legacy answer as prose, without a second 解. fold',
  legacyAnswers.length === 3
  && legacyAnswers[0].includes('Picard') && legacyAnswers[1].includes('化为方程组') && legacyAnswers[2].includes('右端连续可微，故解唯一')
  && legacyAnswers.every(html => !html.includes('<details') && !html.includes('pdfdesk-ex--sol') && !html.includes('<summary'))
  && legacyAnswers.every(html => !html.includes('bank-empty') && !html.includes('解答待生成'))
  && !/<summary[^>]*>\s*解\.?\s*<\/summary>/u.test(legacyAnswers.join('\n')),
  legacyAnswers.map(html => html.slice(0, 100)))
ok('legacy five-slot stars move from the statement to the question header and home payload',
  legacyPayload.questions.map(question => question.stars).join(',') === '★★☆☆☆,★★★☆☆,★★★☆☆'
  && legacyPayload.questions.every(question => !question.actText.includes('★') && !question.actText.includes('**解.**'))
  && legacyPayload.questions[0].actText === '**题.** 在矩形区域上考虑方程。'
  && legacyBody.includes('<span class="bank-qstars">★★☆☆☆</span>')
  && (legacyBody.match(/<span class="bank-qstars">★★★☆☆<\/span>/gu) ?? []).length === 2
  && legacyBody.includes('aria-label="第 1 题，5.1.1 存在区间与第三次近似解，★★☆☆☆，已生成解答"'),
  legacyPayload.questions.map(question => question.stars))

// A real catalog rating wins over the star label printed in a legacy statement.
const overrideHtml = await renderExerciseBankHtml(LEGACY_MARKDOWN.split('## 5.1.2')[0], {
  ...LEGACY_OPTIONS,
  headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }],
  catalog: { items: [{ address: 'thm-exr-1', shortTitle: '目录给的标题', stars: 5, tags: [] }], galaxy: { seed: 'legacyseed12345678', layoutCount: 1 } },
})
const overridePayload = bankDataOf(overrideHtml)
const overrideArticle = bankArticles(overrideHtml)[0] ?? ''
ok('catalog stars take priority over the legacy five-slot label, which is still removed from the statement',
  overridePayload.questions[0].stars === '★★★★★'
  && overridePayload.questions[0].title === '目录给的标题'
  && overrideArticle.includes('<span class="bank-qstars">★★★★★</span>')
  && !statementHtmlOf(overrideArticle).includes('★')
  && statementHtmlOf(overrideArticle).includes('在矩形区域上考虑方程'),
  { stars: overridePayload.questions[0].stars, title: overridePayload.questions[0].title })

// 基础物理下 c22 shape: **题目** is the problem, **分析**/**解**/**答**/**讨论**
// belong to the answer. 分析 is a plan, not part of the question, so it starts
// the answer; the panel renders all parts as ordinary bold paragraphs (no folds).
const PHYSICS_MARKDOWN = [
  '## 22-8 折线导体的动生电动势', '',
  '**题目** 两段导线成 30° 角，求电势差。', '',
  '**分析** 各点速度相同。', '',
  '**解** 取坐标轴。', '',
  '**答** $U=1.9\\times10^{-3}$ V。', '',
  '**讨论** 只有竖直投影有贡献。', '',
].join('\n')
const physicsHtml = await renderExerciseBankHtml(PHYSICS_MARKDOWN, {
  ...LEGACY_OPTIONS, headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], catalog: null,
})
const physicsPayload = bankDataOf(physicsHtml)
const physicsArticle = bankArticles(physicsHtml)[0] ?? ''
const physicsStatement = statementHtmlOf(physicsArticle)
const physicsAnswer = answerHtmlOf(physicsArticle)
ok('a **题目**/**分析**/**解**/**答** legacy page puts 分析 onward in the answer, fully visible',
  physicsPayload.questions[0].solved === true && physicsPayload.questions[0].stars === '暂无星级'
  && physicsStatement.includes('两段导线成') && !physicsStatement.includes('各点速度相同')
  && !physicsStatement.includes('取坐标轴') && !physicsStatement.includes('只有竖直投影')
  && !physicsStatement.includes('<details') && !physicsStatement.includes('pdfdesk-ex--sol')
  && physicsAnswer.includes('各点速度相同') && physicsAnswer.includes('取坐标轴')
  && physicsAnswer.includes('只有竖直投影') && physicsAnswer.includes('<strong>解</strong>')
  && !physicsAnswer.includes('<details') && !physicsAnswer.includes('pdfdesk-ex--sol')
  && !physicsAnswer.includes('两段导线成'),
  { statement: physicsStatement.slice(0, 120), answer: physicsAnswer.slice(0, 160) })

// Common legacy label spellings: bold without punctuation, punctuation inside
// the bold run, and a plain `解.` line.
const VARIANT_MARKDOWN = [
  '## 题一', '', '**题.** 求 $x$。', '', '**解** 由定义得。', '',
  '## 题二', '', '**题.** 求 $y$。', '', '**解：** 由对称性得。', '',
  '## 题三', '', '**题.** 求 $z$。', '', '解. 由公式得。', '',
].join('\n')
const variantHtml = await renderExerciseBankHtml(VARIANT_MARKDOWN, {
  ...LEGACY_OPTIONS,
  headingAnchors: ['题一', '题二', '题三'].map((_, index) => ({ headingIndex: index, address: `thm-exr-${index + 1}` })),
  catalog: null,
})
const variantPayload = bankDataOf(variantHtml)
const variantArticles = bankArticles(variantHtml)
ok('**解**, **解：** and plain 解. label variants all split and strip their label',
  variantPayload.questions.every(question => question.solved === true)
  && variantArticles.length === 3
  && variantArticles.every((article, index) => statementHtmlOf(article).includes(['求', '求', '求'][index])
    && !statementHtmlOf(article).includes('<details'))
  && variantArticles[0].includes('由定义得') && variantArticles[1].includes('由对称性得') && variantArticles[2].includes('由公式得')
  && variantArticles.every(article => !answerHtmlOf(article).includes('<details')
    && !answerHtmlOf(article).includes('<summary') && !answerHtmlOf(article).includes('pdfdesk-ex--sol')),
  variantPayload.questions.map(question => question.solved))

// A **解.** marker with nothing after it is not a real answer: solved stays false.
const emptyLegacyHtml = await renderExerciseBankHtml('## 第 1 题\n\n**题.** ★★☆☆☆ 只有题目。\n\n**解.**\n', {
  ...LEGACY_OPTIONS, headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], catalog: null,
})
ok('a legacy answer marker with no answer text is not counted as solved',
  bankDataOf(emptyLegacyHtml).questions[0].solved === false
  && emptyLegacyHtml.includes('data-bank-tab="answer" data-bank-present="false"')
  && statementHtmlOf(bankArticles(emptyLegacyHtml)[0] ?? '').includes('只有题目')
  && !emptyLegacyHtml.includes('略'), 'empty legacy answer')

// Stars are metadata even before an answer exists: a legacy page whose 解.
// marker is absent/empty still moves the five-slot label to the header, while
// remaining unsolved and keeping the problem in the statement.
const starsNoAnswerHtml = await renderExerciseBankHtml('## 第 1 题\n\n**题.** ★★★★☆ 只有题目的星标。\n', {
  ...LEGACY_OPTIONS, headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], catalog: null,
})
const starsNoAnswerPayload = bankDataOf(starsNoAnswerHtml)
const starsNoAnswerArticle = bankArticles(starsNoAnswerHtml)[0] ?? ''
ok('legacy five-slot stars are read even when the page has no answer marker yet',
  starsNoAnswerPayload.questions[0].solved === false
  && starsNoAnswerPayload.questions[0].stars === '★★★★☆'
  && starsNoAnswerArticle.includes('<span class="bank-qstars">★★★★☆</span>')
  && statementHtmlOf(starsNoAnswerArticle).includes('只有题目的星标')
  && !statementHtmlOf(starsNoAnswerArticle).includes('★'),
  { stars: starsNoAnswerPayload.questions[0].stars, solved: starsNoAnswerPayload.questions[0].solved })

// New `::: stmt` / `::: prf` pages keep their box path, including a `**解.**`
// label inside the proof box (stripped, never turned into a nested fold).
const boxedHtml = await renderExerciseBankHtml([
  '## 第 1 题', '', '::: stmt', '盒子题干，求 $x$。', ':::', '',
  '::: prf', '**解.** 由新格式直接给出。', ':::', '',
].join('\n'), { ...LEGACY_OPTIONS, headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], catalog: null })
const boxedPayload = bankDataOf(boxedHtml)
const boxedArticle = bankArticles(boxedHtml)[0] ?? ''
ok('the new ::: stmt/prf path is not affected by legacy splitting and still strips a 解. label',
  boxedPayload.questions[0].solved === true
  && statementHtmlOf(boxedArticle).includes('盒子题干') && !statementHtmlOf(boxedArticle).includes('由新格式')
  && answerHtmlOf(boxedArticle).includes('由新格式直接给出') && !answerHtmlOf(boxedArticle).includes('<details')
  && !answerHtmlOf(boxedArticle).includes('<summary') && !answerHtmlOf(boxedArticle).includes('pdfdesk-ex--sol'),
  { statement: statementHtmlOf(boxedArticle).slice(0, 120), answer: answerHtmlOf(boxedArticle).slice(0, 120) })

// Marker-less old drafts stay on the old fallback: whole body as the statement,
// never an invented answer or star. This covers the real Serre c07 shape and the
// 代数学基础 c02 shape (a `**题位**` + `**证明**` page with no per-problem `**题.**`).
const markerlessHtml = await renderExerciseBankHtml('## 7.1 诱导表示的推广\n\n设群同态，证明下列公式。\n\n证明。\n\n由同构直接得到。\n', {
  ...LEGACY_OPTIONS, headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], catalog: null,
})
const markerlessArticle = bankArticles(markerlessHtml)[0] ?? ''
ok('a marker-less old draft keeps the fallback statement and never invents an answer or stars',
  bankDataOf(markerlessHtml).questions[0].solved === false
  && bankDataOf(markerlessHtml).questions[0].stars === '暂无星级'
  && markerlessHtml.includes('data-bank-tab="answer" data-bank-present="false"')
  && statementHtmlOf(markerlessArticle).includes('设群同态') && statementHtmlOf(markerlessArticle).includes('由同构直接得到')
  && answerHtmlOf(markerlessArticle) === ''
  && !markerlessHtml.includes('data-bank-existing="true"'),
  { statement: statementHtmlOf(markerlessArticle).slice(0, 120) })

const proofLeadHtml = await renderExerciseBankHtml([
  '## 习题一 解答', '', '**题位**：书页 50。', '',
  '### 1 特征 $p$ 域的 Frobenius 公式', '', '设 $F$ 是域，证明公式。', '',
  '**证明**', '', '由二项式定理。', '',
].join('\n'), { ...LEGACY_OPTIONS, headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], catalog: null })
const proofLeadPayload = bankDataOf(proofLeadHtml)
const proofLeadArticle = bankArticles(proofLeadHtml)[0] ?? ''
ok('a **题位** + **证明** page without per-problem 题. markers is not mistaken for a legacy split',
  proofLeadPayload.questions[0].solved === false
  && proofLeadHtml.includes('data-bank-tab="answer" data-bank-present="false"')
  && statementHtmlOf(proofLeadArticle).includes('设') && statementHtmlOf(proofLeadArticle).includes('由二项式定理')
  && answerHtmlOf(proofLeadArticle) === '',
  { solved: proofLeadPayload.questions[0].solved })

// Several `**题.**` blocks inside one `##` is not one question: splitting at the
// first 解. would put the remaining problems inside question 1's answer, so the
// whole-section fallback stays instead.
const multiStemHtml = await renderExerciseBankHtml([
  '## 习题五', '', '**题.** 第一题。', '', '**解.** 第一解。', '',
  '**题.** 第二题。', '', '**解.** 第二解。', '',
].join('\n'), { ...LEGACY_OPTIONS, headingAnchors: [{ headingIndex: 0, address: 'thm-exr-1' }], catalog: null })
const multiStemPayload = bankDataOf(multiStemHtml)
ok('a section holding several **题.** blocks keeps the old whole-section fallback',
  multiStemPayload.questions.length === 1
  && multiStemPayload.questions[0].solved === false
  && multiStemHtml.includes('data-bank-tab="answer" data-bank-present="false"')
  && statementHtmlOf(bankArticles(multiStemHtml)[0] ?? '').includes('第一题')
  && statementHtmlOf(bankArticles(multiStemHtml)[0] ?? '').includes('第二解'),
  { solved: multiStemPayload.questions[0].solved })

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
ok('print leaves its print-only state set until afterprint instead of clearing it synchronously',
  BANK_SCRIPT.includes('window.focus(); window.print();')
  && !BANK_SCRIPT.includes('if (typeof window.print === \'function\') window.print();'))
ok('saving a bank view reports home/question/tab plus pending auto-before signatures to the parent',
  BANK_SCRIPT.includes("type: 'pdfdesk:bank-view'") && BANK_SCRIPT.includes("message.type === 'pdfdesk:restore-bank-view'")
  && BANK_SCRIPT.includes('beforeSame: state.pendingAutoBefore') && BANK_SCRIPT.includes('beforeSteps: state.pendingAutoBefore')
  && BANK_SCRIPT.includes('function applyRemoteView(view, announce)'))
ok('the question toolbar adds 导出 PDF beside the two existing print buttons, in the same button group',
  docBody.includes('class="bank-printbtns" role="group" aria-label="打印与导出"')
  && docBody.indexOf('data-bank-print-all') < docBody.indexOf('data-bank-print-current')
  && docBody.indexOf('data-bank-print-current') < docBody.indexOf('data-bank-export-pdf')
  && docBody.includes('data-bank-export-pdf title="导出整份习题为带文本层的 PDF（使用本机 Edge/Chrome）">导出 PDF</button>'))
ok('the export button posts to its parent and restores its label from the result message',
  BANK_SCRIPT.includes('function exportPdf(button)') && BANK_SCRIPT.includes("type: 'pdfdesk:artifact-export-pdf'")
  && BANK_SCRIPT.includes('pdfdesk:artifact-export-pdf-result') && BANK_SCRIPT.includes('function finishExport(message)')
  && BANK_SCRIPT.includes("button.textContent = '正在生成 PDF…'") && BANK_SCRIPT.includes("button.disabled = true")
  && BANK_SCRIPT.includes("button.disabled = false") && BANK_SCRIPT.includes('导出失败，重试'))
ok('a canonical export request adds its section id; a legacy page sends only the message type',
  BANK_SCRIPT.includes("var message = { type: 'pdfdesk:artifact-export-pdf' };")
  && BANK_SCRIPT.includes("var canonicalSection = data.canonicalSolve === true ? String(data.canonicalSectionId || '') : '';")
  && BANK_SCRIPT.includes("if (canonicalSection !== '') message.section = canonicalSection;")
  && BANK_SCRIPT.includes("host.postMessage(message, '*');"))
const printOnly = await renderExerciseBankHtml(MARKDOWN, { ...OPTIONS, print: 'all', inlineFonts: false })
ok('the export page is static and prints every question with its complete answer, without the reader script',
  printOnly.includes('data-print="all"') && printOnly.includes('data-print-tab="all"')
  && printOnly.includes('data-bank-question="0"') && printOnly.includes('data-bank-question="2"')
  && printOnly.includes('由环的定义直接得到。') && printOnly.includes('data-bank-panel="answer"')
  && !printOnly.includes('function printAll()') && !printOnly.includes('data-bank-export-pdf-result')
  && !printOnly.includes('pdfdesk:bank-view') && !printOnly.includes('pdfdesk:artifact-export-pdf'))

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
  solvePrompt.includes('pdfdesk-exercise-meta') && solvePrompt.includes('这次元数据要覆盖整组的全部地址：thm-exr-1、thm-exr-2、thm-exr-3。')
  && solvePrompt.includes('这些地址只用于星图元数据，不是本次解题范围；只解「地址」行列出的题。')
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

// 2026-12-19: the legacy single-question page gets only one additive action
// beside 显示解答 / the old tabs. It reuses the existing F2 ask-ai channel.
ok('each legacy single-question action bar adds a 问 AI 这道题 button beside 显示解答 and before the old tabs',
  (docBody.match(/data-bank-ask-ai/gu) ?? []).length === 3
  && /显示解答<\/button><button type="button" class="bank-cta bank-askai" data-bank-ask-ai>问 AI 这道题<\/button><div class="bank-tabs"/u.test(docBody)
  && docBody.includes('class="bank-cta bank-askai"'))
ok('the legacy bank script defines one askAiAbout click path posting ask-ai without a synthetic solve or text field',
  text.includes('function askAiAbout(question)')
  && text.includes("if (target.closest('[data-bank-ask-ai]') !== null) {")
  && text.includes("type: 'pdfdesk:act', action: 'ask-ai', address: question.address")
  && text.includes("label: '问 AI 这道题', prompt: prompt")
  && text.includes('String.fromCharCode(10)'))
ok('print-only legacy pages stay inert without the interactive script',
  !printOnly.includes('function askAiAbout(question)') && printOnly.includes('data-bank-ask-ai'))
// 2026-12-23: exercise pages use the in-page 问 AI 这道题 entry for the whole
// question; their shared bridge skips the generic selected-text 「引用」 report.
// Other pages still carry the same bridge without a bank root and keep quoting.
ok('exercise pages keep 问 AI 这道题 while the shared bridge skips their generic selection quote',
  text.includes("document.querySelector('[data-bank-root]') !== null")
  && text.includes("document.addEventListener('mouseup'")
  && text.includes('data-bank-ask-ai')
  && text.includes('function askAiAbout(question)'))
ok('the shared bridge still carries the selection report for non-bank pages',
  text.includes('type: SELECT_TYPE, text: text, address: selectionAddress(selection)')
  && text.includes('window.parent.postMessage({ type: SELECT_TYPE'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`EXERCISE BANK FAILED (${failures})`)
  process.exit(1)
}
console.log('exercise bank ok')
