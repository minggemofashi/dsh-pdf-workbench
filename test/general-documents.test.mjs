/** G5 storage foundation: durable per-Session question-HTML documents. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GeneralDocumentsStore } from '../src/host/stores/general-documents.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-general-documents-'))
try {
  const file = join(work, 'general', 'documents.json')
  const store = new GeneralDocumentsStore(file)
  let empty = await store.list('session-1')
  ok('a new Session reads as ordinary mode with no explicit choice or documents',
    empty.mode === 'ordinary' && empty.modeChosen === false && empty.documents.length === 0, empty)
  let invalid = false
  try { await store.list('../outside') } catch { invalid = true }
  ok('a traversal Session id is refused', invalid)
  let badMode = false
  try { await store.setMode('session-1', 'html') } catch { badMode = true }
  ok('an unknown mode is refused', badMode)
  await store.setMode('session-1', 'question-html')
  ok('setMode records an explicit mode choice', (await store.list('session-1')).modeChosen === true)
  let first = await store.createDocument('session-1', { title: '第一份文档', prompt: '如何安装 PS？', answerHtml: '<p>下载并安装。</p>' })
  ok('createDocument creates a stable id, title and first question', /^doc-[\w-]+$/.test(first.id)
    && first.title === '第一份文档' && first.questions.length === 1 && /^q-[\w-]+$/.test(first.questions[0].id)
    && first.questions[0].answerHtml.includes('下载'), first)
  const firstQuestionId = first.questions[0].id
  let added = await store.addQuestion('session-1', first.id, { prompt: '如何卸载？', answerHtml: '<p>卸载即可。</p>' })
  ok('addQuestion appends a second stable question in order', added.document.questions.length === 2
    && added.document.questions[1].prompt === '如何卸载？' && added.question.id !== firstQuestionId, added)
  let mapped = await store.setDocumentMap('session-1', first.id, {
    keywords: [
      { label: '安装', questions: [firstQuestionId] },
      { label: '卸载', questions: [added.question.id] },
    ],
    relations: [{ from: 0, to: 1, label: '先后步骤' }],
  })
  ok('setDocumentMap stores labeled keywords linked by stable question id and a labeled relation',
    mapped.map?.keywords?.length === 2 && mapped.map.keywords[0].label === '安装'
      && mapped.map.keywords[0].questions[0] === firstQuestionId && /^kw-/.test(mapped.map.keywords[0].id)
      && mapped.map.relations[0].from === mapped.map.keywords[0].id && mapped.map.relations[0].to === mapped.map.keywords[1].id
      && mapped.map.relations[0].label === '先后步骤', mapped.map)
  let badMap = false
  try { await store.setDocumentMap('session-1', first.id, { keywords: [{ label: '坏链接', questions: ['q-missing'] }] }) } catch { badMap = true }
  ok('a map keyword pointing at a missing question is refused without changing the valid map',
    badMap && (await store.list('session-1')).documents[0].map.keywords.length === 2)
  let updated = await store.updateQuestion('session-1', first.id, firstQuestionId, { prompt: '如何安装 Photoshop？', answerHtml: '<p>更新后的完整回答。</p>' })
  ok('updateQuestion edits in place without changing id/order or adding an old version', updated.questions.length === 2
    && updated.questions[0].id === firstQuestionId && updated.questions[0].prompt === '如何安装 Photoshop？'
    && updated.questions[0].answerHtml === '<p>更新后的完整回答。</p>' && updated.map.keywords[0].questions[0] === firstQuestionId, updated)
  let renamed = await store.renameDocument('session-1', first.id, 'Photoshop 安装与卸载')
  ok('renameDocument changes only the visible document title', renamed.title === 'Photoshop 安装与卸载' && renamed.id === first.id
    && renamed.questions.length === 2, renamed)
  let second = await store.createDocument('session-1', { title: '第二份文档', prompt: '另一主题？', answerHtml: '<p>另一回答。</p>' })
  let listed = await store.list('session-1')
  ok('a Session can own multiple ordered documents and remembers question-html mode', listed.mode === 'question-html'
    && listed.documents.length === 2 && listed.documents[0].id === first.id && listed.documents[1].id === second.id, listed)
  let removed = await store.removeQuestion('session-1', first.id, firstQuestionId)
  ok('removeQuestion removes only that question and keeps the rest of the document', removed.removed === true
    && removed.document.questions.length === 1 && removed.document.questions[0].prompt === '如何卸载？' && removed.document.id === first.id, removed)
  let removedAgain = await store.removeQuestion('session-1', first.id, firstQuestionId)
  ok('removing an already removed question is idempotent', removedAgain.removed === false && removedAgain.document.questions.length === 1)
  await store.setMode('session-2', 'question-html')
  await store.createDocument('session-2', { title: '别的会话', prompt: '会被隔离吗？', answerHtml: '<p>会。</p>' })
  let other = await store.list('session-1')
  ok('documents are isolated by Session id', other.documents.every(document => document.title !== '别的会话'))
  const reloaded = new GeneralDocumentsStore(file)
  let persisted = await reloaded.list('session-1')
  ok('reopening the store preserves mode, documents, question edits and removed question', persisted.mode === 'question-html'
    && persisted.documents.length === 2 && persisted.documents[0].title === 'Photoshop 安装与卸载'
    && persisted.documents[0].questions.length === 1 && persisted.documents[0].questions[0].prompt === '如何卸载？', persisted)
  ok('the persisted star map survives reopening and dropping a question also drops its keyword link',
    persisted.documents[0].map?.keywords?.length === 2
      && !persisted.documents[0].map.keywords[0].questions.includes(firstQuestionId)
      && persisted.documents[0].map.keywords[0].questions.length === 0
      && persisted.documents[0].map.keywords[1].questions[0] === persisted.documents[0].questions[0].id, persisted.documents[0].map)
  ok('removeDocument removes only the named document', (await reloaded.removeDocument('session-1', second.id)) === true
    && (await reloaded.list('session-1')).documents.length === 1 && (await reloaded.list('session-2')).documents.length === 1)
  const raw = JSON.parse(await readFile(file, 'utf8'))
  ok('the persisted file carries schema version 1 and Session mode/documents', raw.version === 1
    && raw.sessions['session-1'].mode === 'question-html' && raw.sessions['session-1'].documents.length === 1, raw)
  let badTitle = false
  try { await store.renameDocument('session-1', first.id, '   ') } catch { badTitle = true }
  ok('a blank title is refused without changing the document', badTitle && (await store.list('session-1')).documents[0].title === 'Photoshop 安装与卸载')
  await writeFile(file, '{ broken', 'utf8')
  const damaged = new GeneralDocumentsStore(file)
  let damagedState = await damaged.list('session-1')
  ok('a damaged JSON file reads as an empty ordinary Session instead of crashing', damagedState.mode === 'ordinary' && damagedState.documents.length === 0)
} finally {
  await rm(work, { recursive: true, force: true })
}
if (failures > 0) { console.log(`GENERAL DOCUMENTS FAILED (${failures}/${checks})`); process.exit(1) }
console.log(`general documents ok (${checks} checks)`)
