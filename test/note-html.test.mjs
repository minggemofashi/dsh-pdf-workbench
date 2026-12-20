/**
 * N4: the `/pdfdesk/note-html` saved-notebook page.
 *
 *   node test/note-html.test.mjs
 *
 * Plain Node: a temp library with one parsed source record, notebooks, and a
 * fake response. The route may only read: it projects the stored notebook (full
 * or polished) through `projectNoteMarkdown` + `renderMarkdownHtml` and answers
 * one self-contained HTML page. The checks cover the two views (a hidden card
 * and a tombstoned card: kept + marked 已剪枝 in full, gone in polished), the
 * empty notebook (200 with the fixed empty state, never a 404), a notebook with
 * no source record (200, cards under 未归类), bad input (400/404/405), the
 * configured 16 MB ceiling (413), the artifact-html headers/CSP, determinism,
 * and the read-only promise (no notebook/source write).
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-html
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveChapter } from '../src/host/artifacts.js'
import { buildSourceRecord } from '../src/host/chapter-source.js'
import { chapterCacheDir, chapterTextPath } from '../src/host/chapter-text.js'
import { buildNoteIndex } from '../src/host/note-cards.js'
import { ocrAllowPath, ocrPaths, writeOcrAllow } from '../src/host/ocr.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
import { notebookFile, writeNotebook } from '../src/host/stores/notebook.js'
import { sourceFile, writeSource } from '../src/host/stores/source.js'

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

/** A response object `sendJson`/`fail`/`sendNoteHtml` can write to. */
function fakeResponse() {
  const response = {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) {
      response.statusCode = status
      response.headers = headers
    },
    end(body) {
      response.raw = body
      response.writableEnded = true
      const text = Buffer.isBuffer(body) ? body.toString('utf8') : typeof body === 'string' ? body : ''
      response.bytes = Buffer.isBuffer(body) ? body : Buffer.from(text, 'utf8')
      response.text = text
      try {
        response.json = JSON.parse(text)
      } catch {
        response.json = undefined
      }
    },
  }
  return response
}

/**
 * The article body of one note-html page.
 * @param {string} text - the complete document.
 * @returns {string} the article markup, or '' when it is missing.
 */
function articleHtml(text) {
  const start = text.indexOf('<article class="pdfdesk-doc')
  const end = text.indexOf('</article>')
  return start < 0 || end < 0 ? '' : text.slice(start, end)
}

/**
 * The table of contents of one note-html page.
 * @param {string} text - the complete document.
 * @returns {string} the TOC markup, or '' when none was rendered.
 */
function tocHtmlOf(text) {
  const start = text.indexOf('<details class="pdfdesk-toc"')
  const end = start < 0 ? -1 : text.indexOf('</details>', start)
  return start < 0 || end < 0 ? '' : text.slice(start, end)
}

/* ----------------------------------------------------------- fixtures -- */
const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-note-html-'))
const dataDir = join(libraryDir, 'plugin-data')
const fragmentDir = join(libraryDir, '分片')
const bookDir = join(fragmentDir, 'book1')
await mkdir(bookDir, { recursive: true })

const GOOD_TEXT = [
  '## 第 1 页',
  '',
  '## 1.1 集合',
  '',
  '定理 1.1 对任意集合 A，都有 A 包含于 A 自身。',
  '',
  '## 第 2 页',
  '',
  '## 1.2 映射论',
  '',
  '这一节只有一段说明文字。',
  '',
  '## 1.3 习题',
  '',
  '习题 3.1 求值。',
].join('\n')

// c06 is the 2026-12-13 regression: a chapter whose `text.md` exists but whose
// stored source record was never derived (P4b only writes it on request);
// c07 has neither a text nor a source, and c08 is a scan whose OCR sidecar
// flags a page for review — both must explain themselves instead of showing
// the bare 「本章还没有笔记卡片」 that hid why nothing could be generated.
const codes = ['c01', 'c02', 'c03', 'c04', 'c05', 'c06', 'c07', 'c08', 'c09', 'c10', 'c11']
const chapters = []
for (let index = 0; index < codes.length; index += 1) {
  const code = codes[index]
  const file = `book1_${code}_p1-2`
  await writeFile(join(bookDir, `${file}.pdf`), Buffer.from(`%PDF-1.4 note-html ${code}`, 'utf8'))
  chapters.push({ code, title: code === 'c01' ? '集合章' : `第 ${index + 1} 章`, file, from: 1, to: 2 })
}

const catalog = { books: [{ id: 'book1', dir: 'book1', title: '一本书', chapters }] }
const artifactRoot = join(libraryDir, '产物')
const library = { id: 'lib', name: '测试库', libraryDir, fragmentDir, artifactDir: artifactRoot }

const storedSource = await writeSource(library, 'book1', 'c01', buildSourceRecord({
  book: 'book1',
  code: 'c01',
  text: GOOD_TEXT,
  provider: 'text',
  quality: 'ok',
  pdf: null,
}))

// c02 is a parsed chapter with no notebook yet: the note page must answer with
// the chapter's skeleton (sections + 待写 entries) instead of the empty state.
const SKELETON_TEXT = [
  '## 第 1 页',
  '',
  '## 2.1 未写的节',
  '',
  '定理 2.1 这是还没有笔记的定理。',
  '',
  '## 2.2 只有定义',
  '',
  '定义 2.2 这是还没有笔记的定义。',
].join('\n')
const skeletonSource = await writeSource(library, 'book1', 'c02', buildSourceRecord({
  book: 'book1',
  code: 'c02',
  text: SKELETON_TEXT,
  provider: 'text',
  quality: 'ok',
  pdf: null,
}))
const skeletonSection = skeletonSource.sections[0]
const skeletonTheorem = skeletonSource.theorems[0]

const sectionA = storedSource.sections[0].id
const sectionB = storedSource.sections[1].id
const theoremA = storedSource.theorems[0].id
const exerciseA = storedSource.theorems.find(theorem => theorem.kind === 'exr')?.id ?? ''

/** A card in the stored shape; ids are recomputed by the store. */
function card(address, kind, blocks, extra = {}) {
  return { id: `card-${address}`, address, kind, blocks, hidden: false, deletedAt: null, ...extra }
}

const PRUNED_AT = 1_768_000_000_001
await writeNotebook(library, 'book1', 'c01', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c01',
  updatedAt: 1,
  cards: [
    card(theoremA, 'theorem', [
      {
        id: 'blk-1',
        type: 'guide-card',
        fields: { condition: '可见条件甲', conclusion: '可见结论乙' },
      },
      {
        id: 'blk-4',
        type: 'guide-gap',
        text: `同文档 [看卡](#addr-${sectionB}) 与 [缺卡](#addr-missing)`,
      },
    ]),
    card(sectionA, 'guide', [{ id: 'blk-2', type: 'guide-gap', text: '整枝隐藏卡' }], { hidden: true }),
    card(sectionB, 'guide', [{ id: 'blk-3', type: 'guide-gap', text: '整枝删除卡' }], { deletedAt: PRUNED_AT }),
    card(exerciseA, 'exercise', [
      { id: 'blk-5', type: 'guide-card', fields: { condition: '习题题干条件', conclusion: '习题结论' } },
    ]),
  ],
  // N2b: this exercise card's only block is hidden, so the full page keeps its
  // skeleton row, marks it and offers 恢复, while the 精品 page keeps the row
  // without the body and without any control for it.
  prune: [{ cardId: `card-${exerciseA}`, blockId: 'blk-5', at: PRUNED_AT, action: 'hide' }],
})

// c03 has a notebook but deliberately no source record.
await writeNotebook(library, 'book1', 'c03', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c03',
  updatedAt: 1,
  cards: [card('s-9.9', 'guide', [{ id: 'blk-1', type: 'guide-gap', text: '无源未归类卡' }])],
  prune: [],
})

// c04 is the 2026-12-13 card shape: the model writes a 4–8 字 `name` and quotes
// the book in `text`, so the page prints the whole statement and no 条件/结论.
const QUOTED_TEXT = [
  '## 第 1 页',
  '',
  '## 1.1 素域',
  '',
  '定义 1.1 设 $F$ 是一个域。若 $F$ 没有真子域，则称 $F$ 为素域。',
].join('\n')
const quotedSource = await writeSource(library, 'book1', 'c04', buildSourceRecord({
  book: 'book1',
  code: 'c04',
  text: QUOTED_TEXT,
  provider: 'text',
  quality: 'ok',
  pdf: null,
}))
const quotedTheorem = quotedSource.theorems[0]
await writeNotebook(library, 'book1', 'c04', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c04',
  updatedAt: 1,
  cards: [card(quotedTheorem.id, 'definition', [{
    id: 'blk-1',
    type: 'guide-card',
    fields: { name: '素域' },
    text: '设 $F$ 是一个域。若 $F$ 没有真子域，则称 $F$ 为**素域**。\n\n每个域都含唯一一个素域。',
  }])],
  prune: [],
})

