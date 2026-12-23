/**
 * T-20261218-37: 我的感悟 — notebook top-level reflections, end to end.
 *
 *   node test/reflection-notes.test.mjs
 *
 * The approved model is `notebook.reflections[]`: each record has its own
 * `ref-…` id, an anchor card address, before/after position, Markdown and
 * createdAt/updatedAt/deletedAt. A reflection never takes a card address and
 * never touches the notebook's AI blocks; deleting it is a tombstone that the
 * `full` view shows as 已剪枝 and `polished` hides. The projection places it
 * beside its anchor card (before the first callout / after the last), and an
 * anchor that renders nothing in the view falls back to the end of the same
 * section. The rendered page carries seams, the top-bar entry, edit/delete/
 * restore controls and print rules dropping those controls.
 *
 * Plain Node, a temp library, no network, nothing written to the repository.
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/reflection-notes
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveConfig } from '../src/host/config.js'
import { createHandler } from '../src/host/routes.js'
import { deleteReflection, emptyNotebook, normalizeNotebook, saveReflection } from '../src/host/stores/notebook.js'
import { projectNoteDocument } from '../src/host/note-projection.js'
import { renderMarkdownFragment, renderMarkdownHtml } from '../src/host/html-render.js'
import { NOTE_READER_CSS, NOTE_READER_SCRIPT, noteHostMenuHtml } from '../src/host/note-reader.js'
import { NOTE_READER_THEME_CSS } from '../src/host/note-reader-theme.js'
import { readReflectionMessage, registerAddressFrame, resetAddressFrames } from '../src/client/features/workspace/address-bridge.js'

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

/* ------------------------------------------------------------ store -- */

const NOW = 1_766_000_000_000
const empty = emptyNotebook('b', 'c')
same('emptyNotebook carries reflections: []', empty.reflections, [])
same('the old notebook reads back with empty reflections',
  normalizeNotebook({ format: 1, version: 1, book: 'b', code: 'c', cards: [], prune: [] }).reflections, [])
same('the old notebook keeps its cards and prune',
  normalizeNotebook({
    format: 1, version: 1, book: 'b', code: 'c', cards: [], prune: [],
  }).updatedAt, 0)

const withBad = normalizeNotebook({
  format: 1, version: 1, book: 'b', code: 'c', cards: [], prune: [],
  reflections: [
    null,
    { id: 'bad', anchor: 's-1', position: 'after', markdown: 'x' },
    { id: 'ref-ok', anchor: 's-1', position: 'after', markdown: ' 好 ', createdAt: 1, updatedAt: 2, deletedAt: null },
    { id: 'ref-ok', anchor: 's-2', position: 'after', markdown: '重复' },
    { id: 'ref-pos', anchor: 's-1', position: 'middle', markdown: 'x' },
    { id: 'ref-empty', anchor: 's-1', position: 'after', markdown: '  ' },
    { id: 'ref-long', anchor: 's-1', position: 'after', markdown: 'x'.repeat(20001) },
    { id: 'ref-no-anchor', anchor: '', position: 'after', markdown: 'x' },
  ],
})
same('malformed reflections are dropped whole and valid ones kept',
  withBad.reflections.length, 1)
same('the kept reflection is normalized', withBad.reflections[0], {
  id: 'ref-ok', anchor: 's-1', position: 'after', markdown: '好',
  createdAt: 1, updatedAt: 2, deletedAt: null,
})

const seed = {
  ...empty,
  cards: [{ id: 'card-1', address: 's-1', kind: 'guide', blocks: [{ id: 'blk-1', type: 'guide-gap', text: 'AI 内容' }] }],
  prune: [{ id: 'pr-1' }],
}
const created = saveReflection(seed, { anchor: 's-1', position: 'after', markdown: '  我的第一句  ' }, NOW)
ok('saveReflection creates a new notebook object and leaves the old one alone',
  created !== seed && seed.reflections.length === 0 && created.reflections.length === 1)
const first = created.reflections[0]
ok('the new reflection gets an independent ref- id, trims markdown and stamps times',
  /^ref-[A-Za-z0-9_-]{1,64}$/u.test(first.id)
  && first.anchor === 's-1' && first.position === 'after'
  && first.markdown === '我的第一句' && first.createdAt === NOW && first.updatedAt === NOW && first.deletedAt === null,
  first)
