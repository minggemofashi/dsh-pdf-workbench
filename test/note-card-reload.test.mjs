/**
 * Single-card note reload (2026-12-15).
 *
 *   node test/note-card-reload.test.mjs
 *
 * Plain Node, a temp library and a fake `llm.stream`; nothing touches the
 * repository or the network. The checks pin the whole small-call contract:
 *
 *   - the prompt carries only the target address's own source excerpt, the
 *     target card's current `guide-card` JSON and the page-collected KaTeX
 *     errors — never another card, never a non-guide block, never a chapter;
 *   - a huge source is clipped to the byte cap and still names only that card;
 *   - the model call is the current default (`agentOptions(null)`) through
 *     `llm.stream`, with high reasoning when advertised, a token budget and a
 *     wall-clock deadline;
 *   - `validateNoteCards` + the exact-address rule accept exactly one
 *     `guide-card`; one validation retry is allowed and never more;
 *   - only the target card's `guide-card` slot is replaced: its old block id and
 *     position survive, and `figure` / `qa` / `exercise` / `guide-gap` /
 *     `guide-derivation` / `walk` / `check`, other cards, card tombstones and
 *     prune records are byte-for-byte unchanged;
 *   - every failure (invalid output twice, transport error, timeout, unknown /
 *     malformed / over-long address, changed card) writes nothing;
 *   - a scan chapter's prompt uses only the target address's own page text;
 *   - the shipped note page renders the 重载 icon circle on a single-guide card,
 *     the bridge script posts `reload-card` with the card's `.katex-error` report,
 *     marks only the pressed button busy as 「重载中…」 while keeping its SVG
 *     icon, and the client gate accepts the action while cutting an over-long
 *     report; an ordinary word button without SVG keeps the old bridge path;
 *   - the new route is POST-only, same-origin, and refuses bad/over-long /
 *     unknown addresses before any model call.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 *
 * @module dsh-pdf-workbench/test/note-card-reload
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

import { chapterCacheDir, chapterTextPath } from '../src/host/chapter-text.js'
import { resolveConfig } from '../src/host/config.js'
import { renderMarkdownHtml } from '../src/host/html-render.js'
import {
  NOTE_RELOAD_GUIDE_MAX_BYTES,
  NOTE_RELOAD_KATEX_MAX_BYTES,
  NOTE_RELOAD_MAX_ATTEMPTS,
  NOTE_RELOAD_MAX_TOKENS,
  NOTE_RELOAD_OUTPUT_MAX_CHARS,
  NOTE_RELOAD_SOURCE_MAX_BYTES,
  mergeReloadedGuideBlocks,
  parseReloadOutput,
  reloadCardPrompt,
  reloadGuideSnapshot,
  reloadNoteCard,
  reloadSourceExcerpt,
  validateReloadReply,
} from '../src/host/note-card-reload.js'
import { projectNoteDocument } from '../src/host/note-projection.js'
import { createHandler } from '../src/host/routes.js'
import { hiddenBlockIds, readNotebook, writeNotebook } from '../src/host/stores/notebook.js'
import { readNotePreviewSource } from '../src/host/note-task.js'
import {
  BRIDGE_ACT_ACTIONS,
  BRIDGE_ACT_TYPE,
  isBridgePaneAct,
  readActMessage,
  registerAddressFrame,
  resetAddressFrames,
} from '../src/client/features/workspace/address-bridge.js'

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
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/** A chapter text with two theorems and one example; the markers must never
 * appear in a prompt for a different address. */
const TARGET_SOURCE = '任意集合包含自身。TARGET_SOURCE_UNIQUE'
const OTHER_SOURCE = '另一条定理的原文。OTHER_SOURCE_UNIQUE'
const CHAPTER_TEXT = [
  '## 第 1 页', '',
  '## 1.1 集合', '',
  `定理 1.1 ${TARGET_SOURCE}`, '',
  `定理 1.2 ${OTHER_SOURCE}`, '',
  '例 1 取任意集合 A，验证 A⊆A。EXAMPLE_SOURCE_UNIQUE', '',
].join('\n')

const OLD_GUIDE_TEXT = '旧 guide：$\\int_c^\\tilde{\\omega} f(x,y)\\,dy$ 缺上标分组'
const NEW_GUIDE_TEXT = '新 guide：$\\int_c^{\\tilde{\\omega}} f(x,y)\\,dy$ 已修正'
const KATEX_REPORT = "ParseError: KaTeX parse error: Got function '\\tilde' with no arguments as superscript at position 8 ｜ \\int_c^\\tilde{\\omega} f(x,y)\\,dy"

const BLANK_REVIEW = { dueAt: null, lastAt: null, intervalDays: 0, streak: 0 }

/** The target card: a hidden guide card, a figure, qa, exercise, gap, walk,
 * check and a legacy derivation; the other card has its own guide-card. */
function seedCards() {
  return [
    {
      id: 'card-thm-thm-1.1',
      address: 'thm-thm-1.1',
      kind: 'theorem',
      title: '定理 1.1',
      page: 1,
      blocks: [
        { id: 'blk-1', type: 'guide-card', intent: 'why', fields: { name: '旧名' }, text: OLD_GUIDE_TEXT, createdAt: 100, source: { sessionId: 'session-old' } },
        { id: 'blk-2', type: 'figure', title: '逻辑图', text: '![图](fig-abc.svg) FIGURE_BLOCK_SECRET', createdAt: 200 },
        { id: 'blk-3', type: 'qa', fields: { question: '为什么？', answer: 'QA_BLOCK_SECRET' }, createdAt: 300, source: { sessionId: 'session-qa' } },
        { id: 'blk-4', type: 'exercise', title: '习题一', link: '习题一', createdAt: 400 },
        { id: 'blk-5', type: 'guide-gap', text: 'GUIDE_GAP_SECRET', createdAt: 500 },
        { id: 'blk-6', type: 'walk', text: 'WALK_BLOCK_SECRET', createdAt: 600 },
        { id: 'blk-7', type: 'check', text: 'CHECK_BLOCK_SECRET', quiz: { answers: [1], submitted: true, at: 700 }, createdAt: 700 },
        { id: 'blk-8', type: 'guide-derivation', text: 'DERIVATION_SECRET', createdAt: 800 },
      ],
      // A card-level tombstone and a non-default review schedule must survive
      // the reload untouched (only the guide slot changes).
      hidden: true,
      deletedAt: 7777,
      review: { dueAt: 1234567890, lastAt: 111, intervalDays: 7, streak: 2 },
    },
    {
      id: 'card-thm-thm-1.2',
      address: 'thm-thm-1.2',
      kind: 'theorem',
      title: '定理 1.2',
      page: 1,
      blocks: [{ id: 'blk-9', type: 'guide-card', fields: { name: '另一卡' }, text: 'OTHER_CARD_SECRET', createdAt: 900 }],
      hidden: false,
      deletedAt: null,
      review: BLANK_REVIEW,
    },
  ]
}

/** Two hidden blocks on the target: the guide card (id key that must survive
 * the replacement) and a guide-gap that must stay untouched. */
const SEED_PRUNE = [
  { cardId: 'card-thm-thm-1.1', blockId: 'blk-1', at: 1001, action: 'hide' },
  { cardId: 'card-thm-thm-1.1', blockId: 'blk-5', at: 1002, action: 'hide' },
]

/** A valid model reply for thm-thm-1.1. */
const VALID_REPLY = JSON.stringify({
  address: 'thm-thm-1.1',
  blocks: [{ type: 'guide-card', intent: 'why', fields: { name: '新名' }, text: NEW_GUIDE_TEXT }],
})

/**
 * A fake `llm.stream` + `agentOptions` session service. Each `stream` call pops
 * the next reply (`string`, an `Error` to throw, `{ finishError }` or `{ hang: true }`).
 * @param {Array<string | Error | object>} replies - scripted replies.
 * @param {{ info?: object, infoError?: boolean, agentOptions?: Function }} [options] - metadata/model overrides.
 * @returns {{ services: object, calls: { stream: object[], info: object[] } }} the harness.
 */
