/**
 * Durable question-HTML documents owned by general conversations.
 *
 * This is G5's storage foundation only: it keeps a per-Session mode and the
 * ordered documents/questions, with stable ids and atomic writes. Rendering and
 * chat/candidate routes are intentionally separate and arrive in later slices.
 *
 * Schema v1: `{ version: 1, sessions: { <sessionId>: { mode, modeChosen, documents:[
 * { id, title, map? : { keywords, relations },
 * questions:[{ id, prompt, answerHtml, createdAt, updatedAt }],
 * createdAt, updatedAt } ] } } }`.
 * @module dsh-pdf-workbench/stores/general-documents
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const VERSION = 1
const SESSION_ID = /^[\w-]{1,80}$/
const MODES = new Set(['ordinary', 'question-html'])
const MAX_TITLE = 200
const MAX_PROMPT = 12000
const MAX_ANSWER = 2000000
const MAX_KEYWORDS = 16
const MAX_MAP_LINKS = 32
const MAX_KEYWORD_LABEL = 80

function copyMap(map) {
  if (map === undefined) return undefined
  return {
    keywords: map.keywords.map(keyword => ({ ...keyword, questions: keyword.questions.slice() })),
    relations: map.relations.map(relation => ({ ...relation })),
  }
}

function copyDocument(document) {
  const copy = {
    id: document.id,
    title: document.title,
    questions: document.questions.map(question => ({ ...question })),
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  }
  if (document.map !== undefined) copy.map = copyMap(document.map)
  return copy
}

function copyState(state) {
  return { mode: state.mode, modeChosen: state.modeChosen === true, documents: state.documents.map(copyDocument) }
}

/**
 * Keep only keywords/relations that still point at questions in this document.
 * The map is optional: a document without one is a normal document.
 */
function sanitizeMap(value, questionIds) {
  if (value === null || typeof value !== 'object') return undefined
  const keywords = []
  const keywordIds = new Set()
  for (const raw of Array.isArray(value.keywords) ? value.keywords : []) {
    if (keywords.length >= MAX_KEYWORDS) break
    if (raw === null || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^kw-[\w-]{1,120}$/.test(raw.id)) continue
    if (keywordIds.has(raw.id)) continue
    const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, MAX_KEYWORD_LABEL) : ''
    if (label === '') continue
    const ids = []
    for (const id of Array.isArray(raw.questions) ? raw.questions : []) {
      if (typeof id !== 'string' || !questionIds.has(id) || ids.includes(id)) continue
      ids.push(id)
    }
    keywords.push({ id: raw.id, label, questions: ids })
    keywordIds.add(raw.id)
  }
  if (keywords.length === 0) return undefined
  const relations = []
  const relationPairs = new Set()
  for (const raw of Array.isArray(value.relations) ? value.relations : []) {
    if (relations.length >= MAX_MAP_LINKS) break
    if (raw === null || typeof raw !== 'object') continue
    if (typeof raw.from !== 'string' || typeof raw.to !== 'string' || raw.from === raw.to) continue
    if (!keywordIds.has(raw.from) || !keywordIds.has(raw.to)) continue
    const key = raw.from < raw.to ? `${raw.from}|${raw.to}` : `${raw.to}|${raw.from}`
    if (relationPairs.has(key)) continue
    relationPairs.add(key)
    const relation = { from: raw.from, to: raw.to }
    if (typeof raw.label === 'string' && raw.label.trim() !== '') relation.label = raw.label.trim().slice(0, MAX_KEYWORD_LABEL)
    relations.push(relation)
  }
  return { keywords, relations }
}

