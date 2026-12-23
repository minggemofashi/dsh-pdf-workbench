/**
 * N3: the answer card fence, the income button's pure state machine and the
 * notebook/absorb transport shapes.
 *
 *   node test/chat-card.test.mjs
 *
 * Plain Node + one SSR render. Groups:
 *   1. `extractCard` / `stripCardFence`: a legal fence, no fence, broken JSON,
 *      several fences, a streaming half-written fence;
 *   2. `qaCardOf` / `cardWriteBlockOf`, the token estimate and `cardHasAddress`;
 *   3. `incomeState` / `incomePhaseAfter` / `incomeLabelKey`: the button is
 *      hidden without notes or without a card, and the click asks a paid-turn
 *      question only when the notebook has no card at the address;
 *   4. the request bodies, and the four transport calls against a stubbed
 *      `fetch` (URL, method, body, failure envelope);
 *   5. absorb polling stops on done/failed;
 *   6. locale pairs and the `qaContract` fence instruction;
 *   7. the pane wiring (fence stripped, row mounted, no storage);
 *   8. SSR: the fence never reaches the bubble and the row's visibility rules;
 *   9. N7b: the compact generate/load row, its client-memory key and the
 *      answer-card transport (no DOM);
 *  10. B5: the address of an answered 给简单题 turn stands in for a missing
 *      fence (fence first, turn address second, no address hides the row).
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-card
 */
import { readFileSync } from 'node:fs'

import {
  absorbBody,
  absorbErrorText,
  absorbTaskState,
  addBlockBody,
  addNotebookBlock,
  answerCardBlockOf,
  answerCardBody,
  answerCardButton,
  answerCardFailureCode,
  answerCardKey,
  answerCardPhaseAfter,
  answerCardRetryAction,
  answerCardState,
  answerCardTargets,
  artifactScaffoldBody,
  artifactScaffoldName,
  cardAddressOf,
  cardHasAddress,
  cardTokenEstimate,
  cardWithFigure,
  cardWriteBlockOf,
  deleteBlockBody,
  deleteNotebookBlock,
  extractCard,
  exerciseBlockOf,
  exerciseCardButton,
  fetchAnswerCard,
  fetchNotebook,
  figureBlocksOf,
  forgetAnswerCard,
  incomeLabelKey,
  incomePhaseAfter,
  incomeState,
  LOCATE_TASK_DEADLINE_MS,
  locateTaskBody,
  locateTaskError,
  locateTaskTitle,
  linkedAnswerBlock,
  linkedAnswerCardBlock,
  markAnswerCardLoaded,
  nextAbsorbDelay,
  nextLocateDelay,
  notebookQuery,
  notebookHasBlock,
  notebookHasExerciseLink,
  postArtifactScaffold,
  qaCardOf,
  readAbsorbTask,
  readAnswerCardMemory,
  rememberAnswerCard,
  scaffoldMathIssue,
  scaffoldOf,
  startAbsorbTask,
  startLocateTask,
  stepsOf,
  stripCardFence,
  turnAddressKey,
} from '../src/client/features/chat/card.js'
import { ChatAnswerCard, ChatAnswerExercise, ChatBubble, ChatIncome } from '../src/client/features/chat/pane.js'
import { en, zh } from '../src/client/shared/locale.js'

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
const CARD = {
  address: 's-1.1',
  blocks: [{ type: 'qa', fields: { position: 'p.1', stuck: '为什么', answer: '因为定义', check: '边界' } }],
}
// What the model writes when the turn never named the printed item: the qa
// block is there, the address is not. The Host resolves it from `position`.
const EMPTY_ADDRESS_CARD = {
  address: '',
  blocks: [{ type: 'qa', fields: { position: '定理 4.1.1', answer: '因为定义', check: '边界' } }],
}
// The card the Host returns once it resolved that empty address.
const RESOLVED_CARD = {
  address: 'thm-thm-4.1.1',
  blocks: [{ type: 'qa', fields: { position: '定理 4.1.1', answer: '因为定义', check: '边界' } }],
}
const FENCE = [
  '答案的第一段。',
  '',
  '```pdfdesk-card',
  JSON.stringify(CARD),
  '```',
].join('\n')
const NOTEBOOK = {
  format: 1,
  version: 1,
  book: 'book-1',
  code: 'c01',
  updatedAt: 1,
  cards: [{ id: 'card-s-1.1', address: 's-1.1', kind: 'guide', blocks: [] }],
  prune: [],
}

/* -------------------------------------------------------------- fences -- */
const legal = extractCard(FENCE)
ok('a legal fence yields the card', legal !== null && legal.card !== null
  && legal.card.address === 's-1.1' && legal.card.blocks.length === 1, legal)
ok('the card keeps its qa block', legal.card.blocks[0].type === 'qa'
  && legal.card.blocks[0].fields.answer === '因为定义', legal.card)
ok('the fence is removed from the visible text', legal.textWithoutFence === '答案的第一段。', legal.textWithoutFence)

const noFence = extractCard('只是答案，没有卡片。')
ok('a message without a fence has no card', noFence !== null && noFence.card === null, noFence)
ok('a message without a fence is rendered unchanged', noFence.textWithoutFence === '只是答案，没有卡片。', noFence)

const broken = extractCard('答案\n\n```pdfdesk-card\n{这不是 JSON}\n```\n')
ok('broken JSON hides the card', broken !== null && broken.card === null, broken)
ok('broken JSON is still stripped from the text', broken.textWithoutFence === '答案', broken)

const arrayJson = extractCard('答案\n```pdfdesk-card\n[1,2]\n```')
ok('a non-object envelope is not a card', arrayJson.card === null, arrayJson)

const noBlocks = extractCard('答案\n```pdfdesk-card\n{"address":"s-1.1","blocks":[]}\n```')
ok('a card with no blocks is not usable', noBlocks.card === null, noBlocks)

const emptyAddressFence = extractCard([
  '答案',
  '```pdfdesk-card',
  JSON.stringify(EMPTY_ADDRESS_CARD),
  '```',
].join('\n'))
ok('a fence whose address is empty is still a card (the Host resolves it)',
  emptyAddressFence.card !== null && emptyAddressFence.card.address === ''
  && emptyAddressFence.card.blocks.length === 1, emptyAddressFence)

const multiple = extractCard([
  '答案',
  '```pdfdesk-card',
  JSON.stringify({ address: 's-1.1', blocks: [{ type: 'qa', fields: { answer: '第一张' } }] }),
  '```',
  '尾注',
  '```pdfdesk-card',
  JSON.stringify({ address: 's-2.2', blocks: [{ type: 'qa', fields: { answer: '第二张' } }] }),
  '```',
].join('\n'))
ok('with several fences the first card wins', multiple.card !== null && multiple.card.address === 's-1.1', multiple.card)
ok('every card fence is removed from the text', multiple.textWithoutFence === '答案\n\n尾注', multiple.textWithoutFence)

const half = extractCard('答案\n\n```pdfdesk-card\n{"address":"s-1.1","blocks":[{"type":"qa"')
ok('a streaming half-written fence yields no card', half.card === null, half)
ok('a streaming half-written fence shows no JSON', half.textWithoutFence === '答案', half.textWithoutFence)
ok('an unclosed fence cuts everything after its opener', !half.textWithoutFence.includes('address'), half.textWithoutFence)

const onlyFence = extractCard('```pdfdesk-card\n' + JSON.stringify(CARD) + '\n```')
ok('a message that is only a fence has an empty visible text', onlyFence.card !== null && onlyFence.textWithoutFence === '', onlyFence)

const crlf = extractCard('答案\r\n\r\n```pdfdesk-card\r\n' + JSON.stringify(CARD) + '\r\n```\r\n')
ok('CRLF input is accepted', crlf.card !== null && crlf.card.address === 's-1.1' && crlf.textWithoutFence === '答案', crlf)

const tilde = extractCard('答案\n~~~pdfdesk-card\n' + JSON.stringify(CARD) + '\n~~~')
ok('a tilde fence is accepted too', tilde.card !== null && tilde.card.address === 's-1.1', tilde)

ok('a non-string message has no card', extractCard(null) === null && extractCard(42) === null)
ok('stripCardFence works without parsing', stripCardFence('答案\n```pdfdesk-card\n{bad}\n```') === '答案')
ok('stripCardFence keeps a fence-free message intact', stripCardFence('原文') === '原文')
ok('stripCardFence cuts a live half fence', stripCardFence('答案\n```pdfdesk-card\n{"a":') === '答案')
ok('stripCardFence of garbage is empty', stripCardFence(null) === '')

/* ------------------------------------------------------------- qa card -- */
const qa = qaCardOf(CARD)
ok('qaCardOf finds the qa block and its address', qa !== null && qa.address === 's-1.1' && qa.block.type === 'qa', qa)
ok('qaCardOf exposes the fields', qa.fields.answer === '因为定义' && qa.fields.check === '边界', qa.fields)
ok('qaCardOf of a card without a qa block is null',
  qaCardOf({ address: 's-1.1', blocks: [{ type: 'guide-card', fields: {} }] }) === null)
ok('qaCardOf of a bad card is null',
  qaCardOf(null) === null && qaCardOf({ address: '', blocks: [] }) === null && qaCardOf('x') === null)
ok('qaCardOf of a card without fields still works',
  qaCardOf({ address: 's-1.1', blocks: [{ type: 'qa' }] })?.fields !== undefined)
ok('qaCardOf still needs a real address (loading writes by address)',
  qaCardOf(EMPTY_ADDRESS_CARD) === null)
const ANSWER_IMAGE = 'C:/Users/18346/.dsh/attachments/v1/objects/1a/1a75401b9bf8b68553071150e8b8460fc4827ad1339c1c69e3145d101d99c432'
const answerWithImage = `你问的是：能否给出图像。\n\n![函数序列 f_n(x)=x^n 在 [0,1] 上的图像](${ANSWER_IMAGE})\n\n图中画出四条曲线。`
const cardWithImage = cardWithFigure(CARD, answerWithImage)
const imageBlocks = figureBlocksOf(cardWithImage)
ok('the answer image becomes one figure block on the card',
  cardWithImage !== CARD && imageBlocks.length === 1
  && imageBlocks[0].type === 'figure'
  && imageBlocks[0].title === '函数序列 f_n(x)=x^n 在 [0,1] 上的图像'
  && imageBlocks[0].text === `![图](${ANSWER_IMAGE})`, imageBlocks)
ok('a card that already has a figure keeps it', cardWithFigure(cardWithImage, answerWithImage) === cardWithImage)
ok('an image outside the served roots adds no figure block',
  cardWithFigure(CARD, '![图](C:/tmp/x.png)') === CARD)

/* ------------------------------------------------------- writable block -- */
const writeQa = cardWriteBlockOf(CARD)
ok('cardWriteBlockOf finds the qa block and its address',
  writeQa !== null && writeQa.address === 's-1.1' && writeQa.block.type === 'qa', writeQa)
ok('cardWriteBlockOf exposes the qa fields',
  writeQa.fields.answer === '因为定义' && writeQa.fields.check === '边界', writeQa.fields)
const DERIVATION_CARD = {
  address: 'thm-1.2',
  blocks: [{ type: 'guide-derivation', text: '取 A={1} 把关键步骤走一遍。' }],
}
const writeDerivation = cardWriteBlockOf(DERIVATION_CARD)
ok('cardWriteBlockOf takes a guide-derivation block',
  writeDerivation !== null && writeDerivation.address === 'thm-1.2'
  && writeDerivation.block.type === 'guide-derivation'
  && writeDerivation.block.text === '取 A={1} 把关键步骤走一遍。', writeDerivation)
ok('a guide-derivation block carries no fields (the empty object)',
  writeDerivation.fields !== undefined && JSON.stringify(writeDerivation.fields) === '{}')