same('saveReflection leaves AI cards untouched', created.cards, seed.cards)
same('saveReflection leaves prune untouched', created.prune, seed.prune)
same('saveReflection stamps the notebook updatedAt', created.updatedAt, NOW)

const updated = saveReflection(created, {
  id: first.id, anchor: 's-9', position: 'before', markdown: '改过的一句',
}, NOW + 1000)
const edited = updated.reflections[0]
ok('editing an existing reflection keeps its id, anchor, position and createdAt',
  edited.id === first.id && edited.anchor === 's-1' && edited.position === 'after'
  && edited.createdAt === NOW && edited.updatedAt === NOW + 1000 && edited.markdown === '改过的一句'
  && updated.reflections.length === 1, edited)

const refused = [
  saveReflection(created, { anchor: '', position: 'after', markdown: 'x' }, NOW),
  saveReflection(created, { anchor: 's-1', position: 'side', markdown: 'x' }, NOW),
  saveReflection(created, { anchor: 's-1', position: 'after', markdown: '   ' }, NOW),
  saveReflection(created, { anchor: 's-1', position: 'after', markdown: 'x'.repeat(20001) }, NOW),
]
ok('an invalid reflection write is refused by returning the same notebook',
  refused.every(item => item === created))

const tombstoned = deleteReflection(updated, first.id, NOW + 2000)
ok('deleting a reflection writes a tombstone and keeps the record',
  tombstoned.reflections.length === 1 && tombstoned.reflections[0].id === first.id
  && tombstoned.reflections[0].deletedAt === NOW + 2000 && tombstoned.reflections[0].updatedAt === NOW + 2000
  && tombstoned.reflections[0].markdown === '改过的一句')
ok('a second delete is a no-op on the same notebook', deleteReflection(tombstoned, first.id, NOW + 3000) === tombstoned)
ok('deleting an unknown reflection is a no-op', deleteReflection(updated, 'ref-nope', NOW + 3000) === updated)
same('the tombstone leaves AI cards untouched', tombstoned.cards, seed.cards)

const restored = saveReflection(tombstoned, {
  id: first.id, anchor: first.anchor, position: first.position, markdown: '恢复后的内容',
}, NOW + 4000)
ok('a save with the tombstoned id restores it, clears deletedAt and keeps createdAt',
  restored.reflections[0].deletedAt === null && restored.reflections[0].createdAt === NOW
  && restored.reflections[0].markdown === '恢复后的内容' && restored.reflections[0].updatedAt === NOW + 4000,
  restored.reflections[0])

let many = seed
for (let index = 0; index < 205; index += 1) {
  many = saveReflection(many, { anchor: 's-1', position: 'after', markdown: `第 ${index} 条` }, NOW + index)
}
const capped = normalizeNotebook(many)
ok('normalizeNotebook caps reflections at 200 and keeps the first ones',
  capped.reflections.length === 200 && capped.reflections[0].markdown === '第 0 条'
  && capped.reflections[199].markdown === '第 199 条')

/* ------------------------------------------------------- projection -- */

