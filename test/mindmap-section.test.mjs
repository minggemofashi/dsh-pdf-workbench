/**
 * Section-scoped mindmaps: current note section → source projection → storage
 * scope → tab identity → client query. Pure Node, no model/network.
 */
import { readFileSync } from 'node:fs'
import { scopeSourceToSection } from '../packages/math-figure/src/mindmap/project.js'
import { validTab, layoutTabId } from '../src/client/features/workspace/layout.js'

let checks = 0
let failures = 0
function ok(name, value, detail) {
  checks += 1
  if (value === true) return
  failures += 1
  console.log(`FAIL  ${name}`, detail === undefined ? '' : detail)
}
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const source = {
  format: 1, book: 'b', code: 'c01', updatedAt: 1, parserVersion: 9,
  sections: [
    { id: 's-a', number: '1', title: 'A', page: 1, order: 0 },
    { id: 's-b', number: '2', title: 'B', page: 10, order: 1 },
  ],
  theorems: [
    { id: 'thm-a', kind: 'thm', number: '1.1', title: 'a', page: 2, statement: 'A-ONLY', proofId: 'p-a' },
    { id: 'exr-a', kind: 'exr', number: '1', title: '', page: 3, statement: 'EXR-A', proofId: '' },
    { id: 'thm-b', kind: 'thm', number: '2.1', title: 'b', page: 11, statement: 'B-ONLY', proofId: 'p-b' },
  ],
  proofs: [
    { id: 'p-a', theoremId: 'thm-a', steps: [{ n: 1, text: 'PROOF-A' }] },
    { id: 'p-b', theoremId: 'thm-b', steps: [{ n: 1, text: 'PROOF-B' }] },
  ],
}
const a = scopeSourceToSection(source, 's-a')
ok('only the requested section survives projection', a !== null && a.sections.length === 1 && a.sections[0].id === 's-a')
ok('only its theorems/examples/exercises and their proofs survive', a.theorems.length === 2
  && a.theorems.every(item => item.statement !== 'B-ONLY') && a.proofs.length === 1 && a.proofs[0].id === 'p-a')
ok('unknown or unsafe section ids return null', scopeSourceToSection(source, 'missing') === null
  && scopeSourceToSection(source, '') === null && scopeSourceToSection(source, '../s-a') === null)
ok('the original chapter source is never mutated', source.sections.length === 2 && source.theorems.length === 3)

const tab = validTab({ kind: 'addon', name: 'math-figure:mindmap', bookId: 'b', code: 'c01', sectionId: 's-a' })
ok('an addon tab stores and validates the optional sectionId', tab !== null && tab.sectionId === 's-a')
ok('the addon tab identity differs by section so two sections do not steal one tab',
  layoutTabId(tab) !== layoutTabId({ ...tab, sectionId: 's-b' })
  && layoutTabId({ kind: 'addon', name: 'math-figure:mindmap', bookId: 'b', code: 'c01' }) === 'addon|math-figure:mindmap|b|c01')
ok('unsafe section ids are dropped from the tab', !('sectionId' in validTab({ ...tab, sectionId: '../x' })))

const service = read('../packages/math-figure/src/mindmap/service.js')
ok('the server keys storage and active jobs with the section-scoped storageCode', service.includes('${canonicalCode}--${wantedSection}')
  && service.includes('context.library, context.book, context.storageCode') && service.includes('mapJobKey(context.book, context.storageCode, mapId)'))
ok('every POST handler resolves chapterOf(..., body.section) and GETs pass query section', !service.includes('chapterOf(book, code)')
  && (service.match(/chapterOf\(queryOf\(url, 'book'\), queryOf\(url, 'code'\), queryOf\(url, 'section'\)\)/gu) ?? []).length === 4)
const client = read('../packages/math-figure/src/mindmap/html-client.js')
ok('the client sends section with every POST and GET/export', client.includes('body.section = data.sectionId')
  && client.includes("'&section=' + encodeURIComponent(data.sectionId)") && client.includes("'&section='"))
const companion = read('../packages/math-figure/client.js')
ok('the companion carries sectionId into the tab URL and openTab request', companion.includes("'&section=' + encodeURIComponent(section)")
  && companion.includes('...(section === \'\' ? {} : { sectionId: section })'))
const ui = read('../packages/math-figure/ui.html')
ok('the old overlay mindmap button opens the new tab and never calls legacy generateNew',
  /els\.btnMindmap\.addEventListener\('click', function \(\) \{\s*\n\s*notifyParentOpenMindmapTab\(\);/u.test(ui)
  && !/els\.btnMindmap\.addEventListener\('click', function \(\) \{[\s\S]{0,140}?generateNew\('mindmap'\)/u.test(ui))
const bridge = read('../src/host/html-render.js')
ok('note extension actions carry the current section only, validated', bridge.includes('data-reader-current-section')
  && bridge.includes('message.sectionId = sectionId') && bridge.includes("var SECTION = /^[A-Za-z0-9]"))

console.log(`${checks} checks`)
if (failures > 0) {
  console.log(`MINDMAP SECTION FAILED (${failures})`)
  process.exitCode = 1
} else console.log('mindmap section ok')
