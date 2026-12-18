/**
 * General per-Session attachment library (G3 slice).
 *
 *   node test/general-attachments.test.mjs
 *
 * Covers the public Host routes through the real handler and the store's
 * safety rules: arbitrary file types, flat safe names, collisions, atomic
 * writes without temp files, remove and Session boundaries.
 */
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveConfig } from '../src/host/config.js'
import { createHandler } from '../src/host/routes.js'
import { en, zh } from '../src/client/shared/locale.js'
import { GeneralStore } from '../src/host/stores/general.js'
import { GeneralAttachmentSettingsStore } from '../src/host/stores/general-attachment-settings.js'
import {
  addGeneralAttachment,
  generalAttachmentDir,
  listGeneralAttachments,
  removeGeneralAttachment,
  safeGeneralAttachmentName,
} from '../src/host/stores/general-attachments.js'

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
    method, url,
    headers: { host: '127.0.0.1:53276', origin: 'http://127.0.0.1:53276', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
    on(event, listener) { (listeners[event] ??= []).push(listener) },
    destroy() {},
  }
}
function fakeResponse() {
  const response = {
    status: 0, body: '', headers: {}, writableEnded: false, destroyed: false,
    writeHead(status, headers) { response.status = status; response.headers = headers ?? {} },
    end(chunk) { response.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : typeof chunk === 'string' ? chunk : ''; response.writableEnded = true },
  }
  return response
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-general-attachments-'))
try {
  const config = resolveConfig({ libraryDir: join(work, 'lib'), dataDir: join(work, 'data') })
  const general = new GeneralStore(config.generalPath)
  await general.put('session-1', { workspaceId: 'ws-1' })
  const attachmentSettings = new GeneralAttachmentSettingsStore(config.generalAttachmentSettingsPath, config.generalAttachmentsDir)
  let extractedPdfPath = ''
  const handler = createHandler(config, {
    general,
    generalAttachmentSettings: attachmentSettings,
    async generalAttachmentPdfText(path) {
      extractedPdfPath = path
      return JSON.stringify({ pages: [{ page: 1, text: 'PDF 第一页文字' }, { page: 2, text: '' }, { page: 3, text: '第三页文字' }], chars: 14, pageCount: 3 })
    },
  })
  async function call(method, path, body) {
    const response = fakeResponse()
    await handler(fakeRequest(method, path, body), response)
    let json = null
    try { json = JSON.parse(response.body) } catch { json = null }
    return { status: response.status, json, body: response.body, headers: response.headers }
  }

  ok('safe names flatten traversal and keep only one basename',
    safeGeneralAttachmentName('../../secret.pdf') === 'secret.pdf' && safeGeneralAttachmentName('a/b/c.txt') === 'c.txt')
  let refused = false
  try { await listGeneralAttachments(config.generalAttachmentsDir, '../outside') } catch (error) { refused = error?.code === 'invalid-session' }
  ok('a traversal Session id is refused by the store', refused)
  let empty = false
  try { await addGeneralAttachment({ root: config.generalAttachmentsDir, sessionId: 's1', name: 'x.txt', data: Buffer.alloc(0) }) } catch (error) { empty = error?.code === 'empty-file' }
  ok('an empty upload is refused with a classified error', empty)
  const first = await addGeneralAttachment({ root: config.generalAttachmentsDir, sessionId: 's1', name: 'notes.md', data: Buffer.from('hello') })
  const second = await addGeneralAttachment({ root: config.generalAttachmentsDir, sessionId: 's1', name: 'notes.md', data: Buffer.from('hello again') })
  ok('any file type is accepted and duplicate names get a numeric suffix', first.name === 'notes.md' && first.kind === 'text'
    && second.name === 'notes-1.md' && second.bytes === 11, { first, second })
  const evil = await addGeneralAttachment({ root: config.generalAttachmentsDir, sessionId: 's1', name: '../../evil.pdf', data: Buffer.from('%PDF') })
  ok('an upload filename is flattened into the Session directory', evil.name === 'evil.pdf'
    && (await readdir(generalAttachmentDir(config.generalAttachmentsDir, 's1'))).includes('evil.pdf'))
  const list = await listGeneralAttachments(config.generalAttachmentsDir, 's1')
  ok('the library lists the Session files with kind and bytes without a manifest', list.length === 3
    && list.some(item => item.name === 'evil.pdf' && item.kind === 'pdf') && list.some(item => item.name === 'notes-1.md'))
  const names = await readdir(generalAttachmentDir(config.generalAttachmentsDir, 's1'))
  ok('no temporary upload file remains after storing', names.every(name => !name.startsWith('.pdfdesk-upload')), names)
  ok('removing one file leaves the others', (await removeGeneralAttachment({ root: config.generalAttachmentsDir, sessionId: 's1', name: 'evil.pdf' })).removed === true
    && (await listGeneralAttachments(config.generalAttachmentsDir, 's1')).length === 2)
  ok('removing a missing file is idempotent', (await removeGeneralAttachment({ root: config.generalAttachmentsDir, sessionId: 's1', name: 'gone.txt' })).removed === false)

  let result = await call('GET', '/pdfdesk/general/attachments?session=session-1')
  ok('GET lists an empty attachment library through the real handler', result.status === 200 && result.json?.items?.length === 0, result)
  ok('GET also returns the actual per-Session library directory for the panel path', String(result.json?.dir ?? '').endsWith(join('general', 'attachments', 'session-1')), result.json)
  result = await call('POST', '/pdfdesk/general/attachments', {
    sessionId: 'session-1', name: 'hello.txt', data: Buffer.from('hello world').toString('base64'),
  })
  ok('POST stores an arbitrary text file as base64 for that Session', result.status === 200 && result.json?.item?.name === 'hello.txt'
    && result.json?.item?.kind === 'text' && result.json?.item?.bytes === 11, result)
  result = await call('GET', '/pdfdesk/general/attachments?session=session-1')
  ok('GET returns the uploaded attachment metadata', result.status === 200 && result.json?.items?.[0]?.name === 'hello.txt', result.json)
  result = await call('GET', '/pdfdesk/general/attachments/file?session=session-1&name=hello.txt')
  ok('the file route serves the stored bytes inline with a text content type', result.status === 200 && result.body === 'hello world'
    && String(result.headers['content-type'] ?? result.headers['Content-Type'] ?? '').includes('text/plain'), result)
  result = await call('GET', '/pdfdesk/general/attachments/pdf-text?session=session-1&name=hello.txt')
  ok('pdf-text refuses a non-PDF attachment', result.status === 400 && result.json?.error?.code === 'not-pdf', result)
  result = await call('POST', '/pdfdesk/general/attachments', { sessionId: 'session-1', name: 'paper.pdf', data: '%PDF-stub' })
  ok('a PDF attachment can be uploaded for text extraction', result.status === 200 && result.json?.item?.kind === 'pdf', result)
  result = await call('GET', '/pdfdesk/general/attachments/pdf-text?session=session-1&name=paper.pdf')
  ok('pdf-text calls the Host extractor on the stored path and returns non-empty pages with a truncation flag', result.status === 200
    && extractedPdfPath.endsWith(join('general', 'attachments', 'session-1', 'paper.pdf'))
    && result.json?.text?.includes('第 1 页') && result.json.text.includes('PDF 第一页文字')
    && result.json.text.includes('第 3 页') && !result.json.text.includes('第 2 页') && result.json?.truncated === false, result)
  result = await call('GET', '/pdfdesk/general/attachments/pdf-text?session=session-1&name=missing.pdf')
  ok('pdf-text does not extract a missing library file', result.status === 404, result)
  result = await call('GET', '/pdfdesk/general/attachments/remove?session=session-1&name=paper.pdf')
  ok('pdf-text has no bypass for non-GET methods of related endpoints', result.status === 405, result)
  result = await call('POST', '/pdfdesk/general/attachments/remove', { sessionId: 'session-1', name: 'paper.pdf' })
  ok('the temporary test PDF is removed from the library', result.status === 200 && result.json?.removed === true, result)
  result = await call('GET', '/pdfdesk/general/attachments/search?workspaceId=ws-1&q=hello')
  ok('filename search finds the attachment in its Workspace without reading its contents', result.status === 200
    && result.json?.items?.length === 1 && result.json.items[0].sessionId === 'session-1' && result.json.items[0].name === 'hello.txt', result.json)
  result = await call('GET', '/pdfdesk/general/attachments/search?workspaceId=ws-1&q=world')
  ok('filename search does not match text inside the attachment', result.status === 200 && result.json?.items?.length === 0, result.json)
  result = await call('GET', '/pdfdesk/general/attachments/search?workspaceId=ws-2&q=hello')
  ok('filename search is limited to the selected Workspace', result.status === 200 && result.json?.items?.length === 0, result.json)
  result = await call('GET', '/pdfdesk/general/attachments/search?q=hello')
  ok('filename search requires a Workspace', result.status === 400 && result.json?.error?.code === 'invalid-workspace', result)
  result = await call('GET', '/pdfdesk/general/attachments?session=../outside')
  ok('an invalid Session query is a 400 on the public list route', result.status === 400 && result.json?.error?.code === 'invalid-session', result)
  result = await call('POST', '/pdfdesk/general/attachments', { sessionId: 'session-1', name: 'empty.txt' })
  ok('an upload without data is a 400', result.status === 400 && result.json?.error?.code === 'invalid-data', result)
  result = await call('DELETE', '/pdfdesk/general/attachments?session=session-1')
  ok('unsupported attachment methods are 405', result.status === 405, result)
  result = await call('POST', '/pdfdesk/general/attachments/remove', { sessionId: 'session-1', name: 'hello.txt' })
  ok('POST remove deletes the file from its Session library', result.status === 200 && result.json?.removed === true, result)
  result = await call('GET', '/pdfdesk/general/attachments?session=session-1')
  ok('the removed file is gone from the list', result.status === 200 && result.json?.items?.length === 0, result.json)
  result = await call('POST', '/pdfdesk/general/attachments', { sessionId: 'session-1', name: 'a.txt', data: 'aGVsbG8=' })
  ok('a second Session can store its own separate library file', result.status === 200, result)
  result = await call('GET', '/pdfdesk/general/attachments?session=session-2')
  ok('Session libraries do not leak into each other', result.status === 200 && result.json?.items?.length === 0, result.json)

  // The shared attachment root is a persisted Host setting, read at request time.
  result = await call('GET', '/pdfdesk/general/attachment-settings')
  ok('attachment settings default to the config root without a custom selection',
    result.status === 200 && result.json?.root === config.generalAttachmentsDir
      && result.json?.defaultRoot === config.generalAttachmentsDir && result.json?.custom === false, result.json)
  ok('the settings file lives beside the plugin general data, not in a library',
    config.generalAttachmentSettingsPath === join(work, 'data', 'general', 'attachment-settings.json'))
  result = await call('POST', '/pdfdesk/general/attachment-settings', { root: 'relative\\attachments' })
  ok('a relative attachment root is refused without changing the setting', result.status === 400
    && result.json?.error?.code === 'invalid-root' && (await attachmentSettings.currentRoot()) === config.generalAttachmentsDir, result)
  result = await call('POST', '/pdfdesk/general/attachment-settings', { root: '   ' })
  ok('an empty attachment root is refused', result.status === 400 && result.json?.error?.code === 'invalid-root', result)
  const notDirectory = join(work, 'not-a-directory')
  await writeFile(notDirectory, 'file')
  result = await call('POST', '/pdfdesk/general/attachment-settings', { root: notDirectory })
  ok('an existing file cannot be selected as the attachment root', result.status === 400
    && result.json?.error?.code === 'invalid-root', result)
  result = await call('POST', '/pdfdesk/general/attachment-settings', { action: 'nope' })
  ok('unknown attachment setting actions are refused', result.status === 400 && result.json?.error?.code === 'invalid-action', result)

  const alternateRoot = join(work, 'chosen', 'attachment root')
  result = await call('POST', '/pdfdesk/general/attachment-settings', { root: alternateRoot })
  ok('saving an absolute missing directory creates and persists the new shared root', result.status === 200
    && result.json?.root === alternateRoot && result.json?.defaultRoot === config.generalAttachmentsDir
    && result.json?.custom === true && (await stat(alternateRoot)).isDirectory(), result)
  const restarted = new GeneralAttachmentSettingsStore(config.generalAttachmentSettingsPath, config.generalAttachmentsDir)
  ok('the chosen root survives a new settings store instance', (await restarted.describe()).root === alternateRoot
    && (await restarted.describe()).custom === true)
  result = await call('GET', '/pdfdesk/general/attachment-settings')
  ok('GET reports the persisted custom root', result.status === 200 && result.json?.root === alternateRoot
    && result.json?.custom === true, result)

  result = await call('POST', '/pdfdesk/general/attachments', {
    sessionId: 'session-1', name: 'new-root.txt', data: Buffer.from('new root body').toString('base64'),
  })
  ok('an upload after switching roots lands under the new root', result.status === 200
    && (await listGeneralAttachments(alternateRoot, 'session-1')).some(item => item.name === 'new-root.txt')
    && (await listGeneralAttachments(config.generalAttachmentsDir, 'session-1')).some(item => item.name === 'a.txt')
    && !(await listGeneralAttachments(alternateRoot, 'session-1')).some(item => item.name === 'a.txt'), result)
  result = await call('GET', '/pdfdesk/general/attachments?session=session-1')
  ok('the attachment list reports the new directory and only its files', result.status === 200
    && result.json?.dir === join(alternateRoot, 'session-1')
    && result.json?.items?.some(item => item.name === 'new-root.txt')
    && !result.json?.items?.some(item => item.name === 'a.txt'), result.json)
  result = await call('GET', '/pdfdesk/general/attachments/file?session=session-1&name=new-root.txt')
  ok('the file route serves bytes resolved through the new root', result.status === 200 && result.body === 'new root body', result)
  result = await call('GET', '/pdfdesk/general/attachments/search?workspaceId=ws-1&q=new-root')
  ok('attachment filename search reads the new root', result.status === 200
    && result.json?.items?.some(item => item.sessionId === 'session-1' && item.name === 'new-root.txt'), result.json)
  result = await call('POST', '/pdfdesk/general/attachments', {
    sessionId: 'session-1', name: 'new-paper.pdf', data: Buffer.from('%PDF-new-root').toString('base64'),
  })
  result = await call('GET', '/pdfdesk/general/attachments/pdf-text?session=session-1&name=new-paper.pdf')
  ok('PDF text extraction also resolves the file under the new root', result.status === 200
    && extractedPdfPath === join(alternateRoot, 'session-1', 'new-paper.pdf'), { result, extractedPdfPath })

  result = await call('POST', '/pdfdesk/general/attachment-settings', { action: 'reset' })
  ok('reset returns to the config default without moving old files', result.status === 200
    && result.json?.root === config.generalAttachmentsDir && result.json?.custom === false
    && (await listGeneralAttachments(alternateRoot, 'session-1')).some(item => item.name === 'new-root.txt')
    && (await listGeneralAttachments(config.generalAttachmentsDir, 'session-1')).some(item => item.name === 'a.txt'), result)
  const resetStore = new GeneralAttachmentSettingsStore(config.generalAttachmentSettingsPath, config.generalAttachmentsDir)
  ok('reset persists to disk', (await resetStore.describe()).root === config.generalAttachmentsDir
    && (await resetStore.describe()).custom === false)
  result = await call('GET', '/pdfdesk/general/attachments?session=session-1')
  ok('after reset the original default-root attachment is visible again', result.status === 200
    && result.json?.dir === join(config.generalAttachmentsDir, 'session-1')
    && result.json?.items?.some(item => item.name === 'a.txt'), result.json)

  const dialog = readFileSync(new URL('../src/client/features/settings/dialog.js', import.meta.url), 'utf8')
  ok('the settings data tab reads, picks, saves and resets the Host attachment root',
    dialog.includes("request('GET', 'general/attachment-settings')")
      && dialog.includes("clientContext.get('uiWorkspace')")
      && dialog.includes('uiWorkspace.pickDirectory(')
      && dialog.includes("request('POST', 'general/attachment-settings', { action: 'set', root })")
      && dialog.includes("request('POST', 'general/attachment-settings', { action: 'reset' })")
      && dialog.includes("format('settingsGeneralAttachmentHeading')"), dialog.slice(0, 120))
  const attachmentCopyKeys = [
    'settingsGeneralAttachmentHeading', 'settingsGeneralAttachmentHint', 'settingsGeneralAttachmentLoading',
    'settingsGeneralAttachmentCurrent', 'settingsGeneralAttachmentDefault', 'settingsGeneralAttachmentPick',
    'settingsGeneralAttachmentSave', 'settingsGeneralAttachmentReset', 'settingsGeneralAttachmentPlaceholder',
    'settingsGeneralAttachmentMovedNote', 'settingsGeneralAttachmentSaved', 'settingsGeneralAttachmentResetDone',
    'settingsGeneralAttachmentEmpty', 'settingsGeneralAttachmentPickUnavailable', 'settingsGeneralAttachmentFailed',
  ]
  ok('every attachment-root locale key exists in both Chinese and English',
    attachmentCopyKeys.every(key => typeof zh[key] === 'string' && zh[key] !== '' && typeof en[key] === 'string' && en[key] !== ''))
} finally {
  await rm(work, { recursive: true, force: true })
}

if (failures > 0) {
  console.log(`GENERAL ATTACHMENTS FAILED (${failures}/${checks})`)
  process.exit(1)
}
console.log(`general attachments ok (${checks} checks)`)