function sanitizeDocument(value) {
  if (value === null || typeof value !== 'object' || typeof value.id !== 'string' || !/^[\w-]{1,120}$/.test(value.id)) return null
  const title = typeof value.title === 'string' ? value.title.trim().slice(0, MAX_TITLE) : ''
  const createdAt = typeof value.createdAt === 'number' && Number.isFinite(value.createdAt) && value.createdAt > 0 ? value.createdAt : 0
  const updatedAt = typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) && value.updatedAt > 0 ? value.updatedAt : createdAt
  if (title === '' || createdAt <= 0) return null
  const questions = []
  for (const raw of Array.isArray(value.questions) ? value.questions : []) {
    if (raw === null || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^[\w-]{1,120}$/.test(raw.id)) continue
    const prompt = typeof raw.prompt === 'string' ? raw.prompt.slice(0, MAX_PROMPT) : ''
    const answerHtml = typeof raw.answerHtml === 'string' ? raw.answerHtml.slice(0, MAX_ANSWER) : ''
    if (prompt.trim() === '' || questions.some(question => question.id === raw.id)) continue
    const created = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) && raw.createdAt > 0 ? raw.createdAt : createdAt
    const updated = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0 ? raw.updatedAt : created
    questions.push({ id: raw.id, prompt, answerHtml, createdAt: created, updatedAt: updated })
  }
  const document = { id: value.id, title, questions, createdAt, updatedAt: Math.max(updatedAt, createdAt) }
  const map = sanitizeMap(value.map, new Set(questions.map(question => question.id)))
  if (map !== undefined) document.map = map
  return document
}

function sanitizeSession(value) {
  const mode = value !== null && typeof value === 'object' && MODES.has(value.mode) ? value.mode : 'ordinary'
  const documents = []
  for (const raw of value !== null && typeof value === 'object' && Array.isArray(value.documents) ? value.documents : []) {
    const document = sanitizeDocument(raw)
    if (document !== null && !documents.some(item => item.id === document.id)) documents.push(document)
  }
  // Older v1 rows had no explicit flag. A non-default mode or an existing
  // document proves a choice; a bare ordinary row remains "not chosen yet".
  const modeChosen = value !== null && typeof value === 'object'
    && (value.modeChosen === true || mode === 'question-html' || documents.length > 0)
  return { mode, modeChosen, documents }
}

async function readSessions(file) {
  let text
  try { text = await readFile(file, 'utf8') } catch { return {} }
  let parsed
  try { parsed = JSON.parse(text) } catch { return {} }
  const raw = parsed !== null && typeof parsed === 'object' && parsed.sessions !== null && typeof parsed.sessions === 'object' ? parsed.sessions : {}
  const sessions = {}
  for (const [sessionId, value] of Object.entries(raw)) {
    if (SESSION_ID.test(sessionId)) sessions[sessionId] = sanitizeSession(value)
  }
  return sessions
}

export class GeneralDocumentsStore {
  /** @param {string} file - absolute path of `general/documents.json`. */
  constructor(file) {
    this.file = file
    this.sessions = {}
    this.ready = this.load()
    this.queue = Promise.resolve()
  }

  async load() {
    this.sessions = await readSessions(this.file)
  }

  async persist() {
    const write = this.queue.then(() => this.flush())
    this.queue = write.catch(() => {})
    await write
  }

