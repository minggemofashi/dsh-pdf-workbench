/**
 * P1 (2026-12-15): the c17 §1 numbered run-in definition reaches the note
 * address index.
 *
 *   node test/chapter-source-concept-defs.test.mjs
 *
 * `test/chapter-source.test.mjs` freezes the parser row (`def-s1-n1`). This
 * file follows that row through the note chain the user saw broken: the
 * read-only note index (`buildNoteIndex`), the section window
 * (`noteSectionRange` / `noteSectionAddresses`) and the generation prompt's
 * address lines (`noteTaskPrompt`). The source store round-trip proves the
 * existing `source` schema carries it without a new field. Pure Node: no
 * library path, no model, no network; the store runs in `os.tmpdir()`.
 *
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chapter-source-concept-defs
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { buildSourceRecord } from '../src/host/chapter-source.js'
import { buildNoteIndex, noteCardTitle } from '../src/host/note-cards.js'
import { projectNoteMarkdown } from '../src/host/note-projection.js'
import { noteSectionAddresses, noteSectionRange, noteTaskPrompt } from '../src/host/note-task.js'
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

/** Two JSON values are equal. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

// Shrunk from 卓里奇《数学分析》第二卷 c17 §1 (p1) OCR. The definition is a
// numbered run-in heading (`1. 含参变量的积分的概念. …`), not `定义 N`; the
// next page opens with a dotted page number and the running chapter line before
// the `### 2.` heading that ends the statement.
const C17_CONCEPT = [
  '## 第 1 页',
  '',
  '# 第十七章 含参变量的积分',
  '',
  '## § 1. 含参变量的常义积分',
  '',
  '1. 含参变量的积分的概念. 含参变量的积分是形如',
  '$$F(t) = \\int_{E_t} f(x, t) \\, dx \\tag{1}$$',
  '的积分，其中 $t$ 是参变量.',
  '',
  '如果积分 (1) 对于每个 $t \\in T$ 都是常义积分，就称 $F$ 为含参变量的常义积分.',
  '',
  '## 第 2 页',
  '',
  '· 336 ·',
  '',
  '第十七章 含参变量的积分',
  '',
  '### 2. 含参变量的积分的连续性',
  '',
  '命题 1. 设 $f$ 在矩形 $P$ 上连续，则 $F$ 在 $[c, d]$ 上连续.',
  '',
  '证明 由一致连续性推出.',
  '',
  '□',
  '',
  '## 第 3 页',
  '',
  '第十七章 含参变量的积分',
  '',
  '命题 2. 设 $f$ 在矩形 $P$ 上连续，则 $F$ 在 $[c, d]$ 上可积.',
].join('\n')

const source = buildSourceRecord({ book: '卓里奇数分二', code: 'c17', text: C17_CONCEPT, provider: 'ocr' })
const index = buildNoteIndex(source)
const entry = index.byAddress.get('def-s1-n1')

same('the note index carries the concept definition as a definition on page 1',
  entry === undefined ? null : [entry.family, entry.kind, entry.title, entry.page],
  ['theorem', 'definition', '定义 含参变量的积分', 1])
ok('the definition is indexed before the first theorem of the section',
  [...index.byAddress.keys()].indexOf('def-s1-n1') >= 0
  && [...index.byAddress.keys()].indexOf('def-s1-n1') < [...index.byAddress.keys()].indexOf('thm-thm-1'),
  [...index.byAddress.keys()])

const section = index.sections.find(item => item.id === 's-1')
const range = noteSectionRange(source.sections, section, source.quality.pageCount)
same('§1 owns page 1 through the chapter end in this shrunk chapter', range, { page: 1, pageEnd: 3 })
const addresses = noteSectionAddresses(source, section, range)
ok('the section address set includes the concept definition', addresses.has('def-s1-n1'), [...addresses])
ok('the section address set still includes the following theorem and proof',
  addresses.has('thm-thm-1') && addresses.has('proof-thm-thm-1'), [...addresses])
ok('a window that starts after page 1 does not receive the definition (its start page is 1)',
  noteSectionAddresses(source, section, { page: 2, pageEnd: 3 }).has('def-s1-n1') === false,
  [...noteSectionAddresses(source, section, { page: 2, pageEnd: 3 })])

const LINE = 'def-s1-n1 | definition | 定义 含参变量的积分 | p.1'
const whole = noteTaskPrompt({ source, bookTitle: '卓里奇数分二', chapterTitle: 'c17', scan: true })
ok('the chapter address index lists the definition for the model', whole.prompt.includes(LINE), whole.prompt.split('\n').filter(line => line.includes('def-s1-n1')))
const scoped = noteTaskPrompt({
  source,
  bookTitle: '卓里奇数分二',
  chapterTitle: 'c17',
  scan: true,
  section: { ...section, ...range },
  sectionText: true,
})
ok('the §1 address index lists the definition for the model', scoped.prompt.includes(LINE), scoped.prompt.split('\n').filter(line => line.includes('def-s1-n1')))
ok('the §1 prompt scopes the run to §1\'s pages',
  scoped.prompt.includes('只生成 §1 含参变量的常义积分（第 1–3 页）的笔记卡片'), scoped.prompt.split('\n').filter(line => line.includes('只生成')))
same('the Host-owned title of the address is 定义 含参变量的积分',
  noteCardTitle(source, 'def-s1-n1'), '定义 含参变量的积分')

// The card the model writes at that address projects as the definition callout
// the user expected to see, not as a 待写 row or an unknown-address card.
const notebook = {
  format: 1,
  version: 1,
  book: '卓里奇数分二',
  code: 'c17',
  updatedAt: 1,
  cards: [{
    id: 'card-def-s1-n1',
    address: 'def-s1-n1',
    kind: 'definition',
    blocks: [{
      id: 'blk-1',
      type: 'guide-card',
      fields: { name: '含参积分' },
      text: '含参变量的积分是形如 $F(t)=\\int_{E_t} f(x,t)\\,dx$ 的积分.',
    }],
    hidden: false,
    deletedAt: null,
  }],
}
const markdown = projectNoteMarkdown(notebook, source, { view: 'full' })
ok('a card at the new address projects as a definition callout on page 1',
  markdown.includes('> [!定义] 定义 含参变量的积分 含参积分 · 第 1 页'), markdown.slice(0, 260))

// The source store keeps exactly the agreed fields; a new definition must
// survive its sanitizer and read back as the same index entry (no schema change).
const root = await mkdtemp(join(tmpdir(), 'pdfdesk-concept-def-'))
const library = { libraryDir: join(root, 'library') }
await writeSource(library, '卓里奇数分二', 'c17', source)
const back = await readSource(library, '卓里奇数分二', 'c17')
same('the definition row survives the source store unchanged',
  back === null ? null : back.theorems.find(theorem => theorem.id === 'def-s1-n1'),
  source.theorems[0])
const reindexed = back === null ? null : buildNoteIndex(back).byAddress.get('def-s1-n1')
same('the stored record still indexes the definition',
  reindexed === undefined || reindexed === null ? null : [reindexed.kind, reindexed.title, reindexed.page],
  ['definition', '定义 含参变量的积分', 1])
await rm(root, { recursive: true, force: true })

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) {
  console.log(`CHAPTER-SOURCE CONCEPT-DEFS FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter-source concept-defs ok')