ok('the first writable block wins over a later one',
  cardWriteBlockOf({
    address: 's-1.1',
    blocks: [{ type: 'guide-derivation', text: '先' }, { type: 'qa', fields: { answer: '后' } }],
  })?.block.type === 'guide-derivation'
  && cardWriteBlockOf({
    address: 's-1.1',
    blocks: [{ type: 'qa', fields: { answer: '先' } }, { type: 'guide-derivation', text: '后' }],
  })?.block.type === 'qa')
ok('a non-writable block before a writable one is skipped',
  cardWriteBlockOf({
    address: 's-1.1',
    blocks: [{ type: 'guide-card', fields: {} }, { type: 'guide-derivation', text: '推导' }],
  })?.block.type === 'guide-derivation')
ok('an unknown or non-writable block type yields null',
  cardWriteBlockOf({ address: 's-1.1', blocks: [{ type: 'exercise' }] }) === null
  && cardWriteBlockOf({ address: 's-1.1', blocks: [{ type: 'guide-card', fields: {} }] }) === null
  && cardWriteBlockOf({ address: 's-1.1', blocks: [{ type: 'guide-gap' }] }) === null)
ok('a bad card yields null',
  cardWriteBlockOf(null) === null && cardWriteBlockOf('x') === null
  && cardWriteBlockOf({ address: '', blocks: [{ type: 'qa' }] }) === null
  && cardWriteBlockOf({ address: 's-1.1', blocks: [] }) === null)
ok('qaCardOf keeps its qa-only rule (a guide-derivation card is not a qa card)',
  qaCardOf(DERIVATION_CARD) === null)

/* ----------------------------------- manual target list and block extraction -- */
const emptyWrite = answerCardBlockOf(EMPTY_ADDRESS_CARD)
ok('answerCardBlockOf reads a writable block without requiring an address',
  emptyWrite !== null && emptyWrite.type === 'qa'
  && emptyWrite.fields.answer === '因为定义', emptyWrite)
ok('answerCardBlockOf takes a guide-derivation block too',
  answerCardBlockOf(DERIVATION_CARD)?.type === 'guide-derivation'
  && answerCardBlockOf(null) === null && answerCardBlockOf({ blocks: 'x' }) === null
  && answerCardBlockOf({ blocks: [{ type: 'guide-card', fields: {} }] }) === null)

const targetChoices = answerCardTargets({
  cards: [
    { address: 'thm-1', title: '定理 1', page: 12 },
    { address: 'thm-2', title: '定理 1', page: 12 },
    { address: 'cor-2', title: ' 推论 2.2.2 商域的存在唯一性 ', page: 8 },
    { address: 'def-3', title: '定义 3', page: 0 },
    { address: 'thm-1', title: '重复地址', page: 3 },
    { address: '', title: '无地址', page: 1 },
    { address: 'thm-gone', title: '已删除', page: 2, deletedAt: 5 },
  ],
})
ok('answerCardTargets lists existing notebook cards in order and drops tombstones/duplicates',
  targetChoices.length === 4 && targetChoices.map(choice => choice.address).join('|') === 'thm-1|thm-2|cor-2|def-3',
  targetChoices)
ok('a target label carries its title and printed page',
  targetChoices[2]?.label === '推论 2.2.2 商域的存在唯一性 · 第 8 页'
  && targetChoices[3]?.label === '定义 3', targetChoices)
ok('duplicate title+page targets get their address appended',
  targetChoices[0]?.label === '定理 1 · 第 12 页（thm-1）'
  && targetChoices[1]?.label === '定理 1 · 第 12 页（thm-2）', targetChoices.slice(0, 2))
ok('a title-less target falls back to its address, and garbage yields no choices',
  answerCardTargets({ cards: [{ address: 'thm-x', page: 4 }] })[0]?.label === 'thm-x · 第 4 页'
  && answerCardTargets(null).length === 0 && answerCardTargets('x').length === 0)

/* ------------------------------------------------- 拆解 scaffold (S4) -- */
const SCAFFOLD_CARD = {
  address: 'thm-exr-2',
  scaffold: {
    mode: 'steps',
    steps: [
      { title: '3.1.1', statement: '先证一个更弱的命题。', proof: '取 M=1 即可。' },
      { title: '3.1.2', statement: '原题是它的推论。', proof: '由 3.1.1 立得。' },
    ],
  },
  blocks: [{ type: 'qa', fields: { position: 'p1', stuck: 's', answer: 'a', check: 'c' } }],
}
const scaffold = scaffoldOf(SCAFFOLD_CARD)
ok('scaffoldOf reads the mode and the steps',
  scaffold !== null && scaffold.mode === 'steps' && scaffold.steps.length === 2
  && scaffold.steps[0].title === '3.1.1' && scaffold.steps[1].proof === '由 3.1.1 立得。', scaffold)
ok('scaffoldOf accepts every mode the page names',
  ['same', 'steps', 'auto'].every(mode => scaffoldOf({
    scaffold: { mode, steps: [{ statement: 'x' }] },
  })?.mode === mode))
ok('scaffoldOf takes a step with no title and no proof as empty strings',
  (() => {
    const bare = scaffoldOf({ scaffold: { mode: 'auto', steps: [{ statement: '只有一个子题。' }] } })
    return bare !== null && bare.steps[0].title === '' && bare.steps[0].proof === ''
  })())
ok('scaffoldOf of a card without the key is null',
  scaffoldOf(CARD) === null
  && scaffoldOf({ address: 'thm-exr-2', blocks: [{ type: 'qa' }] }) === null)
ok('scaffoldOf of an unknown or missing mode is null',
  scaffoldOf({ scaffold: { mode: 'mystery', steps: [{ statement: 'x' }] } }) === null
  && scaffoldOf({ scaffold: { steps: [{ statement: 'x' }] } }) === null)
ok('scaffoldOf of no steps, a non-array or more than six is null',
  scaffoldOf({ scaffold: { mode: 'same', steps: [] } }) === null
  && scaffoldOf({ scaffold: { mode: 'same', steps: 'x' } }) === null
  && scaffoldOf({
    scaffold: { mode: 'same', steps: Array.from({ length: 7 }, (_, at) => ({ statement: `s${at}` })) },
  }) === null)
ok('scaffoldOf takes one to six steps (the page caps at six, the contract asks 2–4)',
  scaffoldOf({ scaffold: { mode: 'same', steps: [{ statement: 'only' }] } })?.steps.length === 1
  && scaffoldOf({
    scaffold: { mode: 'same', steps: Array.from({ length: 6 }, (_, at) => ({ statement: `s${at}` })) },
  })?.steps.length === 6)
ok('a step without a statement string is null',
  scaffoldOf({ scaffold: { mode: 'same', steps: [{ statement: '' }] } }) === null
  && scaffoldOf({ scaffold: { mode: 'same', steps: [{ statement: 42 }] } }) === null
  && scaffoldOf({ scaffold: { mode: 'same', steps: [{ proof: 'x' }] } }) === null)
ok('a non-string title or proof is null',
  scaffoldOf({ scaffold: { mode: 'same', steps: [{ statement: 'x', title: 3 }] } }) === null
  && scaffoldOf({ scaffold: { mode: 'same', steps: [{ statement: 'x', proof: null }] } }) === null)
ok('scaffoldOf of garbage is null',
  scaffoldOf(null) === null && scaffoldOf('x') === null && scaffoldOf({ scaffold: [] }) === null)
ok('stepsOf keeps only the three keys the page stores',
  (() => {
    const clean = stepsOf({ steps: [{ title: ' 3.1.1 ', statement: ' 题干 ', proof: ' 证明 ', extra: 'drop me' }] })
    return clean.length === 1
      && JSON.stringify(clean[0]) === JSON.stringify({ title: '3.1.1', statement: '题干', proof: '证明' })
  })(), stepsOf({ steps: [{ title: ' 3.1.1 ', statement: ' 题干 ', proof: ' 证明 ', extra: 'drop me' }] }))
ok('stepsOf of garbage is an empty list',
  stepsOf(null).length === 0 && stepsOf({}).length === 0 && stepsOf({ steps: [null, 'x'] }).length === 0)
ok('stepsOf accepts a bare scaffoldOf result',
  (() => {
    const clean = stepsOf(scaffold)
    return clean.length === 2 && clean[0].title === '3.1.1' && clean[1].statement === '原题是它的推论。'
  })())
ok('artifactScaffoldName names the Markdown source of a bare stem',
  artifactScaffoldName('习题3.1 解答') === '习题3.1 解答.md', artifactScaffoldName('习题3.1 解答'))
ok('artifactScaffoldName never doubles an extension',
  artifactScaffoldName('x.md') === 'x.md' && artifactScaffoldName('x.markdown') === 'x.markdown'
  && artifactScaffoldName('x.MARKDOWN') === 'x.MARKDOWN', artifactScaffoldName('x.MARKDOWN'))
ok('an html screen product is named by its Markdown source',
  artifactScaffoldName('x.html') === 'x.md' && artifactScaffoldName('x.htm') === 'x.md')
ok('artifactScaffoldName of nothing is empty',
  artifactScaffoldName('') === '' && artifactScaffoldName(null) === ''
  && artifactScaffoldName('.md') === '' && artifactScaffoldName('.html') === '')
ok('artifactScaffoldBody carries the six keys and drops anything else',
  (() => {
    const body = artifactScaffoldBody({
      book: ' book ', code: 'c04', name: 'x.md', address: 'thm-exr-2',
      mode: 'same', steps: SCAFFOLD_CARD.scaffold.steps, extra: 'drop me',
    })
    return JSON.stringify(Object.keys(body).sort())
        === JSON.stringify(['address', 'book', 'code', 'mode', 'name', 'steps'])
      && body.book === 'book' && body.steps.length === 2
      && JSON.stringify(Object.keys(body.steps[1]).sort()) === JSON.stringify(['proof', 'statement', 'title'])
  })())

/* ------------------------------- 2026-12-14 T-120: scaffold math gate -- */
// The real 拆解 fence wrote Unicode-only prose maths into the scaffold fields
// (`H(w)=∑aₙwⁿ`, `O(|w|^{N+1})`), so the page could only print it verbatim.
const unicodeIssue = scaffoldMathIssue([
  {
    title: '1.1 收敛幂级数的尾项估计',
    statement: '设 H(w)=∑aₙwⁿ 在 |w|<ρ 内收敛。',
    proof: '尾项为 O(|w|^{N+1})。',
  },
])
ok('the scaffold math gate catches the real Unicode-only fields',
  unicodeIssue !== null && unicodeIssue.index === 0 && unicodeIssue.field === 'statement'
  && unicodeIssue.sample === '∑', unicodeIssue)
ok('the gate reports the step, field and bare-maths sample of the first offender',
  (() => {
    const issue = scaffoldMathIssue([
      { title: '1.1 尾项', statement: '正常的中文题干。', proof: '证明里写 O(|w|^{N+1})。' },
    ])
    return issue !== null && issue.index === 0 && issue.field === 'proof' && issue.sample === '^'
  })(), scaffoldMathIssue([{ statement: '正常。', proof: 'O(|w|^{N+1})' }]))
ok('scaffold fields written as $…$ / $$…$$ Markdown pass the gate',
  scaffoldMathIssue([
    {
      title: '1.1 尾项估计',
      statement: '设 $H(w)=\\sum_{n=0}^{\\infty}a_nw^n$ 在 $|w|<\\rho$ 内收敛。',
      proof: '尾项为 $$O(|w|^{N+1}).$$',
    },
  ]) === null)
ok('plain Chinese prose with no maths passes the gate',
  scaffoldMathIssue([
    { title: '1.1 结论', statement: '原题的三个小问同时成立。', proof: '由前面的引理立得。' },
  ]) === null)
ok('a code span inside a scaffold field is not mistaken for bare maths',
  scaffoldMathIssue([{ statement: '命令行里写 `x^2` 即可。' }]) === null)
ok('the gate also accepts the LaTeX-delimited forms the renderer now reads',
  scaffoldMathIssue([{ statement: '设 \\(x^2\\) 成立。', proof: '\\[\\sum a_n\\]' }]) === null)
