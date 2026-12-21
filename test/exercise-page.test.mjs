/**
 * 习题页：Host 建骨架、模型只写解答（2026-12-14）。
 *
 *   node test/exercise-page.test.mjs
 *
 * The Host owns one 习题 page per group and the model only fills answers in, so
 * this file pins both halves of that contract:
 *
 *   - the pure half (`src/host/exercise-page.js`): which problems form a group,
 *     the stem every run of that group lands on, the page's Markdown (every
 *     problem's statement, its placeholder or its answer), the two sidecars and
 *     the four shapes of a model answer (a proper fence, a short marker, a bad
 *     address, a repeated address);
 *   - the route half (`createNoteRoutes`): `GET /pdfdesk/exercise-index` and
 *     `POST /pdfdesk/exercise-page` against a temp library — the page and its two
 *     sidecars as they land on disk, `ensure` never replacing an answer, the
 *     answers a second run merges in, and the damaged-input refusals.
 *
 * Plain Node, a temp library, no network, nothing written to the repository.
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/exercise-page
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { readHeadingAnchors } from '../src/host/artifact-addresses.js'
import { chapterArtifactDir, resolveChapter } from '../src/host/artifacts.js'
import { chapterCacheDir, chapterTextPath } from '../src/host/chapter-text.js'
import { buildSourceRecord } from '../src/host/chapter-source.js'
import { renderMarkdownHtml } from '../src/host/html-render.js'
import {
  buildExerciseAddresses,
  buildExerciseMarkdown,
  exerciseGroupsOf,
  exerciseHeadingCount,
  exerciseLabelFromStem,
  exerciseStemOf,
  inferredExerciseAnchors,
  MAX_STEM_CHARS,
  missingExerciseStatements,
  normalizeSolutionBody,
  parseSolutionsAnswer,
  parseSolutionsSidecar,
  readSolutions,
  serializeSolutionsSidecar,
  solutionsNameOf,
} from '../src/host/exercise-page.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'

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

/** Two JSON values are equal. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/* ------------------------------------------------------------- fixtures -- */

/** The chapter text one fixture chapter is parsed from (two sections, 2+2 problems). */
const CHAPTER_TEXT = [
  '## 第 1 页',
  '',
  '## 2.1 环与理想',
  '',
  '定义 1.1 设 $A$ 是一个环。',
  '',
  '习题',
  '',
  '1. 证明 $1+1=2$。',
  '2. 证明 $2+2=4$。',
  '',
  '## 第 2 页',
  '',
  '## 2.2 商域',
  '',
  '定义 2.1 设 $F$ 是一个域。',
  '',
  '习题',
  '',
  '1. 证明一个域是它自身的商域。',
  '2. 证明 $\\mathbb{Q}$ 是素域。',
].join('\n')

const SOURCE = buildSourceRecord({
  book: 'book1',
  code: 'c01',
  text: CHAPTER_TEXT,
  provider: 'text',
  quality: 'ok',
  pdf: null,
})

const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-exercise-page-'))
const dataDir = join(libraryDir, 'plugin-data')
const fragmentDir = join(libraryDir, '分片')
const artifactRoot = join(libraryDir, '产物')
const bookDir = join(fragmentDir, 'book1')
await mkdir(bookDir, { recursive: true })

const CHAPTERS = [
  { code: 'c01', title: '第五章', file: 'book1_c01_p1-2', from: 1, to: 2 },
  // c02 carries a page written the old way (a model's `article_pdf` product): its
  // proofs must survive the Host's first pass over the same group.
  { code: 'c02', title: '第五章', file: 'book1_c02_p1-2', from: 1, to: 2 },
]
for (const chapter of CHAPTERS) {
  await writeFile(join(bookDir, `${chapter.file}.pdf`), Buffer.from(`%PDF-1.4 ${chapter.code}`, 'utf8'))
  await mkdir(chapterCacheDir(libraryDir, 'book1', chapter.code), { recursive: true })
  await writeFile(chapterTextPath(libraryDir, 'book1', chapter.code), CHAPTER_TEXT, 'utf8')
}
const catalog = { books: [{ id: 'book1', dir: 'book1', title: '一本书', chapters: CHAPTERS }] }
const library = { id: 'lib', name: '测试库', libraryDir, fragmentDir, artifactDir: artifactRoot }

const c01Dir = chapterArtifactDir(library, 'book1', 'c01')
const c02Dir = chapterArtifactDir(library, 'book1', 'c02')
/** The stem both fixture groups share (book + chapter + label + 解答). */
const STEM_A = '一本书 第五章 习题一 解答'
const STEM_B = '一本书 第五章 习题二 解答'

/** A response object `sendJson`/`fail` can write to. */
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
      const text = Buffer.isBuffer(body) ? body.toString('utf8') : typeof body === 'string' ? body : ''
      response.text = text
      response.writableEnded = true
      try {
        response.json = JSON.parse(text)
      } catch {
        response.json = undefined
      }
    },
  }
  return response
}

/** The notes route harness, exactly the shape `createNoteRoutes` expects. */
function makeHarness() {
  const context = {
    config: { dataDir, toolsDir: join(dataDir, 'tools') },
    options: {},
    catalog: async () => catalog,
    activeLibrary: async () => library,
    chapterFromQuery: async url => {
      const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
      if (match.ok) return match
      return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
    },
    // The route reads its body through the same member the real context provides;
    // this harness hands the parsed record over directly.
    mutationBody: async request => JSON.parse(request.bodyText ?? '{}'),
  }
  const routes = createNoteRoutes(context)
  return {
    index: routes.find(item => item.path === '/pdfdesk/exercise-index'),
    page: routes.find(item => item.path === '/pdfdesk/exercise-page'),
    routes,
  }
}

/**
 * One `GET /pdfdesk/exercise-index`.
 * @param {object} harness - the notes route harness.
 * @param {string} query - query string, `?…`.
 * @returns {Promise<object>} the fake response.
 */
async function getIndex(harness, query) {
  const response = fakeResponse()
  await harness.index.handler(
    { method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } },
    response,
    new URL(`http://127.0.0.1/pdfdesk/exercise-index${query}`),
  )
  return response
}

/**
 * One `POST /pdfdesk/exercise-page`.
 * @param {object} harness - the notes route harness.
 * @param {object} body - the JSON body.
 * @returns {Promise<object>} the fake response.
 */
async function postPage(harness, body) {
  const response = fakeResponse()
  await harness.page.handler(
    {
      method: 'POST',
      headers: { host: '127.0.0.1:53276' },
      socket: { remoteAddress: '127.0.0.1' },
      bodyText: JSON.stringify(body),
    },
    response,
    new URL('http://127.0.0.1/pdfdesk/exercise-page'),
  )
  return response
}

