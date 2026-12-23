/**
 * N2b: the `/pdfdesk/note-task` background generation task.
 *
 *   node test/note-task.test.mjs
 *
 * Plain Node: a temp library with a prefix map and chapter texts, a fake agent
 * registry and a fake session reader. Nothing calls a model, OCR or PyMuPDF;
 * the fake agent's output is the session log the runner reads. The route is
 * exercised end to end (POST → 202 → GET until done/failed), including the
 * single-flight, retry, zero-write and log paths, and the live `progress` a
 * poll reports before the first complete card exists.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/note-task
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { CHAPTER_SESSIONS_FORMAT, writeChapterSessions } from '../src/host/chapter-sessions.js'
import { buildSourceRecord, PARSER_VERSION } from '../src/host/chapter-source.js'
import { chapterTextPath } from '../src/host/chapter-text.js'
import { applyDefinitionDiscovery, definitionDiscoveryCacheKey } from '../src/host/definition-discovery.js'
import { resolveChapter } from '../src/host/artifacts.js'
import { writeNoteLog } from '../src/host/note-log.js'
import {
  answerTaskPrompt, cancelNoteTask, locateTaskPrompt, noteTaskAcceptsCards, noteTaskFromLog, noteTaskPrompt,
  noteUsageFacts, noteUsagePrompt, noteUsageSummary, parseLocateAnswer, resetNoteTasks, resetUsageSummaryBreaker,
  scanSectionBlock, sectionPageText, submitNoteCards,
  NOTE_SECTION_TEXT_CHARS,
  startNoteTask, summaryTextOf,
} from '../src/host/note-task.js'
import { formatOcrMarkdown, ocrPaths, writeOcr, writeOcrAllow } from '../src/host/ocr.js'
import { createNoteRoutes } from '../src/host/routes/notes.js'
import { cardOf, deleteCard, emptyNotebook, hideCard, notebookFile, readNotebook, upsertCard, writeNotebook } from '../src/host/stores/notebook.js'
import { readSource, writeSource } from '../src/host/stores/source.js'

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
      if (typeof body === 'string' || Buffer.isBuffer(body)) {
        const text = Buffer.isBuffer(body) ? body.toString('utf8') : body
        try {
          response.json = JSON.parse(text)
        } catch {
          response.text = text
        }
      }
    },
  }
  return response
}

/* ----------------------------------------------------------- fixtures -- */
const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-note-task-'))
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
  '证明 由定义直接得到。 □',
  '',
  '## 第 2 页',
  '',
  '推论 1.2 空集是唯一的。',
].join('\n')

/** Two numbered sections on pages 1–3: the N7e 「各节」 menu fixture. */
const TWO_SECTION_TEXT = [
  '## 第 1 页',
  '',
  '## 1.1 集合',
  '',
  '定理 1.1 对任意集合 A，都有 A 包含于 A 自身。',
  '',
  '## 第 2 页',
  '',
  '## 1.2 映射',
  '',
  '定理 1.2 恒等映射是双射。',
  '',
  '## 第 3 页',
  '',
  '推论 1.3 复合映射满足结合律。',
].join('\n')

const SCAN_TEXT = [
  '## 第 1 页',
  '',
  '（本页无文本，可能是扫描页）',
  '',
  '## 第 2 页',
  '',
  '（本页无文本，可能是扫描页）',
].join('\n')

/**
 * 片 B (2026-12-14): the answer task writes one `walk` / `check` block under an
 * existing card, so its chapter needs both a theorem (with a card that records
 * an example) and an exercise address, which must be refused.
 *
 * 2026-12-14 (收入笔记的落点): the same chapter also carries one 例, because a
 * locate task answers with a printed-item address (`thm-ex-1`) and the success
 * case writes its `qa` card there.
 */
const ANSWER_TEXT = [
  '## 第 1 页',
  '',
  '## 1.1 集合',
  '',
  '定理 1.1 对任意集合 A，都有 A 包含于 A 自身。',
  '',
  '证明 任取 $x\\in A$，则 $x\\in A$，所以 $A\\subseteq A$。 □',
  '',
  '例 1 取任意集合 A，验证 A 包含于自身。',
  '',
  '习题 1.2 证明空集包含于任意集合。',
].join('\n')

/**
 * 片 G: the text behind the coverage fixture. The address set itself is written
 * by hand below (`coverageSource`) because the parser's id allocation is not
 * what this case is about; this text is what the branch and the prompt read.
 */
const COVERAGE_TEXT = [
  '## 第 1 页',
  '',
  '## 1.1 集合',
  '',
  '这一节从集合的基本运算讲起，下面的定理直接引用本节的原文。',
  '',
  '定理 1.1 对任意集合 A，都有 A 包含于 A 自身。',
  '',
  '定义 1.2 幂集是全部子集组成的集合。',
  '',
  '推论 1.3 空集是唯一的。',
  '',
  '习题 1.1 证明空集包含于任意集合。',
].join('\n')

/**
 * The 4 addresses the coverage fixture's answer leaves out. Kept in index order:
 * the missing list must be in that order, not in the answer's order.
 */
const COVERAGE_MISSING = ['thm-thm-1.3', 'thm-thm-1.7', 'thm-thm-1.11', 'thm-thm-1.15']

/**
 * A paragraph definition the structural parser cannot index, followed by an
 * ordinary numbered theorem. The discovery reply names paragraph P0001; the
 * Host must take its statement and page from this text, not from the reply.
 */
const PROSE_DEFINITION_TEXT = [
  '## 第 1 页',
  '',
  '## 1.1 域扩张',
  '',
  '如果 $E$ 是 $F$ 的扩域，且 $E/F$ 是代数扩张，那么就称 $E$ 为 $F$ 的代数扩域。',
  '',
  '定理 1.1 设 $F$ 是域，则存在 $F$ 的代数闭包。',
].join('\n')
const PROSE_DEFINITION_REPLY = JSON.stringify({
  definitions: [{ start: 'P0001', end: 'P0001', name: '代数扩域' }],
})
const PROSE_PARSED = applyDefinitionDiscovery(
  buildSourceRecord({ book: 'book1', code: 'c25', text: PROSE_DEFINITION_TEXT, provider: 'text' }),
  PROSE_DEFINITION_TEXT,
  PROSE_DEFINITION_REPLY,
)
const PROSE_DEFINITION_ID = PROSE_PARSED.added[0].id
const PROSE_DEFINITION_CARD = JSON.stringify({
  address: PROSE_DEFINITION_ID,
  blocks: [{
    type: 'guide-card',
    fields: { name: '代数扩域' },
    text: PROSE_PARSED.added[0].statement,
  }],
})

/** Two sections, each opening with an unlabelled paragraph definition. */
const PROSE_SECTION_TEXT = [
  '## 第 1 页',
  '',
  '## 1.1 域扩张',
  '',
  '如果 $E$ 是 $F$ 的扩域，且 $E/F$ 是代数扩张，那么就称 $E$ 为 $F$ 的代数扩域。',
  '',
  '定理 1.1 设 $F$ 是域，则存在 $F$ 的代数闭包。',
  '',
  '## 第 2 页',
  '',
  '## 1.2 可分扩张',
  '',
  '如果域扩张没有重根，那么就称这个扩张为可分扩张。',
  '',
  '定理 1.2 每个特征零域上的代数扩张都是可分的。',
].join('\n')
const PROSE_SECTION_REPLY = JSON.stringify({
  definitions: [
    { start: 'P0001', end: 'P0001', name: '代数扩域' },
    { start: 'P0003', end: 'P0003', name: '可分扩张' },
  ],
})
const PROSE_SECTION_PARSED = applyDefinitionDiscovery(
  buildSourceRecord({ book: 'book1', code: 'c29', text: PROSE_SECTION_TEXT, provider: 'text' }),
  PROSE_SECTION_TEXT,
  PROSE_SECTION_REPLY,
)
const PROSE_SECTION_DEF1 = PROSE_SECTION_PARSED.added.find(row => row.page === 1).id
const PROSE_SECTION_DEF2 = PROSE_SECTION_PARSED.added.find(row => row.page === 2).id
const PROSE_SECTION_CARD = JSON.stringify({
  address: PROSE_SECTION_DEF1,
  blocks: [{
    type: 'guide-card',
    fields: { name: '代数扩域' },
    text: PROSE_SECTION_PARSED.added.find(row => row.page === 1).statement,
  }],
})

/**
 * 2026-12-16: a scan chapter with one unlabelled prose definition on each of
 * its two pages. The OCR markdown is exactly what formatOcrMarkdown emits —
 * page markers plus the page body — so a section's `scanSection.text` is the
 * first page block below.
 */
const PROSE_SCAN_P1 = [
  '## 1.1 域扩张',
  '',
  '如果 $E$ 是 $F$ 的扩域，且 $E/F$ 是代数扩张，那么就称 $E$ 为 $F$ 的代数扩域。',
  '',
  '定理 1.1 设 $F$ 是域，则存在 $F$ 的代数闭包。',
].join('\n')
const PROSE_SCAN_P2 = [
  '## 1.2 可分扩张',
  '',
  '如果域扩张没有重根，那么就称这个扩张为可分扩张。',
  '',
  '定理 1.2 每个特征零域上的代数扩张都是可分的。',
].join('\n')
const PROSE_SCAN_FULL = `## 第 1 页\n\n${PROSE_SCAN_P1}\n\n## 第 2 页\n\n${PROSE_SCAN_P2}`
const PROSE_SCAN_SECTION1 = `## 第 1 页\n\n${PROSE_SCAN_P1}`
const PROSE_SCAN_SECTION2 = `## 第 2 页\n\n${PROSE_SCAN_P2}`
const PROSE_SCAN_REPLY = JSON.stringify({
  definitions: [
    { start: 'P0001', end: 'P0001', name: '代数扩域' },
    { start: 'P0003', end: 'P0003', name: '可分扩张' },
  ],
})
const PROSE_SCAN_SECTION2_REPLY = JSON.stringify({
  definitions: [{ start: 'P0001', end: 'P0001', name: '可分扩张' }],
})
const PROSE_SCAN_PARSED_FULL = applyDefinitionDiscovery(
  buildSourceRecord({ book: 'book1', code: 'c33', text: PROSE_SCAN_FULL, provider: 'ocr', quality: 'ok', pdf: null }),
  PROSE_SCAN_FULL,
  PROSE_SCAN_REPLY,
)
const PROSE_SCAN_FULL_DEF1 = PROSE_SCAN_PARSED_FULL.addedAddresses[0]
const PROSE_SCAN_FULL_DEF2 = PROSE_SCAN_PARSED_FULL.addedAddresses[1]
const PROSE_SCAN_SECTION1_PARSED = applyDefinitionDiscovery(
  buildSourceRecord({ book: 'book1', code: 'c33', text: PROSE_SCAN_SECTION1, provider: 'ocr', quality: 'ok', pdf: null }),
  PROSE_SCAN_SECTION1,
  JSON.stringify({ definitions: [{ start: 'P0001', end: 'P0001', name: '代数扩域' }] }),
)
const PROSE_SCAN_SECTION1_DEF = PROSE_SCAN_SECTION1_PARSED.addedAddresses[0]
const PROSE_SCAN_SECTION2_PARSED = applyDefinitionDiscovery(
  buildSourceRecord({ book: 'book1', code: 'c33', text: PROSE_SCAN_SECTION2, provider: 'ocr', quality: 'ok', pdf: null }),
  PROSE_SCAN_SECTION2,
  PROSE_SCAN_SECTION2_REPLY,
)
const PROSE_SCAN_SECTION2_DEF = PROSE_SCAN_SECTION2_PARSED.addedAddresses[0]

/**
 * A slide-shaped chapter (2026-12-15): only `18-1`-style section numbers,
 * a contents page, and almost no theorem labels. The reading-unit layer has
 * to find the two sections and give each page group a point address.
 */
const SLIDE_TEXT = [
  '## 第 1 页',
  '',
  '# 本章导览',
  '',
  '本章从静电学的基本现象讲起。',
  '',
  '## 第 2 页',
  '',
  '## 目录',
  '',
  '18-1 静电场中的导体',
  '',
  '18-2 静电场中的电介质',
  '',
  '18-3 电容 电容器',
  '',
  ...Array.from({ length: 12 }, (_, index) => [
    `## 第 ${3 + index} 页`,
    '',
    index === 0 ? '# 18-1 静电场中的导体' : `第 ${3 + index} 页的幻灯片要点 ${index}。`,
    '',
  ].join('\n')),
  ...Array.from({ length: 10 }, (_, index) => [
    `## 第 ${15 + index} 页`,
    '',
    index === 0 ? '# 18-2 静电场中的电介质' : `第 ${15 + index} 页的电介质要点 ${index}。`,
    '',
  ].join('\n')),
].join('\n')

/**
 * One section with 24 addressed entries: the section card plus 15 定理 and 8
 * 习题 (`exr`). The note task never writes 习题, and the section's own row is a
 * heading rather than a card (2026-12-14), so 15 addresses are expected.
 * @param {string} code - chapter code.
 * @returns {object} a `format: 1` source record.
 */
function coverageSource(code) {
  const theorems = []
  for (let n = 1; n <= 15; n += 1) {
    theorems.push({
      id: `thm-thm-1.${n}`,
      kind: 'thm',
      number: `1.${n}`,
      title: `定理 1.${n}`,
      page: 1,
      pageEnd: 1,
      statement: `定理 1.${n} 的原文。`,
      proofId: '',
    })
  }
  for (let n = 1; n <= 8; n += 1) {
    theorems.push({
      id: `thm-exr-1.${n}`,
      kind: 'exr',
      number: `1.${n}`,
      title: `习题 1.${n}`,
      page: 1,
      pageEnd: 1,
      statement: `习题 1.${n} 的原文。`,
      proofId: '',
    })
  }
  return {
    format: 1,
    version: 1,
    parserVersion: PARSER_VERSION,
    book: 'book1',
    code,
    provider: 'text',
    pdf: null,
    quality: { chars: COVERAGE_TEXT.length, pageCount: 1, provider: 'text', labelLoss: false, warnings: [] },
    sections: [{ id: 's-1.1', number: '1.1', title: '集合', page: 1, order: 0 }],
    theorems,
    proofs: [],
    figures: [],
    tables: [],
    updatedAt: Date.now(),
  }
}

const CARD_OUTPUT = [
  '{"address":"s-1.1","blocks":[{"type":"guide-card","fields":{"condition":"A 是集合","conclusion":"A 包含于自身","trigger":"看到自反","example":"A={1}"}},{"type":"guide-gap","text":"取任意 x∈A，则 x∈A，所以 A⊆A。"}]}',
  '{"address":"thm-thm-1.1","blocks":[{"type":"guide-gap","text":"为什么要用定义而不是反证？"}]}',
].join('\n')

const codes = ['c01', 'c02', 'c03', 'c04', 'c05', 'c06', 'c07', 'c08', 'c09', 'c10', 'c11', 'c12', 'c13', 'c14', 'c15', 'c16', 'c17', 'c18', 'c19', 'c20', 'c21', 'c22', 'c23', 'c24', 'c25', 'c26', 'c27', 'c28', 'c29', 'c30', 'c31', 'c32', 'c33', 'c34', 'c35', 'c37', 'c38', 'c39']
const pdfPaths = {}
const chapters = []
for (let index = 0; index < codes.length; index += 1) {
  const code = codes[index]
  const from = index * 2 + 1
  const to = from + 1
  const file = `book1_${code}_p${from}-${to}`
  const path = join(bookDir, `${file}.pdf`)
  await writeFile(path, Buffer.from(`%PDF-1.4 note-task ${code}`, 'utf8'))
  pdfPaths[code] = path
  chapters.push({ code, title: String(index + 1), file, from, to })
}

const catalog = {
  books: [{
    id: 'book1',
    dir: 'book1',
    title: '一本书',
    chapters,
  }],
}
const library = { id: 'lib', name: '测试库', libraryDir, fragmentDir }

/** The text a chapter has, or null for "no source". */
const chapterTexts = {
  c01: GOOD_TEXT,
  c02: GOOD_TEXT,
  c03: null,
  c04: SCAN_TEXT,
  c05: GOOD_TEXT,
  c06: null,
  c07: GOOD_TEXT,
  c08: null,
  c09: GOOD_TEXT,
  c10: GOOD_TEXT,
  c11: GOOD_TEXT,
  c12: GOOD_TEXT,
  c13: SCAN_TEXT,
  c14: SCAN_TEXT,
  c15: TWO_SECTION_TEXT,
  c16: GOOD_TEXT,
  // c17: the OCR cache is real, but it carries no page markers, and there is no
  // `text.md` — a scan section with no usable page text must fall back.
  c17: null,
  // c18: only the stale-parser-generation test writes here.
  c18: GOOD_TEXT,
  // c19: the answer task (片 B) — a theorem card plus an exercise address.
  c19: ANSWER_TEXT,
  // c20/c21: the coverage + `only` fixtures (片 G); their exact address set is
  // written by `coverageSource`, the text only has to be a usable chapter.
  c20: COVERAGE_TEXT,
  c21: COVERAGE_TEXT,
  c22: SLIDE_TEXT,
  // c23/c24: the background reasoning-effort checks only; kept apart from the
  // chapters the generation/merge cases write so their notebooks stay pristine.
  c23: GOOD_TEXT,
  c24: GOOD_TEXT,
  // c25–c28: one independent high-reasoning definition-discovery turn per
  // generation (success, non-blocking failure, only extension, duplicate skip).
  c25: PROSE_DEFINITION_TEXT,
  c26: PROSE_DEFINITION_TEXT,
  c27: PROSE_DEFINITION_TEXT,
  c28: PROSE_DEFINITION_TEXT,
  // c29: a section-scoped run discovers and writes only its own new definition.
  c29: PROSE_SECTION_TEXT,
  // c30/c31: the Host-owned card workbench, draft resume and live process trace.
  c30: GOOD_TEXT,
  c31: GOOD_TEXT,
  c32: PROSE_DEFINITION_TEXT,
  // c33: a scan chapter whose OCR pages each open with a prose definition —
  // the section-scoped discovery fixtures (its OCR is set up below).
  c33: SCAN_TEXT,
  // c34–c39: 「填入空卡片」 fixtures (source records are seeded per case).
  c34: PROSE_DEFINITION_TEXT,
  c35: PROSE_SECTION_TEXT,
  c37: PROSE_DEFINITION_TEXT,
  c38: PROSE_SECTION_TEXT,
  c39: PROSE_SECTION_TEXT,
}

for (const [code, text] of Object.entries(chapterTexts)) {
  if (text === null) continue
  await mkdir(join(libraryDir, '.pdfdesk', 'cache', 'book1', code), { recursive: true })
  await writeFile(chapterTextPath(libraryDir, 'book1', code), `${text}\n`, 'utf8')
}

for (const code of codes) {
  if (code === 'c06') continue // no shared prefix at all
  const info = await stat(pdfPaths[code])
  await writeChapterSessions(libraryDir, 'book1', code, {
    format: CHAPTER_SESSIONS_FORMAT,
    base: { id: `base-${code}`, atSeq: 3 },
    pdf: { size: info.size, mtimeMs: Math.round(info.mtimeMs) },
    branches: {},
  })
}

/* Two scan chapters: c13 has an OCR that passes the N2 gate, c14 one that does not. */
const OCR_PAGES = [
  { n: 1, text: '## 1.1 集合\n\n定理 1.1 对任意集合 A，都有 A 包含于 A 自身。', chars: 0 },
  { n: 2, text: '推论 1.2 空集是唯一的。', chars: 0 },
]
const c13info = await stat(pdfPaths.c13)
await writeChapterSessions(libraryDir, 'book1', 'c13', {
  format: CHAPTER_SESSIONS_FORMAT,
  base: { id: 'base-c13', atSeq: 3 },
  pdf: { size: c13info.size, mtimeMs: Math.round(c13info.mtimeMs) },
  branches: {},
  scan: true,
  scanText: '## 章节地图\n1.1 集合：p1–2，定理 1.1。',
})
const c13Ocr = {
  version: 1,
  engine: { id: 'deepseek-ocr', mode: 'text_recognition', api: 'v1/tools/ocr' },
  pdf: { size: c13info.size, mtimeMs: Math.round(c13info.mtimeMs), pages: 2 },
  quality: { text: 'ocr', coverage: 1, needsReview: [] },
  pages: OCR_PAGES.map(page => ({ ...page, chars: page.text.length })),
}
await writeOcr(ocrPaths(libraryDir, 'book1', 'c13'), c13Ocr, formatOcrMarkdown(c13Ocr))
const c14info = await stat(pdfPaths.c14)
const c14Ocr = {
  version: 1,
  engine: { id: 'deepseek-ocr', mode: 'text_recognition', api: 'v1/tools/ocr' },
  pdf: { size: c14info.size, mtimeMs: Math.round(c14info.mtimeMs), pages: 2 },
  quality: { text: 'ocr', coverage: 0.5, needsReview: [2] },
  pages: OCR_PAGES.map(page => ({ ...page, chars: page.text.length })),
}
await writeOcr(ocrPaths(libraryDir, 'book1', 'c14'), c14Ocr, formatOcrMarkdown(c14Ocr))
await writeChapterSessions(libraryDir, 'book1', 'c14', {
  format: CHAPTER_SESSIONS_FORMAT,
  base: { id: 'base-c14', atSeq: 3 },
  pdf: { size: c14info.size, mtimeMs: Math.round(c14info.mtimeMs) },
  branches: {},
  scan: true,
  scanText: '## 章节地图\n1.1 集合：p1–2，定理 1.1。',
})

/* c17: a scan whose OCR text has no page markers and no `text.md` at all —
   a section task cannot slice its pages and must keep the pdf_text path. */
const c17info = await stat(pdfPaths.c17)
const c17Ocr = {
  version: 1,
  engine: { id: 'deepseek-ocr', mode: 'text_recognition', api: 'v1/tools/ocr' },
  pdf: { size: c17info.size, mtimeMs: Math.round(c17info.mtimeMs), pages: 2 },
  quality: { text: 'ocr', coverage: 1, needsReview: [] },
  pages: OCR_PAGES.map(page => ({ ...page, chars: page.text.length })),
}
await writeOcr(ocrPaths(libraryDir, 'book1', 'c17'), c17Ocr,
  '## 1.1 集合\n\n定理 1.1 对任意集合 A，都有 A 包含于 A 自身。')
await writeChapterSessions(libraryDir, 'book1', 'c17', {
  format: CHAPTER_SESSIONS_FORMAT,
  base: { id: 'base-c17', atSeq: 3 },
  pdf: { size: c17info.size, mtimeMs: Math.round(c17info.mtimeMs) },
  branches: {},
  scan: true,
  scanText: '## 章节地图\n1.1 集合：p1–2，定理 1.1。',
})
// The reader would have written this index when the chapter was opened; the
// source text is marked so sections exist even though the OCR cache is not.
await writeSource(library, 'book1', 'c17', buildSourceRecord({
  book: 'book1',
  code: 'c17',
  text: ['## 第 1 页', '', '## 1.1 集合', '', '定理 1.1 对任意集合 A，都有 A 包含于 A 自身。', '',
    '## 第 2 页', '', '推论 1.2 空集是唯一的。'].join('\n'),
  provider: 'ocr',
  quality: 'ok',
  pdf: null,
}))

/* c33: a scan chapter whose two OCR pages each open with a prose definition. */
const c33info = await stat(pdfPaths.c33)
const c33Ocr = {
  version: 1,
  engine: { id: 'deepseek-ocr', mode: 'text_recognition', api: 'v1/tools/ocr' },
  pdf: { size: c33info.size, mtimeMs: Math.round(c33info.mtimeMs), pages: 2 },
  quality: { text: 'ocr', coverage: 1, needsReview: [] },
  pages: [
    { n: 1, text: PROSE_SCAN_P1, chars: PROSE_SCAN_P1.length },
    { n: 2, text: PROSE_SCAN_P2, chars: PROSE_SCAN_P2.length },
  ],
}
await writeOcr(ocrPaths(libraryDir, 'book1', 'c33'), c33Ocr, formatOcrMarkdown(c33Ocr))
await writeChapterSessions(libraryDir, 'book1', 'c33', {
  format: CHAPTER_SESSIONS_FORMAT,
  base: { id: 'base-c33', atSeq: 3 },
  pdf: { size: c33info.size, mtimeMs: Math.round(c33info.mtimeMs) },
  branches: {},
  scan: true,
  scanText: '## 章节地图\n1.1 域扩张：p1，代数扩域。\n1.2 可分扩张：p2，可分扩张。',
})


/* -------------------------------------------------------- fake host -- */
/**
 * One session log built from a model answer.
 * @param {string} output - the raw answer.
 * @param {{ turnFailure?: string }} [options] - turn verdict.
 * @returns {object[]} the log events.
 */
function eventsFor(output, options = {}) {
  return [
    { type: 'user/message', seq: 1, time: 1, data: { message: { content: [{ type: 'text', text: '生成本章笔记' }] } } },
    { type: 'assistant/chunk', seq: 2, time: 2, data: { turn: 1, step: 1, chunk: { type: 'text-delta', index: 0, text: output } } },
    {
      type: 'assistant/message',
      seq: 3,
      time: 3,
      data: {
        turn: 1,
        step: 1,
        message: { content: [{ type: 'text', text: output }] },
        usage: { inputTokens: 10, outputTokens: 20, totalTokens: 30 },
      },
    },
    {
      type: 'turn/end',
      seq: 4,
      time: 4,
      data: { reason: options.turnFailure === undefined || options.turnFailure === ''
        ? { kind: 'completed' }
        : { kind: 'error', error: { message: options.turnFailure } } },
    },
  ]
}

/**
 * A durable settlement that carries its text only in the compact `stream`
 * (its message content has no text block). Real tool-call-only steps and
 * flattened logs can look like this.
 * @param {string} output - the answer.
 * @returns {object[]} the log events.
 */
function streamOnlyEvents(output) {
  return [
    {
      type: 'assistant/message',
      seq: 3,
      time: 3,
      data: {
        turn: 1,
        step: 1,
        message: { content: [] },
        stream: [{ type: 'text-chunks', time0: 1, index: 0, dt: [0], texts: [output] }],
      },
    },
    { type: 'turn/end', seq: 4, time: 4, data: { reason: { kind: 'completed' } } },
  ]
}

/** The opening frame of one live assistant attempt. */
function streamStartFrame(attemptId = 'attempt-1') {
  return { type: 'start', attemptId, revision: 1, turn: 1, step: 1 }
}

/** One live chunk frame; `chunk` is the raw StreamChunk the loop publishes. */
function streamChunkFrame(chunk, attemptId = 'attempt-1', revision = 2, index = 0) {
  return { type: 'chunk', attemptId, revision, index, time: 1, chunk }
}

/** The terminal frame of one committed live attempt. */
function streamEndFrame(attemptId = 'attempt-1') {
  return {
    type: 'end',
    attemptId,
    revision: 9,
    index: 4,
    outcome: { kind: 'committed', eventType: 'assistant/message', seq: 9 },
  }
}

/**
 * Build one route context with fake session services.
 * @param {{ output?: string, turnFailure?: string, agentOptions?: Function, noServices?: boolean, events?: Function }} [options] - harness switches.
 * @returns {object} the harness.
 */