const SOURCE = {
  format: 1, version: 1, book: '数学分析', code: 'c01', provider: 'text', updatedAt: 1,
  sections: [
    { id: 's-1', number: '1', title: '集合', page: 1, order: 0 },
    { id: 's-2', number: '2', title: '极限', page: 5, order: 1 },
  ],
  theorems: [
    { id: 'thm-ex-1.1', kind: 'ex', number: '1.1', title: '例子', page: 2, pageEnd: 2, statement: '例子原文', proofId: '' },
    { id: 'thm-thm-2.1', kind: 'thm', number: '2.1', title: '基本定理', page: 5, pageEnd: 5, statement: '定理原文', proofId: '' },
  ],
  proofs: [], figures: [], tables: [],
}
function card(address, body, extra = {}) {
  return {
    id: `card-${address}`, address, kind: 'guide', hidden: false, deletedAt: null,
    blocks: [{ id: `blk-${address}`, type: 'guide-gap', text: body }],
    ...extra,
  }
}
function reflection(id, anchor, position, markdown, deletedAt = null) {
  return { id, anchor, position, markdown, createdAt: 1, updatedAt: 1, deletedAt }
}
const NB = {
  format: 1, version: 1, book: '数学分析', code: 'c01', updatedAt: 1,
  cards: [
    card('s-1', '节一缺口'),
    card('thm-ex-1.1', '例一缺口'),
    card('thm-thm-2.1', '定理缺口'),
    card('s-2', '节二缺口', { hidden: true }),
  ],
  prune: [],
  reflections: [
    reflection('ref-a', 'thm-ex-1.1', 'after', '例子之后的感悟'),
    reflection('ref-b', 'thm-thm-2.1', 'before', '定理之前的感悟'),
    reflection('ref-c', 's-2', 'after', '隐藏卡降级'),
    reflection('ref-d', 'tbl-none', 'after', '失效锚点'),
    reflection('ref-e', 'thm-ex-1.1', 'after', '同点第二条'),
    reflection('ref-del', 'thm-ex-1.1', 'after', '已删的感悟', 9),
  ],
}
const full = projectNoteDocument(NB, SOURCE, { view: 'full', skeleton: true })
const polished = projectNoteDocument(NB, SOURCE, { view: 'polished', skeleton: true })
const at = needle => full.markdown.indexOf(needle)

ok('a reflection after its anchor card prints after that card and before the next one',
  at('例一缺口') < at('例子之后的感悟') && at('例子之后的感悟') < at('定理 2.1 基本定理'),
  { example: at('例一缺口'), reflection: at('例子之后的感悟'), theorem: at('定理 2.1 基本定理') })
ok('a reflection before its anchor card prints before that card',
  at('定理之前的感悟') < at('定理 2.1 基本定理') && at('例子之后的感悟') < at('定理之前的感悟'))
ok('two reflections at the same anchor and position keep their stored order',
  at('例子之后的感悟') < at('同点第二条') && at('同点第二条') < at('定理之前的感悟'))
ok('the fixed title 我的感悟 heads every reflection',
  (full.markdown.match(/> \[!感悟\] 我的感悟/gu) ?? []).length === 6)
ok('full shows a tombstoned reflection marked 已剪枝',
  full.markdown.includes('> [!感悟] 我的感悟 · 已剪枝\n> 已删的感悟'))
ok('polished hides tombstones and the hidden card itself but keeps its reflection fallback',
  !polished.markdown.includes('已删的感悟') && !polished.markdown.includes('节二缺口')
  && polished.markdown.includes('隐藏卡降级'))
ok('a reflection anchored to a card hidden in polished falls back to the end of the same section',
  polished.markdown.includes('隐藏卡降级')
  && polished.markdown.indexOf('隐藏卡降级') > polished.markdown.indexOf('定理缺口')
  && polished.markdown.indexOf('隐藏卡降级') > polished.markdown.indexOf('同点第二条')
  && polished.markdown.indexOf('隐藏卡降级') < polished.markdown.indexOf('失效锚点'),
  polished.markdown)
ok('an anchor that names no rendered card falls back to the end of its source section',
  polished.markdown.indexOf('失效锚点') > polished.markdown.indexOf('定理缺口')
  && polished.markdown.indexOf('失效锚点') > polished.markdown.indexOf('隐藏卡降级'))
ok('reflections are not printed as an extra chapter-end section of their own',
  !full.markdown.includes('## 我的感悟'))

const expectedRefOrder = NB.reflections
  .filter(item => full.markdown.includes(item.markdown))
  .sort((left, right) => full.markdown.indexOf(left.markdown) - full.markdown.indexOf(right.markdown))
  .map(item => item.id)
const actualRefOrder = full.callouts.filter(item => item.reflection).map(item => item.reflection.id)
same('callout descriptors follow the final document order including the moved reflections',
  actualRefOrder, expectedRefOrder)
const allDescriptorIds = full.callouts.filter(item => item.reflection).map(item => item.reflection.id)
same('every visible reflection owns exactly one descriptor in the full view',
  allDescriptorIds.slice().sort(), ['ref-a', 'ref-b', 'ref-c', 'ref-d', 'ref-del', 'ref-e'])