// c05 is the 2026-12-13 grouped-exercise case: a produced 习题五 covers two
// problems of the chapter. The page must print **one** link row for the group
// (not one card per problem), keep the reader's Q&A at a covered address, and
// link the row both from the body and from the index.
const C05_EXR_IDS = ['thm-exr-1-s4.5', 'thm-exr-2-s4.5']
const C05_STEM = '一本书 第五章 习题五 解答'
await writeSource(library, 'book1', 'c05', {
  format: 1,
  sections: [{ id: 's-5', number: '5', title: '习题课', page: 1, order: 0 }],
  theorems: C05_EXR_IDS.map((id, index) => ({
    id, kind: 'exr', number: `${index + 1}`, title: '', page: 6, statement: '', proofId: '',
  })),
  proofs: [],
  figures: [],
  tables: [],
})
await writeNotebook(library, 'book1', 'c05', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c05',
  updatedAt: 1,
  cards: [
    card(C05_EXR_IDS[0], 'exercise', [
      { id: 'blk-1', type: 'qa', fields: { question: '读者在覆盖题上的疑问', answer: '读者自己的回答' } },
    ]),
    card(C05_EXR_IDS[1], 'exercise', [
      { id: 'blk-2', type: 'exercise', text: '被产品覆盖的习题正文' },
    ]),
  ],
  prune: [],
})
const c05ArtifactDir = join(artifactRoot, 'book1', 'c05')
await mkdir(c05ArtifactDir, { recursive: true })
await writeFile(join(c05ArtifactDir, `${C05_STEM}.md`), '# 习题五\n\n习题正文。\n', 'utf8')
await writeFile(join(c05ArtifactDir, `${C05_STEM}.addresses.json`), `${JSON.stringify({
  format: 1,
  book: 'book1',
  code: 'c05',
  items: C05_EXR_IDS.map((address, headingIndex) => ({ headingIndex, address })),
}, null, 2)}\n`, 'utf8')
// Three damaged neighbours: another chapter's sidecar, invalid JSON, and a
// different format. Each one is not an error, it simply covers no problem.
await writeFile(join(c05ArtifactDir, '一本书 第五章 习题六 解答.md'), '# 习题六\n', 'utf8')
await writeFile(join(c05ArtifactDir, '一本书 第五章 习题六 解答.addresses.json'), `${JSON.stringify({
  format: 1,
  book: 'book1',
  code: 'c01',
  items: [{ headingIndex: 0, address: C05_EXR_IDS[0] }],
})}\n`, 'utf8')
await writeFile(join(c05ArtifactDir, '一本书 第五章 习题七 解答.md'), '# 习题七\n', 'utf8')
await writeFile(join(c05ArtifactDir, '一本书 第五章 习题七 解答.addresses.json'), '{ not json', 'utf8')
await writeFile(join(c05ArtifactDir, '一本书 第五章 习题八 解答.md'), '# 习题八\n', 'utf8')
await writeFile(join(c05ArtifactDir, '一本书 第五章 习题八 解答.addresses.json'), `${JSON.stringify({
  format: 2,
  book: 'book1',
  code: 'c05',
  items: [{ headingIndex: 0, address: C05_EXR_IDS[0] }],
})}\n`, 'utf8')

// c11 is the 2026-12-14 T-132 case: a model wrote 习题一 解答 directly with
// `article_pdf` and left no addresses sidecar. The chapter source still knows
// the group, so the note page must let its three problems be 顶替 by the
// product's one link row (by the stem's 习题 label and the `##` count).
const C11_STEM = '一本书 第十一章 习题一 解答'
await writeSource(library, 'book1', 'c11', {
  format: 1,
  sections: [{ id: 's-11', number: '1', title: '一', page: 1, order: 0 }],
  theorems: [1, 2, 3].map(n => ({
    id: `thm-exr-${n}`, kind: 'exr', number: String(n), title: '', page: 2, statement: `第 ${n} 题。`, proofId: '',
  })),
  proofs: [],
  figures: [],
  tables: [],
})
const c11ArtifactDir = join(artifactRoot, 'book1', 'c11')
await mkdir(c11ArtifactDir, { recursive: true })
await writeFile(join(c11ArtifactDir, `${C11_STEM}.md`), [
  '## 1. 甲', '', '::: stmt', '题一的题干。', ':::', '',
  '## 2. 乙', '', '::: stmt', '题二的题干。', ':::', '',
  '## 3. 丙', '', '::: stmt', '题三的题干。', ':::', '',
].join('\n'), 'utf8')

// c09 is the 2026-12-14 example 条目: one visible line — its headline and the
// card's 怎么用 sentence — plus the book's statement folded below it.
const EXAMPLE_STATEMENT = '研究初值问题\n'
  + '$$ y^{\\prime}=2x-2\\sqrt{y_{+}},\\quad y(0)=0,\\;y_{+}=\\max\\{y,0\\}. $$\n'
  + '记  $f(x,y)=2x-2\\sqrt{y_{+}}$，解存在且唯一。'
await writeSource(library, 'book1', 'c09', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c09',
  sections: [{ id: 's-9', number: '9', title: '迭代序列', page: 1, order: 0 }],
  theorems: [{
    id: 'thm-ex-9.1', kind: 'ex', number: '9.1', title: '迭代序列不收敛',
    page: 1, pageEnd: 1, statement: EXAMPLE_STATEMENT, proofId: '',
  }],
  proofs: [],
  figures: [],
  tables: [],
})
await writeNotebook(library, 'book1', 'c09', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c09',
  updatedAt: 1,
  cards: [card('thm-ex-9.1', 'example', [{
    id: 'blk-1',
    type: 'guide-card',
    fields: {
      name: '迭代序列不收敛',
      example: '用 $\\phi_0=0$ 迭代，奇偶项在 $0$ 与 $x^2$ 之间跳，说明解唯一但迭代不收敛。',
    },
  }])],
  prune: [],
})

// c10 is the 2026-12-14 answer pair: one 条目 carries the two answers its buttons
// produce — a 按例子的证明 (`walk`) and a 检验理解 (`check`) — both folded, each
// with a 重新生成 circle inside its summary.
const ANSWER_STATEMENT = '定理 10.1 对任意集合 $A$，都有 $A\\subseteq A$。'
// 2026-12-14 (片 E): a second 检验理解 block whose text is one ```pdfdesk-quiz
// fence. It is a real block written before the reader answered anything, so the
// page has to draw the quiz and no saved answer (the `<pre>` fallback is what a
// broken fence would render instead).
const QUIZ_SPEC = {
  questions: [
    { type: 'judge', stem: '对任意集合 $A$，都有 $A\\subseteq A$。', answer: 0, why: '自反性' },
    { type: 'choice', stem: '空集与 $A$ 的关系是？', options: ['是 $A$ 的子集', '不是 $A$ 的子集'], answer: 0, why: '空集是任何集合的子集' },
  ],
}
const QUIZ_FENCE = '```pdfdesk-quiz\n' + JSON.stringify(QUIZ_SPEC) + '\n```'
// 2026-12-14 (片 H): a third folded answer, this one a 按例子的证明 whose text is
// one ```pdfdesk-walk fence. It shares the page with the prose-only walk above, so
// the test sees both shapes at once: the older block keeps its paragraphs, the
// fence becomes the numbered step folds.
const WALK_SPEC = {
  steps: [
    { title: '算出 α', body: '先取 $A=\\{1\\}$，代入得 $\\alpha=2$。' },
    { title: '定界', body: '于是 $\\alpha<3$，上界成立。' },
    { title: '回到一般', body: '任意满足条件的 $A$ 同样成立。' },
  ],
}
const WALK_FENCE = '```pdfdesk-walk\n' + JSON.stringify(WALK_SPEC) + '\n```'
await writeSource(library, 'book1', 'c10', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c10',
  sections: [{ id: 's-10', number: '10', title: '两个答案', page: 1, order: 0 }],
  theorems: [{
    id: 'thm-thm-10.1', kind: 'thm', number: '10.1', title: '', page: 1, pageEnd: 1,
    statement: ANSWER_STATEMENT, proofId: '',
  }],
  proofs: [],
  figures: [],
  tables: [],
})
await writeNotebook(library, 'book1', 'c10', {
  format: 1,
  version: 1,
  book: 'book1',
  code: 'c10',
  updatedAt: 1,
  cards: [card('thm-thm-10.1', 'theorem', [
    { id: 'blk-1', type: 'walk', text: '按这个例子的写法：先把 $A$ 的每个元素取出来。' },
    { id: 'blk-2', type: 'check', text: '检验理解：为什么 $\\varnothing\\subseteq A$ 也成立？' },
    { id: 'blk-3', type: 'check', text: QUIZ_FENCE },
    { id: 'blk-4', type: 'walk', text: WALK_FENCE },
  ])],
  prune: [],
})

