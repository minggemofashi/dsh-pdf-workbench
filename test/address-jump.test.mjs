/**
 * Address → original PDF page (2026-12-13).
 *
 *   node test/address-jump.test.mjs
 *
 * Plain Node. The source resolver, the cross-chapter lookup and the split's
 * "which pane" rule are pure, so they run without a browser. The last block
 * pins the one seam that cannot: the bridge's async path calls the existing
 * source cache and `goPage` rather than growing a third page state.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/address-jump
 */
import { readFileSync } from 'node:fs'

import {
  addressIdOf,
  addressMissingText,
  addressPageOf,
  findAddressPages,
  readCachedChapterSource,
} from '../src/client/features/reader/address.js'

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

// The split module reads `window.localStorage` only when a layout is asked
// for; the import itself is plain. A fake keeps that door available.
globalThis.window = {
  localStorage: {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  },
}
const { addressTargetPane, chapterPdfTabOf } = await import('../src/client/features/workspace/split.js')

/* ------------------------------------------------------------ fixtures -- */

const SOURCE = {
  sections: [
    { id: 's-1.1', number: '1.1', title: '集合', page: 1 },
    { id: 's-1.3', number: '1.3', title: '映射', page: 6 },
  ],
  theorems: [
    { id: 'thm-thm-1.2', kind: 'thm', number: '1.2', title: '并集', page: 3, pageEnd: 3 },
    { id: 'thm-def-1.4', kind: 'def', number: '1.4', title: '映射', page: 6, pageEnd: 8 },
  ],
  proofs: [
    { id: 'proof-thm-thm-1.2', theoremId: 'thm-thm-1.2', steps: [{ n: 1, page: 4 }] },
  ],
  figures: [{ id: 'fig-1', number: '1', title: '示意图', page: 7 }],
  tables: [{ id: 'tbl-1', number: '1', title: '对照表', page: 8 }],
}

const OTHER = {
  sections: [{ id: 's-2.1', number: '2.1', title: '环', page: 2 }],
  theorems: [{ id: 'thm-thm-2.2', kind: 'thm', number: '2.2', title: '理想', page: 5, pageEnd: 5 }],
}

/** One chapter layout record with two panes. */
function chapterOf(left, right, focus = 0) {
  return {
    layout: 'split',
    ratio: 0.5,
    focus,
    panes: [
      { tabs: left, active: 0 },
      { tabs: right, active: 0 },
    ],
  }
}

const BASE = { bookId: 'book', code: 'c01' }

/* ------------------------------------------------- address → page ------ */

ok('a theorem address resolves to its start page', addressPageOf(SOURCE, 'thm-thm-1.2') === 3,
  addressPageOf(SOURCE, 'thm-thm-1.2'))
ok('a section address resolves to its page', addressPageOf(SOURCE, 's-1.3') === 6,
  addressPageOf(SOURCE, 's-1.3'))
ok('a theorem keeps its start page, not its end page', addressPageOf(SOURCE, 'thm-def-1.4') === 6,
  addressPageOf(SOURCE, 'thm-def-1.4'))
ok('a #addr- link target names the same address', addressPageOf(SOURCE, '#addr-thm-thm-1.2') === 3,
  addressPageOf(SOURCE, '#addr-thm-thm-1.2'))
ok('a proof resolves to the theorem it belongs to', addressPageOf(SOURCE, 'proof-thm-thm-1.2') === 3,
  addressPageOf(SOURCE, 'proof-thm-thm-1.2'))
ok('a proof step resolves to the step page', addressPageOf(SOURCE, 'step-thm-thm-1.2-1') === 4,
  addressPageOf(SOURCE, 'step-thm-thm-1.2-1'))
ok('the Host’s abridged proof spelling is repaired once', addressPageOf(SOURCE, 'proof-thm-1.2') === 3,
  addressPageOf(SOURCE, 'proof-thm-1.2'))
ok('a figure id is a page too', addressPageOf(SOURCE, 'fig-1') === 7, addressPageOf(SOURCE, 'fig-1'))
ok('a table id is a page too', addressPageOf(SOURCE, 'tbl-1') === 8, addressPageOf(SOURCE, 'tbl-1'))
ok('an unknown address has no page', addressPageOf(SOURCE, 'thm-thm-9.9') === 0, addressPageOf(SOURCE, 'thm-thm-9.9'))
ok('a null source has no page', addressPageOf(null, 'thm-thm-1.2') === 0)
ok('a proof step without a page falls back to its theorem',
  addressPageOf({ theorems: [{ id: 'thm-x', kind: 'thm', page: 9 }], proofs: [{ id: 'proof-thm-x', theoremId: 'thm-x', steps: [{ n: 1 }] }] }, 'step-thm-x-1') === 9)
ok('addressIdOf leaves a bare id alone', addressIdOf('thm-thm-1.2') === 'thm-thm-1.2')
ok('a bare addr- prefix is not stripped', addressIdOf('addr-thm-1') === 'addr-thm-1')

/* ------------------------------------------------- cross chapter ------- */

const entries = [
  { bookId: 'book', code: 'c01', title: '第一章', source: SOURCE },
  { bookId: 'book', code: 'c02', title: '第二章', source: OTHER },
]
const foundOther = findAddressPages(entries, 'thm-thm-2.2')
ok('an address in another chapter is found there',
  foundOther.length === 1 && foundOther[0].code === 'c02' && foundOther[0].page === 5, foundOther)
ok('a unique hit keeps the chapter title',
  foundOther.length === 1 && foundOther[0].title === '第二章', foundOther)
ok('an address in both chapters is ambiguous, not first-wins',
  findAddressPages([...entries, { bookId: 'book', code: 'c03', source: SOURCE }], 's-1.1').length === 2,
  findAddressPages([...entries, { bookId: 'book', code: 'c03', source: SOURCE }], 's-1.1'))
