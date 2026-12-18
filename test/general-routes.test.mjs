/**
 * General-conversation registry routes through the real handler.
 *
 *   node test/general-routes.test.mjs
 *
 * The route is library-free (a Workspace may exist before any library), keeps
 * the same-origin/method fences of the rest of the plugin, and round-trips the
 * small Workspace/startedAt tag that lets the client join native Session data.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveConfig } from '../src/host/config.js'
import { isLibraryFreePath } from '../src/host/contracts.js'
import { createHandler } from '../src/host/routes.js'
import { GeneralStore } from '../src/host/stores/general.js'
import { GeneralDocumentsStore } from '../src/host/stores/general-documents.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

function fakeRequest(method, url, body) {
  const listeners = {}
  const emit = (event, value) => { for (const listener of listeners[event] ?? []) listener(value) }
  setTimeout(() => {
    if (body !== undefined) emit('data', Buffer.from(JSON.stringify(body), 'utf8'))
    emit('end')
  }, 0)
  return {
    method,
    url,
    headers: {
      host: '127.0.0.1:53276',
      origin: 'http://127.0.0.1:53276',
      'content-type': 'application/json',
    },
    socket: { remoteAddress: '127.0.0.1' },
    on(event, listener) { (listeners[event] ??= []).push(listener) },
    destroy() {},
  }
}

function fakeResponse() {
  const response = {
    status: 0,
    body: '',
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) { response.status = status; response.headers = headers ?? {} },
    end(chunk) {
      response.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : typeof chunk === 'string' ? chunk : ''
      response.writableEnded = true
    },
  }
  return response
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-general-routes-'))
try {
  const config = resolveConfig({ libraryDir: join(work, 'lib'), dataDir: join(work, 'data') })
  const general = new GeneralStore(config.generalPath)
  const generalDocuments = new GeneralDocumentsStore(config.generalDocumentsPath)
  const webProviderCalls = []
  const capabilityCalls = []
  const generalChanges = []
  const handler = createHandler(config, {
    general,
    generalDocuments,
    async generalSessionsChanged(sessionId) { generalChanges.push(sessionId) },
    async generalWebStatus(provider) {
      webProviderCalls.push(provider)
      return provider === 'alpha' ? { search: true, fetch: false, known: true } : { search: false, fetch: false, known: true }
    },
    async generalModelCapabilities(provider, model) {
      capabilityCalls.push(`${provider}/${model}`)
      if (model === 'unknown') return { known: false, inputModalities: null }
      return model === 'vision'
        ? { known: true, inputModalities: ['text', 'image', 'image', 'audio'] }
        : { known: true, inputModalities: ['text'] }
    },
  })
  async function call(method, path, body) {
    const response = fakeResponse()
    await handler(fakeRequest(method, path, body), response)
    let json = null
    try { json = JSON.parse(response.body) } catch { json = null }
    return { status: response.status, json, body: response.body, headers: response.headers }
  }

  ok('general routes are declared library-free', isLibraryFreePath('/pdfdesk/general/sessions')
    && isLibraryFreePath('/pdfdesk/general/anything'))
  let result = await call('GET', '/pdfdesk/general/sessions')
  ok('GET answers 200 before any library exists', result.status === 200 && result.json?.ok === true, result)
  ok('the empty registry is an empty sessions array', Array.isArray(result.json?.sessions) && result.json.sessions.length === 0, result.json)

  result = await call('POST', '/pdfdesk/general/sessions', { sessionId: 'session-1', cwd: 'C:\\work' })
  ok('a new entry without a Workspace is refused', result.status === 400 && result.json?.error?.code === 'invalid-general-session', result)
  result = await call('POST', '/pdfdesk/general/sessions', { sessionId: 'session-1', workspaceId: 'ws-1', cwd: 'C:\\work' })
  ok('POST registers a native Session and returns its entry', result.status === 200 && result.json?.sessionId === 'session-1'
    && result.json?.workspaceId === 'ws-1' && result.json?.startedAt === null, result)
  ok('the tool provider is notified after a general-session registry write', generalChanges.length === 1 && generalChanges[0] === 'session-1', generalChanges)
  ok('the POST response also carries the current full registry', Array.isArray(result.json?.sessions) && result.json.sessions.length === 1)

  result = await call('GET', '/pdfdesk/general/sessions')
  const listed = result.json?.sessions?.[0]
  ok('GET includes the Session id alongside the stored tag', listed?.sessionId === 'session-1' && listed?.workspaceId === 'ws-1' && listed?.createdAt > 0, result.json)

  result = await call('POST', '/pdfdesk/general/sessions', { sessionId: 'session-1', startedAt: 1700000000000 })
  ok('a first-send POST extends the existing entry with startedAt', result.status === 200
    && result.json?.startedAt === 1700000000000 && result.json?.workspaceId === 'ws-1' && result.json?.cwd === 'C:\\work', result)

  result = await call('POST', '/pdfdesk/general/sessions', { sessionId: 'session-1', trashedAt: 1700000002000 })
  ok('a delete POST writes the plugin-only trashedAt marker', result.status === 200 && result.json?.trashedAt === 1700000002000, result)
  result = await call('GET', '/pdfdesk/general/sessions')
  ok('GET exposes trashedAt alongside the original Workspace tag', result.json?.sessions?.[0]?.trashedAt === 1700000002000 && result.json?.sessions?.[0]?.workspaceId === 'ws-1', result.json)
  result = await call('POST', '/pdfdesk/general/trash/clear', { workspaceId: '' })
  ok('clear-trash needs a Workspace', result.status === 400 && result.json?.error?.code === 'invalid-workspace', result)
  result = await call('GET', '/pdfdesk/general/trash/clear')
  ok('clear-trash is POST only', result.status === 405, result)
  result = await call('POST', '/pdfdesk/general/trash/clear', { workspaceId: 'ws-1' })
  ok('clear-trash removes only the plugin tag rows for the Workspace', result.status === 200 && result.json?.removed === 1
    && result.json?.sessions?.length === 0, result)
  ok('the tool provider is notified after clearing recycled general sessions', generalChanges.at(-1) === 'ws-1', generalChanges)

  result = await call('POST', '/pdfdesk/general/sessions', { sessionId: 'bad id', workspaceId: 'ws-1' })
  ok('an invalid session id is a 400', result.status === 400 && result.json?.error?.code === 'invalid-session', result)
  result = await call('DELETE', '/pdfdesk/general/sessions')
  ok('other methods are refused with 405', result.status === 405 && result.json?.ok === false, result)
  result = await call('POST', '/pdfdesk/general/sessions', { sessionId: 'session-2', workspaceId: 'ws-1', startedAt: 'nope' })
  ok('a non-numeric startedAt is rejected by the store', result.status === 400 && result.json?.error?.code === 'invalid-general-session', result)
  result = await call('POST', '/pdfdesk/general/sessions', { sessionId: 'session-3', trashedAt: 'nope' })
  ok('a non-numeric trashedAt is rejected by the store', result.status === 400 && result.json?.error?.code === 'invalid-general-session', result)
  result = await call('GET', '/pdfdesk/general/web-status?provider=alpha')
  ok('web-status asks the Host probe for the selected provider and reports readiness without any toggle', result.status === 200
    && webProviderCalls.at(-1) === 'alpha' && result.json?.search === true && result.json?.fetch === false && result.json?.known === true, result)
  result = await call('GET', '/pdfdesk/general/web-status?provider=beta')
  ok('web-status reports an unavailable provider as false rather than failing', result.status === 200
    && webProviderCalls.at(-1) === 'beta' && result.json?.search === false && result.json?.fetch === false, result)
  result = await call('POST', '/pdfdesk/general/web-status?provider=alpha')
  ok('web-status is GET only', result.status === 405, result)
  result = await call('GET', '/pdfdesk/general/model-capabilities?provider=alpha&model=vision')
  ok('model-capabilities asks the Host LLM metadata for the exact route and keeps only known modalities',
    result.status === 200 && result.json?.known === true
      && result.json?.inputModalities?.join(',') === 'text,image'
      && capabilityCalls.at(-1) === 'alpha/vision', result)
  result = await call('GET', '/pdfdesk/general/model-capabilities?provider=alpha&model=text-only')
  ok('model-capabilities can report a declared text-only model without inventing image support',
    result.status === 200 && result.json?.known === true && result.json?.inputModalities?.join(',') === 'text', result)
  result = await call('GET', '/pdfdesk/general/model-capabilities?provider=alpha&model=unknown')
  ok('model-capabilities leaves missing adapter metadata unknown rather than treating it as support',
    result.status === 200 && result.json?.known === false && result.json?.inputModalities === null, result)
  const capabilityCallsBeforeEmpty = capabilityCalls.length
  result = await call('GET', '/pdfdesk/general/model-capabilities?provider=alpha&model=')
  ok('model-capabilities answers unknown for an empty model without calling the adapter',
    result.status === 200 && result.json?.known === false && capabilityCalls.length === capabilityCallsBeforeEmpty, result)
  result = await call('POST', '/pdfdesk/general/model-capabilities?provider=alpha&model=vision')
  ok('model-capabilities is GET only', result.status === 405, result)
  result = await call('GET', `/pdfdesk/general/model-capabilities?provider=alpha&model=${'x'.repeat(201)}`)
  ok('model-capabilities rejects an oversized model id before probing', result.status === 400 && result.json?.error?.code === 'invalid-model', result)

  result = await call('GET', '/pdfdesk/general/documents?session=route-doc')
  ok('question documents are available without a library and start ordinary with no documents',
    result.status === 200 && result.json?.mode === 'ordinary' && result.json?.modeChosen === false
      && result.json?.documents?.length === 0, result)
  result = await call('POST', '/pdfdesk/general/documents', { action: 'set-mode', sessionId: 'route-doc', mode: 'question-html' })
  ok('set-mode persists the per-Session question-html choice', result.status === 200 && result.json?.mode === 'question-html'
    && result.json?.modeChosen === true, result)
  result = await call('POST', '/pdfdesk/general/attachments', {
    sessionId: 'route-doc', name: '安装与卸载.html', data: Buffer.from('user uploaded same-name html', 'utf8').toString('base64'),
  })
  ok('a user HTML upload with the upcoming document title is stored before generation', result.status === 200
    && result.json?.item?.name === '安装与卸载.html', result)
  result = await call('POST', '/pdfdesk/general/documents', {
    action: 'create', sessionId: 'route-doc', title: '安装与卸载', prompt: '如何安装 PS？',
    answerMarkdown: '先 **下载**，再运行：\n\n```js\ninstall()\n```\n\n| 项 | 值 |\n| --- | --- |\n| 状态 | 完成 |\n\n<script>alert(1)</script>',
  })
  const createdDoc = result.json?.document
  const firstQuestion = createdDoc?.questions?.[0]
  ok('create renders answer Markdown through the real Host renderer, not raw HTML',
    result.status === 200 && createdDoc?.title === '安装与卸载' && createdDoc?.questions?.length === 1
      && firstQuestion?.answerHtml.includes('<strong>下载</strong>') && firstQuestion?.answerHtml.includes('<pre><code')
      && firstQuestion?.answerHtml.includes('<table>') && !firstQuestion?.answerHtml.includes('<script>alert(1)</script>'),
    result.json)
  ok('create returns the standalone HTML URL for that document', typeof result.json?.htmlUrl === 'string'
    && result.json.htmlUrl.startsWith('/pdfdesk/general/documents/html?session=route-doc&document='), result.json)
  result = await call('GET', '/pdfdesk/general/documents?session=route-doc')
  ok('the list endpoint returns lightweight metadata rather than every full answer',
    result.status === 200 && result.json?.mode === 'question-html' && result.json?.documents?.length === 1
      && result.json.documents[0].questionCount === 1 && result.json.documents[0].answerHtml === undefined, result.json)
  result = await call('GET', `/pdfdesk/general/documents?session=route-doc&document=${createdDoc.id}`)
  ok('a single-document GET returns its full ordered questions and htmlUrl', result.status === 200
    && result.json?.document?.questions?.[0]?.id === firstQuestion.id && result.json?.document?.questions?.[0]?.answerHtml.includes('<strong>下载</strong>')
    && typeof result.json?.htmlUrl === 'string' && result.json.htmlUrl.includes(createdDoc.id), result.json)
  result = await call('GET', `/pdfdesk/general/documents/html?session=route-doc&document=${createdDoc.id}`)
  ok('the HTML route serves a complete self-contained page with a strict CSP', result.status === 200
    && String(result.headers['content-type']).startsWith('text/html') && result.headers['content-security-policy']?.includes("default-src 'none'")
    && result.headers['content-security-policy']?.includes("frame-ancestors 'self'")
    && !result.headers['content-security-policy']?.includes("frame-ancestors 'none'")
    && result.body.startsWith('<!doctype html>') && result.body.includes('安装与卸载')
    && result.body.includes('id="gd-q-' + firstQuestion.id + '"') && result.body.includes('class="katex') === false
    && result.body.includes('<pre><code') && result.body.includes('<table>'), { status: result.status, headers: result.headers, body: result.body.slice(0, 120) })
  result = await call('GET', '/pdfdesk/general/attachments?session=route-doc')
  const generatedAttachment = result.json?.items?.find(item => item.generated === true)
  const generatedName = generatedAttachment?.name
  ok('creating a question document writes a generated HTML attachment beside the user upload',
    result.status === 200 && generatedName === '安装与卸载-1.html' && generatedAttachment?.documentId === createdDoc.id
      && generatedAttachment?.kind === 'text' && result.json.items.some(item => item.name === '安装与卸载.html' && item.generated !== true), result.json)
  result = await call('GET', `/pdfdesk/general/attachments/file?session=route-doc&name=${encodeURIComponent(generatedName)}`)
  ok('the generated HTML attachment is served inline as HTML for a new-tab reader', result.status === 200
    && String(result.headers['content-type'] ?? '').includes('text/html') && result.body.includes('安装与卸载')
    && result.body.includes('如何安装 PS'), { status: result.status, headers: result.headers })
  const userHtml = await call('GET', '/pdfdesk/general/attachments/file?session=route-doc&name=' + encodeURIComponent('安装与卸载.html'))
  ok('generating the same-title HTML attachment does not overwrite the uploaded HTML', userHtml.status === 200
    && userHtml.body === 'user uploaded same-name html', userHtml)

  result = await call('POST', '/pdfdesk/general/attachments', {
    sessionId: 'route-doc', name: 'PS 安装与清理.html', data: Buffer.from('user uploaded renamed html', 'utf8').toString('base64'),
  })
  result = await call('POST', '/pdfdesk/general/documents', { action: 'rename', sessionId: 'route-doc', documentId: createdDoc.id, title: 'PS 安装与清理' })
  ok('rename changes the document title while keeping its id and questions', result.status === 200
    && result.json?.document?.id === createdDoc.id && result.json?.document?.title === 'PS 安装与清理'
    && result.json?.document?.questions?.length === 1, result.json)
  result = await call('GET', '/pdfdesk/general/attachments?session=route-doc')
  const renamedGenerated = result.json?.items?.find(item => item.generated === true)
  const renamedGeneratedName = renamedGenerated?.name
  ok('renaming moves the generated HTML to a collision-free readable name and leaves user uploads alone',
    renamedGeneratedName === 'PS 安装与清理-1.html'
      && result.json.items.some(item => item.name === '安装与卸载.html' && item.generated !== true)
      && result.json.items.some(item => item.name === 'PS 安装与清理.html' && item.generated !== true)
      && !result.json.items.some(item => item.name === generatedName), result.json)
  ok('the old generated file is gone after rename',
    (await call('GET', `/pdfdesk/general/attachments/file?session=route-doc&name=${encodeURIComponent(generatedName)}`)).status === 404)
  result = await call('POST', '/pdfdesk/general/documents', { action: 'add-question', sessionId: 'route-doc', documentId: createdDoc.id, prompt: '如何卸载？', answerMarkdown: '使用卸载程序。' })
  ok('add-question appends a second stable question and returns the updated document', result.status === 200
    && result.json?.document?.questions?.length === 2 && result.json.document.questions[1].id !== firstQuestion.id, result.json)
  const secondQuestion = result.json.document.questions[1]
  result = await call('POST', '/pdfdesk/general/sessions', { sessionId: 'route-doc', workspaceId: 'ws-doc' })
  result = await call('GET', '/pdfdesk/general/documents/search?workspaceId=ws-doc&q=' + encodeURIComponent('卸载程序'))
  ok('question HTML content search returns the matching document/question identity and a plain snippet',
    result.status === 200 && result.json?.items?.length === 1
      && result.json.items[0].sessionId === 'route-doc' && result.json.items[0].documentId === createdDoc.id
      && result.json.items[0].questionId === secondQuestion.id && result.json.items[0].questionNumber === 2
      && result.json.items[0].snippet.includes('使用卸载程序') && !result.json.items[0].snippet.includes('<p>'), result.json)
  result = await call('GET', '/pdfdesk/general/documents/search?workspaceId=ws-doc&q=' + encodeURIComponent('下载'))
  ok('question HTML search sees rendered answer text across markup and returns no match for another workspace/empty query',
    result.status === 200 && result.json?.items?.length === 1 && result.json.items[0].questionId === firstQuestion.id
      && (await call('GET', '/pdfdesk/general/documents/search?workspaceId=ws-other&q=' + encodeURIComponent('卸载'))).json?.items?.length === 0
      && (await call('GET', '/pdfdesk/general/documents/search?workspaceId=ws-doc&q=')).json?.items?.length === 0, result.json)
  ok('question HTML search validates workspace and refuses non-GET',
    (await call('GET', '/pdfdesk/general/documents/search?workspaceId=&q=x')).status === 400
      && (await call('POST', '/pdfdesk/general/documents/search?workspaceId=ws-doc&q=x')).status === 405)
  result = await call('POST', '/pdfdesk/general/documents', { action: 'set-map', sessionId: 'route-doc', documentId: createdDoc.id, map: {
    keywords: [{ label: '安装', questions: [firstQuestion.id] }, { label: '卸载', questions: [secondQuestion.id] }],
    relations: [{ from: 0, to: 1, label: '按顺序操作' }],
  } })
  ok('set-map saves normalized keyword ids, question links and a labeled relation', result.status === 200
    && result.json?.document?.map?.keywords?.length === 2 && result.json.document.map.keywords[0].label === '安装'
    && result.json.document.map.keywords[0].questions[0] === firstQuestion.id
    && result.json.document.map.relations[0].label === '按顺序操作', result.json?.document?.map)
  result = await call('POST', '/pdfdesk/general/documents', { action: 'update-question', sessionId: 'route-doc', documentId: createdDoc.id, questionId: firstQuestion.id, prompt: '如何安装新版 PS？', answerMarkdown: '先**核对版本**。' })
  ok('update-question edits in place with the same id and no old question row', result.status === 200
    && result.json?.document?.questions?.length === 2 && result.json.document.questions[0].id === firstQuestion.id
    && result.json.document.questions[0].prompt === '如何安装新版 PS？'
    && result.json.document.questions[0].answerHtml.includes('<strong>核对版本</strong>'), result.json?.document?.questions)
  result = await call('POST', '/pdfdesk/general/documents', { action: 'remove-question', sessionId: 'route-doc', documentId: createdDoc.id, questionId: firstQuestion.id })
  ok('remove-question drops only that question and clears its star-map link', result.status === 200
    && result.json?.document?.questions?.length === 1 && result.json.document.questions[0].id === secondQuestion.id
    && !result.json.document.map.keywords[0].questions.includes(firstQuestion.id), result.json?.document)
  result = await call('GET', `/pdfdesk/general/documents/html?session=route-doc&document=${createdDoc.id}`)
  ok('the rendered page updates from stored answers and remaining star-map entries', result.status === 200
    && result.body.includes('使用卸载程序。') && !result.body.includes('核对版本')
    && result.body.includes('id="gd-q-' + secondQuestion.id + '"')
    && result.body.includes('data-bank-shortcut="0"') && result.body.includes('关键词：卸载')
    && !result.body.includes('href="#gd-kw-') && !result.body.includes('按顺序操作'), result.body.slice(-400))
  result = await call('GET', `/pdfdesk/general/attachments/file?session=route-doc&name=${encodeURIComponent(renamedGeneratedName)}`)
  ok('question updates also refresh the generated attachment HTML', result.status === 200
    && result.body.includes('使用卸载程序。') && !result.body.includes('核对版本'), result.status)
  const generatedPath = join(config.generalAttachmentsDir, 'route-doc', renamedGeneratedName)
  await rm(generatedPath)
  result = await call('GET', '/pdfdesk/general/attachments?session=route-doc')
  ok('the attachment list lazily recreates a missing generated HTML file from the stored document',
    result.status === 200 && result.json?.items?.some(item => item.name === renamedGeneratedName && item.generated === true))

  result = await call('GET', '/pdfdesk/general/documents?session=route-doc&document=doc-missing')
  ok('a missing document is a 404 rather than an empty success', result.status === 404 && result.json?.error?.code === 'document-not-found', result)
  result = await call('GET', '/pdfdesk/general/documents/html?session=route-doc&document=doc-missing')
  ok('the HTML route refuses a missing document with 404', result.status === 404 && result.json?.error?.code === 'document-not-found', result)
  result = await call('POST', '/pdfdesk/general/documents/pdf', { sessionId: 'route-doc', documentId: 'doc-missing' })
  ok('the PDF export route refuses a missing document with 404', result.status === 404 && result.json?.error?.code === 'document-not-found', result)
  result = await call('POST', '/pdfdesk/general/documents/pdf', { sessionId: 'route-doc', documentId: '' })
  ok('the PDF export route validates documentId before launching a browser', result.status === 400 && result.json?.error?.code === 'invalid-document', result)
  result = await call('GET', '/pdfdesk/general/documents/pdf')
  ok('document PDF export is POST only', result.status === 405, result)
  result = await call('POST', '/pdfdesk/general/documents', { action: 'set-mode', sessionId: 'route-doc' })
  ok('an invalid mode is refused without changing question-html mode', result.status === 400 && result.json?.error?.code === 'invalid-document', result)
  result = await call('POST', '/pdfdesk/general/documents', { action: 'nope', sessionId: 'route-doc' })
  ok('an unknown document action is refused with invalid-action', result.status === 400 && result.json?.error?.code === 'invalid-action', result)
  result = await call('GET', '/pdfdesk/general/documents?session=bad%20id')
  ok('an invalid Session id is refused', result.status === 400 && result.json?.error?.code === 'invalid-session', result)
  result = await call('DELETE', '/pdfdesk/general/documents')
  ok('documents API is GET/POST only', result.status === 405, result)
  result = await call('DELETE', `/pdfdesk/general/documents/html?session=route-doc&document=${createdDoc.id}`)
  ok('document HTML is GET only', result.status === 405, result)
  result = await call('POST', '/pdfdesk/general/documents', { action: 'remove-document', sessionId: 'route-doc', documentId: createdDoc.id })
  ok('remove-document drops only the named document', result.status === 200 && result.json?.removed === true
    && result.json?.documents?.length === 0 && result.json?.mode === 'question-html', result.json)
  result = await call('GET', `/pdfdesk/general/documents/html?session=route-doc&document=${createdDoc.id}`)
  ok('a removed document HTML is no longer served', result.status === 404, result)
  result = await call('GET', '/pdfdesk/general/attachments?session=route-doc')
  ok('removing the document deletes its generated HTML but keeps both same-named user uploads',
    result.status === 200 && !result.json?.items?.some(item => item.generated === true)
      && result.json?.items?.some(item => item.name === '安装与卸载.html')
      && result.json?.items?.some(item => item.name === 'PS 安装与清理.html'), result.json)
  ok('the deleted document generated HTML is no longer downloadable',
    (await call('GET', `/pdfdesk/general/attachments/file?session=route-doc&name=${encodeURIComponent(renamedGeneratedName)}`)).status === 404)
} finally {
  await rm(work, { recursive: true, force: true })
}

if (failures > 0) {
  console.log(`GENERAL ROUTES FAILED (${failures}/${checks})`)
  process.exit(1)
}
console.log(`general routes ok (${checks} checks)`)