/* -------------------------------------------------------- fake host -- */
/**
 * Build the note-html harness.
 * @param {{ options?: object }} [config] - route context options.
 * @returns {object} the harness.
 */
function makeHarness(config = {}) {
  const context = {
    config: { dataDir, toolsDir: join(dataDir, 'tools') },
    options: config.options ?? {},
    catalog: async () => catalog,
    activeLibrary: async () => library,
    chapterFromQuery: async url => {
      const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
      if (match.ok) return match
      return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
    },
  }
  const routes = createNoteRoutes(context)
  const route = routes.find(item => item.path === '/pdfdesk/note-html')
  return { context, routes, route }
}

/**
 * One note-html request.
 * @param {object} harness - the harness.
 * @param {object} [input] - method and query string.
 * @returns {Promise<object>} the fake response.
 */
async function noteHtml(harness, input = {}) {
  const method = input.method ?? 'GET'
  const query = input.query ?? ''
  const response = fakeResponse()
  await harness.route.handler(
    { method, headers: {}, socket: { remoteAddress: '127.0.0.1' } },
    response,
    new URL(`http://127.0.0.1/pdfdesk/note-html${query}`),
  )
  return response
}

/* ------------------------------------------------------ route shape -- */
{
  const harness = makeHarness()
  ok('the notes domain gains the note-html route',
    harness.route !== undefined
    && harness.routes.some(item => item.path === '/pdfdesk/note-task')
    && harness.routes.some(item => item.path === '/pdfdesk/note-preview'),
    harness.routes.map(item => item.path))
  const post = await noteHtml(harness, { method: 'POST' })
  ok('a POST is refused with 405 method-not-allowed',
    post.statusCode === 405 && post.json?.error?.code === 'method-not-allowed', post.json)
}

