/**
 * Generated question-HTML files in the general attachment library.
 *
 *   node test/general-document-attachments.test.mjs
 *
 * Plain Node with a temp directory; the renderer is mocked because these tests
 * cover filename choice, ownership, rename/delete cleanup and lazy repair, not
 * the separate HTML rendering contract.
 */
import { mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  ensureGeneralDocumentAttachments,
  generalDocumentAttachmentName,
  removeGeneralDocumentAttachment,
  syncGeneralDocumentAttachment,
} from '../src/host/general-document-attachments.js'
import {
  GENERAL_HTML_MANIFEST,
  addGeneralAttachment,
  generalAttachmentDir,
  listGeneralAttachments,
  readGeneralHtmlManifest,
} from '../src/host/stores/general-attachments.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-general-document-attachments-'))
const root = join(work, 'attachments')
const sessionId = 'session-1'
try {
  const dir = generalAttachmentDir(root, sessionId)
  const doc = (id, title) => ({ id, title, questions: [] })
  const readText = async name => readFile(join(dir, name), 'utf8')

  ok('generated names are safe readable HTML basenames with one extension',
    generalDocumentAttachmentName('线性代数 笔记') === '线性代数 笔记.html'
      && generalDocumentAttachmentName('../../evil') === 'evil.html'
      && generalDocumentAttachmentName('a/b:c*?') === 'b_c__.html'
      && generalDocumentAttachmentName('.hidden') === 'hidden.html'
      && generalDocumentAttachmentName('Notes.HTML') === 'Notes.html')

  const user = await addGeneralAttachment({ root, sessionId, name: '线性代数 笔记.html', data: Buffer.from('user original', 'utf8') })
  const first = await syncGeneralDocumentAttachment({ root, sessionId, document: doc('doc-1', '线性代数 笔记'), html: '<html>v1</html>' })
  ok('a generated file colliding with an uploaded file gets a numbered name, leaving the upload untouched',
    user.name === '线性代数 笔记.html' && first?.name === '线性代数 笔记-1.html'
      && await readText('线性代数 笔记.html') === 'user original'
      && await readText(first.name) === '<html>v1</html>', { user, first })

  const renamed = await syncGeneralDocumentAttachment({ root, sessionId, document: doc('doc-1', '新标题'), html: '<html>v2</html>' })
  ok('renaming the document writes the new readable filename and removes only the old generated file',
    renamed?.name === '新标题.html' && await readText('新标题.html') === '<html>v2</html>'
      && !(await readdir(dir)).includes(first.name) && await readText('线性代数 笔记.html') === 'user original', renamed)

  const updated = await syncGeneralDocumentAttachment({ root, sessionId, document: doc('doc-1', '新标题'), html: '<html>v3</html>' })
  ok('updating the same title replaces the generated file in place without adding another attachment',
    updated?.name === '新标题.html' && await readText('新标题.html') === '<html>v3</html>'
      && (await listGeneralAttachments(root, sessionId)).filter(item => item.name.endsWith('.html')).length === 2, updated)

  const intact = await syncGeneralDocumentAttachment({ root, sessionId, document: doc('doc-2', '同名'), html: '<html>first</html>' })
  const duplicate = await syncGeneralDocumentAttachment({ root, sessionId, document: doc('doc-3', '同名'), html: '<html>second</html>' })
  ok('two documents with the same title get distinct generated files',
    intact?.name === '同名.html' && duplicate?.name === '同名-1.html'
      && await readText('同名.html') === '<html>first</html>' && await readText('同名-1.html') === '<html>second</html>', { intact, duplicate })

  await writeFile(join(dir, '同名.html'), 'user replaced this file', 'utf8')
  const moved = await syncGeneralDocumentAttachment({ root, sessionId, document: doc('doc-2', '同名'), html: '<html>fresh</html>' })
  ok('a generated file replaced by user content is preserved and the regenerated HTML takes another name',
    moved?.name === '同名-2.html' && await readText('同名.html') === 'user replaced this file'
      && await readText('同名-2.html') === '<html>fresh</html>', moved)

  await removeGeneralDocumentAttachment({ root, sessionId, documentId: 'doc-1' })
  ok('deleting a document removes its owned generated file and leaves the same-named upload',
    !(await readdir(dir)).includes('新标题.html') && await readText('线性代数 笔记.html') === 'user original')
  await removeGeneralDocumentAttachment({ root, sessionId, documentId: 'doc-2' })
  ok('deleting a document never deletes the user-replaced same-named file',
    (await readdir(dir)).includes('同名.html') && !(await readdir(dir)).includes('同名-2.html')
      && await readText('同名.html') === 'user replaced this file')
  await removeGeneralDocumentAttachment({ root, sessionId, documentId: 'doc-3' })
  ok('an untouched duplicate generated file is removed normally', !(await readdir(dir)).includes('同名-1.html'))

  const names = await readdir(dir)
  ok('the ownership manifest is hidden from the attachment list',
    names.includes(GENERAL_HTML_MANIFEST) && !(await listGeneralAttachments(root, sessionId)).some(item => item.name === GENERAL_HTML_MANIFEST))

  // A document created before generated attachments existed gets repaired by a list.
  let renderCalls = 0
  const render = async document => { renderCalls += 1; return `<html>lazy ${document.title}</html>` }
  const oldDoc = doc('doc-old', '旧文档')
  await ensureGeneralDocumentAttachments({ root, sessionId, documents: [oldDoc], render })
  ok('an existing document without a generated file is rendered into the attachment library on list',
    renderCalls === 1 && await readText('旧文档.html') === '<html>lazy 旧文档</html>'
      && (await readGeneralHtmlManifest(dir))['doc-old']?.name === '旧文档.html', renderCalls)
  await ensureGeneralDocumentAttachments({ root, sessionId, documents: [oldDoc], render })
  ok('an existing intact generated file is not re-rendered on every list', renderCalls === 1, renderCalls)
  await unlink(join(dir, '旧文档.html'))
  await ensureGeneralDocumentAttachments({ root, sessionId, documents: [oldDoc], render })
  ok('a missing generated file is recreated from the stored document', renderCalls === 2
    && await readText('旧文档.html') === '<html>lazy 旧文档</html>', renderCalls)

  // A user upload may not steal a name still reserved by the generated-file manifest.
  const reservedName = '保留名.html'
  await syncGeneralDocumentAttachment({ root, sessionId, document: doc('doc-reserved', reservedName.slice(0, -5)), html: '<html>owned</html>' })
  await unlink(join(dir, reservedName))
  const reservedUpload = await addGeneralAttachment({ root, sessionId, name: reservedName, data: Buffer.from('user new', 'utf8') })
  ok('a manifest-reserved generated filename is not reused by a user upload even while its file is missing',
    reservedUpload.name === '保留名-1.html' && await readText(reservedUpload.name) === 'user new', reservedUpload)
  await removeGeneralDocumentAttachment({ root, sessionId, documentId: 'doc-reserved' })
  ok('removing the document leaves the reserved-name upload intact', await readText(reservedUpload.name) === 'user new')
} finally {
  await rm(work, { recursive: true, force: true })
}

if (failures > 0) {
  console.log(`GENERAL DOCUMENT ATTACHMENTS FAILED (${failures}/${checks})`)
  process.exit(1)
}
console.log(`general document attachments ok (${checks} checks)`)