ok('an empty or garbage step list has no issue', scaffoldMathIssue([]) === null && scaffoldMathIssue(null) === null)

/* -------------------------------------------------------------- tokens -- */
ok('the token estimate never goes below 10', cardTokenEstimate(null, null) === 10)
const small = cardTokenEstimate(CARD, NOTEBOOK)
ok('the token estimate is a positive multiple of 10', small >= 10 && small % 10 === 0, small)
const bigCard = { address: 's-1.1', blocks: [{ type: 'qa', fields: { answer: 'x'.repeat(4000) } }] }
const bigNotebook = { cards: Array.from({ length: 60 }, (_, index) => ({ address: `s-${index}`, blocks: [] })) }
ok('a bigger card and notebook estimate more', cardTokenEstimate(bigCard, bigNotebook) > small)
const circular = {}
circular.self = circular
ok('a circular value keeps the estimate finite', Number.isFinite(cardTokenEstimate(circular, null)))

/* ------------------------------------------------------------ addresses -- */
ok('cardHasAddress finds a stored address', cardHasAddress(NOTEBOOK, 's-1.1') === true)
ok('cardHasAddress rejects a missing address', cardHasAddress(NOTEBOOK, 's-9.9') === false)
ok('cardHasAddress accepts a bare cards array', cardHasAddress(NOTEBOOK.cards, 's-1.1') === true)
ok('cardHasAddress of garbage or a blank address is false',
  cardHasAddress(null, 's-1.1') === false && cardHasAddress(NOTEBOOK, '') === false)
ok('cardHasAddress of an empty notebook is false', cardHasAddress({ cards: [] }, 's-1.1') === false)

/* --------------------------------------------------------------- state -- */
ok('no notes hides the button', incomeState({ notebook: { cards: [] }, hasCard: true }) === 'hidden')
ok('notes plus a card shows the idle button',
  incomeState({ notebook: NOTEBOOK, hasCard: true }) === 'idle')
ok('an old answer without a card keeps the button hidden',
  incomeState({ notebook: NOTEBOOK, hasCard: false }) === 'hidden')
ok('an asking phase survives', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'asking' }) === 'asking')
ok('a working phase survives', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'working' }) === 'working')
ok('a done phase survives', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'done' }) === 'done')
ok('an error phase survives', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'error' }) === 'error')
ok('an unknown phase reads as idle', incomeState({ notebook: NOTEBOOK, hasCard: true, phase: 'mystery' }) === 'idle')
ok('a bare cards array is enough', incomeState({ cards: NOTEBOOK.cards, hasCard: true }) === 'idle')

ok('clicking with an existing card goes straight to working', incomePhaseAfter('idle', 'click', true) === 'working')
ok('clicking without a card asks first', incomePhaseAfter('idle', 'click', false) === 'asking')
ok('yes starts the paid turn', incomePhaseAfter('asking', 'yes', false) === 'working')
ok('no returns to idle', incomePhaseAfter('asking', 'no', false) === 'idle')
ok('success ends in done', incomePhaseAfter('working', 'ok', true) === 'done')
ok('failure ends in error', incomePhaseAfter('working', 'fail', false) === 'error')
ok('retry returns to idle', incomePhaseAfter('error', 'retry', false) === 'idle')
ok('an unknown event keeps the phase', incomePhaseAfter('asking', 'mystery', false) === 'asking')
ok('a working row cannot re-click into asking', incomePhaseAfter('working', 'click', false) === 'working')
ok('the idle and error labels are the button verb', incomeLabelKey('idle') === 'chatIncomeNote'
  && incomeLabelKey('error') === 'chatIncomeNote')
ok('the working and done labels have their own keys', incomeLabelKey('working') === 'chatIncomeWorking'
  && incomeLabelKey('done') === 'chatIncomeDone')

/* ------------------------------------------------------ answer-card row -- */
ok('the memory key is session|message', answerCardKey('session-1', 'msg:2') === 'session-1|msg:2',
  answerCardKey('session-1', 'msg:2'))
ok('a missing session falls back to the message key', answerCardKey('', 'msg:2') === 'msg:2')
ok('an empty key stays empty', answerCardKey(null, null) === '' && answerCardKey('', '') === '')
ok('an address-less card with a qa block offers the Host identification',
  answerCardState({ address: '', card: EMPTY_ADDRESS_CARD }) === 'generate',
  answerCardState({ address: '', card: EMPTY_ADDRESS_CARD }))
ok('an address-less card without a qa block stays hidden',
  answerCardState({ address: '', card: { address: '', blocks: [{ type: 'guide-card', fields: {} }] } }) === 'hidden')
ok('an address-less row shows generating while the Host answers',
  answerCardState({ address: '', card: EMPTY_ADDRESS_CARD, phase: 'working' }) === 'generating')
ok('after the Host returns the address the row goes on to load',
  answerCardState({
    address: 'thm-thm-4.1.1', card: RESOLVED_CARD, notebookReady: true, notebookHasAddress: true,
  }) === 'load')
ok('... and says 已加载 once it was written',
  answerCardState({
    address: 'thm-thm-4.1.1', card: RESOLVED_CARD, loaded: true, notebookReady: true, notebookHasAddress: true,
  }) === 'loaded')
ok('an address without a generated card offers generate',
  answerCardState({ address: 's-1.1' }) === 'generate')
ok('a generating row wins over the card state',
  answerCardState({ address: 's-1.1', phase: 'working' }) === 'generating')
ok('a loading row wins over the card state',
  answerCardState({ address: 's-1.1', card: CARD, phase: 'loading' }) === 'loading')
ok('a failed row offers retry even with a card',
  answerCardState({ address: 's-1.1', card: CARD, phase: 'error' }) === 'error')
ok('a generated card waits while the notebook probe is pending',
  answerCardState({ address: 's-1.1', card: CARD, notebookReady: false }) === 'pending')
ok('a generated card in an existing address offers load',
  answerCardState({ address: 's-1.1', card: CARD, notebookReady: true, notebookHasAddress: true }) === 'load')
ok('a generated card missing from the notebook is explained, not loaded',
  answerCardState({ address: 's-1.1', card: CARD, notebookReady: true, notebookHasAddress: false }) === 'no-note')
ok('an already loaded card stays loaded',
  answerCardState({ address: 's-1.1', card: CARD, loaded: true, notebookReady: true, notebookHasAddress: true }) === 'loaded')

// The walk turn writes its block back before the row is ever clicked; the row
// must read the stored copy as 已加载, not 加载卡片.
const BLOCK_NOTEBOOK = {
  ...NOTEBOOK,
  cards: [{
    id: 'card-s-1.1',
    address: 's-1.1',
    kind: 'guide',
    blocks: [{
      id: 'blk-9',
      type: 'qa',
      title: '问',
      fields: { check: '边界', answer: '因为定义', stuck: '为什么', position: 'p.1' },
      createdAt: 99,
    }],
  }],
}
ok('the stored copy of one block matches whatever its field order, id and createdAt are',
  notebookHasBlock(BLOCK_NOTEBOOK, 's-1.1', CARD.blocks[0]) === true)
ok('the stored-block match is address- and content-scoped',
  notebookHasBlock(BLOCK_NOTEBOOK, 's-2.2', CARD.blocks[0]) === false
  && notebookHasBlock(BLOCK_NOTEBOOK, 's-1.1', { type: 'qa', fields: { answer: '换一句' } }) === false
  && notebookHasBlock(NOTEBOOK, 's-1.1', CARD.blocks[0]) === false)
ok('a garbage stored-block lookup is false',
  notebookHasBlock(null, 's-1.1', CARD.blocks[0]) === false
  && notebookHasBlock(BLOCK_NOTEBOOK, '', CARD.blocks[0]) === false
  && notebookHasBlock(BLOCK_NOTEBOOK, 's-1.1', null) === false)

/* ------------------------------- linked answer: exact stored qa block (2026-12-15) -- */
const LINK_VISIBLE = ['第一段：这就是读者看到的回答。', '', '第二段：公式 $A\\subseteq A$ 收尾。'].join('\n')
const LINK_MESSAGE = [
  ...LINK_VISIBLE.split('\n'),
  '',
  '```pdfdesk-card',
  JSON.stringify(EMPTY_ADDRESS_CARD),
  '```',
].join('\n')
const LINKED_NOTEBOOK = {
  book: 'book-1',
  code: 'c01',
  cards: [{
    id: 'card-thm-ex-1',
    address: 'thm-ex-1',
    kind: 'example',
    hidden: false,
    deletedAt: null,
    blocks: [
      { id: 'blk-1', type: 'qa', fields: { question: ' 放到「例 1」那里 ', answer: LINK_VISIBLE }, createdAt: 1 },
      { id: 'blk-2', type: 'guide-card', fields: { name: '同卡的别的笔记' }, createdAt: 2 },
    ],
  }],
  prune: [],
}
const linkedHit = linkedAnswerBlock(LINKED_NOTEBOOK, LINK_MESSAGE)
ok('the unique stored qa block whose answer equals the visible text is the link',
  linkedHit !== null && linkedHit.address === 'thm-ex-1' && linkedHit.blockId === 'blk-1'
  && linkedHit.question === '放到「例 1」那里', linkedHit)
ok('the visible text is trimmed before the exact comparison',
  linkedAnswerBlock(LINKED_NOTEBOOK, `\n  ${LINK_MESSAGE}  \n`)?.blockId === 'blk-1')
ok('a different answer text never links (no fuzzy matching)',
  linkedAnswerBlock(LINKED_NOTEBOOK, `${LINK_MESSAGE}\n多一句`) === null)
ok('only qa blocks participate in the match',
  linkedAnswerBlock({
    cards: [{ id: 'card-x', address: 'thm-x-1', deletedAt: null, blocks: [
      { id: 'blk-1', type: 'guide-card', fields: { answer: LINK_VISIBLE } },
    ] }],
    prune: [],
  }, LINK_MESSAGE) === null)
ok('an empty message or a missing notebook has no link',
  linkedAnswerBlock(LINKED_NOTEBOOK, '') === null && linkedAnswerBlock(null, LINK_MESSAGE) === null)
const hiddenLinkedBlock = {
  ...LINKED_NOTEBOOK,
  prune: [{ cardId: 'card-thm-ex-1', blockId: 'blk-1', at: 10, action: 'hide' }],
}
ok('a block hidden by a block-level hide prune is not a link',
  linkedAnswerBlock(hiddenLinkedBlock, LINK_MESSAGE) === null)
ok('a later restore makes the same block a link again',
  linkedAnswerBlock({
    ...LINKED_NOTEBOOK,
    prune: [...hiddenLinkedBlock.prune, { cardId: 'card-thm-ex-1', blockId: 'blk-1', at: 11, action: 'restore' }],
  }, LINK_MESSAGE)?.blockId === 'blk-1')
ok('a deleted (deletedAt) card is not a link',
  linkedAnswerBlock({
    ...LINKED_NOTEBOOK,
    cards: LINKED_NOTEBOOK.cards.map(card => ({ ...card, deletedAt: 123 })),
  }, LINK_MESSAGE) === null)
ok('the same answer stored twice is ambiguous and returns no link',
  linkedAnswerBlock({
    ...LINKED_NOTEBOOK,
    cards: [LINKED_NOTEBOOK.cards[0], {
      id: 'card-thm-ex-2',
      address: 'thm-ex-2',
      kind: 'example',
      deletedAt: null,
      blocks: [{ id: 'blk-9', type: 'qa', fields: { question: '另一个', answer: LINK_VISIBLE } }],
    }],
  }, LINK_MESSAGE) === null)
const longMatchAnswer = '长'.repeat(9000)
ok('the match uses the Host locate cap: the first 8000 visible characters',
  linkedAnswerBlock({
    cards: [{ id: 'card-long-1', address: 'thm-long-1', kind: 'example', deletedAt: null, blocks: [
      { id: 'blk-7', type: 'qa', fields: { question: '长回答', answer: longMatchAnswer.slice(0, 8000) } },
    ] }],
    prune: [],
  }, longMatchAnswer)?.blockId === 'blk-7')