/** The Markdown of one product, or '' when it is missing. */
function readProduct(dir, stem) {
  return readFile(join(dir, `${stem}.md`), 'utf8').catch(() => '')
}

/* --------------------------------------------------------------- groups -- */

{
  const groups = exerciseGroupsOf(SOURCE)
  same('the chapter has one group per section', groups.map(group => group.label), ['习题一', '习题二'])
  same('the first group is the first section\'s run, in book order',
    groups[0].addresses, ['thm-exr-1', 'thm-exr-2'])
  same('the second group is the second section\'s run, in book order',
    groups[1].addresses, ['thm-exr-1-s2.2', 'thm-exr-2-s2.2'])
  same('a problem carries the book\'s number, page, title and statement',
    groups[0].problems[0],
    { address: 'thm-exr-1', number: '1', page: 1, title: '习题 1', statement: '证明 $1+1=2$。' })
  same('a group names its section', groups.map(group => group.sectionId), ['s-2.1', 's-2.2'])
  ok('a problem keeps the statement verbatim, formulas included',
    groups[1].problems[1].statement === '证明 $\\mathbb{Q}$ 是素域。', groups[1].problems[1])
  same('a source with no sections has no exercise group', exerciseGroupsOf({ sections: [], theorems: [], proofs: [], figures: [], tables: [] }), [])
  same('a chapter without a source has no group', exerciseGroupsOf(null), [])
  // 2026-12-14 (user-reported): a printed block may end on the page the next
  // section opens at. 「习题一」 has 8 problems, and #8 sits on p16 where §2
  // starts; the page rule alone split the block into 习题一(7) + 习题二(1).
  const boundary = {
    sections: [
      { id: 's-1', number: '1', title: '第一节', page: 1, order: 0 },
      { id: 's-2', number: '2', title: '第二节', page: 16, order: 1 },
    ],
    theorems: [
      { id: 'thm-thm-1', kind: 'thm', number: '1', title: '定理', page: 2, statement: '定理。', proofId: '' },
      ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => ({
        id: `thm-exr-${n}`,
        kind: 'exr',
        number: String(n),
        title: `习题 ${n}`,
        page: n === 8 ? 16 : 13 + Math.floor(n / 3),
        statement: `第 ${n} 题。`,
        proofId: '',
      })),
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  const boundaryGroups = exerciseGroupsOf(boundary)
  same('a block that ends on the next section\'s page stays one group',
    boundaryGroups.map(group => ({ label: group.label, addresses: group.addresses })),
    [{ label: '习题一', addresses: ['thm-exr-1', 'thm-exr-2', 'thm-exr-3', 'thm-exr-4', 'thm-exr-5', 'thm-exr-6', 'thm-exr-7', 'thm-exr-8'] }])
}

/* ------------------------------------------ labels and fallback anchors -- */

{
  ok('a product stem names its 习题 label',
    exerciseLabelFromStem('卓里奇数分二 第十七章 习题一 解答') === '习题一'
    && exerciseLabelFromStem('习题 三 解答') === '习题三'
    && exerciseLabelFromStem('概率论习题集 第六章 章首练习 解答') === '章首练习'
    && exerciseLabelFromStem('没有编号的产物') === '')
  const fenced = [
    '# 标题',
    '',
    '## 1. 甲',
    '',
    '```',
    '## 不算',
    '```',
    '',
    '### 也不算',
    '',
    '## 2. 乙',
    '',
    '~~~',
    '## 也不算',
    '~~~',
  ].join('\n')
  same('the fallback counts top-level ## headings only, ignoring fences and ###', exerciseHeadingCount(fenced), 2)

  // Real c17 shape: 习题一 has 7 problems and #5–#7 sit on p7, where §2 opens.
  // The old one-hop inheritance moved #6/#7 to 习题二 (the run came out 5 + 13).
  const boundarySource = {
    sections: [
      { id: 's-1', number: '1', title: '一', page: 1, order: 0 },
      { id: 's-2', number: '2', title: '二', page: 7, order: 1 },
    ],
    theorems: [
      ...[1, 2, 3, 4, 5, 6, 7].map(n => ({
        id: `thm-exr-${n}`,
        kind: 'exr',
        number: String(n),
        title: '',
        page: n <= 4 ? 6 : 7,
        statement: `第 ${n} 题。`,
      })),
      { id: 'thm-exr-1-s2', kind: 'exr', number: '1', title: '', page: 20, statement: '第二节第 1 题。' },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
  const boundaryGroups = exerciseGroupsOf(boundarySource)
  same('three problems past a section boundary all stay in the printed run',
    boundaryGroups.map(group => ({ label: group.label, addresses: group.addresses.length })), [
      { label: '习题一', addresses: 7 },
      { label: '习题二', addresses: 1 },
    ])
  same('the stem label picks the same group and maps its addresses in page order',
    inferredExerciseAnchors(boundarySource, '书 第十七章 习题一 解答', 7).map(anchor => anchor.address),
    ['thm-exr-1', 'thm-exr-2', 'thm-exr-3', 'thm-exr-4', 'thm-exr-5', 'thm-exr-6', 'thm-exr-7'])
  same('a second label picks the second group',
    inferredExerciseAnchors(boundarySource, '书 第十七章 习题二 解答', 1).map(anchor => anchor.address),
    ['thm-exr-1-s2'])
  same('a mismatch on the named group pairs nothing', inferredExerciseAnchors(boundarySource, '书 习题一 解答', 6), [])
  same('a named group never falls through to the whole chapter',
    inferredExerciseAnchors(boundarySource, '书 习题一 解答', 8), [])
  same('a label-less stem keeps the whole-chapter count pairing',
    inferredExerciseAnchors(boundarySource, '无标号产物', 8).length, 8)
  same('the whole-chapter fallback still refuses a mismatch', inferredExerciseAnchors(boundarySource, '无标号产物', 7), [])
  same('no source or zero headings yields no anchors',
    [inferredExerciseAnchors(null, '书 习题一 解答', 7), inferredExerciseAnchors(boundarySource, '书 习题一 解答', 0)], [[], []])
}

/* ----------------------------------------------------------------- stem -- */

{
  ok('the stem is book, chapter, label and 解答, single-spaced',
    exerciseStemOf('一本书', '第五章', '习题一') === STEM_A, exerciseStemOf('一本书', '第五章', '习题一'))
  ok('a missing part never leaves a double space',
    exerciseStemOf('一本书', '', '习题一') === '一本书 习题一 解答', exerciseStemOf('一本书', '', '习题一'))
  ok('a forbidden file-name character becomes a space, never an underscore',
    exerciseStemOf('代数学/基础', '第五章: 环', '习题一') === '代数学 基础 第五章 环 习题一 解答',
    exerciseStemOf('代数学/基础', '第五章: 环', '习题一'))
  ok('runs of whitespace collapse into one space',
    exerciseStemOf('  一本   书 ', '第五章', '习题一') === '一本 书 第五章 习题一 解答',
    exerciseStemOf('  一本   书 ', '第五章', '习题一'))
  const long = exerciseStemOf('一本书'.repeat(20), '第五章'.repeat(10), '习题一')
  ok('an over-long stem is cut to the ceiling and keeps its 解答 suffix',
    Array.from(long).length === MAX_STEM_CHARS && long.endsWith('解答'), { length: Array.from(long).length, long })
  ok('the same group always lands on the same stem',
    exerciseStemOf('一本书', '第五章', '习题一') === exerciseStemOf('一本书', '第五章', '习题一'))
  ok('a stem is never empty', exerciseStemOf('', '', '') === '习题解答', exerciseStemOf('', '', ''))
  ok('the two groups of one chapter get two different stems', STEM_A !== STEM_B && STEM_B.includes('习题二'))
  // The note page discovers a produced exercise page by the 习题 number in its
  // stem (`routes/notes.js` EXERCISE_LABEL); a stem the Host writes must match
  // that rule or the group row could never turn into the product card.
  ok('the stem carries the 习题 number the note page discovers products by',
    /习题\s*([一二三四五六七八九十百零〇]+)/u.test(STEM_A)
    && /习题\s*([一二三四五六七八九十百零〇]+)/u.test(exerciseStemOf('代数学/基础', '第十九章', '习题六')),
    exerciseStemOf('代数学/基础', '第十九章', '习题六'))
}

/* ------------------------------------------------------------- markdown -- */

{
  const groups = exerciseGroupsOf(SOURCE)
  const skeleton = buildExerciseMarkdown(groups[0])
  ok('every problem of the group is one `##` section, in book order',
    skeleton.includes('## 第 1 题') && skeleton.includes('## 第 2 题')
    && skeleton.indexOf('## 第 1 题') < skeleton.indexOf('## 第 2 题'), skeleton)
  ok('every problem prints its statement inside a `::: stmt` box verbatim',
    skeleton.includes('::: stmt\n证明 $1+1=2$。\n:::')
    && skeleton.includes('::: stmt\n证明 $2+2=4$。\n:::'), skeleton)
  ok('a problem without an answer prints one 解答待生成 line and no 证明 box',
    skeleton.includes('（解答待生成）') && !skeleton.includes('::: prf'), skeleton)
  const solved = buildExerciseMarkdown(groups[0], new Map([['thm-exr-1', '因为 $1+1=2$。']]))
  ok('an answer replaces the placeholder inside a `::: prf` box',
    solved.includes('::: prf\n因为 $1+1=2$。\n:::')
    && solved.indexOf('（解答待生成）') > solved.indexOf('## 第 2 题'), solved)
  ok('the unanswered problem of the same page keeps its placeholder',
    (solved.match(/（解答待生成）/gu) ?? []).length === 1, solved)
  const fromObject = buildExerciseMarkdown(groups[0], { 'thm-exr-2': '第二题的解答。' })
  ok('a plain object of answers is accepted as well as a Map',
    fromObject.includes('::: prf\n第二题的解答。\n:::'), fromObject)
  // A `##` inside an answer would be counted as one of the page's own problem
  // headings — the address sidecar numbers those, so the next problem would get
  // this answer's address and every anchor after it would shift. A leading
  // heading is the page's own title repeated (the old protocol), so it goes;
  // anything deeper keeps its heading one level down instead.
  const headingBody = buildExerciseMarkdown(groups[0], new Map([['thm-exr-1', '## 第 1 题\n先算。']]))
  ok('a leading heading never reaches the page as a second `##`',
    headingBody.includes('::: prf\n先算。\n:::')
    && (headingBody.match(/^## /gmu) ?? []).length === groups[0].problems.length, headingBody)
  const innerHeading = buildExerciseMarkdown(groups[0], new Map([['thm-exr-1', '先算。\n\n## 第一步\n再算。']]))
  ok('an inner heading is demoted so it counts for nothing',
    innerHeading.includes('### 第一步')
    && (innerHeading.match(/^## /gmu) ?? []).length === groups[0].problems.length, innerHeading)
  // The answer contract shows one `## 第 N 题` line per segment; that is the
  // page's own heading, so the page must not print it twice.
  const repeated = buildExerciseMarkdown(groups[0], new Map([['thm-exr-1', '## 第 1 题\n\n由环的定义，$1+1=2$。']]))
  ok('a segment that repeats the problem heading keeps only the page\'s copy',
    (repeated.match(/^## 第 1 题$/gmu) ?? []).length === 1
    && repeated.includes('::: prf\n由环的定义，$1+1=2$。\n:::')
    && (repeated.match(/^## /gmu) ?? []).length === groups[0].problems.length, repeated)
  // The chat contract asks the model to write the page's own `::: prf` boxes; a
  // model that copies them into the fence must not nest a second box.
  const boxed = buildExerciseMarkdown(groups[0], new Map([[
    'thm-exr-1',
    '::: prf\n## 第 1 题\n\n由环的定义，$1+1=2$。\n:::',
  ]]))
  ok('an answer that arrives in its own proof box is unwrapped, not nested',
    (boxed.match(/^::: prf$/gmu) ?? []).length === 1
    // Two 题干 boxes (one per problem) plus the one 证明 box.
    && (boxed.match(/^:::$/gmu) ?? []).length === 3
    && boxed.includes('::: prf\n由环的定义，$1+1=2$。\n:::')
    && !boxed.includes('###'), boxed)
  // Idempotent for old sidecar data: a stored body that still carries heading
  // and box projects to the same page as an already-normalized one.
  const dirtyBody = buildExerciseMarkdown(groups[0], new Map([['thm-exr-1', '## 第 1 题\n::: prf\n由环的定义，$1+1=2$。\n:::']]))
  const cleanBody = buildExerciseMarkdown(groups[0], new Map([['thm-exr-1', '由环的定义，$1+1=2$。']]))
  ok('a stored body with heading and box projects exactly like a clean one',
    dirtyBody === cleanBody
    && (dirtyBody.match(/^::: prf$/gmu) ?? []).length === 1
    && (dirtyBody.match(/^## 第 1 题$/gmu) ?? []).length === 1, dirtyBody)
  // One answer must never be able to break the page's own box: an opener with no
  // closer would eat the problems after it, a stray closer would end the page's
  // box early. A pair the answer wrote on purpose stays.
  const halfBoxBody = buildExerciseMarkdown(groups[0], new Map([['thm-exr-1', '::: prf\n只写了开头。']]))
  ok('an unmatched box line never escapes into the page',
    halfBoxBody.includes('::: prf\n只写了开头。\n:::')
    // One 证明 box (the page's own) and the two 题干 boxes, nothing else.
    && (halfBoxBody.match(/^::: prf$/gmu) ?? []).length === 1
    && (halfBoxBody.match(/^:::$/gmu) ?? []).length === 3, halfBoxBody)
  const nestedBody = buildExerciseMarkdown(groups[0], new Map([['thm-exr-1', '::: note\n旁注。\n:::\n\n正文。']]))
  ok('a balanced box an answer wrote on purpose is kept',
    nestedBody.includes('::: note\n旁注。\n:::'), nestedBody)
  const headings = (skeleton.match(/^## /gmu) ?? []).length
  ok('the page has exactly one `##` heading per problem',
    headings === groups[0].problems.length, { headings, problems: groups[0].problems.length })
  const partial = skeleton.replace('## 第 2 题', '## 第 3 题')
  same('only the problems the page has not got are reported missing',
    missingExerciseStatements(partial, groups[0]).map(problem => problem.address), ['thm-exr-2'])
  same('a page without headings is missing every problem',
    missingExerciseStatements('', groups[0]).length, 2)
  same('a page that has every heading is missing nothing',
    missingExerciseStatements(skeleton, groups[0]), [])
}

/* ---------------------------------------------------------------- names -- */

{
  same('the answer sidecar replaces the Markdown extension', solutionsNameOf('一本书 习题一 解答.md'), '一本书 习题一 解答.solutions.json')
  same('a .markdown product names its sidecar the same way', solutionsNameOf('a.markdown'), 'a.solutions.json')
  same('a name that is not Markdown has no sidecar', solutionsNameOf('a.pdf'), '')
}

/* -------------------------------------------------------------- sidecar -- */

{
  const payload = {
    book: 'book1',
    code: 'c01',
    stem: STEM_A,
    items: [
      { address: 'thm-exr-1', body: '第一题的解答。', updatedAt: '2026-12-14T00:00:00.000Z' },
      { address: 'thm-exr-2', body: '第二题的解答。', updatedAt: '2026-12-14T00:00:00.000Z' },
    ],
  }
  const text = serializeSolutionsSidecar(payload)
  const expected = { book: 'book1', code: 'c01', stem: STEM_A }
  same('the written sidecar reads back unchanged', parseSolutionsSidecar(text, expected), payload.items)
  const parsed = JSON.parse(text)
  ok('the sidecar names its format, product and answers',
    parsed.format === 1 && parsed.book === 'book1' && parsed.code === 'c01' && parsed.stem === STEM_A,
    parsed)
  same('bad JSON reads as no answers', parseSolutionsSidecar('{ not json', expected), [])
  same('another format reads as no answers', parseSolutionsSidecar(JSON.stringify({ ...parsed, format: 2 }), expected), [])
  same('another book reads as no answers', parseSolutionsSidecar(text, { ...expected, book: 'book2' }), [])
  same('another stem reads as no answers', parseSolutionsSidecar(text, { ...expected, stem: '别的' }), [])
  same('a non-array items reads as no answers', parseSolutionsSidecar(JSON.stringify({ ...parsed, items: {} }), expected), [])
  const messy = serializeSolutionsSidecar({
    book: 'book1',
    code: 'c01',
    stem: STEM_A,
    items: [
      { address: 'not an address', body: 'x', updatedAt: '' },
      { address: 'thm-exr-1', body: '   ', updatedAt: '' },
      { address: 'thm-exr-1', body: '留下这个。', updatedAt: 't1' },
      { address: 'thm-exr-1', body: '重复的丢掉。', updatedAt: 't2' },
    ],
  })
  same('only a well-formed answer is serialized, the first one winning',
    parseSolutionsSidecar(messy, expected), [{ address: 'thm-exr-1', body: '留下这个。', updatedAt: 't1' }])
  const addresses = buildExerciseAddresses({
    book: 'book1',
    code: 'c01',
    addresses: ['thm-exr-1', 'thm-exr-2', 'thm-exr-1', 'bad address'],
    source: { size: 12, mtimeMs: 34 },
  })
  same('the address sidecar numbers the problems by position',
    addresses.items, [{ headingIndex: 0, address: 'thm-exr-1' }, { headingIndex: 1, address: 'thm-exr-2' }])
  ok('the address sidecar names the Markdown it describes',
    addresses.format === 1 && addresses.book === 'book1' && addresses.code === 'c01'
    && addresses.source.size === 12 && addresses.source.mtimeMs === 34, addresses)
  same('a missing answer sidecar reads as no answers', await readSolutions(join(libraryDir, 'nope.json'), expected), [])
}

/* --------------------------------------------------------------- answer -- */

{
  const standard = [
    '两题都做完了。',
    '',
    '```pdfdesk-solutions',
    '<!-- 地址：thm-exr-1 -->',
    '由环的定义，$1+1=2$。',
    '',
    '<!-- 地址：thm-exr-2 -->',
    '由结合律，$2+2=(1+1)+(1+1)=4$。',
    '```',
  ].join('\n')
  same('a fenced answer with 地址 markers reads as one answer per problem',
    parseSolutionsAnswer(standard),
    [{ address: 'thm-exr-1', body: '由环的定义，$1+1=2$。' },
      { address: 'thm-exr-2', body: '由结合律，$2+2=(1+1)+(1+1)=4$。' }])
  const shortMark = ['```pdfdesk-solutions', '<!-- thm-exr-1 -->', '短标记也认。', '```'].join('\n')
  same('a bare `<!-- address -->` marker is accepted too',
    parseSolutionsAnswer(shortMark), [{ address: 'thm-exr-1', body: '短标记也认。' }])
  same('no fence means no answers',
    parseSolutionsAnswer('我写了第一题：$1+1=2$。'), [])
  const bad = [
    '```pdfdesk-solutions',
    '<!-- 地址：不是地址 -->',
    '这段不属于任何一题。',
    '',
    '<!-- 地址：thm-exr-2 -->',
    '第二题的解答。',
    '```',
  ].join('\n')
  same('an answer under an invalid address is dropped, the next one kept',
    parseSolutionsAnswer(bad), [{ address: 'thm-exr-2', body: '第二题的解答。' }])
  const repeated = [
    '```pdfdesk-solutions',
    '<!-- 地址：thm-exr-1 -->',
    '第一版。',
    '<!-- 地址：thm-exr-1 -->',
    '改过的版本。',
    '```',
  ].join('\n')
  same('a repeated address keeps the last body',
    parseSolutionsAnswer(repeated), [{ address: 'thm-exr-1', body: '改过的版本。' }])
  const emptyBody = ['```pdfdesk-solutions', '<!-- 地址：thm-exr-1 -->', '```'].join('\n')
  same('an answer with no body is dropped', parseSolutionsAnswer(emptyBody), [])
  const unclosed = ['```pdfdesk-solutions', '<!-- 地址：thm-exr-1 -->', '没写完'].join('\n')
  same('an unclosed fence is no fence', parseSolutionsAnswer(unclosed), [])
  const outside = ['<!-- 地址：thm-exr-1 -->', '围栏外的文字。'].join('\n')
  same('a marker outside a fence carries nothing', parseSolutionsAnswer(outside), [])
  // The old protocol asked for the page's own furniture inside each segment
  // (`## 第 N 题`, a `::: prf` box); the sidecar keeps the answer's Markdown only,
  // so every shape lands on the same body — the chat contract now forbids these
  // lines, and this is the fallback for a model that writes them anyway.
  const withHeading = ['```pdfdesk-solutions', '<!-- 地址：thm-exr-1 -->', '## 第 1 题', '由环的定义，$1+1=2$。', '```'].join('\n')
  same('a segment that opens with its problem heading is stored without it',
    parseSolutionsAnswer(withHeading), [{ address: 'thm-exr-1', body: '由环的定义，$1+1=2$。' }])
  const withBox = ['```pdfdesk-solutions', '<!-- 地址：thm-exr-1 -->', '::: prf', '由环的定义，$1+1=2$。', ':::', '```'].join('\n')
  same('a segment that wraps itself in a proof box is stored without the box',
    parseSolutionsAnswer(withBox), [{ address: 'thm-exr-1', body: '由环的定义，$1+1=2$。' }])
  const withBoth = [
    '```pdfdesk-solutions',
    '<!-- 地址：thm-exr-1 -->',
    '## 第 1 题',
    '::: prf',
    '由环的定义，$1+1=2$。',
    ':::',
    '<!-- 地址：thm-exr-2 -->',
    '::: prf',
    '## 第 2 题',
    '由结合律，$2+2=4$。',
    ':::',
    '```',
  ].join('\n')
  same('heading and box are stripped in either order',
    parseSolutionsAnswer(withBoth),
    [{ address: 'thm-exr-1', body: '由环的定义，$1+1=2$。' },
      { address: 'thm-exr-2', body: '由结合律，$2+2=4$。' }])
  const padded = ['```pdfdesk-solutions', '<!-- 地址：thm-exr-1 -->', '', '## 第 1 题', '', '由环的定义。', '', '```'].join('\n')
  same('a heading on its own line, blank lines around it, still leaves the answer',
    parseSolutionsAnswer(padded), [{ address: 'thm-exr-1', body: '由环的定义。' }])
  // The body is the answer, not half a box: a missing closing `:::` is not a
  // wrapper to strip, so the text stays as written.
  const halfBox = ['```pdfdesk-solutions', '<!-- 地址：thm-exr-1 -->', '::: prf', '只写了开头。', '```'].join('\n')
  same('half a box is left as written',
    parseSolutionsAnswer(halfBox), [{ address: 'thm-exr-1', body: '::: prf\n只写了开头。' }])
  ok('normalizing a stored body twice changes nothing',
    normalizeSolutionBody(normalizeSolutionBody('## 第 1 题\n::: prf\n正文。\n:::')) === '正文。'
    && normalizeSolutionBody('正文。') === '正文。'
    && normalizeSolutionBody('') === '', normalizeSolutionBody('## 第 1 题\n::: prf\n正文。\n:::'))
  // 2026-12-14: the page already prints the answer inside its 证明 box, so an
  // answer that opens with its own 解 label must lose that label — otherwise the
  // handout renderer draws a second folded 解 row under an empty 证明.
  ok('a leading 解 label is stripped, the answer’s own words stay',
    normalizeSolutionBody('**解**：按定义，$a=b$。') === '按定义，$a=b$。'
    && normalizeSolutionBody('解: 按定义。') === '按定义。'
    && normalizeSolutionBody('解：') === ''
    && normalizeSolutionBody('解（ii）：按定义。') === '按定义。'
    && normalizeSolutionBody('先用归纳法。') === '先用归纳法。',
    normalizeSolutionBody('**解**：按定义，$a=b$。'))
  // 2026-12-17: legacy handouts write `**解.**` / `**解**` / `**分析**` (with or
  // without punctuation), and the shared renderer folds every one of those lead
  // words. All must lose only the label at the head of the answer; `**解**释`
  // is prose, not a label.
  ok('legacy 解. / 解 / 分析 / 证明 labels are stripped, a bold word inside prose is not',
    normalizeSolutionBody('**解.** 在 $R$ 上取 Picard 序列。') === '在 $R$ 上取 Picard 序列。'
    && normalizeSolutionBody('**解** 取坐标轴。') === '取坐标轴。'
    && normalizeSolutionBody('**解：** 由定义。') === '由定义。'
    && normalizeSolutionBody('**解（ii）**：按定义。') === '按定义。'
    && normalizeSolutionBody('**分析** 导线作整体平动。') === '导线作整体平动。'
    && normalizeSolutionBody('**证明**\n\n由归纳法。') === '由归纳法。'
    && normalizeSolutionBody('解. 由公式得。') === '由公式得。'
    && normalizeSolutionBody('**解**释一下。') === '**解**释一下。',
    JSON.stringify([
      normalizeSolutionBody('**解.** 在 $R$ 上取 Picard 序列。'),
      normalizeSolutionBody('**解** 取坐标轴。'),
      normalizeSolutionBody('**解：** 由定义。'),
      normalizeSolutionBody('**分析** 导线作整体平动。'),
      normalizeSolutionBody('**解**释一下。'),
    ]))
}

/* ---------------------------------------------------------------- routes -- */

{
  const harness = makeHarness()
  ok('the notes domain gains the two exercise routes',
    harness.index !== undefined && harness.page !== undefined,
    harness.routes.map(item => item.path))

  const wrongMethod = await postPage(harness, {})
  ok('an index request is a GET; a POST body is not offered to it',
    wrongMethod.statusCode === 400, wrongMethod.json)

  const unknownChapter = await getIndex(harness, '?book=nope&code=c99&address=thm-exr-1')
  ok('an unknown chapter is a 404 unknown-chapter',
    unknownChapter.statusCode === 404 && unknownChapter.json?.error?.code === 'unknown-chapter', unknownChapter.json)

  const noName = await getIndex(harness, '?book=book1&code=c01')
  ok('an index request without an address or section is a 400 bad-address',
    noName.statusCode === 400 && noName.json?.error?.code === 'bad-address', noName.json)

  const badAddress = await getIndex(harness, '?book=book1&code=c01&address=not%20an%20address')
  ok('a malformed address is a 400 bad-address',
    badAddress.statusCode === 400 && badAddress.json?.error?.code === 'bad-address', badAddress.json)

  const unknownGroup = await getIndex(harness, '?book=book1&code=c01&address=thm-exr-9')
  ok('an address outside every group is a 404 unknown-exercise',
    unknownGroup.statusCode === 404 && unknownGroup.json?.error?.code === 'unknown-exercise', unknownGroup.json)

  const index = await getIndex(harness, '?book=book1&code=c01&address=thm-exr-1')
  ok('a known address answers its group and its problems',
    index.statusCode === 200 && index.json?.ok === true, index.json)
  same('the group names its label, section, stem and run',
    index.json?.group,
    { label: '习题一', sectionId: 's-2.1', stem: STEM_A, addresses: ['thm-exr-1', 'thm-exr-2'] })
  same('every problem is answered with its statement, number, page and answer state',
    index.json?.problems,
    [
      { address: 'thm-exr-1', number: '1', page: 1, title: '习题 1', statement: '证明 $1+1=2$。', hasSolution: false },
      { address: 'thm-exr-2', number: '2', page: 1, title: '习题 2', statement: '证明 $2+2=4$。', hasSolution: false },
    ])
  const bySection = await getIndex(harness, '?book=book1&code=c01&section=s-2.1')
  same('a section names the same group as its first address',
    bySection.json?.group, index.json?.group)

  const badAction = await postPage(harness, { action: 'nope', book: 'book1', code: 'c01', address: 'thm-exr-1' })
  ok('an unknown action is a 400 bad-action',
    badAction.statusCode === 400 && badAction.json?.error?.code === 'bad-action', badAction.json)

  const badPostAddress = await postPage(harness, { action: 'ensure', book: 'book1', code: 'c01', address: '**' })
  ok('a malformed POST address is a 400 bad-address',
    badPostAddress.statusCode === 400 && badPostAddress.json?.error?.code === 'bad-address', badPostAddress.json)

  // ---- ensure: the whole page, its two sidecars, nothing else --------------
  const ensured = await postPage(harness, { action: 'ensure', book: 'book1', code: 'c01', address: 'thm-exr-1' })
  ok('ensure answers the group and its problems',
    ensured.statusCode === 200 && ensured.json?.ok === true && ensured.json?.stem === STEM_A, ensured.json)
  same('ensure answers the same problems the index does',
    ensured.json?.problems, index.json?.problems)
  const pageMarkdown = await readProduct(c01Dir, STEM_A)
  ok('ensure writes the Markdown page with every problem',
    pageMarkdown.includes('## 第 1 题') && pageMarkdown.includes('## 第 2 题')
    && pageMarkdown.includes('::: stmt\n证明 $1+1=2$。\n:::')
    && pageMarkdown.includes('（解答待生成）'), pageMarkdown)
  const pageStat = await stat(join(c01Dir, `${STEM_A}.md`))
  const addressesText = await readFile(join(c01Dir, `${STEM_A}.addresses.json`), 'utf8')
  const addressesJson = JSON.parse(addressesText)
  same('ensure writes the address sidecar, numbered like the page',
    addressesJson.items, [{ headingIndex: 0, address: 'thm-exr-1' }, { headingIndex: 1, address: 'thm-exr-2' }])
  ok('the address sidecar belongs to this chapter and this exact page',
    addressesJson.format === 1 && addressesJson.book === 'book1' && addressesJson.code === 'c01'
    && addressesJson.source.size === pageStat.size
    && addressesJson.source.mtimeMs === Math.round(pageStat.mtimeMs), addressesJson)
  const anchors = await readHeadingAnchors(join(c01Dir, `${STEM_A}.addresses.json`), {
    book: 'book1',
    code: 'c01',
    source: { size: pageStat.size, mtimeMs: Math.round(pageStat.mtimeMs) },
  })
  same('the renderer accepts the sidecar against the page it names', anchors, addressesJson.items)
  const solutionsText = await readFile(join(c01Dir, `${STEM_A}.solutions.json`), 'utf8')
  const solutionsJson = JSON.parse(solutionsText)
  ok('ensure writes an empty answer sidecar for the group',
    solutionsJson.format === 1 && solutionsJson.book === 'book1' && solutionsJson.code === 'c01'
    && solutionsJson.stem === STEM_A && Array.isArray(solutionsJson.items) && solutionsJson.items.length === 0,
    solutionsJson)
  // 2026-12-14 (T-116): the screen page is written with the page itself, not on
  // the first open: a product without `<stem>.html` had nothing for the note
  // card's 「打开《…解答》」 press to open (the reader only saw the chat answer).
  const htmlText = await readFile(join(c01Dir, `${STEM_A}.html`), 'utf8').catch(() => '')
  const htmlMeta = JSON.parse(await readFile(join(c01Dir, `${STEM_A}.html.meta.json`), 'utf8').catch(() => 'null'))
  ok('ensure writes the screen page beside the Markdown',
    htmlText.includes('<h2') && htmlText.includes('第 1 题') && htmlText.includes('解答待生成'), htmlText.slice(0, 200))
  ok('the screen page carries a document sidecar naming this Markdown',
    htmlMeta !== null && htmlMeta.format === 1 && typeof htmlMeta.renderer === 'number'
    && htmlMeta.source.size === pageStat.size && htmlMeta.source.mtimeMs === Math.round(pageStat.mtimeMs), htmlMeta)

  // A second ensure is a read: the page keeps its bytes and the group keeps one
  // product (the user's rule: 同一组永远同一份产物).
  const again = await postPage(harness, { action: 'ensure', book: 'book1', code: 'c01', address: 'thm-exr-2' })
  const pageAgain = await readProduct(c01Dir, STEM_A)
  ok('a second ensure leaves the page exactly as it was',
    again.statusCode === 200 && pageAgain === pageMarkdown, { before: pageMarkdown, after: pageAgain })

  // A lost address sidecar is repaired without touching the page: the map is the
  // only thing that went missing, and an unanchored page is a page the note card
  // can no longer link to.
  await rm(join(c01Dir, `${STEM_A}.addresses.json`), { force: true })
  const reanchored = await postPage(harness, { action: 'ensure', book: 'book1', code: 'c01', address: 'thm-exr-1' })
  const reanchoredStat = await stat(join(c01Dir, `${STEM_A}.md`))
  const reanchoredMap = await readHeadingAnchors(join(c01Dir, `${STEM_A}.addresses.json`), {
    book: 'book1',
    code: 'c01',
    source: { size: reanchoredStat.size, mtimeMs: Math.round(reanchoredStat.mtimeMs) },
  })
  ok('ensure restores a lost address sidecar without rewriting the page',
    reanchored.statusCode === 200 && reanchoredMap.length === 2
    && (await readProduct(c01Dir, STEM_A)) === pageMarkdown, { status: reanchored.statusCode, map: reanchoredMap })

  // ---- solutions: the model's answers land in the sidecar and the page -----
  const answer = [
    '两题都做完了。',
    '',
    '```pdfdesk-solutions',
    '<!-- 地址：thm-exr-1 -->',
    '由环的定义，$1+1=2$。',
    '',
    '<!-- 地址：thm-exr-2 -->',
    '由结合律，$2+2=4$。',
    '```',
  ].join('\n')
  const solved = await postPage(harness, {
    action: 'solutions', book: 'book1', code: 'c01', address: 'thm-exr-1', text: answer,
    catalog: [
      { address: 'thm-exr-1', shortTitle: '环上的加法', stars: 4, tags: ['环', '证明'], summary: '模型越权写的摘要' },
      { address: 'thm-exr-2', shortTitle: '结合律的用法', stars: 2, tags: ['结合律'] },
      { address: 'thm-exr-1-s2.2', shortTitle: '别组的题', stars: 5, tags: ['越界'] },
    ],
  })
  ok('solutions answers how many answers it wrote',
    solved.statusCode === 200 && solved.json?.written === 2, solved.json)
  ok('solutions rewrites the page with both answers in their 证明 boxes',
    (solved.json?.problems ?? []).every(problem => problem.hasSolution === true)
    && (await readProduct(c01Dir, STEM_A)).includes('::: prf\n由环的定义，$1+1=2$。\n:::'), solved.json)
  const catalogAfterSolve = JSON.parse(await readFile(join(c01Dir, `${STEM_A}.catalog.json`), 'utf8'))
  ok('the solutions write merges the structured bank catalog: known addresses only, in group order',
    catalogAfterSolve.format === 1 && catalogAfterSolve.book === 'book1' && catalogAfterSolve.code === 'c01'
    && catalogAfterSolve.items.map(item => item.address).join(',') === 'thm-exr-1,thm-exr-2'
    && catalogAfterSolve.items.map(item => item.shortTitle).join(',') === '环上的加法,结合律的用法'
    && catalogAfterSolve.items[0].stars === 4 && catalogAfterSolve.items[1].tags.join(',') === '结合律',
    catalogAfterSolve)
  ok('the model sentence is ignored and the script summary/template is persisted',
    catalogAfterSolve.items[0].summary !== '模型越权写的摘要'
    && catalogAfterSolve.items[0].summaryTemplate >= 1 && catalogAfterSolve.items[0].summaryTemplate <= 20
    && catalogAfterSolve.items[0].summary.length > 0
    && !catalogAfterSolve.items.some(item => item.address === 'thm-exr-1-s2.2'))
  ok('the catalog records a stable galaxy seed and the current question count',
    typeof catalogAfterSolve.galaxy.seed === 'string' && catalogAfterSolve.galaxy.seed.length >= 8
    && catalogAfterSolve.galaxy.layoutCount === 2, catalogAfterSolve.galaxy)
  const solvedMarkdown = await readProduct(c01Dir, STEM_A)
  ok('the page keeps every statement and drops the placeholders',
    solvedMarkdown.includes('::: stmt\n证明 $1+1=2$。\n:::')
    && !solvedMarkdown.includes('（解答待生成）'), solvedMarkdown)
  // The screen page is re-rendered with the answers, so the file a reader opens
  // is never the placeholder version the first ensure wrote.
  const solvedHtml = await readFile(join(c01Dir, `${STEM_A}.html`), 'utf8').catch(() => '')
  ok('solutions re-renders the screen page with the answers',
    solvedHtml.includes('由环的定义') && !solvedHtml.includes('解答待生成'), solvedHtml.slice(0, 200))
  ok('the materialised exercise page is the bank shell with both questions marked solved',
    solvedHtml.includes('data-bank-root') && solvedHtml.includes('环上的加法')
    && (solvedHtml.match(/data-solved="true"/gu) ?? []).length >= 2
    && solvedHtml.includes('"pageStem":"一本书 第五章 习题一 解答"'), solvedHtml.slice(0, 220))
  const solutionsLater = JSON.parse(await readFile(join(c01Dir, `${STEM_A}.solutions.json`), 'utf8'))
  same('the answer sidecar holds both bodies',
    solutionsLater.items.map(item => [item.address, item.body]),
    [['thm-exr-1', '由环的定义，$1+1=2$。'], ['thm-exr-2', '由结合律，$2+2=4$。']])
  ok('every stored answer carries a timestamp',
    solutionsLater.items.every(item => typeof item.updatedAt === 'string' && item.updatedAt.includes('T')),
    solutionsLater.items)
  const solvedStat = await stat(join(c01Dir, `${STEM_A}.md`))
  const solvedAnchors = JSON.parse(await readFile(join(c01Dir, `${STEM_A}.addresses.json`), 'utf8'))
  ok('the address sidecar follows the rewritten page',
    solvedAnchors.source.size === solvedStat.size
    && solvedAnchors.source.mtimeMs === Math.round(solvedStat.mtimeMs), solvedAnchors.source)
  const rendered = await renderMarkdownHtml(solvedMarkdown, {
    title: '一本书 · 习题一',
    headingAnchors: solvedAnchors.items,
    bridge: true,
  })
  ok('the page renders one anchored heading and statement box per problem',
    /<h2 id="[^"]*" data-pdfdesk-address="thm-exr-1">第 1 题<\/h2>/u.test(rendered)
    && /<h2 id="[^"]*" data-pdfdesk-address="thm-exr-2">第 2 题<\/h2>/u.test(rendered)
    && (rendered.match(/id="addr-thm-exr-1"/gu) ?? []).length === 1
    && rendered.includes('pdfdesk-box-proof') && rendered.includes('由环的定义'),
    rendered.slice(0, 600))
  const afterSolve = await getIndex(harness, '?book=book1&code=c01&address=thm-exr-1')
  ok('the index reports the answers it now has',
    (afterSolve.json?.problems ?? []).every(problem => problem.hasSolution === true), afterSolve.json)

  // The page the reader sees must survive an ensure that follows a solutions
  // call: ensure only fills what is missing, it never replaces an answer.
  const catalogBeforeEnsure = await readFile(join(c01Dir, `${STEM_A}.catalog.json`), 'utf8')
  const ensureAfter = await postPage(harness, { action: 'ensure', book: 'book1', code: 'c01', address: 'thm-exr-1' })
  ok('ensure after solutions keeps every answer',
    ensureAfter.statusCode === 200 && (await readProduct(c01Dir, STEM_A)) === solvedMarkdown, {
      status: ensureAfter.statusCode,
      after: await readProduct(c01Dir, STEM_A),
    })
  ok('a later ensure leaves the fixed bank metadata untouched',
    (await readFile(join(c01Dir, `${STEM_A}.catalog.json`), 'utf8')) === catalogBeforeEnsure)

  // ---- a second model turn replaces only what it answers ------------------
  const secondTurn = [
    '```pdfdesk-solutions',
    '<!-- 地址：thm-exr-2 -->',
    '第二题换一个说法：$2+2=1+1+1+1=4$。',
    '```',
  ].join('\n')
  const revised = await postPage(harness, {
    action: 'solutions', book: 'book1', code: 'c01', address: 'thm-exr-1', text: secondTurn,
    catalog: [
      { address: 'thm-exr-1', shortTitle: '企图覆盖的标题', stars: 1, tags: ['覆盖'] },
      { address: 'thm-exr-2', shortTitle: '也想起覆盖', stars: 5, tags: ['覆盖'] },
    ],
  })
  const revisedMarkdown = await readProduct(c01Dir, STEM_A)
  ok('a later turn replaces its own answer and keeps the other one',
    revised.statusCode === 200 && revised.json?.written === 1
    && revisedMarkdown.includes('由环的定义，$1+1=2$。')
    && revisedMarkdown.includes('$2+2=1+1+1+1=4$。')
    && !revisedMarkdown.includes('由结合律，$2+2=4$。'), revisedMarkdown)
  const catalogAfterRetry = JSON.parse(await readFile(join(c01Dir, `${STEM_A}.catalog.json`), 'utf8'))
  ok('a later answer cannot overwrite a fixed title, stars, tags, summary or template',
    JSON.stringify(catalogAfterRetry) === JSON.stringify(catalogAfterSolve),
    { before: catalogAfterSolve, after: catalogAfterRetry })

  const noFence = await postPage(harness, { action: 'solutions', book: 'book1', code: 'c01', address: 'thm-exr-1', text: '我写了，但没给围栏。' })
  ok('an answer without the fence is a 422 no-solutions',
    noFence.statusCode === 422 && noFence.json?.error?.code === 'no-solutions', noFence.json)
  ok('a refused answer changes nothing',
    (await readProduct(c01Dir, STEM_A)) === revisedMarkdown, await readProduct(c01Dir, STEM_A))

  const wrongGroup = await postPage(harness, {
    action: 'solutions',
    book: 'book1',
    code: 'c01',
    address: 'thm-exr-1',
    text: ['```pdfdesk-solutions', '<!-- 地址：thm-exr-1-s2.2 -->', '另一组题的解答。', '```'].join('\n'),
  })
  ok('an answer for another group is a 422 no-solutions, never a stray body',
    wrongGroup.statusCode === 422 && !(await readProduct(c01Dir, STEM_A)).includes('另一组题的解答。'), wrongGroup.json)

  const itemsTurn = await postPage(harness, {
    action: 'solutions',
    book: 'book1',
    code: 'c01',
    address: 'thm-exr-1',
    items: [{ address: 'thm-exr-1', body: '直接从 items 传进来的解答。' }],
  })
  ok('pre-parsed items are accepted when the client already read the fence',
    itemsTurn.statusCode === 200 && itemsTurn.json?.written === 1
    && (await readProduct(c01Dir, STEM_A)).includes('直接从 items 传进来的解答。'), itemsTurn.json)

  // ---- rebuild: source + sidecar, no model answer -------------------------
  const beforeRebuild = await readProduct(c01Dir, STEM_A)
  await writeFile(join(c01Dir, `${STEM_A}.md`), '## 被改坏的一页\n', 'utf8')
  const rebuilt = await postPage(harness, { action: 'rebuild', book: 'book1', code: 'c01', address: 'thm-exr-1' })
  const rebuiltMarkdown = await readProduct(c01Dir, STEM_A)
  ok('rebuild re-projects the page from the source and the answer sidecar',
    rebuilt.statusCode === 200 && rebuiltMarkdown === beforeRebuild, {
      status: rebuilt.statusCode,
      rebuilt: rebuiltMarkdown,
      before: beforeRebuild,
    })

  // ---- the second group is its own product --------------------------------
  const groupB = await postPage(harness, { action: 'ensure', book: 'book1', code: 'c01', address: 'thm-exr-1-s2.2' })
  ok('the second group gets its own stem and its own page',
    groupB.statusCode === 200 && groupB.json?.stem === STEM_B
    && (await readProduct(c01Dir, STEM_B)).includes('证明 $\\mathbb{Q}$ 是素域。'), groupB.json)
  ok('the first group\'s page is untouched by the second group',
    (await readProduct(c01Dir, STEM_A)) === rebuiltMarkdown)

  // ---- a product written before this route existed keeps its proofs -------
  // The old flow had the model write the page (a `article_pdf` product with an
  // address sidecar). ensure must adopt those bodies instead of publishing a
  // skeleton over them.
  const legacyMarkdown = [
    '## 1. 环上的加法',
    '',
    '::: stmt',
    '证明 $1+1=2$。',
    ':::',
    '',
    '::: prf',
    '旧页面写下的第一题解答。',
    ':::',
    '',
    '## 2. 环上的乘法',
    '',
    '::: stmt',
    '证明 $2+2=4$。',
    ':::',
  ].join('\n')
  await mkdir(c02Dir, { recursive: true })
  await writeFile(join(c02Dir, `${STEM_A}.md`), legacyMarkdown, 'utf8')
  const legacyStat = await stat(join(c02Dir, `${STEM_A}.md`))
  await writeFile(join(c02Dir, `${STEM_A}.addresses.json`), `${JSON.stringify({
    format: 1,
    book: 'book1',
    code: 'c02',
    source: { size: legacyStat.size, mtimeMs: Math.round(legacyStat.mtimeMs) },
    items: [{ headingIndex: 0, address: 'thm-exr-1' }, { headingIndex: 1, address: 'thm-exr-2' }],
  }, null, 2)}\n`, 'utf8')
  const adopted = await postPage(harness, { action: 'ensure', book: 'book1', code: 'c02', address: 'thm-exr-1' })
  const adoptedMarkdown = await readProduct(c02Dir, STEM_A)
  ok('ensure adopts the proof an older page already held',
    adopted.statusCode === 200 && adoptedMarkdown.includes('::: prf\n旧页面写下的第一题解答。\n:::')
    && adoptedMarkdown.includes('## 第 1 题') && adoptedMarkdown.includes('## 第 2 题'),
    { status: adopted.statusCode, markdown: adoptedMarkdown })
  ok('the adopted answer is reported as one the group has',
    (adopted.json?.problems ?? []).some(problem => problem.address === 'thm-exr-1' && problem.hasSolution === true),
    adopted.json)
  const adoptedSidecar = JSON.parse(await readFile(join(c02Dir, `${STEM_A}.solutions.json`), 'utf8'))
  same('the adopted answer is stored in the sidecar as well',
    adoptedSidecar.items.map(item => item.address), ['thm-exr-1'])
}

await rm(libraryDir, { recursive: true, force: true })

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`EXERCISE PAGE FAILED (${failures})`)
  process.exit(1)
}
console.log('exercise page ok')