function llmHarness(replies, options = {}) {
  const calls = { stream: [], info: [] }
  let cursor = 0
  const llm = {
    async resolveModelInfo(provider, model) {
      calls.info.push({ provider, model })
      if (options.infoError === true) throw new Error('metadata unavailable')
      return options.info ?? { reasoning: { efforts: [{ id: 'high' }, { id: 'low' }, { id: 'medium' }] } }
    },
    stream(request) {
      calls.stream.push(request)
      const reply = replies[Math.min(cursor, replies.length - 1)]
      cursor += 1
      return (async function* () {
        if (reply instanceof Error) throw reply
        if (reply !== null && typeof reply === 'object' && reply.hang === true) {
          await new Promise(() => {})
          return
        }
        if (reply !== null && typeof reply === 'object' && reply.finishError === true) {
          yield { type: 'finish', reason: { kind: 'error', failure: { message: reply.message ?? 'upstream failed' } } }
          return
        }
        const text = typeof reply === 'string' ? reply : ''
        const half = Math.ceil(text.length / 2)
        if (half > 0) yield { type: 'text-delta', text: text.slice(0, half) }
        if (text.length > half) yield { type: 'text-delta', text: text.slice(half) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      })()
    },
  }
  return {
    services: {
      llm,
      agentOptions: options.agentOptions ?? (() => ({ provider: 'fake', model: 'fake-model' })),
    },
    calls,
  }
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-note-reload-'))
const library = { id: 'test', name: '测试库', mode: 'math', libraryDir: work }
const BOOK = 'book1'
const CODE = 'c01'

/** Write the chapter text and the notebook fixture for one check. */
async function seed(cards = seedCards(), prune = SEED_PRUNE) {
  const textPath = chapterTextPath(work, BOOK, CODE)
  await mkdir(dirname(textPath), { recursive: true })
  await writeFile(textPath, CHAPTER_TEXT, 'utf8')
  return writeNotebook(library, BOOK, CODE, {
    format: 1,
    version: 1,
    book: BOOK,
    code: CODE,
    updatedAt: 1,
    cards,
    prune,
  })
}

/** Read the raw notebook file (to prove a failed reload wrote nothing). */
async function notebookBytes() {
  return readFile(join(work, '.pdfdesk', 'notebook', BOOK, `${CODE}.json`), 'utf8')
}

try {
  /* --------------------------------------------------- pure prompt shape -- */
  {
    const prompt = reloadCardPrompt({
      address: 'thm-cor-4',
      title: '推论 4 非负反常积分换序',
      page: 20,
      guideBlocks: [
        { id: 'blk-38', type: 'guide-card', fields: { name: '换序' }, text: '旧公式 $\\int_c^\\tilde{\\omega}$', createdAt: 1 },
        { id: 'blk-39', type: 'figure', title: '图', text: '![图](x.svg)' },
      ],
      sourceText: '推论 4 的原文 STATEMENT_ONLY',
      sourceKind: 'source',
      katexErrors: KATEX_REPORT,
    })
    ok('the prompt names the one address, its source sentence, its current guide text and the KaTeX report',
      prompt.includes('thm-cor-4') && prompt.includes('STATEMENT_ONLY')
      && prompt.includes('旧公式') && prompt.includes('ParseError: KaTeX parse error')
      && prompt.includes('【当前这张卡要替换的 guide 内容'), prompt.slice(0, 500))
    ok('the prompt carries no block id, no other block type and no Host provenance',
      !prompt.includes('blk-38') && !prompt.includes('blk-39') && !prompt.includes('x.svg')
      && !prompt.includes('"figure"') && !prompt.includes('![图]'), prompt)
    ok('the prompt asks for one address-only guide-card replacement with minimal edits',
      prompt.includes('只输出一个 guide-card 块') && prompt.includes('只写这一张卡')
      && prompt.includes('不要输出 qa、figure、exercise、guide-gap、guide-derivation')
      && prompt.includes('\\int_c^{\\tilde{\\omega}}'), prompt)
    ok('the prompt bans mid-sentence $$ and keeps the original a)/b) lines separate when rewriting',
      prompt.includes('最小必要修改')
      && prompt.includes('句内短式只用单个 $…$')
      && prompt.includes('$$…$$ 前后必须是换行、独占一行，绝不能夹在句子中间')
      && prompt.includes('不得输出裸 $ 或未配对的 $$')
      && prompt.includes('原卡已有的 a)/b)/c)、(i)(ii)(iii)、1) 2) 3)、（a）（b）等并列条件/步骤必须保留原有分段')
      && prompt.includes('重写时不要把并列条件压成一行或一句')
      && prompt.includes('**如果**、**则** 等引导词也各自独立成行')
      && prompt.includes('反例：`平移算子：$$T_{t_0}$$ 如果…`')
      && prompt.includes('正例：句内写 `平移算子 $T_{t_0}$ 满足…`'),
      prompt.slice(0, 800))
    ok('the reload prompt no longer asks for plain Unicode or bans LaTeX',
      !prompt.includes('纯 Unicode') && !prompt.includes('不要写 LaTeX')
      && !prompt.includes('禁 LaTeX') && !prompt.includes('不用 LaTeX'), prompt.slice(0, 800))
  }
  {
    const examplePrompt = reloadCardPrompt({
      address: 'thm-ex-1', title: '例 1', page: 1, example: true,
      guideBlocks: [{ type: 'guide-card', fields: { name: '旧例', example: '旧解释' } }],
      sourceText: '例 1 原文', sourceKind: 'source',
    })
    ok('an example card is asked for fields.name + fields.example, not text',
      examplePrompt.includes('这是「例」卡') && examplePrompt.includes('fields.example')
      && examplePrompt.includes('不要写 text'), examplePrompt.slice(0, 400))
    const theoremPrompt = reloadCardPrompt({
      address: 'thm-thm-1.1', title: '定理 1.1', page: 1,
      guideBlocks: [{ type: 'guide-card', fields: { name: '旧名' }, text: '旧文' }],
      sourceText: '定理原文', sourceKind: 'source',
    })
    ok('a theorem card is asked for fields.name + text',
      theoremPrompt.includes('与 text（按书上原文整理') && !theoremPrompt.includes('这是「例」卡'), theoremPrompt.slice(0, 400))
  }

  /* ----------------------------------------------- source excerpt / caps -- */
  {
    const huge = `${'原文'.repeat(4000)}TAIL_NEVER_SENT`
    const excerpt = reloadSourceExcerpt({ page: 1, record: { kind: 'thm', statement: huge } }, null)
    ok('a huge source statement is clipped to the byte cap and its tail is not in the excerpt',
      excerpt.kind === 'source' && excerpt.truncated === true
      && Buffer.byteLength(excerpt.text, 'utf8') <= NOTE_RELOAD_SOURCE_MAX_BYTES
      && !excerpt.text.includes('TAIL_NEVER_SENT'), excerpt.text.length)
    const prompt = reloadCardPrompt({
      address: 'thm-thm-1.1', title: '定理 1.1', page: 1,
      guideBlocks: [{ type: 'guide-card', fields: { name: '名' }, text: '当前文本' }],
      sourceText: excerpt.text, sourceKind: excerpt.kind, sourceTruncated: excerpt.truncated,
    })
    ok('the clipped prompt stays bounded and says the source was truncated',
      Buffer.byteLength(prompt, 'utf8') < 16000 && prompt.includes('原文太长')
      && !prompt.includes('TAIL_NEVER_SENT'), Buffer.byteLength(prompt, 'utf8'))
    const proof = reloadSourceExcerpt({ page: 2, record: { steps: [{ n: 1, text: '第一步体' }, { n: 2, text: '第二步体' }] } }, null)
    ok('a proof address excerpts its own steps, not a chapter text',
      proof.text.includes('步骤 1：第一步体') && proof.text.includes('步骤 2：第二步体'), proof.text)
    const scanChosen = {
      scan: true,
      text: '## 第 1 页\n\nPAGE_ONE_ONLY\n\n## 第 2 页\n\nPAGE_TWO_ONLY\n',
    }
    const pageOne = reloadSourceExcerpt({ page: 1, record: { statement: 'IGNORED' } }, scanChosen)
    const pageTwo = reloadSourceExcerpt({ page: 2, record: { statement: 'IGNORED' } }, scanChosen)
    ok('a scan chapter excerpts only the address’s own page, excluding other pages',
      pageOne.kind === 'scan-page' && pageOne.text.includes('PAGE_ONE_ONLY') && !pageOne.text.includes('PAGE_TWO_ONLY')
      && pageTwo.kind === 'scan-page' && pageTwo.text.includes('PAGE_TWO_ONLY') && !pageTwo.text.includes('PAGE_ONE_ONLY'),
      { pageOne, pageTwo })
  }

  /* -------------------------------------------------- parser / validator -- */
  {
    const plain = parseReloadOutput(VALID_REPLY)
    ok('a bare JSON object parses', plain.ok === true && plain.value.address === 'thm-thm-1.1', plain)
    const fenced = parseReloadOutput('说明\n```json\n' + VALID_REPLY + '\n```\n')
    ok('a fenced JSON object parses', fenced.ok === true && fenced.value.address === 'thm-thm-1.1', fenced)
    const pretty = parseReloadOutput(JSON.stringify({ address: 'thm-thm-1.1', blocks: [{ type: 'guide-card', text: 'x' }] }, null, 2))
    ok('a pretty-printed JSON object parses', pretty.ok === true && pretty.value.address === 'thm-thm-1.1', pretty)
    ok('non-JSON prose and a non-object JSON value are refused',
      parseReloadOutput('the model said no').ok === false && parseReloadOutput('[1,2]').ok === false
      && parseReloadOutput('').ok === false)
  }
  {
    const source = {
      sections: [{ id: 's-1.1', number: '1.1', title: '集合', page: 1 }],
      theorems: [{ id: 'thm-thm-1.1', kind: 'thm', number: '1.1', title: '定理 1.1', page: 1, statement: '原文' }],
      proofs: [], figures: [], tables: [],
    }
    const good = validateReloadReply(JSON.parse(VALID_REPLY), 'thm-thm-1.1', source)
    ok('a valid reply becomes one validated guide-card block',
      good.ok === true && good.blocks.length === 1 && good.blocks[0].type === 'guide-card', good)
    const mismatch = validateReloadReply({ address: 'thm-thm-1.2', blocks: [{ type: 'guide-card', text: 'x' }] }, 'thm-thm-1.1', source)
    ok('a reply for another address is refused before validation', mismatch.ok === false && mismatch.message.includes('不能写其它地址'), mismatch)
    const qa = validateReloadReply({ address: 'thm-thm-1.1', blocks: [{ type: 'qa', text: 'x' }] }, 'thm-thm-1.1', source)
    ok('a qa block is refused (only guide-card may come back)', qa.ok === false && qa.message.includes('guide-card'), qa)
    const figure = validateReloadReply({ address: 'thm-thm-1.1', blocks: [{ type: 'figure', title: '图', text: '![图](x.svg)' }] }, 'thm-thm-1.1', source)
    ok('a figure block is refused and cannot overwrite an illustration', figure.ok === false, figure)
    const two = validateReloadReply({
      address: 'thm-thm-1.1',
      blocks: [{ type: 'guide-card', text: 'a' }, { type: 'guide-card', text: 'b' }],
    }, 'thm-thm-1.1', source)
    ok('two guide-card blocks are refused (one block, one slot)', two.ok === false && two.message.includes('只允许输出一个 guide-card 块'), two)
    const extra = validateReloadReply({
      address: 'thm-thm-1.1',
      blocks: [{ type: 'guide-card', text: 'a' }, { type: 'qa', text: 'b' }],
    }, 'thm-thm-1.1', source)
    ok('a guide-card with an extra block is refused', extra.ok === false, extra)
    const unknown = validateReloadReply({ address: '', blocks: [{ type: 'guide-card', text: 'a' }] }, 'thm-thm-9.9', source)
    ok('an address absent from the source fails validateNoteCards', unknown.ok === false, unknown)
    const empty = validateReloadReply({ address: 'thm-thm-1.1', blocks: [{ type: 'guide-card', fields: { name: '只有名' } }] }, 'thm-thm-1.1', source)
    ok('a name-only guide-card is refused as empty', empty.ok === false, empty)
  }
  {
    const oldBlocks = [
      { id: 'blk-3', type: 'qa', text: 'qa' },
      { id: 'blk-4', type: 'guide-card', text: 'old' },
      { id: 'blk-5', type: 'figure', title: '图', text: '![图](x.svg)' },
      { id: 'blk-6', type: 'guide-card', text: 'extra old' },
    ]
    const merged = mergeReloadedGuideBlocks(oldBlocks, [{ type: 'guide-card', text: 'new' }], 5000)
    ok('the merge keeps the first guide slot id and position, drops extra old guide-cards and keeps qa/figure',
      Array.isArray(merged) && merged.length === 3
      && JSON.stringify(merged.map(item => item.id)) === JSON.stringify(['blk-3', 'blk-4', 'blk-5'])
      && merged[1].text === 'new' && merged[1].createdAt === 5000
      && merged[0] === oldBlocks[0] && merged[2] === oldBlocks[2], merged)
    ok('the merge refuses a card with no guide-card slot and ignores non-guide input',
      mergeReloadedGuideBlocks([{ id: 'blk-1', type: 'qa', text: 'x' }], [{ type: 'guide-card', text: 'new' }], 1) === null
      && mergeReloadedGuideBlocks(oldBlocks, [{ type: 'qa', text: 'new' }], 1) === null)
    const snapshot = reloadGuideSnapshot([
      { id: 'blk-1', type: 'guide-card', intent: 'why', fields: { name: '名' }, text: '文', createdAt: 1, source: { sessionId: 's' } },
      { id: 'blk-2', type: 'figure', title: '图', text: '![图](x.svg)' },
      { id: 'blk-3', type: 'qa', text: '问' },
    ])
    ok('the guide snapshot feeds the prompt only type/intent/text/fields, never ids, provenance or other blocks',
      JSON.stringify(snapshot) === JSON.stringify([{ type: 'guide-card', intent: 'why', text: '文', fields: { name: '名' } }]), snapshot)
  }

  /* --------------------------------------------- successful single reload -- */
  {
    await seed()
    const beforeRaw = await notebookBytes()
    const before = await readNotebook(library, BOOK, CODE)
    const harness = llmHarness([VALID_REPLY])
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1',
      katexErrors: KATEX_REPORT, services: harness.services, timeoutMs: 5000,
    })
    ok('a valid reply reloads the target card once and keeps blk-1',
      result.ok === true && result.address === 'thm-thm-1.1' && result.blockId === 'blk-1' && result.attempts === 1, result)
    ok('one stream call and one model-info lookup happen', harness.calls.stream.length === 1 && harness.calls.info.length === 1,
      { streams: harness.calls.stream.length, infos: harness.calls.info.length })
    const request = harness.calls.stream[0]
    ok('the model call uses the current default, high reasoning, a temperature, a token budget and a routing id',
      request.provider === 'fake' && request.model === 'fake-model' && request.reasoningEffort === 'high'
      && request.temperature === 0.2 && request.maxTokens === NOTE_RELOAD_MAX_TOKENS
      && typeof request.sessionId === 'string' && request.sessionId.startsWith('session-note-reload-')
      && Array.isArray(request.messages) && request.messages.length === 1
      && request.messages[0].role === 'user' && request.messages[0].content[0].type === 'text',
      request)
    const prompt = request.messages[0].content[0].text
    ok('the prompt includes the target address/source/old guide and the page-collected KaTeX report',
      prompt.includes('thm-thm-1.1') && prompt.includes('TARGET_SOURCE_UNIQUE')
      && prompt.includes('旧 guide：') && prompt.includes('缺上标分组')
      && prompt.includes('ParseError: KaTeX parse error')
      && prompt.includes('【本页渲染当前卡片时的 KaTeX 报错'), prompt.slice(0, 600))
    ok('the prompt excludes the other card, the other source, the example source and every non-guide block',
      !prompt.includes('OTHER_CARD_SECRET') && !prompt.includes('OTHER_SOURCE_UNIQUE')
      && !prompt.includes('EXAMPLE_SOURCE_UNIQUE') && !prompt.includes('FIGURE_BLOCK_SECRET')
      && !prompt.includes('QA_BLOCK_SECRET') && !prompt.includes('习题一') && !prompt.includes('GUIDE_GAP_SECRET')
      && !prompt.includes('WALK_BLOCK_SECRET') && !prompt.includes('CHECK_BLOCK_SECRET')
      && !prompt.includes('DERIVATION_SECRET') && !prompt.includes('blk-1') && !prompt.includes('blk-9'), prompt)

    const after = await readNotebook(library, BOOK, CODE)
    const targetBefore = before.cards.find(card => card.address === 'thm-thm-1.1')
    const targetAfter = after.cards.find(card => card.address === 'thm-thm-1.1')
    const otherBefore = before.cards.find(card => card.address === 'thm-thm-1.2')
    const otherAfter = after.cards.find(card => card.address === 'thm-thm-1.2')
    const guideAfter = targetAfter.blocks[0]
    ok('the target guide-card is replaced in place with the validated content and keeps its id/intent',
      guideAfter.id === 'blk-1' && guideAfter.type === 'guide-card' && guideAfter.intent === 'why'
      && guideAfter.fields?.name === '新名' && guideAfter.text === NEW_GUIDE_TEXT
      && guideAfter.createdAt > 100 && guideAfter.source === undefined, guideAfter)
    same('every non-guide block of the target card is untouched (ids, order, fields, quiz, provenance)',
      targetAfter.blocks.slice(1), targetBefore.blocks.slice(1))
    same('the target card keeps its hidden/deletedAt/review state',
      [targetAfter.hidden, targetAfter.deletedAt, targetAfter.review],
      [targetBefore.hidden, targetBefore.deletedAt, targetBefore.review])
    same('the other card is untouched, guide and all', otherAfter, otherBefore)
    same('the prune records (hidden block ids) are untouched',
      after.prune, before.prune)
    ok('the hidden guide block id and the hidden guide-gap stay hidden after the reload',
      hiddenBlockIds(after, 'thm-thm-1.1').has('blk-1') && hiddenBlockIds(after, 'thm-thm-1.1').has('blk-5'),
      [...hiddenBlockIds(after, 'thm-thm-1.1')])
    ok('the notebook write moved updatedAt and changed on disk',
      after.updatedAt > before.updatedAt && (await notebookBytes()) !== beforeRaw
      && (await notebookBytes()).includes('新 guide'), after.updatedAt)
    ok('the response did not include another card and the write is one flat notebook', after.cards.length === 2 && after.format === 1, after.format)
  }

  /* -------------------------------------------- retry, then success once -- */
  {
    await seed()
    const invalid = JSON.stringify({ address: 'thm-thm-1.1', blocks: [{ type: 'qa', text: '不能写答疑块' }] })
    const harness = llmHarness([invalid, VALID_REPLY])
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: harness.services, timeoutMs: 5000,
    })
    ok('an invalid first reply gets exactly one validation retry and then succeeds',
      result.ok === true && result.attempts === 2 && harness.calls.stream.length === 2, result)
    const first = harness.calls.stream[0].messages[0].content[0].text
    const second = harness.calls.stream[1].messages[0].content[0].text
    ok('the retry prompt is the same bounded context plus the validation problem, never the rejected card',
      second.startsWith(first) && second.includes('上一次输出未通过校验')
      && second.includes('只允许输出一个 guide-card 块')
      && !second.includes('不能写答疑块') && !second.includes('OTHER_CARD_SECRET'), second.slice(-500))
  }

  /* -------------------------------------- huge source stays card-minimal -- */
  {
    await seed()
    const hugeText = [
      '## 第 1 页', '',
      '## 1.1 集合', '',
      `定理 1.1 ${'目标原文'.repeat(1200)}TARGET_TAIL_MARKER`, '',
      `定理 1.2 ${'其他原文'.repeat(1200)}OTHER_HUGE_TAIL`, '',
    ].join('\n')
    await writeFile(chapterTextPath(work, BOOK, CODE), hugeText, 'utf8')
    const harness = llmHarness([VALID_REPLY])
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: harness.services, timeoutMs: 5000,
    })
    const prompt = harness.calls.stream[0]?.messages[0].content[0].text ?? ''
    ok('with a multi-thousand-character chapter only the target address’s clipped excerpt enters the prompt',
      result.ok === true && prompt.includes('目标原文') && prompt.includes('原文太长')
      && Buffer.byteLength(prompt, 'utf8') < NOTE_RELOAD_SOURCE_MAX_BYTES + 8000,
      { result, bytes: Buffer.byteLength(prompt, 'utf8'), prompt: prompt.slice(0, 300) })
    ok('the huge prompt has no other theorem, no tail past the cap and no other card',
      !prompt.includes('其他原文') && !prompt.includes('OTHER_HUGE_TAIL')
      && !prompt.includes('TARGET_TAIL_MARKER') && !prompt.includes('OTHER_CARD_SECRET')
      && !prompt.includes('FIGURE_BLOCK_SECRET'), prompt.slice(0, 800))
    await seed()
  }

  /* ------------------------------------------- bounded katex and output -- */
  {
    await seed()
    const harness = llmHarness([VALID_REPLY])
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1',
      katexErrors: 'K'.repeat(NOTE_RELOAD_KATEX_MAX_BYTES + 500), services: harness.services, timeoutMs: 5000,
    })
    const prompt = harness.calls.stream[0]?.messages[0].content[0].text ?? ''
    ok('an over-long page KaTeX report is cut to the 2000-byte budget before the prompt',
      result.ok === true && prompt.includes('K'.repeat(NOTE_RELOAD_KATEX_MAX_BYTES))
      && !prompt.includes('K'.repeat(NOTE_RELOAD_KATEX_MAX_BYTES + 1)), prompt.length)
  }
  {
    await seed()
    const before = await notebookBytes()
    const runaway = JSON.stringify({ address: 'thm-thm-1.1', blocks: [{ type: 'guide-card', text: `${'x'.repeat(NOTE_RELOAD_OUTPUT_MAX_CHARS + 10)}` }] })
    const harness = llmHarness([runaway])
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: harness.services, timeoutMs: 5000,
    })
    ok('a runaway model reply past the output ceiling is a 502 and writes nothing',
      result.ok === false && result.status === 502 && harness.calls.stream.length === 1
      && (await notebookBytes()) === before, result)
  }

  /* ------------------------------------------------- failure writes nothing -- */
  {
    await seed()
    const before = await notebookBytes()
    const qa = JSON.stringify({ address: 'thm-thm-1.1', blocks: [{ type: 'qa', text: '拒绝' }] })
    const other = JSON.stringify({ address: 'thm-thm-1.2', blocks: [{ type: 'guide-card', text: 'OTHER_CARD_SECRET' }] })
    const harness = llmHarness([qa, other])
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: harness.services, timeoutMs: 5000,
    })
    ok('two invalid replies fail with 422 bad-card after exactly two calls',
      result.ok === false && result.status === 422 && result.code === 'bad-card'
      && harness.calls.stream.length === NOTE_RELOAD_MAX_ATTEMPTS, result)
    ok('a failed reload writes nothing to the notebook file', (await notebookBytes()) === before)
    const notJson = llmHarness(['not json at all', 'still not json'])
    const second = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: notJson.services, timeoutMs: 5000,
    })
    ok('unparseable model text fails cleanly and leaves the notebook byte-identical',
      second.ok === false && second.status === 422 && (await notebookBytes()) === before
      && notJson.calls.stream.length === 2, second)
  }
  {
    await seed()
    const before = await notebookBytes()
    const transport = llmHarness([new Error('socket closed')])
    const failed = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: transport.services, timeoutMs: 5000,
    })
    ok('a transport error is reported once (not retried) and writes nothing',
      failed.ok === false && failed.status === 502 && transport.calls.stream.length === 1
      && String(failed.message).includes('socket closed') && (await notebookBytes()) === before, failed)
    const finish = llmHarness([{ finishError: true, message: 'provider said no' }])
    const finishFailed = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: finish.services, timeoutMs: 5000,
    })
    ok('a failed finish chunk is a 502 and writes nothing',
      finishFailed.ok === false && finishFailed.status === 502 && finish.calls.stream.length === 1
      && (await notebookBytes()) === before, finishFailed)
    const hanging = llmHarness([{ hang: true }])
    const started = Date.now()
    const timedOut = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: hanging.services, timeoutMs: 40,
    })
    ok('a hung stream hits the wall-clock deadline and writes nothing',
      timedOut.ok === false && timedOut.status === 504 && timedOut.code === 'reload-timeout'
      && Date.now() - started < 2000 && (await notebookBytes()) === before, timedOut)
  }
  {
    // A concurrent edit (the guide content changes while the model is running)
    // must refuse the write instead of overwriting the newer card.
    await seed()
    let editApplied = false
    const harness = llmHarness([VALID_REPLY])
    const originalStream = harness.services.llm.stream.bind(harness.services.llm)
    harness.services.llm.stream = request => {
      const stream = originalStream(request)
      return (async function* () {
        for await (const chunk of stream) yield chunk
        if (!editApplied) {
          editApplied = true
          const latest = await readNotebook(library, BOOK, CODE)
          const card = latest.cards.find(item => item.address === 'thm-thm-1.1')
          card.blocks[0] = { ...card.blocks[0], text: 'ANOTHER_TAB_CHANGED_IT' }
          await writeNotebook(library, BOOK, CODE, latest)
        }
      })()
    }
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: harness.services, timeoutMs: 5000,
    })
    const after = await readNotebook(library, BOOK, CODE)
    const guide = after.cards.find(item => item.address === 'thm-thm-1.1').blocks[0]
    ok('a guide edit made during the model call wins: the stale reply is refused with 409 card-changed',
      result.ok === false && result.status === 409 && result.code === 'card-changed'
      && guide.text === 'ANOTHER_TAB_CHANGED_IT', { result, guide })
  }

  /* ------------------------------------ malformed / unauthorized addresses -- */
  {
    await seed()
    const before = await notebookBytes()
    const harness = llmHarness([VALID_REPLY])
    const hugeAddress = `${'a'.repeat(20000)}!`
    const started = Date.now()
    const long = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: hugeAddress, services: harness.services, timeoutMs: 5000,
    })
    const elapsed = Date.now() - started
    ok('a 20k-character address is refused before any model call and without regex backtracking',
      long.ok === false && long.status === 400 && long.code === 'bad-address'
      && harness.calls.stream.length === 0 && elapsed < 1000, { long, elapsed })
    const evil = 'thm-' + 'a'.repeat(4000) + '!'
    const evilResult = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: evil, services: harness.services, timeoutMs: 5000,
    })
    ok('a long malformed address is also refused before the model', evilResult.ok === false && evilResult.status === 400
      && harness.calls.stream.length === 0)
    const unknown = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-9.9', services: harness.services, timeoutMs: 5000,
    })
    ok('a syntactically valid address absent from the chapter source is refused with 404 unknown-address',
      unknown.ok === false && unknown.status === 404 && unknown.code === 'unknown-address'
      && harness.calls.stream.length === 0, unknown)
    const noCard = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-ex-1', services: harness.services, timeoutMs: 5000,
    })
    ok('a source address with no card in the notebook is 404 no-card, with no model call',
      noCard.ok === false && noCard.status === 404 && noCard.code === 'no-card'
      && harness.calls.stream.length === 0, noCard)
    ok('address refusals write nothing', (await notebookBytes()) === before)
  }
  {
    await seed([{
      id: 'card-thm-thm-1.1', address: 'thm-thm-1.1', kind: 'theorem',
      blocks: [{ id: 'blk-1', type: 'qa', fields: { question: '为什么？', answer: '因为' } }],
      hidden: false, deletedAt: null, review: BLANK_REVIEW,
    }])
    const before = await notebookBytes()
    const harness = llmHarness([VALID_REPLY])
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: harness.services, timeoutMs: 5000,
    })
    ok('a card with no guide-card cannot be reloaded (409 no-guide) and no model is called',
      result.ok === false && result.status === 409 && result.code === 'no-guide'
      && harness.calls.stream.length === 0 && (await notebookBytes()) === before, result)
  }
  {
    await seed([
      {
        id: 'card-thm-thm-1.1', address: 'thm-thm-1.1', kind: 'theorem',
        blocks: [{ id: 'blk-1', type: 'guide-card', fields: { name: '名' }, text: '长'.repeat(5000) }],
        hidden: false, deletedAt: null, review: BLANK_REVIEW,
      },
    ])
    const before = await notebookBytes()
    const harness = llmHarness([VALID_REPLY])
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: harness.services, timeoutMs: 5000,
    })
    ok('a guide block over the prompt cap is refused (413 too-large) before the model',
      result.ok === false && result.status === 413 && result.code === 'too-large'
      && harness.calls.stream.length === 0 && (await notebookBytes()) === before, result)
    ok('the 413 guide cap is the documented bounded one', Buffer.byteLength('长'.repeat(5000), 'utf8') > NOTE_RELOAD_GUIDE_MAX_BYTES)
  }
  {
    // A model without reasoning metadata still gets the plain default route;
    // a failing metadata lookup must not turn a working model into a refusal.
    await seed()
    const noInfo = llmHarness([VALID_REPLY], { info: { reasoning: { efforts: [{ id: 'low' }, { id: 'max' }] } } })
    const first = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: noInfo.services, timeoutMs: 5000,
    })
    ok('a model that does not advertise high gets no reasoningEffort field',
      first.ok === true && noInfo.calls.stream[0].reasoningEffort === undefined, noInfo.calls.stream[0])
    const failedInfo = llmHarness([VALID_REPLY], { infoError: true })
    const second = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: failedInfo.services, timeoutMs: 5000,
    })
    ok('a failed model-info lookup keeps the plain default selection', second.ok === true
      && failedInfo.calls.stream[0].reasoningEffort === undefined)
    const noDefault = llmHarness([VALID_REPLY], { agentOptions: () => null })
    const third = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: noDefault.services, timeoutMs: 5000,
    })
    ok('no default model is a 503 no-model before any stream call',
      third.ok === false && third.status === 503 && third.code === 'no-model' && noDefault.calls.stream.length === 0, third)
    const noLlm = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-thm-1.1', services: { agentOptions: () => ({ provider: 'p', model: 'm' }) }, timeoutMs: 5000,
    })
    ok('a missing llm service is a 503 no-model', noLlm.ok === false && noLlm.status === 503 && noLlm.code === 'no-model', noLlm)
  }

  /* ------------------------------------------------------- example card -- */
  {
    const cards = [
      {
        id: 'card-thm-ex-1', address: 'thm-ex-1', kind: 'example', title: '例 1',
        blocks: [
          { id: 'blk-1', type: 'guide-card', fields: { name: '旧例', example: '旧解释' } },
          { id: 'blk-2', type: 'qa', fields: { question: '问？', answer: '答' } },
        ],
        hidden: false, deletedAt: null, review: BLANK_REVIEW,
      },
    ]
    await seed(cards, [])
    const reply = JSON.stringify({ address: 'thm-ex-1', blocks: [{ type: 'guide-card', fields: { name: '新例', example: '新解释' } }] })
    const harness = llmHarness([reply])
    const result = await reloadNoteCard({
      library, book: BOOK, code: CODE, address: 'thm-ex-1', services: harness.services, timeoutMs: 5000,
    })
    const prompt = harness.calls.stream[0]?.messages[0].content[0].text ?? ''
    ok('an example card reloads with fields.name + fields.example and keeps its qa block',
      result.ok === true && prompt.includes('这是「例」卡') && prompt.includes('EXAMPLE_SOURCE_UNIQUE')
      && prompt.includes('旧解释'), { result, prompt: prompt.slice(0, 300) })
    const after = await readNotebook(library, BOOK, CODE)
    ok('the example guide keeps blk-1 and the qa block stays',
      after.cards[0].blocks.length === 2 && after.cards[0].blocks[0].id === 'blk-1'
      && after.cards[0].blocks[0].fields?.example === '新解释'
      && after.cards[0].blocks[1].id === 'blk-2' && after.cards[0].blocks[1].fields?.answer === '答', after.cards[0].blocks)
  }

  /* -------------------------------------------------------- scan chapter -- */
  {
    const SCAN_CODE = 'c02'
    const nativePath = chapterTextPath(work, BOOK, SCAN_CODE)
    await mkdir(dirname(nativePath), { recursive: true })
    await writeFile(nativePath, '## 第 1 页\n\n（本页无文本，可能是扫描页）\n', 'utf8')
    const dir = chapterCacheDir(work, BOOK, SCAN_CODE)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'ocr.md'), [
      '## 第 1 页', '',
      '定理 1.1 扫描第一页原文 SCAN_PAGE_ONE', '',
      '## 第 2 页', '',
      '定理 1.2 扫描第二页原文 SCAN_PAGE_TWO', '',
    ].join('\n'), 'utf8')
    await writeFile(join(dir, 'ocr.json'), JSON.stringify({
      version: 1, quality: { text: 'ocr', coverage: 1, needsReview: [] }, pages: [],
    }), 'utf8')
    await writeNotebook(library, BOOK, SCAN_CODE, {
      format: 1, version: 1, book: BOOK, code: SCAN_CODE, updatedAt: 1, prune: [],
      cards: [{
        id: 'card-thm-thm-1.1', address: 'thm-thm-1.1', kind: 'theorem',
        blocks: [{ id: 'blk-1', type: 'guide-card', fields: { name: '扫描' }, text: '旧扫描 guide' }],
        hidden: false, deletedAt: null, review: BLANK_REVIEW,
      }],
    })
    const prepared = await readNotePreviewSource({ library, book: BOOK, code: SCAN_CODE })
    ok('the scan fixture is a scan chapter with page text', prepared.ok === true && prepared.chosen.scan === true, prepared.ok ? prepared.chosen.scan : prepared)
    const reply = JSON.stringify({ address: 'thm-thm-1.1', blocks: [{ type: 'guide-card', fields: { name: '扫描' }, text: '新扫描 guide' }] })
    const harness = llmHarness([reply])
    const result = await reloadNoteCard({
      library, book: BOOK, code: SCAN_CODE, address: 'thm-thm-1.1', services: harness.services, timeoutMs: 5000,
    })
    const prompt = harness.calls.stream[0]?.messages[0].content[0].text ?? ''
    ok('a scan chapter reload succeeds using only that address’s own page text',
      result.ok === true && prompt.includes('SCAN_PAGE_ONE') && prompt.includes('第 1 页的页面文本')
      && !prompt.includes('SCAN_PAGE_TWO') && !prompt.includes('定理 1.2'), { result, prompt: prompt.slice(0, 500) })
    const scanAfter = await readNotebook(library, BOOK, SCAN_CODE)
    ok('the scan card keeps blk-1 with the replacement', scanAfter.cards[0].blocks[0].id === 'blk-1'
      && scanAfter.cards[0].blocks[0].text === '新扫描 guide', scanAfter.cards[0].blocks)
  }

  /* -------------------------------------- shipped button + bridge script -- */
  {
    // The earlier checks left the scan fixture in c02; c01 still has the
    // example card, so rebuild a dedicated text + notebook for the page test.
    await seed()
    const pageSource = await readNotePreviewSource({ library, book: BOOK, code: CODE })
    ok('the page fixture resolves a chapter source', pageSource.ok === true, pageSource.ok ? undefined : pageSource)
    const pageNotebook = {
      format: 1, version: 1, book: BOOK, code: CODE, updatedAt: 1, prune: [],
      cards: [
        {
          id: 'card-thm-thm-1.1', address: 'thm-thm-1.1', kind: 'theorem', title: '定理 1.1', page: 1,
          blocks: [
            { id: 'blk-1', type: 'guide-card', fields: { name: '换序' }, text: `旧 guide 内容 $\\int_c^\\tilde{\\omega} f(x,y)\\,dy$` },
            { id: 'blk-2', type: 'figure', title: '逻辑图', text: '![图](fig-test.svg)' },
            { id: 'blk-3', type: 'qa', fields: { question: '为什么？', answer: '因为。' } },
          ],
          hidden: false, deletedAt: null, review: BLANK_REVIEW,
        },
        {
          id: 'card-thm-thm-1.2', address: 'thm-thm-1.2', kind: 'theorem', title: '定理 1.2', page: 1,
          blocks: [{ id: 'blk-4', type: 'qa', fields: { question: '另一卡问？', answer: '另一卡答' } }],
          hidden: false, deletedAt: null, review: BLANK_REVIEW,
        },
      ],
    }
    await writeNotebook(library, BOOK, CODE, pageNotebook)
    const projected = projectNoteDocument(pageNotebook, pageSource.source, { view: 'full', exercises: [] })
    const html = await renderMarkdownHtml(projected.markdown, {
      title: '笔记', callouts: projected.callouts, tocEntries: projected.toc, bridge: true, note: true,
    })
    const reloadButtons = html.match(/data-pdfdesk-action="reload-card"/gu) ?? []
    ok('the note page renders exactly one 重载 button: only the target card has a single guide-card block',
      reloadButtons.length === 1 && html.includes('data-pdfdesk-action="reload-card" data-pdfdesk-address="thm-thm-1.1"'),
      reloadButtons.length)
    const reloadTitle = '重载这张卡（只重生成这一卡的导读内容，不重跑整节）'
    const RELOAD_ICON = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
      + ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
      + '<path d="M20 12a8 8 0 1 1-3.4-6.6"/><path d="M20 4v5h-5"/></svg>'
    ok('without JS the 重载 button is a 22px icon circle: classes, data, title/aria-label and the ring SVG',
      html.includes('<button type="button" class="pdfdesk-act pdfdesk-act-reload" data-pdfdesk-action="reload-card" data-pdfdesk-address="thm-thm-1.1" title="' + reloadTitle + '" aria-label="' + reloadTitle + '">' + RELOAD_ICON + '</button>')
      && !html.includes('>重载</button>'),
      html.slice(html.indexOf('pdfdesk-act-reload') - 120, html.indexOf('pdfdesk-act-reload') + 520))
    ok('the page rendered the bad formula as a KaTeX error node', html.includes('class="katex-error"'))
    ok('the figure and qa callouts and the qa-only card carry no 重载 button',
      (html.match(/class="pdfdesk-act pdfdesk-act-reload"/gu) ?? []).length === 1)
    const printMode = await renderMarkdownHtml(projected.markdown, { title: '打印', callouts: projected.callouts, tocEntries: projected.toc })
    ok('a page without the bridge (print) renders no 重载 button', !printMode.includes('reload-card'))
    const noBlock = await renderMarkdownHtml('> [!定理] 定理 1.1\n> 正文', {
      title: 't', bridge: true, callouts: [{ address: 'thm-thm-1.1', anchorId: true, block: '', hidden: false, link: '' }],
    })
    ok('a guide row without a single block id (no guide-card / several merged) gets no 重载 button',
      noBlock.includes('data-pdfdesk-action="walk"') && !noBlock.includes('data-pdfdesk-action="reload-card"'))
    const withBlock = await renderMarkdownHtml('> [!定理] 定理 1.1\n> 正文', {
      title: 't', bridge: true, callouts: [{ address: 'thm-thm-1.1', anchorId: true, block: 'blk-1', hidden: false, link: '' }],
    })
    ok('a guide row built from exactly one guide-card gets the 重载 icon circle after the two circles',
      withBlock.indexOf('data-pdfdesk-action="reload-card"') > withBlock.indexOf('data-pdfdesk-action="check"')
      && withBlock.includes('aria-label="' + reloadTitle + '">' + RELOAD_ICON + '</button>'),
      withBlock.slice(withBlock.indexOf('pdfdesk-act-group'), withBlock.indexOf('pdfdesk-act-group') + 900))

    const match = /<button([^>]*data-pdfdesk-action="reload-card"[^>]*)>([\s\S]*?)<\/button>/u.exec(html)
    const attrs = {}
    for (const attr of (match?.[1] ?? '').matchAll(/([a-z0-9-]+)="([^"]*)"/gu)) {
      attrs[attr[1]] = attr[2].replace(/&quot;/gu, '"').replace(/&amp;/gu, '&')
    }
    ok('the shipped button carries the registerable attributes the bridge reads and its ring SVG icon',
      match !== null && match[2] === RELOAD_ICON
      && attrs.class === 'pdfdesk-act pdfdesk-act-reload'
      && attrs['data-pdfdesk-address'] === 'thm-thm-1.1' && attrs['data-pdfdesk-action'] === 'reload-card'
      && attrs.title === reloadTitle && attrs['aria-label'] === reloadTitle,
      { attrs, inner: match?.[2]?.slice(0, 120) })

    const bridgeScript = (() => {
      const open = html.lastIndexOf('<script>')
      const close = html.lastIndexOf('</script>')
      return open < 0 || close < open ? '' : html.slice(open + '<script>'.length, close)
    })()

    /**
     * Run the shipped bridge body in a minimal fake DOM: the pressed reload
     * button and its own card, with the given `.katex-error` nodes. The button
     * keeps its inner HTML and text apart, and assigning textContent wipes the
     * markup as a real DOM does — so the "SVG survived" assertion catches the
     * old word-pill rewrite, which a plain string check could not.
     * @param {object[]} katexNodes - fake error nodes of this card.
     * @returns {{ posted: object[], button: object, prevented: number, stopped: number, selectors: string[] }} the observed click.
     */
    function clickReload(katexNodes) {
      const posted = []
      const listeners = { click: [] }
      const selectors = []
      const content = { html: RELOAD_ICON, text: '' }
      const button = {
        attrs: { ...attrs },
        disabled: false,
        parent: null,
        get innerHTML() { return content.html },
        set innerHTML(value) { content.html = String(value) },
        get textContent() { return content.text },
        set textContent(value) { content.text = String(value); content.html = '' },
        get innerText() { return content.text },
        getAttribute(name) { return button.attrs[name] === undefined ? null : String(button.attrs[name]) },
        setAttribute(name, value) { button.attrs[name] = String(value) },
        closest(selector) {
          for (const rule of selector.split(',').map(item => item.trim())) {
            if (rule === '[data-pdfdesk-action]' && button.attrs['data-pdfdesk-action'] !== undefined) return button
            if (rule === '[data-pdfdesk-address]' && button.attrs['data-pdfdesk-address'] !== undefined) return button
            if (rule === '.pdfdesk-co' && button.box !== null) return button.box
          }
          return null
        },
        querySelectorAll() { return [] },
      }
      button.box = {
        innerText: '定理 1.1 旧内容',
        querySelectorAll(selector) {
          selectors.push(selector)
          if (selector === '.katex-error') return katexNodes
          if (selector === '[data-pdfdesk-action]') return [button]
          return []
        },
      }
      const windowObject = {
        parent: { postMessage(message) { posted.push(message) } },
        addEventListener() {},
        setTimeout() { return 1 },
        requestAnimationFrame(callback) { callback(); return 1 },
      }
      const documentObject = {
        scrollingElement: null,
        addEventListener(type, handler) { if (Array.isArray(listeners[type])) listeners[type].push(handler) },
        getElementById() { return null },
        querySelectorAll() { return [] },
      }
      vm.runInNewContext(bridgeScript, { window: windowObject, document: documentObject })
      const event = {
        target: button,
        prevented: 0,
        stopped: 0,
        preventDefault() { event.prevented += 1 },
        stopPropagation() { event.stopped += 1 },
      }
      for (const handler of listeners.click) handler(event)
      return { posted, button, prevented: event.prevented, stopped: event.stopped, selectors }
    }

    const katexNodes = [{
      getAttribute(name) { return name === 'title' ? "ParseError: KaTeX parse error: Got function '\\tilde' with no arguments as superscript at position 60" : null },
      textContent: '\\int_c^\\tilde{\\omega} f(x,y)\\,dy',
      innerText: '\\int_c^\\tilde{\\omega} f(x,y)\\,dy',
    }]
    const clicked = clickReload(katexNodes)
    ok('the shipped bridge actually posts the reload-card act with this card’s address and text',
      clicked.posted.length === 1 && clicked.posted[0].type === BRIDGE_ACT_TYPE
      && clicked.posted[0].action === 'reload-card' && clicked.posted[0].address === 'thm-thm-1.1'
      && clicked.posted[0].text === '定理 1.1 旧内容' && clicked.prevented === 1 && clicked.stopped === 1, clicked)
    ok('the reload press carries the clicked card’s own KaTeX error report (title + source) only',
      clicked.selectors.includes('.katex-error')
      && typeof clicked.posted[0].katex === 'string' && clicked.posted[0].katex.includes('ParseError')
      && clicked.posted[0].katex.includes('\\tilde') && clicked.posted[0].katex.includes('\\int_c^\\tilde{\\omega}'),
      clicked.posted[0].katex)
    ok('only the pressed card’s button becomes busy: disabled/busy, SVG kept, title and aria-label 重载中…',
      clicked.button.disabled === true && clicked.button.attrs['data-pdfdesk-busy'] === 'true'
      && clicked.button.attrs['aria-busy'] === 'true'
      && clicked.button.innerHTML === RELOAD_ICON && clicked.button.innerHTML.includes('<svg')
      && clicked.button.textContent === ''
      && clicked.button.attrs['aria-label'] === '重载中…' && clicked.button.attrs.title === '重载中…'
      && clicked.button.attrs.class === 'pdfdesk-act pdfdesk-act-reload',
      clicked.button)
    const clean = clickReload([])
    ok('without any KaTeX error the message has no katex field, and the busy state keeps the icon too',
      clean.posted.length === 1 && clean.posted[0].action === 'reload-card'
      && !('katex' in clean.posted[0]) && clean.button.innerHTML === RELOAD_ICON
      && clean.button.textContent === '' && clean.button.attrs.title === '重载中…'
      && clean.button.attrs['aria-label'] === '重载中…', clean.posted)

    // The generic bridge path for an ordinary word button stays as it was: a
    // page action has no SVG, keeps its label and its (absent) title after the
    // press, and still reports once then greys itself out.
    const plainHtml = await renderMarkdownHtml('> [!定理] 定理 1.1\n> 正文', {
      title: '普通按钮', bridge: true, note: true,
      callouts: [{ address: 'thm-thm-1.1', anchorId: true, block: '', hidden: false, link: '' }],
      pageAction: { action: 'allow-ocr', label: '仍然用当前 OCR 生成笔记' },
    })
    const plainTag = /<button([^>]*data-pdfdesk-action="allow-ocr"[^>]*)>([^<]*)<\/button>/u.exec(plainHtml)
    const plainAttrs = {}
    for (const attr of (plainTag?.[1] ?? '').matchAll(/([a-z0-9-]+)="([^"]*)"/gu)) {
      plainAttrs[attr[1]] = attr[2].replace(/&quot;/gu, '"').replace(/&amp;/gu, '&')
    }
    const plainLabel = plainTag?.[2] ?? ''
    const plainButton = {
      attrs: { ...plainAttrs },
      disabled: false,
      innerText: plainLabel,
      textContent: plainLabel,
      parent: null,
      getAttribute(name) { return plainButton.attrs[name] === undefined ? null : String(plainButton.attrs[name]) },
      setAttribute(name, value) { plainButton.attrs[name] = String(value) },
      closest(selector) {
        for (const rule of selector.split(',').map(item => item.trim())) {
          if (rule === '[data-pdfdesk-action]' && plainButton.attrs['data-pdfdesk-action'] !== undefined) return plainButton
        }
        return null
      },
      querySelectorAll() { return [] },
    }
    const plainPosted = []
    const plainListeners = { click: [] }
    const plainWindow = {
      parent: { postMessage(message) { plainPosted.push(message) } },
      addEventListener() {},
      setTimeout() { return 1 },
      requestAnimationFrame(callback) { callback(); return 1 },
    }
    const plainDocument = {
      scrollingElement: null,
      addEventListener(type, handler) { if (Array.isArray(plainListeners[type])) plainListeners[type].push(handler) },
      getElementById() { return null },
      querySelectorAll() { return [] },
    }
    vm.runInNewContext(bridgeScript, { window: plainWindow, document: plainDocument })
    const plainEvent = {
      target: plainButton,
      prevented: 0,
      stopped: 0,
      preventDefault() { plainEvent.prevented += 1 },
      stopPropagation() { plainEvent.stopped += 1 },
    }
    for (const handler of plainListeners.click) handler(plainEvent)
    ok('an ordinary word button without SVG keeps the old bridge path: posts, greys out, never relabelled',
      plainTag !== null && plainLabel === '仍然用当前 OCR 生成笔记'
      && plainPosted.length === 1 && plainPosted[0].action === 'allow-ocr'
      && plainPosted[0].text === plainLabel && plainPosted[0].address === ''
      && plainEvent.prevented === 1 && plainEvent.stopped === 1
      && plainButton.disabled === true && plainButton.attrs['data-pdfdesk-busy'] === 'true'
      && plainButton.attrs['aria-busy'] === 'true'
      && plainButton.innerText === plainLabel && plainButton.textContent === plainLabel
      && plainButton.attrs.title === undefined && plainButton.attrs['aria-label'] === undefined
      && plainButton.attrs.class === 'pdfdesk-page-act-btn',
      { posted: plainPosted, attrs: plainButton.attrs })

    /* The parent gate: whitelist, address, optional bounded katex. */
    resetAddressFrames()
    const frame = { postMessage() {} }
    const off = registerAddressFrame(frame, { kind: 'note', bookId: BOOK, code: CODE })
    const act = readActMessage({ source: frame, data: { ...clicked.posted[0] } }, frame)
    ok('the client gate accepts reload-card as a pane act (never a chat act) and carries its katex report',
      act !== null && act.action === 'reload-card' && act.address === 'thm-thm-1.1'
      && act.text === '定理 1.1 旧内容' && typeof act.katex === 'string' && act.katex.includes('ParseError')
      && isBridgePaneAct('reload-card') === true && BRIDGE_ACT_ACTIONS.includes('reload-card') === false, act)
    ok('a reload act without an address is refused by the gate', readActMessage({
      source: frame, data: { type: BRIDGE_ACT_TYPE, action: 'reload-card', text: '定理 1.1' },
    }, frame) === null)
    const capped = readActMessage({
      source: frame, data: { type: BRIDGE_ACT_TYPE, action: 'reload-card', address: 'thm-thm-1.1', text: '定理', katex: 'k'.repeat(2500) },
    }, frame)
    ok('a >2000-character katex report is cut, not refused', capped !== null && capped.katex.length === 2000, capped?.katex?.length)
    const badKatex = readActMessage({
      source: frame, data: { type: BRIDGE_ACT_TYPE, action: 'reload-card', address: 'thm-thm-1.1', text: '定理', katex: 42 },
    }, frame)
    ok('a non-string katex field is dropped without losing the act', badKatex !== null && badKatex.action === 'reload-card' && !('katex' in badKatex), badKatex)
    off()
    resetAddressFrames()
  }

  /* ------------------------------------------- client pane wiring seam -- */
  {
    const readerSource = await readFile(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
    const start = readerSource.indexOf("if (action === 'reload-card')")
    const end = readerSource.indexOf('// 「按例子证明」', start)
    const branch = start < 0 ? '' : readerSource.slice(start, end < 0 ? undefined : end)
    ok('the reader pane wires reload-card to the additive route with a long request budget',
      branch.includes("request('POST', 'note-card-reload'") && branch.includes('120000')
      && branch.includes("...(katex === '' ? {} : { katex })"), branch.slice(0, 300))
    ok('the reload branch re-reads through forgetNoteHtml + the note revision and guards in-flight duplicates',
      branch.includes('forgetNoteHtml(bookId, code)') && branch.includes('setNotePageRevision(value => value + 1)')
      && branch.includes('reloadingCards.current.has(inFlight)') && branch.includes('reloadingCards.current.delete(inFlight)'))
    ok('a failed reload shows the Host message and re-reads the unchanged stored card; success re-focuses the card',
      branch.includes('showNotice(text)') && branch.includes('errorText(reason)')
      && branch.includes("requestFrameFocus('note', bookId, code, address)"))
  }

  /* -------------------------------------------------------- HTTP route -- */
  {
    const routeWork = await mkdtemp(join(tmpdir(), 'pdfdesk-note-reload-route-'))
    try {
      const config = resolveConfig({ libraryDir: routeWork, dataDir: join(routeWork, 'data') })
      await mkdir(join(config.fragmentDir, 'book1'), { recursive: true })
      await writeFile(join(config.fragmentDir, 'book1', 'book1_c01_p1-2.pdf'), Buffer.from('%PDF-1.4 note-card-reload', 'utf8'))
      const routeLibrary = {
        id: 'test', name: '', mode: 'math', libraryDir: routeWork,
        fragmentDir: config.fragmentDir, artifactDir: config.artifactDir,
        coverDir: config.coverDir, indexPath: config.indexPath,
      }
      const routeTextPath = chapterTextPath(routeWork, 'book1', 'c01')
      await mkdir(dirname(routeTextPath), { recursive: true })
      await writeFile(routeTextPath, CHAPTER_TEXT, 'utf8')
      await writeNotebook(routeLibrary, 'book1', 'c01', {
        format: 1, version: 1, book: 'book1', code: 'c01', updatedAt: 1, prune: [],
        cards: [
          {
            id: 'card-thm-thm-1.1', address: 'thm-thm-1.1', kind: 'theorem',
            blocks: [
              { id: 'blk-1', type: 'guide-card', fields: { name: '旧名' }, text: OLD_GUIDE_TEXT },
              { id: 'blk-2', type: 'figure', title: '图', text: '![图](fig.svg)' },
            ],
            hidden: false, deletedAt: null, review: BLANK_REVIEW,
          },
        ],
      })
      const notebookPath = join(routeWork, '.pdfdesk', 'notebook', 'book1', 'c01.json')
      /**
       * A fake inbound request, with an overridable Origin.
       * @param {string} method - HTTP method.
       * @param {string} url - request target.
       * @param {object} [body] - JSON body for a mutation.
       * @param {object} [headers] - header overrides.
       * @returns {object} the fake request.
       */
      function fakeRequest(method, url, body, headers = {}) {
        const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8')
        const listeners = {}
        const request = {
          method,
          url,
          headers: {
            host: '127.0.0.1:53276', origin: 'http://127.0.0.1:53276', 'content-type': 'application/json', ...headers,
          },
          socket: { remoteAddress: '127.0.0.1' },
          on(event, listener) {
            (listeners[event] ??= []).push(listener)
            if (event === 'end' && payload !== null) {
              queueMicrotask(() => {
                for (const dataListener of listeners.data ?? []) dataListener(payload)
                for (const endListener of listeners.end ?? []) endListener()
              })
            }
            return request
          },
          destroy() {},
        }
        return request
      }
      /** A fake outbound response. */
      function fakeResponse() {
        const response = {
          status: 0, body: '', headers: {}, writableEnded: false, destroyed: false,
          writeHead(status, headers) { response.status = status; response.headers = headers ?? {} },
          end(chunk) {
            response.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : typeof chunk === 'string' ? chunk : ''
            response.writableEnded = true
          },
        }
        return response
      }
      let routeHarness = llmHarness([VALID_REPLY])
      const handler = createHandler(config, {
        libraries: { active: async () => routeLibrary, list: async () => ({ items: [] }) },
        sessionServices: () => routeHarness.services,
      })
      /**
       * One HTTP call through the real handler.
       * @param {string} method - method.
       * @param {string} path - target.
       * @param {object} [body] - JSON body.
       * @param {object} [headers] - header overrides.
       * @returns {Promise<{ status: number, json: object | null, body: string }>} the answer.
       */
      async function call(method, path, body, headers) {
        const response = fakeResponse()
        await handler(fakeRequest(method, path, body, headers), response)
        let json = null
        try { json = JSON.parse(response.body) } catch { json = null }
        return { status: response.status, json, body: response.body }
      }

      const wrong = await call('GET', '/pdfdesk/note-card-reload')
      ok('GET /pdfdesk/note-card-reload is a 405 method-not-allowed', wrong.status === 405, wrong.json)
      const cross = await call('POST', '/pdfdesk/note-card-reload', { book: 'book1', code: 'c01', address: 'thm-thm-1.1' }, { origin: 'http://evil.example' })
      ok('a cross-origin POST is refused with 403 cross-origin and no model call',
        cross.status === 403 && cross.json?.error?.code === 'cross-origin' && routeHarness.calls.stream.length === 0, cross.json)
      const missing = await call('POST', '/pdfdesk/note-card-reload', { book: 'book1', code: 'c01' })
      ok('a missing address is a 400 bad-address', missing.status === 400 && missing.json?.error?.code === 'bad-address', missing.json)
      const badChapter = await call('POST', '/pdfdesk/note-card-reload', { book: 'book1', code: 'c99', address: 'thm-thm-1.1' })
      ok('an unknown chapter is a 404 unknown-chapter', badChapter.status === 404 && badChapter.json?.error?.code === 'unknown-chapter', badChapter.json)
      const evil = 'a'.repeat(20000) + '!'
      const started = Date.now()
      const redos = await call('POST', '/pdfdesk/note-card-reload', { book: 'book1', code: 'c01', address: evil })
      const elapsed = Date.now() - started
      ok('a 20k hostile address through the real route is a fast 400 bad-address and never reaches the model',
        redos.status === 400 && redos.json?.error?.code === 'bad-address'
        && elapsed < 1000 && routeHarness.calls.stream.length === 0, { status: redos.status, elapsed })
      const unknown = await call('POST', '/pdfdesk/note-card-reload', { book: 'book1', code: 'c01', address: 'thm-thm-9.9' })
      ok('an unauthorized (unknown) address is a 404 unknown-address and never reaches the model',
        unknown.status === 404 && unknown.json?.error?.code === 'unknown-address' && routeHarness.calls.stream.length === 0, unknown.json)
      const before = await readFile(notebookPath, 'utf8')
      const okCall = await call('POST', '/pdfdesk/note-card-reload', {
        book: 'book1', code: 'c01', address: 'thm-thm-1.1', katex: KATEX_REPORT,
      })
      ok('a valid POST answers 200 with the additive { ok, address, blockId, attempts } shape',
        okCall.status === 200 && okCall.json?.ok === true && okCall.json?.address === 'thm-thm-1.1'
        && okCall.json?.blockId === 'blk-1' && okCall.json?.attempts === 1
        && JSON.stringify(Object.keys(okCall.json ?? {})) === '["ok","address","blockId","attempts"]', okCall.json)
      const routePrompt = routeHarness.calls.stream[0]?.messages[0].content[0].text ?? ''
      ok('the route forwards the page-collected katex report into the one small prompt',
        routePrompt.includes('ParseError: KaTeX parse error') && routePrompt.includes('thm-thm-1.1'), routePrompt.slice(0, 200))
      const afterCall = JSON.parse(await readFile(notebookPath, 'utf8'))
      ok('the route wrote the new guide into the notebook and kept the figure block',
        afterCall.cards[0].blocks[0].id === 'blk-1' && afterCall.cards[0].blocks[0].text === NEW_GUIDE_TEXT
        && afterCall.cards[0].blocks[1].type === 'figure' && afterCall.cards[0].blocks[1].text === '![图](fig.svg)'
        && (await readFile(notebookPath, 'utf8')) !== before, afterCall.cards[0].blocks.map(block => block.type))

      // A failing call through the route leaves the file untouched and returns the module's refusal.
      routeHarness = llmHarness(['not json', 'still not json'])
      const failingHandler = createHandler(config, {
        libraries: { active: async () => routeLibrary, list: async () => ({ items: [] }) },
        sessionServices: () => routeHarness.services,
      })
      const beforeFail = await readFile(notebookPath, 'utf8')
      const failResponse = fakeResponse()
      await failingHandler(fakeRequest('POST', '/pdfdesk/note-card-reload', {
        book: 'book1', code: 'c01', address: 'thm-thm-1.1',
      }), failResponse)
      const failJson = JSON.parse(failResponse.body)
      ok('two invalid model replies through the route are a 422 bad-card and leave the notebook untouched',
        failResponse.status === 422 && failJson?.error?.code === 'bad-card'
        && (await readFile(notebookPath, 'utf8')) === beforeFail, failJson)
    } finally {
      await rm(routeWork, { recursive: true, force: true })
    }
  }
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failed`)
  process.exit(1)
}
console.log('note-card-reload ok')