const linkedCardHit = linkedAnswerCardBlock(BLOCK_NOTEBOOK, CARD)
ok('linkedAnswerCardBlock matches an address-less card by its writable block signature',
  linkedCardHit !== null && linkedCardHit.address === 's-1.1' && linkedCardHit.blockId === 'blk-9',
  linkedCardHit)
ok('the stored block match ignores field order and Host-owned id/createdAt',
  linkedAnswerCardBlock(BLOCK_NOTEBOOK, CARD)?.address === 's-1.1')
ok('a blank field the Host drops does not defeat the stored block match',
  linkedAnswerCardBlock(BLOCK_NOTEBOOK, {
    address: '',
    blocks: [{ type: 'qa', fields: { ...CARD.blocks[0].fields, why: '' } }],
  })?.address === 's-1.1')
ok('a different block or an unusable card never links',
  linkedAnswerCardBlock(BLOCK_NOTEBOOK, {
    address: '',
    blocks: [{ type: 'qa', fields: { answer: '另一张卡' } }],
  }) === null
  && linkedAnswerCardBlock(BLOCK_NOTEBOOK, { address: '', blocks: [{ type: 'guide-card' }] }) === null
  && linkedAnswerCardBlock(null, EMPTY_ADDRESS_CARD) === null)
ok('a block hidden by a block-level prune is not a linked card block',
  linkedAnswerCardBlock({
    ...BLOCK_NOTEBOOK,
    prune: [{ cardId: 'card-s-1.1', blockId: 'blk-9', at: 10, action: 'hide' }],
  }, EMPTY_ADDRESS_CARD) === null)
ok('a later restore or a deleted card follows the same link rules',
  linkedAnswerCardBlock({
    ...BLOCK_NOTEBOOK,
    prune: [
      { cardId: 'card-s-1.1', blockId: 'blk-9', at: 10, action: 'hide' },
      { cardId: 'card-s-1.1', blockId: 'blk-9', at: 11, action: 'restore' },
    ],
  }, CARD)?.blockId === 'blk-9'
  && linkedAnswerCardBlock({
    ...BLOCK_NOTEBOOK,
    cards: BLOCK_NOTEBOOK.cards.map(card => ({ ...card, deletedAt: 12 })),
  }, CARD) === null)
ok('the same card block stored in two cards is ambiguous and returns no link',
  linkedAnswerCardBlock({
    ...BLOCK_NOTEBOOK,
    cards: [
      BLOCK_NOTEBOOK.cards[0],
      {
        id: 'card-thm-2',
        address: 'thm-2',
        blocks: [{ id: 'blk-12', type: 'qa', fields: { ...CARD.blocks[0].fields } }],
      },
    ],
  }, CARD) === null)

ok('a generated card already carrying its block is loaded',
  answerCardState({ address: 's-1.1', card: CARD, notebook: BLOCK_NOTEBOOK, notebookReady: true, notebookHasAddress: true }) === 'loaded')
const alreadyBlockedButton = answerCardButton({
  address: 's-1.1', card: CARD, notebook: BLOCK_NOTEBOOK, notebookReady: true, notebookHasAddress: true,
})
ok('an already stored block greys 加载卡片 out with 已加载',
  alreadyBlockedButton.state === 'loaded' && alreadyBlockedButton.label === '已加载'
  && alreadyBlockedButton.disabled === true, alreadyBlockedButton)
const DERIVATION_NOTEBOOK = {
  ...NOTEBOOK,
  cards: [{ id: 'card-thm-1.2', address: 'thm-1.2', kind: 'theorem', blocks: [
    { id: 'blk-3', type: 'guide-derivation', text: '取 A={1} 把关键步骤走一遍。', createdAt: 7 },
  ] }],
}
ok('the walk turn\'s stored guide-derivation block is loaded too',
  answerCardState({
    address: 'thm-1.2',
    card: DERIVATION_CARD,
    notebook: DERIVATION_NOTEBOOK,
    notebookReady: true,
    notebookHasAddress: true,
  }) === 'loaded')
ok('a different stored derivation block does not count as loaded',
  answerCardState({
    address: 'thm-1.2',
    card: { address: 'thm-1.2', blocks: [{ type: 'guide-derivation', text: '另一段' }] },
    notebook: DERIVATION_NOTEBOOK,
    notebookReady: true,
    notebookHasAddress: true,
  }) === 'load')

ok('the generate verb becomes generating', answerCardPhaseAfter('idle', 'generate') === 'working')
ok('the load verb becomes loading', answerCardPhaseAfter('idle', 'load') === 'loading')
ok('success returns to idle', answerCardPhaseAfter('working', 'ok') === 'idle')
ok('a failure ends in error', answerCardPhaseAfter('loading', 'fail') === 'error')
ok('retry returns to idle', answerCardPhaseAfter('error', 'retry') === 'idle')
ok('an unknown event keeps the phase', answerCardPhaseAfter('loading', 'mystery') === 'loading')
ok('a retry loads when the notebook already has the address',
  answerCardRetryAction({ card: CARD, notebookHasAddress: true }) === 'load')
ok('a retry generates when there is no load target',
  answerCardRetryAction({ card: null, notebookHasAddress: true }) === 'generate')

const generateButton = answerCardButton({ address: 's-1.1' })
ok('the generate button is short and enabled',
  generateButton.label === '生成卡片' && generateButton.disabled === false, generateButton)
const identifyButton = answerCardButton({ address: '', card: EMPTY_ADDRESS_CARD })
ok('an address-less card offers 识别条目并生成 and says it identifies first',
  identifyButton.label === '识别条目并生成' && identifyButton.disabled === false
  && identifyButton.title.includes('识别'), identifyButton)
ok('an address-less answer without a card has no button', answerCardButton({ address: '' }) === null)
const generatingButton = answerCardButton({ address: 's-1.1', phase: 'working' })
ok('the generating button says 生成中… and is disabled',
  generatingButton.label === '生成中…' && generatingButton.disabled === true, generatingButton)
const loadButton = answerCardButton({ address: 's-1.1', card: CARD, notebookReady: true, notebookHasAddress: true })
ok('the load button is 加载卡片', loadButton.label === '加载卡片' && loadButton.disabled === false, loadButton)
const noNoteButton = answerCardButton({ address: 's-1.1', card: CARD, notebookReady: true, notebookHasAddress: false })
ok('the no-note button is disabled and its title explains why',
  noNoteButton.label === '加载卡片' && noNoteButton.disabled === true
  && noNoteButton.title.includes('地址'), noNoteButton)
const errorButton = answerCardButton({ address: 's-1.1', phase: 'error', error: '模型调用失败' })
ok('the error button offers 重试 and carries the Host message',
  errorButton.label === '重试' && errorButton.disabled === false
  && errorButton.title === '模型调用失败', errorButton)
ok('a no-address failure offers 重试 and carries the Host message',
  answerCardButton({ address: '', card: EMPTY_ADDRESS_CARD, phase: 'error', error: '这条回答没有对应到本章的条目' })
    ?.title === '这条回答没有对应到本章的条目')

/* -------------------------------------------------- exercise page row -- */
const EXERCISE_NOTEBOOK = {
  ...NOTEBOOK,
  cards: [
    { id: 'card-s-1.1', address: 's-1.1', kind: 'guide', blocks: [] },
    { id: 'card-thm-exr-3', address: 'thm-exr-3', kind: 'exercise', blocks: [
      { id: 'blk-1', type: 'exercise', title: '习题 thm-exr-3', text: '', link: 'ex-1' },
    ] },
  ],
}
const exerciseBlock = exerciseBlockOf('thm-exr-3', 'ex-1')
ok('the exercise block names the answered address and the page',
  JSON.stringify(exerciseBlock) === JSON.stringify({
    type: 'exercise', title: '习题 thm-exr-3', text: '', link: 'ex-1',
  }), exerciseBlock)
ok('a block needs both the address and the page',
  exerciseBlockOf('', 'ex-1') === null && exerciseBlockOf('thm-exr-3', '') === null
  && exerciseBlockOf(null, null) === null)
ok('the row is de-duplicated by address and link',
  notebookHasExerciseLink(EXERCISE_NOTEBOOK, 'thm-exr-3', 'ex-1') === true
  && notebookHasExerciseLink(EXERCISE_NOTEBOOK, 'thm-exr-3', 'ex-2') === false
  && notebookHasExerciseLink(EXERCISE_NOTEBOOK, 'thm-exr-4', 'ex-1') === false
  && notebookHasExerciseLink(NOTEBOOK, 'thm-exr-3', 'ex-1') === false)
ok('an exercise block of another type or without a link never matches',
  notebookHasExerciseLink({ cards: [{ address: 'thm-exr-3', blocks: [{ type: 'qa' }, { type: 'exercise' }] }] }, 'thm-exr-3', 'ex-1') === false
  && notebookHasExerciseLink(null, 'thm-exr-3', 'ex-1') === false
  && notebookHasExerciseLink(EXERCISE_NOTEBOOK, '', 'ex-1') === false
  && notebookHasExerciseLink(EXERCISE_NOTEBOOK, 'thm-exr-3', '') === false, true)
const exerciseIdle = exerciseCardButton({ address: 'thm-exr-3', link: 'ex-1' })
ok('the exercise button asks to 加载习题 and is enabled',
  exerciseIdle.state === 'idle' && exerciseIdle.label === '加载习题' && exerciseIdle.disabled === false, exerciseIdle)
const exerciseLoadedButton = exerciseCardButton({ address: 'thm-exr-3', link: 'ex-1', hasBlock: true })
ok('a linked page greys the row out with 已加载',
  exerciseLoadedButton.state === 'loaded' && exerciseLoadedButton.label === '已加载'
  && exerciseLoadedButton.disabled === true, exerciseLoadedButton)
const exerciseWorking = exerciseCardButton({ address: 'thm-exr-3', link: 'ex-1', phase: 'working' })
ok('a write in flight says 加载中… and cannot re-click',
  exerciseWorking.state === 'working' && exerciseWorking.disabled === true, exerciseWorking)
const exerciseError = exerciseCardButton({ address: 'thm-exr-3', link: 'ex-1', phase: 'error', error: '这张卡还没有收入笔记' })
ok('a failed write offers 重试 with the Host message',
  exerciseError.state === 'error' && exerciseError.label === '重试'
  && exerciseError.disabled === false && exerciseError.title === '这张卡还没有收入笔记', exerciseError)
ok('without an address or a page the row is hidden',
  exerciseCardButton({ link: 'ex-1' }) === null && exerciseCardButton({ address: 'thm-exr-3' }) === null
  && exerciseCardButton(null) === null)

/* ------------------------------------------------------- turn address -- */
ok('the fence address wins over the turn address',
  cardAddressOf({ qaAddress: 's-1.1', turnAddress: 's-2.2' }) === 's-1.1',
  cardAddressOf({ qaAddress: 's-1.1', turnAddress: 's-2.2' }))
ok('without a fence the turn address is the address',
  cardAddressOf({ qaAddress: '', turnAddress: 's-2.2' }) === 's-2.2',
  cardAddressOf({ qaAddress: '', turnAddress: 's-2.2' }))
ok('neither source means no address',
  cardAddressOf({}) === '' && cardAddressOf({ qaAddress: '', turnAddress: '' }) === ''
  && cardAddressOf(null) === '' && cardAddressOf('x') === '', cardAddressOf({}))
ok('both sources are trimmed and non-strings are refused',
  cardAddressOf({ turnAddress: ' s-2.2 ' }) === 's-2.2'
  && cardAddressOf({ qaAddress: '  ', turnAddress: 7 }) === '', cardAddressOf({ qaAddress: '  ', turnAddress: 7 }))
ok('a no-fence answer with a turn address still offers generate',
  answerCardState({ address: cardAddressOf({ turnAddress: 's-2.2' }), card: null }) === 'generate')
