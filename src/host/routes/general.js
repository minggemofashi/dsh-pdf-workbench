/**
 * General-conversation registry routes.
 *
 * The browser owns native Session creation (so the same Session stays attached
 * to its Workspace and visible in the native sidebar); this route only keeps
 * the plugin's small ownership tag: which Workspace a native `chat` Session
 * belongs to and whether its first message has been accepted.
 * The same registry carries the plugin-only recycle-bin marker; the native
 * archive set lives in the Workspace service and is mutated by the browser.
 *
 * @module dsh-pdf-workbench/routes/general
 */
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

import { PREFIX, allows } from '../contracts.js'
import {
  ensureGeneralDocumentAttachments,
  removeGeneralDocumentAttachment,
  syncGeneralDocumentAttachment,
} from '../general-document-attachments.js'
import { renderGeneralAnswerHtml, renderGeneralDocumentHtml, renderGeneralDocumentPrintHtml } from '../general-document-html.js'
import { htmlToPdf } from '../chromium-pdf.js'
import { isSameOrigin, readJson, sendBytes } from '../http.js'
import {
  MAX_GENERAL_ATTACHMENT_BYTES,
  addGeneralAttachment,
  generalAttachmentDir,
  listGeneralAttachments,
  readGeneralHtmlManifest,
  removeGeneralAttachment,
  safeGeneralAttachmentName,
} from '../stores/general-attachments.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createGeneralRoutes(context) {
  const { general, config, fail, sendJson, mutationBody, options, activeLibrary, catalog } = context
  const documents = options !== null && options !== undefined ? options.generalDocuments : undefined
  const attachmentSettings = options !== null && options !== undefined ? options.generalAttachmentSettings : undefined
  const SESSION_ID = /^[\w-]{1,80}$/
  const attachmentRoot = async () => attachmentSettings !== null && attachmentSettings !== undefined
    && typeof attachmentSettings.currentRoot === 'function'
    ? await attachmentSettings.currentRoot()
    : config.generalAttachmentsDir
  const syncDocumentHtml = async (sessionId, document) => {
    if (document === null || document === undefined) return
    try {
      const html = await renderGeneralDocumentHtml(document)
      await syncGeneralDocumentAttachment({ root: await attachmentRoot(), sessionId, document, html })
    } catch {
      // The document store stays authoritative; the attachment list repairs a missing file.
    }
  }
  const removeDocumentHtml = async (sessionId, documentId) => {
    try {
      await removeGeneralDocumentAttachment({ root: await attachmentRoot(), sessionId, documentId })
    } catch {
      // Best effort: document removal must still report its primary result.
    }
  }
  const ensureDocumentHtml = async sessionId => {
    if (documents === undefined || documents === null) return
    try {
      const state = await documents.list(sessionId)
      await ensureGeneralDocumentAttachments({
        root: await attachmentRoot(), sessionId, documents: state.documents, render: renderGeneralDocumentHtml,
      })
    } catch {
      // Listing attachments must not depend on renderer success.
    }
  }
  const documentSummary = document => ({
    id: document.id,
    title: document.title,
    questionCount: document.questions.length,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  })
  const documentState = state => ({
    mode: state.mode,
    modeChosen: state.modeChosen === true,
    documents: state.documents.map(documentSummary),
  })
  const documentFailure = (response, error, fallback) => {
    const message = String(error && error.message ? error.message : error)
    const status = message.includes('不存在') ? 404 : message.includes('不合法') ? 400 : 500
    const code = status === 404
      ? message === '文档不存在' ? 'document-not-found' : 'question-not-found'
      : status === 400 ? 'invalid-document' : fallback
    fail(response, status, code, message)
  }
  const htmlUrlFor = (sessionId, documentId) => `${PREFIX}/general/documents/html?session=${encodeURIComponent(sessionId)}&document=${encodeURIComponent(documentId)}`
  const renderAnswer = async value => {
    if (typeof value !== 'string') throw new Error('answerMarkdown 不合法')
    return renderGeneralAnswerHtml(value)
  }
  const renderQuestions = async list => {
    const rendered = []
    for (const raw of Array.isArray(list) ? list : []) {
      const item = raw !== null && typeof raw === 'object' ? raw : {}
      if (typeof item.prompt !== 'string' || item.prompt.trim() === '' || item.prompt.length > 12000) {
        throw new Error('question 不合法')
      }
      const answerHtml = await renderAnswer(item.answerMarkdown === undefined ? '' : item.answerMarkdown)
      rendered.push({ prompt: item.prompt, answerHtml })
    }
    return rendered
  }
  const plainDocumentText = html => String(html ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/giu, ' ')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/giu, ' ').replace(/&amp;/giu, '&').replace(/&lt;/giu, '<').replace(/&gt;/giu, '>')
    .replace(/&quot;/giu, '"').replace(/&#39;|&#x27;/giu, "'")
    .replace(/\s+/gu, ' ').trim()
  const contentSnippet = (text, query) => {
    const at = text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase())
    if (at < 0) return ''
    const start = Math.max(0, at - 48)
    const end = Math.min(text.length, at + query.length + 72)
    return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
  }

  return [
    {
      path: `${PREFIX}/general/sessions`,
      async handler(request, response) {
        if (!allows(request, response, 'GET', 'POST')) return
        if (general === undefined || general === null) {
          fail(response, 503, 'unavailable', '通用会话注册表不可用')
          return
        }
        if (request.method === 'GET') {
          const entries = Object.entries(await general.list()).map(([id, entry]) => ({ sessionId: id, ...entry }))
          sendJson(response, 200, { ok: true, version: 1, sessions: entries })
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const sessionId = typeof record.sessionId === 'string' ? record.sessionId : ''
        if (!/^[\w-]{1,80}$/.test(sessionId)) {
          fail(response, 400, 'invalid-session', 'sessionId 不合法')
          return
        }
        const value = {}
        if (record.workspaceId !== undefined) value.workspaceId = record.workspaceId
        if (record.cwd !== undefined) value.cwd = record.cwd
        if (record.startedAt !== undefined) value.startedAt = record.startedAt
        if (record.trashedAt !== undefined) value.trashedAt = record.trashedAt
        try {
          const entry = await general.put(sessionId, value)
          if (typeof options?.generalSessionsChanged === 'function') await options.generalSessionsChanged(sessionId)
          sendJson(response, 200, {
            ok: true,
            sessionId,
            ...entry,
            sessions: Object.entries(await general.list()).map(([id, stored]) => ({ sessionId: id, ...stored })),
          })
        } catch (error) {
          fail(response, 400, 'invalid-general-session', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/library-overview`,
      async handler(request, response) {
        if (!allows(request, response, 'GET')) return
        try {
          const library = await activeLibrary()
          if (library === null || library === undefined) {
            sendJson(response, 200, { ok: true, library: null, books: [] })
            return
          }
          const fresh = await catalog(false)
          const books = (Array.isArray(fresh?.books) ? fresh.books : []).slice(0, 200).map(book => ({
            id: String(book?.id ?? ''),
            title: String(book?.title ?? book?.id ?? ''),
            author: typeof book?.author === 'string' ? book.author : '',
            format: typeof book?.format === 'string' ? book.format : '',
            whole: book?.whole === true,
            loose: book?.loose === true,
            chapters: (Array.isArray(book?.chapters) ? book.chapters : []).slice(0, 200).map(chapter => ({
              code: String(chapter?.code ?? ''),
              title: String(chapter?.title ?? chapter?.name ?? ''),
            })),
          }))
          sendJson(response, 200, {
            ok: true,
            library: { id: String(library.id ?? ''), name: String(library.name ?? '') },
            books,
          })
        } catch (error) {
          fail(response, 500, 'library-overview-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/web-status`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        const provider = (url.searchParams.get('provider') ?? '').trim()
        if (provider.length > 100) {
          fail(response, 400, 'invalid-provider', 'provider 不合法')
          return
        }
        const probe = options !== null && options !== undefined && typeof options.generalWebStatus === 'function'
          ? options.generalWebStatus
          : null
        if (probe === null) {
          sendJson(response, 200, { ok: true, provider, search: null, fetch: null, known: false })
          return
        }
        try {
          const status = await probe(provider)
          sendJson(response, 200, {
            ok: true, provider,
            search: typeof status?.search === 'boolean' ? status.search : null,
            fetch: typeof status?.fetch === 'boolean' ? status.fetch : null,
            known: status?.known === true,
          })
        } catch (error) {
          fail(response, 500, 'web-status-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/model-capabilities`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        const provider = (url.searchParams.get('provider') ?? '').trim()
        const model = (url.searchParams.get('model') ?? '').trim()
        if (provider.length > 200 || model.length > 200) {
          fail(response, 400, 'invalid-model', '模型标识不合法')
          return
        }
        const probe = options !== null && options !== undefined && typeof options.generalModelCapabilities === 'function'
          ? options.generalModelCapabilities
          : null
        if (probe === null || provider === '' || model === '') {
          sendJson(response, 200, { ok: true, provider, model, known: false, inputModalities: null })
          return
        }
        try {
          const status = await probe(provider, model)
          const list = Array.isArray(status?.inputModalities)
            ? [...new Set(status.inputModalities.filter(value => value === 'text' || value === 'image'))]
            : null
          const known = status?.known === true && list !== null
          sendJson(response, 200, {
            ok: true, provider, model, known,
            inputModalities: known ? list : null,
          })
        } catch (error) {
          fail(response, 500, 'model-capabilities-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/trash/clear`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        if (general === undefined || general === null) {
          fail(response, 503, 'unavailable', '通用会话注册表不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const workspaceId = typeof record.workspaceId === 'string' ? record.workspaceId : ''
        if (workspaceId.trim() === '' || workspaceId.length > 200) {
          fail(response, 400, 'invalid-workspace', 'workspaceId 不合法')
          return
        }
        try {
          const removed = await general.clearTrash(workspaceId)
          if (typeof options?.generalSessionsChanged === 'function') await options.generalSessionsChanged(workspaceId)
          sendJson(response, 200, {
            ok: true,
            removed,
            sessions: Object.entries(await general.list()).map(([id, stored]) => ({ sessionId: id, ...stored })),
          })
        } catch (error) {
          fail(response, 400, 'clear-trash-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/attachment-settings`,
      async handler(request, response) {
        if (!allows(request, response, 'GET', 'POST')) return
        if (attachmentSettings === undefined || attachmentSettings === null || typeof attachmentSettings.describe !== 'function') {
          fail(response, 503, 'unavailable', '通用附件设置不可用')
          return
        }
        if (request.method === 'GET') {
          try {
            sendJson(response, 200, { ok: true, ...await attachmentSettings.describe() })
          } catch (error) {
            fail(response, 500, 'attachment-settings-read-failed', String(error && error.message ? error.message : error))
          }
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}
        if (record.action !== undefined && record.action !== 'set' && record.action !== 'reset') {
          fail(response, 400, 'invalid-action', 'action 只能是 set 或 reset')
          return
        }
        try {
          const state = record.action === 'reset'
            ? await attachmentSettings.resetRoot()
            : await attachmentSettings.setRoot(record.root)
          sendJson(response, 200, { ok: true, ...state })
        } catch (error) {
          const code = error !== null && error !== undefined ? error.code : ''
          fail(response, code === 'invalid-root' ? 400 : 500, code === 'invalid-root' ? 'invalid-root' : 'attachment-settings-save-failed',
            String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/attachments`,
      async handler(request, response, url) {
        if (request.method === 'GET') {
          const sessionId = url.searchParams.get('session') ?? ''
          try {
            await ensureDocumentHtml(sessionId)
            const root = await attachmentRoot()
            const dir = generalAttachmentDir(root, sessionId)
            const generated = await readGeneralHtmlManifest(dir)
            const ownerByName = new Map(Object.entries(generated).map(([documentId, entry]) => [entry.name, documentId]))
            const items = (await listGeneralAttachments(root, sessionId)).map(item => {
              const documentId = ownerByName.get(item.name)
              return documentId === undefined ? item : { ...item, generated: true, documentId }
            })
            sendJson(response, 200, { ok: true, sessionId, dir, items })
          } catch (error) {
            fail(response, error && error.code === 'invalid-session' ? 400 : 500, error && error.code === 'invalid-session' ? 'invalid-session' : 'attachment-list-failed', String(error && error.message ? error.message : error))
          }
          return
        }
        if (request.method !== 'POST') {
          fail(response, 405, 'method-not-allowed', '这个接口只接受 GET 或 POST')
          return
        }
        if (!isSameOrigin(request)) {
          fail(response, 403, 'cross-origin', '拒绝跨站写入')
          return
        }
        let body
        try {
          body = await readJson(request, 80 * 1024 * 1024)
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        const record = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}
        const sessionId = typeof record.sessionId === 'string' ? record.sessionId : ''
        if (!/^[\w-]{1,80}$/.test(sessionId)) {
          fail(response, 400, 'invalid-session', 'sessionId 不合法')
          return
        }
        if (typeof record.name !== 'string' || record.name.trim() === '') {
          fail(response, 400, 'invalid-name', '缺少附件文件名')
          return
        }
        if (typeof record.data !== 'string' || record.data === '') {
          fail(response, 400, 'invalid-data', '缺少附件内容')
          return
        }
        const bytes = Buffer.from(record.data, 'base64')
        if (bytes.byteLength > MAX_GENERAL_ATTACHMENT_BYTES) {
          fail(response, 413, 'too-large', '附件超过 50 MB')
          return
        }
        try {
          const root = await attachmentRoot()
          const item = await addGeneralAttachment({
            root,
            sessionId,
            name: record.name,
            data: bytes,
          })
          sendJson(response, 200, { ok: true, sessionId, item })
        } catch (error) {
          const code = error !== null && error !== undefined ? error.code : ''
          fail(response, code === 'too-large' ? 413 : code === 'invalid-session' || code === 'invalid-data' || code === 'empty-file' ? 400 : 500,
            code === 'too-large' ? 'too-large' : code === 'empty-file' ? 'empty-file' : code === 'invalid-session' ? 'invalid-session' : 'attachment-add-failed',
            String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/attachments/search`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        if (general === undefined || general === null) {
          fail(response, 503, 'unavailable', '通用会话注册表不可用')
          return
        }
        const workspaceId = (url.searchParams.get('workspaceId') ?? '').trim()
        const query = (url.searchParams.get('q') ?? '').trim()
        if (workspaceId === '' || workspaceId.length > 200) {
          fail(response, 400, 'invalid-workspace', 'workspaceId 不合法')
          return
        }
        if (query === '' || query.length > 200) {
          sendJson(response, 200, { ok: true, items: [] })
          return
        }
        try {
          const needle = query.toLocaleLowerCase()
          const items = []
          const root = await attachmentRoot()
          for (const [sessionId, entry] of Object.entries(await general.list())) {
            if (entry.workspaceId !== workspaceId || (typeof entry.trashedAt === 'number' && entry.trashedAt > 0)) continue
            const files = await listGeneralAttachments(root, sessionId)
            for (const file of files) {
              if (String(file.name).toLocaleLowerCase().includes(needle)) items.push({ sessionId, name: file.name })
            }
          }
          items.sort((left, right) => left.sessionId.localeCompare(right.sessionId) || left.name.localeCompare(right.name))
          sendJson(response, 200, { ok: true, items })
        } catch (error) {
          fail(response, 500, 'attachment-search-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/attachments/pdf-text`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        const sessionId = url.searchParams.get('session') ?? ''
        const name = url.searchParams.get('name') ?? ''
        try {
          const root = await attachmentRoot()
          const items = await listGeneralAttachments(root, sessionId)
          const item = items.find(entry => entry.name === name)
          if (item === undefined) {
            fail(response, 404, 'attachment-not-found', '附件不存在')
            return
          }
          if (item.kind !== 'pdf') {
            fail(response, 400, 'not-pdf', '只能提取 PDF 附件的文字')
            return
          }
          const extract = options !== null && options !== undefined && typeof options.generalAttachmentPdfText === 'function'
            ? options.generalAttachmentPdfText
            : null
          if (extract === null) {
            fail(response, 503, 'pdf-text-unavailable', '当前宿主无法提取 PDF 文字')
            return
          }
          const raw = await extract(join(generalAttachmentDir(root, sessionId), item.name))
          const parsed = JSON.parse(String(raw))
          const pages = Array.isArray(parsed.pages) ? parsed.pages : []
          const chunks = []
          let chars = 0
          let truncated = false
          const ceiling = 64 * 1024
          for (const page of pages) {
            if (page === null || typeof page !== 'object' || typeof page.text !== 'string' || page.text.trim() === '') continue
            const piece = `第 ${page.page} 页\n${page.text.trim()}`
            const remaining = ceiling - chars
            if (remaining <= 0) { truncated = true; break }
            if (piece.length > remaining) {
              chunks.push(`${piece.slice(0, remaining)}\n（后面截断）`)
              chars = ceiling
              truncated = true
              break
            }
            chunks.push(piece)
            chars += piece.length
          }
          const text = chunks.join('\n\n')
          if (text === '') {
            fail(response, 422, 'pdf-no-text', 'PDF 没有可提取的文字层（可能是扫描件）')
            return
          }
          sendJson(response, 200, { ok: true, text, truncated, pages: pages.length, chars })
        } catch (error) {
          fail(response, 500, 'pdf-text-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/attachments/file`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        const sessionId = url.searchParams.get('session') ?? ''
        const name = safeGeneralAttachmentName(url.searchParams.get('name') ?? '')
        try {
          const dir = generalAttachmentDir(await attachmentRoot(), sessionId)
          const body = await readFile(join(dir, name))
          const extension = extname(name).slice(1).toLowerCase()
          const type = extension === 'pdf'
            ? 'application/pdf'
            : extension === 'png' ? 'image/png'
              : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg'
                : extension === 'webp' ? 'image/webp'
                  : extension === 'gif' ? 'image/gif'
                    : extension === 'bmp' ? 'image/bmp'
                      : extension === 'svg' ? 'image/svg+xml'
                        : extension === 'txt' || extension === 'md' ? 'text/plain; charset=utf-8'
                          : extension === 'html' || extension === 'htm' ? 'text/html; charset=utf-8'
                            : 'application/octet-stream'
          sendBytes(response, 200, body, type, `inline; filename*=UTF-8''${encodeURIComponent(name)}`)
        } catch (error) {
          if (error && error.code === 'invalid-session') {
            fail(response, 400, 'invalid-session', 'sessionId 不合法')
            return
          }
          fail(response, 404, 'missing-file', '找不到这个附件')
        }
      },
    },
    {
      path: `${PREFIX}/general/attachments/remove`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' ? body : {}
        const sessionId = typeof record.sessionId === 'string' ? record.sessionId : ''
        const name = typeof record.name === 'string' ? record.name : ''
        if (!/^[\w-]{1,80}$/.test(sessionId) || name.trim() === '') {
          fail(response, 400, 'invalid-body', '附件参数不完整')
          return
        }
        try {
          const result = await removeGeneralAttachment({ root: await attachmentRoot(), sessionId, name })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, error && error.code === 'invalid-session' ? 400 : 500, 'attachment-remove-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/documents/search`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        if (documents === undefined || documents === null || general === undefined || general === null) {
          fail(response, 503, 'unavailable', '问题文档检索不可用')
          return
        }
        const workspaceId = url.searchParams.get('workspaceId') ?? ''
        const query = (url.searchParams.get('q') ?? '').trim().slice(0, 80)
        if (workspaceId === '' || workspaceId.length > 200) {
          fail(response, 400, 'invalid-workspace', 'workspaceId 不合法')
          return
        }
        if (query === '') {
          sendJson(response, 200, { ok: true, items: [], truncated: false })
          return
        }
        try {
          const needle = query.toLocaleLowerCase()
          const entries = await general.list()
          const items = []
          let truncated = false
          for (const [sessionId, entry] of Object.entries(entries)) {
            if (entry.workspaceId !== workspaceId || entry.trashedAt !== null) continue
            const state = await documents.list(sessionId)
            for (const document of state.documents) {
              for (let index = 0; index < document.questions.length; index += 1) {
                const question = document.questions[index]
                const plain = plainDocumentText(question.answerHtml)
                const title = document.title.includes(query) ? document.title : ''
                const candidate = `${document.title} ${question.prompt} ${plain}`
                if (!candidate.toLocaleLowerCase().includes(needle)) continue
                const snippet = contentSnippet(question.prompt, query)
                  || contentSnippet(plain, query) || title || plain.slice(0, 120)
                items.push({
                  sessionId, documentId: document.id, documentTitle: document.title,
                  questionId: question.id, questionNumber: index + 1, snippet,
                })
                if (items.length >= 60) { truncated = true; break }
              }
              if (items.length >= 60) break
            }
            if (items.length >= 60) break
          }
          sendJson(response, 200, { ok: true, items, truncated })
        } catch (error) {
          fail(response, 500, 'documents-search-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/general/documents`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET', 'POST')) return
        if (documents === undefined || documents === null) {
          fail(response, 503, 'unavailable', '问题文档存储不可用')
          return
        }
        if (request.method === 'GET') {
          const sessionId = url.searchParams.get('session') ?? ''
          if (!SESSION_ID.test(sessionId)) {
            fail(response, 400, 'invalid-session', 'sessionId 不合法')
            return
          }
          try {
            const state = await documents.list(sessionId)
            const documentId = url.searchParams.get('document') ?? ''
            if (documentId !== '') {
              const document = state.documents.find(item => item.id === documentId)
              if (document === undefined) {
                fail(response, 404, 'document-not-found', '文档不存在')
                return
              }
              sendJson(response, 200, {
                ok: true,
                sessionId,
                mode: state.mode,
                modeChosen: state.modeChosen === true,
                document,
                htmlUrl: htmlUrlFor(sessionId, document.id),
              })
              return
            }
            sendJson(response, 200, { ok: true, sessionId, ...documentState(state) })
          } catch (error) {
            documentFailure(response, error, 'documents-list-failed')
          }
          return
        }
        const body = await mutationBody(request, response, 4 * 1024 * 1024)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}
        const sessionId = typeof record.sessionId === 'string' ? record.sessionId : ''
        const action = typeof record.action === 'string' ? record.action : ''
        const documentId = typeof record.documentId === 'string' ? record.documentId : ''
        if (!SESSION_ID.test(sessionId)) {
          fail(response, 400, 'invalid-session', 'sessionId 不合法')
          return
        }
        if (!['set-mode', 'create', 'rename', 'add-question', 'update-question', 'remove-question', 'remove-document', 'set-map'].includes(action)) {
          fail(response, 400, 'invalid-action', 'action 不合法')
          return
        }
        if (action !== 'set-mode' && action !== 'create' && documentId.trim() === '') {
          fail(response, 400, 'invalid-document', '缺少 documentId')
          return
        }
        try {
          let changed
          if (action === 'set-mode') {
            changed = await documents.setMode(sessionId, record.mode)
            const state = await documents.list(sessionId)
            sendJson(response, 200, { ok: true, sessionId, ...documentState(state) })
            return
          }
          if (action === 'create') {
            const list = Array.isArray(record.questions)
              ? record.questions
              : record.prompt === undefined && record.answerMarkdown === undefined ? [] : [record]
            if (list.length > 200) throw new Error('questions 不合法')
            const broken = list.find(item => item !== null && typeof item === 'object' && item.answerMarkdown !== undefined && typeof item.answerMarkdown !== 'string')
            if (broken !== undefined) throw new Error('answerMarkdown 不合法')
            const rendered = await renderQuestions(list)
            const document = await documents.createDocument(sessionId, { title: record.title })
            try {
              for (const question of rendered) await documents.addQuestion(sessionId, document.id, question)
              if (record.map !== undefined) await documents.setDocumentMap(sessionId, document.id, record.map)
            } catch (error) {
              await documents.removeDocument(sessionId, document.id)
              throw error
            }
            const state = await documents.list(sessionId)
            const created = state.documents.find(item => item.id === document.id)
            await syncDocumentHtml(sessionId, created)
            sendJson(response, 200, { ok: true, sessionId, ...documentState(state), document: created, htmlUrl: htmlUrlFor(sessionId, created.id) })
            return
          }
          if (action === 'rename') {
            changed = await documents.renameDocument(sessionId, documentId, record.title)
          } else if (action === 'add-question') {
            if (record.answerMarkdown !== undefined && typeof record.answerMarkdown !== 'string') throw new Error('answerMarkdown 不合法')
            const answerHtml = await renderAnswer(record.answerMarkdown === undefined ? '' : record.answerMarkdown)
            changed = (await documents.addQuestion(sessionId, documentId, { prompt: record.prompt, answerHtml })).document
          } else if (action === 'update-question') {
            const questionId = typeof record.questionId === 'string' ? record.questionId : ''
            if (questionId.trim() === '') throw new Error('questionId 不合法')
            const patch = {}
            if (record.prompt !== undefined) patch.prompt = record.prompt
            if (record.answerMarkdown !== undefined) patch.answerHtml = await renderAnswer(record.answerMarkdown)
            if (Object.keys(patch).length === 0) throw new Error('question 不合法')
            changed = await documents.updateQuestion(sessionId, documentId, questionId, patch)
          } else if (action === 'remove-question') {
            const questionId = typeof record.questionId === 'string' ? record.questionId : ''
            if (questionId.trim() === '') throw new Error('questionId 不合法')
            changed = (await documents.removeQuestion(sessionId, documentId, questionId)).document
          } else if (action === 'remove-document') {
            const removed = await documents.removeDocument(sessionId, documentId)
            if (removed) await removeDocumentHtml(sessionId, documentId)
            const state = await documents.list(sessionId)
            sendJson(response, 200, { ok: true, sessionId, removed, ...documentState(state) })
            return
          } else if (action === 'set-map') {
            changed = await documents.setDocumentMap(sessionId, documentId, record.map)
          }
          await syncDocumentHtml(sessionId, changed)
          const state = await documents.list(sessionId)
          sendJson(response, 200, {
            ok: true,
            sessionId,
            ...documentState(state),
            document: changed,
            htmlUrl: htmlUrlFor(sessionId, changed.id),
          })
        } catch (error) {
          documentFailure(response, error, 'documents-save-failed')
        }
      },
    },
    {
      path: `${PREFIX}/general/documents/html`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        if (documents === undefined || documents === null) {
          fail(response, 503, 'unavailable', '问题文档存储不可用')
          return
        }
        const sessionId = url.searchParams.get('session') ?? ''
        const documentId = url.searchParams.get('document') ?? ''
        if (!SESSION_ID.test(sessionId) || documentId.trim() === '') {
          fail(response, 400, 'invalid-session', 'sessionId 或 documentId 不合法')
          return
        }
        try {
          const state = await documents.list(sessionId)
          const document = state.documents.find(item => item.id === documentId)
          if (document === undefined) {
            fail(response, 404, 'document-not-found', '文档不存在')
            return
          }
          const html = await renderGeneralDocumentHtml(document)
          const body = Buffer.from(html, 'utf8')
          response.writeHead(200, {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'content-length': body.length,
            // The general chat's document tab embeds this page in a same-origin
            // iframe; `frame-ancestors 'none'` made the whole iframe blank.
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
          })
          response.end(body)
        } catch (error) {
          documentFailure(response, error, 'document-html-failed')
        }
      },
    },
    {
      path: `${PREFIX}/general/documents/pdf`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        if (documents === undefined || documents === null) {
          fail(response, 503, 'unavailable', '问题文档存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}
        const sessionId = typeof record.sessionId === 'string' ? record.sessionId : ''
        const documentId = typeof record.documentId === 'string' ? record.documentId : ''
        if (!SESSION_ID.test(sessionId) || documentId.trim() === '') {
          fail(response, 400, 'invalid-document', 'sessionId 或 documentId 不合法')
          return
        }
        try {
          const state = await documents.list(sessionId)
          const document = state.documents.find(item => item.id === documentId)
          if (document === undefined) {
            fail(response, 404, 'document-not-found', '文档不存在')
            return
          }
          const html = await renderGeneralDocumentPrintHtml(document)
          const pdf = await htmlToPdf(html)
          const title = String(document.title ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/gu, ' ').trim().slice(0, 80) || '问题集'
          const name = `${title}.pdf`
          const encoded = encodeURIComponent(name).replace(/[!'()*]/gu, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
          sendBytes(response, 200, pdf, 'application/pdf', `attachment; filename="questions.pdf"; filename*=UTF-8''${encoded}`)
        } catch (error) {
          const code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : ''
          const message = String(error && error.message ? error.message : error)
          if (code === 'no-browser') fail(response, 503, code, message)
          else if (code === 'timeout') fail(response, 504, code, message)
          else fail(response, 500, 'pdf-export-failed', message)
        }
      },
    },
  ]
}