ok('each reflection descriptor carries its own id/anchor/position and never a card address',
  full.callouts.filter(item => item.reflection).every(item => item.address === '' && item.anchorId === false
    && item.reflection.id.startsWith('ref-') && item.reflection.anchor !== ''
    && (item.reflection.position === 'before' || item.reflection.position === 'after')))

const noRefs = projectNoteDocument({ ...NB, reflections: [] }, SOURCE, { view: 'full', skeleton: true })
ok('without reflections the projection has no reflection text or descriptor',
  !noRefs.markdown.includes('我的感悟') && noRefs.callouts.every(item => !item.reflection))

const onlyReflection = projectNoteDocument({
  format: 1, version: 1, book: '数学分析', code: 'c01', cards: [], prune: [],
  reflections: [reflection('ref-only', 'thm-ex-1.1', 'before', '只有感悟')],
}, SOURCE, { view: 'full', skeleton: true })
ok('a reflections-only notebook keeps the skeleton and prints the reflection beside its anchor',
  onlyReflection.markdown.includes('只有感悟')
  && onlyReflection.markdown.includes('## §1 集合')
  && onlyReflection.markdown.indexOf('只有感悟') < onlyReflection.markdown.indexOf('例 1.1 例子'))

/* --------------------------------------------------------- render -- */

const html = await renderMarkdownHtml(full.markdown, {
  title: 'test', callouts: full.callouts, tocEntries: full.toc, sections: full.sections,
  note: true, bridge: true,
  noteReader: { cover: full.cover, toc: full.toc, sections: full.sections, view: 'full' },
})
ok('the rendered page carries each visible reflection with its own attributes',
  html.includes('data-pdfdesk-reflection="ref-a"')
  && html.includes('data-pdfdesk-reflection-anchor="thm-ex-1.1"')
  && html.includes('data-pdfdesk-reflection-position="after"'))
ok('the reflection card uses the fixed title 我的感悟',
  /class="pdfdesk-co-title">我的感悟</u.test(html) || html.includes('<p class="pdfdesk-co-title">我的感悟</p>'))
ok('a live reflection offers 编辑 / 删除 while a tombstone offers only 恢复',
  html.includes('data-pdfdesk-reflection-op="edit"') && html.includes('data-pdfdesk-reflection-op="delete"')
  && html.includes('data-pdfdesk-reflection-op="restore"'))
ok('the tombstone is marked and carries no edit/delete action for ref-del',
  html.includes('pdfdesk-reflection pdfdesk-reflection--deleted" data-pdfdesk-reflection="ref-del"')
  && !/data-pdfdesk-reflection-op="(?:edit|delete)" data-pdfdesk-reflection-id="ref-del"/u.test(html))
ok('the source editor text is in the hidden textarea, escaped',
  html.includes('<textarea class="pdfdesk-reflection-source" hidden aria-hidden="true" tabindex="-1">例子之后的感悟</textarea>'))
ok('the page carries before seams for anchor cards and an after seam at the section foot',
  /class="pdfdesk-reflection-add" data-pdfdesk-reflection-add="before" data-pdfdesk-reflection-anchor="thm-ex-1.1"/u.test(html)
  && /class="pdfdesk-reflection-add" data-pdfdesk-reflection-add="after" data-pdfdesk-reflection-anchor="[^"]+"/u.test(html))
ok('a seam is a thin dashed line with a centered +, not a text pill button',
  html.includes('<span class="pdfdesk-reflection-plus" aria-hidden="true">+</span></button>')
  && !html.includes('>＋ 我的感悟</button>')
  && html.includes('.pdfdesk-doc .pdfdesk-reflection-add::before {')
  && html.includes('border-top: 1px dashed color-mix(in srgb, currentColor 45%, transparent);')
  && html.includes('.pdfdesk-doc .pdfdesk-reflection-plus')
  && NOTE_READER_CSS.includes('.pdfdesk-has-reader .pdfdesk-reflection-plus')
  && NOTE_READER_CSS.includes('border-top: 1px dashed color-mix(in srgb, currentColor 45%, transparent);'))