ok('a no-fence answer without a turn address stays hidden',
  answerCardState({ address: cardAddressOf({ card: null }), card: null }) === 'hidden')
const turnButton = answerCardButton({ address: cardAddressOf({ turnAddress: 's-2.2' }) })
ok('the turn-address button is the same clickable 生成卡片',
  turnButton.label === '生成卡片' && turnButton.disabled === false, turnButton)
ok('the map key names the chapter, the slot and the message',
  turnAddressKey('book-1|c01', 'exercise', 'msg:5') === 'book-1|c01|exercise|msg:5',
  turnAddressKey('book-1|c01', 'exercise', 'msg:5'))
ok('two slots never share a turn address',
  turnAddressKey('book-1|c01', 'qa', 'msg:5') !== turnAddressKey('book-1|c01', 'exercise', 'msg:5'))
ok('a garbage key keeps the agreed shape', turnAddressKey(null, null, undefined) === '||')

const MEMORY_KEY = 'memory-test|msg:1'
const remembered = rememberAnswerCard(MEMORY_KEY, CARD, 'fence')
ok('a generated card is remembered by key',
  remembered !== null && readAnswerCardMemory(MEMORY_KEY)?.card.address === 's-1.1')
ok('another key sees no card', readAnswerCardMemory('memory-test|msg:2') === null)
ok('bad memory input writes nothing',
  rememberAnswerCard('', CARD) === null && rememberAnswerCard(MEMORY_KEY, null) === null)
ok('marking loaded flips only that entry',
  markAnswerCardLoaded(MEMORY_KEY) === true
  && readAnswerCardMemory(MEMORY_KEY)?.loaded === true
  && readAnswerCardMemory('memory-test|msg:2') === null)
ok('marking a missing entry is a no-op', markAnswerCardLoaded('memory-test|msg:9') === false)
ok('forgetting a remembered card removes only that entry and is idempotent',
  forgetAnswerCard(MEMORY_KEY) === true
  && readAnswerCardMemory(MEMORY_KEY) === null
  && forgetAnswerCard(MEMORY_KEY) === false
  && forgetAnswerCard('') === false)

/* ------------------------------------------------- answer-card bodies -- */
const answerBody = answerCardBody({ book: 'book-1', code: 'c01', address: 's-1.1', text: FENCE })
ok('the answer-card body carries book/code/address/text',
  answerBody.book === 'book-1' && answerBody.code === 'c01'
  && answerBody.address === 's-1.1' && answerBody.text === FENCE, answerBody)
ok('a failure’s Host code is read off the thrown error',
  answerCardFailureCode(Object.assign(new Error('这条回答没有对应到本章的条目'), { code: 'no-address' })) === 'no-address'
  && answerCardFailureCode(Object.assign(new Error('落点太长了'), { code: 'bad-position' })) === 'bad-position')
ok('a message that names the code still locates, without inventing one',
  answerCardFailureCode(new Error('HTTP 400 no-address')) === 'no-address'
  && answerCardFailureCode(new Error('timeout')) === ''
  && answerCardFailureCode(null) === '' && answerCardFailureCode('') === '')
ok('a garbage answer-card body keeps the agreed shape',
  answerCardBody(null).book === '' && answerCardBody(null).text === '', answerCardBody(null))

/* ---------------------------------------------------- the locate task -- */
// The reader's words are not mapped to an address by the client: 「放在五个例子
// 后面」 is a judgement call, so one note task carries the answer and the hint
// and the Host answers with an address/title.
const locateBody = locateTaskBody({ book: 'book-1', code: 'c01', text: FENCE, hint: ' 放在五个例子后面 ' })
ok('a locate task is one note-task body with the answer and the reader’s words',
  locateBody.kind === 'locate' && locateBody.book === 'book-1' && locateBody.code === 'c01'
  && locateBody.text === FENCE && locateBody.hint === '放在五个例子后面', locateBody)
ok('a garbage locate body keeps the agreed shape',
  locateTaskBody(null).kind === 'locate' && locateTaskBody(null).hint === ''
  && locateTaskBody(null).text === '', locateTaskBody(null))
ok('a locate poll keeps the note-task cadence until it settles',
  nextLocateDelay({ state: 'waiting' }, 0) === 1000 && nextLocateDelay({ state: 'running' }, 0) === 1000
  && nextLocateDelay(null, 0) === 1000)
ok('a landed, failed or cancelled locate stops polling',
  nextLocateDelay({ state: 'done' }, 0) === 0 && nextLocateDelay({ state: 'failed' }, 0) === 0
  && nextLocateDelay({ state: 'cancelled' }, 0) === 0)
ok('a locate task older than the deadline stops waiting',
  nextLocateDelay({ state: 'running' }, LOCATE_TASK_DEADLINE_MS) === 0
  && nextLocateDelay({ state: 'running' }, LOCATE_TASK_DEADLINE_MS - 1) > 0)
ok('a finished locate names the printed item, else its address',
  locateTaskTitle({ title: '例 1', address: 'thm-ex-1' }) === '例 1'
  && locateTaskTitle({ address: 'thm-ex-1' }) === 'thm-ex-1'
  && locateTaskTitle({ title: '  ' }) === '' && locateTaskTitle(null) === '')
ok('a failed locate surfaces the Host’s sentence, whatever shape it takes',
  locateTaskError({ error: { code: 'address-unknown', message: '模型给的落点不在本章' } }) === '模型给的落点不在本章'
  && locateTaskError({ error: ' 出错了 ' }) === '出错了'
  && locateTaskError({ state: 'failed' }) === '' && locateTaskError(null) === '')

/* -------------------------------------------------------------- bodies -- */
ok('the notebook query encodes book and code',
  notebookQuery('a b', 'c01') === 'book=a%20b&code=c01', notebookQuery('a b', 'c01'))
const insertBody = addBlockBody({ book: 'book-1', code: 'c01', address: 's-1.1', block: CARD.blocks[0] })
ok('the direct insert body is an add-block action',
  insertBody.action === 'add-block' && insertBody.book === 'book-1'
  && insertBody.code === 'c01' && insertBody.address === 's-1.1', insertBody)
ok('the direct insert body carries the qa block', insertBody.block.type === 'qa', insertBody.block)
ok('a garbage insert still has the agreed shape',
  addBlockBody(null).action === 'add-block' && addBlockBody(null).address === '', addBlockBody(null))
const deleteBody = deleteBlockBody({ book: 'book-1', code: 'c01', address: 'thm-ex-1', blockId: 'blk-3' })
ok('the reinsert body is a delete-block action with the exact address and block id',
  deleteBody.action === 'delete-block' && deleteBody.book === 'book-1'
  && deleteBody.code === 'c01' && deleteBody.address === 'thm-ex-1' && deleteBody.blockId === 'blk-3', deleteBody)
ok('a garbage delete body keeps the agreed shape and trims its fields',
  deleteBlockBody(null).action === 'delete-block' && deleteBlockBody(null).address === ''
  && deleteBlockBody({ address: ' thm-ex-1 ', blockId: ' blk-3 ' }).address === 'thm-ex-1'
  && deleteBlockBody({ blockId: ' blk-3 ' }).blockId === 'blk-3', deleteBlockBody(null))
const absorbStart = absorbBody({ book: 'book-1', code: 'c01', card: CARD })
ok('the absorb body is kind absorb with the card',
  absorbStart.kind === 'absorb' && absorbStart.book === 'book-1' && absorbStart.card.address === 's-1.1', absorbStart)
ok('a garbage absorb body keeps an empty card shape',
  absorbBody(null).kind === 'absorb' && absorbBody(null).card.address === '', absorbBody(null))

/* ----------------------------------------------------------- transport -- */
const calls = []
const originalFetch = globalThis.fetch
/** One stubbed response. */
function reply(payload, options = {}) {
  return {
    ok: options.ok !== false,
    status: options.status ?? 200,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  }
}
globalThis.fetch = async (url, init) => {
  calls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
  if (url === 'pdfdesk/notebook' ) return reply({ ok: true, notebook: NOTEBOOK })
  if (String(url).startsWith('pdfdesk/notebook?')) return reply({ ok: true, notebook: NOTEBOOK })
  if (url === 'pdfdesk/note-task') return reply({ ok: true, taskId: 'note-abc' }, { status: 202 })
  if (String(url).startsWith('pdfdesk/note-task?')) return reply({ ok: true, task: { state: 'running', id: 'note-abc' } })
  if (url === 'pdfdesk/artifact-scaffold') {
    return reply({ ok: true, headingIndex: 2, address: 'thm-exr-2', mode: 'same' })
  }
  return reply({ ok: false, error: { code: 'not-found', message: '没有这个接口' } }, { ok: false, status: 404 })
}
try {
  const notebook = await fetchNotebook('book 1', 'c01')
  ok('fetchNotebook GETs the notebook with its query',
    calls[0]?.method === 'GET' && calls[0]?.url === 'pdfdesk/notebook?book=book%201&code=c01', calls[0])
  ok('fetchNotebook returns the Host notebook', notebook.cards.length === 1 && notebook.book === 'book-1', notebook)

  const stored = await addNotebookBlock('book-1', 'c01', 's-1.1', CARD.blocks[0])
  const insertCall = calls[calls.length - 1]
  ok('addNotebookBlock POSTs the notebook route',
    insertCall.method === 'POST' && insertCall.url === 'pdfdesk/notebook', insertCall)
  ok('the direct insert request body is an add-block',
    insertCall.body.action === 'add-block' && insertCall.body.address === 's-1.1'
    && insertCall.body.block.type === 'qa', insertCall.body)
  ok('addNotebookBlock returns the stored notebook', stored.cards.length === 1, stored)
  const removedNotebook = await deleteNotebookBlock('book-1', 'c01', 'thm-ex-1', 'blk-3')
  const deleteCall = calls[calls.length - 1]
  ok('deleteNotebookBlock POSTs the notebook route',
    deleteCall.method === 'POST' && deleteCall.url === 'pdfdesk/notebook', deleteCall)
  ok('the delete request is action delete-block with address + blockId',
    deleteCall.body.action === 'delete-block' && deleteCall.body.book === 'book-1'
    && deleteCall.body.code === 'c01' && deleteCall.body.address === 'thm-ex-1'
    && deleteCall.body.blockId === 'blk-3', deleteCall.body)
  ok('deleteNotebookBlock returns the stored notebook', removedNotebook.cards.length === 1, removedNotebook)
  const beforeBlankDelete = calls.length
  let blankDelete = null
  try {
    await deleteNotebookBlock('book-1', 'c01', '', 'blk-3')
  } catch (reason) {
    blankDelete = reason
  }
  ok('a delete without an address or block id never reaches the network',
    blankDelete !== null && calls.length === beforeBlankDelete, blankDelete)

  const started = await startAbsorbTask('book-1', 'c01', CARD)
  const absorbCall = calls[calls.length - 1]
  ok('startAbsorbTask POSTs note-task', absorbCall.method === 'POST' && absorbCall.url === 'pdfdesk/note-task', absorbCall)
  ok('the absorb start request carries kind absorb and the card',
    absorbCall.body.kind === 'absorb' && absorbCall.body.card.address === 's-1.1', absorbCall.body)
  ok('startAbsorbTask returns the task id', started.taskId === 'note-abc', started)

  const task = await readAbsorbTask('note abc')
  const readCall = calls[calls.length - 1]
  ok('readAbsorbTask GETs the encoded task id',
    readCall.method === 'GET' && readCall.url === 'pdfdesk/note-task?task=note%20abc', readCall)
  ok('readAbsorbTask returns the task record', task.state === 'running', task)

  const scaffoldReply = await postArtifactScaffold({
    book: 'book-1', code: 'c01', name: '习题3.1 解答.md', address: 'thm-exr-2',
    mode: 'same', steps: SCAFFOLD_CARD.scaffold.steps,
  })
  const scaffoldCall = calls[calls.length - 1]
  ok('postArtifactScaffold POSTs the artifact-scaffold route',
    scaffoldCall.method === 'POST' && scaffoldCall.url === 'pdfdesk/artifact-scaffold', scaffoldCall)
  ok('the scaffold request body is the six keys the Host reads',
    scaffoldCall.body.book === 'book-1' && scaffoldCall.body.code === 'c01'
    && scaffoldCall.body.name === '习题3.1 解答.md' && scaffoldCall.body.address === 'thm-exr-2'
    && scaffoldCall.body.mode === 'same' && scaffoldCall.body.steps.length === 2
    && JSON.stringify(Object.keys(scaffoldCall.body.steps[0]).sort())
      === JSON.stringify(['proof', 'statement', 'title']), scaffoldCall.body)
  ok('postArtifactScaffold returns the Host answer',
    scaffoldReply.headingIndex === 2 && scaffoldReply.mode === 'same', scaffoldReply)
  let blankScaffold = null
  try {
    await postArtifactScaffold({ book: '', code: 'c01', name: 'x.md', address: 'thm-exr-2', mode: 'same', steps: [] })
  } catch (reason) {
    blankScaffold = reason
  }
  ok('a blank scaffold is refused before the network',
    blankScaffold !== null && calls[calls.length - 1] === scaffoldCall, blankScaffold)

  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
    if (String(url).startsWith('pdfdesk/notebook?')) return reply({ ok: true, notebook: { format: 1, cards: [] } })
    return reply({ ok: false, error: { code: 'busy', message: '这一章正在生成或收入笔记' } }, { ok: false, status: 409 })
  }
  const empty = await fetchNotebook('book-1', 'c01')
  ok('a notebook without cards reads as an empty one', Array.isArray(empty.cards) && empty.cards.length === 0, empty)
  let busyFailure = null
  try {
    await startAbsorbTask('book-1', 'c01', CARD)
  } catch (reason) {
    busyFailure = reason
  }
  ok('a 409 absorb start throws the Host code', busyFailure !== null && busyFailure.code === 'busy', busyFailure)
  ok('a 409 absorb start keeps the Host message', busyFailure !== null && busyFailure.message.includes('正在'), busyFailure)
  let scaffoldFailure = null
  try {
    await postArtifactScaffold({
      book: 'book-1', code: 'c01', name: 'x.md', address: 'thm-exr-2',
      mode: 'same', steps: [{ statement: 'x' }],
    })
  } catch (reason) {
    scaffoldFailure = reason
  }
  ok('a rejected scaffold write throws the Host code (the caller only logs it)',
    scaffoldFailure !== null && scaffoldFailure.code === 'busy', scaffoldFailure)
} finally {
  globalThis.fetch = originalFetch
}