/* ---------------------------------------------------- full / polished -- */
{
  const harness = makeHarness()
  const notebookBefore = await readFile(notebookFile(library, 'book1', 'c01'), 'utf8')
  const sourceBefore = await readFile(sourceFile(library, 'book1', 'c01'), 'utf8')

  const full = await noteHtml(harness, { query: '?book=book1&code=c01' })
  ok('a missing view defaults to the full projection',
    full.statusCode === 200 && full.text.startsWith('<!doctype html'), { status: full.statusCode, head: full.text?.slice(0, 60) })
  ok('the page is served as self-contained HTML with no-store',
    full.headers['content-type'] === 'text/html; charset=utf-8'
    && full.headers['cache-control'] === 'no-store', full.headers)
  ok('the page carries the artifact-html CSP',
    full.headers['content-security-policy']
    === "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'",
    full.headers['content-security-policy'])
  // 2026-12-17: the saved page opens with its real-data chapter cover. The
  // live preview route never passes one, and the article below is untouched.
  const coverAt = full.text.indexOf('<section class="pdfdesk-ww"')
  const articleAt = full.text.indexOf('<article class="pdfdesk-doc pdfdesk-note')
  ok('the saved note page opens with the chapter-home cover before its article',
    coverAt > 0 && articleAt > coverAt
    && /<b>[1-9]\d*<\/b> 个小节/.test(full.text) && /<b>[1-9]\d*<\/b> 张卡片/.test(full.text)
    && (full.text.match(/<section class="pdfdesk-ww"/gu) ?? []).length === 1,
    { coverAt, articleAt })
  ok('the note page ships the fixed bridge next to the print helper',
    // 2026-12-17: the saved page also carries the fixed reading-shell script
    // (print helper + bridge + inner-scroll reporter + reader), and no other script.
    (full.text.match(/<script>/gu) ?? []).length === 4
    && (full.text.match(/<script>/gu) ?? []).length === (full.text.match(/<\/script>/gu) ?? []).length
    && full.text.includes("'pdfdesk:open-address'") && full.text.includes("'pdfdesk:focus-address'")
    && full.text.includes("'pdfdesk-inner-scroll'"))
  ok('the body is bytes with a matching content-length',
    Number(full.headers['content-length']) === full.bytes.length, {
      header: full.headers['content-length'],
      bytes: full.bytes.length,
    })
  // 2026-12-13: a Chinese entry prints its statement as the skeleton row and the
  // guide card's 条件/结论/触发/最小对象 below it. The card's `conclusion` is a
  // labelled field when it is not the row, so the guide's own answer is visible.
  ok('full renders the visible card',
    full.text.includes('可见条件甲') && full.text.includes('可见结论乙'),
    { condition: full.text.includes('可见条件甲'), conclusion: full.text.includes('可见结论乙') })
  ok('a typed card title keeps its printed type once',
    full.text.includes('<p class="pdfdesk-co-title">定理 1.1') && !full.text.includes('定理：定理 1.1'),
    full.text?.slice(0, 600))
  ok('the old double type prefix is gone', !full.text.includes('定理：定理'))
  ok('full keeps the hidden card and marks it 已剪枝',
    full.text.includes('整枝隐藏卡') && full.text.includes('已剪枝'), full.text?.slice(0, 400))
  ok('full keeps the tombstoned card and marks it 已剪枝',
    full.text.includes('整枝删除卡') && (full.text.match(/已剪枝/gu) ?? []).length >= 2)
  ok('full keeps the section that only a pruned card belongs to', full.text.includes('映射论'))
  ok('the first block of a card owns one address anchor',
    full.text.split(`id="addr-${theoremA}"`).length - 1 === 1)
  ok('every rendered block of the same card carries the address attribute',
    (full.text.match(new RegExp(`class="pdfdesk-co[^"]*"[^>]*data-pdfdesk-address="${theoremA}"`, 'gu')) ?? []).length === 2)
  // A 条目's skeleton row also carries its two actions, and each button repeats
  // the entry's address by design (the page contract reads it there). 2026-12-13:
  // each is a 15px stroke icon in a circle, its name left to title/aria-label.
  const actIcon = paths => '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
    + ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
    + paths + '</svg>'
  ok('an addressed theorem entry row carries 按例子的证明 + 生成习题 as icons',
    full.text.includes('<button type="button" class="pdfdesk-act" data-pdfdesk-action="walk"'
      + ` data-pdfdesk-address="${theoremA}" title="按例子的证明" aria-label="按例子的证明">`
      + actIcon('<path d="M4 6h10M4 12h7M4 18h10"/><path d="M17 4v7l3-2-3 5"/>') + '</button>')
    && full.text.includes('<button type="button" class="pdfdesk-act" data-pdfdesk-action="check"'
      + ` data-pdfdesk-address="${theoremA}" title="生成习题" aria-label="生成习题">`
      + actIcon('<path d="M5 4h9l5 5v11H5z"/><path d="M14 4v5h5"/><path d="M9 14h6M9 17h4"/>') + '</button>'),
    full.text?.slice(0, 600))
  ok('the skeleton row prints the statement excerpt the source already owned',
    (() => {
      const statement = String(storedSource.theorems[0]?.statement ?? '').trim()
      const head = [...statement].slice(0, 12).join('')
      return head !== '' && full.text.includes(head)
    })(), storedSource.theorems[0]?.statement?.slice(0, 60))
  // 2026-12-13: the main line was too much page, so the index opens collapsed —
  // the page still starts with it, the list shows once the reader unfolds it.
  ok('the page opens with the main-line index, collapsed',
    full.text.indexOf('<details class="pdfdesk-toc">') > 0
    && !full.text.includes('<details class="pdfdesk-toc" open>'),
    full.text.indexOf('<details class="pdfdesk-toc"'))
  ok('no page id repeats',
    (() => {
      const ids = [...full.text.matchAll(/ id="([^"]+)"/gu)].map(match => match[1])
      return ids.length > 0 && new Set(ids).size === ids.length
    })(), [...full.text.matchAll(/ id="([^"]+)"/gu)].map(match => match[1]))
  // Every address the page names is a source address: a rendered card, or an
  // address that has no content yet and is only an invisible anchor.
  const sourceIds = new Set(buildNoteIndex(storedSource).byAddress.keys())
  ok('only source addresses reach a data attribute',
    [...full.text.matchAll(/data-pdfdesk-address="([^"]+)"/gu)].every(match => sourceIds.has(match[1])),
    [...full.text.matchAll(/data-pdfdesk-address="([^"]+)"/gu)].map(match => match[1]))
  // Canonical collection now covers every textbook exercise group as soon as
  // the note page is built: the old per-problem exercise skeleton is replaced
  // by one linked group row while the theorem entry keeps its two actions.
  const dataAddresses = (full.text.match(/class="pdfdesk-co[^"]*"[^>]*data-pdfdesk-address=/gu) ?? []).length
  const actButtons = (full.text.match(/class="pdfdesk-act"[^>]*data-pdfdesk-address=/gu) ?? []).length
  ok('a pruned card still has its data address', dataAddresses === 6, { dataAddresses, actButtons })
  ok('the theorem entry keeps its two actions; the covered exercise becomes one link row to 章节习题 instead of an ask circle',
    actButtons === 2
    && !full.text.includes(`data-pdfdesk-action="exercise-solve" data-pdfdesk-address="${exerciseA}"`)
    && full.text.includes(`data-pdfdesk-action="open-exercise" data-pdfdesk-address="${exerciseA}" data-pdfdesk-link="__textbook-exercises__~s-1.3"`)
    && full.text.includes('打开《章节习题 · 习题三》') && !full.text.includes('exercise-ask'), actButtons)
  // N2b: every rendered block names itself in its own 隐藏 control, and a block
  // the reader hid keeps its content, is marked, and offers 恢复 instead.
  ok('a rendered block carries the 隐藏 control naming its own block',
    full.text.includes(`<button type="button" class="pdfdesk-act pdfdesk-act-block"`
      + ` data-pdfdesk-action="hide-block" data-pdfdesk-address="${theoremA}" data-pdfdesk-block="blk-1"`
      + ` title="隐藏这一块" aria-label="隐藏这一块">`
      + actIcon('<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/>'
        + '<circle cx="12" cy="12" r="2.6"/><path d="M4 20 20 4"/>') + '</button>'), full.text?.slice(0, 900))
  ok('a canonical group row replaces the retired per-problem exercise stub and its hidden guide block',
    full.text.includes('pdfdesk-co--exercise" data-pdfdesk-address="thm-exr-3.1"')
    && full.text.includes('data-pdfdesk-action="open-exercise"')
    && !full.text.includes('习题题干条件') && !full.text.includes('blk-5'), full.text?.slice(0, 1200))
  ok('the full page draws one control per rendered block',
    (full.text.match(/class="pdfdesk-act pdfdesk-act-block"/gu) ?? []).length === 4,
    (full.text.match(/class="pdfdesk-act pdfdesk-act-block"/gu) ?? []).length)
  // Canonical group rows carry only the reserved synthetic viewer link, never
  // an old product stem; a user's own legacy product stays in 过往产物.
  ok('a note page links textbook groups via the reserved viewer link and never stamps an old product stem',
    (() => {
      const start = full.text.indexOf('<article class="pdfdesk-doc')
      const end = full.text.indexOf('</article>')
      const body = start < 0 || end < 0 ? '' : full.text.slice(start, end)
      const links = [...body.matchAll(/data-pdfdesk-link="([^"]+)"/gu)].map(match => match[1])
      return body.includes('data-pdfdesk-action="walk"') && links.length > 0
        && new Set(links).size === 1 && links.every(link => link === '__textbook-exercises__~s-1.3')
        && !body.includes('一本书 第一章')
    })(), (() => {
      const start = full.text.indexOf('<article class="pdfdesk-doc')
      const end = full.text.indexOf('</article>')
      const body = start < 0 || end < 0 ? '' : full.text.slice(start, end)
      return { links: [...body.matchAll(/data-pdfdesk-link="([^"]+)"/gu)].map(match => match[1]), old: body.includes('一本书 第一章'), walk: body.includes('data-pdfdesk-action="walk"') }
    })())
  ok('a same-document link to a rendered card stays a link',
    full.text.includes(`<a href="#addr-${sectionB}">看卡</a>`))
  ok('a same-document link with no target degrades to text',
    !full.text.includes('href="#addr-missing"') && full.text.includes('缺卡'))
  ok('heading ids keep their own shape, none is a card anchor',
    [...full.text.matchAll(/<h[1-4] id="([^"]+)"/gu)].every(match => !match[1].startsWith('addr-')))

  const fullTocStart = full.text.indexOf('<details class="pdfdesk-toc"')
  const fullTocEnd = fullTocStart < 0 ? -1 : full.text.indexOf('</details>', fullTocStart)
  const fullToc = fullTocStart < 0 || fullTocEnd < 0 ? '' : full.text.slice(fullTocStart, fullTocEnd)
  const fullTocHrefs = [...fullToc.matchAll(/<a href="#([^"]+)"/gu)].map(match => match[1])
  const fullIds = new Set([...full.text.matchAll(/ id="([^"]+)"/gu)].map(match => match[1]))
  ok('the note page TOC lists both sections, the theorem card and the linked textbook group',
    fullToc.includes('§1.1 集合') && fullToc.includes('§1.2 映射论')
    && fullToc.includes('定理 1.1') && fullToc.includes('习题三')
    && fullToc.includes('data-pdfdesk-link="__textbook-exercises__~s-1.3"'), fullToc)
  ok('the note TOC nests the theorem card under its section',
    fullToc.indexOf('§1.1 集合') < fullToc.indexOf('定理 1.1')
    && fullToc.indexOf('定理 1.1') < fullToc.indexOf('§1.2 映射论')
    && fullToc.indexOf('§1.2 映射论') < fullToc.indexOf('§1.3 习题')
    && fullToc.indexOf('§1.3 习题') < fullToc.indexOf('习题三'), fullToc)
  ok('every non-action note TOC link targets an id the page actually rendered; the group row is an action link',
    fullTocHrefs.length === 4 && fullTocHrefs.every(href => fullIds.has(href))
    && (fullToc.match(/data-pdfdesk-action="open-exercise"/gu) ?? []).length === 1,
    { fullTocHrefs, ids: [...fullIds] })
  ok('the note TOC links the theorem card to its addr anchor and the exercise group through 章节习题',
    fullTocHrefs.includes(`addr-${theoremA}`) && !fullTocHrefs.includes(`addr-${exerciseA}`)
    && (fullToc.split('href="#addr-').length - 1) === 1
    && fullToc.includes('href="#" data-pdfdesk-action="open-exercise"'), fullTocHrefs)
  ok('the note TOC lists no derivation or gap card',
    !fullToc.includes('已剪枝') && !fullToc.includes('证明（')
    && !fullToc.includes('推导') && !fullToc.includes('问题'), fullToc)

  const polished = await noteHtml(harness, { query: '?book=book1&code=c01&view=polished' })
  ok('polished answers 200 HTML', polished.statusCode === 200 && polished.text.startsWith('<!doctype html'),
    { status: polished.statusCode, body: polished.json })
  ok('polished keeps the visible card', polished.text.includes('可见条件甲'))
  ok('polished drops the hidden card', !polished.text.includes('整枝隐藏卡'))
  ok('polished drops the tombstoned card', !polished.text.includes('整枝删除卡'))
  ok('polished marks nothing 已剪枝', !polished.text.includes('已剪枝'))
  // 2026-12-13: the note page is the chapter's skeleton, so every section is in
  // the index even when its only card was pruned in this view; its heading now
  // also carries the 生成本节 button.
  ok('polished keeps the heading of a section whose only card was pruned',
    polished.text.includes('<h2 id="1-2-映射论">§1.2 映射论<button type="button" class="pdfdesk-sec-act"'),
    polished.text?.slice(0, 600))
  const polishedTocStart = polished.text.indexOf('<details class="pdfdesk-toc"')
  const polishedTocEnd = polishedTocStart < 0 ? -1 : polished.text.indexOf('</details>', polishedTocStart)
  const polishedToc = polishedTocStart < 0 || polishedTocEnd < 0 ? '' : polished.text.slice(polishedTocStart, polishedTocEnd)
  // The skeleton lists a 待写 section; only the card anchor stays out.
  ok('the polished TOC lists that waiting section and links no card of it',
    polishedToc.includes('§1.1 集合') && polishedToc.includes('§1.2 映射论')
    && !polishedToc.includes(`href="#addr-${sectionB}"`), polishedToc)
  ok('the polished TOC still links the theorem card and the canonical exercise group',
    polishedToc.includes(`href="#addr-${theoremA}"`) && !polishedToc.includes(`href="#addr-${exerciseA}"`)
    && polishedToc.includes('习题三') && polishedToc.includes('data-pdfdesk-link="__textbook-exercises__~s-1.3"'), polishedToc)
  ok('polished degrades a link to a pruned card',
    !polished.text.includes(`href="#addr-${sectionB}"`) && polished.text.includes('看卡'))
  ok('polished drops the retired hidden exercise body; the collected group row still links it',
    !polished.text.includes('习题题干条件') && !polished.text.includes(`id="addr-${exerciseA}"`)
    && polished.text.includes('打开《章节习题 · 习题三》'),
    polished.text?.slice(0, 900))
  ok('polished draws 隐藏 for a visible block and no control for a hidden one',
    (() => {
      const start = polished.text.indexOf('<article class="pdfdesk-doc')
      const end = polished.text.indexOf('</article>')
      const body = start < 0 || end < 0 ? '' : polished.text.slice(start, end)
      return body !== ''
        && body.includes(`data-pdfdesk-action="hide-block" data-pdfdesk-address="${theoremA}" data-pdfdesk-block="blk-1"`)
        && !body.includes('data-pdfdesk-action="restore-block"')
        && !body.includes('data-pdfdesk-block="blk-5"')
        && !body.includes('pdfdesk-hidden')
    })(), polished.text?.slice(0, 900))
  ok('the two views are different documents', !full.bytes.equals(polished.bytes))

  const again = await noteHtml(harness, { query: '?book=book1&code=c01&view=full' })
  ok('the same projection is byte-identical on a second request', full.bytes.equals(again.bytes))
  ok('the route did not rewrite the notebook',
    (await readFile(notebookFile(library, 'book1', 'c01'), 'utf8')) === notebookBefore)
  ok('the route did not rewrite the source record',
    (await readFile(sourceFile(library, 'book1', 'c01'), 'utf8')) === sourceBefore)
}

/* ----------------------------------------- the quoted card (2026-12-13) -- */
{
  // 2026-12-13: a theorem/definition card is the book's own text plus a short
  // `name`; the saved page must print the whole quote (one callout, bold kept)
  // and no 条件/结论 rows, and its title and index carry the name.
  const harness = makeHarness()
  const quoted = await noteHtml(harness, { query: '?book=book1&code=c04' })
  const articleStart = quoted.text.indexOf('<article class="pdfdesk-doc')
  const articleEnd = quoted.text.indexOf('</article>')
  const quotedBody = articleStart < 0 || articleEnd < 0 ? '' : quoted.text.slice(articleStart, articleEnd)
  ok('a quoted card answers 200 HTML',
    quoted.statusCode === 200 && quoted.text.startsWith('<!doctype html'), quoted.json)
  ok('a quoted card renders the whole statement as one callout',
    (quoted.text.match(/class="pdfdesk-co pdfdesk-co--definition"/gu) ?? []).length === 1
    && quotedBody.includes('没有真子域，则称') && quotedBody.includes('<strong>素域</strong>')
    && quotedBody.includes('每个域都含唯一一个素域。'), quotedBody)
  ok('a quoted card prints no 条件/结论 rows',
    !quoted.text.includes('**条件**') && !quoted.text.includes('**结论**')
    && !quoted.text.includes('条件：') && !quoted.text.includes('结论：'), quotedBody)
  ok('the card title prints the short name', quoted.text.includes('定义 1.1 素域'), quotedBody)
  const quotedTocStart = quoted.text.indexOf('<details class="pdfdesk-toc"')
  const quotedTocEnd = quotedTocStart < 0 ? -1 : quoted.text.indexOf('</details>', quotedTocStart)
  const quotedToc = quotedTocStart < 0 || quotedTocEnd < 0 ? '' : quoted.text.slice(quotedTocStart, quotedTocEnd)
  ok('the index links the quoted entry by its named label',
    quotedToc.includes('定义 1.1 素域') && quotedToc.includes(`href="#addr-${quotedTheorem.id}"`), quotedToc)
  ok('a quoted card still draws one block control, like an old card',
    (quoted.text.match(/class="pdfdesk-act pdfdesk-act-block"/gu) ?? []).length === 1)
}

/* ------------------------------ the grouped 习题 page (2026-12-13) -- */
{
  const harness = makeHarness()
  const grouped = await noteHtml(harness, { query: '?book=book1&code=c05' })
  const groupedBody = articleHtml(grouped.text)
  const groupedToc = tocHtmlOf(grouped.text)
  ok('a chapter with a produced exercise page answers 200 HTML',
    grouped.statusCode === 200 && grouped.text.startsWith('<!doctype html'), grouped.json)
  // One row stands for the whole product: the card is the control that opens it,
  // and it draws no 按例子的证明 / 生成习题 buttons (it is no 条目).
  ok('the group prints one row with the unified 章节习题 body line',
    groupedBody.includes('打开《章节习题 · 习题五》'), groupedBody)
  ok('the one group card is the exercise link and carries no entry buttons',
    (groupedBody.match(/class="pdfdesk-co pdfdesk-co--exercise"/gu) ?? []).length === 1
    && groupedBody.includes('<div class="pdfdesk-co pdfdesk-co--exercise" data-pdfdesk-address="thm-exr-1-s4.5"'
      + ' data-pdfdesk-action="open-exercise" data-pdfdesk-link="__textbook-exercises__~s-5">')
    && !groupedBody.includes('title="按例子的证明"'),
    groupedBody.slice(0, 1200))
  // 2026-12-17: when the exercise HTML/product exists, the linked group card is
  // only the whole-card opener; the old 生成解答 circle is intentionally absent.
  // (Unlinked/待写 exercise rows before a product exists still keep it.)
  const groupCardAt = groupedBody.indexOf('<div class="pdfdesk-co pdfdesk-co--exercise"')
  const groupCardEnd = groupedBody.indexOf('</div>', groupCardAt)
  const groupCard = groupCardAt < 0 || groupCardEnd < 0 ? '' : groupedBody.slice(groupCardAt, groupCardEnd)
  ok('the linked group card carries the card action and no 生成解答 circle',
    groupCard.includes('data-pdfdesk-action="open-exercise"')
    && groupCard.includes('data-pdfdesk-link="__textbook-exercises__~s-5"')
    && !groupCard.includes('data-pdfdesk-action="exercise-solve"')
    && !groupCard.includes('生成解答')
    && (groupCard.match(/class="pdfdesk-act"/gu) ?? []).length === 0,
    groupCard)
  ok('no covered problem renders its own entry or exercise body',
    !groupedBody.includes('被产品覆盖的习题正文')
    && (groupedBody.match(/pdfdesk-co--exercise/gu) ?? []).length === 1, groupedBody)
  ok('the reader\'s own Q&A at a covered address still renders',
    groupedBody.includes('读者在覆盖题上的疑问') && groupedBody.includes('读者自己的回答'), groupedBody)
  ok('the covered group is one index row that opens the product',
    groupedToc.includes('<li><a href="#" data-pdfdesk-action="open-exercise"'
      + ' data-pdfdesk-address="thm-exr-1-s4.5"'
      + ' data-pdfdesk-link="__textbook-exercises__~s-5" data-pdfdesk-text="习题五">习题五</a></li>'),
    groupedToc)
  ok('no covered problem is listed in the index one by one',
    !groupedToc.includes('习题 1') && !groupedToc.includes('习题 2'), groupedToc)
  ok('a foreign, damaged or mismatched sidecar contributes no row',
    !grouped.text.includes('习题六') && !grouped.text.includes('习题七') && !grouped.text.includes('习题八')
    && (grouped.text.match(/data-pdfdesk-action="open-exercise"/gu) ?? []).length === 2,
    (grouped.text.match(/data-pdfdesk-action="open-exercise"/gu) ?? []).length)
  ok('that page never lays an invisible anchor for a covered problem',
    !groupedBody.includes('pdfdesk-co--anchor" id="addr-thm-exr-1-s4.5"')
    && !groupedBody.includes('pdfdesk-co--anchor" id="addr-thm-exr-2-s4.5"'), groupedBody)
  ok('the TOC action row survives the page\'s self-link pass',
    groupedToc.includes('href="#"') && groupedToc.includes('data-pdfdesk-link='))
}

/* --------------------------------------------- the example 条目 (2026-12-14) -- */
{
  // 2026-12-14 (片 H, 片 II): an example is the headline plus the card's one
  // sentence, and the sentence folds — the headline stays, a click opens it.
  // It never prints the book's statement; the background prose belongs to 答疑.
  // A run of examples is one bigger card whose title row carries 全部收起/展开
  // (2026-12-14, T-103: the pill moved into the summary; a run of one has no
  // caption, so this single example shows only the pill).
  const harness = makeHarness()
  const page = await noteHtml(harness, { query: '?book=book1&code=c09' })
  const body = articleHtml(page.text)
  const exampleStart = body.indexOf('<details class="pdfdesk-co pdfdesk-co--example')
  const summaryEnd = exampleStart < 0 ? -1 : body.indexOf('</summary>', exampleStart)
  const cardEnd = summaryEnd < 0 ? -1 : body.indexOf('</details>', summaryEnd)
  const exampleBody = summaryEnd < 0 || cardEnd < 0 ? '' : body.slice(summaryEnd, cardEnd)
  ok('an example entry answers 200 HTML',
    page.statusCode === 200 && page.text.startsWith('<!doctype html'), page.json)
  ok('an example renders as one folded card, its 全部展开 pill in the title row',
    exampleStart >= 0 && !body.includes('class="pdfdesk-co-grouphead"')
    && body.includes('<span class="pdfdesk-co-title-text">例 9.1 迭代序列不收敛 · 第 1 页</span>')
    && body.includes('data-pdfdesk-action="toggle-example-group"'),
    body.slice(0, 900))
  ok('the headline carries the label and its page, and the body is the one sentence',
    body.includes('<summary class="pdfdesk-co-title"><span class="pdfdesk-co-title-text">例 9.1 迭代序列不收敛 · 第 1 页</span>')
    && exampleBody.includes('用 ')
    && body.includes('迭代，奇偶项在 ')
    && body.includes('之间跳，说明解唯一但迭代不收敛。'), body.slice(0, 900))
  ok('the example no longer quotes the book statement',
    !exampleBody.includes('研究初值问题')
    && !exampleBody.includes('<div class="pdfdesk-math-block">'), exampleBody)
  ok('an example prints no field row',
    !body.includes('最小对象') && !body.includes('条件：') && !body.includes('结论：'), body)
}

/* ---------------------------------------- the two answers (2026-12-14, 片 B) -- */
{
  // The page's two buttons (按例子的证明 / 生成习题's check) write their answer as a
  // block of the 条目, and the projection prints each one as a folded callout of
  // its own type. The card is closed by default, so the whole case is really
  // about the `<summary>`: the 重新生成 circle has to sit inside it, after the
  // title, or the reader could not press it without opening the answer first.
  const harness = makeHarness()
  const page = await noteHtml(harness, { query: '?book=book1&code=c10' })
  const body = articleHtml(page.text)
  const cardAt = slug => body.indexOf(`<details class="pdfdesk-co pdfdesk-co--${slug} pdfdesk-co--details"`)
  const walkCard = cardAt('proof')
  const checkCard = cardAt('answer')
  const summaryAt = start => {
    const end = start < 0 ? -1 : body.indexOf('</summary>', start)
    return start < 0 || end < 0 ? '' : body.slice(start, end)
  }
  ok('a chapter with the two answers answers 200 HTML',
    page.statusCode === 200 && page.text.startsWith('<!doctype html'), page.json)
  ok('the walk answer is one folded proof card and the check answer one folded answer card',
    walkCard >= 0 && checkCard > walkCard, { walkCard, checkCard, body: body.slice(0, 900) })
  ok('the walk card\'s summary names it and carries the answer-again circle',
    summaryAt(walkCard).includes('<summary class="pdfdesk-co-title">按例子的证明')
    && summaryAt(walkCard).includes('data-pdfdesk-action="answer-again"')
    && summaryAt(walkCard).includes('data-pdfdesk-answer="walk"')
    && summaryAt(walkCard).includes('data-pdfdesk-block="blk-1"')
    && summaryAt(walkCard).includes('aria-label="重新生成"'),
    summaryAt(walkCard))
  ok('the check card\'s summary names it and carries the answer-again circle too',
    summaryAt(checkCard).includes('<summary class="pdfdesk-co-title">检验理解')
    && summaryAt(checkCard).includes('data-pdfdesk-answer="check"')
    && summaryAt(checkCard).includes('data-pdfdesk-block="blk-2"'),
    summaryAt(checkCard))
  ok('the folded bodies are the blocks the two actions wrote',
    body.includes('按这个例子的写法') && body.includes('检验理解：为什么')
    && body.includes('对任意集合'), body.slice(0, 1200))
  // 片 E: the second 检验理解 block is one fence, and the page renders it as the
  // interactive panel — radios, a disabled 提交答案 button, a hidden answer key —
  // plus the one script that answers a press. No stored answer means no
  // `data-pdfdesk-quiz-answers`, so the quiz starts empty.
  ok('a check block whose text is a quiz fence renders the interactive panel',
    body.includes('<div class="pdfdesk-quiz" data-quiz>')
    && body.includes('<input type="radio" name="pdfdesk-quiz-1-q0" value="0"> 对')
    && body.includes('<button type="button" class="pdfdesk-quiz-submit" disabled>提交答案</button>')
    && body.includes('<div class="pdfdesk-quiz-key" hidden>')
    && !body.includes('data-pdfdesk-quiz-answers')
    && page.text.includes("'pdfdesk:quiz'"), body.slice(0, 900))
  // 片 H: the walk block whose text is one fence draws its numbered steps — the
  // first open, the rest folded — and its body keeps the formulas. No extra
  // script ships: the steps are plain details, opened for paper by the fixed
  // print helper that every note page already carries.
  ok('a walk block whose text is a walk fence renders its folded steps',
    body.includes('<div class="pdfdesk-walk">')
    && body.includes('<details class="pdfdesk-walk-step" open>')
    && body.includes('<summary class="pdfdesk-walk-title">1. 算出 α</summary>')
    && body.includes('<summary class="pdfdesk-walk-title">3. 回到一般</summary>')
    && /<div class="pdfdesk-walk-body">先取[^<]*<span class="katex"/u.test(body)
    && (page.text.match(/<script>/gu) ?? []).length === 5, body.slice(0, 400))
}

/* ---------------------------------------------------- empty notebook -- */
{
  const harness = makeHarness()
  const empty = await noteHtml(harness, { query: '?book=book1&code=c02' })
  ok('a chapter with no notebook answers 200, not 404', empty.statusCode === 200,
    { status: empty.statusCode, body: empty.json })
  ok('an unwritten chapter with real sections shows the new first screen with zero cards and the new reader',
    empty.text.includes('<section class="pdfdesk-ww"') && empty.text.includes('--ww-wall-a')
    && empty.text.includes('<b>0</b> 张卡片') && empty.text.includes('data-pdfdesk-reader')
    && empty.text.includes('data-note-view="full"') && empty.text.includes('data-reader-mode="section"'),
    empty.text.slice(0, 500))
  // 2026-12-13: an empty notebook renders the chapter's skeleton — every section
  // and every 条目 — so the page is useful before the model writes anything.
  ok('an empty notebook renders the chapter skeleton',
    empty.text.includes('<!doctype html') && empty.text.includes('待写')
    && !empty.text.includes('本章还没有笔记卡片'), empty.text?.slice(0, 500))
  ok('the skeleton page is still the framed note article, now with the reading-shell class',
    empty.text.includes('<article class="pdfdesk-doc') && empty.text.includes('pdfdesk-has-reader'), empty.text?.slice(0, 200))
  ok('the skeleton page anchors every waiting entry',
    empty.text.includes(`id="addr-${skeletonTheorem.id}"`)
    && empty.text.includes(`data-pdfdesk-address="${skeletonTheorem.id}"`), empty.text?.slice(0, 600))
  ok('a waiting entry is one dashed skeleton card with its printed label',
    empty.text.includes(`class="pdfdesk-co pdfdesk-co--theorem pdfdesk-co--skeleton" id="addr-${skeletonTheorem.id}"`)
    && empty.text.includes('待写'), empty.text?.slice(0, 900))
  ok('a waiting entry draws no entry actions',
    !empty.text.includes('title="按例子的证明"') && !empty.text.includes('title="生成习题"')
    && !empty.text.includes('<span class="pdfdesk-act-group"'))
  ok('every section heading carries the 生成本节 button',
    empty.text.includes(`data-pdfdesk-action="generate-section" data-pdfdesk-address="${skeletonSection.id}"`)
    && (empty.text.match(/data-pdfdesk-action="generate-section"/gu) ?? []).length === 2,
    (empty.text.match(/data-pdfdesk-action="generate-section"/gu) ?? []).length)
  ok('the empty notebook renders the complete table of contents',
    empty.text.includes('<details class="pdfdesk-toc"')
    && empty.text.includes('§2.1 未写的节') && empty.text.includes('定理 2.1'), empty.text?.slice(0, 600))
  ok('even the empty note page keeps the fixed bridge plus the reader controller',
    (empty.text.match(/<script>/gu) ?? []).length === 4 && empty.text.includes("'pdfdesk:focus-address'")
    && empty.text.includes('data-reader-ready'))
  const emptyPolished = await noteHtml(harness, { query: '?book=book1&code=c02&view=polished' })
  ok('the empty-chapter first screen stays in both projections and marks the requested view',
    !emptyPolished.bytes.equals(empty.bytes)
    && emptyPolished.text.includes('<section class="pdfdesk-ww"') && emptyPolished.text.includes('待写')
    && emptyPolished.text.includes('data-note-view="polished"')
    && empty.text.includes('data-note-view="full"'))
  ok('reading an absent notebook creates no file',
    await readFile(notebookFile(library, 'book1', 'c02'), 'utf8').catch(() => null) === null)
}

/* ---------------------------------------------------- missing source -- */
{
  const harness = makeHarness()
  const noSource = await noteHtml(harness, { query: '?book=book1&code=c03' })
  ok('a notebook with no source record still renders', noSource.statusCode === 200,
    { status: noSource.statusCode, body: noSource.json })
  ok('the source-less cards fall under 未归类',
    noSource.text.includes('无源未归类卡') && noSource.text.includes('未归类'), noSource.text?.slice(0, 400))
  ok('a source-less valid address gets no card anchor',
    noSource.statusCode === 200
    && !noSource.text.includes('id="addr-s-9.9"')
    && !noSource.text.includes('data-pdfdesk-address="s-9.9"'))
  ok('a source-less page has no table of contents',
    !noSource.text.includes('<details class="pdfdesk-toc"'), noSource.text?.slice(0, 400))
  ok('the source-less render writes no source record',
    await readFile(sourceFile(library, 'book1', 'c03'), 'utf8').catch(() => null) === null)
}

/* ------------------------------ in-memory skeleton (2026-12-13 fix) -- */
// The reported dead end: the reader bar's entry no longer runs the model on a
// chapter whose notebook has no card (T-76), so the page's per-section
// 「生成本节」 buttons are the only way a fresh chapter is ever written. The
// stored source record is derived data P4b writes on request, so a chapter the
// reader never opened had none, the projection fell back to the fixed empty
// state, and every press became a silent no-op. A chapter with a usable
// `text.md` must render its skeleton from the in-memory record instead.
{
  const IN_MEMORY_TEXT = [
    '## 第 1 页',
    '',
    '## 6.1 内存骨架',
    '',
    '定理 6.1 没有落盘解析记录的章节也要能出骨架。',
    '',
    '## 6.2 按钮仍在',
    '',
    '定义 6.2 第二条，够一页。',
  ].join('\n')
  await mkdir(chapterCacheDir(libraryDir, 'book1', 'c06'), { recursive: true })
  await writeFile(chapterTextPath(libraryDir, 'book1', 'c06'), IN_MEMORY_TEXT, 'utf8')
  const harness = makeHarness()
  const page = await noteHtml(harness, { query: '?book=book1&code=c06' })
  ok('a chapter with no derived source record still answers 200',
    page.statusCode === 200, { status: page.statusCode, body: page.json?.slice(0, 300) })
  ok('a chapter with no derived source record renders its skeleton',
    page.text.includes('待写') && !page.text.includes('本章还没有笔记卡片'), page.text?.slice(0, 400))
  const buttons = (page.text.match(/data-pdfdesk-action="generate-section"/gu) ?? []).length
  ok('the in-memory skeleton carries the per-section 生成本节 buttons', buttons === 2, buttons)
  ok('the in-memory skeleton lists the sections in its index',
    page.text.includes('§6.1 内存骨架') && page.text.includes('§6.2 按钮仍在'), page.text?.slice(0, 500))
  ok('rendering the in-memory skeleton writes no source record',
    await readFile(sourceFile(library, 'book1', 'c06'), 'utf8').catch(() => null) === null)
  // A chapter whose text cannot be made into an address space does not show a
  // bare empty notebook any more: the page is the whole outcome of a press that
  // starts no task, so it names the reason and the next step instead.
  const noText = await noteHtml(makeHarness(), { query: '?book=book1&code=c07' })
  ok('a chapter with no text explains why instead of the bare empty state',
    noText.text.includes('这一章还不能生成笔记')
    && noText.text.includes('先提取章节文本或完成 OCR')
    && !noText.text.includes('本章还没有笔记卡片'), noText.text?.slice(0, 400))

  // c08: a scan (`text.md` carries only the 本页无文本 markers) whose OCR
  // sidecar flags page 3 — a figure page the recogniser never completes. The
  // gate blocks by default, so the page says why and offers both ways out:
  // re-recognise page 3, or let the reader explicitly allow the current OCR
  // (2026-12-15 — the manual override button).
  const scanText = ['## 第 1 页', '', '（本页无文本，可能是扫描页）', '', '## 第 2 页', '', '（本页无文本，可能是扫描页）'].join('\n')
  const scanPaths = ocrPaths(libraryDir, 'book1', 'c08')
  await mkdir(scanPaths.dir, { recursive: true })
  await writeFile(chapterTextPath(libraryDir, 'book1', 'c08'), scanText, 'utf8')
  await writeFile(scanPaths.markdown, [
    '## 第 1 页', '', '## 1.1 集合', '', '定理 1.1 识别出来的定理。', '',
    '## 第 2 页', '', '推论 1.2 更多正文。',
  ].join('\n'), 'utf8')
  await writeFile(scanPaths.json, `${JSON.stringify({
    format: 1,
    quality: { text: 'ocr', coverage: 1, needsReview: [3] },
    pages: [{ page: 1 }, { page: 2 }],
  }, null, 2)}\n`, 'utf8')
  const scan = await noteHtml(makeHarness(), { query: '?book=book1&code=c08' })
  ok('a scan whose OCR needs review is still blocked by default and explains the refusal',
    scan.statusCode === 200 && scan.text.includes('这一章还不能生成笔记')
    && scan.text.includes('需要先完成 OCR'), { status: scan.statusCode, body: scan.text?.slice(0, 400) })
  ok('the explanation names the page that stands in the way',
    scan.text.includes('已识别 2 页') && scan.text.includes('第 3 页'), scan.text?.slice(0, 600))
  ok('the explanation offers no section buttons or index',
    !scan.text.includes('data-pdfdesk-action="generate-section"')
    && !scan.text.includes('<details class="pdfdesk-toc"'), scan.text?.slice(0, 400))
  // 2026-12-13: re-recognising exactly the truncated pages is the way out, and
  // the page it is explained on is where the reader is.
  ok('the explanation carries one re-ocr button naming the pages',
    scan.text.includes('data-pdfdesk-action="re-ocr"')
    && scan.text.includes('data-pdfdesk-pages="3"')
    && scan.text.includes('OCR 不完整，重新识别未识别的第 3 页'), scan.text?.slice(0, 700))
  ok('the blocked page carries the explicit allow override button',
    scan.text.includes('data-pdfdesk-action="allow-ocr"')
    && scan.text.includes('data-pdfdesk-text="仍然用当前 OCR 生成笔记"')
    && scan.text.includes('>仍然用当前 OCR 生成笔记</button>'), scan.text?.slice(-700))
  ok('a chapter that can be explained without OCR pages gets no button',
    !noText.text.includes('data-pdfdesk-action="re-ocr"')
    && !noText.text.includes('data-pdfdesk-action="allow-ocr"'), noText.text?.slice(0, 400))
  ok('explaining a scan writes nothing',
    await readFile(sourceFile(library, 'book1', 'c08'), 'utf8').catch(() => null) === null)
  // 2026-12-14: while the chapter's OCR job is running, a freshly rendered note
  // page (switching away and back) must draw the button disabled — the page's
  // DOM state alone is lost when the iframe is rebuilt.
  const runningHarness = makeHarness({ options: { ocr: { status: () => ({ state: 'running' }) } } })
  const running = await noteHtml(runningHarness, { query: '?book=book1&code=c08' })
  ok('a note page rendered while OCR runs marks its re-ocr button busy and disabled',
    running.statusCode === 200
      && running.text.includes('data-pdfdesk-action="re-ocr"')
      && running.text.includes('data-pdfdesk-pages="3" data-pdfdesk-text="OCR 不完整，重新识别未识别的第 3 页" disabled data-pdfdesk-busy="true" aria-busy="true">OCR 不完整，重新识别未识别的第 3 页</button>'),
    running.text?.slice(-700))
  const settledHarness = makeHarness({ options: { ocr: { status: () => ({ state: 'error', error: 'x' }) } } })
  const settled = await noteHtml(settledHarness, { query: '?book=book1&code=c08' })
  const settledButton = (settled.text.match(/<button[^>]*data-pdfdesk-action="re-ocr"[^>]*>/) ?? [''])[0]
  ok('a settled OCR job leaves the re-ocr button enabled',
    settled.statusCode === 200
      && settledButton.includes('data-pdfdesk-pages="3"')
      && settledButton.includes('data-pdfdesk-text="OCR 不完整，重新识别未识别的第 3 页"')
      && !settledButton.includes('data-pdfdesk-busy')
      && !settledButton.includes('disabled'), settledButton)

  // 2026-12-15: the reader presses 「仍然用当前 OCR 生成笔记」 → the Host records
  // the explicit allowance (ocr-allow.json, written by chapter-ocr accept) and
  // the same OCR now renders the chapter skeleton. The allow button is gone;
  // the re-ocr repair stays available on the usable page.
  await writeOcrAllow(libraryDir, 'book1', 'c08', JSON.parse(await readFile(scanPaths.json, 'utf8')))
  const allowed = await noteHtml(makeHarness(), { query: '?book=book1&code=c08' })
  ok('after the reader allows the current OCR the page becomes the chapter skeleton',
    allowed.statusCode === 200 && allowed.text.includes('§1.1 集合')
    && allowed.text.includes('定理 1.1') && allowed.text.includes('待写')
    && allowed.text.includes('data-pdfdesk-action="generate-section"'), allowed.text?.slice(0, 500))
  ok('the allowed page drops the allow button but keeps the titled re-ocr repair',
    !allowed.text.includes('data-pdfdesk-action="allow-ocr"')
    && allowed.text.includes('data-pdfdesk-action="re-ocr"')
    && allowed.text.includes('data-pdfdesk-pages="3"'), allowed.text?.slice(-500))
  ok('an allowed page no longer begins with the refusal',
    !allowed.text.includes('这一章还不能生成笔记'), allowed.text?.slice(0, 300))

  // H28: the c02 case — a chapter already has a source/skeleton from an earlier
  // OCR, then that OCR is blocked for pages the recogniser left empty. The
  // existing notes must still render, and the page must still carry the
  // re-OCR action; the old `unavailable` gate only covered an empty projection.
  await rm(ocrAllowPath(libraryDir, 'book1', 'c08'), { force: true })
  const c08Source = buildSourceRecord({
    book: 'book1', code: 'c08',
    text: await readFile(scanPaths.markdown, 'utf8'),
    provider: 'ocr', quality: 'ok', pdf: null,
  })
  await writeSource(library, 'book1', 'c08', c08Source)
  const existingNotesBlocked = await noteHtml(makeHarness(), { query: '?book=book1&code=c08' })
  ok('a blocked OCR with an existing chapter source keeps its notes and still offers the re-ocr page action',
    existingNotesBlocked.statusCode === 200
      && existingNotesBlocked.text.includes('1.1 集合')
      && !existingNotesBlocked.text.includes('这一章还不能生成笔记')
      && existingNotesBlocked.text.includes('data-pdfdesk-action="re-ocr"')
      && existingNotesBlocked.text.includes('data-pdfdesk-pages="3"')
      && existingNotesBlocked.text.includes('data-pdfdesk-text="OCR 不完整，重新识别未识别的第 3 页"')
      && !existingNotesBlocked.text.includes('data-pdfdesk-action="allow-ocr"'),
    {
      status: existingNotesBlocked.statusCode,
      section: existingNotesBlocked.text?.includes('1.1 集合'),
      reocr: existingNotesBlocked.text?.includes('data-pdfdesk-action="re-ocr"'),
      pages: existingNotesBlocked.text?.includes('data-pdfdesk-pages="3"'),
      allow: existingNotesBlocked.text?.includes('data-pdfdesk-action="allow-ocr"'),
      blockedText: existingNotesBlocked.text?.includes('这一章还不能生成笔记'),
      hasChapter: existingNotesBlocked.text?.includes('第 8 章'),
    })
  const readerAt = existingNotesBlocked.text.indexOf('class="pdfdesk-reader"')
  const firstSectionAt = existingNotesBlocked.text.indexOf('<section class="pdfdesk-reading-section')
  const reOcrAt = existingNotesBlocked.text.indexOf('data-pdfdesk-action="re-ocr"')
  ok('the reader puts the re-ocr page action in its preamble, before the first reading section',
    readerAt >= 0 && reOcrAt > readerAt && firstSectionAt > reOcrAt,
    { readerAt, reOcrAt, firstSectionAt })
}

/* ------------- sidecar-less exercise product discovered by its stem -- */
{
  const harness = makeHarness()
  const page = await noteHtml(harness, { query: '?book=book1&code=c11&view=full' })
  const body = articleHtml(page.text)
  ok('a source exercise section without any old artifact or sidecar still becomes a group link row through canonical collection',
    page.statusCode === 200
    && body.includes('打开《章节习题 · 习题一》')
    && body.includes('data-pdfdesk-link="__textbook-exercises__~s-11"')
    && body.includes('data-pdfdesk-action="open-exercise"'),
    body.slice(0, 900))
  ok('a linked group row no longer carries the removed 生成解答 circle or its exercise list',
    !body.includes('data-pdfdesk-action="exercise-solve"')
    && !body.includes('data-pdfdesk-exercises="thm-exr-1,thm-exr-2,thm-exr-3"'), body.slice(0, 900))
  ok('the covered problems print no per-problem 待写 row',
    (body.match(/pdfdesk-co--exercise/gu) ?? []).length === 1 && !body.includes('待写'), body.slice(0, 900))
}

/* ----------- note-html stays read-only when exercise HTML is ready -- */
{
  const harness = makeHarness()
  await writeFile(join(c05ArtifactDir, `${C05_STEM}.html`), '<!doctype html><html><body>习题五已就绪</body></html>', 'utf8')
  const before = await readFile(notebookFile(library, 'book1', 'c05'), 'utf8')
  const page = await noteHtml(harness, { query: '?book=book1&code=c05' })
  const after = await readFile(notebookFile(library, 'book1', 'c05'), 'utf8')
  const body = articleHtml(page.text)
  ok('GET note-html with an HTML-ready exercise product does not rewrite the notebook',
    page.statusCode === 200 && after === before, {
      status: page.statusCode,
      cardsBefore: JSON.parse(before).cards.map(item => [item.address, item.blocks.length]),
      cardsAfter: JSON.parse(after).cards.map(item => [item.address, item.blocks.length]),
    })
  ok('the read-only page still shows the single group summary with its problem count',
    body.includes('本节有 2 道习题 · 打开《章节习题 · 习题五》')
    && (body.match(/pdfdesk-co--exercise/gu) ?? []).length === 1
    && !body.includes('习题五 · 第 1 题'), body.slice(0, 1200))
}

/* ----------------------------------------------------------- bad input -- */
{
  const harness = makeHarness()
  const badView = await noteHtml(harness, { query: '?book=book1&code=c01&view=all' })
  ok('an unknown view is a 400 invalid-view',
    badView.statusCode === 400 && badView.json?.error?.code === 'invalid-view', badView.json)
  const upperView = await noteHtml(harness, { query: '?book=book1&code=c01&view=FULL' })
  ok('the view name is case-sensitive', upperView.statusCode === 400 && upperView.json?.error?.code === 'invalid-view',
    upperView.json)

  const badBook = await noteHtml(harness, { query: '?book=..%2Fbook1&code=c01' })
  ok('an invalid book is a 400 invalid-book',
    badBook.statusCode === 400 && badBook.json?.error?.code === 'invalid-book', badBook.json)
  const badCode = await noteHtml(harness, { query: '?book=book1&code=x' })
  ok('an invalid code is a 400 invalid-code',
    badCode.statusCode === 400 && badCode.json?.error?.code === 'invalid-code', badCode.json)
  const unknown = await noteHtml(harness, { query: '?book=book1&code=c99' })
  ok('an unknown chapter is a 404 unknown-chapter',
    unknown.statusCode === 404 && unknown.json?.error?.code === 'unknown-chapter', unknown.json)
}

/* ------------------------------------------------------- document ceiling -- */
{
  const harness = makeHarness({ options: { noteHtmlMaxHtml: 200 } })
  const tooBig = await noteHtml(harness, { query: '?book=book1&code=c01' })
  ok('a page over the configured ceiling is a 413 too-large',
    tooBig.statusCode === 413 && tooBig.json?.error?.code === 'too-large', tooBig.json)
}

await rm(libraryDir, { recursive: true, force: true })
console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