ok('the top bar has one 我的感悟 toggle that starts in the off state',
  html.includes('data-reader-action="reflection-add-mode" aria-pressed="false"')
  && html.includes('>我的感悟</button>') && html.includes('data-reflection-add="off"')
  && !html.includes('reflection-new'))
ok('the seams stay hidden until the top-bar toggle turns add mode on',
  NOTE_READER_CSS.includes('.pdfdesk-has-reader .pdfdesk-reading-section .pdfdesk-reflection-seam { display: none; }')
  && NOTE_READER_CSS.includes('.pdfdesk-has-reader .pdfdesk-reader[data-reflection-add="on"] .pdfdesk-reflection-seam { display: block; }')
  && NOTE_READER_CSS.includes('button.pdfdesk-reader-reflection[aria-pressed="true"]')
  && NOTE_READER_SCRIPT.includes("setAttribute('data-reflection-add', on === true ? 'on' : 'off')")
  && NOTE_READER_SCRIPT.includes("name === 'reflection-add-mode'")
  && NOTE_READER_SCRIPT.includes('setReflectionAddMode(root.getAttribute'))
ok('a seam explains itself on hover and carries no visible text beyond +',
  html.includes('data-tip="在这张卡片上方写一条我的感悟"')
  && html.includes('aria-label="在这张卡片上方写一条我的感悟"')
  && html.includes('data-tip="在本节末尾写一条我的感悟"')
  && !html.includes('＋ 我的感悟'))
ok('the editor overlay and save/delete controls live in the page script',
  NOTE_READER_SCRIPT.includes('data-reflection-editor')
  && NOTE_READER_SCRIPT.includes('data-reflection-save')
  && NOTE_READER_SCRIPT.includes('data-reflection-delete')
  && NOTE_READER_SCRIPT.includes('data-pdfdesk-reflection-add')
  && NOTE_READER_SCRIPT.includes('data-pdfdesk-reflection-op')
  && NOTE_READER_SCRIPT.includes("type: 'pdfdesk:reflection'"))
ok('the page script validates empty markdown and sends the anchor/position/op',
  NOTE_READER_SCRIPT.includes('先写一点内容，再保存')
  && NOTE_READER_SCRIPT.includes("op: 'save'")
  && NOTE_READER_SCRIPT.includes("op: 'delete'"))