/* ------------------------------------------------- answer-card transport -- */
const answerCalls = []
const originalAnswerFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  answerCalls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
  return reply({ ok: true, card: CARD, source: 'fence' })
}
try {
  const result = await fetchAnswerCard('book-1', 'c01', 's-1.1', FENCE)
  const call = answerCalls[0]
  ok('fetchAnswerCard POSTs the answer-card route',
    call?.method === 'POST' && call?.url === 'pdfdesk/answer-card', call)
  ok('the answer-card body carries the fence text and its address',
    call?.body.book === 'book-1' && call?.body.code === 'c01'
    && call?.body.address === 's-1.1' && call?.body.text === FENCE, call?.body)
  ok('fetchAnswerCard returns the Host card and source',
    result.card.address === 's-1.1' && result.source === 'fence', result)

  globalThis.fetch = async (url, init) => {
    answerCalls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
    return reply({ ok: true, address: 'thm-thm-4.1.1', card: RESOLVED_CARD, source: 'fence' })
  }
  const resolvedResult = await fetchAnswerCard('book-1', 'c01', '', FENCE)
  const resolvedCall = answerCalls[answerCalls.length - 1]
  ok('an empty address may be sent: the Host identifies it',
    resolvedCall?.body.address === '', resolvedCall?.body)
  ok('the Host-resolved address comes back with the card',
    resolvedResult.address === 'thm-thm-4.1.1' && resolvedResult.card.address === 'thm-thm-4.1.1',
    resolvedResult)

  globalThis.fetch = async (url, init) => {
    answerCalls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
    return reply({ ok: false, error: { code: 'bad-card', message: '卡片围栏里的 JSON 不合法' } }, { ok: false, status: 422 })
  }
  let answerFailure = null
  try {
    await fetchAnswerCard('book-1', 'c01', 's-1.1', FENCE)
  } catch (reason) {
    answerFailure = reason
  }
  ok('a 422 answer-card failure throws the Host code',
    answerFailure !== null && answerFailure.code === 'bad-card', answerFailure)
  ok('a 422 answer-card failure keeps the Host message',
    answerFailure !== null && answerFailure.message.includes('JSON'), answerFailure)

  globalThis.fetch = async (url, init) => {
    answerCalls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
    return reply({ ok: true, source: 'fence' })
  }
  let missingCard = null
  try {
    await fetchAnswerCard('book-1', 'c01', 's-1.1', FENCE)
  } catch (reason) {
    missingCard = reason
  }
  ok('an ok answer-card response without a card is a failure',
    missingCard !== null && missingCard.message.includes('no card'), missingCard)

  const beforeBlank = answerCalls.length
  let blankFailure = null
  try {
    await fetchAnswerCard('', 'c01', '', '')
  } catch (reason) {
    blankFailure = reason
  }
  ok('a blank answer-card request is refused before the network',
    blankFailure !== null && answerCalls.length === beforeBlank, blankFailure)
} finally {
  globalThis.fetch = originalAnswerFetch
}

/* -------------------------------------------------- locate transport -- */
const locateCalls = []
const originalLocateFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  locateCalls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
  if (url === 'pdfdesk/note-task') return reply({ ok: true, taskId: 'locate-1' }, { status: 202 })
  if (String(url).startsWith('pdfdesk/note-task?task=')) {
    return reply({ ok: true, task: { taskId: 'locate-1', state: 'done', address: 'thm-ex-1', title: '例 1' } })
  }
  return reply({ ok: false, error: { code: 'not-found', message: '没有这个接口' } }, { ok: false, status: 404 })
}
try {
  const started = await startLocateTask('book-1', 'c01', FENCE, ' 放在五个例子后面 ')
  const startCall = locateCalls[0]
  ok('startLocateTask POSTs one note-task with kind locate',
    startCall?.method === 'POST' && startCall?.url === 'pdfdesk/note-task'
    && startCall?.body.kind === 'locate', startCall)
  ok('the locate start carries the whole answer and the trimmed hint',
    startCall?.body.book === 'book-1' && startCall?.body.code === 'c01'
    && startCall?.body.text === FENCE && startCall?.body.hint === '放在五个例子后面', startCall?.body)
  ok('startLocateTask returns the Host task id', started.taskId === 'locate-1', started)

  globalThis.fetch = async (url, init) => {
    locateCalls.push({ url, method: init.method, body: init.body === undefined ? null : JSON.parse(init.body) })
    return reply({ ok: false, error: { code: 'need-prefix', message: '先读完这一章' } }, { ok: false, status: 409 })
  }
  let locateFailure = null
  try {
    await startLocateTask('book-1', 'c01', FENCE, '例 1')
  } catch (reason) {
    locateFailure = reason
  }
  ok('a refused locate start throws the Host code and message',
    locateFailure !== null && locateFailure.code === 'need-prefix'
    && locateFailure.message.includes('先读完'), locateFailure)

  const beforeBlankHint = locateCalls.length
  let blankHint = null
  try {
    await startLocateTask('book-1', 'c01', FENCE, '   ')
  } catch (reason) {
    blankHint = reason
  }
  ok('a blank hint is refused before the network',
    blankHint !== null && locateCalls.length === beforeBlankHint, blankHint)

  const beforeBlankChapter = locateCalls.length
  let blankChapter = null
  try {
    await startLocateTask('', 'c01', FENCE, '例 1')
  } catch (reason) {
    blankChapter = reason
  }
  ok('a locate start without a chapter never reaches the Host',
    blankChapter !== null && locateCalls.length === beforeBlankChapter, blankChapter)
} finally {
  globalThis.fetch = originalLocateFetch
}

/* -------------------------------------------------------------- polling -- */
ok('a running absorb task polls every second', nextAbsorbDelay({ state: 'running' }) === 1000)
ok('a waiting absorb task polls every second', nextAbsorbDelay({ state: 'waiting' }) === 1000)
ok('a done absorb task stops the poll', nextAbsorbDelay({ state: 'done' }) === 0)
ok('a failed absorb task stops the poll', nextAbsorbDelay({ state: 'failed' }) === 0)
ok('an unknown task state keeps polling', nextAbsorbDelay({ state: 'mystery' }) === 1000)
ok('a missing task reads as waiting', absorbTaskState(null) === 'waiting' && nextAbsorbDelay(null) === 1000)
ok('the task error message is surfaced', absorbErrorText({ error: { message: '模型调用失败' } }) === '模型调用失败')
ok('a task without an error has no message', absorbErrorText({ state: 'failed' }) === '')

/* --------------------------------------------------------------- locale -- */
const INCOME_KEYS = {
  chatIncomeNote: ['收入笔记', 'Add to notes'],
  chatIncomeAsk: ['收入笔记（会调用一次笔记会话，约 {tokens} tokens）', 'Add to notes (one note session call, about {tokens} tokens)'],
  chatIncomeYes: ['收入', 'Add'],
  chatIncomeNo: ['暂不', 'Not now'],
  chatIncomeWorking: ['收入中…', 'Adding to notes…'],
  chatIncomeDone: ['已收入笔记', 'Added to notes'],
  chatIncomeFailed: ['收入失败：{message}', 'Could not add to notes: {message}'],
}
for (const [key, [zhText, enText]] of Object.entries(INCOME_KEYS)) {
  ok(`zh has the visible ${key}`, zh[key] === zhText, zh[key])
  ok(`en has the visible ${key}`, en[key] === enText, en[key])
}
ok('the ask carries the token placeholder in both languages',
  zh.chatIncomeAsk.includes('{tokens}') && en.chatIncomeAsk.includes('{tokens}'))
ok('the failure carries the message placeholder in both languages',
  zh.chatIncomeFailed.includes('{message}') && en.chatIncomeFailed.includes('{message}'))
ok('the qa contract asks for the pdfdesk-card fence in both languages',
  zh.qaContract.includes('pdfdesk-card') && en.qaContract.includes('pdfdesk-card'))
ok('the qa contract names the address/blocks/qa shape in both languages',
  ['"address"', '"blocks"', '"qa"', 'position', 'stuck', 'answer', 'check']
    .every(token => zh.qaContract.includes(token) && en.qaContract.includes(token)))
ok('the qa contract fence is the same tag the parser reads', zh.qaContract.includes('```pdfdesk-card')
  && en.qaContract.includes('```pdfdesk-card'))
ok('the qa contract produces nothing and refuses products in both languages',
  zh.qaContract.includes('不调用 article_pdf') && zh.qaContract.includes('这个会话不生成产物')
  && en.qaContract.includes('no article_pdf') && en.qaContract.includes('this session does not produce them'))
// 2026-12-13 late: the contract is the reader's own note register — prose, one
// chain, no lists or dashes, at most one bolded term, and C capped at 200.
ok('the qa contract writes as a continuation of the book notes in both languages',
  zh.qaContract.includes('像给这本书的笔记续写一段') && zh.qaContract.includes('用「我们」')
  && en.qaContract.includes("write as if continuing this book's notes") && en.qaContract.includes('Use 「we」'))
ok('the qa contract voice sample keeps the final verbs in both languages',
  zh.qaContract.includes('必然存在') && zh.qaContract.includes('收集起来') && zh.qaContract.includes('唯一确定')
  && en.qaContract.includes('necessarily exist') && en.qaContract.includes('uniquely determined by the image of 1'))
ok('the qa contract caps C at 200 characters in both languages',
  zh.qaContract.includes('C ≤200 字') && en.qaContract.includes('C ≤200;'))