ok('an address nowhere has no hit', findAddressPages(entries, 'thm-thm-9.9').length === 0)
ok('the same chapter listed twice is one hit',
  findAddressPages([entries[0], { ...entries[0] }], 's-1.1').length === 1,
  findAddressPages([entries[0], { ...entries[0] }], 's-1.1'))
ok('a null source in the list is skipped',
  findAddressPages([{ bookId: 'book', code: 'c04', source: null }, entries[1]], 'thm-thm-2.2').length === 1)

/* ------------------------------------------------- target pane -------- */

const reader = { kind: 'reader' }
const notebook = { kind: 'notebook' }
const foreign = { kind: 'reader', bookId: 'book', code: 'c02', title: '第二章' }
const leftPdf = chapterOf([reader, { kind: 'html', name: '习题.html' }], [notebook], 1)
const rightPdf = chapterOf([notebook], [reader], 0)
const noPdf = chapterOf([{ kind: 'html', name: '习题.html' }], [notebook], 0)
const foreignPdf = chapterOf([notebook], [foreign], 0)

ok('the left pane that already has the PDF wins over the sender',
  addressTargetPane(leftPdf, 1, BASE, BASE) === 0, addressTargetPane(leftPdf, 1, BASE, BASE))
ok('the right pane that already has the PDF wins over the sender',
  addressTargetPane(rightPdf, 0, BASE, BASE) === 1, addressTargetPane(rightPdf, 0, BASE, BASE))
ok('with no PDF, the sender pane gets the new tab (right)',
  addressTargetPane(noPdf, 1, BASE, BASE) === 1, addressTargetPane(noPdf, 1, BASE, BASE))
ok('with no PDF, the sender pane gets the new tab (left)',
  addressTargetPane(noPdf, 0, BASE, BASE) === 0, addressTargetPane(noPdf, 0, BASE, BASE))
ok('a PDF in the sender pane is preferred when both sides could hold one',
  addressTargetPane(chapterOf([reader], [reader], 1), 1, BASE, BASE) === 1)
ok('another chapter’s PDF is not this chapter’s PDF',
  addressTargetPane(foreignPdf, 1, BASE, BASE) === 1, addressTargetPane(foreignPdf, 1, BASE, BASE))
ok('a foreign chapter target picks the pane that holds its PDF',
  addressTargetPane(foreignPdf, 0, { bookId: 'book', code: 'c02' }, BASE) === 1,
  addressTargetPane(foreignPdf, 0, { bookId: 'book', code: 'c02' }, BASE))
ok('a translated tab is not the original PDF',
  addressTargetPane(chapterOf([{ kind: 'translated' }], [notebook], 0), 1, BASE, BASE) === 1)
ok('an inactive PDF tab still counts',
  chapterPdfTabOf(chapterOf([notebook, reader], [], 0), BASE, BASE)?.index === 1,
  chapterPdfTabOf(chapterOf([notebook, reader], [], 0), BASE, BASE))
ok('a malformed chapter has no PDF tab', chapterPdfTabOf(null, BASE, BASE) === null)

/* ------------------------------------------------- visible failure ---- */

const missing = addressMissingText('thm-thm-9.9')
ok('the missing-address line names the address', missing.includes('thm-thm-9.9'), missing)
ok('the missing-address line is Chinese and inline, not a locale key',
  missing.startsWith('没有找到'), missing)
ok('an empty address still has a sentence', addressMissingText('') === '没有找到这个地址对应的原文页码')

/* ----------------------------------------------------- source seam ---- */

const splitText = readFileSync(new URL('../src/client/features/workspace/split.js', import.meta.url), 'utf8')
const sideText = readFileSync(new URL('../src/client/features/reader/side.js', import.meta.url), 'utf8')
const paneText = readFileSync(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
const bridgeText = readFileSync(new URL('../src/client/features/workspace/address-bridge.js', import.meta.url), 'utf8')
ok('the split uses the existing address cache, not a new request',
  /readChapterSource\(props\.bookId, props\.code\)/u.test(splitText)
  && /readCachedChapterSource\(props\.bookId, props\.code\)/u.test(splitText),
  true)
ok('the split opens the PDF through the one layout action',
  /dispatchWorkspace\(\{ type: 'openTab', chapter: key, pane: targetPane, tab \}\)/u.test(splitText),
  true)
ok('the split page jump goes through the pane’s existing goPage',
  /goPage\(wanted\)/u.test(sideText) && /pane\.pageJump/u.test(sideText),
  true)
ok('the split calls goPage rather than writing a third page state',
  !/setChapterPage\(bookId, code, 'side', row\.page\)/u.test(splitText),
  true)
ok('the 100% column resolves the notebook click',
  /const openNoteAddress = useCallback\(\(address, kind, bookId, code\) =>/u.test(paneText)
  && /addressPageOf\(source, address\)/u.test(paneText),
  true)
const openAtPageAt = paneText.indexOf('const openAtPage = useCallback(')
const openAtPageEnd = paneText.indexOf('}, [key, openReader])', openAtPageAt)
const openAtPageBody = openAtPageAt < 0 || openAtPageEnd < 0 ? '' : paneText.slice(openAtPageAt, openAtPageEnd)
ok('the 100% page jump lights the reader tab without rewriting the layout',
  /type: 'openTab', chapter: key, pane: targetPane, tab: \{ kind: 'reader' \}/u.test(openAtPageBody)
  && !openAtPageBody.includes('setLayout'), openAtPageBody)
ok('the bridge page is still the only message source',
  /readOpenAddress/u.test(bridgeText) && /isBridgeAddress/u.test(splitText),
  true)

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
