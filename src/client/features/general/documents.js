/**
 * Client transport for per-Session question-HTML documents (G5).
 *
 * The Host remains the only writer of `documents.json` and the only renderer
 * of answer Markdown. This module lists/loads documents, persists the
 * ordinary/question-html mode, and applies one confirmed document payload
 * idempotently (a reopened chat replays the same native response, so matching
 * questions must not be appended twice).
 *
 * @module dsh-pdf-workbench/client/features/general/documents
 */
import { ENDPOINT, request } from '../../shared/api.js'

    function queryOf(sessionId, documentId) {
      const base = `general/documents?session=${encodeURIComponent(sessionId)}`
      return documentId === '' ? base : `${base}&document=${encodeURIComponent(documentId)}`
    }

    /**
     * Load the lightweight Session state, then each document's full questions.
     * The Host list endpoint intentionally omits full answers.
     * @param {string} sessionId - native Session id.
     * @returns {Promise<{mode: 'ordinary'|'question-html', modeChosen: boolean, documents: Array<object>}>} state.
     */
    async function loadGeneralQuestionState(sessionId) {
      if (typeof sessionId !== 'string' || sessionId === '') return { mode: 'ordinary', modeChosen: false, documents: [] }
      const listed = await request('GET', queryOf(sessionId, ''))
      const summaries = Array.isArray(listed.documents) ? listed.documents : []
      const documents = []
      for (const summary of summaries) {
        if (summary === null || typeof summary !== 'object' || typeof summary.id !== 'string') continue
        const payload = await request('GET', queryOf(sessionId, summary.id))
        if (payload.document !== null && typeof payload.document === 'object') documents.push(payload.document)
      }
      return {
        mode: listed.mode === 'question-html' ? 'question-html' : 'ordinary',
        modeChosen: listed.modeChosen === true,
        documents,
      }
    }

    /**
     * Persist the per-Session choice and return the lightweight state shape.
     * @param {string} sessionId - native Session id.
     * @param {'ordinary'|'question-html'} mode - chosen answering/organizing mode.
     * @returns {Promise<{mode: string, modeChosen: boolean, documents: Array<object>}>} state.
     */
    async function setGeneralQuestionMode(sessionId, mode) {
      const payload = await request('POST', 'general/documents', { action: 'set-mode', sessionId, mode })
      return {
        mode: payload.mode === 'question-html' ? 'question-html' : 'ordinary',
        modeChosen: payload.modeChosen === true,
        documents: Array.isArray(payload.documents) ? payload.documents : [],
      }
    }

    /**
     * Search rendered question-HTML prompts/answers across active Sessions of
     * one Workspace. Snippets are plain text produced by the Host.
     * @param {string} workspaceId - selected Workspace.
     * @param {string} query - keyword.
     * @returns {Promise<Array<{sessionId: string, documentId: string, documentTitle: string, questionId: string, questionNumber: number, snippet: string}>>} matches.
     */
    async function searchGeneralQuestionDocuments(workspaceId, query) {
      const text = typeof query === 'string' ? query.trim() : ''
      if (typeof workspaceId !== 'string' || workspaceId === '' || text === '') return []
      const payload = await request('GET', `general/documents/search?workspaceId=${encodeURIComponent(workspaceId)}&q=${encodeURIComponent(text.slice(0, 80))}`)
      return Array.isArray(payload.items) ? payload.items.filter(item => item !== null && typeof item === 'object') : []
    }

    function mapForQuestions(map, questionIds) {
      if (map === null || typeof map !== 'object' || !Array.isArray(map.keywords)) return null
      const keywords = []
      const oldToNew = new Map()
      for (let index = 0; index < map.keywords.length; index += 1) {
        const keyword = map.keywords[index]
        if (keyword === null || typeof keyword !== 'object') continue
        const linked = []
        for (const ordinal of Array.isArray(keyword.questions) ? keyword.questions : []) {
          const id = Number.isInteger(ordinal) ? questionIds[ordinal] : ''
          if (typeof id === 'string' && id !== '' && !linked.includes(id)) linked.push(id)
        }
        if (linked.length === 0 || typeof keyword.label !== 'string' || keyword.label.trim() === '') continue
        oldToNew.set(index, keywords.length)
        keywords.push({ label: keyword.label, questions: linked })
      }
      if (keywords.length === 0) return null
      const relations = []
      for (const relation of Array.isArray(map.relations) ? map.relations : []) {
        if (relation === null || typeof relation !== 'object') continue
        const from = oldToNew.get(relation.from)
        const to = oldToNew.get(relation.to)
        if (from === undefined || to === undefined || from === to) continue
        relations.push({
          from,
          to,
          ...(typeof relation.label === 'string' && relation.label.trim() !== '' ? { label: relation.label } : {}),
        })
      }
      return { keywords, relations }
    }

    /**
     * Refresh only one question's star-map keywords while preserving the rest
     * of the document. Existing keyword ids stay stable so surviving relation
     * lines keep their labels; relations touching a dropped keyword disappear.
     * @param {object} document - current Host document, including optional map.
     * @param {string} questionId - updated question id.
     * @param {string[]} keywords - new short labels proposed for this question.
     * @returns {{keywords: Array<object>, relations: Array<object>} | null} map payload, or null when no map exists.
     */
    function updatedGeneralQuestionMap(document, questionId, keywords) {
      if (document === null || typeof document !== 'object' || document.map === null || typeof document.map !== 'object'
        || !Array.isArray(document.map.keywords) || typeof questionId !== 'string' || questionId === '') return null
      const labels = []
      for (const value of Array.isArray(keywords) ? keywords : []) {
        const label = typeof value === 'string' ? value.trim().slice(0, 40) : ''
        if (label !== '' && !labels.some(existing => existing.toLocaleLowerCase() === label.toLocaleLowerCase())) labels.push(label)
        if (labels.length >= 4) break
      }
      if (labels.length === 0) return null
      const next = []
      for (const keyword of document.map.keywords) {
        if (keyword === null || typeof keyword !== 'object' || typeof keyword.id !== 'string' || typeof keyword.label !== 'string') continue
        const linked = (Array.isArray(keyword.questions) ? keyword.questions : []).filter(id => typeof id === 'string' && id !== questionId && id !== '')
        if (linked.length > 0) next.push({ id: keyword.id, label: keyword.label, questions: linked })
      }
      for (const label of labels) {
        const existing = next.find(keyword => keyword.label.toLocaleLowerCase() === label.toLocaleLowerCase())
        if (existing !== undefined) {
          if (!existing.questions.includes(questionId)) existing.questions.push(questionId)
        } else if (next.length < 16) {
          next.push({ label, questions: [questionId] })
        }
      }
      if (next.length === 0) return null
      const ids = new Set(next.filter(keyword => typeof keyword.id === 'string').map(keyword => keyword.id))
      const relations = (Array.isArray(document.map.relations) ? document.map.relations : [])
        .filter(relation => relation !== null && typeof relation === 'object' && ids.has(relation.from) && ids.has(relation.to))
        .map(relation => ({ ...relation }))
      return { keywords: next, relations }
    }

    /**
     * Apply one confirmed answer payload. If an existing document already
     * contains every confirmed prompt, return it instead of adding duplicates.
     * The model echoes the chosen `targetDocumentId`: `new` always creates a
     * second document unless that same response is being replayed, an existing
     * id adds only missing prompts to that document, and an omitted target
     * keeps the earlier preferred/first-document behaviour.
     * @param {string} sessionId - owning native Session.
     * @param {{title: string, questions: Array<{prompt: string, answerMarkdown: string}>, map?: object,
     *   targetDocumentId?: string}} payload - parsed document response.
     * @param {string} [preferredDocumentId] - currently open/first document.
     * @returns {Promise<{document: object, reused: boolean, created: boolean}>} saved document.
     */
    async function saveGeneralQuestionDocument(sessionId, payload, preferredDocumentId) {
      const state = await loadGeneralQuestionState(sessionId)
      const wanted = Array.isArray(payload?.questions) ? payload.questions : []
      if (wanted.length === 0) throw new Error('没有可保存的问题')
      const requestedTarget = payload?.targetDocumentId === 'new' || typeof payload?.targetDocumentId === 'string' && payload.targetDocumentId.trim() !== ''
        ? payload.targetDocumentId.trim() : ''
      if (requestedTarget !== '' && requestedTarget !== 'new') {
        const named = state.documents.find(document => document.id === requestedTarget)
        if (named === undefined) throw new Error('目标文档不存在')
      }
      const containsEveryPrompt = document => {
        const prompts = new Set(document.questions.map(question => question.prompt))
        return wanted.every(question => prompts.has(question.prompt))
      }
      if (requestedTarget === '' || requestedTarget === 'new') {
        const existing = state.documents.find(containsEveryPrompt)
        if (existing !== undefined) return { document: existing, reused: true, created: false }
      }
      if (requestedTarget === '' && state.documents.length > 1) throw new Error('缺少目标文档')
      const target = requestedTarget === ''
        ? state.documents.find(document => document.id === preferredDocumentId) ?? state.documents[0] ?? null
        : requestedTarget === 'new'
          ? null
          : state.documents.find(document => document.id === requestedTarget) ?? null
      if (requestedTarget !== '' && requestedTarget !== 'new' && target === null) throw new Error('目标文档不存在')
      if (target !== null && containsEveryPrompt(target)) return { document: target, reused: true, created: false }
      let document
      let ids
      let created = false
      if (target === null) {
        const saved = await request('POST', 'general/documents', {
          action: 'create', sessionId, title: payload.title,
          questions: wanted.map(question => ({ prompt: question.prompt, answerMarkdown: question.answerMarkdown })),
        })
        document = saved.document
        ids = document.questions.map(question => question.id)
        created = true
      } else {
        document = target
        const known = new Map(target.questions.map(question => [question.prompt, question.id]))
        ids = []
        for (const question of wanted) {
          if (known.has(question.prompt)) {
            ids.push(known.get(question.prompt))
            continue
          }
          const before = new Set(document.questions.map(item => item.id))
          const saved = await request('POST', 'general/documents', {
            action: 'add-question', sessionId, documentId: target.id,
            prompt: question.prompt, answerMarkdown: question.answerMarkdown,
          })
          document = saved.document
          const added = document.questions.find(item => !before.has(item.id) && item.prompt === question.prompt)
            ?? document.questions.find(item => !before.has(item.id))
          if (added !== undefined) {
            ids.push(added.id)
            known.set(question.prompt, added.id)
          }
        }
      }
      const map = mapForQuestions(payload.map, ids)
      if (map !== null) {
        try {
          const saved = await request('POST', 'general/documents', { action: 'set-map', sessionId, documentId: document.id, map })
          if (saved.document !== null && typeof saved.document === 'object') document = saved.document
        } catch {
          // The answers are already durable; map metadata is optional.
        }
      }
      return { document, reused: false, created }
    }

    /**
     * Rename one document in place; only its visible title changes.
     * @param {string} sessionId - owning Session.
     * @param {string} documentId - document to rename.
     * @param {string} title - new non-empty visible title.
     * @returns {Promise<object>} updated document.
     */
    async function renameGeneralQuestionDocument(sessionId, documentId, title) {
      const payload = await request('POST', 'general/documents', { action: 'rename', sessionId, documentId, title })
      if (payload.document === null || typeof payload.document !== 'object') throw new Error('没有返回文档')
      return payload.document
    }

    /**
     * Remove one question from the HTML document only. Chat history and other
     * questions are untouched; the updated document is returned.
     * @param {string} sessionId - owning Session.
     * @param {string} documentId - document to update.
     * @param {string} questionId - stable question id to remove.
     * @returns {Promise<object>} updated document.
     */
    async function removeGeneralQuestionFromDocument(sessionId, documentId, questionId) {
      const payload = await request('POST', 'general/documents', {
        action: 'remove-question', sessionId, documentId, questionId,
      })
      if (payload.document === null || typeof payload.document !== 'object') throw new Error('没有返回文档')
      return payload.document
    }

    /**
     * Remove one question-HTML document. The native chat/Session is untouched.
     * @param {string} sessionId - owning Session.
     * @param {string} documentId - document to remove.
     * @returns {Promise<boolean>} whether it was removed.
     */
    async function removeGeneralQuestionDocument(sessionId, documentId) {
      const payload = await request('POST', 'general/documents', { action: 'remove-document', sessionId, documentId })
      return payload.removed === true
    }

    /**
     * Apply one in-place answer/edit protocol result to its stable question id.
     * The Host keeps the same question row and replaces prompt/answerHtml.
     * @param {string} sessionId - owning Session.
     * @param {{documentId: string, questionId: string, prompt: string, answerMarkdown: string}} update - validated protocol data.
     * @returns {Promise<object>} updated document.
     */
    async function updateGeneralQuestionInDocument(sessionId, update) {
      const payload = await request('POST', 'general/documents', {
        action: 'update-question', sessionId,
        documentId: update.documentId, questionId: update.questionId,
        prompt: update.prompt, answerMarkdown: update.answerMarkdown,
      })
      if (payload.document === null || typeof payload.document !== 'object') throw new Error('没有返回文档')
      return payload.document
    }

    /**
     * Replace a document's star-map metadata after a question update.
     * @param {string} sessionId - owning Session.
     * @param {string} documentId - document to update.
     * @param {{keywords: Array<object>, relations: Array<object>}} map - normalized map payload.
     * @returns {Promise<object|null>} updated document if the optional map write succeeded.
     */
    async function setGeneralQuestionDocumentMap(sessionId, documentId, map) {
      try {
        const payload = await request('POST', 'general/documents', { action: 'set-map', sessionId, documentId, map })
        return payload.document !== null && typeof payload.document === 'object' ? payload.document : null
      } catch {
        return null
      }
    }

    /** Read the UTF-8 filename the Host put in Content-Disposition. */
    function pdfFileNameOf(disposition) {
      const raw = typeof disposition === 'string' ? disposition : ''
      const star = /filename\*=UTF-8''([^;]+)/iu.exec(raw)
      if (star !== null) {
        try {
          return decodeURIComponent(star[1].trim().replace(/^"|"$/gu, ''))
        } catch {
          // Fall through to the ASCII fallback.
        }
      }
      const plain = /filename="?([^";]+)"?/iu.exec(raw)
      return plain === null ? '' : plain[1].trim()
    }

    /**
     * Generate a Chromium PDF of the whole document and start its download.
     * The Host runs headless Edge/Chrome locally; bytes never leave the
     * machine. The returned name is the server's Content-Disposition filename.
     * @param {string} sessionId - owning Session.
     * @param {string} documentId - document to export.
     * @returns {Promise<string>} the downloaded file name.
     */
    async function exportGeneralQuestionDocumentPdf(sessionId, documentId) {
      if (typeof sessionId !== 'string' || sessionId === '' || typeof documentId !== 'string' || documentId === '') {
        throw new Error('没有可导出的文档')
      }
      const controller = typeof AbortController === 'function' ? new AbortController() : null
      const timer = controller === null ? null : setTimeout(() => controller.abort(), 120000)
      let response
      try {
        response = await fetch(`${ENDPOINT}general/documents/pdf`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { accept: 'application/pdf', 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId, documentId }),
          signal: controller === null ? undefined : controller.signal,
        })
      } catch (error) {
        if (error !== null && error !== undefined && error.name === 'AbortError') throw new Error('生成 PDF 超时，请稍后重试')
        throw error
      } finally {
        if (timer !== null) clearTimeout(timer)
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        const message = payload !== null && payload.error !== undefined && payload.error.message !== undefined
          ? payload.error.message
          : `HTTP ${response.status}`
        throw new Error(message)
      }
      const blob = await response.blob()
      if (blob.size === 0) throw new Error('浏览器没有生成 PDF 文件')
      const name = pdfFileNameOf(response.headers.get('content-disposition')) || '问题集.pdf'
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      try {
        anchor.click()
      } finally {
        anchor.remove()
        setTimeout(() => URL.revokeObjectURL(url), 10000)
      }
      return name
    }

export {
  loadGeneralQuestionState,
  setGeneralQuestionMode,
  searchGeneralQuestionDocuments,
  saveGeneralQuestionDocument,
  renameGeneralQuestionDocument,
  removeGeneralQuestionFromDocument,
  removeGeneralQuestionDocument,
  updateGeneralQuestionInDocument,
  setGeneralQuestionDocumentMap,
  exportGeneralQuestionDocumentPdf,
  updatedGeneralQuestionMap,
  mapForQuestions,
}