ok('the qa contract answers only the point asked and leaves no black box',
  zh.qaContract.includes('只答被问的那点，讲到问题为止') && zh.qaContract.includes('不留黑箱')
  && en.qaContract.includes('Answer only what was asked and stop at the question')
  && en.qaContract.includes('leave no black box'))
ok('the qa contract bans lists, dashes and whole-sentence bold',
  zh.qaContract.includes('不列表、不用破折号') && zh.qaContract.includes('最多把一个术语加粗')
  && en.qaContract.includes('do not use lists or dashes') && en.qaContract.includes('bold at most one term')
  && !zh.qaContract.includes('（i）（ii）（iii）') && !en.qaContract.includes('(i)(ii)(iii)'))
// 2026-12-16: same structure, wording is no longer a template — and an
// ambiguous question becomes a 2–4-option confirmation turn instead of a guess
// or a bare one-line question.
ok('the qa contract allows surface variation without touching the answer',
  zh.qaContract.includes('写法不设模板') && en.qaContract.includes('Style is not a template')
  && zh.qaContract.includes('起句的形式') && zh.qaContract.includes('句子的长短与衔接')
  && zh.qaContract.includes('哪些式子独立成行') && zh.qaContract.includes('是否加粗那一个术语')
  && en.qaContract.includes('sentence length and linkage') && en.qaContract.includes('which formulas stand on their own line')
  && zh.qaContract.includes('不能换的是答案、公式、符号、页码、结论、一条链、每句自足、只答被问的点与字数上限')
  && en.qaContract.includes('Never vary the answer, formulas, symbols, page numbers, the claim, the one chain, self-contained sentences, the scope, or the length caps'))
ok('the qa contract asks 2–4 numbered options when the question is ambiguous',
  zh.qaContract.includes('不确定时（先查书再问）')
  && zh.qaContract.includes('不猜、不答')
  && zh.qaContract.includes('2–4 个具体选项')
  && zh.qaContract.includes('确认轮是唯一允许编号列表的地方')
  && en.qaContract.includes('When unsure (look it up first, then ask)')
  && en.qaContract.includes('do not guess and do not answer')
  && en.qaContract.includes('2–4 concrete options')
  && en.qaContract.includes('the confirmation turn is the only place a numbered list is allowed'))
ok('the confirmation turn answers nothing, keeps no card fence and scans no concepts',
  zh.qaContract.includes('不回答任何一项，不写 pdfdesk-card 围栏，不调用 concept_mark')
  && en.qaContract.includes('answer none of the options, write no pdfdesk-card fence, do not call concept_mark'))
ok('the old one-line clarification wording is gone from both qa contracts',
  !zh.qaContract.includes('信息不足只反问一句') && !en.qaContract.includes('If information is missing, ask one short question'))
ok('the no-list rule names the confirmation turn as its only exception',
  zh.qaContract.includes('不列表、不用破折号（唯一例外见「不确定时」）')
  && en.qaContract.includes('do not use lists or dashes (the one exception is the confirmation turn below)'))
ok('the exercise contract asks for the scaffold key in both languages',
  zh.exerciseContract.includes('"scaffold"') && en.exerciseContract.includes('"scaffold"'))
ok('the exercise contract names the three modes and the three step fields in both languages',
  ['"same"', '"steps"', '"auto"', '"title"', '"statement"', '"proof"']
    .every(token => zh.exerciseContract.includes(token) && en.exerciseContract.includes(token)))
ok('the exercise contract keeps the fence, the address and the blocks unchanged',
  ['```pdfdesk-card', '"address"', '"blocks"', '"qa"']
    .every(token => zh.exerciseContract.includes(token) && en.exerciseContract.includes(token)))
ok('the exercise contract says a 检验 or plain answer carries no scaffold',
  zh.exerciseContract.includes('不要写 scaffold') && en.exerciseContract.includes('carry no scaffold'))
ok('the exercise contract still says 2–4 steps in both languages',
  zh.exerciseContract.includes('scaffold.steps 2–4') && en.exerciseContract.includes('scaffold.steps holds 2–4'))
ok('both exercise contracts route plain in-book solves to the canonical solutions fence, not a separate HTML product',
  ['```pdfdesk-solutions', '不要调用 article_pdf', '不要写独立 HTML', '习题地址索引']
    .every(token => zh.exerciseContract.includes(token))
  && ['```pdfdesk-solutions', 'do not call article_pdf', 'do not write a separate HTML', '习题地址索引']
    .every(token => en.exerciseContract.includes(token)))
ok('both contracts reserve the HTML/article_pdf path for explicit handout requests',
  zh.exerciseContract.includes('只有用户明确要求生成 HTML 习题页/讲义')
  && en.exerciseContract.includes('only when the user explicitly asks for an HTML exercise page/handout'))
ok('free-chat solves must return exercise metadata for every solved address',
  ['```pdfdesk-exercise-meta', '每个本次实际解答的地址一项', '必须覆盖本次实际解答的地址', '"shortTitle"', '"stars"', '"tags"', '不要写摘要字段']
    .every(token => zh.exerciseContract.includes(token))
  && ['```pdfdesk-exercise-meta', 'one item for every address actually solved', 'It must cover the addresses actually solved', '"shortTitle"', '"stars"', '"tags"', 'write no summary field']
    .every(token => en.exerciseContract.includes(token)))
ok('the picker whole-group metadata list still wins over the free-chat solved-address scope',
  zh.exerciseContract.includes('这次元数据要覆盖整组的全部地址：…」清单，那份清单优先')
  && en.exerciseContract.includes('if this message also gives a 「这次元数据要覆盖整组的全部地址：…」 list, that list wins'))

/* ---------------------------------------------------------- pane wiring -- */
const paneText = readFileSync(new URL('../src/client/features/chat/pane.js', import.meta.url), 'utf8')
ok('the pane imports the card module', /from '\.\/card\.js'/u.test(paneText))
ok('the bubble renders the fence-stripped text',
  /const visible = useMemo\(\(\) => stripCardFence\(text\), \[text\]\)/u.test(paneText))