function makeHarness(options = {}) {
  const state = {
    body: null,
    bodyLimit: 0,
    output: options.output ?? '',
    turnFailure: options.turnFailure ?? '',
    archived: [],
    created: [],
    // The additive 「使用总结」 turn is its own short session; it is kept apart
    // from the generation branch so the branch assertions stay exact.
    summaryCreated: [],
    summaryArchived: [],
    summaryPrompt: '',
    summaryOutput: options.summaryOutput ?? '本次用了题框和公式，两张卡片地址没对上；下次先核对地址。',
    // The fake summary turn: the log carries it only after this delay, which
    // models DSH writing `turn/start` a moment after `followup` returns.
    summaryStartDelayMs: options.summaryStartDelayMs ?? 0,
    summaryReadyAt: 0,
    summaryDisposedAt: 0,
    messages: [],
    pendingPuts: [],
    pendingRemoves: [],
    cancelled: false,
    cancelCount: 0,
    cancelOptions: null,
    onCancel: null,
    whenIdle: () => Promise.resolve(),
    sessionId: '',
    listenerAtFollowup: false,
    events: options.events ?? (() => eventsFor(state.output, { turnFailure: state.turnFailure })),
  }
  /**
   * The fake `agent/assistant-stream` subscription: the Host registers one
   * listener per generate task, the test drives it with real frame shapes.
   */
  const watch = {
    entries: [],
    disposed: 0,
    watch(sessionId, listener) {
      const entry = { sessionId: String(sessionId), listener, active: true }
      watch.entries.push(entry)
      return () => {
        if (!entry.active) return false
        entry.active = false
        watch.disposed += 1
        return true
      }
    },
    emit(frame, sessionId) {
      let delivered = 0
      for (const entry of watch.entries) {
        if (!entry.active) continue
        if (sessionId !== undefined && entry.sessionId !== sessionId) continue
        entry.listener(frame)
        delivered += 1
      }
      return delivered
    },
  }
  // One fake agent per created task, so two answer tasks may be in flight at
  // once (walk + check) and each one's `agents.get(sessionId)` still finds its
  // own handle. A single task sees exactly the old behavior.
  const sessionAgents = new Map()
  const agent = {
    id: '',
    ctx: {
      get: name => options.noPromptService === true ? undefined : name === 'systemPrompt' ? promptService : undefined,
    },
    followup(message) {
      state.listenerAtFollowup = watch.entries.some(entry => entry.active && entry.sessionId === state.sessionId)
      state.messages.push(message)
    },
    whenIdle() {
      return state.whenIdle()
    },
    cancel(reason) {
      state.cancelled = true
      state.cancelCount += 1
      state.cancelOptions = reason ?? null
      if (typeof state.onCancel === 'function') state.onCancel()
    },
  }
  const promptService = {
    section: config => {
      state.sectionApplied = true
      // The hidden section is where the chapter/section text is fed; N7e's
      // "only these pages" assertion needs the literal text, not just a flag.
      state.sectionText = config !== null && typeof config === 'object' && typeof config.text === 'function'
        ? String(config.text())
        : ''
    },
  }
  const agents = {
    async create(createOptions) {
      const id = String(createOptions.sessionId ?? '')
      // The post-generation usage summary is one fresh, preset-free turn of its
      // own (`session-pdfdesk-usage-…`); it must not look like the branch.
      if (id.startsWith('session-pdfdesk-usage-')) {
        if (options.summaryFails === true) throw new Error('summary model down')
        state.summaryCreated.push(createOptions)
        return {
          agent: {
            followup(message) {
              state.summaryPrompt = String(message)
              state.summaryReadyAt = Date.now() + state.summaryStartDelayMs
            },
            whenIdle: async () => {},
            cancel() {},
          },
          async dispose() { state.summaryDisposedAt = Date.now() },
        }
      }
      state.created.push(createOptions)
      state.sessionId = createOptions.sessionId
      agent.id = createOptions.sessionId
      sessionAgents.set(id, agent)
      if (typeof createOptions.setup === 'function') await createOptions.setup(agent.ctx)
      return { agent }
    },
    get(sessionId) {
      return sessionAgents.get(sessionId) ?? (sessionId === state.sessionId ? agent : null)
    },
  }
  const query = {
    async readSession(sessionId) {
      if (String(sessionId).startsWith('session-pdfdesk-usage-')) {
        // Before the turn exists the log is empty, exactly like the real race.
        if (Date.now() < state.summaryReadyAt) return { sessionId, events: [] }
        return {
          sessionId,
          events: [
            { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
            {
              type: 'assistant/message',
              seq: 2,
              time: 2,
              data: { message: { content: [{ type: 'text', text: state.summaryOutput }] } },
            },
            { type: 'turn/end', seq: 3, time: 3, data: { reason: { kind: 'completed' } } },
          ],
        }
      }
      return { sessionId, events: state.events() }
    },
  }
  const workspace = {
    async archiveSession(sessionId, archiveOptions) {
      if (String(sessionId).startsWith('session-pdfdesk-usage-')) {
        state.summaryArchived.push({ sessionId, archiveOptions })
        return
      }
      state.archived.push({ sessionId, archiveOptions })
    },
  }
  const pendingStore = {
    entries: new Map(),
    puts: [],
    removes: [],
    async put(sessionId, value) {
      state.pendingPuts.push({ sessionId, value })
      pendingStore.entries.set(sessionId, value)
    },
    async get(sessionId) {
      return pendingStore.entries.get(sessionId) ?? null
    },
    async remove(sessionId) {
      state.pendingRemoves.push(sessionId)
      pendingStore.entries.delete(sessionId)
    },
  }
  const services = {
    agents,
    query,
    workspace,
    presets: undefined,
    agentOptions: options.agentOptions ?? (() => ({ provider: 'fake', model: 'fake-model' })),
    watchAssistantStream: watch.watch,
  }
  if (options.llm !== undefined) services.llm = options.llm
  const context = {
    config: { dataDir, toolsDir: join(dataDir, 'tools') },
    options: options.noServices === true ? {} : { sessionServices: () => services },
    catalog: async () => catalog,
    activeLibrary: async () => library,
    chapterFromQuery: async url => {
      const match = resolveChapter(catalog, url.searchParams.get('book') ?? '', (url.searchParams.get('code') ?? '').toLowerCase())
      if (match.ok) return match
      return { ...match, status: match.code === 'unknown-chapter' ? 404 : 400 }
    },
    chapterPdf: async (activeLibrary, book, code) => pdfPaths[code] ?? null,
    pending: pendingStore,
    mutationBody: async (request, response, limit) => {
      state.bodyLimit = limit
      return state.body
    },
  }
  const routes = createNoteRoutes(context)
  const noteRoute = routes.find(route => route.path === '/pdfdesk/note-task')
  const previewRoute = routes.find(route => route.path === '/pdfdesk/note-preview')
  return { state, context, routes, noteRoute, previewRoute, services, watch }
}

/**
 * One route call.
 * @param {object} harness - the harness.
 * @param {object} route - the route entry.
 * @param {string} method - HTTP method.
 * @param {string} path - path plus query.
 * @returns {Promise<object>} the fake response.
 */
async function call(harness, route, method, path) {
  const response = fakeResponse()
  const url = new URL(`http://127.0.0.1${path}`)
  await route.handler({ method, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, response, url)
  return response
}

/**
 * POST /note-task for one chapter.
 * @param {object} harness - the harness.
 * @param {string} book - book id.
 * @param {string} code - chapter code.
 * @param {object} [extra] - extra body fields.
 * @returns {Promise<object>} the response.
 */
async function startTask(harness, book, code, extra = {}) {
  harness.state.body = { kind: 'generate', book, code, ...extra }
  return call(harness, harness.noteRoute, 'POST', '/pdfdesk/note-task')
}

/**
 * Call `startNoteTask` directly, the way the route would after it forwards the
 * body. 片 G's `only` reaches the module this way (the route's own forwarding
 * is the other writer's case), so the unit contract stays testable here.
 * @param {object} harness - the harness whose services/config the start uses.
 * @param {string} code - chapter code.
 * @param {object} [extra] - `scope`/`section`/`only` and other start fields.
 * @returns {Promise<object>} the start result.
 */
async function startGenerate(harness, code, extra = {}) {
  const chapter = chapters.find(item => item.code === code)
  return startNoteTask({
    kind: 'generate',
    library,
    book: 'book1',
    code,
    chapter,
    bookTitle: '一本书',
    chapterTitle: chapter === undefined ? code : chapter.title,
    choice: null,
    replace: false,
    chapterPdf: harness.context.chapterPdf,
    pending: harness.context.pending,
    services: harness.services,
    config: harness.context.config,
    ...extra,
  })
}

/**
 * GET one task's status.
 * @param {object} harness - the harness.
 * @param {string} taskId - the id.
 * @param {boolean} [withLog] - whether to ask for the raw log.
 * @returns {Promise<object>} the response.
 */
async function getTask(harness, taskId, withLog = false) {
  harness.state.body = null
  return call(harness, harness.noteRoute, 'GET', `/pdfdesk/note-task?task=${encodeURIComponent(taskId)}${withLog ? '&log=1' : ''}`)
}

/**
 * Poll a task until it settles.
 * @param {object} harness - the harness.
 * @param {string} taskId - the id.
 * @param {string} wanted - state to wait for.
 * @param {number} [timeoutMs] - deadline.
 * @returns {Promise<object>} the final `task` payload.
 */
async function waitTask(harness, taskId, wanted, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    const response = await getTask(harness, taskId)
    last = response.json
    if (last !== undefined && last.task !== undefined && last.task.state === wanted) return last.task
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error(`task ${taskId} did not reach ${wanted}: ${JSON.stringify(last)}`)
}

/**
 * Poll a settled task's `log=1` payload until its log file is on disk.
 *
 * The runner sets the terminal `state` inside its `try`/`catch` and only writes
 * the support log from the `finally` (archive first, then `writeNoteLog`), so a
 * GET issued right after `waitTask` can still read `log: null`. Polling closes
 * that window; a timeout throws with the last payload so a missing log can
 * never pass as a green check.
 * @param {object} harness - the harness.
 * @param {string} taskId - the id.
 * @param {number} [timeoutMs] - deadline.
 * @returns {Promise<object>} the log record (never null).
 */
async function waitTaskLog(harness, taskId, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    const response = await getTask(harness, taskId, true)
    last = response.json
    if (last !== undefined && last !== null && last.log !== undefined && last.log !== null) return last.log
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error(`task ${taskId} had no log within ${timeoutMs}ms: ${JSON.stringify(last)}`)
}

/**
 * Poll a task until a predicate holds (the live progress changes on the Host's
 * one-second poller, so a state-only wait cannot see it).
 * @param {object} harness - the harness.
 * @param {string} taskId - the id.
 * @param {(task: object) => boolean} predicate - the condition.
 * @param {number} [timeoutMs] - deadline.
 * @returns {Promise<object>} the matching `task` payload.
 */
async function waitForTask(harness, taskId, predicate, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    const response = await getTask(harness, taskId)
    last = response.json
    if (last !== undefined && last.task !== undefined && predicate(last.task)) return last.task
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error(`task ${taskId} never matched: ${JSON.stringify(last)}`)
}

/**
 * The notebook as read from disk.
 * @param {object} harness - unused.
 * @param {string} code - chapter code.
 * @returns {Promise<object>} the notebook.
 */
async function readChapterNotebook(harness, code) {
  return readNotebook(library, 'book1', code)
}

/**
 * POST one answer start and normalize the route envelope.
 *
 * `kind: 'answer'` reuses `/pdfdesk/note-task`, so these cases go through the
 * real route (body parsing, chapter resolution, `startNoteTask`) and read the
 * same `{ ok, taskId }` / `{ ok: false, status, code, message }` shape the
 * module returns, so a refusal's code and copy stay assertable.
 * @param {object} harness - the harness.
 * @param {string} code - chapter code.
 * @param {object} [extra] - `action` and the answer's other fields.
 * @returns {Promise<{ ok: true, taskId: string } | { ok: false, status: number, code: string, message: string }>} the start result.
 */
async function startAnswer(harness, code, extra = {}) {
  const response = await startTask(harness, 'book1', code, { kind: 'answer', ...extra })
  if (response.statusCode === 202) return { ok: true, taskId: response.json.taskId }
  const body = response.json !== null && typeof response.json === 'object' ? response.json : {}
  const error = body.error !== null && typeof body.error === 'object' ? body.error : {}
  return { ok: false, status: response.statusCode, code: error.code, message: error.message }
}

/**
 * POST one locate start and normalize the route envelope (2026-12-14).
 *
 * `kind: 'locate'` reuses `/pdfdesk/note-task`, so these cases go through the
 * real route and read the same `{ ok, taskId }` / `{ ok: false, status, code,
 * message }` shape a client sees.
 * @param {object} harness - the harness.
 * @param {string} code - chapter code.
 * @param {object} [extra] - `text` and `hint`.
 * @returns {Promise<{ ok: true, taskId: string } | { ok: false, status: number, code: string, message: string }>} the start result.
 */
async function startLocate(harness, code, extra = {}) {
  const response = await startTask(harness, 'book1', code, { kind: 'locate', ...extra })
  if (response.statusCode === 202) return { ok: true, taskId: response.json.taskId }
  const body = response.json !== null && typeof response.json === 'object' ? response.json : {}
  const error = body.error !== null && typeof body.error === 'object' ? body.error : {}
  return { ok: false, status: response.statusCode, code: error.code, message: error.message }
}

/**
 * Seed the answer chapter's notebook: one theorem card that carries the one
 * guide-card example a `walk` answer works from.
 * @param {object[]} [blocks] - the card's blocks (the seeded example by default).
 * @returns {Promise<void>}
 */
async function seedAnswerNotebook(blocks) {
  const seeded = blocks ?? [{ type: 'guide-card', fields: { name: '自反', example: '取 $A=\\{1\\}$，每个元素都等于自己' } }]
  const notebook = upsertCard(emptyNotebook('book1', 'c19'), {
    address: 'thm-thm-1.1',
    kind: 'theorem',
    title: '定理 1.1',
    page: 1,
    blocks: seeded,
  }, 1)
  await writeNotebook(library, 'book1', 'c19', notebook)
}

/** One `walk` answer: a concrete example pushed all the way to the general case. */
const WALK_OUTPUT = '先取 $A=\\{1\\}$：$1\\in A$ 且 $1\\in A$，所以 $1\\in A\\Rightarrow 1\\in A$ 成立；把 $1$ 换成任意的 $x\\in A$，同一句话就是 $A\\subseteq A$。'

/** The same answer again, with a different example: 「重新生成」 must replace it. */
const WALK_REDO = '取 $A=\\{1,2\\}$：对 $1$ 与 $2$ 分别都有 $x\\in A\\Rightarrow x\\in A$，于是 $A\\subseteq A$；一般情形是同一句话。'

/* ------------------------------------------------------ route surface -- */
{
  const harness = makeHarness()
  const notePaths = ['/pdfdesk/notebook', '/pdfdesk/note-task', '/pdfdesk/note-preview', '/pdfdesk/note-html']
  ok('the notes domain gains the notebook, note-task, note-preview and note-html routes',
    harness.noteRoute !== undefined && harness.previewRoute !== undefined
    && notePaths.every(path => harness.routes.some(route => route.path === path)),
    harness.routes.map(route => route.path))
  const put = await call(harness, harness.noteRoute, 'PUT', '/pdfdesk/note-task')
  ok('note-task refuses a PUT with 405 method-not-allowed',
    put.statusCode === 405 && put.json.ok === false && put.json.error.code === 'method-not-allowed', put.json)
  const getPreview = await call(harness, harness.previewRoute, 'GET', '/pdfdesk/note-preview')
  ok('note-preview refuses a GET with 405 method-not-allowed',
    getPreview.statusCode === 405 && getPreview.json.error.code === 'method-not-allowed', getPreview.json)
  const unknownTask = await call(harness, harness.noteRoute, 'GET', '/pdfdesk/note-task?task=missing')
  ok('an unknown task is a 404 unknown-task',
    unknownTask.statusCode === 404 && unknownTask.json.error.code === 'unknown-task', unknownTask.json)
  harness.state.body = { kind: 'hide', book: 'book1', code: 'c01' }
  const wrongKind = await call(harness, harness.noteRoute, 'POST', '/pdfdesk/note-task')
  ok('an unknown kind is a 400 invalid-kind',
    wrongKind.statusCode === 400 && wrongKind.json.error.code === 'invalid-kind', wrongKind.json)
  const badChapter = await startTask(harness, 'book1', 'c99')
  ok('an unknown chapter is a 404 unknown-chapter',
    badChapter.statusCode === 404 && badChapter.json.error.code === 'unknown-chapter', badChapter.json)
  const noServices = makeHarness({ noServices: true })
  const unavailable = await startTask(noServices, 'book1', 'c08')
  ok('a host without session services answers 503 session-unavailable',
    unavailable.statusCode === 503 && unavailable.json.error.code === 'session-unavailable', unavailable.json)
  ok('the failed start created no session', noServices.state.created.length === 0)
}

/* ------------------------------------------- preconditions are 409 -- */
{
  const harness = makeHarness()
  const noPrefix = await startTask(harness, 'book1', 'c06')
  ok('a chapter without a shared prefix is a 409 need-prefix',
    noPrefix.statusCode === 409 && noPrefix.json.error.code === 'need-prefix', noPrefix.json)

  const noSource = await startTask(harness, 'book1', 'c03')
  ok('a ready prefix with no text/OCR is a 409 no-source',
    noSource.statusCode === 409 && noSource.json.error.code === 'no-source', noSource.json)

  const noOcr = await startTask(harness, 'book1', 'c04')
  ok('a scanned chapter without usable OCR is a 409 no-ocr',
    noOcr.statusCode === 409 && noOcr.json.error.code === 'no-ocr', noOcr.json)

  const noModel = makeHarness({ agentOptions: () => null })
  const missingModel = await startTask(noModel, 'book1', 'c10')
  ok('a chapter with no model selection is a 503 no-model',
    missingModel.statusCode === 503 && missingModel.json.error.code === 'no-model', missingModel.json)
  ok('the no-model refusal created no session', noModel.state.created.length === 0)
}

/* ------------------------------------------------ background reasoning ---- */
{
  const harness = makeHarness({ output: CARD_OUTPUT })
  harness.services.llm = {
    async resolveModelInfo() {
      return { reasoning: { efforts: [{ id: 'low' }, { id: 'high' }, { id: 'max' }] } }
    },
  }
  const started = await startTask(harness, 'book1', 'c23')
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('the hidden generation branch asks for the advertised high reasoning effort',
    task.state === 'done'
    && harness.state.created.some(item => item.agentOptions.reasoningEffort === 'high'),
    harness.state.created.map(item => item.agentOptions))

  const fallback = makeHarness({ output: CARD_OUTPUT })
  fallback.services.llm = {
    async resolveModelInfo() {
      return { reasoning: { efforts: [{ id: 'low' }, { id: 'medium' }, { id: 'max' }] } }
    },
  }
  const fallbackStarted = await startTask(fallback, 'book1', 'c24')
  await waitTask(fallback, fallbackStarted.json.taskId, 'done')
  ok('a model without a high effort keeps its default selection',
    fallback.state.created.every(item => item.agentOptions.reasoningEffort === undefined),
    fallback.state.created.map(item => item.agentOptions))
}

/* ------------------------------------------------ success + log -- */
{
  const harness = makeHarness({ output: CARD_OUTPUT })
  const started = await startTask(harness, 'book1', 'c01')
  ok('a generation starts with 202 { ok, taskId }',
    started.statusCode === 202 && started.json.ok === true
    && typeof started.json.taskId === 'string' && started.json.taskId.startsWith('note-'), started.json)
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('the task reports done with the agreed shape',
    task.state === 'done' && task.book === 'book1' && task.code === 'c01'
    && Number.isFinite(task.startedAt) && Number.isFinite(task.endedAt)
    && Array.isArray(task.cards) && task.cards.length === 2
    && task.error === undefined, task)
  ok('a default start is a full-chapter task and adds no scope/section fields',
    task.scope === undefined && task.section === undefined, Object.keys(task))
  ok('the status carries the model token usage',
    task.usage !== null && typeof task.usage === 'object' && task.usage.total === 30, task.usage)
  ok('the parsed preview cards carry only address and blocks',
    task.cards.every(card => Object.keys(card).sort().join(',') === 'address,blocks'), task.cards)

  const notebook = await readChapterNotebook(harness, 'c01')
  const sectionCard = notebook.cards.find(card => card.address === 's-1.1')
  const theoremCard = notebook.cards.find(card => card.address === 'thm-thm-1.1')
ok('the accepted batch is written to the chapter notebook',
  notebook.cards.length === 2
  && sectionCard !== undefined && sectionCard.kind === 'guide'
  && sectionCard.blocks.length === 2
  && sectionCard.blocks.some(block => block.type === 'guide-card')
  && sectionCard.blocks.some(block => block.type === 'guide-gap'), notebook.cards)
  ok('the Host fills the card kind/title/page from the source',
    sectionCard.title === '§1.1 集合' && sectionCard.page === 1
    && theoremCard !== undefined && theoremCard.kind === 'theorem', [sectionCard, theoremCard])
  ok('every written block carries the task session as provenance',
    sectionCard.blocks.every(block => block.source !== undefined && block.source.sessionId === harness.state.sessionId),
    sectionCard.blocks)
  ok('the generation branch is archived out of the chat session list',
    harness.state.archived.length === 1
    && harness.state.archived[0].archiveOptions.stopActivity === true, harness.state.archived)
  ok('the task writes one temporary pending intent for the reader tools',
    harness.state.pendingPuts.length === 1
    && harness.state.pendingPuts[0].value.bookId === 'book1'
    && harness.state.pendingPuts[0].value.code === 'c01'
    && harness.state.pendingPuts[0].value.mode === 'guide', harness.state.pendingPuts)
  ok('the temporary pending intent is removed when the task ends',
    harness.state.pendingRemoves.length === 1 && harness.state.pendingRemoves[0] === harness.state.sessionId,
    { removes: harness.state.pendingRemoves, session: harness.state.sessionId })
  ok('the runner created one fresh section branch with the guide mode',
    harness.state.created.length === 1
    && harness.state.created[0].meta.isSeeded === false
    && typeof harness.state.created[0].agentOptions.provider === 'string', harness.state.created[0])

  const log = await waitTaskLog(harness, started.json.taskId)
  ok('log=1 returns the raw support log',
    log !== null && typeof log === 'object' && log.format === 1
    && log.taskId === started.json.taskId && log.state === 'done', log)
  ok('the log holds the raw prompt, the raw answer and the model',
    typeof log.prompt === 'string' && log.prompt.includes('s-1.1')
    && log.output === CARD_OUTPUT
    && log.model !== null && log.model.model === 'fake-model', { prompt: log.prompt?.slice(0, 80), model: log.model })
  ok('the prompt asks the model to copy addresses verbatim and names the proof address shape',
    log.prompt.includes('逐字复制') && log.prompt.includes('proof-thm-thm-2.3.2'), log.prompt?.slice(0, 240))
  ok('the prompt fixes `$…$` / `$$…$$` and forbids the bracket delimiters',
    log.prompt.includes('$…$') && log.prompt.includes('$$…$$')
    && log.prompt.includes('\\(...\\)') && log.prompt.includes('\\[...\\]')
    && log.prompt.includes('禁止'), log.prompt?.slice(0, 600))
  ok('the prompt bans bare notation and gives a rendered inline example',
    log.prompt.includes('禁止裸写') && log.prompt.includes('Ind_H^G')
    && log.prompt.includes('$\\operatorname{Ind}_H^G f(s)=\\frac1h\\sum_{t\\in G}f(t^{-1}st)$')
    && log.prompt.includes('只把公式放进 $…$'), log.prompt?.slice(0, 600))
  ok('the prompt sent to the model carries the mid-sentence $$ ban and the a)/b) one-per-line rule',
    log.prompt.includes('同一句/同一段里的公式只能用单个 `$…$`')
    && log.prompt.includes('不得输出裸 `$` 或未配对的 `$$`')
    && log.prompt.includes('每一项必须单独起一行')
    && log.prompt.includes('禁止把 a) b) 挤在同一句/同一行里'), log.prompt?.slice(0, 600))
  ok('the log records the prefix provider, section kind and counts',
    log.prefix.provider === 'text' && log.prefix.scan === false
    && log.section.kind === 'chapter-text'
    && log.cards.parsed === 2 && log.cards.accepted === 2 && log.cards.blocksWritten === 3
    && log.usage.total === 30 && log.archived === true, {
      prefix: log.prefix,
      section: log.section,
      cards: log.cards,
      usage: log.usage,
      archived: log.archived,
    })
  ok('the log file lives under config.dataDir/note-tasks',
    (await stat(join(dataDir, 'note-tasks', `${started.json.taskId}.json`))).isFile())
  // 片 E: the log line is the deterministic sentence first, then the model's
  // paragraph — the paragraph is additive, never the whole summary.
  const summaryLines = typeof log.summary === 'string' ? log.summary.split('\n') : []
  ok('the log carries the deterministic sentence followed by the model\'s paragraph',
    summaryLines.length === 2
    && /^(?:没有写入卡片|本次写入 \d+ 张卡（解析 \d+ \/ 接受 \d+）)；用时 \d+ 秒。$/u.test(summaryLines[0])
    && summaryLines[1] === harness.state.summaryOutput, log.summary)
  ok('the summary prompt feeds metadata and structure counts, not the chapter or the generation prompt',
    typeof harness.state.summaryPrompt === 'string'
    && harness.state.summaryPrompt.includes('"product"')
    && harness.state.summaryPrompt.includes('"unmatchedAddresses"')
    && harness.state.summaryPrompt.includes('"tocReferenceCards"')
    && !harness.state.summaryPrompt.includes('逐字复制')
    && !harness.state.summaryPrompt.includes('A 是集合'), String(harness.state.summaryPrompt).slice(0, 200))
  ok('the summary is its own short archived session, not the generation branch',
    harness.state.summaryCreated.length === 1
    && harness.state.summaryArchived.length === 1
    && harness.state.summaryCreated[0].meta.isSeeded === false, harness.state.summaryCreated)

  // The registry stays authoritative while it still holds the task: a log
  // rewritten on disk must not replace a status the process already knows.
  await writeNoteLog(dataDir, started.json.taskId, {
    format: 1,
    taskId: started.json.taskId,
    kind: 'generate',
    book: 'book1',
    code: 'c01',
    state: 'failed',
    startedAt: 1,
    endedAt: 2,
    error: { code: 'bad-cards', message: 'disk' },
  })
  const stillMemory = await getTask(harness, started.json.taskId)
  ok('a task still in memory keeps its in-memory status over a disk log',
    stillMemory.statusCode === 200 && stillMemory.json.task.state === 'done'
    && Array.isArray(stillMemory.json.task.cards), stillMemory.json.task)

  const again = await startTask(harness, 'book1', 'c01')
  ok('a chapter whose task finished starts a new task',
    again.statusCode === 202 && again.json.taskId !== started.json.taskId, again.json)
  await waitTask(harness, again.json.taskId, 'done')
  const rerun = await readChapterNotebook(harness, 'c01')
ok('a rerun fills missing classes without duplicating the first block',
  rerun.cards.length === 2
  && rerun.cards.find(card => card.address === 's-1.1').blocks.length === 2, rerun.cards)
}

/* ----------------------------- status read-back after a Host restart -- */
{
  // A restart empties the in-memory registry, but `note-log.js` keeps every
  // ended task's support log. GET must rebuild the public terminal shape from
  // that log (200) instead of answering `unknown-task`; only a task with no log
  // anywhere is the 404. No fixture id above is ever registered in memory.
  const harness = makeHarness()
  const logDir = join(dataDir, 'note-tasks')
  await mkdir(logDir, { recursive: true })
  const BASE_LOG = {
    format: 1,
    kind: 'generate',
    book: 'book1',
    code: 'c01',
    sessionId: 'session-recovered',
    model: { provider: 'fake', model: 'fake-model' },
    prefix: { provider: 'text', scan: false, quality: 'ok' },
    section: { kind: 'chapter-text', chars: 123 },
    usage: { input: 10, output: 20, total: 30 },
    prompt: 'prompt',
    output: 'output',
    promptTruncated: false,
    outputTruncated: false,
    truncated: false,
    archived: true,
    error: null,
    warnings: [],
    cards: { parsed: 2, accepted: 2, blocksWritten: 3 },
    summary: '一段总结',
    startedAt: 1000,
    endedAt: 2000,
  }

  const doneId = 'note-recover-done'
  await writeNoteLog(dataDir, doneId, { ...BASE_LOG, taskId: doneId, state: 'done' })
  const done = await getTask(harness, doneId)
  ok('a task missing from memory but present on disk answers 200 from its log',
    done.statusCode === 200 && done.json.ok === true, done.json)
  ok('the rebuilt done task has the public terminal shape',
    done.json.task.id === doneId && done.json.task.kind === 'generate'
    && done.json.task.book === 'book1' && done.json.task.code === 'c01'
    && done.json.task.state === 'done'
    && done.json.task.startedAt === 1000 && done.json.task.endedAt === 2000
    && done.json.task.error === undefined
    && done.json.task.usage.total === 30, done.json.task)
  ok('the log\'s card-count summary is never exposed as the public cards array',
    done.json.task.cards === undefined && done.json.task.progress === undefined
    && done.json.task.warnings === undefined && done.json.task.truncated === undefined, done.json.task)
  const doneLog = await getTask(harness, doneId, true)
  ok('the rebuilt task still attaches its support log and usage summary',
    doneLog.statusCode === 200 && doneLog.json.log !== null
    && doneLog.json.log.taskId === doneId && doneLog.json.log.summary === '一段总结', doneLog.json.log)

  const failedId = 'note-recover-failed'
  await writeNoteLog(dataDir, failedId, {
    ...BASE_LOG,
    taskId: failedId,
    state: 'failed',
    error: { code: 'bad-cards', message: '模型写了别的地址' },
    warnings: [{ line: 3, address: 'thm-x', code: 'unknown-address' }],
    truncated: true,
  })
  const failed = await getTask(harness, failedId)
  ok('a rebuilt failed task keeps its error, warnings and truncation flag',
    failed.statusCode === 200 && failed.json.task.state === 'failed'
    && failed.json.task.error.code === 'bad-cards'
    && failed.json.task.error.message === '模型写了别的地址'
    && failed.json.task.warnings.length === 1
    && failed.json.task.warnings[0].address === 'thm-x'
    && failed.json.task.truncated === true, failed.json.task)

  const sectionId = 'note-recover-section'
  await writeNoteLog(dataDir, sectionId, {
    ...BASE_LOG,
    taskId: sectionId,
    state: 'done',
    scope: 'section',
    target: { id: 's-1.2', number: '1.2', title: '映射', page: 2, pageEnd: 3 },
  })
  const section = await getTask(harness, sectionId)
  ok('a rebuilt section task rebuilds the public target, not the log text stats',
    section.statusCode === 200 && section.json.task.scope === 'section'
    && section.json.task.section.id === 's-1.2'
    && section.json.task.section.number === '1.2'
    && section.json.task.section.title === '映射'
    && section.json.task.section.page === 2
    && section.json.task.section.pageEnd === 3
    && section.json.task.section.kind === undefined, section.json.task)

  const absorbId = 'note-recover-absorb'
  await writeNoteLog(dataDir, absorbId, {
    ...BASE_LOG,
    taskId: absorbId,
    kind: 'absorb',
    state: 'done',
    address: 'qa-1',
    card: { address: 'qa-1', blocks: 2 },
  })
  const absorb = await getTask(harness, absorbId)
  ok('a rebuilt absorb task keeps its kind and still carries no preview cards',
    absorb.statusCode === 200 && absorb.json.task.kind === 'absorb'
    && absorb.json.task.cards === undefined, absorb.json.task)

  const cancelledId = 'note-recover-cancelled'
  await writeNoteLog(dataDir, cancelledId, {
    ...BASE_LOG,
    taskId: cancelledId,
    state: 'cancelled',
    usage: null,
  })
  const cancelled = await getTask(harness, cancelledId)
  ok('a rebuilt cancelled task carries no error',
    cancelled.statusCode === 200 && cancelled.json.task.state === 'cancelled'
    && cancelled.json.task.error === undefined && cancelled.json.task.usage === undefined,
    cancelled.json.task)

  const runningId = 'note-recover-running'
  await writeNoteLog(dataDir, runningId, { ...BASE_LOG, taskId: runningId, state: 'running' })
  const running = await getTask(harness, runningId)
  ok('a log with a non-terminal state is not answered as a task',
    running.statusCode === 404 && running.json.error.code === 'unknown-task', running.json)

  await writeFile(join(logDir, 'note-recover-corrupt.json'), '{ not json', 'utf8')
  const corrupt = await getTask(harness, 'note-recover-corrupt')
  ok('a damaged log is still a 404 unknown-task',
    corrupt.statusCode === 404 && corrupt.json.error.code === 'unknown-task', corrupt.json)

  const unsafe = await call(harness, harness.noteRoute, 'GET', '/pdfdesk/note-task?task=..%2F..%2Fetc%2Fpasswd')
  ok('an id that is not a task id never reaches the disk',
    unsafe.statusCode === 404 && unsafe.json.error.code === 'unknown-task', unsafe.json)
}

/* ---------------------------------------- usage summary prompt (T-64) -- */

// The summary is a one-glance footnote, not a report: the prompt must cap it
// and must not ask for the old four-part 3–6 sentence coverage.
{
  const prompt = noteUsagePrompt({ cards: [] }, { output: '', parsed: null, accepted: 0, written: 0, archived: false })
  ok('the usage prompt caps the summary at 3 sentences / 120 characters',
    prompt.includes('最多 3 句') && prompt.includes('不超过 120 字')
    && !prompt.includes('3–6 句'), prompt.slice(0, 400))
  ok('the usage prompt asks only for structures, friction and one suggestion',
    prompt.includes('本次用了哪些结构') && prompt.includes('哪里不顺')
    && prompt.includes('一条具体建议') && prompt.includes('不写客套话'), prompt.slice(0, 600))
  ok('the usage prompt still carries the run metadata as JSON',
    prompt.includes('"product"') && prompt.includes('"book"'), prompt.slice(-400))
}

/* ------------------------------------------- usage summary failure -- */
{
  // The short summary turn is additive: a model failure there must leave the
  // generation done and the notebook written, and only add the warning.
  resetUsageSummaryBreaker()
  const harness = makeHarness({ output: CARD_OUTPUT, summaryFails: true })
  const started = await startTask(harness, 'book1', 'c01')
  const task = await waitTask(harness, started.json.taskId, 'done')
  const log = await waitTaskLog(harness, started.json.taskId)
  ok('a failed usage summary leaves the generation done and keeps the deterministic sentence',
    task.state === 'done' && log !== null && typeof log === 'object'
    && typeof log.summary === 'string' && log.summary !== ''
    && !log.summary.includes(harness.state.summaryOutput), { state: task.state, summary: log?.summary })
  ok('a failed usage summary is recorded as a warning beside the log',
    log !== null && log.summaryError !== undefined && log.summaryError.code === 'summary-failed',
    log?.summaryError)
}

/* ----------------------------- usage summary: the turn starts late -- */
{
  // The bug this guards: `whenIdle()` resolves while the session is still idle
  // (the turn is queued, not started), so the log is empty and the summary was
  // recorded as `summary-empty`. The fake here resolves idle at once and only
  // writes the turn 50 ms after `followup`; the Host must wait for the turn's
  // first log event instead of reading the empty log.
  const harness = makeHarness({ output: CARD_OUTPUT, summaryStartDelayMs: 50 })
  const started = await startTask(harness, 'book1', 'c01')
  await waitTask(harness, started.json.taskId, 'done')
  const log = await waitTaskLog(harness, started.json.taskId)
  ok('a summary turn that appears 50 ms after followup is still read',
    log !== null && typeof log.summary === 'string'
    && log.summary.endsWith(`\n${harness.state.summaryOutput}`), log?.summary)
  ok('a late-starting summary is not recorded as empty or a timeout',
    !Object.hasOwn(log, 'summaryError'), log?.summaryError)
  ok('the summary session is disposed only after its turn reached the log',
    harness.state.summaryReadyAt > 0
    && harness.state.summaryDisposedAt >= harness.state.summaryReadyAt, {
      readyAt: harness.state.summaryReadyAt,
      disposedAt: harness.state.summaryDisposedAt,
    })
}

/* -------------------------- usage summary: the turn never appears -- */
{
  // A summary turn that never reaches the session log must end as
  // `summary-timeout`, not as "the model said nothing". The wall clock is
  // advanced by hand so the 20 s budget is spent without a 20 s test; only this
  // direct call runs under the patched clock.
  const calls = { created: 0, cancelled: 0, disposed: 0, reads: 0 }
  const task = {
    kind: 'generate',
    state: 'running',
    prompt: '一段生成提示词',
    config: { dataDir },
    model: { provider: 'fake', model: 'fake-model' },
    services: {
      agents: {
        async create() {
          calls.created += 1
          return {
            agent: {
              followup() {},
              // The old race: idle is true before the turn started.
              whenIdle: () => new Promise(() => {}),
              cancel() { calls.cancelled += 1 },
            },
            async dispose() { calls.disposed += 1 },
          }
        },
      },
      query: {
        async readSession(sessionId) {
          calls.reads += 1
          return { sessionId, events: [] }
        },
      },
      workspace: { async archiveSession() {} },
    },
  }
  const realNow = Date.now
  let clock = realNow()
  Date.now = () => {
    clock += 10_000
    return clock
  }
  resetUsageSummaryBreaker()
  let usage = null
  try {
    usage = await noteUsageSummary(task, { output: '', parsed: null, accepted: 0, written: 0, archived: true })
  } finally {
    Date.now = realNow
  }
  ok('a summary turn that never appears times out as summary-timeout',
    usage !== null && usage.summary.startsWith('没有写入卡片；') && usage.warning !== null
    && usage.warning.code === 'summary-timeout', usage)
  ok('a timed-out summary cancels its queued turn and still disposes the session',
    calls.created === 1 && calls.cancelled === 1 && calls.disposed === 1 && calls.reads >= 1, calls)
}

/* ----------------- usage summary: a briefly unreadable session log -- */
{
  // The real failure behind a 「生成失败」 line after a good run
  // (note-8e0a0fa2): the generation was done and had written its cards, but the
  // final read of the summary session's log threw once right after DSH created
  // that session — a session that new can still lack a readable projection. One
  // retry has to absorb that transient miss. A second failure is a real log
  // problem and gets its own `summary-unreadable` code, which the reader shows
  // as 「使用总结失败」 instead of 「生成失败」.
  resetUsageSummaryBreaker()
  const turnStart = sessionId => ({
    sessionId,
    events: [{ type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } }],
  })
  const completeLog = sessionId => ({
    sessionId,
    events: [
      { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
      {
        type: 'assistant/message',
        seq: 2,
        time: 2,
        data: { message: { content: [{ type: 'text', text: '本次用了题框和公式。' }] } },
      },
      { type: 'turn/end', seq: 3, time: 3, data: { reason: { kind: 'completed' } } },
    ],
  })
  /**
   * One finished generate task whose only session is the summary turn.
   * @param {Function} readSession - the fake session reader.
   * @param {{ archived: number, disposed: number }} seen - cleanup counters.
   * @returns {object} the task.
   */
  const usageTask = (readSession, seen) => ({
    kind: 'generate',
    state: 'done',
    prompt: '一段生成提示词',
    config: { dataDir },
    model: { provider: 'fake', model: 'fake-model' },
    services: {
      agents: {
        async create() {
          return {
            agent: { followup() {}, whenIdle: async () => {}, cancel() {} },
            async dispose() { seen.disposed += 1 },
          }
        },
      },
      query: { readSession },
      workspace: { async archiveSession() { seen.archived += 1 } },
    },
  })
  const facts = { output: '', parsed: null, accepted: 0, written: 0, archived: true }

  const transient = { reads: 0 }
  const transientSeen = { archived: 0, disposed: 0 }
  const retried = await noteUsageSummary(usageTask(async sessionId => {
    transient.reads += 1
    if (transient.reads === 1) return turnStart(sessionId)
    if (transient.reads === 2) throw new Error("Cannot read properties of undefined (reading 'kind')")
    return completeLog(sessionId)
  }, transientSeen), facts)
  ok('a summary log that throws once is re-read and still yields the summary',
    retried.summary.endsWith('\n本次用了题框和公式。') && retried.warning === null,
    { retried, reads: transient.reads })
  ok('the transient read is retried exactly once',
    transient.reads === 3 && transientSeen.archived === 1 && transientSeen.disposed === 1, transient)

  // The broken log below is the second failure in a row; the breaker must not
  // take the summary-unreadable case away from this assertion.
  resetUsageSummaryBreaker()
  const broken = { reads: 0 }
  const brokenSeen = { archived: 0, disposed: 0 }
  const stuck = usageTask(async sessionId => {
    broken.reads += 1
    if (broken.reads === 1) return turnStart(sessionId)
    throw new Error('no readable projection yet')
  }, brokenSeen)
  const unreadable = await noteUsageSummary(stuck, facts)
  ok('a log that stays unreadable is summary-unreadable, not summary-failed',
    unreadable.summary.startsWith('没有写入卡片；') && unreadable.warning !== null
    && unreadable.warning.code === 'summary-unreadable'
    && unreadable.warning.message.startsWith('读不到使用总结会话日志：'), unreadable)
  ok('an unreadable summary log leaves the task state alone and still releases the session',
    stuck.state === 'done' && brokenSeen.archived === 1 && brokenSeen.disposed === 1,
    { state: stuck.state, seen: brokenSeen })
  resetUsageSummaryBreaker()
}

/* --------------------- usage summary: deterministic text + breaker -- */
{
  // 片 E (方案 C): the log line never depends on the short turn. The counts are
  // written by the Host, the model's paragraph is appended after them, and two
  // failed turns in a row stop asking for 30 minutes (process memory only).
  const facts = {
    product: { parsedCards: 42, acceptedCards: 42, blocksWritten: 42 },
    unmatchedAddresses: [{ address: 's-9.1' }, { address: 's-9.2' }, { address: 's-9.3' }],
    elapsedSeconds: 54,
    warnings: 2,
  }
  ok('the deterministic summary reads the run\'s own counts, addresses, seconds and warnings',
    summaryTextOf(facts)
      === '本次写入 42 张卡（解析 42 / 接受 42）；3 条地址没对上（s-9.1、s-9.2、s-9.3）；用时 54 秒；2 个警告。',
    summaryTextOf(facts))
  const noCards = { product: { parsedCards: 0, acceptedCards: 0, blocksWritten: 0 }, elapsedSeconds: 3 }
  // Accepted cards that never reached the notebook are still "nothing written".
  const nothingLanded = { product: { parsedCards: 2, acceptedCards: 2, blocksWritten: 0 }, elapsedSeconds: 3 }
  ok('a run that wrote no card says 没有写入卡片 instead of 0 张卡',
    summaryTextOf(noCards) === '没有写入卡片；用时 3 秒。'
    && summaryTextOf(nothingLanded) === '没有写入卡片；用时 3 秒。',
    { nothing: summaryTextOf(noCards), landed: summaryTextOf(nothingLanded) })
  const five = {
    product: { parsedCards: 5, acceptedCards: 5, blocksWritten: 5 },
    unmatchedAddresses: ['s-1', 's-2', 's-3', 's-4', 's-5'].map(address => ({ address })),
  }
  ok('more than three unmatched addresses name only the first three',
    summaryTextOf(five).includes('5 条地址没对上（s-1、s-2、s-3）')
    && !summaryTextOf(five).includes('s-4'), summaryTextOf(five))
  ok('the deterministic summary never throws on a facts record with nothing in it',
    summaryTextOf(null) === '没有写入卡片；用时 0 秒。'
    && summaryTextOf({ product: null }) === '没有写入卡片；用时 0 秒。',
    { nil: summaryTextOf(null), emptyProduct: summaryTextOf({ product: null }) })

  // `noteUsageFacts` is where the warning count comes from; without it the
  // sentence silently loses its last clause.
  const countedTask = {
    kind: 'generate',
    state: 'done',
    cards: [],
    warnings: [{ code: 'unmatched', address: 's-9.1' }, { code: 'truncated' }],
    source: null,
    usage: null,
    model: {},
    prefix: {},
    startedAt: 1000,
    endedAt: 3000,
  }
  const countedFacts = noteUsageFacts(countedTask, {
    output: '', parsed: null, accepted: 0, written: 0, archived: false,
  })
  ok('noteUsageFacts carries the warning count the sentence uses',
    countedFacts.warnings === 2 && summaryTextOf(countedFacts).endsWith('用时 2 秒；2 个警告。'),
    { warnings: countedFacts.warnings, text: summaryTextOf(countedFacts) })

  const MODEL_TEXT = '本次用了题框和公式。'
  const seen = { created: 0 }
  /**
   * One finished generation whose summary turn either fails at `create` or
   * answers `MODEL_TEXT`; every call is counted so a cooling breaker is visible.
   * @param {boolean} fail - whether the summary session creation throws.
   * @returns {object} the task.
   */
  const breakerTask = fail => ({
    kind: 'generate',
    state: 'done',
    prompt: '一段生成提示词',
    config: { dataDir },
    model: { provider: 'fake', model: 'fake-model' },
    services: {
      agents: {
        async create() {
          seen.created += 1
          if (fail) throw new Error('summary model down')
          return {
            agent: { followup() {}, whenIdle: async () => {}, cancel() {} },
            async dispose() {},
          }
        },
      },
      query: {
        async readSession(sessionId) {
          return {
            sessionId,
            events: [
              { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
              {
                type: 'assistant/message',
                seq: 2,
                time: 2,
                data: { message: { content: [{ type: 'text', text: MODEL_TEXT }] } },
              },
              { type: 'turn/end', seq: 3, time: 3, data: { reason: { kind: 'completed' } } },
            ],
          }
        },
      },
      workspace: { async archiveSession() {} },
    },
  })
  const expectedText = summaryTextOf(noteUsageFacts(breakerTask(false), facts))

  resetUsageSummaryBreaker()
  const failedOnce = await noteUsageSummary(breakerTask(true), facts)
  const failedTwice = await noteUsageSummary(breakerTask(true), facts)
  ok('the first two summary failures in a row still ask the model',
    failedOnce.warning?.code === 'summary-failed' && failedTwice.warning?.code === 'summary-failed'
    && seen.created === 2, { failedOnce, failedTwice, seen })
  const cooling = await noteUsageSummary(breakerTask(false), facts)
  ok('the third attempt inside the cooldown starts no model session',
    cooling.warning !== null && cooling.warning.code === 'summary-cooling'
    && cooling.warning.message === '使用总结连续失败，暂停 30 分钟'
    && seen.created === 2, { cooling, seen })
  ok('a cooling summary still carries the deterministic sentence',
    cooling.summary === expectedText, cooling.summary)

  resetUsageSummaryBreaker()
  const askedAgain = await noteUsageSummary(breakerTask(true), facts)
  const recovered = await noteUsageSummary(breakerTask(false), facts)
  ok('a successful summary is the deterministic sentence plus the model paragraph',
    recovered.warning === null && recovered.summary === `${expectedText}\n${MODEL_TEXT}`
    && askedAgain.warning?.code === 'summary-failed' && seen.created === 4, { recovered, seen })
  const thirdFail = await noteUsageSummary(breakerTask(true), facts)
  ok('a success clears the streak, so the next failure still asks the model',
    thirdFail.warning?.code === 'summary-failed' && seen.created === 5, { thirdFail, seen })
  resetUsageSummaryBreaker()
}

/* ------------------------------------------------- per-section scope -- */
{
  // N7e: 「生成本章笔记」 expands into 全章 + 各节. A section start reuses the
  // whole generation but lists only that section, feeds only its pages to the
  // guide branch, and writes only its addresses. The reader writes the index
  // when it opens the chapter; a section start never builds it.
  await writeSource(library, 'book1', 'c15', buildSourceRecord({
    book: 'book1',
    code: 'c15',
    text: TWO_SECTION_TEXT,
    provider: 'text',
    quality: 'ok',
    pdf: null,
  }))
  // A neighbouring section's card must survive the run untouched.
  await writeNotebook(library, 'book1', 'c15', upsertCard(emptyNotebook('book1', 'c15'), {
    address: 's-1.2',
    kind: 'guide',
    title: '§1.2 映射',
    page: 2,
    blocks: [{ type: 'guide-gap', text: '其它节的旧缺口' }],
  }, 1000))

  const SECTION_OUTPUT = [
    '{"address":"s-1.1","blocks":[{"type":"guide-gap","text":"本节缺口一"}]}',
    '{"address":"thm-thm-1.1","blocks":[{"type":"guide-gap","text":"本节缺口"}]}',
    '{"address":"s-1.2","blocks":[{"type":"guide-card","fields":{"condition":"其它节条件"}}]}',
  ].join('\n')
  const harness = makeHarness({ output: SECTION_OUTPUT })
  const started = await startTask(harness, 'book1', 'c15', { scope: 'section', section: '1.1' })
  ok('a section start is accepted with 202 { ok, taskId }',
    started.statusCode === 202 && started.json.ok === true && typeof started.json.taskId === 'string', started.json)
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('a section task reports its scope and the resolved section',
    task.scope === 'section' && task.section !== undefined
    && task.section.id === 's-1.1' && task.section.number === '1.1'
    && task.section.page === 1 && task.section.pageEnd === 1, task)

  const log = await waitTaskLog(harness, started.json.taskId)
  ok('the section prompt names the section and says other sections are out',
    log.prompt.includes('只生成 §1.1 集合（第 1–1 页）') && log.prompt.includes('其它节不要写'),
    log.prompt.slice(0, 900))
  ok('the section prompt lists only that section\'s address index',
    log.prompt.includes('s-1.1') && log.prompt.includes('thm-thm-1.1')
    && !log.prompt.includes('s-1.2') && !log.prompt.includes('thm-thm-1.2')
    && !log.prompt.includes('thm-cor-1.3'), log.prompt.slice(-900))
  ok('only the section page range is fed to the guide branch',
    typeof harness.state.sectionText === 'string'
    && harness.state.sectionText.includes('定理 1.1')
    && !harness.state.sectionText.includes('定理 1.2')
    && !harness.state.sectionText.includes('推论 1.3'), harness.state.sectionText)
  ok('the section log records the page window and the sliced size',
    log.scope === 'section' && log.target !== null && log.target.id === 's-1.1'
    && Array.isArray(log.section.pages) && log.section.pages.join(',') === '1,1'
    && log.section.chars < TWO_SECTION_TEXT.length, { section: log.section, target: log.target })

  const notebook = await readChapterNotebook(harness, 'c15')
  const sectionCard = cardOf(notebook, 's-1.1')
  const theoremCard = cardOf(notebook, 'thm-thm-1.1')
  const neighbour = cardOf(notebook, 's-1.2')
  ok('the section batch writes the section and its theorems',
    sectionCard !== null && sectionCard.blocks.some(block => block.type === 'guide-gap')
    && theoremCard !== null && theoremCard.blocks.some(block => block.type === 'guide-gap'), notebook.cards)
  ok('the neighbouring section is neither cleared nor rewritten',
    neighbour !== null && neighbour.blocks.length === 1
    && neighbour.blocks[0].type === 'guide-gap' && neighbour.blocks[0].text === '其它节的旧缺口', neighbour)
  ok('a card the model wrote for another section is dropped with a warning',
    Array.isArray(task.warnings) && task.warnings.some(item => item.address === 's-1.2' && item.code === 'other-section')
    && Array.isArray(log.warnings) && log.warnings.some(item => item.address === 's-1.2' && item.code === 'other-section')
    && log.cards.parsed === 3 && log.cards.accepted === 2 && log.cards.blocksWritten === 2,
    { warnings: task.warnings, log: log.cards })

  const badSection = await startTask(harness, 'book1', 'c15', { scope: 'section', section: '9.9' })
  ok('an unknown section is a 422 bad-section',
    badSection.statusCode === 422 && badSection.json.error.code === 'bad-section', badSection.json)
  const missingSection = await startTask(harness, 'book1', 'c15', { scope: 'section' })
  ok('a section start without a section id is a 422 bad-section',
    missingSection.statusCode === 422 && missingSection.json.error.code === 'bad-section', missingSection.json)
  const badScope = await startTask(harness, 'book1', 'c15', { scope: 'chapter' })
  ok('an unknown scope is a 400 invalid-scope',
    badScope.statusCode === 400 && badScope.json.error.code === 'invalid-scope', badScope.json)

  // An answer that only wrote a neighbour must not be reported as 「笔记已生成」:
  // the filtered batch is empty, so the task fails and writes nothing.
  harness.state.output = '{"address":"s-1.2","blocks":[{"type":"guide-card","fields":{"condition":"越界条件"}}]}'
  const stray = await startTask(harness, 'book1', 'c15', { scope: 'section', section: '1.1' })
  const strayTask = await waitTask(harness, stray.json.taskId, 'failed')
  ok('a section answer that only wrote another section fails without writing',
    strayTask.error !== undefined && strayTask.error.code === 'bad-cards'
    && cardOf(await readChapterNotebook(harness, 'c15'), 's-1.2').blocks.length === 1, strayTask.error)

  // 2026-12-13: the note page renders its skeleton from an in-memory record, so
  // 「生成本节」 must not depend on a source file the reader never wrote. A section
  // start builds the derived index itself — the same `ensureTaskSource` a
  // whole-chapter run already used — and stays scoped to that section; the
  // refusal survives only for a chapter whose text has no sections at all.
  // The answer is junk on purpose: this fixture must prove the run was accepted
  // and scoped, without writing a notebook the cancelled-run test below needs to
  // be absent.
  const noIndex = makeHarness({ output: '这不是 JSONL' })
  const built = await startTask(noIndex, 'book1', 'c16', { scope: 'section', section: '1.1' })
  ok('a section start builds the index it needs instead of refusing',
    built.statusCode === 202 && typeof built.json.taskId === 'string', built.json)
  const builtSource = await readSource(library, 'book1', 'c16')
  ok('the derived index is written for the section run',
    builtSource !== null && Array.isArray(builtSource.sections) && builtSource.sections.length > 0,
    builtSource?.sections)
  const builtTask = await waitTask(noIndex, built.json.taskId, 'failed')
  ok('a built-index run stays scoped to its section and writes nothing when the answer is junk',
    builtTask.state === 'failed' && builtTask.scope === 'section'
    && await readFile(notebookFile(library, 'book1', 'c16'), 'utf8').catch(() => null) === null, builtTask)
}

/* -------------------- a record from an older parser is rebuilt -- */
{
  // 2026-12-13: parser v4 stopped taking a page's running header for a new
  // section. A record an older parser wrote describes a different section index
  // (a six-section chapter listed twenty-eight), so a run must rebuild it
  // instead of reusing it — otherwise the note page would keep showing the
  // duplicates and every one of them could be generated again.
  const stale = buildSourceRecord({
    book: 'book1', code: 'c18', text: GOOD_TEXT, provider: 'text', quality: 'ok', pdf: null,
  })
  await writeSource(library, 'book1', 'c18', { ...stale, parserVersion: 3 })
  const harness = makeHarness({ output: CARD_OUTPUT })
  const began = await startTask(harness, 'book1', 'c18')
  ok('a run on a stale-generation record is accepted',
    began.statusCode === 202 && typeof began.json.taskId === 'string', began.json)
  const rebuilt = await readSource(library, 'book1', 'c18')
  ok('the stored record is rebuilt with the current parser generation',
    rebuilt !== null && rebuilt.parserVersion === PARSER_VERSION, rebuilt?.parserVersion)
  await waitTask(harness, began.json.taskId, 'done')
}

/* ------------------------------ address index kind + exercise hint -- */
{
  // The c07 failure: the index printed the address family (`theorem`) for
  // `thm-exr-6`, so the model wrote an exercise as a theorem skeleton. This
  // synthetic source pins the kind contract without touching the fixtures.
  const source = {
    code: 'c07',
    sections: [{ id: 's-1.1', number: '1.1', title: '集合', page: 1 }],
    theorems: [
      { id: 'thm-thm-6', kind: 'thm', number: '6', title: '主定理', page: 2 },
      { id: 'thm-exr-6', kind: 'exr', number: '6', title: '习题六', page: 9 },
    ],
    proofs: [{ id: 'proof-thm-thm-6', theoremId: 'thm-thm-6', steps: [] }],
    figures: [],
    tables: [],
  }
  const built = noteTaskPrompt({ source, bookTitle: '一本书', chapterTitle: '第 6 章', scan: false })
  const lines = built.prompt.split('\n')
  const theoremLine = lines.find(line => line.startsWith('thm-thm-6 |'))
  const exerciseLine = lines.find(line => line.startsWith('thm-exr-6 |'))
  // 2026-12-14: 习题 have no address line at all. They live on their 「习题一」
  // product page, generated by the exercise session; the note task used to list
  // them and ask for a 解题思路 derivation, which is what the reader saw as a
  // pile of 推导/解 callouts.
  ok('the address index prints the notebook kind and lists no exercise',
    built.prompt.includes('地址索引（address | kind | 印刷标题 | 页')
    && theoremLine !== undefined && theoremLine.includes(' | theorem | ')
    && exerciseLine === undefined && !built.prompt.includes('thm-exr-6'),
    { theoremLine, exerciseLine })
  ok('the task no longer asks for a derivation or an exercise block',
    // The two names survive only as a ban, never as an instruction.
    !built.prompt.includes('一次完整推导') && !built.prompt.includes('习题地址写解题思路')
    && !built.prompt.includes('练习结果或解答摘要')
    && built.prompt.includes('不要输出 qa、guide-derivation、exercise'), built.prompt.slice(0, 1200))
  ok('guide-card asks for a short name plus the book\'s own text, not the four fields',
    built.prompt.includes('name 字段是 4–8 字短名')
    && built.prompt.includes('text 字段逐字抄书上原文')
    && built.prompt.includes('这两类不再写 condition/conclusion/trigger/example')
    // 2026-12-14（第三轮，片 H）：例子卡只要「标题 + 一句怎么用 + 关键式子」。
    // 上一轮把 example 卡成 80 字，模型写得完但读者看不出用法；现在一句 ≤200 字、
    // 公式不计字数，可以带 1–2 个关键式子，但绝不再抄原文、写 text 或四字段。
    && built.prompt.includes('example（例）的 guide-card 只写两样')
    && built.prompt.includes('name（4–8 字，概括这个例子')
    && built.prompt.includes('不要用定理的名字，也不要写「关于……的例子」')
    && built.prompt.includes('一句话')
    && built.prompt.includes('≤200 字')
    && built.prompt.includes('中文按字计')
    && built.prompt.includes('公式不计')
    && built.prompt.includes('哪一条/哪个条件')
    && built.prompt.includes('用在哪一步')
    && built.prompt.includes('于是得到什么')
    && built.prompt.includes('1–2 个关键式子')
    && built.prompt.includes('不要复述题面')
    && built.prompt.includes('不要写计算过程')
    && built.prompt.includes('于是这个例子说明了')
    && built.prompt.includes('正例：')
    && built.prompt.includes('反例（不接受）')
    && built.prompt.includes('不要写 text')
    && built.prompt.includes('不要抄原文')
    && built.prompt.includes('不写 condition/conclusion/trigger')
    && built.prompt.includes('习题地址不写 guide-card')
    && !built.prompt.includes('不超过 80 字')
    && !built.prompt.includes('写命题骨架'), built.prompt.slice(0, 1600))
  ok('the guide-card section forbids the book\'s background, history and preface',
    // 2026-12-14（片 H）：背景与历史默认不进笔记，只由答疑讲。
    built.prompt.includes('笔记只收定义、定理、例子')
    && built.prompt.includes('书上的背景、历史、前言式叙述')
    && built.prompt.includes('一律不要写进任何卡片')
    && built.prompt.includes('由答疑去讲')
    && built.prompt.includes('不超过 300 字')
    && built.prompt.includes('讲故事式'), built.prompt.slice(0, 1800))
  ok('the math-writing rule asks for Chinese quotation marks, not ASCII quotes',
    built.prompt.includes('正文里要引号时用「」或『』')
    && built.prompt.includes('不要写 ASCII 双引号'), built.prompt.slice(0, 2000))
  ok('the math-writing rule covers name/text and the example card\'s name, and a paragraph break is a \\n escape',
    built.prompt.includes('段间写 \\n')
    && built.prompt.includes('工具参数里的 text 仍是单个字符串，不能真换行')
    // 2026-12-14: 例子卡不再有 fields，写法口径改成「name/example（例）」。
    && built.prompt.includes('guide-card 的 name/text（定理/定义）与 name/example（例）'),
    built.prompt.slice(0, 1600))
  ok('the math-writing rule forbids $$ inside a sentence and gives the real c17 counterexample plus inline/standalone positives',
    built.prompt.includes('同一句/同一段里的公式只能用单个 `$…$`')
    && built.prompt.includes('`$$…$$` 前后必须是换行、独占一行')
    && built.prompt.includes('不得输出裸 `$` 或未配对的 `$$`')
    && built.prompt.includes('平移算子：$$(T_{t_0} f)(t) := f(t - t_0).$$ 如果等式 $$A(T_{t_0} f) = T_{t_0}(Af)$$')
    && built.prompt.includes('句内写 `平移算子 $T_{t_0}$ 满足…`')
    && built.prompt.includes('或让 `$$…$$` 独占一行：`$$A(T_{t_0} f) = T_{t_0}(Af)$$`'),
    built.prompt.slice(0, 2200))
  ok('the prompt puts a)/b)/c), (i)(ii)(iii), 1) 2) 3) and （a）（b） items on separate lines, and **如果**/**则** too',
    built.prompt.includes('`a)` `b)` `c)`')
    && built.prompt.includes('`(i)(ii)(iii)`')
    && built.prompt.includes('`1)` `2)` `3)`')
    && built.prompt.includes('`（a）` `（b）`')
    && built.prompt.includes('每一项必须单独起一行')
    && built.prompt.includes('JSON 字符串里用 \\n 分隔')
    && built.prompt.includes('禁止把 a) b) 挤在同一句/同一行里')
    && built.prompt.includes('`**如果**`、`**则**` 等引导词也各自独立成行')
    && built.prompt.includes('a) b) c) 等并列条件/步骤也逐项单独成行，每项之间同样写 \\n'),
    built.prompt.slice(0, 2200))
  ok('the note prompt no longer asks for plain Unicode or bans LaTeX',
    !built.prompt.includes('纯 Unicode') && !built.prompt.includes('不要写 LaTeX')
    && !built.prompt.includes('禁 LaTeX') && !built.prompt.includes('不用 LaTeX'), built.prompt.slice(0, 2200))
  ok('the limits line keeps text at 20000 and counts name as an 8000-char field',
    built.prompt.includes('每块 text ≤20000 字')
    && built.prompt.includes('fields 里每个字段（含 name）≤8000 字'), built.prompt.slice(0, 1600))
  // The source has a theorem, an exercise and a proof: the exercise address is
  // no longer listed (2026-12-14), so the index carries three.
  ok('the kind column lists every address except the retired exercise one',
    built.addresses === 3 && built.listed === 3, { addresses: built.addresses, listed: built.listed })
}

/* --------------------------------------------- scan chapter + OCR gate -- */
{
  const harness = makeHarness({ output: CARD_OUTPUT })
  const started = await startTask(harness, 'book1', 'c13')
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('a scanned chapter whose OCR passes the gate generates normally',
    task.state === 'done' && Array.isArray(task.cards) && task.cards.length === 2, task)
  const source = await readSource(library, 'book1', 'c13')
  ok('the scan source is parsed from the OCR file',
    source !== null && source.provider === 'ocr', source === null ? null : source.provider)
  const log = await waitTaskLog(harness, started.json.taskId)
  ok('the scan task log records the OCR provider and the scan-map section',
    log.prefix.provider === 'ocr' && log.prefix.scan === true
    && log.section.kind === 'scan-map' && log.section.chars > 0, {
      prefix: log.prefix,
      section: log.section,
    })
  const notebook = await readChapterNotebook(harness, 'c13')
  ok('the scan batch is written to the notebook', notebook.cards.length === 2, notebook.cards)
  ok('the scan task bound and removed the temporary pending intent',
    harness.state.pendingPuts.length === 1
    && harness.state.pendingPuts[0].value.code === 'c13'
    && harness.state.pendingRemoves.length === 1, {
      puts: harness.state.pendingPuts,
      removes: harness.state.pendingRemoves,
    })

  const belowGate = makeHarness({ output: CARD_OUTPUT })
  const refused = await startTask(belowGate, 'book1', 'c14')
  ok('an OCR sidecar below the quality gate is a 409 no-ocr',
    refused.statusCode === 409 && refused.json.error.code === 'no-ocr', refused.json)
  ok('the OCR gate refusal creates no session', belowGate.state.created.length === 0)

  // 2026-12-15: the reader's explicit allowance reopens the gate for this
  // chapter — the same OCR that was refused above now generates notes. No
  // automatic relaxation: this only happens after ocr-allow.json exists.
  await writeOcrAllow(libraryDir, 'book1', 'c14', c14Ocr)
  const allowedHarness = makeHarness({ output: CARD_OUTPUT })
  const allowed = await startTask(allowedHarness, 'book1', 'c14')
  ok('the reader\'s explicit OCR allowance reopens the gate for that chapter',
    allowed.statusCode === 202 && typeof allowed.json.taskId === 'string', allowed.json)
  if (allowed.statusCode === 202) {
    const allowedTask = await waitTask(allowedHarness, allowed.json.taskId, 'done')
    const allowedLog = await waitTaskLog(allowedHarness, allowed.json.taskId)
    ok('the allowed OCR task runs to done and keeps the OCR source',
      allowedTask.state === 'done' && allowedTask.code === 'c14'
      && allowedLog.prefix.provider === 'ocr' && allowedLog.prefix.scan === true, allowedLog.prefix)
  }
  const maskedHarness = makeHarness({ output: CARD_OUTPUT })
  const maskedStart = await startTask(maskedHarness, 'book1', 'c14', { scope: 'section', section: '1.1' })
  ok('an allowed scan section starts with its reading unit',
    maskedStart.statusCode === 202, maskedStart.json)
  if (maskedStart.statusCode === 202) {
    await waitTask(maskedHarness, maskedStart.json.taskId, 'done')
    ok('the allowed scan masks its needsReview page in the section text',
      typeof maskedHarness.state.sectionText === 'string'
      && maskedHarness.state.sectionText.includes('第 2 页 OCR 未完整识别，本页内容未提供')
      && !maskedHarness.state.sectionText.includes('推论 1.2 空集是唯一的。'),
      maskedHarness.state.sectionText)
  }
}

/* ------------------------ scan section: its own pages, no pdf_text -- */
{
  // T-75: a scan section task used to spend its first steps reading the pages
  // with pdf_text. The section's OCR pages now ride in the same hidden section
  // as the chapter map; `text.md` is only 「本页无文本」 markers and must not be
  // the source. c13's OCR covers pages 1–2, so the window is 1–2.
  const harness = makeHarness({ output: CARD_OUTPUT })
  const started = await startTask(harness, 'book1', 'c13', { scope: 'section', section: '1.1' })
  const task = await waitTask(harness, started.json.taskId, 'done')
  const log = await waitTaskLog(harness, started.json.taskId)
  ok('a scan section feeds its own literal OCR pages into the hidden section',
    task.state === 'done' && typeof harness.state.sectionText === 'string'
    && harness.state.sectionText.includes('本节原文（第 1–2 页）')
    && harness.state.sectionText.includes('定理 1.1 对任意集合 A')
    && harness.state.sectionText.includes('## 第 1 页')
    && harness.state.sectionText.includes('## 第 2 页'), harness.state.sectionText)
  ok('the scan section keeps the chapter map before its pages',
    typeof harness.state.sectionText === 'string'
    && harness.state.sectionText.indexOf('章节地图') >= 0
    && harness.state.sectionText.indexOf('章节地图') < harness.state.sectionText.indexOf('本节原文'),
    harness.state.sectionText)
  ok('the scan-section prompt names the page window and forbids pdf_text again',
    log.prompt.includes('本节原文已给出') && log.prompt.includes('不要再用 pdf_text')
    && log.prompt.includes('第 1–2 页')
    && !log.prompt.includes('需要正文时用 pdf_text'), log.prompt.slice(-1200))
  ok('the scan-section log records the window and the injected size',
    log.section.kind === 'scan-map' && Array.isArray(log.section.pages)
    && log.section.pages.join(',') === '1,2' && log.section.chars > 100, log.section)

  // c17 has usable OCR but no page markers and no text.md: there is nothing to
  // inject, and the start must keep working through the pdf_text branch.
  const fallback = makeHarness({ output: CARD_OUTPUT })
  const fallbackStarted = await startTask(fallback, 'book1', 'c17', { scope: 'section', section: '1.1' })
  const fallbackTask = await waitTask(fallback, fallbackStarted.json.taskId, 'done')
  const fallbackLog = await waitTaskLog(fallback, fallbackStarted.json.taskId)
  ok('a scan section with no usable page text keeps the pdf_text fallback',
    fallbackTask.state === 'done'
    && fallbackLog.prompt.includes('需要正文时用 pdf_text')
    && !fallbackLog.prompt.includes('本节原文已给出')
    && !fallback.state.sectionText.includes('本节原文'), fallbackLog.prompt.slice(-800))

  // The prompt wording itself, without a live run: the flag is the only switch.
  const sectionSource = {
    code: 'c-scan',
    sections: [{ id: 's-1.1', number: '1.1', title: '集合', page: 1 }],
    theorems: [],
    proofs: [],
    figures: [],
    tables: [],
  }
  const window = { id: 's-1.1', number: '1.1', title: '集合', page: 1, pageEnd: 3 }
  const asked = noteTaskPrompt({
    source: sectionSource, bookTitle: '一本书', chapterTitle: '第 1 章', scan: true, section: window,
  })
  ok('without injected pages a scan section still asks the model for pdf_text',
    asked.prompt.includes('需要正文时用 pdf_text 读 第 1–3 页')
    && !asked.prompt.includes('本节原文已给出'), asked.prompt.slice(-500))
  const injected = noteTaskPrompt({
    source: sectionSource, bookTitle: '一本书', chapterTitle: '第 1 章', scan: true, section: window, sectionText: true,
  })
  ok('with injected pages the scan-section prompt drops the pdf_text request',
    injected.prompt.includes('本节原文已给出') && injected.prompt.includes('不要再用 pdf_text')
    && !injected.prompt.includes('需要正文时用 pdf_text'), injected.prompt.slice(-500))
  // 2026-12-14: a slice cut at the budget is not "the whole section is given".
  // The prompt used to claim that anyway (while the block itself named the
  // missing pages); the model burned a turn on the contradiction.
  const partial = noteTaskPrompt({
    source: sectionSource, bookTitle: '一本书', chapterTitle: '第 1 章', scan: true, section: window,
    sectionText: true, sectionMissing: { from: 2, to: 3 },
  })
  ok('a cut section slice names the missing pages and asks for pdf_text first',
    !partial.prompt.includes('本节原文已给出')
      && !partial.prompt.includes('不要再用 pdf_text')
      && partial.prompt.includes('第 2–3 页还没有给出')
      && partial.prompt.includes('先用 pdf_text')
      && partial.prompt.includes('一次性'), partial.prompt.slice(-600))
  // The default budget now fits a real 23-page section (~40k chars); the old
  // 16,000 kept nine pages and sent the model through two extra reasoning turns.
  const longSectionText = Array.from({ length: 23 }, (item, index) => `## 第 ${index + 1} 页\n\n${'长'.repeat(1700)}`).join('\n\n')
  const wholeLong = sectionPageText(longSectionText, 1, 23)
  ok('the default section budget fits a 23-page section whole',
    wholeLong !== null && wholeLong.keptTo === 23 && wholeLong.omittedFrom === 0
      && NOTE_SECTION_TEXT_CHARS >= 40_000, wholeLong && { keptTo: wholeLong.keptTo, omittedFrom: wholeLong.omittedFrom })
  const stillCut = sectionPageText(longSectionText, 1, 23, 5000)
  ok('an over-budget slice still reports the pages it left out',
    stillCut !== null && stillCut.omittedFrom > 0 && scanSectionBlock(stillCut).includes('本节后几页未给出'), stillCut)

  // The budget cap cuts on a page boundary and says which pages are missing.
  const longPage = '长'.repeat(900)
  const longText = [
    '## 第 1 页', '', longPage, '',
    '## 第 2 页', '', longPage, '',
    '## 第 3 页', '', longPage,
  ].join('\n')
  const clipped = sectionPageText(longText, 1, 3, 1500)
  ok('an over-budget section is cut on a page boundary, never mid-sentence',
    clipped !== null && clipped.text.includes('## 第 1 页')
    && !clipped.text.includes('## 第 2 页')
    && clipped.omittedFrom === 2 && clipped.omittedTo === 3, clipped)
  const clippedBlock = scanSectionBlock(clipped)
  ok('the cut section names the later pages it left out',
    clippedBlock.includes('本节原文（第 1–3 页）')
    && clippedBlock.includes('本节后几页未给出：第 2–3 页')
    && clippedBlock.includes(longPage), clippedBlock.slice(0, 160))
  ok('an unmarked text or a page larger than the cap is not injected at all',
    sectionPageText('没有页码的正文', 1, 1) === null
    && sectionPageText(longPage, 1, 1, 100) === null)
}

/* ------------------------------------------- batch merge semantics -- */
{
  const base = emptyNotebook('book1', 'c07')
  const seeded = upsertCard(base, {
    address: 's-1.1',
    kind: 'guide',
    title: '§1.1 集合',
    page: 1,
    blocks: [
      { type: 'guide-card', fields: { condition: '原有条件' } },
      { type: 'qa', fields: { position: 'p1', stuck: '不懂', answer: '嗯' } },
    ],
  }, 1000)
  await writeNotebook(library, 'book1', 'c07', seeded)

  const harness = makeHarness({ output: CARD_OUTPUT })
  const first = await startTask(harness, 'book1', 'c07')
  await waitTask(harness, first.json.taskId, 'done')
  let notebook = await readChapterNotebook(harness, 'c07')
  let card = notebook.cards.find(item => item.address === 's-1.1')
  ok('a pre-existing guide-card wins over the generated one',
    card.blocks.filter(block => block.type === 'guide-card').length === 1
    && card.blocks.find(block => block.type === 'guide-card').fields.condition === '原有条件', card.blocks)
  ok('an existing qa block is preserved',
    card.blocks.filter(block => block.type === 'qa').length === 1, card.blocks)
  ok('a missing class is added to the existing card',
    card.blocks.some(block => block.type === 'guide-gap')
    && notebook.cards.find(item => item.address === 'thm-thm-1.1').blocks.some(block => block.type === 'guide-gap'),
    [card.blocks, notebook.cards])

  const second = await startTask(harness, 'book1', 'c07')
  await waitTask(harness, second.json.taskId, 'done')
  notebook = await readChapterNotebook(harness, 'c07')
  card = notebook.cards.find(item => item.address === 's-1.1')
  const gapCard = notebook.cards.find(item => item.address === 'thm-thm-1.1')
  ok('a second run duplicates neither guide-card nor derivation nor gap',
    card.blocks.filter(block => block.type === 'guide-card').length === 1
    && card.blocks.filter(block => block.type === 'guide-gap').length === 1
    && gapCard.blocks.filter(block => block.type === 'guide-gap').length === 1, [card.blocks, gapCard.blocks])
  ok('the second run leaves the notebook otherwise unchanged', notebook.cards.length === 2, notebook.cards)
}

/* ----------------------------- explicit regeneration (replace) -- */
{
  // The accepted fix for notes written before the formula contract: an
  // explicit 「重新生成本章笔记」 must swap the guide blocks this answer writes,
  // never the 答疑/习题 it does not own, and never the pruning state.
  const base = emptyNotebook('book1', 'c12')
  let seeded = upsertCard(base, {
    address: 's-1.1',
    kind: 'guide',
    title: '§1.1 集合',
    page: 1,
    blocks: [
      { type: 'guide-card', fields: { condition: '旧条件 A 是集合', conclusion: '旧结论' } },
      { type: 'qa', fields: { position: 'p1', stuck: '旧疑问', answer: '旧回答' } },
    ],
  }, 1000)
  seeded = upsertCard(seeded, {
    address: 'thm-thm-1.1',
    kind: 'theorem',
    title: '定理 1.1',
    page: 1,
    blocks: [
      { type: 'guide-card', fields: { condition: '旧定理条件' } },
      { type: 'guide-gap', text: '旧定理缺口' },
    ],
  }, 1000)
  seeded = hideCard(seeded, 's-1.1', 2000)
  seeded = deleteCard(seeded, 'thm-thm-1.1', 3000)
  const oldGuideId = cardOf(seeded, 's-1.1').blocks[0].id
  await writeNotebook(library, 'book1', 'c12', seeded)
  const hiddenReview = cardOf(seeded, 's-1.1').review
  const deletedAt = cardOf(seeded, 'thm-thm-1.1').deletedAt

  const harness = makeHarness({ output: CARD_OUTPUT })
  const started = await startTask(harness, 'book1', 'c12', { replace: true })
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('replace:true finishes and writes the batch', task.state === 'done', task)
  let notebook = await readChapterNotebook(harness, 'c12')
  let card = cardOf(notebook, 's-1.1')
  const types = card.blocks.map(block => block.type)
  ok('replace:true swaps the old guide-card for the generated one',
    card.blocks.some(block => block.type === 'guide-card' && block.fields.condition === 'A 是集合')
    && !JSON.stringify(card.blocks).includes('旧条件'), card.blocks)
  ok('replace:true allocates a new block id instead of rewriting the old block',
    !card.blocks.some(block => block.id === oldGuideId), { oldGuideId, ids: card.blocks.map(block => block.id) })
  ok('replace:true keeps qa at its original position',
    JSON.stringify(types) === JSON.stringify(['guide-card', 'qa', 'guide-gap'])
    && card.blocks[1].fields.stuck === '旧疑问', types)
  ok('replace:true leaves hidden and the review schedule unchanged',
    card.hidden === true && JSON.stringify(card.review) === JSON.stringify(hiddenReview),
    { hidden: card.hidden, review: card.review })
  const theorem = cardOf(notebook, 'thm-thm-1.1')
  ok('replace:true keeps a class the answer did not write',
    theorem.blocks.filter(block => block.type === 'guide-card').length === 1
    && theorem.blocks.find(block => block.type === 'guide-card').fields.condition === '旧定理条件'
    && theorem.blocks.some(block => block.type === 'guide-gap'), theorem.blocks)
  ok('replace:true leaves the deleted tombstone unchanged', theorem.deletedAt === deletedAt, theorem.deletedAt)

  harness.state.output = '{"address":"s-1.1","blocks":[{"type":"guide-gap","text":"第二次缺口：用自反性。"}]}'
  const again = await startTask(harness, 'book1', 'c12', { replace: true })
  await waitTask(harness, again.json.taskId, 'done')
  notebook = await readChapterNotebook(harness, 'c12')
  card = cardOf(notebook, 's-1.1')
  ok('replace:true keeps an omitted class and replaces the class it writes',
    card.blocks.filter(block => block.type === 'guide-card').length === 1
    && card.blocks.find(block => block.type === 'guide-card').fields.condition === 'A 是集合'
    && card.blocks.filter(block => block.type === 'guide-gap').length === 2
    && card.blocks.some(block => block.type === 'guide-gap' && block.text === '第二次缺口：用自反性。'),
    card.blocks)
}

/* -------------------------------------------------- bad output -- */
{
  const harness = makeHarness({ output: '这不是 JSONL' })
  const started = await startTask(harness, 'book1', 'c05')
  const task = await waitTask(harness, started.json.taskId, 'failed')
  ok('a non-JSONL answer fails the task with bad-jsonl',
    task.error !== undefined && task.error.code === 'bad-jsonl', task.error)
  ok('a failed task leaves no notebook file behind',
    await readFile(notebookFile(library, 'book1', 'c05'), 'utf8').catch(() => null) === null)
  const log = await waitTaskLog(harness, started.json.taskId)
  ok('a failed task keeps its log with the output and the error',
    log.state === 'failed' && log.output === '这不是 JSONL'
    && log.error.code === 'bad-jsonl', log)
}

/* --------------------------------------- unknown address then retry -- */
{
  const harness = makeHarness({ output: '{"address":"s-9.9","blocks":[{"type":"guide-gap","text":"跨章"}]}' })
  const bad = await startTask(harness, 'book1', 'c05')
  const badTask = await waitTask(harness, bad.json.taskId, 'failed')
  ok('an unknown address fails the whole batch with bad-cards',
    badTask.error !== undefined && badTask.error.code === 'bad-cards', badTask.error)
  ok('an unknown address writes nothing',
    await readFile(notebookFile(library, 'book1', 'c05'), 'utf8').catch(() => null) === null)

  harness.state.output = CARD_OUTPUT
  const retried = await startTask(harness, 'book1', 'c05')
  ok('a retry after a failure gets a new task id',
    retried.statusCode === 202 && retried.json.taskId !== bad.json.taskId, retried.json)
  await waitTask(harness, retried.json.taskId, 'done')
  const notebook = await readChapterNotebook(harness, 'c05')
  ok('the retried task writes the whole batch', notebook.cards.length === 2, notebook.cards)
}

/* ---------------------------------------------------- truncation -- */
{
  const partial = '{"address":"s-1.1","blocks":[{"type":"guide-card","fields":{"condition":"x"}}'
  const harness = makeHarness({ output: partial })
  const started = await startTask(harness, 'book1', 'c02')
  const task = await waitTask(harness, started.json.taskId, 'failed')
  ok('a truncated last line fails the task with truncated and the flag set',
    task.error !== undefined && task.error.code === 'truncated' && task.truncated === true, task)
  ok('a truncated answer writes nothing',
    await readFile(notebookFile(library, 'book1', 'c02'), 'utf8').catch(() => null) === null)
}

/* ------------------------------------ tolerant aliases + skipped card -- */
{
  // The real OCR failure: `proof-thm-2.3.2` for `proof-thm-thm-2.3.2`. Two
  // aliases and one genuinely foreign address in one answer: the aliases are
  // repaired, the foreign card is skipped, and the rest of the batch lands.
  const aliasedOutput = [
    '{"address":"thm-1.1","blocks":[{"type":"guide-gap","text":"定理别名"}]}',
    '{"address":"proof-thm-1.1","blocks":[{"type":"guide-gap","text":"证明别名"}]}',
    '{"address":"s-9.9","blocks":[{"type":"guide-gap","text":"跨章"}]}',
  ].join('\n')
  const harness = makeHarness({ output: aliasedOutput })
  const started = await startTask(harness, 'book1', 'c02')
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('a batch with abridged addresses still finishes done', task.state === 'done', task)
  ok('the done task reports the skipped address with its line',
    Array.isArray(task.warnings) && task.warnings.length === 1
    && task.warnings[0].line === 3 && task.warnings[0].address === 's-9.9'
    && task.warnings[0].code === 'unknown-address', task.warnings)
  const notebook = await readChapterNotebook(harness, 'c02')
  ok('the notebook keeps the two aliased cards and not the skipped one',
    notebook.cards.length === 2
    && notebook.cards.some(card => card.address === 'thm-thm-1.1')
    && notebook.cards.some(card => card.address === 'proof-thm-thm-1.1')
    && !notebook.cards.some(card => card.address === 's-9.9'), notebook.cards)
  const log = await waitTaskLog(harness, started.json.taskId)
  ok('the task log records the skipped card and the repaired count',
    Array.isArray(log.warnings) && log.warnings.length === 1
    && log.cards.parsed === 3 && log.cards.accepted === 2
    && log.cards.blocksWritten === 2, { warnings: log.warnings, cards: log.cards })

  const allBad = makeHarness({
    output: [
      '{"address":"s-9.9","blocks":[{"type":"guide-gap","text":"跨章一"}]}',
      '{"address":"thm-9.9","blocks":[{"type":"guide-gap","text":"跨章二"}]}',
    ].join('\n'),
  })
  const badStarted = await startTask(allBad, 'book1', 'c10')
  const badTask = await waitTask(allBad, badStarted.json.taskId, 'failed')
  ok('a batch whose every address is unknown still fails with bad-cards',
    badTask.error !== undefined && badTask.error.code === 'bad-cards', badTask.error)
  ok('the all-unknown batch writes nothing',
    await readFile(notebookFile(library, 'book1', 'c10'), 'utf8').catch(() => null) === null)
}

/* ------------------------------------------------- single-flight -- */
{
  let release = null
  const gate = new Promise(resolve => { release = resolve })
  const harness = makeHarness({ output: CARD_OUTPUT })
  harness.state.whenIdle = () => gate
  const first = await startTask(harness, 'book1', 'c09')
  const second = await startTask(harness, 'book1', 'c09')
  ok('two POSTs for the same chapter share the one live task id',
    first.statusCode === 202 && second.statusCode === 202 && first.json.taskId === second.json.taskId,
    { first: first.json, second: second.json })
  release()
  const task = await waitTask(harness, first.json.taskId, 'done')
  ok('the shared task finishes once', task.state === 'done' && harness.state.created.length === 1, harness.state.created.length)
}

/* ------------------------------------------------- stopping a task -- */
{
  // 「停止生成笔记」: the boss's 123-second job had no way out. A cancel ends the
  // turn, the task settles `cancelled` (never `failed`), its branch is archived
  // once, the chapter's slot is freed and the partial answer is never written.
  let release = null
  const gate = new Promise(resolve => { release = resolve })
  const harness = makeHarness({ output: CARD_OUTPUT })
  harness.state.whenIdle = () => gate
  // The real agent's cancel ends the turn, which is what lets the runner reach
  // its own cancellation checks.
  harness.state.onCancel = () => { release() }
  const started = await startTask(harness, 'book1', 'c16')
  await waitForTask(harness, started.json.taskId,
    task => task.state === 'running' && harness.state.messages.length > 0)

  // The route verb, through the same handler a client hits: POST
  // `{ action: 'cancel', taskId }` answers `{ ok, task }` and needs no chapter.
  harness.state.body = { action: 'cancel', taskId: started.json.taskId }
  const stopped = await call(harness, harness.noteRoute, 'POST', '/pdfdesk/note-task')
  ok('POST action:cancel answers 200 { ok, task } for a live task',
    stopped.statusCode === 200 && stopped.json.ok === true
    && stopped.json.task.id === started.json.taskId, stopped.json)
  ok('the cancel reaches the live turn with kind user',
    harness.state.cancelled === true && harness.state.cancelCount === 1
    && harness.state.cancelOptions !== null && harness.state.cancelOptions.kind === 'user',
    { count: harness.state.cancelCount, options: harness.state.cancelOptions })

  // Idempotent: a second press (before or after the turn ends) must not reach
  // the agent again and must not throw.
  const repeated = cancelNoteTask(started.json.taskId)
  ok('a repeated cancel is idempotent and calls the agent once',
    repeated.ok === true && harness.state.cancelCount === 1, repeated)

  const cancelled = await waitTask(harness, started.json.taskId, 'cancelled')
  ok('a cancelled task settles in the cancelled terminal state, not failed',
    cancelled.state === 'cancelled' && cancelled.error === undefined
    && Number.isFinite(cancelled.endedAt) && cancelled.id === started.json.taskId, cancelled)

  // `cancelled` is set in the catch, before the finally archives/logs and frees
  // the slot; wait for that ending so the next assertions are deterministic.
  const settleDeadline = Date.now() + 5000
  while (Date.now() < settleDeadline && harness.state.archived.length === 0) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  ok('a cancel archives the task branch once with stopActivity',
    harness.state.archived.length === 1
    && harness.state.archived[0].archiveOptions.stopActivity === true, harness.state.archived)
  let log = null
  for (let attempt = 0; attempt < 100; attempt += 1) {
    log = (await getTask(harness, started.json.taskId, true)).json.log
    if (log !== null && log.state !== 'running') break
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  ok('a cancelled task writes a cancelled log, not a failure log',
    log !== null && log.state === 'cancelled' && log.error === null
    && log.cards.parsed === 0 && log.cards.blocksWritten === 0, log)
  ok('a cancelled run writes no notebook at all',
    await readFile(notebookFile(library, 'book1', 'c16'), 'utf8').catch(() => null) === null)

  // The slot is free: the next generate is a new task, not the stopped one.
  const again = await startTask(harness, 'book1', 'c16')
  ok('a cancelled task frees the chapter for the next generation',
    again.statusCode === 202 && again.json.taskId !== started.json.taskId, again.json)
  const againId = again.json.taskId
  await waitTask(harness, againId, 'done')
  const late = cancelNoteTask(againId)
  ok('cancelling a finished task is not-running, without throwing',
    late.ok === false && late.reason === 'not-running', late)

  // The boss's complaint was "only the timeout ends it": a turn that never
  // reports idle must still settle as cancelled, and quickly. c02 already has a
  // notebook from the alias case; a stop writes nothing to it.
  const rigid = makeHarness({ output: CARD_OUTPUT })
  rigid.state.whenIdle = () => new Promise(() => {})
  const rigidStarted = await startTask(rigid, 'book1', 'c02')
  await waitForTask(rigid, rigidStarted.json.taskId, task => task.state === 'running')
  const rigidCancel = cancelNoteTask(rigidStarted.json.taskId)
  const rigidTask = await waitTask(rigid, rigidStarted.json.taskId, 'cancelled', 2000)
  ok('a cancel ends a turn that never reports idle, without the 15-minute timeout',
    rigidCancel.ok === true && rigidTask.state === 'cancelled', { cancel: rigidCancel, task: rigidTask })
}

/* ------------------------------------------------ running preview -- */
{
  // Durable fallback kept from the old contract: older logs (and fixtures) may
  // carry partial text only as `assistant/chunk`; readSession still previews it
  // when the live stream has nothing.
  const partial = CARD_OUTPUT.split('\n')[0]
  let release = null
  const gate = new Promise(resolve => { release = resolve })
  const harness = makeHarness({ output: partial })
  harness.state.whenIdle = () => gate
  const started = await startTask(harness, 'book1', 'c11')
  let running = null
  const deadline = Date.now() + 3000
  while (Date.now() < deadline) {
    running = await getTask(harness, started.json.taskId)
    if (running.json !== undefined && running.json.task !== undefined
      && Array.isArray(running.json.task.cards) && running.json.task.cards.length > 0) break
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  ok('a running task exposes the complete JSONL lines parsed so far',
    running !== null && running.json.task.state === 'running'
    && running.json.task.cards.length === 1, running === null ? null : running.json)
  release()
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('the complete partial batch is written once the turn finishes',
    task.state === 'done' && (await readChapterNotebook(harness, 'c11')).cards.length === 1, task)

  // A settlement that carries text only in its compact `stream` (its message
  // content has no text block) must still produce the final answer.
  const fallback = makeHarness({ output: '' })
  fallback.state.events = () => streamOnlyEvents(CARD_OUTPUT)
  const fallbackStarted = await startTask(fallback, 'book1', 'c11')
  const fallbackTask = await waitTask(fallback, fallbackStarted.json.taskId, 'done')
  ok('an assistant/message stream backs up a settlement with no message text',
    fallbackTask.state === 'done' && Array.isArray(fallbackTask.cards)
    && fallbackTask.cards.length === 2 && fallbackTask.progress.chars === CARD_OUTPUT.length,
    fallbackTask)
}

/* ------------------------------------------ live progress, no cards -- */
{
  // The boss's 274-second case: the model step has not committed, so the
  // durable log carries no assistant text yet. Only the Agent's live frames can
  // tell the tab how much arrived.
  const firstLine = CARD_OUTPUT.split('\n')[0]
  const halfLine = firstLine.slice(0, Math.floor(firstLine.length / 3))
  let release = null
  const gate = new Promise(resolve => { release = resolve })
  const harness = makeHarness({ output: '' })
  harness.state.events = () => []
  harness.state.whenIdle = () => gate
  const started = await startTask(harness, 'book1', 'c01')

  const initial = await waitForTask(harness, started.json.taskId,
    task => task.state === 'running' && task.progress !== undefined
      && harness.state.messages.length > 0)
  ok('a running task publishes zero progress before the first token',
    initial.progress.chars === 0 && initial.progress.lines === 0
    && initial.progress.cards === 0 && initial.cards === undefined, initial.progress)
  ok('the live stream is watched before the prompt is sent',
    harness.state.listenerAtFollowup === true && harness.watch.entries.length === 1
    && harness.watch.entries[0].active && harness.watch.entries[0].sessionId === harness.state.sessionId,
    harness.watch.entries)

  // The step stays open: every character below comes from frames, not readSession.
  harness.watch.emit(streamStartFrame())
  // Reasoning text must never count as received answer text.
  harness.watch.emit(streamChunkFrame({ type: 'reasoning-delta', index: 0, text: '先想一想'.repeat(20) }))
  harness.watch.emit(streamChunkFrame({ type: 'text-delta', index: 0, text: halfLine }))
  const beforeCard = await waitForTask(harness, started.json.taskId,
    task => task.progress !== undefined && task.progress.chars === halfLine.length)
  ok('a running task reports progress even before the first complete card',
    beforeCard.state === 'running' && beforeCard.cards === undefined, beforeCard)
  ok('progress counts only text deltas and parses no card yet',
    beforeCard.progress.chars === halfLine.length && beforeCard.progress.lines === 1
    && beforeCard.progress.cards === 0 && Number.isFinite(beforeCard.progress.updatedAt), beforeCard.progress)
  ok('progress carries exactly chars/lines/cards/updatedAt',
    Object.keys(beforeCard.progress).sort().join(',') === 'cards,chars,lines,updatedAt',
    Object.keys(beforeCard.progress).sort())

  // More characters on the same half-written line: chars grow, lines/cards do not.
  const grownText = firstLine.slice(0, halfLine.length + 20)
  harness.watch.emit(streamChunkFrame({ type: 'text-delta', index: 1, text: grownText.slice(halfLine.length) }))
  const grown = await waitForTask(harness, started.json.taskId,
    task => task.progress !== undefined && task.progress.chars === grownText.length)
  ok('streaming more characters on one line grows only chars',
    grown.progress.chars === grownText.length && grown.progress.lines === 1
    && grown.progress.cards === 0 && grown.cards === undefined, grown.progress)

  // A full line parses into the first preview card; the step is still open.
  harness.watch.emit(streamChunkFrame({ type: 'text-delta', index: 2, text: firstLine.slice(grownText.length) }))
  const oneCard = await waitForTask(harness, started.json.taskId,
    task => Array.isArray(task.cards) && task.cards.length === 1)
  ok('the first complete line updates both cards and progress',
    oneCard.progress.cards === 1 && oneCard.progress.chars === firstLine.length
    && oneCard.progress.lines === 1, oneCard.progress)
  ok('the progress update leaves the preview card shape alone',
    Object.keys(oneCard.cards[0]).sort().join(',') === 'address,blocks', oneCard.cards)

  // The rest of the answer arrives while the step is still uncommitted (only a
  // terminal frame marks the commit; its end frame must not reset the text).
  harness.watch.emit(streamChunkFrame({ type: 'text-delta', index: 3, text: CARD_OUTPUT.slice(firstLine.length) }))
  const twoLines = await waitForTask(harness, started.json.taskId,
    task => task.progress !== undefined && task.progress.chars === CARD_OUTPUT.length)
  ok('more streamed text grows chars and lines',
    twoLines.progress.lines === 2 && twoLines.progress.cards === 2, twoLines.progress)
  harness.watch.emit(streamEndFrame())
  const afterEnd = await waitForTask(harness, started.json.taskId,
    task => task.progress !== undefined && task.progress.chars === CARD_OUTPUT.length)
  ok('the terminal frame does not clear the accumulated text',
    afterEnd.progress.chars === CARD_OUTPUT.length && afterEnd.progress.lines === 2, afterEnd.progress)

  // The step commits only now; the durable log must match what streamed.
  harness.state.events = () => eventsFor(CARD_OUTPUT)
  release()
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('a finished task keeps its final progress',
    task.progress !== undefined && task.progress.chars === CARD_OUTPUT.length
    && task.progress.lines === 2 && task.progress.cards === 2, task.progress)
  ok('progress adds no other field to the public task',
    Object.keys(task).sort().join(',')
      === 'book,cards,code,coverage,endedAt,id,kind,process,progress,startedAt,state,usage'.split(',').sort().join(','),
    Object.keys(task).sort())
  ok('progress never leaks the raw prompt or output',
    task.prompt === undefined && task.output === undefined && task.source === undefined, Object.keys(task))
  ok('the live listener is disposed when the task settles',
    harness.watch.disposed === 1 && harness.watch.entries.every(entry => !entry.active), harness.watch)
}

/* -------------------------------------------------- absorb shape -- */
{
  // The absorb runner has no progress poller (it is a short note turn and no tab
  // follows it): the shared counter must not change its public shape.
  const qaCard = { address: 's-1.1', blocks: [{ type: 'qa', fields: { position: 'p.1', answer: '由定义' } }] }
  const harness = makeHarness({ output: JSON.stringify(qaCard) })
  const started = await startTask(harness, 'book1', 'c07', { kind: 'absorb', card: qaCard })
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('an absorb task keeps its cards shape and adds no progress',
    task.progress === undefined && Array.isArray(task.cards) && task.cards.length === 1
    && Object.keys(task.cards[0]).sort().join(',') === 'address,blocks', task)
}

/* ------------------------------------------ absorb keeps a figure image -- */
{
  const attachmentDir = join(libraryDir, 'attachments', 'v1', 'objects', 'aa')
  await mkdir(attachmentDir, { recursive: true })
  const imagePath = join(attachmentDir, 'a'.repeat(64))
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  await writeFile(imagePath, png)
  const absorbCard = {
    address: 's-1.1',
    blocks: [
      { type: 'qa', fields: { position: 'p.1', answer: '由定义' } },
      { type: 'figure', title: '图', text: `![图](${imagePath})` },
    ],
  }
  const modelCard = {
    address: 's-1.1',
    blocks: [{ type: 'qa', fields: { position: 'p.1', answer: '由定义' } }],
  }
  const harness = makeHarness({ output: JSON.stringify(modelCard) })
  const started = await startTask(harness, 'book1', 'c07', { kind: 'absorb', card: absorbCard })
  const task = await waitTask(harness, started.json.taskId, 'done')
  const stored = cardOf(await readChapterNotebook(harness, 'c07'), 's-1.1')
  const figures = stored === null ? [] : stored.blocks.filter(block => block.type === 'figure')
  const copiedName = figures.length === 0 ? '' : (/\(([^()]+)\)$/u.exec(figures[0].text) ?? [])[1] ?? ''
  const copied = copiedName === ''
    ? null
    : await readFile(join(libraryDir, '.pdfdesk', 'illustrations', 'book1', 'c07', copiedName)).catch(() => null)
  ok('an absorb keeps the input figure block and copies its image into the library',
    task.state === 'done' && figures.length === 1 && copied !== null && copied.equals(png),
    { figures, copiedName, task })
}

/* ------------------------------------------- missing chapter section -- */
{
  const harness = makeHarness({ output: CARD_OUTPUT, noPromptService: true })
  const started = await startTask(harness, 'book1', 'c12')
  const task = await waitTask(harness, started.json.taskId, 'failed')
  ok('a branch without the hidden chapter section fails as section-failed',
    task.error !== undefined && task.error.code === 'section-failed', task.error)
  ok('the model is never asked without the chapter', harness.state.messages.length === 0)
  ok('the unused session is still archived', harness.state.archived.length === 1, harness.state.archived)
}

/* ---------------------------------------------------- failure turn -- */
{
  const harness = makeHarness({ output: CARD_OUTPUT, turnFailure: '模型调用失败' })
  const started = await startTask(harness, 'book1', 'c10')
  const task = await waitTask(harness, started.json.taskId, 'failed')
  ok('a failed turn is reported as turn-failed with the model message',
    task.error !== undefined && task.error.code === 'turn-failed'
    && task.error.message.includes('模型调用失败'), task.error)
  ok('a failed turn writes nothing',
    await readFile(notebookFile(library, 'book1', 'c10'), 'utf8').catch(() => null) === null)
  ok('a failed task also disposes its live listener', harness.watch.disposed === 1, harness.watch)
}

/* ---------------------------------------------- answer: first answer -- */
{
  await seedAnswerNotebook()
  const harness = makeHarness({ output: WALK_OUTPUT })
  const response = await startTask(harness, 'book1', 'c19', { kind: 'answer', action: 'walk', address: 'thm-thm-1.1' })
  ok('POST kind:answer is accepted with 202 and one task id',
    response.statusCode === 202 && response.json.ok === true
    && typeof response.json.taskId === 'string', response.json)
  const task = await waitTask(harness, response.json.taskId, 'done')
  ok('the public answer task names its action and address',
    task.kind === 'answer' && task.action === 'walk' && task.address === 'thm-thm-1.1', task)
  ok('an answer task reports no card progress', task.progress === undefined, Object.keys(task))
  const prompt = harness.state.messages.length === 1 ? harness.state.messages[0].content[0].text : ''
  ok('the answer prompt is the derived 条目, not the chapter',
    prompt.includes('条目：定理 1.1') && prompt.includes('对任意集合 A')
    && prompt.includes('取 $A=\\{1\\}$') && prompt.includes('连续的教材式叙述'), prompt.slice(0, 400))
  const card = cardOf(await readChapterNotebook(null, 'c19'), 'thm-thm-1.1')
  const walks = card.blocks.filter(block => block.type === 'walk')
  ok('the answer lands as one walk block under the card',
    walks.length === 1 && walks[0].text === WALK_OUTPUT, walks)
  ok('the answer keeps the guide-card the card already had',
    card.blocks.filter(block => block.type === 'guide-card').length === 1, card.blocks)
  ok('the answer block carries no named fields',
    walks[0].fields === undefined && walks[0].title === undefined, walks[0])
}

/* --------------------- answer: parallel questions, one write queue -- */
{
  await seedAnswerNotebook()
  let release = null
  const gate = new Promise(resolve => { release = resolve })
  const harness = makeHarness({ output: '' })
  harness.state.events = () => []
  harness.state.whenIdle = () => gate
  const first = await startAnswer(harness, 'c19', { action: 'walk', address: 'thm-thm-1.1' })
  await waitForTask(harness, first.taskId, task => task.state === 'running')
  ok('the first click starts exactly one branch', harness.state.created.length === 1, harness.state.created.length)
  const joined = await startAnswer(harness, 'c19', { action: 'walk', address: 'thm-thm-1.1' })
  ok('a second click on the same button and address joins the same task',
    joined.ok === true && joined.taskId === first.taskId, joined)
  ok('joining a live answer starts no second branch', harness.state.created.length === 1, harness.state.created.length)
  const otherAction = await startAnswer(harness, 'c19', { action: 'check', address: 'thm-thm-1.1' })
  ok('the other button on the same address starts its own parallel answer',
    otherAction.ok === true && otherAction.taskId !== first.taskId, otherAction)
  const otherAddress = await startAnswer(harness, 'c19', { action: 'walk', address: 'thm-ex-1' })
  ok('the same button on another address also starts its own parallel answer',
    otherAddress.ok === true && otherAddress.taskId !== first.taskId && otherAddress.taskId !== otherAction.taskId,
    otherAddress)
  await waitForTask(harness, otherAction.taskId, task => task.state === 'running')
  await waitForTask(harness, otherAddress.taskId, task => task.state === 'running')
  ok('three different answer questions start three branches',
    harness.state.created.length === 3, harness.state.created.length)
  const generate = await startTask(harness, 'book1', 'c19', { kind: 'generate' })
  ok('a generation still waits for live answers (409 busy)',
    generate.statusCode === 409 && generate.json.error.code === 'busy', generate.json)
  const noteHtmlRoute = harness.routes.find(route => route.path === '/pdfdesk/note-html')
  const waitingPage = await call(harness, noteHtmlRoute, 'GET', '/pdfdesk/note-html?book=book1&code=c19')
  ok('the saved note page draws a 「正在生成…」 card for each live answer',
    waitingPage.statusCode === 200 && waitingPage.text.includes('正在生成…')
    && (waitingPage.text.match(/正在生成…/gu) ?? []).length >= 3,
    { status: waitingPage.statusCode, placeholders: (waitingPage.text.match(/正在生成…/gu) ?? []).length })
  harness.state.events = () => eventsFor(WALK_OUTPUT)
  release()
  await waitTask(harness, first.taskId, 'done')
  await waitTask(harness, otherAction.taskId, 'done')
  await waitTask(harness, otherAddress.taskId, 'done')
  ok('the joined click adds no turn: three answer questions run three turns',
    harness.state.messages.length === 3, harness.state.messages.length)
  const card = cardOf(await readChapterNotebook(null, 'c19'), 'thm-thm-1.1')
  ok('walk and check both land on the same card without overwriting each other',
    card.blocks.filter(block => block.type === 'walk').length === 1
    && card.blocks.filter(block => block.type === 'check').length === 1,
    card.blocks.map(block => block.type))
  ok('the walk at the other address also lands',
    cardOf(await readChapterNotebook(null, 'c19'), 'thm-ex-1')
      .blocks.filter(block => block.type === 'walk').length === 1)
  const settledPage = await call(harness, noteHtmlRoute, 'GET', '/pdfdesk/note-html?book=book1&code=c19')
  ok('the settled note page replaces every placeholder with the written answers',
    settledPage.statusCode === 200 && !settledPage.text.includes('正在生成…'), settledPage.statusCode)
}

/* ------------------------------------------- answer: already answered -- */
{
  await seedAnswerNotebook([
    { type: 'guide-card', fields: { name: '自反', example: '取 $A=\\{1\\}$' } },
    { type: 'walk', text: '旧答案：取 $A=\\{1\\}$ 走一遍。' },
  ])
  const harness = makeHarness({ output: WALK_OUTPUT })
  const refused = await startAnswer(harness, 'c19', { action: 'walk', address: 'thm-thm-1.1' })
  ok('a card that already carries this answer is 409 already-answered',
    refused.ok === false && refused.status === 409 && refused.code === 'already-answered', refused)
  ok('the refusal starts no branch and sends no turn',
    harness.state.created.length === 0 && harness.state.messages.length === 0,
    { created: harness.state.created.length, messages: harness.state.messages.length })
  ok('the refusal copy points at 「重新生成」',
    refused.message.includes('已经有答案') && refused.message.includes('重新生成'), refused.message)
  const other = await startAnswer(harness, 'c19', { action: 'check', address: 'thm-thm-1.1' })
  ok('the other button is still free on that card', other.ok === true, other)
  await waitTask(harness, other.taskId, 'done')
  const types = cardOf(await readChapterNotebook(null, 'c19'), 'thm-thm-1.1').blocks.map(block => block.type)
  ok('the check answer lands beside the walk answer', types.filter(type => type === 'check').length === 1
    && types.filter(type => type === 'walk').length === 1, types)
}

/* --------------------------------------------- answer: regeneration -- */
{
  await seedAnswerNotebook()
  const first = makeHarness({ output: WALK_OUTPUT })
  const started = await startAnswer(first, 'c19', { action: 'walk', address: 'thm-thm-1.1' })
  await waitTask(first, started.taskId, 'done')
  const before = cardOf(await readChapterNotebook(null, 'c19'), 'thm-thm-1.1')
  const beforeWalk = before.blocks.find(block => block.type === 'walk')
  ok('the first answer is on the card before the regeneration', beforeWalk !== undefined, before.blocks)
  const blockId = beforeWalk === undefined ? '' : beforeWalk.id
  const second = makeHarness({ output: WALK_REDO })
  const redone = await startAnswer(second, 'c19', {
    action: 'walk', address: 'thm-thm-1.1', replace: true, blockId,
  })
  ok('a regeneration is accepted while the answer exists', redone.ok === true, redone)
  await waitTask(second, redone.taskId, 'done')
  const after = cardOf(await readChapterNotebook(null, 'c19'), 'thm-thm-1.1')
  const walks = after.blocks.filter(block => block.type === 'walk')
  ok('the regeneration overwrites the same block id',
    walks.length === 1 && walks[0].id === blockId && walks[0].text === WALK_REDO, walks)
  ok('the regeneration leaves the block count unchanged',
    after.blocks.length === before.blocks.length, { before: before.blocks.length, after: after.blocks.length })
  // A block id the page no longer has fails the run instead of appending a
  // second answer under one 条目.
  const third = makeHarness({ output: WALK_REDO })
  const missing = await startAnswer(third, 'c19', {
    action: 'walk', address: 'thm-thm-1.1', replace: true, blockId: 'blk-999',
  })
  const failed = await waitTask(third, missing.taskId, 'failed')
  ok('a regeneration whose block is gone fails as bad-block',
    failed.error !== undefined && failed.error.code === 'bad-block', failed.error)
  ok('the failed regeneration leaves the stored answer alone',
    (cardOf(await readChapterNotebook(null, 'c19'), 'thm-thm-1.1').blocks
      .filter(block => block.type === 'walk'))[0].text === WALK_REDO)
}

/* ------------------------------------------------ answer: bad address -- */
{
  await seedAnswerNotebook()
  const harness = makeHarness({ output: WALK_OUTPUT })
  const exercise = await startAnswer(harness, 'c19', { action: 'walk', address: 'thm-exr-1.2' })
  ok('an exercise address is 409 bad-address',
    exercise.ok === false && exercise.status === 409 && exercise.code === 'bad-address', exercise)
  ok('the bad-address copy points at the 习题 page',
    exercise.message.includes('习题'), exercise.message)
  const unknown = await startAnswer(harness, 'c19', { action: 'check', address: 'thm-thm-9.9' })
  ok('an address the source does not explain is 409 bad-address',
    unknown.ok === false && unknown.status === 409 && unknown.code === 'bad-address', unknown)
  ok('a bad address starts no branch', harness.state.created.length === 0, harness.state.created.length)
}

/* ------------------------------------------------ answer: failed runs -- */
{
  await seedAnswerNotebook()
  const empty = makeHarness({ output: '' })
  const started = await startAnswer(empty, 'c19', { action: 'walk', address: 'thm-thm-1.1' })
  const failed = await waitTask(empty, started.taskId, 'failed')
  ok('an empty answer is failed empty-output with its own copy',
    failed.error !== undefined && failed.error.code === 'empty-output'
    && failed.error.message.includes('模型没有输出答案'), failed.error)
  ok('a failed answer writes no block',
    !cardOf(await readChapterNotebook(null, 'c19'), 'thm-thm-1.1').blocks.some(block => block.type === 'walk'))
  const broken = makeHarness({ output: WALK_OUTPUT, turnFailure: '模型调用失败' })
  const second = await startAnswer(broken, 'c19', { action: 'walk', address: 'thm-thm-1.1' })
  const turnFailed = await waitTask(broken, second.taskId, 'failed')
  ok('a failed turn is failed turn-failed',
    turnFailed.error !== undefined && turnFailed.error.code === 'turn-failed'
    && turnFailed.error.message.includes('模型调用失败'), turnFailed.error)
  // A fenced answer is unpeeled and stored as prose: no fence survives.
  await seedAnswerNotebook()
  const fenced = makeHarness({ output: `\`\`\`\n${WALK_OUTPUT}\n\`\`\`` })
  const third = await startAnswer(fenced, 'c19', { action: 'walk', address: 'thm-thm-1.1' })
  await waitTask(fenced, third.taskId, 'done')
  const stored = cardOf(await readChapterNotebook(null, 'c19'), 'thm-thm-1.1').blocks
    .find(block => block.type === 'walk')
  ok('an outer Markdown fence is peeled off the stored answer',
    stored !== undefined && stored.text === WALK_OUTPUT, stored)
}

/* --------------------------------------------------- answer prompts -- */
{
  const entry = { label: '定理 1.1', kind: 'theorem', statement: '对任意集合 A，都有 A 包含于 A 自身。' }
  const walk = answerTaskPrompt({ action: 'walk', entry, example: '取 $A=\\{1\\}$', bookTitle: '一本书', chapterTitle: '1' })
  ok('the walk prompt asks for exactly one pdfdesk-walk steps fence and nothing outside it',
    walk.prompt.includes('pdfdesk-walk') && walk.prompt.includes('只输出一段围栏')
    && walk.prompt.includes('围栏外不要写任何字')
    && !walk.prompt.includes('只写一段连续的文字'), walk.prompt.slice(0, 900))
  ok('the walk prompt uses the textbook proof as the skeleton and forbids tools or a fresh proof',
    walk.prompt.includes('书本证明') && walk.prompt.includes('为骨架')
    && walk.prompt.includes('不要改换证明') && walk.prompt.includes('不要调用工具读取文件或联网'), walk.prompt.slice(0, 900))
  ok('the walk prompt asks for one continuous proof instead of numbered step boxes',
    walk.prompt.includes('"proof"') && !walk.prompt.includes('"steps"')
    && walk.prompt.includes('连续的教材式叙述') && walk.prompt.includes('不要编号步骤')
    && walk.prompt.includes('不要每步小标题'), walk.prompt.slice(0, 1000))
  ok('the walk prompt drops the 200-char/step-caps and allows necessary explanation',
    walk.prompt.includes('不再硬压成 200 字或固定句数') && walk.prompt.includes('必要的动机和关键转折')
    && walk.prompt.includes('每句话要自足'), walk.prompt.slice(0, 1200))
  ok('the walk prompt anchors to the given real example and forbids inventing one',
    walk.prompt.includes('给定的真实例子') && walk.prompt.includes('不要自造一个与原文无关的例子')
    && walk.prompt.includes('$$…$$'), walk.prompt.slice(0, 1200))
  ok('the walk prompt carries the 条目, the 原文 and the card example',
    walk.prompt.includes('定理 1.1') && walk.prompt.includes(entry.statement)
    && walk.prompt.includes('取 $A=\\{1\\}$'), walk.prompt.slice(0, 600))
  ok('the walk prompt offers real chapter examples and requires choosing one by exampleId',
    (() => {
      const anchored = answerTaskPrompt({
        action: 'walk', entry, example: '',
        examples: [{ id: 'thm-ex-3', label: '例 3 全椭圆积分', page: 4, statement: '全椭圆积分 $E(k)$ 是参变量 $k$ 的函数。' }],
        bookTitle: '一本书', chapterTitle: '1',
      })
      return anchored.prompt.includes('"exampleId"') && anchored.prompt.includes('[thm-ex-3]')
        && anchored.prompt.includes('例 3 全椭圆积分') && anchored.prompt.includes('全椭圆积分 $E(k)$')
        && anchored.prompt.includes('只能从这里选，不可自造')
    })(), walk.prompt.slice(0, 300))
  ok('the walk prompt forbids cards, JSONL and files',
    !walk.prompt.includes('JSONL') && walk.prompt.includes('不要写卡片')
    && walk.prompt.includes('不要写文件'), walk.prompt.slice(0, 400))
  const check = answerTaskPrompt({ action: 'check', entry, example: '', bookTitle: '一本书', chapterTitle: '1' })
  ok('the check prompt asks for exactly one pdfdesk-quiz fenced JSON block',
    check.prompt.includes('pdfdesk-quiz') && check.prompt.includes('围栏外不要写任何字')
    && check.prompt.includes('"questions"'), check.prompt.slice(0, 900))
  ok('the check prompt names the judge/choice schema, the 0-based answers and the one-line why',
    check.prompt.includes('judge') && check.prompt.includes('choice')
    && check.prompt.includes('why') && check.prompt.includes('answer')
    && check.prompt.includes('2–3 道题') && check.prompt.includes('0（对）或 1（错）')
    && check.prompt.includes('0 起的下标'), check.prompt.slice(0, 1400))
  ok('the check prompt drops the old prose answer form',
    !check.prompt.includes('判断题或选择题') && !check.prompt.includes('答案那段')
    && !check.prompt.includes('JSONL'), check.prompt.slice(0, 900))
  ok('the check prompt carries neither the generation JSONL nor the card example',
    !check.prompt.includes('卡片里的例子') && !check.prompt.includes('不要写 JSON'),
    check.prompt.slice(0, 900))
  ok('both prompts name the chapter only as context',
    walk.prompt.includes('本章：一本书 · 1') && check.prompt.includes('本章：一本书 · 1'), walk.prompt.slice(0, 200))
}

/* --------------------------------------- answer: support log + restart -- */
{
  await seedAnswerNotebook()
  const harness = makeHarness({ output: WALK_OUTPUT })
  const started = await startAnswer(harness, 'c19', { action: 'check', address: 'thm-thm-1.1' })
  await waitTask(harness, started.taskId, 'done')
  const log = await waitTaskLog(harness, started.taskId)
  ok('the answer log records kind, action and address',
    log.kind === 'answer' && log.action === 'check' && log.address === 'thm-thm-1.1', log)
  ok('the answer log records one written block and no parsed card',
    log.cards.parsed === 0 && log.cards.blocksWritten === 1
    && log.card.address === 'thm-thm-1.1' && log.card.blocks === 1, log.cards)
  const rebuilt = noteTaskFromLog(started.taskId, log)
  ok('a Host restart rebuilds the answer task from its log',
    rebuilt !== null && rebuilt.kind === 'answer' && rebuilt.action === 'check'
    && rebuilt.address === 'thm-thm-1.1' && rebuilt.state === 'done', rebuilt)
  resetNoteTasks()
  const afterRestart = await getTask(harness, started.taskId)
  ok('with the registry gone the status route still answers from the log',
    afterRestart.statusCode === 200 && afterRestart.json.task.kind === 'answer'
    && afterRestart.json.task.action === 'check'
    && afterRestart.json.task.address === 'thm-thm-1.1', afterRestart.json)
}

/* ------------------------- locate: the reader's 落点 (2026-12-14) -- */
{
  // 「放在五个例子后面」 names no printed item, so `/answer-card` answers
  // `no-address` and the client opens its 「放到哪个条目」 box. The reader's
  // sentence then goes to `kind: 'locate'`: one hidden note turn names the
  // printed item, the Host checks the address against the chapter index, and the
  // answer is written as one qa card under it.
  const answerText = '定理 1.1 说任意集合包含自身，所以这里 $A\\subseteq A$ 也是同一个结论。'
  const hint = '放在五个例子后面那个例子上'
  const harness = makeHarness({ output: '地址：thm-ex-1\n条目：例 1' })
  const started = await startTask(harness, 'book1', 'c19', { kind: 'locate', text: answerText, hint })
  ok('POST kind:locate is accepted with 202 { ok, taskId }',
    started.statusCode === 202 && started.json.ok === true
    && typeof started.json.taskId === 'string' && started.json.taskId.startsWith('note-'), started.json)
  const task = await waitTask(harness, started.json.taskId, 'done')
  ok('the public locate task names its kind, its address and that 条目\'s printed title',
    task.kind === 'locate' && task.address === 'thm-ex-1' && task.title === '例 1', task)
  ok('a locate task reports no card progress and no generation fields',
    task.progress === undefined && task.coverage === undefined && task.action === undefined, Object.keys(task))
  const located = cardOf(await readChapterNotebook(null, 'c19'), 'thm-ex-1')
  const qaBlocks = located === null ? [] : located.blocks.filter(block => block.type === 'qa')
  ok('the located answer lands as one qa card under that 条目',
    qaBlocks.length === 1 && located.kind === 'example', located)
  ok('the qa card keeps the reader\'s own words as the question and the answer as the answer',
    qaBlocks[0].fields.question === hint && qaBlocks[0].fields.answer === answerText, qaBlocks[0])

  // The prompt is the whole contract: two lines, the index, and no guessing.
  const prompt = harness.state.messages.length === 1 ? harness.state.messages[0].content[0].text : ''
  ok('the locate prompt asks for the address line, the optional 条目 line and forbids guessing',
    prompt.includes('第一行只写：地址：') && prompt.includes('第二行写：条目：')
    && prompt.includes('拿不准就只写「地址：」') && prompt.includes('留空不算错，猜错才算'),
    prompt.slice(0, 700))
  ok('the locate prompt carries no backtick and no template interpolation',
    !prompt.includes('`') && !prompt.includes('${'), prompt.slice(0, 400))
  ok('the locate prompt carries the reader\'s words, the answer and the chapter index',
    prompt.includes(hint) && prompt.includes(answerText)
    && prompt.includes('thm-ex-1 |') && prompt.includes('例 1')
    && prompt.includes('共 ') && prompt.includes('本章：一本书'), prompt.slice(-900))

  // The two fields are the request's own shape: an empty or oversized one is a
  // route 400 and no branch is ever created for it.
  const longHint = await startLocate(harness, 'c19', { text: answerText, hint: '落'.repeat(201) })
  ok('a hint over 200 characters is a 400 bad-hint',
    longHint.ok === false && longHint.status === 400 && longHint.code === 'bad-hint', longHint)
  const noHint = await startLocate(harness, 'c19', { text: answerText })
  ok('a missing hint is a 400 bad-hint', noHint.ok === false && noHint.code === 'bad-hint', noHint)
  const blankHint = await startLocate(harness, 'c19', { text: answerText, hint: '   ' })
  ok('a blank hint is the missing one', blankHint.ok === false && blankHint.code === 'bad-hint', blankHint)
  const noText = await startLocate(harness, 'c19', { hint })
  ok('a missing answer text is a 400 bad-text', noText.ok === false && noText.status === 400 && noText.code === 'bad-text', noText)
  const longText = await startLocate(harness, 'c19', { text: '字'.repeat(20001), hint })
  ok('an answer over 20000 characters is a 400 bad-text',
    longText.ok === false && longText.status === 400 && longText.code === 'bad-text', longText)
  ok('no refused locate field started a branch', harness.state.created.length === 1, harness.state.created.length)

  // 「收入」 pressed twice: the second turn resolves the same address and finds
  // the identical qa block already on the card, so it ends done without writing
  // a second copy — one answer is one card, however often the reader presses.
  const repeatHarness = makeHarness({ output: '地址：thm-ex-1\n条目：例 1' })
  const repeat = await startLocate(repeatHarness, 'c19', { text: answerText, hint })
  const repeatTask = await waitTask(repeatHarness, repeat.taskId, 'done')
  const repeatCard = cardOf(await readChapterNotebook(null, 'c19'), 'thm-ex-1')
  const repeatQa = repeatCard === null ? [] : repeatCard.blocks.filter(block => block.type === 'qa')
  ok('the same answer filed twice stays one qa card and still reports its address',
    repeatQa.length === 1 && repeatTask.address === 'thm-ex-1' && repeatTask.title === '例 1',
    { task: repeatTask, blocks: repeatQa })
  const repeatLog = await waitTaskLog(repeatHarness, repeat.taskId)
  ok('a repeat locate is logged as skipped, with no written block',
    repeatLog.skipped === true && repeatLog.cards.blocksWritten === 0
    && repeatLog.address === 'thm-ex-1', repeatLog)

  // The address the model answers with is checked twice: the P4 syntax and the
  // chapter index. Neither an empty one nor an unknown one is repaired.
  const emptyHarness = makeHarness({ output: '地址：\n条目：' })
  const emptyStart = await startLocate(emptyHarness, 'c21', { text: '这一句话为什么成立？', hint: '例 5 后面' })
  const emptyTask = await waitTask(emptyHarness, emptyStart.taskId, 'failed')
  ok('an empty 地址： line fails the task with address-unknown and its own copy',
    emptyTask.error !== undefined && emptyTask.error.code === 'address-unknown'
    && emptyTask.error.message.includes('留空'), emptyTask.error)
  ok('a failed locate reports neither an address nor a title',
    emptyTask.address === undefined && emptyTask.title === undefined, emptyTask)
  const unknownHarness = makeHarness({ output: '地址：thm-thm-9.9' })
  const unknownStart = await startLocate(unknownHarness, 'c21', { text: '这一句话为什么成立？', hint: '例 5 后面' })
  const unknownTask = await waitTask(unknownHarness, unknownStart.taskId, 'failed')
  ok('an address outside the chapter index fails with address-unknown, naming it',
    unknownTask.error !== undefined && unknownTask.error.code === 'address-unknown'
    && unknownTask.error.message.includes('thm-thm-9.9'), unknownTask.error)
  ok('a failed locate writes no notebook at all',
    await readFile(notebookFile(library, 'book1', 'c21'), 'utf8').catch(() => null) === null)

  // One flight per (answer, hint): the same pair joins the live task, another
  // hint in the same chapter is 409 busy, and so is a generation.
  await seedAnswerNotebook()
  let release = null
  const gate = new Promise(resolve => { release = resolve })
  const live = makeHarness({ output: '地址：thm-ex-1' })
  live.state.whenIdle = () => gate
  const first = await startLocate(live, 'c19', { text: '同一个回答', hint: '例 1 那里' })
  await waitForTask(live, first.taskId, item => item.state === 'running')
  ok('the first locate starts exactly one branch', live.state.created.length === 1, live.state.created.length)
  const joined = await startLocate(live, 'c19', { text: '同一个回答', hint: '例 1 那里' })
  ok('the same answer and the same hint join the live locate task',
    joined.ok === true && joined.taskId === first.taskId, joined)
  ok('joining a live locate starts no second branch', live.state.created.length === 1, live.state.created.length)
  const otherHint = await startLocate(live, 'c19', { text: '同一个回答', hint: '定理 1.1 那里' })
  ok('another hint in the same chapter is 409 busy',
    otherHint.ok === false && otherHint.status === 409 && otherHint.code === 'busy', otherHint)
  const generateDuring = await startTask(live, 'book1', 'c19', { kind: 'generate' })
  ok('a generation waits for a live locate (409 busy)',
    generateDuring.statusCode === 409 && generateDuring.json.error.code === 'busy', generateDuring.json)
  release()
  await waitTask(live, first.taskId, 'done')
  ok('the joined locate runs exactly one turn',
    live.state.messages.length === 1 && live.state.created.length === 1, live.state.messages.length)

  // The support log is what a Host restart falls back to: it has to carry the
  // resolved address, the printed title and the reader's own words.
  const log = await waitTaskLog(harness, started.json.taskId)
  ok('the locate log records kind, address, printed title and the reader\'s words',
    log.kind === 'locate' && log.address === 'thm-ex-1' && log.title === '例 1' && log.hint === hint, log)
  ok('the locate log records one written block and no parsed card',
    log.cards.parsed === 0 && log.cards.blocksWritten === 1
    && log.card.address === 'thm-ex-1' && log.card.blocks === 1, log.cards)
  const rebuilt = noteTaskFromLog(started.json.taskId, log)
  ok('a Host restart rebuilds the locate task from its log',
    rebuilt !== null && rebuilt.kind === 'locate' && rebuilt.address === 'thm-ex-1'
    && rebuilt.title === '例 1' && rebuilt.state === 'done', rebuilt)
  resetNoteTasks()
  const afterRestart = await getTask(harness, started.json.taskId)
  ok('with the registry gone the status route still answers the located address and title',
    afterRestart.statusCode === 200 && afterRestart.json.task.kind === 'locate'
    && afterRestart.json.task.address === 'thm-ex-1' && afterRestart.json.task.title === '例 1',
    afterRestart.json)

  // The line reader itself: decoration around the address is tolerated, extra
  // words on the line are not made into an address, and no line is no address.
  const decorated = parseLocateAnswer('我想是这一条\n地址： `thm-ex-1` \n条目：例 1\n')
  ok('the locate reader reads the address and the printed name off the two lines',
    decorated.address === 'thm-ex-1' && decorated.label === '例 1', decorated)
  ok('a locate answer with no address line reads as the empty address',
    parseLocateAnswer('放在五个例子后面').address === '' && parseLocateAnswer('放在五个例子后面').label === '')
  const extraWords = parseLocateAnswer('地址：thm-ex-1（就是例 1）')
  ok('an address line with extra words is not repaired into an address',
    extraWords.address === 'thm-ex-1（就是例 1）', extraWords)
  const bold = parseLocateAnswer('**地址：** `thm-ex-1`\n**条目：** 例 1')
  ok('a bolded address line still reads as its value',
    bold.address === 'thm-ex-1' && bold.label === '例 1', bold)
  const listed = parseLocateAnswer('- 地址: thm-thm-1.1')
  ok('an ASCII colon and a list marker are read too',
    listed.address === 'thm-thm-1.1' && listed.label === '', listed)
}

/* ------- locate answers that still carry the chat's protocol fences (2026-12-15) -- */
{
  // The chat sends the assistant message verbatim, so a locate answer ends in
  // the same `pdfdesk-card` fence the bubble hides. It is transport, not note
  // content: neither the locate prompt nor the stored qa.answer may carry it.
  const body = '这一章的框架从静电力出发，再用电场强度、高斯定理、环路定理和电势逐步搭起来。'
  const cardJson = '{"address":"s-p1-1","blocks":[{"type":"qa","fields":{"question":"协议问题","answer":"协议答案"}}]}'
  const cardFenced = [body, '', '```pdfdesk-card', cardJson, '```'].join('\n')
  const cardHarness = makeHarness({ output: '地址：thm-ex-1\n条目：例 1' })
  const cardStart = await startLocate(cardHarness, 'c19', { text: cardFenced, hint: '例 1 那里' })
  ok('a locate request with a pdfdesk-card fence is accepted',
    cardStart.ok === true && typeof cardStart.taskId === 'string', cardStart)
  const cardTask = await waitTask(cardHarness, cardStart.taskId, 'done')
  const cardNotebook = await readChapterNotebook(null, 'c19')
  const cardBlock = cardOf(cardNotebook, 'thm-ex-1').blocks.find(block => block.type === 'qa'
    && block.fields.answer === body)
  ok('the located qa answer drops the pdfdesk-card fence and keeps the complete body',
    cardTask.address === 'thm-ex-1' && cardBlock !== undefined
    && cardBlock.fields.answer === body
    && !cardBlock.fields.answer.includes('```') && !cardBlock.fields.answer.includes('pdfdesk-card')
    && !cardBlock.fields.answer.includes('协议问题') && !cardBlock.fields.answer.includes('"blocks"'),
    cardBlock === undefined ? cardNotebook : cardBlock.fields)
  ok('the cleaned qa card still uses the reader hint as its question',
    cardBlock !== undefined && cardBlock.fields.question === '例 1 那里', cardBlock)
  const cardPrompt = cardHarness.state.messages[0].content[0].text
  ok('the locate prompt carries the answer body but not the pdfdesk-card protocol JSON',
    cardPrompt.includes(body) && !cardPrompt.includes('pdfdesk-card')
    && !cardPrompt.includes('协议问题') && !cardPrompt.includes(cardJson), cardPrompt.slice(-700))
  const c19source = await readSource(library, 'book1', 'c19')
  const directPrompt = locateTaskPrompt({ source: c19source, text: cardFenced, hint: '例 1 那里' }).prompt
  ok('locateTaskPrompt itself drops the protocol fence from the answer it prints',
    directPrompt.includes(body) && !directPrompt.includes('pdfdesk-card')
    && !directPrompt.includes('协议问题') && !directPrompt.includes(cardJson), directPrompt.slice(-700))

  // The solutions fence is a protocol block too (one scanner, both tags).
  const solutionsBody = '解答围栏前的正文同样完整保留。'
  const solutionsJson = '{"address":"thm-ex-1","segments":[{"address":"thm-exr-1.2","body":"解答正文"}]}'
  const solutionsFenced = [solutionsBody, '', '```pdfdesk-solutions', solutionsJson, '```'].join('\n')
  const solutionsHarness = makeHarness({ output: '地址：thm-ex-1\n条目：例 1' })
  const solutionsStart = await startLocate(solutionsHarness, 'c19', { text: solutionsFenced, hint: '例 1 那里' })
  const solutionsTask = await waitTask(solutionsHarness, solutionsStart.taskId, 'done')
  const solutionsNotebook = await readChapterNotebook(null, 'c19')
  const solutionsBlocks = cardOf(solutionsNotebook, 'thm-ex-1').blocks
    .filter(block => block.type === 'qa' && block.fields.answer === solutionsBody)
  ok('a pdfdesk-solutions fence is stripped too and the answer body is kept',
    solutionsTask.address === 'thm-ex-1' && solutionsBlocks.length === 1
    && !solutionsBlocks[0].fields.answer.includes('pdfdesk-solutions')
    && !solutionsBlocks[0].fields.answer.includes('解答正文')
    && !solutionsHarness.state.messages[0].content[0].text.includes('pdfdesk-solutions'), solutionsBlocks.length)

  // Ordinary code fences are content, not protocol: both ``` and ~~~ blocks
  // stay verbatim (their language info never matches either protocol tag).
  const codeAnswer = [
    '先看这段条件分支的写法：',
    '',
    '```js',
    'const pair = (x) => x * 2',
    'console.log(pair(21))',
    '```',
    '',
    '再看一个普通的波浪线代码块：',
    '',
    '~~~python',
    'value = 42',
    'print(value)',
    '~~~',
    '',
    '正文结尾。',
  ].join('\n')
  const codeHarness = makeHarness({ output: '地址：thm-ex-1\n条目：例 1' })
  const codeStart = await startLocate(codeHarness, 'c19', { text: codeAnswer, hint: '例 1 那里' })
  const codeTask = await waitTask(codeHarness, codeStart.taskId, 'done')
  const codeNotebook = await readChapterNotebook(null, 'c19')
  const codeBlock = cardOf(codeNotebook, 'thm-ex-1').blocks.find(block => block.type === 'qa'
    && block.fields.answer.includes('const pair'))
  ok('ordinary ```js and ~~~ code blocks are preserved verbatim in the stored answer',
    codeTask.address === 'thm-ex-1' && codeBlock !== undefined && codeBlock.fields.answer === codeAnswer
    && codeBlock.fields.answer.includes('```js') && codeBlock.fields.answer.includes('~~~python'), codeBlock)
  ok('an answer carrying only ordinary code fences reaches the prompt unchanged',
    codeHarness.state.messages[0].content[0].text.includes(codeAnswer), codeHarness.state.messages[0].content[0].text.slice(-700))

  // No protocol fence at all: the answer is returned exactly as it came in
  // (interior blank lines are not collapsed and nothing is trimmed beyond the
  // request's own trim).
  const plainAnswer = '第一段保留。\n\n\n第二段保留。'
  const plainHarness = makeHarness({ output: '地址：thm-ex-1\n条目：例 1' })
  const plainStart = await startLocate(plainHarness, 'c19', { text: plainAnswer, hint: '例 1 那里' })
  await waitTask(plainHarness, plainStart.taskId, 'done')
  const plainNotebook = await readChapterNotebook(null, 'c19')
  const plainBlock = cardOf(plainNotebook, 'thm-ex-1').blocks.find(block => block.type === 'qa'
    && block.fields.answer.includes('第一段保留'))
  ok('an answer without a protocol fence is stored byte-for-byte unchanged',
    plainBlock !== undefined && plainBlock.fields.answer === plainAnswer
    && plainHarness.state.messages[0].content[0].text.includes(plainAnswer), plainBlock)

  // A half-written (unclosed) protocol fence removes everything from its opener
  // to the end, just like the live-streaming chat scanner.
  const unclosedFenced = [body, '', '```pdfdesk-card', '{"address":"thm-ex-1","blocks":[{"type":"qa",'].join('\n')
  const unclosedHarness = makeHarness({ output: '地址：thm-ex-1\n条目：例 1' })
  const unclosedStart = await startLocate(unclosedHarness, 'c19', { text: unclosedFenced, hint: '例 1 那里' })
  await waitTask(unclosedHarness, unclosedStart.taskId, 'done')
  const unclosedNotebook = await readChapterNotebook(null, 'c19')
  const unclosedBlock = cardOf(unclosedNotebook, 'thm-ex-1').blocks.find(block => block.type === 'qa'
    && block.fields.answer === body)
  ok('an unclosed protocol fence is stripped with its partial JSON and the body is kept',
    unclosedBlock !== undefined
    && !unclosedHarness.state.messages[0].content[0].text.includes('pdfdesk-card')
    && !unclosedHarness.state.messages[0].content[0].text.includes('{"address":"thm-ex-1","blocks"'),
    unclosedBlock)

  // An opener indented by up to three spaces still opens a protocol fence.
  const indentedBody = '缩进围栏前的正文保留。'
  const indentedFenced = [indentedBody, '', '  ```pdfdesk-card', cardJson, '  ```'].join('\n')
  const indentedHarness = makeHarness({ output: '地址：thm-ex-1\n条目：例 1' })
  const indentedStart = await startLocate(indentedHarness, 'c19', { text: indentedFenced, hint: '例 1 那里' })
  await waitTask(indentedHarness, indentedStart.taskId, 'done')
  const indentedNotebook = await readChapterNotebook(null, 'c19')
  const indentedBlock = cardOf(indentedNotebook, 'thm-ex-1').blocks.find(block => block.type === 'qa'
    && block.fields.answer === indentedBody)
  ok('a protocol fence with a line-leading indent (≤3 spaces) is stripped',
    indentedBlock !== undefined
    && !indentedHarness.state.messages[0].content[0].text.includes('pdfdesk-card'), indentedBlock)

  // Strip first, then cap at the block field limit: a 9000-character body is
  // stored as its first 8000 characters, never as fence JSON.
  const longBody = '长'.repeat(9000)
  const longFenced = [longBody, '', '```pdfdesk-card', cardJson, '```'].join('\n')
  const longHarness = makeHarness({ output: '地址：thm-ex-1\n条目：例 1' })
  const longStart = await startLocate(longHarness, 'c19', { text: longFenced, hint: '例 1 那里' })
  const longTask = await waitTask(longHarness, longStart.taskId, 'done')
  const longNotebook = await readChapterNotebook(null, 'c19')
  const longBlock = cardOf(longNotebook, 'thm-ex-1').blocks.find(block => block.type === 'qa'
    && block.fields.answer.length === 8000)
  ok('the stripped answer is then capped at NOTE_FIELD_LIMIT (8000 chars)',
    longTask.address === 'thm-ex-1' && longBlock !== undefined
    && longBlock.fields.answer === longBody.slice(0, 8000)
    && !longBlock.fields.answer.includes('pdfdesk-card'), longBlock === undefined ? longNotebook : longBlock.fields.answer.length)

  // One flight per clean answer: a retry carrying the raw fenced answer joins
  // the live task started from the already-clean body (and vice versa), and
  // firing the same raw answer again after done is skipped, not duplicated.
  const dedupeBody = '同一条带围栏的回答在排队和重试时只应有一个任务、一份笔记。'
  const dedupeFenced = [dedupeBody, '', '```pdfdesk-card', cardJson, '```'].join('\n')
  await seedAnswerNotebook()
  let releaseDedupe = null
  const dedupeGate = new Promise(resolve => { releaseDedupe = resolve })
  const dedupeLive = makeHarness({ output: '地址：thm-ex-1' })
  dedupeLive.state.whenIdle = () => dedupeGate
  const dedupeFirst = await startLocate(dedupeLive, 'c19', { text: dedupeFenced, hint: '例 1 那里' })
  await waitForTask(dedupeLive, dedupeFirst.taskId, item => item.state === 'running')
  const dedupeJoined = await startLocate(dedupeLive, 'c19', { text: dedupeBody, hint: '例 1 那里' })
  ok('the raw fenced answer and its clean body join the same live locate task',
    dedupeJoined.ok === true && dedupeJoined.taskId === dedupeFirst.taskId
    && dedupeLive.state.created.length === 1 && dedupeLive.state.messages.length === 1,
    { dedupeJoined, first: dedupeFirst, created: dedupeLive.state.created.length })
  releaseDedupe()
  await waitTask(dedupeLive, dedupeFirst.taskId, 'done')
  const dedupeAgain = await startLocate(dedupeLive, 'c19', { text: dedupeFenced, hint: '例 1 那里' })
  const dedupeAgainTask = await waitTask(dedupeLive, dedupeAgain.taskId, 'done')
  const dedupeLog = await waitTaskLog(dedupeLive, dedupeAgain.taskId)
  const dedupeNotebook = await readChapterNotebook(null, 'c19')
  const dedupeBlocks = cardOf(dedupeNotebook, 'thm-ex-1').blocks
    .filter(block => block.type === 'qa' && block.fields.answer === dedupeBody)
  ok('repeating the raw fenced answer after done is skipped and leaves one clean qa block',
    dedupeAgainTask.address === 'thm-ex-1' && dedupeLog.skipped === true
    && dedupeBlocks.length === 1 && dedupeLive.state.created.length === 2,
    { blocks: dedupeBlocks.length, skipped: dedupeLog.skipped, created: dedupeLive.state.created.length })
  ok('the deduped task prompt never carries the protocol JSON',
    dedupeLive.state.messages.every(message => !message.content[0].text.includes('pdfdesk-card')), dedupeLive.state.messages.length)
}

/* ------------------- 片 G: coverage + only (只补缺的地址) -- */
{
  // 24 addresses in the section's window: the section card, 15 定理 and 8 习题.
  // 习题 are never written by the note task and the section row is prose, so 15
  // are expected and the answer below writes 11 of them, leaving exactly the 4
  // of `COVERAGE_MISSING`. (The answer also writes a card at `s-1.1`; it is a
  // real card the page renders, it just is not part of the expectation.)
  await writeSource(library, 'book1', 'c20', coverageSource('c20'))
  const written = ['s-1.1']
  for (let n = 1; n <= 15; n += 1) {
    const address = `thm-thm-1.${n}`
    if (!COVERAGE_MISSING.includes(address)) written.push(address)
  }
  const coveredOutput = written.map((address, index) => JSON.stringify({
    address,
    blocks: [{ type: 'guide-gap', text: `缺口 ${index}` }],
  })).join('\n')
  const harness = makeHarness({ output: coveredOutput })
  const started = await startGenerate(harness, 'c20', { scope: 'section', section: '1.1' })
  ok('a section run that covers most of its addresses is accepted',
    started.ok === true && typeof started.taskId === 'string', started)
  const task = await waitTask(harness, started.taskId, 'done')
  ok('coverage expects 15 note-card addresses out of 24 and counts the 11 written',
    task.coverage !== undefined && task.coverage !== null
    && task.coverage.expected === 15 && task.coverage.written === 11
    && task.coverage.missing.join(',') === COVERAGE_MISSING.join(','), task.coverage)
  const coverageLog = await waitTaskLog(harness, started.taskId)
  ok('the support log carries the same coverage record',
    coverageLog.coverage !== undefined && coverageLog.coverage !== null
    && coverageLog.coverage.expected === 15 && coverageLog.coverage.written === 11
    && coverageLog.coverage.missing.join(',') === COVERAGE_MISSING.join(','), coverageLog.coverage)
  ok('the section prompt lists the 16 non-exercise addresses and no exercise one',
    coverageLog.prompt.includes('共 16 个，下面列出 16 个')
    && !coverageLog.prompt.includes('thm-exr-'), coverageLog.prompt.slice(-1600))
  const coveredNotebook = await readChapterNotebook(harness, 'c20')
  ok('the covered run writes exactly the 12 answered cards',
    coveredNotebook.cards.length === 12
    && COVERAGE_MISSING.every(address => cardOf(coveredNotebook, address) === null), coveredNotebook.cards)
  // A failed run still reports the expectation with nothing written: the run
  // is about what THIS turn put in the notebook, not what a previous one did.
  const failing = makeHarness({ output: '这不是 JSONL' })
  const failedStart = await startGenerate(failing, 'c20', { scope: 'section', section: '1.1' })
  const failedTask = await waitTask(failing, failedStart.taskId, 'failed')
  ok('a failed run carries expected 15 / written 0 / every address missing',
    failedTask.coverage !== undefined && failedTask.coverage !== null
    && failedTask.coverage.expected === 15 && failedTask.coverage.written === 0
    && failedTask.coverage.missing.length === 15
    && failedTask.coverage.missing[0] === 'thm-thm-1.1', failedTask.coverage)

  // `only`: c21 starts with an empty notebook. The answer names the two missing
  // addresses and one address outside the list; the stray one is dropped with a
  // warning, exactly like a card for another section.
  await writeSource(library, 'book1', 'c21', coverageSource('c21'))
  const onlyAddresses = ['thm-thm-1.3', 'thm-thm-1.7']
  const onlyHarness = makeHarness({
    output: [
      JSON.stringify({ address: onlyAddresses[0], blocks: [{ type: 'guide-gap', text: '补定理 1.3' }] }),
      JSON.stringify({ address: onlyAddresses[1], blocks: [{ type: 'guide-gap', text: '补定理 1.7' }] }),
      JSON.stringify({ address: 's-1.1', blocks: [{ type: 'guide-gap', text: '越界缺口' }] }),
    ].join('\n'),
  })
  const onlyStarted = await startGenerate(onlyHarness, 'c21', { only: onlyAddresses })
  ok('a start with only is accepted', onlyStarted.ok === true, onlyStarted)
  const onlyTask = await waitTask(onlyHarness, onlyStarted.taskId, 'done')
  ok('only asks for exactly its addresses and reports 2/2 coverage',
    onlyTask.coverage !== undefined && onlyTask.coverage !== null
    && onlyTask.coverage.expected === 2 && onlyTask.coverage.written === 2
    && onlyTask.coverage.missing.length === 0, onlyTask.coverage)
  const onlyLog = await waitTaskLog(onlyHarness, onlyStarted.taskId)
  ok('the only prompt opens with the address list and forbids every other address',
    onlyLog.prompt.startsWith('本次只补这些地址：thm-thm-1.3、thm-thm-1.7；其它地址一个都不要写。')
    && onlyLog.prompt.includes('共 2 个，下面列出 2 个'), onlyLog.prompt.slice(0, 400))
  const onlyNotebook = await readChapterNotebook(onlyHarness, 'c21')
  ok('the only run writes its two cards and drops the address outside the list',
    onlyNotebook.cards.length === 2
    && cardOf(onlyNotebook, onlyAddresses[0]) !== null
    && cardOf(onlyNotebook, onlyAddresses[1]) !== null
    && cardOf(onlyNotebook, 's-1.1') === null, onlyNotebook.cards)
  ok('the address outside only is reported with an out-of-scope warning',
    Array.isArray(onlyTask.warnings)
    && onlyTask.warnings.some(item => item.address === 's-1.1' && item.code === 'out-of-scope'),
    onlyTask.warnings)

  const before = onlyHarness.state.created.length
  const unknownOnly = await startGenerate(onlyHarness, 'c21', { only: ['thm-cor-9.9'] })
  ok('an only address the chapter does not have is a 400 bad-only',
    unknownOnly.ok === false && unknownOnly.status === 400 && unknownOnly.code === 'bad-only', unknownOnly)
  ok('a bad only address starts no branch',
    onlyHarness.state.created.length === before, onlyHarness.state.created.length)
  const notArray = await startGenerate(onlyHarness, 'c21', { only: 'thm-thm-1.3' })
  ok('only that is not an array is a 400 bad-only',
    notArray.ok === false && notArray.status === 400 && notArray.code === 'bad-only', notArray)
  const tooMany = await startGenerate(onlyHarness, 'c21', {
    only: Array.from({ length: 201 }, (_, index) => `thm-thm-1.${index}`),
  })
  ok('more than 200 only addresses is a 400 bad-only',
    tooMany.ok === false && tooMany.status === 400 && tooMany.code === 'bad-only', tooMany)

  // An empty array is "no restriction": the whole section is asked for again.
  const emptyHarness = makeHarness({
    output: JSON.stringify({ address: 's-1.1', blocks: [{ type: 'guide-gap', text: '整节缺口' }] }),
  })
  const emptyStarted = await startGenerate(emptyHarness, 'c21', { only: [] })
  const emptyTask = await waitTask(emptyHarness, emptyStarted.taskId, 'done')
  const emptyLog = await waitTaskLog(emptyHarness, emptyStarted.taskId)
  ok('an empty only array means no restriction',
    emptyTask.coverage !== undefined && emptyTask.coverage.expected === 15
    && !emptyLog.prompt.includes('本次只补这些地址'), emptyTask.coverage)

  // The wording itself, without a live run.
  const built = noteTaskPrompt({ source: coverageSource('c20'), bookTitle: '一本书', chapterTitle: '第 1 章' })
  ok('the prompt requires a card for every non-exercise address and forbids skipping one',
    built.prompt.includes('**每一个**定理/定义/例子地址都要写一张卡')
    && built.prompt.includes('原文读不全时写 name + 你能确认的一句话')
    && built.prompt.includes('不要整条跳过')
    && built.prompt.includes('留『待写』并计入覆盖报告'), built.prompt.slice(0, 1600))
  ok('the prompt index count excludes the 8 exercise addresses',
    built.addresses === 16 && built.listed === 16, { addresses: built.addresses, listed: built.listed })
}

/* ------------------------- slide chapter: reading units + point cards -- */
{
  const slideSource = buildSourceRecord({
    book: 'book1', code: 'c22', text: SLIDE_TEXT, provider: 'text', quality: 'ok', pdf: null,
  })
  const slidePoints = slideSource.theorems.filter(theorem => theorem.kind === 'point')
  const firstSection = slideSource.sections.find(section => section.number === '18.1')
  const firstPoints = slidePoints.filter(theorem => theorem.page >= 3 && theorem.page <= 14)
  ok('the slide chapter is parsed into 18.1 / 18.2 reading units with point addresses',
    firstSection !== undefined && firstSection.page === 3
    && slideSource.sections.some(section => section.number === '18.2' && section.page === 15)
    && firstPoints.length === 1 && firstPoints[0].pageEnd === 14, {
      sections: slideSource.sections.map(section => [section.id, section.page]),
      points: slidePoints.map(theorem => [theorem.id, theorem.page, theorem.pageEnd]),
    })

  const slideHarness = makeHarness({
    output: JSON.stringify({
      address: firstPoints[0].id,
      blocks: [{
        type: 'guide-card',
        fields: { name: '导体静电平衡' },
        text: '- 静电感应\n- 静电平衡时导体内部场强为零',
      }],
    }),
  })
  const slideStarted = await startTask(slideHarness, 'book1', 'c22', { scope: 'section', section: firstSection.id })
  ok('a slide section starts by its reading-unit id',
    slideStarted.statusCode === 202 && typeof slideStarted.json.taskId === 'string', slideStarted.json)
  const slideTask = await waitTask(slideHarness, slideStarted.json.taskId, 'done')
  const slideLog = await waitTaskLog(slideHarness, slideStarted.json.taskId)
  ok('the slide section prompt offers only this unit\'s point and requires its 要点 card',
    slideLog.prompt.includes(`${firstPoints[0].id} | point | 要点 第 3–14 页 | p.3`)
    && slideLog.prompt.includes('每个 point 地址都必须写一张 guide-card')
    && slideLog.prompt.includes('第 3–14 页')
    && slideLog.prompt.includes('共 2 个') // s-18.1 + point-18.1-1
    && !slideLog.prompt.includes('point-18.2-1'), slideLog.prompt.slice(-1200))
  ok('the slide task writes its point card and reports 1/1 coverage',
    slideTask.state === 'done' && slideTask.coverage?.expected === 1 && slideTask.coverage?.written === 1
    && slideTask.coverage?.missing?.length === 0, slideTask.coverage)
  const slideNotebook = await readChapterNotebook(slideHarness, 'c22')
  const pointCard = slideNotebook.cards.find(card => card.address === firstPoints[0].id)
  ok('the point card is a guide card titled by its page group',
    pointCard !== undefined && pointCard.kind === 'guide' && pointCard.title === '要点 第 3–14 页'
    && pointCard.blocks[0]?.fields?.name === '导体静电平衡', pointCard)
  ok('the slide task does not write the next unit\'s point address',
    slideNotebook.cards.every(card => card.address !== 'point-18.2-1'), slideNotebook.cards.map(card => card.address))
}

/* -------------------------------- prose-definition discovery ---------------- */
{
  const calls = []
  const harness = makeHarness({
    output: PROSE_DEFINITION_CARD,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'low' }, { id: 'high' }, { id: 'max' }] } }
      },
      async *stream(request) {
        calls.push(request)
        yield { type: 'text-delta', text: PROSE_DEFINITION_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c25')
  const task = await waitTask(harness, started.json.taskId, 'done')
  const log = await waitTaskLog(harness, started.json.taskId)
  const stored = await readSource(library, 'book1', 'c25')
  const discoveredRow = stored?.theorems.find(theorem => theorem.id === PROSE_DEFINITION_ID)
  ok('generation makes one independent discovery call on the high-effort model route',
    started.statusCode === 202 && calls.length === 1 && calls[0].reasoningEffort === 'high'
    && calls[0].provider === 'fake' && calls[0].model === 'fake-model', calls.map(call => call.reasoningEffort))
  ok('the discovery prompt carries the real paragraph and page, and the main prompt carries the new address',
    String(calls[0]?.messages?.[0]?.content?.[0]?.text).includes('如果 $E$ 是 $F$ 的扩域')
    && log.prompt.includes(`${PROSE_DEFINITION_ID} | definition | 定义 代数扩域 | p.1`), log.prompt.slice(-900))
  ok('the discovered definition is persisted in the existing source shape with the real statement',
    discoveredRow !== undefined && discoveredRow.kind === 'def' && discoveredRow.number === ''
    && discoveredRow.page === 1 && discoveredRow.pageEnd === 1 && discoveredRow.proofId === ''
    && discoveredRow.statement === PROSE_PARSED.added[0].statement, discoveredRow)
  ok('the main generation receives the new address from the updated source and writes its guide-card',
    task.state === 'done' && task.coverage?.expected === 2
    && task.coverage?.written === 1 && !task.coverage?.missing.includes(PROSE_DEFINITION_ID),
    task.coverage)
  const proseNotebook = await readNotebook(library, 'book1', 'c25')
  const proseCard = proseNotebook.cards.find(card => card.address === PROSE_DEFINITION_ID)
  ok('the written prose-definition card uses the existing definition kind/title and verbatim text',
    proseCard !== undefined && proseCard.kind === 'definition' && proseCard.title === '定义 代数扩域'
    && proseCard.blocks[0]?.text === PROSE_PARSED.added[0].statement, proseCard)
}

{
  const calls = []
  const existingCard = JSON.stringify({
    address: 'thm-thm-1.1',
    blocks: [{ type: 'guide-card', fields: { name: '代数闭包' }, text: '设 $F$ 是域，则存在 $F$ 的代数闭包。' }],
  })
  const harness = makeHarness({
    output: existingCard,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        calls.push(request)
        throw new Error('discovery model down')
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c26')
  const task = await waitTask(harness, started.json.taskId, 'done')
  const stored = await readSource(library, 'book1', 'c26')
  const notebook = await readNotebook(library, 'book1', 'c26')
  ok('a failed discovery call does not block the ordinary generation or add a fake definition',
    started.statusCode === 202 && calls.length === 1 && task.state === 'done'
    && stored?.theorems.length === 1
    && notebook.cards.some(card => card.address === 'thm-thm-1.1'), { state: task.state, saved: stored?.theorems.length })
  ok('the failed discovery card cannot make the main coverage count a non-existent definition',
    task.coverage?.expected === 1 && task.coverage?.written === 1, task.coverage)
}

{
  const calls = []
  const harness = makeHarness({
    output: [
      '{"address":"thm-thm-1.1","blocks":[{"type":"guide-card","fields":{"name":"代数闭包"},"text":"设 $F$ 是域，则存在 $F$ 的代数闭包。"}]}',
      PROSE_DEFINITION_CARD,
    ].join('\n'),
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        calls.push(request)
        yield { type: 'text-delta', text: PROSE_DEFINITION_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c27', { only: ['thm-thm-1.1'] })
  const task = await waitTask(harness, started.json.taskId, 'done')
  const log = await waitTaskLog(harness, started.json.taskId)
  const notebook = await readNotebook(library, 'book1', 'c27')
  ok('an only / fill-missing run extends its allowed list with the newly discovered definition in scope',
    calls.length === 1 && log.prompt.startsWith(`本次只补这些地址：thm-thm-1.1、${PROSE_DEFINITION_ID}；`)
    && task.coverage?.expected === 2 && task.coverage?.written === 2, { head: log.prompt.slice(0, 180), coverage: task.coverage })
  ok('the fill-missing run writes both the requested existing card and the new definition card',
    notebook.cards.some(card => card.address === 'thm-thm-1.1')
    && notebook.cards.some(card => card.address === PROSE_DEFINITION_ID), notebook.cards.map(card => card.address))
}

{
  const calls = []
  const harness = makeHarness({
    output: PROSE_DEFINITION_CARD,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        calls.push(request)
        yield { type: 'text-delta', text: PROSE_DEFINITION_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const firstStarted = await startTask(harness, 'book1', 'c28')
  await waitTask(harness, firstStarted.json.taskId, 'done')
  const firstSource = await readSource(library, 'book1', 'c28')
  const secondStarted = await startTask(harness, 'book1', 'c28')
  await waitTask(harness, secondStarted.json.taskId, 'done')
  const secondSource = await readSource(library, 'book1', 'c28')
  ok('a later generation reuses the completed discovery scan and never duplicates the stable definition address',
    calls.length === 1 && firstSource.theorems.filter(row => row.id === PROSE_DEFINITION_ID).length === 1
    && secondSource.theorems.filter(row => row.id === PROSE_DEFINITION_ID).length === 1
    && secondSource.theorems.map(row => row.id).join('|') === firstSource.theorems.map(row => row.id).join('|'),
    secondSource.theorems.map(row => row.id))
}

{
  const calls = []
  const harness = makeHarness({
    output: PROSE_SECTION_CARD,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        calls.push(request)
        yield { type: 'text-delta', text: PROSE_SECTION_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c29', { scope: 'section', section: 's-1.1' })
  const task = await waitTask(harness, started.json.taskId, 'done')
  const log = await waitTaskLog(harness, started.json.taskId)
  const stored = await readSource(library, 'book1', 'c29')
  const notebook = await readNotebook(library, 'book1', 'c29')
  ok('a section run discovers from its real section text and persists only its in-window definition',
    calls.length === 1 && stored?.theorems.some(row => row.id === PROSE_SECTION_DEF1)
    && !stored?.theorems.some(row => row.id === PROSE_SECTION_DEF2), stored?.theorems.map(row => row.id))
  ok('the section prompt offers its new definition but not the other section\'s new definition',
    log.prompt.includes(`${PROSE_SECTION_DEF1} | definition | 定义 代数扩域 | p.1`)
    && !log.prompt.includes(PROSE_SECTION_DEF2) && !log.prompt.includes('可分扩张'), log.prompt.slice(-1000))
  ok('the section run expects and writes the new definition inside its updated address scope',
    task.state === 'done' && task.coverage?.expected === 2 && task.coverage?.written === 1
    && notebook.cards.some(card => card.address === PROSE_SECTION_DEF1)
    && !notebook.cards.some(card => card.address === PROSE_SECTION_DEF2), task.coverage)
}

/* -------------------- 2026-12-16: scan-section discovery is section-local -------------------- */
{
  const calls = []
  const harnessFor = output => makeHarness({
    output,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        calls.push(request)
        yield { type: 'text-delta', text: PROSE_SCAN_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const guide = (address, name, text) => JSON.stringify({
    address, blocks: [{ type: 'guide-card', fields: { name }, text }],
  })
  const section1Def = PROSE_SCAN_SECTION1_PARSED.added[0]
  const section2Def = PROSE_SCAN_SECTION2_PARSED.added[0]
  const section1Output = [
    guide('thm-thm-1.1', '代数闭包', '设 $F$ 是域，则存在 $F$ 的代数闭包。'),
    guide(section1Def.id, '代数扩域', section1Def.statement),
  ].join('\n')
  const section2Output = [
    guide('thm-thm-1.2', '可分扩张', '每个特征零域上的代数扩张都是可分的。'),
    guide(section2Def.id, '可分扩张', section2Def.statement),
  ].join('\n')
  const fullOutput = [
    guide('thm-thm-1.1', '代数闭包', '设 $F$ 是域，则存在 $F$ 的代数闭包。'),
    guide('thm-thm-1.2', '可分扩张', '每个特征零域上的代数扩张都是可分的。'),
    guide(PROSE_SCAN_FULL_DEF1, '代数扩域', PROSE_SCAN_SECTION1_PARSED.added[0].statement),
    guide(PROSE_SCAN_FULL_DEF2, '可分扩张', section2Def.statement),
  ].join('\n')
  ok('the scan fixture addresses are stable across whole and section scopes',
    PROSE_SCAN_FULL_DEF1 === section1Def.id && PROSE_SCAN_FULL_DEF2 === section2Def.id
    && section1Def.page === 1 && section2Def.page === 2,
    { full: [PROSE_SCAN_FULL_DEF1, PROSE_SCAN_FULL_DEF2], section: [section1Def.id, section2Def.id] })

  const modelIdentity = { provider: 'fake', model: 'fake-model', reasoningEffort: 'high' }
  // The OCR markdown file ends with a newline (writeOcr appends one), and that
  // exact `chosen.text` is what the task's whole-chapter key hashes.
  const fullKey = definitionDiscoveryCacheKey({ text: `${PROSE_SCAN_FULL}\n`, model: modelIdentity })
  const section1Key = definitionDiscoveryCacheKey({ text: PROSE_SCAN_SECTION1, model: modelIdentity })

  // (1) A section run on the scanned chapter must give discovery only its own
  // page. The reply still names the whole chapter's P0003: it is out of range
  // for the section text, which is the proof prompt and apply used the same
  // scoped text; the other section's definition is never materialised.
  const first = harnessFor(section1Output)
  const firstStart = await startTask(first, 'book1', 'c33', { scope: 'section', section: 's-1.1' })
  const firstTask = await waitTask(first, firstStart.json.taskId, 'done')
  const firstLog = await waitTaskLog(first, firstStart.json.taskId)
  const discoveryPrompt = String(calls[0]?.messages?.[0]?.content?.[0]?.text ?? '')
  ok('scan-section discovery prompt contains only the section\'s OCR page',
    calls.length === 1 && discoveryPrompt.includes('代数扩域') && discoveryPrompt.includes('定理 1.1 设')
    && !discoveryPrompt.includes('如果域扩张没有重根') && !discoveryPrompt.includes('每个特征零域上的代数扩张都是可分的')
    && !discoveryPrompt.includes('## 1.2 可分扩张'),
    discoveryPrompt.slice(-900))
  const firstSource = await readSource(library, 'book1', 'c33')
  ok('scan-section discovery applies against the scoped text: only its in-window definition is persisted',
    firstSource.theorems.some(row => row.id === section1Def.id)
    && !firstSource.theorems.some(row => row.id === section2Def.id), firstSource.theorems.map(row => row.id))
  ok('scan-section discovery records the section cache stamp, not the whole-chapter stamp',
    Array.isArray(firstSource.definitionScans) && firstSource.definitionScans.length === 1
    && firstSource.definitionScans[0].key === section1Key && firstSource.definitionScans[0].key !== fullKey,
    firstSource.definitionScans)
  ok('the discovered scan-section definition joins this run\'s prompt and coverage',
    firstLog.prompt.includes(`${section1Def.id} | definition | 定义 代数扩域 | p.1`)
    && firstTask.coverage?.expected === 2 && firstTask.coverage?.written === 2
    && firstTask.coverage?.missing?.length === 0
    && firstTask.process.stages.discover.status === 'done'
    && firstTask.process.stages.discover.endedAt !== undefined, firstTask.coverage)

  // (2) The same section again hits its own stamp: zero discovery model calls.
  const second = harnessFor(section1Output)
  const secondStart = await startTask(second, 'book1', 'c33', { scope: 'section', section: 's-1.1' })
  const secondTask = await waitTask(second, secondStart.json.taskId, 'done')
  ok('repeating the same scan section reuses its section stamp with zero discovery calls',
    calls.length === 1 && secondTask.process.stages.discover.status === 'skipped'
    && secondTask.process.stages.discover.detail === '复用已完成的扫描'
    && secondTask.process.notes.some(note => note.text.includes('复用上次扫描'))
    && secondTask.coverage?.expected === 2,
    { calls: calls.length, discover: secondTask.process.stages.discover })

  // (3) A whole-chapter run still hands discovery the whole chapter text and
  // stamps the whole-chapter key. P0003 resolves there and adds the second
  // definition (the first is skipped as already covered by its source row).
  const fullRun = harnessFor(fullOutput)
  const fullStart = await startTask(fullRun, 'book1', 'c33')
  const fullTask = await waitTask(fullRun, fullStart.json.taskId, 'done')
  const fullPrompt = String(calls[1]?.messages?.[0]?.content?.[0]?.text ?? '')
  const fullSource = await readSource(library, 'book1', 'c33')
  ok('a whole-chapter scan still discovers from the whole chapter, not one section',
    calls.length === 2 && fullPrompt.includes('代数扩域') && fullPrompt.includes('可分扩张')
    && fullPrompt.includes('定理 1.1 设') && fullPrompt.includes('定理 1.2 每个'),
    fullPrompt.slice(-900))
  ok('the whole-chapter discovery adds the second definition and stamps the whole-chapter key',
    fullSource.theorems.some(row => row.id === section2Def.id)
    && fullSource.theorems.filter(row => row.id === section2Def.id).length === 1
    && Array.isArray(fullSource.definitionScans)
    && fullSource.definitionScans.some(item => item.key === fullKey)
    && fullTask.state === 'done' && fullTask.coverage?.expected === 4,
    { scans: fullSource.definitionScans, coverage: fullTask.coverage })

  // (4) 74ab4a3 and earlier wrote whole-chapter keys for scan-section tasks.
  // That key is the whole-chapter stamp just recorded; a section run must hit
  // it (zero calls) instead of paying for the same 22-page scan again.
  const cached = harnessFor(section2Output)
  const cachedStart = await startTask(cached, 'book1', 'c33', { scope: 'section', section: 's-1.2' })
  const cachedTask = await waitTask(cached, cachedStart.json.taskId, 'done')
  ok('a section run reuses an existing whole-chapter scan stamp with zero model calls',
    calls.length === 2 && cachedTask.process.stages.discover.status === 'skipped'
    && cachedTask.process.stages.discover.detail === '复用已完成的扫描'
    && cachedTask.coverage?.expected === 2,
    { calls: calls.length, discover: cachedTask.process.stages.discover, coverage: cachedTask.coverage })
}

/* -------------------- 2026-12-16: empty discovery text skips discovery -------------------- */
{
  // c17's OCR cache has no `## 第 N 页` lines, so readSectionScanText returns
  // nothing: the discovery text is empty and the run skips prose discovery
  // (never widens it to the whole chapter), keeping the pdf_text fallback.
  const scanCalls = []
  const scanHarness = makeHarness({
    output: CARD_OUTPUT,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        scanCalls.push(request)
        yield { type: 'text-delta', text: PROSE_SCAN_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const scanStart = await startTask(scanHarness, 'book1', 'c17', { scope: 'section', section: 's-1.1' })
  const scanTask = await waitTask(scanHarness, scanStart.json.taskId, 'done')
  ok('a scan section with no usable page text skips discovery with zero calls and keeps the pdf_text fallback',
    scanCalls.length === 0 && scanTask.state === 'done'
    && scanTask.process.stages.discover.status === 'skipped'
    && scanTask.process.stages.discover.detail === '只扫描本节，缺原文'
    && scanTask.process.notes.some(note => note.text.includes('不扫描整章'))
    && scanHarness.state.messages.length === 1,
    { calls: scanCalls.length, discover: scanTask.process.stages.discover })
}

/* -------------------- 2026-12-16: 「填入空卡片」 is additive -------------------- */
{
  // c34: a pre-discovered chapter (thm + one prose definition). One existing
  // live card (deletedAt:null, written by the store) and one empty address.
  // fillEmpty is posted with replace:true too, to prove everything the request
  // carries about rewriting is ignored; the existing card must stay byte-equal.
  const seededSource = applyDefinitionDiscovery(
    buildSourceRecord({ book: 'book1', code: 'c34', text: PROSE_DEFINITION_TEXT, provider: 'text', quality: 'ok', pdf: null }),
    PROSE_DEFINITION_TEXT,
    PROSE_DEFINITION_REPLY,
  ).source
  await writeSource(library, 'book1', 'c34', { ...seededSource, updatedAt: Date.now() })
  let seeded = emptyNotebook('book1', 'c34')
  seeded = upsertCard(seeded, {
    address: 'thm-thm-1.1',
    kind: 'theorem',
    title: '定理 1.1',
    page: 1,
    blocks: [
      { type: 'guide-card', fields: { name: '既有卡' }, text: '既有正文不进模型提示' },
      { type: 'guide-gap', text: '既有缺口' },
    ],
  }, 1000)
  await writeNotebook(library, 'book1', 'c34', seeded)
  const beforeNotebook = await readNotebook(library, 'book1', 'c34')
  const beforeCard = beforeNotebook.cards.find(card => card.address === 'thm-thm-1.1')
  ok('the fill-empty fixture stores a live card with deletedAt:null (the real store shape)',
    beforeCard !== undefined && beforeCard.deletedAt === null && beforeCard.hidden === false
    && beforeCard.blocks.some(block => block.type === 'guide-card'), beforeCard)

  const discoveryCalls = []
  const harness = makeHarness({
    output: PROSE_DEFINITION_CARD,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        discoveryCalls.push(request)
        yield { type: 'text-delta', text: JSON.stringify({ definitions: [] }) }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c34', { fillEmpty: true, replace: true })
  const task = await waitTask(harness, started.json.taskId, 'done')
  const log = await waitTaskLog(harness, started.json.taskId)
  const prompt = String(harness.state.messages[0]?.content?.[0]?.text ?? '')
  ok('fill-empty keeps the existing card\'s address and body out of the generation prompt',
    started.statusCode === 202 && harness.state.messages.length === 1
    && !prompt.includes('thm-thm-1.1') && !prompt.includes('既有正文不进模型提示')
    && prompt.includes(`${PROSE_DEFINITION_ID} | definition | 定义 代数扩域 | p.1`)
    && log.prompt === prompt, prompt.slice(-900))
  ok('fill-empty still runs the chapter\'s discovery pass when an empty card exists',
    discoveryCalls.length === 1 && String(discoveryCalls[0]?.messages?.[0]?.content?.[0]?.text).includes('如果 $E$ 是 $F$ 的扩域'))
  const afterNotebook = await readNotebook(library, 'book1', 'c34')
  const afterCard = afterNotebook.cards.find(card => card.address === 'thm-thm-1.1')
  ok('fill-empty leaves the existing guide-card, its guide-gap and its identity untouched even with replace:true',
    JSON.stringify(afterCard) === JSON.stringify(beforeCard), { before: beforeCard, after: afterCard })
  ok('fill-empty appends the new card at the end without reordering or organizing the notebook',
    JSON.stringify(afterNotebook.cards.map(card => card.address))
      === JSON.stringify(['thm-thm-1.1', PROSE_DEFINITION_ID])
    && afterNotebook.cards[1].blocks.length === 1
    && afterNotebook.cards[1].blocks[0].type === 'guide-card'
    && afterNotebook.cards[1].blocks[0].fields.name === '代数扩域'
    && afterNotebook.cards[1].blocks[0].text === PROSE_PARSED.added[0].statement,
    afterNotebook.cards.map(card => card.address))
  ok('fill-empty coverage counts the kept card and the newly written one',
    task.state === 'done' && task.coverage?.expected === 2 && task.coverage?.written === 2
    && task.coverage?.missing?.length === 0
    && log.cards.accepted === 1 && log.cards.blocksWritten === 1,
    { coverage: task.coverage, cards: log.cards })
  ok('fill-empty reports the kept and target counts and never creates an only list',
    log.only === undefined && task.process.notes.some(note => note.text.includes('保留 1 张已有卡片'))
    && task.process.notes.some(note => note.text.includes('本次需补齐 1 张漏卡'))
    && task.process.total === 2, { only: log.only, notes: task.process.notes, total: task.process.total })
  const explicitOnly = noteTaskPrompt({
    source: PROSE_PARSED.source,
    bookTitle: '一本书',
    chapterTitle: '33',
    only: ['thm-thm-1.1', PROSE_DEFINITION_ID],
    existing: ['thm-thm-1.1'],
  })
  ok('noteTaskPrompt drops existing addresses from the index and from an explicit only header',
    !explicitOnly.prompt.includes('thm-thm-1.1')
    && explicitOnly.prompt.includes(`本次只补这些地址：${PROSE_DEFINITION_ID}；`)
    && explicitOnly.prompt.includes(`${PROSE_DEFINITION_ID} | definition |`), explicitOnly.prompt.slice(0, 400))

  // A second fill-empty run now finds every expected address covered: it ends
  // done with zero model work and the existing cards stay exactly as they are.
  const secondCalls = []
  const second = makeHarness({
    output: PROSE_DEFINITION_CARD,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        secondCalls.push(request)
        yield { type: 'text-delta', text: '{"definitions":[]}' }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const beforeSecond = await readNotebook(library, 'book1', 'c34')
  const secondStart = await startTask(second, 'book1', 'c34', { fillEmpty: true })
  const secondTask = await waitTask(second, secondStart.json.taskId, 'done')
  const secondLog = await waitTaskLog(second, secondStart.json.taskId)
  const afterSecond = await readNotebook(library, 'book1', 'c34')
  ok('fill-empty with no empty cards finishes done without creating a session or calling any model',
    secondTask.state === 'done' && secondCalls.length === 0
    && second.state.created.length === 0 && second.state.messages.length === 0
    && secondLog.prompt === ''
    && secondTask.coverage?.expected === 2 && secondTask.coverage?.written === 2
    && secondTask.coverage?.missing?.length === 0
    && secondTask.process.notes.some(note => note.text.includes('本章没有需要填写的空卡片'))
    && JSON.stringify(afterSecond) === JSON.stringify(beforeSecond),
    { calls: secondCalls.length, created: second.state.created.length, coverage: secondTask.coverage })
}

{
  // c37: the same "nothing empty" early-done, but on a chapter whose source has
  // NO discovery stamp at all. Discovery before the empty-card check would have
  // to call the model; ending before discovery is the only zero-call outcome.
  const seededSource = applyDefinitionDiscovery(
    buildSourceRecord({ book: 'book1', code: 'c37', text: PROSE_DEFINITION_TEXT, provider: 'text', quality: 'ok', pdf: null }),
    PROSE_DEFINITION_TEXT,
    PROSE_DEFINITION_REPLY,
  ).source
  await writeSource(library, 'book1', 'c37', { ...seededSource, updatedAt: Date.now() })
  let seeded = emptyNotebook('book1', 'c37')
  seeded = upsertCard(seeded, {
    address: 'thm-thm-1.1', kind: 'theorem', page: 1,
    blocks: [{ type: 'guide-card', fields: { name: '代数闭包' }, text: '设 $F$ 是域，则存在 $F$ 的代数闭包。' }],
  }, 1000)
  seeded = upsertCard(seeded, {
    address: PROSE_DEFINITION_ID, kind: 'definition', page: 1,
    blocks: [{ type: 'guide-card', fields: { name: '代数扩域' }, text: PROSE_PARSED.added[0].statement }],
  }, 1001)
  await writeNotebook(library, 'book1', 'c37', seeded)
  const before = await readNotebook(library, 'book1', 'c37')
  const calls = []
  const harness = makeHarness({
    output: PROSE_DEFINITION_CARD,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        calls.push(request)
        yield { type: 'text-delta', text: PROSE_DEFINITION_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c37', { fillEmpty: true })
  const task = await waitTask(harness, started.json.taskId, 'done')
  const log = await waitTaskLog(harness, started.json.taskId)
  const stored = await readSource(library, 'book1', 'c37')
  const after = await readNotebook(library, 'book1', 'c37')
  ok('fill-empty with no empty cards ends before discovery: zero LLM calls even without a discovery stamp',
    task.state === 'done' && calls.length === 0 && harness.state.created.length === 0
    && harness.state.messages.length === 0
    && task.coverage?.expected === 2 && task.coverage?.written === 2
    && task.coverage?.missing?.length === 0
    && task.process.notes.some(note => note.text.includes('本章没有需要填写的空卡片'))
    && log.prompt === ''
    && !Array.isArray(stored.definitionScans)
    && JSON.stringify(after) === JSON.stringify(before),
    { calls: calls.length, coverage: task.coverage, scans: stored.definitionScans })
}

{
  // c35: the empty-card definition against the real notebook shape. A live card
  // with a guide-card (current or legacy fields) is kept; guide-gap-only and no
  // card are filled; a hidden or tombstoned card is pruned and left alone
  // (generation never restores pruning state, so filling it would be invisible).
  const ids = ['thm-thm-1.1', 'thm-thm-1.2', 'thm-thm-1.3', 'thm-thm-1.4', 'thm-thm-1.5', 'thm-thm-1.6', 'thm-thm-1.7']
  await writeSource(library, 'book1', 'c35', {
    format: 1,
    version: 1,
    parserVersion: PARSER_VERSION,
    book: 'book1',
    code: 'c35',
    provider: 'text',
    pdf: null,
    quality: { chars: 100, pageCount: 1, provider: 'text', labelLoss: false, warnings: [] },
    sections: [{ id: 's-1.1', number: '1.1', title: '集合', page: 1, order: 0 }],
    theorems: ids.map((id, index) => ({
      id, kind: 'thm', number: `1.${index + 1}`, title: `定理 1.${index + 1}`, page: 1, pageEnd: 1,
      statement: `定理 ${index + 1} 的原文。`, proofId: '',
    })),
    proofs: [],
    figures: [],
    tables: [],
    updatedAt: Date.now(),
  })
  let seeded = emptyNotebook('book1', 'c35')
  seeded = upsertCard(seeded, {
    address: ids[0], kind: 'theorem', page: 1, blocks: [{ type: 'guide-gap', text: '只有一个缺口' }],
  }, 1000)
  seeded = upsertCard(seeded, {
    address: ids[1], kind: 'theorem', page: 1,
    blocks: [{ type: 'guide-card', fields: { name: '已有卡' }, text: '已有正文' }],
  }, 1001)
  seeded = upsertCard(seeded, {
    address: ids[2], kind: 'theorem', page: 1,
    blocks: [{ type: 'guide-card', fields: { condition: '旧条件', conclusion: '旧结论' } }],
  }, 1002)
  seeded = upsertCard(seeded, {
    address: ids[3], kind: 'theorem', page: 1,
    blocks: [{ type: 'guide-card', fields: { name: '隐藏卡' }, text: '隐藏正文' }],
  }, 1003)
  seeded = hideCard(seeded, ids[3], 1004)
  seeded = upsertCard(seeded, {
    address: ids[4], kind: 'theorem', page: 1,
    blocks: [{ type: 'guide-card', fields: { name: '已删卡' }, text: '删除正文' }],
  }, 1005)
  seeded = deleteCard(seeded, ids[4], 1006)
  seeded = upsertCard(seeded, {
    address: ids[5], kind: 'theorem', page: 1,
    blocks: [{ type: 'guide-card', fields: { name: '只有名字' } }],
  }, 1007)
  await writeNotebook(library, 'book1', 'c35', seeded)
  const beforeNotebook = await readNotebook(library, 'book1', 'c35')
  const beforeById = new Map(beforeNotebook.cards.map(card => [card.address, JSON.stringify(card)]))
  const guide = (address, name) => JSON.stringify({
    address, blocks: [{ type: 'guide-card', fields: { name }, text: `${name} 的正文。` }],
  })
  const calls = []
  const harness = makeHarness({
    output: [guide(ids[0], '补缺口'), guide(ids[5], '补名卡'), guide(ids[6], '新卡')].join('\n'),
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        calls.push(request)
        yield { type: 'text-delta', text: '{"definitions":[]}' }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c35', { fillEmpty: true })
  const task = await waitTask(harness, started.json.taskId, 'done')
  const log = await waitTaskLog(harness, started.json.taskId)
  const prompt = String(harness.state.messages[0]?.content?.[0]?.text ?? '')
  ok('fill-empty prompts only for the gap-only, name-only and absent cards, not live/legacy/pruned ones',
    prompt.includes(`${ids[0]} | theorem |`) && prompt.includes(`${ids[5]} | theorem |`) && prompt.includes(`${ids[6]} | theorem |`)
    && ids.slice(1, 5).every(id => !prompt.includes(id)), prompt.slice(-1400))
  const afterNotebook = await readNotebook(library, 'book1', 'c35')
  ok('fill-empty fills a guide-gap-only card, replaces a name-only empty guide and appends a missing card',
    afterNotebook.cards.map(card => card.address).join('|') === ids.join('|')
    && cardOf(afterNotebook, ids[0]).blocks.some(block => block.type === 'guide-gap')
    && cardOf(afterNotebook, ids[0]).blocks.filter(block => block.type === 'guide-card').length === 1
    && cardOf(afterNotebook, ids[5]).blocks.filter(block => block.type === 'guide-card').length === 1
    && cardOf(afterNotebook, ids[5]).blocks[0].fields.name === '补名卡'
    && cardOf(afterNotebook, ids[5]).blocks[0].text === '补名卡 的正文。'
    && cardOf(afterNotebook, ids[6]) !== null
    && cardOf(afterNotebook, ids[6]).blocks[0].type === 'guide-card',
    afterNotebook.cards.map(card => card.address))
  ok('fill-empty leaves a live card, a legacy-fields guide-card, a hidden card and a tombstone byte-equal',
    ids.slice(1, 5).every(id => JSON.stringify(cardOf(afterNotebook, id)) === beforeById.get(id)),
    ids.slice(1, 5).map(id => ({ id, same: JSON.stringify(cardOf(afterNotebook, id)) === beforeById.get(id) })))
  ok('fill-empty coverage counts kept live/pruned cards and all three newly filled ones',
    task.state === 'done' && task.coverage?.expected === 7 && task.coverage?.written === 7
    && task.coverage?.missing?.length === 0
    && task.process.notes.some(note => note.text.includes('保留 4 张已有卡片'))
    && task.process.notes.some(note => note.text.includes('本次需补齐 3 张漏卡'))
    && log.only === undefined,
    { coverage: task.coverage, notes: task.process.notes })
}

{
  // c38: discovery succeeds and materialises TWO new prose definitions inside
  // this full-chapter fill run, then the main turn fails. Coverage counts only
  // the kept card; the notebook is untouched; the discovered source rows stay
  // (the known orphan risk), and the next fill-empty can pick them up.
  const source = buildSourceRecord({
    book: 'book1', code: 'c38', text: PROSE_SECTION_TEXT, provider: 'text', quality: 'ok', pdf: null,
  })
  await writeSource(library, 'book1', 'c38', { ...source, updatedAt: Date.now() })
  let seeded = emptyNotebook('book1', 'c38')
  seeded = upsertCard(seeded, {
    address: 'thm-thm-1.1', kind: 'theorem', page: 1,
    blocks: [{ type: 'guide-card', fields: { name: '已有卡' }, text: '已有正文' }],
  }, 1000)
  seeded = upsertCard(seeded, {
    address: 'thm-thm-1.2', kind: 'theorem', page: 2,
    blocks: [{ type: 'guide-gap', text: '只有一个缺口' }],
  }, 1001)
  await writeNotebook(library, 'book1', 'c38', seeded)
  const beforeNotebook = await readNotebook(library, 'book1', 'c38')
  const calls = []
  const harness = makeHarness({
    output: PROSE_SECTION_CARD,
    turnFailure: '上游在写卡片前中断',
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        calls.push(request)
        yield { type: 'text-delta', text: PROSE_SECTION_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c38', { fillEmpty: true })
  const task = await waitTask(harness, started.json.taskId, 'failed')
  const log = await waitTaskLog(harness, started.json.taskId)
  const stored = await readSource(library, 'book1', 'c38')
  const afterNotebook = await readNotebook(library, 'book1', 'c38')
  ok('a fill-empty run that fails after discovery keeps the kept card in coverage and reports the new work missing',
    calls.length === 1 && task.state === 'failed'
    && task.coverage?.expected === 4 && task.coverage?.written === 1
    && task.coverage?.missing?.length === 3
    && task.coverage.missing.includes(PROSE_SECTION_DEF1)
    && task.coverage.missing.includes(PROSE_SECTION_DEF2)
    && task.coverage.missing.includes('thm-thm-1.2'), task.coverage)
  ok('a failed fill-empty main turn writes no notebook change',
    JSON.stringify(afterNotebook) === JSON.stringify(beforeNotebook), afterNotebook.cards.map(card => card.address))
  ok('the discovered definitions remain in source (notebook orphans) with their scan stamp',
    stored.theorems.some(row => row.id === PROSE_SECTION_DEF1)
    && stored.theorems.some(row => row.id === PROSE_SECTION_DEF2)
    && Array.isArray(stored.definitionScans) && stored.definitionScans.length === 1
    && log.coverage?.written === 1, { theorems: stored.theorems.map(row => row.id), scans: stored.definitionScans })
}

{
  // c39: cancel after discovery + branch start. The task settles cancelled,
  // the notebook is untouched, and coverage still counts the kept card.
  const source = buildSourceRecord({
    book: 'book1', code: 'c39', text: PROSE_SECTION_TEXT, provider: 'text', quality: 'ok', pdf: null,
  })
  await writeSource(library, 'book1', 'c39', { ...source, updatedAt: Date.now() })
  let seeded = emptyNotebook('book1', 'c39')
  seeded = upsertCard(seeded, {
    address: 'thm-thm-1.1', kind: 'theorem', page: 1,
    blocks: [{ type: 'guide-card', fields: { name: '已有卡' }, text: '已有正文' }],
  }, 1000)
  seeded = upsertCard(seeded, {
    address: 'thm-thm-1.2', kind: 'theorem', page: 2,
    blocks: [{ type: 'guide-gap', text: '只有一个缺口' }],
  }, 1001)
  await writeNotebook(library, 'book1', 'c39', seeded)
  const beforeNotebook = await readNotebook(library, 'book1', 'c39')
  let release = null
  const gate = new Promise(resolve => { release = resolve })
  const calls = []
  const harness = makeHarness({
    output: PROSE_SECTION_CARD,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        calls.push(request)
        yield { type: 'text-delta', text: PROSE_SECTION_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  harness.state.whenIdle = () => gate
  harness.state.onCancel = () => { release() }
  const started = await startTask(harness, 'book1', 'c39', { fillEmpty: true })
  await waitForTask(harness, started.json.taskId,
    task => task.state === 'running' && harness.state.messages.length > 0)
  const cancelled = cancelNoteTask(started.json.taskId)
  const task = await waitTask(harness, started.json.taskId, 'cancelled')
  const afterNotebook = await readNotebook(library, 'book1', 'c39')
  const stored = await readSource(library, 'book1', 'c39')
  ok('cancelling a fill-empty run after discovery leaves the notebook untouched and counts only the kept card',
    cancelled.ok === true && calls.length === 1 && task.state === 'cancelled' && task.error === undefined
    && task.coverage?.expected === 4 && task.coverage?.written === 1
    && task.coverage?.missing?.length === 3
    && JSON.stringify(afterNotebook) === JSON.stringify(beforeNotebook)
    && stored.theorems.some(row => row.id === PROSE_SECTION_DEF1)
    && stored.theorems.some(row => row.id === PROSE_SECTION_DEF2),
    { coverage: task.coverage, cancelled })
}

/* ------------------------------------- Host card workbench + draft process -- */
{
  let releaseC30 = null
  const gateC30 = new Promise(resolve => { releaseC30 = resolve })
  const harness = makeHarness({ output: '' })
  harness.state.whenIdle = () => gateC30
  const started = await startTask(harness, 'book1', 'c30')
  const running = await waitForTask(harness, started.json.taskId, task => task.state === 'running')
  const sessionId = harness.state.sessionId
  const valid = {
    address: 'thm-thm-1.1',
    blocks: [{ type: 'guide-card', fields: { name: '集合自含' }, text: '对任意集合 $A$，$A$ 包含于 $A$ 自身。' }],
  }
  const bad = {
    address: 'thm-no-such',
    blocks: [{ type: 'guide-gap', text: '不存在的地址。' }],
  }
  ok('the structured card tool replaces the old final-JSONL-only contract in the prompt',
    running.state === 'running' && noteTaskAcceptsCards(sessionId)
    && harness.state.messages[0].content[0].text.includes('note_cards_put')
    && !harness.state.messages[0].content[0].text.includes('只输出 JSONL'))
  const malformed = submitNoteCards(sessionId, { cards: [] })
  ok('the tool refuses an empty batch without changing the draft',
    malformed.ok === false && malformed.accepted === 0 && malformed.draftCount === 0, malformed)
  const mixed = submitNoteCards(sessionId, { cards: [bad, valid] })
  ok('a mixed batch keeps the valid card and names the rejected one precisely',
    mixed.ok === false && mixed.accepted === 1 && mixed.rejected.length === 1
    && mixed.rejected[0].code === 'unknown-address' && mixed.draftCount === 1, mixed)
  const liveDraft = await waitForTask(harness, started.json.taskId,
    task => task.cards?.length === 1 && task.process?.draftCount === 1)
  ok('accepted cards appear in the live preview and process counters before the turn ends',
    liveDraft.cards[0].address === 'thm-thm-1.1' && liveDraft.process.total >= 1
    && liveDraft.process.stages.prepare?.status === 'done'
    && liveDraft.process.stages.generate?.status === 'running', liveDraft.process)
  const revised = submitNoteCards(sessionId, { cards: [{
    ...valid,
    blocks: [{ type: 'guide-card', fields: { name: '自含集合' }, text: '对任意集合 $A$，$A$ 包含于 $A$ 自身。' }],
  }] })
  ok('a re-submitted address revises its draft instead of duplicating it',
    revised.ok === true && revised.accepted === 1 && revised.updated === 1 && revised.draftCount === 1, revised)
  harness.watch.emit(streamStartFrame('tool-attempt'))
  harness.watch.emit(streamChunkFrame({ type: 'reasoning-delta', index: 0, text: '先交一张，核对剩余地址。' }, 'tool-attempt', 2, 0))
  harness.watch.emit(streamChunkFrame({
    type: 'tool-call-delta', index: 1, id: 'call-cards', name: 'note_cards_put',
    argumentsDelta: '{"cards":[{"address":"thm-thm-1.1"',
  }, 'tool-attempt', 2, 1))
  const traced = await waitForTask(harness, started.json.taskId,
    task => task.process?.thinking?.generate.includes('先交一张')
      && task.process.tools.some(item => item.name === 'note_cards_put'))
  ok('the live process exposes streamed reasoning and a compact tool-call preview',
    traced.process.thinking.generate.includes('先交一张')
    && traced.process.tools.at(-1).args.includes('thm-thm-1.1'), traced.process)
  releaseC30()
  const done = await waitTask(harness, started.json.taskId, 'done')
  const notebook = await readNotebook(library, 'book1', 'c30')
  const savedCard = notebook.cards.find(card => card.address === 'thm-thm-1.1')
  ok('a run may finish with staged cards and no final JSONL text', done.state === 'done'
    && savedCard !== undefined && savedCard.blocks.some(block => block.type === 'guide-card')
    && done.process.phase === 'done' && done.process.stages.write?.status === 'done', done.process)
  ok('the tool is no longer offered once the generation task settles', !noteTaskAcceptsCards(sessionId))
  const log = await waitTaskLog(harness, started.json.taskId)
  ok('the support log keeps the bounded process snapshot and draft cards for diagnosis',
    log.process?.draftCount === 1 && log.draftCards?.length === 1 && log.draftCards[0].address === 'thm-thm-1.1')
}

/* ------------------------------------------ failed draft -> resume the same work -- */
{
  let releaseC31 = null
  const gateC31 = new Promise(resolve => { releaseC31 = resolve })
  const first = makeHarness({ output: '' })
  first.state.whenIdle = () => gateC31
  const started = await startTask(first, 'book1', 'c31')
  await waitForTask(first, started.json.taskId, task => task.state === 'running')
  const staged = submitNoteCards(first.state.sessionId, {
    cards: [{
      address: 'thm-thm-1.1',
      blocks: [{ type: 'guide-gap', text: '第一轮已经收下的缺口。' }],
    }],
  })
  first.state.turnFailure = '上游在整理剩余卡片时中断'
  releaseC31()
  const failed = await waitTask(first, started.json.taskId, 'failed')
  const failedLog = await waitTaskLog(first, started.json.taskId)
  const untouched = await readNotebook(library, 'book1', 'c31')
  ok('a failed run keeps its accepted draft visible but does not write the notebook',
    staged.draftCount === 1 && failed.draft?.count === 1 && failed.draft?.resumable === true
    && failed.process.draftCount === 1 && !untouched.cards.some(card => card.address === 'thm-thm-1.1'), failed)
  ok('the failed run log carries the draft for a later resume',
    failedLog.state === 'failed' && failedLog.draftCards?.length === 1
    && failedLog.draftCards[0].address === 'thm-thm-1.1', failedLog.draftCards)
  const rebuilt = noteTaskFromLog(started.json.taskId, failedLog)
  ok('a log-rebuilt failed task still exposes the resumable draft count',
    rebuilt?.draft?.resumable === true && rebuilt.draft.count === 1, rebuilt?.draft)

  let releaseResume = null
  const gateResume = new Promise(resolve => { releaseResume = resolve })
  const second = makeHarness({ output: '' })
  second.state.whenIdle = () => gateResume
  const resumedStart = await startTask(second, 'book1', 'c31', { resumeFrom: started.json.taskId })
  const resumed = await waitForTask(second, resumedStart.json.taskId, task => task.state === 'running')
  const resumePrompt = second.state.messages[0].content[0].text
  ok('resuming restores the accepted draft and asks the model only for the rest',
    resumedStart.statusCode === 202 && resumed.process?.draftCount === 1
    && resumed.cards?.length === 1 && resumePrompt.includes('这些地址的卡片已经收下')
    && resumePrompt.includes('thm-thm-1.1')
    && !resumePrompt.split('\n').some(line => line.startsWith('thm-thm-1.1 |')),
    resumePrompt.split('\n').filter(line => line.startsWith('thm-thm-1.1 |')).slice(0, 3))
  const rest = submitNoteCards(second.state.sessionId, {
    cards: [{
      address: 's-1.1',
      blocks: [{ type: 'guide-gap', text: '第二轮补齐的缺口。' }],
    }],
  })
  ok('the resumed task accepts a different address into the same draft', rest.draftCount === 2, rest)
  releaseResume()
  const done = await waitTask(second, resumedStart.json.taskId, 'done')
  const merged = await readNotebook(library, 'book1', 'c31')
  ok('finishing the resumed run writes both the restored and newly accepted cards',
    done.state === 'done' && merged.cards.some(card => card.address === 'thm-thm-1.1')
    && merged.cards.some(card => card.address === 's-1.1'), merged.cards.map(card => card.address))
}

/* ------------------------------------------ discovery thinking + cache stamp -- */
{
  const harness = makeHarness({
    output: PROSE_DEFINITION_CARD,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream() {
        yield { type: 'reasoning-delta', text: '先通读段落，再判断哪些是定义。' }
        yield { type: 'text-delta', text: PROSE_DEFINITION_REPLY }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c32')
  const done = await waitTask(harness, started.json.taskId, 'done')
  const stored = await readSource(library, 'book1', 'c32')
  ok('discovery reasoning is visible in the process window and the scan is stamped once',
    done.process.thinking.discover.includes('先通读段落')
    && done.process.stages.discover.status === 'done'
    && done.process.stages.generate.status === 'done'
    && Array.isArray(stored?.definitionScans) && stored.definitionScans.length === 1
    && stored.definitionScans[0].added === 1, { process: done.process, scans: stored?.definitionScans })
}

/* --------------------------------------------------- done-report -- */
{
  const requests = []
  const harness = makeHarness({
    output: CARD_OUTPUT,
    llm: {
      async resolveModelInfo() {
        return { reasoning: { efforts: [{ id: 'high' }] } }
      },
      async *stream(request) {
        requests.push(request)
        const prompt = String(request.messages?.[0]?.content?.[0]?.text ?? '')
        // Discovery is not the subject of this case: return an unusable reply
        // so the main generation runs normally. The review turn gets prose.
        yield { type: 'text-delta', text: prompt.includes('【真实章节文本') ? '不是 JSON' : '复盘反馈：时间主要花在主生成。' }
        yield { type: 'finish', reason: { kind: 'completed' } }
      },
    },
  })
  const started = await startTask(harness, 'book1', 'c32')
  const done = await waitTask(harness, started.json.taskId, 'done')
  const before = requests.length
  harness.state.body = { action: 'review', taskId: done.id, question: '为什么慢？' }
  const reviewed = await call(harness, harness.noteRoute, 'POST', '/pdfdesk/note-task')
  ok('POST action:review answers with the model retrospective for a finished task',
    reviewed.statusCode === 200 && reviewed.json?.ok === true
    && String(reviewed.json?.text).includes('复盘反馈')
    && requests.length === before + 1, reviewed.json)
  const reviewRequest = requests.at(-1)
  ok('the retrospective request carries the question and the recorded high-effort model',
    JSON.stringify(reviewRequest.messages).includes('为什么慢？')
    && JSON.stringify(reviewRequest.messages).includes('复盘反馈') === false
    && reviewRequest.reasoningEffort === 'high', reviewRequest.reasoningEffort)
}

/* --------------------------------------------------- done-report -- */
const hashless = await readChapterNotebook(null, 'c07')
ok('the merge fixture still has two addressed cards', hashless.cards.length === 2, hashless.cards)

/* ------------------------------------------------------------ teardown -- */
resetNoteTasks()
await rm(libraryDir, { recursive: true, force: true })
console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