  async flush() {
    await mkdir(dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify({ version: VERSION, sessions: this.sessions }, null, 2)}\n`, 'utf8')
    await rename(temporary, this.file)
  }

  ensureSession(sessionId) {
    if (!SESSION_ID.test(sessionId)) throw new Error('sessionId 不合法')
    if (this.sessions[sessionId] === undefined) this.sessions[sessionId] = { mode: 'ordinary', modeChosen: false, documents: [] }
    return this.sessions[sessionId]
  }

  requireDocument(sessionId, documentId) {
    const session = this.ensureSession(sessionId)
    const document = session.documents.find(item => item.id === documentId)
    if (document === undefined) throw new Error('文档不存在')
    return { session, document }
  }

  async list(sessionId) {
    await this.ready
    if (!SESSION_ID.test(sessionId)) throw new Error('sessionId 不合法')
    const session = this.sessions[sessionId]
    return session === undefined ? { mode: 'ordinary', modeChosen: false, documents: [] } : copyState(session)
  }

  async setMode(sessionId, mode) {
    await this.ready
    if (!MODES.has(mode)) throw new Error('mode 不合法')
    const session = this.ensureSession(sessionId)
    if (session.mode !== mode || session.modeChosen !== true) {
      session.mode = mode
      session.modeChosen = true
      await this.persist()
    }
    return copyState(session)
  }

  async createDocument(sessionId, input) {
    await this.ready
    const session = this.ensureSession(sessionId)
    const value = input !== null && typeof input === 'object' ? input : {}
    const title = typeof value.title === 'string' ? value.title.trim() : ''
    if (title === '' || title.length > MAX_TITLE) throw new Error('title 不合法')
    const now = Date.now()
    const document = { id: `doc-${randomUUID()}`, title, questions: [], createdAt: now, updatedAt: now }
    session.documents.push(document)
    try {
      if (value.prompt !== undefined || value.answerHtml !== undefined) {
        const question = this.makeQuestion(value, document)
        document.questions.push(question)
      }
      await this.persist()
    } catch (error) {
      this.sessions[sessionId].documents = session.documents.filter(item => item.id !== document.id)
      throw error
    }
    return copyDocument(document)
  }

  makeQuestion(input, document) {
    const value = input !== null && typeof input === 'object' ? input : {}
    const prompt = typeof value.prompt === 'string' ? value.prompt : ''
    const answerHtml = typeof value.answerHtml === 'string' ? value.answerHtml : ''
    if (prompt.trim() === '' || prompt.length > MAX_PROMPT || answerHtml.length > MAX_ANSWER) throw new Error('question 不合法')
    const now = Date.now()
    return { id: `q-${randomUUID()}`, prompt, answerHtml, createdAt: now, updatedAt: now }
  }

  async renameDocument(sessionId, documentId, title) {
    await this.ready
    const value = typeof title === 'string' ? title.trim() : ''
    if (value === '' || value.length > MAX_TITLE) throw new Error('title 不合法')
    const { document } = this.requireDocument(sessionId, documentId)
    document.title = value
    document.updatedAt = Math.max(Date.now(), document.updatedAt)
    await this.persist()
    return copyDocument(document)
  }

  async addQuestion(sessionId, documentId, input) {
    await this.ready
    const { session, document } = this.requireDocument(sessionId, documentId)
    const question = this.makeQuestion(input, document)
    document.questions.push(question)
    document.updatedAt = Math.max(question.updatedAt, document.updatedAt)
    try { await this.persist() } catch (error) {
      this.sessions[sessionId].documents.find(item => item.id === documentId).questions = document.questions.filter(item => item.id !== question.id)
      throw error
    }
    return { session, document: copyDocument(document), question: { ...question } }
  }

  async updateQuestion(sessionId, documentId, questionId, patch) {
    await this.ready
    const { document } = this.requireDocument(sessionId, documentId)
    const question = document.questions.find(item => item.id === questionId)
    if (question === undefined) throw new Error('问题不存在')
    const value = patch !== null && typeof patch === 'object' ? patch : {}
    const previous = { prompt: question.prompt, answerHtml: question.answerHtml, updatedAt: question.updatedAt }
    if (value.prompt !== undefined) {
      if (typeof value.prompt !== 'string' || value.prompt.trim() === '' || value.prompt.length > MAX_PROMPT) throw new Error('question 不合法')
      question.prompt = value.prompt
    }
    if (value.answerHtml !== undefined) {
      if (typeof value.answerHtml !== 'string' || value.answerHtml.length > MAX_ANSWER) throw new Error('question 不合法')
      question.answerHtml = value.answerHtml
    }
    question.updatedAt = Math.max(Date.now(), question.updatedAt)
    document.updatedAt = Math.max(question.updatedAt, document.updatedAt)
    try { await this.persist() } catch (error) {
      Object.assign(question, previous)
      throw error
    }
    return copyDocument(document)
  }

  async removeQuestion(sessionId, documentId, questionId) {
    await this.ready
    const { document } = this.requireDocument(sessionId, documentId)
    const before = document.questions
    const after = before.filter(item => item.id !== questionId)
    if (after.length === before.length) return { removed: false, document: copyDocument(document) }
    document.questions = after
    if (document.map !== undefined) {
      document.map = {
        ...document.map,
        keywords: document.map.keywords.map(keyword => ({
          ...keyword,
          questions: keyword.questions.filter(id => id !== questionId),
        })),
      }
    }
    document.updatedAt = Math.max(Date.now(), document.updatedAt)
    await this.persist()
    return { removed: true, document: copyDocument(document) }
  }

  async removeDocument(sessionId, documentId) {
    await this.ready
    const session = this.ensureSession(sessionId)
    const before = session.documents.length
    session.documents = session.documents.filter(item => item.id !== documentId)
    if (session.documents.length === before) return false
    await this.persist()
    return true
  }

  /**
   * Replace the document's star-map metadata. Keywords use question ids, not
   * positions, so removing a question cannot silently retarget its links.
   * @param {string} sessionId - owning Session.
   * @param {string} documentId - document to update.
   * @param {{ keywords?: Array<{ label: string, questions?: string[] }>,
   *   relations?: Array<{ from: string|number, to: string|number, label?: string }> }} input -
   *   keyword labels with linked question ids, and relations naming keyword ids
   *   (an index into `keywords` is accepted as a convenience).
   * @returns {Promise<object>} the updated document with its normalized map.
   */
  async setDocumentMap(sessionId, documentId, input) {
    await this.ready
    const { document } = this.requireDocument(sessionId, documentId)
    const value = input !== null && typeof input === 'object' ? input : {}
    const keywords = []
    const keywordIds = []
    const questionIds = new Set(document.questions.map(question => question.id))
    for (const raw of Array.isArray(value.keywords) ? value.keywords : []) {
      if (keywords.length >= MAX_KEYWORDS) break
      if (raw === null || typeof raw !== 'object') continue
      const label = typeof raw.label === 'string' ? raw.label.trim() : ''
      if (label === '' || label.length > MAX_KEYWORD_LABEL) throw new Error('map 不合法')
      const id = raw.id === undefined ? `kw-${randomUUID()}` : raw.id
      if (typeof id !== 'string' || !/^kw-[\w-]{1,120}$/.test(id) || keywordIds.includes(id)) throw new Error('map 不合法')
      const links = []
      for (const questionId of Array.isArray(raw.questions) ? raw.questions : []) {
        if (typeof questionId !== 'string' || !questionIds.has(questionId)) throw new Error('map 不合法')
        if (!links.includes(questionId)) links.push(questionId)
      }
      if (links.length === 0) throw new Error('map 不合法')
      keywords.push({ id, label, questions: links })
      keywordIds.push(id)
    }
    if (keywords.length === 0) throw new Error('map 不合法')
    const keyOf = ref => {
      if (Number.isInteger(ref) && ref >= 0 && ref < keywordIds.length) return keywordIds[ref]
      if (typeof ref === 'string' && keywordIds.includes(ref)) return ref
      if (typeof ref === 'string') {
        const found = keywords.find(keyword => keyword.label === ref)
        if (found !== undefined) return found.id
      }
      return ''
    }
    const relationInput = []
    for (const raw of Array.isArray(value.relations) ? value.relations : []) {
      if (raw === null || typeof raw !== 'object') continue
      const from = keyOf(raw.from)
      const to = keyOf(raw.to)
      if (from === '' || to === '' || from === to) throw new Error('map 不合法')
      relationInput.push({ from, to, label: raw.label })
    }
    const normalized = sanitizeMap({ keywords, relations: relationInput }, questionIds)
    if (normalized === undefined) throw new Error('map 不合法')
    const previous = document.map
    document.map = normalized
    document.updatedAt = Math.max(Date.now(), document.updatedAt)
    try { await this.persist() } catch (error) {
      if (previous === undefined) delete document.map
      else document.map = previous
      throw error
    }
    return copyDocument(document)
  }
}