ok('the rich renderer receives the stripped text',
  /chatMessageNodes\(visible,/u.test(paneText) && !/chatMessageNodes\(text,/u.test(paneText))
ok('the streaming renderer shows the stripped text',
  /return h\('div', \{ className: 'md-flux-copy md-flux-streaming-text' \}, visible\)/u.test(paneText))
ok('the KaTeX probe ignores the card fence', /stripCardFence\(message\.text\)\.includes\('\$'\)/u.test(paneText))
ok('the answer list parses every settled answer card once',
  /function chatAnswerCards\(messages\) \{[\s\S]{0,700}extractCard\(message\.text\)/u.test(paneText)
  && /const answerCards = useMemo\(\(\) => chatAnswerCards\(view\.messages\), \[view\.messages\]\)/u.test(paneText))
ok('the income row is still mounted under the assistant answer',
  /const incomeRow = card === null \|\| notebook === null[\s\S]{0,120}h\(ChatIncome,/u.test(paneText)
  && /className: 'md-flux-extras'[\s\S]{0,320}incomeRow,/u.test(paneText))
ok('the row receives the chapter, the card and the notebook',
  /h\(ChatIncome, \{[\s\S]{0,200}bookId: chatChapter\.bookId,[\s\S]{0,60}code: chatChapter\.code,[\s\S]{0,60}card,[\s\S]{0,60}notebook,/u.test(paneText))
ok('the notebook is probed on chapter change and refresh',
  /fetchNotebook\(chatChapter\.bookId, chatChapter\.code\)/u.test(paneText)
  && /\[chatKey, notebookRevision, chatChapter\.bookId, chatChapter\.code\]/u.test(paneText))
ok('the click re-reads the notebook before choosing insert or ask',
  /current = await fetchNotebook\(bookId, code\)/u.test(paneText)
  && /if \(cardHasAddress\(current, qa\.address\)\)/u.test(paneText))
ok('an existing card is a direct add-block insert',
  /await addNotebookBlock\(bookId, code, qa\.address, qa\.block\)/u.test(paneText))
ok('the ask uses the token estimate', /cardTokenEstimate\(cardForSave, current\)/u.test(paneText)
  && paneText.includes("format('chatIncomeAsk', { tokens })"))
ok('yes starts the absorb task', /await startAbsorbTask\(bookId, code, cardForSave\)/u.test(paneText))
ok('no writes nothing and returns to idle',
  /const confirmNo = \(\) => \{[\s\S]{0,120}incomePhaseAfter\(phase, 'no', false\)/u.test(paneText))
ok('the poll stops when the Host says done/failed',
  /const delay = nextAbsorbDelay\(task\)[\s\S]{0,200}if \(delay === 0\)/u.test(paneText))
ok('the poll timer is cleared on unmount', /clearTimeout\(timer\)/u.test(paneText))
ok('a done row is disabled and an error row offers retry',
  /const disabled = state === 'working' \|\| state === 'done'/u.test(paneText))
ok('the pane writes no storage key', !/localStorage\s*\./u.test(paneText))
ok('the pane does not open or create a native session',
  !/openHostSession\s*\(/u.test(paneText) && !/createSessionId|ensureSharedBranch|writeSessionRecord/u.test(paneText))
ok('the card row is a 答疑 fence or any slot\'s answered turn',
  /\(activeSlot === 'qa' && card !== null\) \|\| turnAddress !== ''/u.test(paneText)
  && /turnAddresses\.get\(turnAddressKey\(chatKey, activeSlot, message\.key\)\)/u.test(paneText))
ok('a 习题 answer with only a fence keeps the card row hidden',
  !/const hasCardRow = card !== null \|\| turnAddress !== ''/u.test(paneText)
  && /const hasCardRow = \(activeSlot === 'qa' && card !== null\) \|\| turnAddress !== ''/u.test(paneText))
ok('the quiet action strip still mounts the card row before the income row',
  /className: 'md-flux-extras'[\s\S]{0,320}cardRow,\s*\n\s*incomeRow,/u.test(paneText)
  && paneText.indexOf('cardRow,') < paneText.indexOf('incomeRow,'))
ok('the card row receives the stable message key and the chapter',
  /h\(ChatAnswerCard, \{[\s\S]{0,260}conversationId: effectiveId,[\s\S]{0,80}messageKey: String\(message\.key\),[\s\S]{0,80}text: message\.text,[\s\S]{0,80}card,[\s\S]{0,80}notebook,[\s\S]{0,80}bookId: chatChapter\.bookId,[\s\S]{0,80}code: chatChapter\.code,/u.test(paneText))
ok('the card row never starts the paid absorb task',
  !/h\(ChatAnswerCard,[\s\S]{0,700}startAbsorbTask/u.test(paneText))
ok('the row takes the turn address only when the fence has none',
  /cardAddressOf\(\{[\s\S]{0,140}qaAddress: sourceQa === null \? '' : sourceQa\.address,[\s\S]{0,80}turnAddress: props\.turnAddress,/u.test(paneText))
ok('the generate guard allows an empty address (the Host identifies it)',
  /const generate = async \(\) => \{[\s\S]{0,200}if \(busy\.current \|\| bookId === '' \|\| code === ''\) return/u.test(paneText)
  && !/const generate = async \(\) => \{[\s\S]{0,200}address === ''/u.test(paneText))
ok('the row keeps the Host-resolved address for load/loaded',
  /const \[resolvedAddress, setResolvedAddress\] = useState/u.test(paneText)
  && /const address = resolvedAddress !== '' \? resolvedAddress : propsAddress/u.test(paneText)
  && /if \(typeof result\.address === 'string' && result\.address !== ''\) \{[\s\S]{0,80}setResolvedAddress\(result\.address\)/u.test(paneText))
ok('a failed generate only logs a warning and stays retryable',
  /\[pdfdesk:answer-card\][\s\S]{0,320}setPhase\(answerCardPhaseAfter\('working', 'fail'\)\)/u.test(paneText))
ok('the answered turn is remembered by chapter, slot and message',
  /turnAddressKey\(chatKey, chatSlotOf\('exercise'\), lastAnswerKey\)/u.test(paneText))
ok('the turn address is client memory only',
  !/localStorage[\s\S]{0,80}turnAddress/iu.test(paneText) && /const \[turnAddresses, setTurnAddresses\] = useState/u.test(paneText))
ok('the answered turn keeps the page its act named, next to the address',
  /const turn = turnAddresses\.get\(turnAddressKey\(chatKey, activeSlot, message\.key\)\) \?\? null/u.test(paneText)
  && /const turnAddress = turn === null \? '' : turn\.address/u.test(paneText)
  && /const turnLink = turn === null \? '' : turn\.link/u.test(paneText)
  && /next\.set\(turnKey, \{\s*\n\s*address: target\.address,/u.test(paneText), true)
ok('the exercise row rides the same answer and only when a page was named',
  /const exerciseRow = !hasExerciseRow\s*\n\s*\? null\s*\n\s*: h\(ChatAnswerExercise, \{/u.test(paneText)
  && /const hasExerciseRow = turnLink !== '' && activeSlot === chatSlotOf\('exercise'\)/u.test(paneText)
  // 2026-12-14 (T-111): the 习题 solving answer's 「收入习题页」 row sits between
  // the page entry and the card rows — same answer, same FLUX action strip.
  && /className: 'md-flux-extras'[\s\S]{0,200}exerciseRow,\s*\n\s*solutionsRow,\s*\n\s*cardRow,/u.test(paneText))
ok('the exercise row is 习题-slot only: a 答疑 按例子证明 turn never offers it',
  /const hasExerciseRow = turnLink !== '' && activeSlot === chatSlotOf\('exercise'\)/u.test(paneText)
  && paneText.indexOf("activeSlot === chatSlotOf('exercise')") < paneText.indexOf('h(ChatAnswerExercise, {'),
  paneText.slice(paneText.indexOf('const exerciseRow ='), paneText.indexOf('const exerciseRow =') + 200))
ok('the exercise row writes one exercise block through the existing add-block route',
  /const block = exerciseBlockOf\(address, link\)/u.test(paneText)
  && /await addNotebookBlock\(bookId, code, address, block\)/u.test(paneText)
  && /props\.onRefresh\(stored\)/u.test(paneText))
ok('a failed exercise write only logs and stays retryable',
  /\[pdfdesk:answer-exercise\][\s\S]{0,200}setPhase\('error'\)/u.test(paneText))

/* ------------------------------------------------------------------ SSR -- */
let renderToStaticMarkup = null
try {
  ({ renderToStaticMarkup } = await import('react-dom/server'))
} catch {
  console.log('SKIP  react-dom/server is not installed; the SSR checks are skipped')
}
if (renderToStaticMarkup !== null) {
  const { createElement } = await import('react')
  const settled = renderToStaticMarkup(createElement(ChatBubble, {
    role: 'assistant',
    mode: 'qa',
    text: FENCE,
    streaming: false,
  }))
  ok('the settled bubble renders the answer', settled.includes('答案的第一段。'), settled)
  ok('the settled bubble renders no fence', !settled.includes('pdfdesk-card'), settled)
  ok('the settled bubble renders no card JSON', !settled.includes('"address"') && !settled.includes('因为定义'), settled)
  const streaming = renderToStaticMarkup(createElement(ChatBubble, {
    role: 'assistant',
    mode: 'qa',
    text: '答案\n\n```pdfdesk-card\n{"address":"s-1.1","blocks":',
    streaming: true,
  }))
  ok('a streaming bubble renders the half answer', streaming.includes('答案'), streaming)
  ok('a streaming bubble renders no half JSON', !streaming.includes('pdfdesk-card')
    && !streaming.includes('address'), streaming)

  const withNotes = renderToStaticMarkup(createElement(ChatIncome, {
    bookId: 'book-1',
    code: 'c01',
    card: CARD,
    notebook: NOTEBOOK,
  }))
  ok('with notes the income button is rendered', withNotes.includes('data-income="idle"')
    && withNotes.includes('chatIncomeNote'), withNotes)
  ok('the idle button is not disabled', /<button[^>]*chatIncomeNote/u.test(withNotes)
    && !/<button[^>]*disabled=""[^>]*chatIncomeNote/u.test(withNotes), withNotes)
  const withoutNotes = renderToStaticMarkup(createElement(ChatIncome, {
    bookId: 'book-1',
    code: 'c01',
    card: CARD,
    notebook: { cards: [] },
  }))
  ok('without notes the row renders nothing', withoutNotes === '', withoutNotes)
  const oldAnswer = renderToStaticMarkup(createElement(ChatIncome, {
    bookId: 'book-1',
    code: 'c01',
    card: null,
    notebook: NOTEBOOK,
  }))
  ok('an old answer without a card renders no button', oldAnswer === '', oldAnswer)
  const pendingProbe = renderToStaticMarkup(createElement(ChatIncome, {
    bookId: 'book-1',
    code: 'c01',
    card: CARD,
    notebook: null,
  }))
  ok('while the notebook probe is pending the row stays hidden', pendingProbe === '', pendingProbe)

  const generateRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:1',
    text: FENCE,
    card: CARD,
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('the answer-card row offers 生成卡片 before generation',
    generateRow.includes('data-card="generate"') && generateRow.includes('生成卡片')
    && !/<button[^>]*disabled=""[^>]*生成卡片/u.test(generateRow), generateRow)
  const noFenceRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:no-fence',
    text: '只有答案。',
    card: null,
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('an answer without a fence renders no card row', noFenceRow === '', noFenceRow)

  const identifyRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:identify',
    text: ['答案', '```pdfdesk-card', JSON.stringify(EMPTY_ADDRESS_CARD), '```'].join('\n'),
    card: EMPTY_ADDRESS_CARD,
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('an address-less qa card renders 识别条目并生成 instead of hiding',
    identifyRow.includes('data-card="generate"') && identifyRow.includes('识别条目并生成'), identifyRow)
  const linkedRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:linked',
    text: LINK_MESSAGE,
    card: EMPTY_ADDRESS_CARD,
    notebook: LINKED_NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('an address-less answer whose exact qa block is already stored offers 跳转到该卡片 and 重新插入',
    linkedRow.includes('data-card="linked"') && linkedRow.includes('跳转到该卡片')
    && linkedRow.includes('重新插入') && !linkedRow.includes('识别条目并生成')
    && !/<button[^>]*disabled=""[^>]*跳转到该卡片/u.test(linkedRow)
    && !/<button[^>]*disabled=""[^>]*重新插入/u.test(linkedRow), linkedRow)
  const manualLinkedRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:linked-card-block',
    text: LINK_MESSAGE,
    card: EMPTY_ADDRESS_CARD,
    notebook: {
      ...NOTEBOOK,
      cards: [{
        id: 'card-thm-manual',
        address: 'thm-manual',
        kind: 'theorem',
        deletedAt: null,
        blocks: [{
          id: 'blk-8',
          type: 'qa',
          fields: { ...EMPTY_ADDRESS_CARD.blocks[0].fields },
        }],
      }],
      prune: [],
    },
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('an address-less card whose own qa block is stored also offers 跳转到该卡片 and 重新插入',
    manualLinkedRow.includes('data-card="linked"') && manualLinkedRow.includes('跳转到该卡片')
    && manualLinkedRow.includes('重新插入') && !manualLinkedRow.includes('识别条目并生成'), manualLinkedRow)
  const identifyNoQaRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:identify-noqa',
    text: '答案',
    card: { address: '', blocks: [{ type: 'guide-card', fields: {} }] },
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('an address-less non-qa card renders no row', identifyNoQaRow === '', identifyNoQaRow)

  const turnRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:5',
    text: '只有答案。',
    card: null,
    turnAddress: 's-2.2',
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('a no-fence answer with a turn address offers 生成卡片',
    turnRow.includes('data-card="generate"') && turnRow.includes('生成卡片')
    && !/<button[^>]*disabled=""[^>]*生成卡片/u.test(turnRow), turnRow)

  rememberAnswerCard('ssr|msg:6', CARD, 'fence')
  const fenceWinsRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:6',
    text: FENCE,
    card: CARD,
    turnAddress: 's-9.9',
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('the fence address wins over a turn address in the row',
    fenceWinsRow.includes('data-card="load"') && !fenceWinsRow.includes('本章笔记还没有这个地址'), fenceWinsRow)

  rememberAnswerCard('ssr|msg:2', CARD, 'fence')
  const loadRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:2',
    text: FENCE,
    card: CARD,
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('a generated card whose address is in the notebook offers 加载卡片',
    loadRow.includes('data-card="load"') && loadRow.includes('加载卡片')
    && !/<button[^>]*disabled=""[^>]*加载卡片/u.test(loadRow), loadRow)

  rememberAnswerCard('ssr|msg:3', CARD, 'fence')
  markAnswerCardLoaded('ssr|msg:3')
  const loadedRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:3',
    text: FENCE,
    card: CARD,
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('a loaded card says 已加载 and is disabled',
    loadedRow.includes('data-card="loaded"') && loadedRow.includes('已加载')
    && /<button[^>]*disabled=""[^>]*>[\s\S]*已加载/u.test(loadedRow), loadedRow)

  rememberAnswerCard('ssr|msg:10', CARD, 'fence')
  const alreadyStoredRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:10',
    text: FENCE,
    card: CARD,
    notebook: BLOCK_NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('a row whose block is already stored says 已加载 and is disabled',
    alreadyStoredRow.includes('data-card="loaded"') && alreadyStoredRow.includes('已加载')
    && /<button[^>]*disabled=""[^>]*>[\s\S]*已加载/u.test(alreadyStoredRow), alreadyStoredRow)

  rememberAnswerCard('ssr|msg:4', CARD, 'fence')
  const noNoteRow = renderToStaticMarkup(createElement(ChatAnswerCard, {
    conversationId: 'ssr',
    messageKey: 'msg:4',
    text: FENCE,
    card: CARD,
    notebook: { cards: [] },
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('a generated card missing from the notebook is a disabled 加载卡片',
    noNoteRow.includes('data-card="no-note"') && noNoteRow.includes('加载卡片')
    && /<button[^>]*disabled=""[^>]*>[\s\S]*加载卡片/u.test(noNoteRow)
    && noNoteRow.includes('本章笔记还没有这个地址'), noNoteRow)

  const exerciseIdleRow = renderToStaticMarkup(createElement(ChatAnswerExercise, {
    conversationId: 'ssr',
    messageKey: 'msg:7',
    address: 'thm-exr-3',
    link: 'ex-1',
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('a turn that named a page offers 加载习题',
    exerciseIdleRow.includes('data-exercise="idle"') && exerciseIdleRow.includes('加载习题')
    && !/<button[^>]*disabled=""[^>]*加载习题/u.test(exerciseIdleRow), exerciseIdleRow)
  const exerciseLinkedRow = renderToStaticMarkup(createElement(ChatAnswerExercise, {
    conversationId: 'ssr',
    messageKey: 'msg:8',
    address: 'thm-exr-3',
    link: 'ex-1',
    notebook: EXERCISE_NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('an address that already links the page says 已加载 and is disabled',
    exerciseLinkedRow.includes('data-exercise="loaded"') && exerciseLinkedRow.includes('已加载')
    && /<button[^>]*disabled=""[^>]*>[\s\S]*已加载/u.test(exerciseLinkedRow), exerciseLinkedRow)
  const exerciseNoLinkRow = renderToStaticMarkup(createElement(ChatAnswerExercise, {
    conversationId: 'ssr',
    messageKey: 'msg:9',
    address: 'thm-exr-3',
    link: '',
    notebook: NOTEBOOK,
    bookId: 'book-1',
    code: 'c01',
  }))
  ok('a turn without a page renders no exercise row', exerciseNoLinkRow === '', exerciseNoLinkRow)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT CARD FAILED (${failures})`)
  process.exit(1)
}
console.log('chat card ok')