ok('the saved-page CSS hides seams/actions/editor in print',
  /@media print \{[\s\S]*?\.pdfdesk-reflection-editor \{ display: none !important; \}/u.test(NOTE_READER_CSS)
  && /@media print \{[\s\S]*?\.pdfdesk-reflection-seam/u.test(NOTE_READER_CSS))
ok('the editor overlay CSS is standalone (the overlay is appended to body, outside .pdfdesk-has-reader)',
  NOTE_READER_CSS.includes('.pdfdesk-reflection-input { display: block; box-sizing: border-box; width: 100%; min-height: 200px;')
  && !NOTE_READER_CSS.includes('.pdfdesk-has-reader .pdfdesk-reflection-input')
  && !NOTE_READER_CSS.includes('.pdfdesk-has-reader .pdfdesk-reflection-editor'))
ok('a hidden control inside the editor stays hidden (the button display rule cannot override [hidden])',
  NOTE_READER_CSS.includes('.pdfdesk-reflection-editor [hidden] { display: none !important; }'))
ok('the editor inherits the note page theme tokens (mounted in the reading root and styled with --note-* / --type-*)',
  NOTE_READER_SCRIPT.includes('root.appendChild(overlay)')
  && !NOTE_READER_SCRIPT.includes('document.body.appendChild(overlay)')
  && NOTE_READER_CSS.includes('.pdfdesk-reflection-editor-card { box-sizing: border-box; width: min(560px, 100%);')
  && NOTE_READER_CSS.includes('background: var(--note-co-bg); color: var(--note-text); box-shadow:')
  && NOTE_READER_CSS.includes('.pdfdesk-reflection-editor-head strong::before { content: "悟";')
  && NOTE_READER_CSS.includes('button[data-reflection-save] { border-color: var(--note-heading); background: var(--note-heading); color: var(--note-bg);'))
ok('the base document print CSS also hides seams, action rows and the overlay',
  /@media print \{[\s\S]*?\.pdfdesk-doc \.pdfdesk-reflection-seam \{ display: none !important; \}/u.test(html)
  && /@media print \{[\s\S]*?\.pdfdesk-doc \.pdfdesk-reflection-actions \{ display: none !important; \}/u.test(html)
  && /@media print \{[\s\S]*?\.pdfdesk-reflection-editor \{ display: none !important; \}/u.test(html))

/* ------------------------------------------ 悟 badge and line structure -- */
ok('a reflection card gets its own 「悟」 type badge in both reading themes',
  NOTE_READER_THEME_CSS.includes('.pdfdesk-co--reflection > .pdfdesk-co-title::before')
  && NOTE_READER_THEME_CSS.includes('content: "悟"')
  && html.includes('content: "悟"'))
ok('the reflection badge reuses the note accent, without a new hard-coded colour',
  /\.pdfdesk-co--reflection > \.pdfdesk-co-title::before \{[\s\S]{0,220}var\(--note-link\)/u.test(NOTE_READER_THEME_CSS)
  && !/\.pdfdesk-co--reflection > \.pdfdesk-co-title::before \{[\s\S]{0,220}#[0-9a-f]{3,8}/iu.test(NOTE_READER_THEME_CSS))
ok('reflection paragraphs have clearer spacing than ordinary card paragraphs',
  NOTE_READER_THEME_CSS.includes('.pdfdesk-co--reflection > p:not(.pdfdesk-co-title) + p:not(.pdfdesk-co-title)')
  && NOTE_READER_THEME_CSS.includes('margin-top: 16px'))

const lineReflection = '对于$σ$代数的验证关键就在于对定义认识清晰，\n1、全集在里面\n2、补集在里面\n3、可数并在里面\n\n第二段\n下一行'
const lineSource = {
  ...SOURCE,
  theorems: [{ id: 'thm-ex-1.1', kind: 'ex', number: '1.1', title: '例子', page: 2, pageEnd: 2, statement: '例子原文', proofId: '' }],
}
const lineNb = {
  ...NB,
  cards: [card('thm-ex-1.1', '例一缺口')],
  reflections: [reflection('ref-lines', 'thm-ex-1.1', 'after', lineReflection)],
}
const lineProj = projectNoteDocument(lineNb, lineSource, { view: 'full', skeleton: true })
const lineHtml = await renderMarkdownHtml(lineProj.markdown, {
  title: 't', callouts: lineProj.callouts, tocEntries: lineProj.toc, sections: lineProj.sections,
  note: true, bridge: true,
  noteReader: { cover: lineProj.cover, toc: lineProj.toc, sections: lineProj.sections, view: 'full' },
})
ok('a reflection keeps a single newline as a visible line break and a blank line as a paragraph',
  lineProj.markdown.includes('第二段  \n') && lineHtml.includes('第二段<br>\n下一行'))
ok('1、2、3、 items become their own paragraphs instead of one run-on paragraph',
  lineProj.markdown.includes('>\n> 1、全集在里面\n>\n> 2、补集在里面')
  && lineHtml.includes('<p>1、全集在里面</p>') && lineHtml.includes('<p>2、补集在里面</p>')
  && lineHtml.includes('<p>3、可数并在里面</p>'))
ok('the stored reflection Markdown is not rewritten by the display normalization',
  lineNb.reflections[0].markdown === lineReflection
  && lineHtml.includes(lineReflection))
const plainLine = await renderMarkdownFragment('甲\n乙')
ok('single newlines outside reflections keep the ordinary Markdown soft break',
  !plainLine.body.includes('<br>') && plainLine.body.includes('甲\n乙'))
ok('the editor tells the reader the line/paragraph rules',
  NOTE_READER_SCRIPT.includes('单换行保留换行，空行分段；1、2、3、逐项分段'))

const printHtml = await renderMarkdownHtml(full.markdown, {
  title: 'test', callouts: full.callouts, tocEntries: full.toc, sections: full.sections,
  note: true, bridge: false,
  noteReader: { cover: full.cover, toc: full.toc, sections: full.sections, view: 'full' },
})
const printMarkup = printHtml.replace(/<script[\s\S]*?<\/script>/gu, '')
ok('a page rendered without the bridge shows the reflection text but no seams/edit controls',
  printMarkup.includes('例子之后的感悟') && !printMarkup.includes('data-pdfdesk-reflection-add=')
  && !printMarkup.includes('data-pdfdesk-reflection-op='),
  {
    text: printMarkup.includes('例子之后的感悟'),
    add: printMarkup.includes('data-pdfdesk-reflection-add='),
    op: printMarkup.includes('data-pdfdesk-reflection-op='),
  })

/* --------------------------------------------------------- bridge -- */

resetAddressFrames()
const frameWin = { postMessage() {} }
const offFrame = registerAddressFrame(frameWin, { kind: 'note', bookId: 'b', code: 'c' })
const msg = data => readReflectionMessage({ source: frameWin, data })
same('a new-reflection save passes the gate with trimmed markdown',
  msg({ type: 'pdfdesk:reflection', op: 'save', anchor: 's-1', position: 'after', markdown: '  内容  ' }),
  { op: 'save', id: '', anchor: 's-1', position: 'after', markdown: '内容' })
same('an edit save carries its ref- id',
  msg({ type: 'pdfdesk:reflection', op: 'save', id: 'ref-a', anchor: 's-1', position: 'before', markdown: '改' })?.id, 'ref-a')
same('a delete only needs its ref- id',
  msg({ type: 'pdfdesk:reflection', op: 'delete', id: 'ref-a' })?.op, 'delete')
ok('bad reflection messages are refused',
  msg({ type: 'pdfdesk:reflection', op: 'save', anchor: '', position: 'after', markdown: 'x' }) === null
  && msg({ type: 'pdfdesk:reflection', op: 'save', anchor: 's-1', position: 'middle', markdown: 'x' }) === null
  && msg({ type: 'pdfdesk:reflection', op: 'save', anchor: 's-1', position: 'after', markdown: '  ' }) === null
  && msg({ type: 'pdfdesk:reflection', op: 'save', anchor: 's-1', position: 'after', markdown: 'x'.repeat(20001) }) === null
  && msg({ type: 'pdfdesk:reflection', op: 'delete', id: '' }) === null
  && msg({ type: 'pdfdesk:reflection', op: 'save', id: 'bad', anchor: 's-1', position: 'after', markdown: 'x' }) === null
  && msg({ type: 'pdfdesk:reflection', op: 'remove', id: 'ref-a' }) === null
  && msg({ type: 'pdfdesk:other', op: 'save', anchor: 's-1', position: 'after', markdown: 'x' }) === null)
ok('a message from an unregistered window is refused',
  readReflectionMessage({ source: { postMessage() {} }, data: { type: 'pdfdesk:reflection', op: 'delete', id: 'ref-a' } }) === null)
offFrame()

const readerSource = await readFile(new URL('../src/client/app/panes/reader.js', import.meta.url), 'utf8')
ok('the reader pane imports the reflection gate and posts both notebook verbs',
  readerSource.includes("import { readReflectionMessage } from '../../features/workspace/address-bridge.js'")
  && readerSource.includes("action: 'delete-reflection'") && readerSource.includes("action: 'save-reflection'")
  && readerSource.includes('forgetNoteHtml(refBook, refCode)') && readerSource.includes('setNotePageRevision'))
ok('the page-menu markup does not carry reflection actions (they live on the card)',
  !noteHostMenuHtml().includes('reflection'))

/* --------------------------------------------------- route end-to-end -- */

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-reflections-'))
try {
  const config = resolveConfig({ libraryDir: work, dataDir: join(work, 'data') })
  await mkdir(join(config.fragmentDir, 'book1'), { recursive: true })
  await writeFile(join(config.fragmentDir, 'book1', 'book1_c01_p1-2.pdf'), Buffer.from('%PDF-1.4 reflections', 'utf8'))
  const library = {
    id: 'test', name: '', mode: 'math', libraryDir: work,
    fragmentDir: config.fragmentDir, artifactDir: config.artifactDir,
    coverDir: config.coverDir, indexPath: config.indexPath,
  }
  const handler = createHandler(config, {
    libraries: { active: async () => library, list: async () => ({ items: [] }) },
    sessionServices: () => ({ workspace: {}, agents: { get: () => null }, query: {}, agentOptions: () => ({ provider: 'fake', model: 'fake' }) }),
  })
  const call = async (method, path, body) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8')
    const listeners = {}
    const request = {
      method, url: path,
      headers: { host: '127.0.0.1:53276', origin: 'http://127.0.0.1:53276', 'content-type': 'application/json' },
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
    const response = {
      status: 0, body: '', headers: {}, writableEnded: false, destroyed: false,
      writeHead(status, headers) { response.status = status; response.headers = headers ?? {} },
      end(chunk) { response.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : typeof chunk === 'string' ? chunk : ''; response.writableEnded = true },
    }
    await handler(request, response)
    let json = null
    try { json = JSON.parse(response.body) } catch { json = null }
    return { status: response.status, body: response.body, json }
  }
  const saved = await call('POST', '/pdfdesk/notebook', {
    action: 'save-reflection', book: 'book1', code: 'c01', anchor: 's-1', position: 'after', markdown: '路由存下的感悟 $x^2$',
  })
  const savedRecord = saved.json?.notebook?.reflections?.[0]
  ok('POST notebook save-reflection stores one reflection and returns the notebook shape',
    saved.status === 200 && saved.json?.ok === true && Array.isArray(saved.json?.notebook?.reflections)
    && saved.json.notebook.reflections.length === 1 && savedRecord?.markdown === '路由存下的感悟 $x^2$'
    && savedRecord?.anchor === 's-1' && savedRecord?.position === 'after', saved.json)
  const updatedRoute = await call('POST', '/pdfdesk/notebook', {
    action: 'save-reflection', book: 'book1', code: 'c01', id: savedRecord?.id, anchor: 's-1', position: 'after', markdown: '改过的路由感悟',
  })
  ok('POST notebook save-reflection updates by id without duplicating',
    updatedRoute.status === 200 && updatedRoute.json?.notebook?.reflections?.length === 1
    && updatedRoute.json.notebook.reflections[0].id === savedRecord?.id
    && updatedRoute.json.notebook.reflections[0].markdown === '改过的路由感悟', updatedRoute.json)
  const bad = await call('POST', '/pdfdesk/notebook', {
    action: 'save-reflection', book: 'book1', code: 'c01', anchor: '', position: 'after', markdown: 'x',
  })
  ok('POST notebook save-reflection refuses a bad record with 400 bad-reflection',
    bad.status === 400 && bad.json?.error?.code === 'bad-reflection', bad.json)
  const deletedRoute = await call('POST', '/pdfdesk/notebook', {
    action: 'delete-reflection', book: 'book1', code: 'c01', id: savedRecord?.id,
  })
  ok('POST notebook delete-reflection tombstones the record in the stored notebook',
    deletedRoute.status === 200 && deletedRoute.json?.notebook?.reflections?.length === 1
    && deletedRoute.json.notebook.reflections[0].deletedAt !== null, deletedRoute.json)
  const readBack = await call('GET', '/pdfdesk/notebook?book=book1&code=c01')
  ok('GET notebook reads the same top-level reflections back',
    readBack.status === 200 && readBack.json?.notebook?.reflections?.length === 1
    && readBack.json.notebook.reflections[0].id === savedRecord?.id)
  const missingDelete = await call('POST', '/pdfdesk/notebook', {
    action: 'delete-reflection', book: 'book1', code: 'c01', id: 'ref-missing',
  })
  ok('POST notebook delete-reflection refuses an unknown id with 400 bad-reflection',
    missingDelete.status === 400 && missingDelete.json?.error?.code === 'bad-reflection', missingDelete.json)
  const storeFile = await readFile(join(work, '.pdfdesk', 'notebook', 'book1', 'c01.json'), 'utf8').catch(() => '')
  ok('the persisted notebook file carries reflections[]',
    storeFile !== '' && Array.isArray(JSON.parse(storeFile).reflections)
    && JSON.parse(storeFile).reflections.length === 1)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log('')
if (failures > 0) {
  console.log(`${failures} check(s) failed, ${checks} checks run`)
  process.exitCode = 1
} else {
  console.log(`${checks}/${checks} checks passed`)
  console.log('reflections ok')
}
