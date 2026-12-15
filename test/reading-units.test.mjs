/**
 * Reading units for slide / handout chapters (2026-12-15).
 *
 * A non-textbook chapter has no `1.1` section number and almost no theorem
 * labels. This test freezes the cheap structural layer that keeps its note
 * page usable: headings like `18-1`, a contents page that must not steal the
 * anchor, point addresses covering every page group, and the OCR page mask.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { buildSourceRecord, parseChapterSource } from '../src/host/chapter-source.js'
import { buildNoteIndex, validateNoteCards } from '../src/host/note-cards.js'
import { noteTaskPrompt } from '../src/host/note-task.js'
import { projectNoteDocument } from '../src/host/note-projection.js'
import { applyReadingUnits, maskIncompletePages, READING_POINT_PAGES } from '../src/host/reading-units.js'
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

/** One page of OCR markdown. */
function page(n, body) {
  return `## 第 ${n} 页\n\n${body}`
}

/* --------------------------------------------- a c18-shaped slide chapter -- */
const pages = [
  page(1, '# 本章导览\n\n本章讨论导体与电介质。'),
  // The contents page names all three sections in 34 characters. If it were
  // allowed to open section 18.3 the real heading on p15 could not move it.
  page(2, '## 目录\n\n18-1 静电场中的导体\n\n18-2 静电场中的电介质\n\n18-3 电容 电容器'),
  ...Array.from({ length: 12 }, (_, i) => page(3 + i, i === 0
    ? '# 18-1 静电场中的导体\n\n导体的静电感应过程。'
    : `第 ${3 + i} 页：导体静电平衡的要点 ${i}。`)),
  ...Array.from({ length: 10 }, (_, i) => page(15 + i, i === 0
    ? '# 18-2 静电场中的电介质\n\n电介质的极化。'
    : `第 ${15 + i} 页：电介质极化的要点 ${i}。`)),
]
const SLIDE_TEXT = pages.join('\n\n')
const source = buildSourceRecord({
  book: 'book1', code: 'c18', text: SLIDE_TEXT, provider: 'ocr', quality: 'ok', pdf: null,
})
const byNumber = new Map(source.sections.map(section => [section.number, section]))
const sectionNumbers = source.sections.map(section => section.number).filter(number => number !== '')

ok('a slide chapter gets its dashed section numbers normalized into sections',
  sectionNumbers.includes('18.1') && sectionNumbers.includes('18.2')
  && byNumber.get('18.1').page === 3 && byNumber.get('18.1').title === '静电场中的导体'
  && byNumber.get('18.2').page === 15, source.sections)
ok('the contents page does not open a section early',
  !source.sections.some(section => section.page === 2 && section.number !== ''), source.sections)
ok('the existing unnumbered opener survives beside the discovered sections',
  source.sections.some(section => section.page === 1 && section.number === ''), source.sections)
ok('sections are ordered by page and cover the chapter',
  source.sections.every((section, index, list) => index === 0 || (Number(list[index - 1].page) || 1) <= (Number(section.page) || 1))
  && source.sections.some(section => section.page === 1), source.sections.map(section => [section.id, section.page]))

const pointRows = source.theorems.filter(theorem => theorem.kind === 'point')
ok('every reading unit gets point addresses for its page groups',
  pointRows.length >= 2 && pointRows.every(row => row.kind === 'point' && row.page > 0 && row.pageEnd >= row.page),
  pointRows.map(row => [row.id, row.page, row.pageEnd]))
ok('a twelve-page section gets one point for its whole window',
  pointRows.some(row => row.id === 'point-18.1-1' && row.page === 3 && row.pageEnd === 14)
  && pointRows.some(row => row.id === 'point-18.2-1' && row.page === 15 && row.pageEnd === 24),
  pointRows.map(row => [row.id, row.page, row.pageEnd]))
ok('the point group width is the exported constant',
  READING_POINT_PAGES === 12 && pointRows.filter(row => row.id.startsWith('point-18.1-'))
    .every(row => row.pageEnd - row.page + 1 <= READING_POINT_PAGES), READING_POINT_PAGES)

const index = buildNoteIndex(source)
ok('a point is a theorem-family address of note kind guide',
  index.byAddress.get('point-18.1-1')?.family === 'theorem'
  && index.byAddress.get('point-18.1-1')?.kind === 'guide'
  && index.byAddress.get('point-18.1-1')?.title === '要点 第 3–14 页', index.byAddress.get('point-18.1-1'))
const skeleton = projectNoteDocument(
  { format: 1, version: 1, cards: [], prune: [] },
  source,
  { view: 'full', skeleton: true },
)
ok('the note skeleton lists every reading unit and point group as a 待写 entry',
  skeleton.markdown.includes('§18.1 静电场中的导体')
  && skeleton.markdown.includes('> [!说明] 要点 第 3–14 页 · 第 3 页\n> 待写')
  && skeleton.markdown.includes('§18.2 静电场中的电介质'), skeleton.markdown.slice(0, 500))

/* ---------------------------------------------------- point card contract -- */
const pointCard = {
  address: 'point-18.1-1',
  blocks: [{ type: 'guide-card', fields: { name: '导体静电平衡' }, text: '- 静电感应\n- 静电平衡的条件' }],
}
const verdict = validateNoteCards([pointCard], source, { tolerateUnknown: true })
ok('a guide-card on a point address passes the normal note contract',
  verdict.ok === true && verdict.cards?.length === 1, verdict)
ok('a point address is listed by the prompt as a point, not a theorem',
  noteTaskPrompt({
    source, bookTitle: 'book1', chapterTitle: 'c18', scan: true,
    section: { id: 's-18.1', number: '18.1', title: '静电场中的导体', page: 3, pageEnd: 14 },
    sectionText: true, sectionMissing: null,
  }).prompt.includes('point-18.1-1 | point | 要点 第 3–14 页 | p.3'))
const prompt = noteTaskPrompt({
  source, bookTitle: 'book1', chapterTitle: 'c18', scan: true,
  section: { id: 's-18.1', number: '18.1', title: '静电场中的导体', page: 3, pageEnd: 14 },
  sectionText: true, sectionMissing: null,
}).prompt
ok('a section with point addresses gets the 要点-card instruction',
  prompt.includes('point-… 地址') && prompt.includes('每个 point 地址都必须写一张 guide-card')
  && prompt.includes('不要跳过任何 point 地址'), prompt.slice(0, 800))
ok('a chapter without points never gets the point instruction',
  !noteTaskPrompt({ source: buildSourceRecord({
    book: 'book1', code: 'c01', provider: 'text',
    text: ['## 第 1 页', '', '## 1.1 集合', '', '定理 1.1 对任意集合 A，A 包含于自身。'].join('\n'),
  }), bookTitle: '', chapterTitle: '', scan: false, section: null }).prompt.includes('point-… 地址'))

/* ---------------------------------------- normal textbook stays untouched -- */
const textbookText = [
  '## 第 1 页', '', '## 1.1 集合', '', '定理 1.1 对任意集合 A，A 包含于自身。',
  '## 第 2 页', '', '推论 1.2 空集是唯一的。',
].join('\n')
const textbook = buildSourceRecord({ book: 'book1', code: 'c01', text: textbookText, provider: 'text' })
ok('a textbook with ordinary section numbers gains no reading units or points',
  textbook.sections.length === 1 && textbook.sections[0].number === '1.1'
  && textbook.theorems.every(theorem => theorem.kind !== 'point'), textbook.sections)
ok('applyReadingUnits is a pure no-op for a normal textbook source',
  applyReadingUnits(parseChapterSource({ text: textbookText, provider: 'text' }), textbookText).theorems
    .every(theorem => theorem.kind !== 'point'))

/* ----------------------------------------------- fallback with no heading -- */
const plain = Array.from({ length: 24 }, (_, i) => page(i + 1, `第 ${i + 1} 页的一段连续文字。`)).join('\n\n')
const fallback = buildSourceRecord({ book: 'book1', code: 'c09', text: plain, provider: 'text' })
ok('a long chapter with no heading at all falls back to fixed-width reading units',
  fallback.sections.length === 2 && fallback.sections[0].title === '第 1–12 页'
  && fallback.sections[1].title === '第 13–24 页'
  && fallback.theorems.filter(theorem => theorem.kind === 'point').length === 2, fallback.sections)

/* ------------------------------------------------ mask an incomplete page -- */
const masked = maskIncompletePages('## 第 1 页\n\n好文本\n\n## 第 2 页\n\n' + 'x'.repeat(20000) + '\n\n## 第 3 页\n\n更多好文本', [2])
ok('maskIncompletePages replaces one flagged page body with a marker',
  masked.includes('（第 2 页 OCR 未完整识别，本页内容未提供）')
  && !masked.includes('x'.repeat(100)) && masked.includes('好文本') && masked.includes('更多好文本'), masked.slice(0, 300))
ok('maskIncompletePages leaves text untouched without flagged pages',
  maskIncompletePages('## 第 1 页\n\n保留', []) === '## 第 1 页\n\n保留')

/* --------------------------------------- the source store keeps the points -- */
const libraryDir = await mkdtemp(join(tmpdir(), 'pdfdesk-reading-units-'))
try {
  await writeSource(libraryDir, 'book1', 'c18', source)
  const back = await readSource(libraryDir, 'book1', 'c18')
  ok('the source store keeps point theorem rows after a round trip',
    back !== null && back.theorems.filter(theorem => theorem.kind === 'point').length === pointRows.length
    && back.sections.some(section => section.number === '18.1'), back?.theorems?.filter(theorem => theorem.kind === 'point').length)
} finally {
  await rm(libraryDir, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
