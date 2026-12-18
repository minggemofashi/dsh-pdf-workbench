/**
 * General-conversation data helpers and registry transport.
 *
 * A general conversation is an ordinary native DSH Session tagged in the
 * plugin's small registry. The native Session list stays authoritative for
 * its title, running state and last-activity time; this module joins the two
 * sources, keeps only the current Workspace, and groups visible rows by the
 * local calendar day of their last activity.
 *
 * @module dsh-pdf-workbench/client/features/general/model
 */
import { request } from '../../shared/api.js'
import { ATTACHMENT_CONTEXT_END, ATTACHMENT_CONTEXT_START } from '../chat/attachment-model.js'

    /**
     * Local-midnight day identity for one timestamp.
     * @param {number} timestamp - epoch ms.
     * @returns {{ key: string, year: number, month: number, day: number }} local date parts.
     */
    function generalDayParts(timestamp) {
      const value = Number(timestamp)
      const date = new Date(Number.isFinite(value) ? value : Date.now())
      const year = date.getFullYear()
      const month = date.getMonth() + 1
      const day = date.getDate()
      const pad = number => String(number).padStart(2, '0')
      return { key: `${year}-${pad(month)}-${pad(day)}`, year, month, day }
    }

    /**
     * A locale-independent option label that tells same-named Workspaces apart.
     * @param {object | null} workspace - `{ id, title, path }`.
     * @returns {string} visible label.
     */
    function workspaceOptionLabel(workspace) {
      if (workspace === null || workspace === undefined || typeof workspace !== 'object') return ''
      const title = typeof workspace.title === 'string' ? workspace.title.trim() : ''
      const path = typeof workspace.path === 'string' ? workspace.path.trim() : ''
      const id = typeof workspace.id === 'string' || typeof workspace.id === 'number' ? String(workspace.id) : ''
      if (title !== '' && path !== '' && title !== path) return `${title} · ${path}`
      return title || path || id
    }

    /**
     * Visible general conversations for one Workspace, newest activity first.
     *
     * A freshly created native Session is blank and stays out of the list until
     * the first message is accepted. `entry.startedAt` closes the short window
     * between acceptance and the native list catching up; a session sent from
     * the native sidebar is also admitted once its native `blank` is false.
     *
     * @param {{ entries?: Array<object>, sessionList?: object | null, workspaceId?: string, archivedIds?: Set<string> | string[], status?: 'active' | 'archived' | 'trash' }} input - registry, native list, selected Workspace, native archive set and which bucket to select.
     * @returns {Array<{ sessionId: string, title: string, running: boolean, updatedAt: number, entry: object, summary: object }>} rows.
     */
    function selectGeneralSessions(input) {
      const source = input !== null && typeof input === 'object' ? input : {}
      const entries = Array.isArray(source.entries) ? source.entries : []
      const byId = source.sessionList !== null && typeof source.sessionList === 'object'
        && source.sessionList.byId !== null && typeof source.sessionList.byId === 'object'
        ? source.sessionList.byId
        : {}
      const archived = source.archivedIds instanceof Set
        ? source.archivedIds
        : new Set(Array.isArray(source.archivedIds) ? source.archivedIds : [])
      const workspaceId = typeof source.workspaceId === 'string' ? source.workspaceId : ''
      const status = source.status === 'archived' || source.status === 'trash' ? source.status : 'active'
      const rows = []
      for (const entry of entries) {
        if (entry === null || typeof entry !== 'object') continue
        if (String(entry.workspaceId ?? '') !== workspaceId) continue
        if (typeof entry.sessionId !== 'string' || entry.sessionId === '') continue
        const trashed = typeof entry.trashedAt === 'number' && Number.isFinite(entry.trashedAt) && entry.trashedAt > 0
        const isArchived = archived.has(entry.sessionId)
        if (status === 'trash') {
          if (!trashed) continue
        } else {
          if (trashed) continue
          if (status === 'archived' ? !isArchived : isArchived) continue
        }
        const summary = byId[entry.sessionId]
        if (summary === null || typeof summary !== 'object') continue
        if (summary.origin === 'subagent') continue
        const started = typeof entry.startedAt === 'number' && Number.isFinite(entry.startedAt) && entry.startedAt > 0
        if (!started && summary.blank === true) continue
        if (!started && summary.blank !== false) continue
        const title = typeof summary.title === 'string' && summary.title.trim() !== ''
          ? summary.title
          : (summary.blank === true ? '' : (typeof summary.displayTitle === 'string' ? summary.displayTitle : ''))
        const updatedAt = typeof summary.updatedAt === 'number' && Number.isFinite(summary.updatedAt)
          ? summary.updatedAt
          : (started ? entry.startedAt : Number(entry.createdAt) || 0)
        rows.push({
          sessionId: entry.sessionId,
          title,
          running: summary.running === true,
          updatedAt,
          trashedAt: trashed ? entry.trashedAt : null,
          entry,
          summary,
        })
      }
      rows.sort((left, right) => right.updatedAt - left.updatedAt
        || left.sessionId.localeCompare(right.sessionId))
      return rows
    }

    /**
     * Group already-selected rows by their last-activity local day.
     * @param {Array<{ updatedAt: number }>} rows - rows from `selectGeneralSessions`.
     * @returns {Array<{ key: string, date: { year: number, month: number, day: number }, rows: Array<object> }>} date groups, newest first.
     */
    function groupGeneralSessions(rows) {
      const sorted = (Array.isArray(rows) ? rows : []).slice().sort((left, right) =>
        (Number(right?.updatedAt) || 0) - (Number(left?.updatedAt) || 0))
      const groups = []
      let current = null
      for (const row of sorted) {
        const date = generalDayParts(row?.updatedAt)
        if (current === null || current.key !== date.key) {
          current = { key: date.key, date, rows: [] }
          groups.push(current)
        }
        current.rows.push(row)
      }
      return groups
    }

    /**
     * Split active rows into the pinned strip and the ordinary date list.
     * @param {Array<{ sessionId: string }>} rows - active rows.
     * @param {Set<string> | string[]} pinnedIds - native Workspace pin ids.
     * @returns {{ pinned: Array<object>, ordinary: Array<object> }} pinned rows first in their original order.
     */
    function splitPinnedGeneralSessions(rows, pinnedIds) {
      const pinned = pinnedIds instanceof Set ? pinnedIds : new Set(Array.isArray(pinnedIds) ? pinnedIds : [])
      const list = Array.isArray(rows) ? rows : []
      return {
        pinned: list.filter(row => pinned.has(row.sessionId)),
        ordinary: list.filter(row => !pinned.has(row.sessionId)),
      }
    }

    /**
     * Merge local title hits with the native message-content hits.
     *
     * `rows` is already the selected Workspace's active, unarchived, untrashed
     * set, so any native hit for another session is discarded. HTML and
     * attachment-name providers can append to the same result shape later.
     *
     * @param {Array<{ sessionId: string, title: string }>} rows - active rows.
     * @param {string} query - keyword.
     * @param {Array<{ sessionId: string, snippet?: string }>} nativeItems - `sessions.search` items.
     * @param {Array<{ sessionId: string, name?: string }>} [attachmentMatches] - filename-only matches from the general attachment store.
     * @param {Array<{sessionId: string, documentId?: string, documentTitle?: string, questionId?: string, questionNumber?: number, snippet?: string}>} [documentMatches] - question-HTML content matches.
     * @returns {Array<{ key: string, sessionId: string, title: string, snippet: string, source: 'title' | 'body' | 'attachment' | 'html' }>} hits.
     */
    function generalSearchHits(rows, query, nativeItems, attachmentMatches, documentMatches) {
      const text = typeof query === 'string' ? query.trim() : ''
      if (text === '') return []
      const needle = text.toLocaleLowerCase()
      const allowed = new Map((Array.isArray(rows) ? rows : []).map(row => [row.sessionId, row]))
      const hits = []
      for (const row of allowed.values()) {
        const title = typeof row.title === 'string' ? row.title : ''
        if (title.toLocaleLowerCase().includes(needle)) {
          hits.push({
            key: `title:${row.sessionId}`,
            sessionId: row.sessionId,
            title: title || '',
            snippet: title,
            source: 'title',
          })
        }
      }
      const seen = new Set()
      for (const item of Array.isArray(nativeItems) ? nativeItems : []) {
        if (item === null || typeof item !== 'object') continue
        const row = allowed.get(item.sessionId)
        if (row === undefined) continue
        const snippet = typeof item.snippet === 'string' ? item.snippet : ''
        const identity = `${item.sessionId}\u0000${snippet}`
        if (seen.has(identity)) continue
        seen.add(identity)
        hits.push({
          key: `body:${hits.length}:${item.sessionId}`,
          sessionId: item.sessionId,
          title: typeof row.title === 'string' ? row.title : '',
          snippet,
          source: 'body',
        })
      }
      for (const match of Array.isArray(attachmentMatches) ? attachmentMatches : []) {
        if (match === null || typeof match !== 'object') continue
        const row = allowed.get(match.sessionId)
        const name = typeof match.name === 'string' ? match.name : ''
        if (row === undefined || name === '' || !name.toLocaleLowerCase().includes(needle)) continue
        hits.push({
          key: `attachment:${hits.length}:${match.sessionId}`,
          sessionId: match.sessionId,
          title: typeof row.title === 'string' ? row.title : '',
          snippet: name,
          source: 'attachment',
        })
      }
      for (const match of Array.isArray(documentMatches) ? documentMatches : []) {
        if (match === null || typeof match !== 'object') continue
        const row = allowed.get(match.sessionId)
        const snippet = typeof match.snippet === 'string' ? match.snippet : ''
        if (row === undefined || snippet === '') continue
        const documentTitle = typeof match.documentTitle === 'string' ? match.documentTitle : ''
        const questionNumber = Number(match.questionNumber) || 1
        hits.push({
          key: `html:${hits.length}:${match.sessionId}:${match.documentId ?? ''}:${match.questionId ?? ''}`,
          sessionId: match.sessionId,
          title: typeof row.title === 'string' ? row.title : '',
          snippet: `${documentTitle} · 问题 ${questionNumber}：${snippet}`,
          source: 'html',
          documentId: typeof match.documentId === 'string' ? match.documentId : '',
          questionId: typeof match.questionId === 'string' ? match.questionId : '',
        })
      }
      return hits
    }

    /**
     * Split text around case-insensitive keyword occurrences for result
     * snippets, without injecting HTML. Regex metacharacters are literal.
     * @param {string} text - source text.
     * @param {string} query - keyword.
     * @returns {Array<{ text: string, hit: boolean }>} ordered parts.
     */
    function splitGeneralHighlight(text, query) {
      const source = typeof text === 'string' ? text : ''
      const needle = typeof query === 'string' ? query.trim() : ''
      if (needle === '') return [{ text: source, hit: false }]
      const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      let pattern
      try {
        pattern = new RegExp(escaped, 'giu')
      } catch {
        return [{ text: source, hit: false }]
      }
      const parts = []
      let last = 0
      let match
      while ((match = pattern.exec(source)) !== null) {
        if (match[0] === '') {
          pattern.lastIndex += 1
          continue
        }
        if (match.index > last) parts.push({ text: source.slice(last, match.index), hit: false })
        parts.push({ text: match[0], hit: true })
        last = match.index + match[0].length
      }
      if (last < source.length) parts.push({ text: source.slice(last), hit: false })
      return parts.length === 0 ? [{ text: source, hit: false }] : parts
    }

    /**
     * Split one finished assistant answer into complete top-level Markdown
     * blocks for the general chat's one-block-per-bubble display.
     *
     * This is deliberately conservative: blank lines separate normal
     * paragraphs, headings stay with the following block, and fenced code,
     * display math, tables and a loose list are never cut in the middle.
     * Streaming rows are rendered as one bubble and only split after settle;
     * user messages are never split.
     * @param {string} text - finished assistant answer.
     * @returns {string[]} ordered segments; single-element for empty/simple text.
     */
    function splitAssistantSegments(text) {
      const source = typeof text === 'string' ? text : ''
      if (source.trim() === '') return [source]
      const lines = source.replace(/\r\n?/g, '\n').split('\n')
      const segments = []
      let buffer = []
      let fence = null
      let inMath = false
      const heading = line => /^#{1,6}\s/.test(line.trim())
      const listItem = line => /^\s*(?:[-+*]|\d+[.)])\s+/.test(line)
      const flush = () => {
        const value = buffer.join('\n').trim()
        if (value !== '') segments.push(value)
        buffer = []
      }
      for (const line of lines) {
        const trimmed = line.trim()
        if (fence !== null) {
          buffer.push(line)
          const close = trimmed.match(/^(`{3,}|~{3,})$/)
          if (close !== null && close[1][0] === fence.char && close[1].length >= fence.length) {
            fence = null
            flush()
          }
          continue
        }
        if (inMath) {
          buffer.push(line)
          if (trimmed.endsWith('$$')) {
            inMath = false
            flush()
          }
          continue
        }
        const open = trimmed.match(/^(`{3,}|~{3,})/)
        if (open !== null) {
          if (buffer.length > 0) flush()
          fence = { char: open[1][0], length: open[1].length }
          buffer.push(line)
          continue
        }
        if (trimmed.startsWith('$$')) {
          if (buffer.length > 0) flush()
          buffer.push(line)
          if (trimmed.length > 2 && trimmed.endsWith('$$')) flush()
          else inMath = true
          continue
        }
        if (trimmed === '') {
          if (buffer.length > 0 && !buffer.every(heading)) flush()
          continue
        }
        if (heading(line) && buffer.some(item => item.trim() !== '' && !heading(item))) flush()
        if (listItem(line) && buffer.length > 0 && !buffer.every(heading)
          && !buffer.some(item => listItem(item))) flush()
        buffer.push(line)
      }
      if (buffer.length > 0) flush()
      const merged = []
      for (const segment of segments) {
        const previous = merged[merged.length - 1]
        const bothLists = previous !== undefined && !previous.includes('```') && !segment.includes('```')
          && /^\s*(?:[-+*]|\d+[.)])\s+/.test(previous) && /^\s*(?:[-+*]|\d+[.)])\s+/.test(segment)
        if (bothLists) merged[merged.length - 1] = `${previous}\n\n${segment}`
        else merged.push(segment)
      }
      return merged.length === 0 ? [source] : merged
    }

    /**
     * Native reasoning text carried by one assistant message event. Only real
     * `reasoning`/`thinking` content blocks are read; nothing is synthesized.
     * @param {object} event - assistant/message event.
     * @returns {string} reasoning text, or ''.
     */
    function reasoningTextOfEvent(event) {
      const data = event !== null && typeof event === 'object' && event.data !== null && typeof event.data === 'object' ? event.data : {}
      for (const candidate of [data.message, data, event.message, event]) {
        if (candidate === null || candidate === undefined || typeof candidate !== 'object') continue
        let text = typeof candidate.reasoning === 'string' ? candidate.reasoning : ''
        if (Array.isArray(candidate.content)) {
          for (const block of candidate.content) {
            if (block !== null && typeof block === 'object' && (block.type === 'reasoning' || block.type === 'thinking')
              && typeof block.text === 'string') text += block.text
          }
        }
        if (text !== '') return text
      }
      return ''
    }

    /**
     * Map the chat row keys from `chatMessages()` to their native reasoning
     * text. Durable assistant messages use `msg:<seq>`; live attempts accumulate
     * `reasoning-delta` chunks under the same `live:<attemptId>` key. Missing
     * reasoning yields an empty map, so the UI can omit the button honestly.
     * @param {*} eventWindow - SessionEventWindow.
     * @returns {Record<string, string>} reasoning by message key.
     */
    function generalReasoningByKey(eventWindow) {
      const map = {}
      if (eventWindow === null || typeof eventWindow !== 'object') return map
      let entries = Array.isArray(eventWindow.entries) ? eventWindow.entries : []
      if (entries.length === 0 && eventWindow.change !== null && typeof eventWindow.change === 'object'
        && Array.isArray(eventWindow.change.entries)) entries = eventWindow.change.entries
      const live = new Map()
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index]
        if (entry === null || typeof entry !== 'object' || entry.event === null || typeof entry.event !== 'object') continue
        const event = entry.event
        if (entry.type === 'event' && event.type === 'assistant/message') {
          const reasoning = reasoningTextOfEvent(event).trim()
          if (reasoning !== '') {
            const seq = typeof event.seq === 'number' || typeof event.seq === 'string' ? event.seq : index
            map[`msg:${seq}`] = reasoning
          }
          continue
        }
        if (entry.type !== 'transient' || event.type !== 'assistant/live-chunk') continue
        const data = event.data !== null && typeof event.data === 'object' ? event.data : {}
        const attemptId = typeof data.attemptId === 'string' && data.attemptId !== '' ? data.attemptId : ''
        const key = attemptId !== '' ? `live:${attemptId}` : `live:${data.turn ?? ''}|${data.step ?? ''}|${index}`
        const chunk = data.chunk
        if (chunk === null || typeof chunk !== 'object') continue
        if (chunk.type === 'reasoning-delta' && typeof chunk.text === 'string') {
          live.set(key, (live.get(key) ?? '') + chunk.text)
        } else if (chunk.type === 'block-end' && chunk.block !== null && typeof chunk.block === 'object'
          && chunk.block.type === 'reasoning' && typeof chunk.block.text === 'string'
          && (live.get(key) ?? '') === '') {
          live.set(key, chunk.block.text)
        }
      }
      for (const [key, text] of live) {
        if (text.trim() !== '' && (map[key] === undefined || map[key] === '')) map[key] = text
      }
      return map
    }

    /**
     * Render the read-only library metadata as a hidden prompt block. Titles
     * and chapter names are sanitised of the attachment markers and bounded so
     * a large catalog cannot crowd out the user's own message.
     * @param {*} overview - result of loadGeneralLibraryOverview (or null).
     * @returns {string} hidden block, or '' when the library has no books.
     */
    function generalLibraryContextText(overview) {
      if (overview === null || typeof overview !== 'object' || !Array.isArray(overview.books) || overview.books.length === 0) return ''
      const clean = value => String(value ?? '').replaceAll(ATTACHMENT_CONTEXT_START, '').replaceAll(ATTACHMENT_CONTEXT_END, '')
      const lines = [
        '以下是当前书库的只读目录与元数据，仅供回答时参考，不是用户消息；不要逐字复述。需要正文/OCR、章节目录、页图、笔记、批注、书签、阅读记录、日记或产物时，可调用只读工具 general_library_read 按需获取；回答中注明书名、章节、页码、笔记地址或产物来源，不得声称读过未实际读取的内容，也不得修改书库。',
      ]
      const libraryName = overview.library !== null && typeof overview.library === 'object' ? clean(overview.library.name) : ''
      if (libraryName !== '') lines.push(`当前书库：${libraryName}`)
      for (const book of overview.books.slice(0, 80)) {
        if (book === null || typeof book !== 'object') continue
        const title = clean(book.title) || clean(book.id)
        if (title === '') continue
        const meta = []
        if (typeof book.author === 'string' && book.author.trim() !== '') meta.push(`作者：${clean(book.author)}`)
        if (book.whole === true) meta.push('整本书')
        else if (book.loose === true) meta.push('未识别分章')
        lines.push(`- 《${title}》${meta.length > 0 ? `（${meta.join('；')}）` : ''}`)
        for (const chapter of Array.isArray(book.chapters) ? book.chapters.slice(0, 80) : []) {
          if (chapter === null || typeof chapter !== 'object') continue
          const code = clean(chapter.code)
          const name = clean(chapter.title)
          if (code !== '' || name !== '') lines.push(`  - ${code !== '' ? `${code} ` : ''}${name}`)
        }
      }
      let body = lines.join('\n')
      if (body.length > 12000) body = `${body.slice(0, 12000)}\n[书库目录过长，已截断]`
      return `${ATTACHMENT_CONTEXT_START}\n${body}\n${ATTACHMENT_CONTEXT_END}`
    }

    /**
     * Normalize one registry row returned by the Host.
     * @param {*} value - raw row.
     * @returns {object | null} a safe row, or null.
     */
    function normalizeGeneralEntry(value) {
      if (value === null || typeof value !== 'object') return null
      const sessionId = typeof value.sessionId === 'string' ? value.sessionId : ''
      const workspaceId = typeof value.workspaceId === 'string' ? value.workspaceId : ''
      if (sessionId === '' || workspaceId === '') return null
      const started = typeof value.startedAt === 'number' && Number.isFinite(value.startedAt) && value.startedAt > 0
        ? value.startedAt
        : null
      return {
        sessionId,
        workspaceId,
        cwd: typeof value.cwd === 'string' ? value.cwd : '',
        createdAt: typeof value.createdAt === 'number' && Number.isFinite(value.createdAt) ? value.createdAt : 0,
        startedAt: started,
        trashedAt: typeof value.trashedAt === 'number' && Number.isFinite(value.trashedAt) && value.trashedAt > 0
          ? value.trashedAt
          : null,
      }
    }

    /**
     * Read every registry entry from the Host.
     * @returns {Promise<Array<object>>} normalized entries.
     */
    async function loadGeneralSessions() {
      const payload = await request('GET', 'general/sessions')
      const rows = payload !== null && payload !== undefined && Array.isArray(payload.sessions) ? payload.sessions : []
      return rows.map(normalizeGeneralEntry).filter(row => row !== null)
    }

    /**
     * Register or extend one native Session's plugin tag.
     * @param {{ sessionId?: string, workspaceId?: string, cwd?: string, startedAt?: number }} input - fields to set.
     * @returns {Promise<object | null>} normalized durable entry, or null when malformed.
     */
    async function registerGeneralSession(input) {
      const source = input !== null && typeof input === 'object' ? input : {}
      const body = { sessionId: source.sessionId }
      if (source.workspaceId !== undefined) body.workspaceId = source.workspaceId
      if (source.cwd !== undefined) body.cwd = source.cwd
      if (source.startedAt !== undefined) body.startedAt = source.startedAt
      if (source.trashedAt !== undefined) body.trashedAt = source.trashedAt
      const payload = await request('POST', 'general/sessions', body)
      return normalizeGeneralEntry(payload)
    }

    /**
     * Forget every plugin trash tag in one Workspace. Native archived Session
     * logs and files are not deleted by this call.
     * @param {string} workspaceId - selected Workspace.
     * @returns {Promise<{ removed: number }>} plugin rows removed.
     */
    async function clearGeneralTrash(workspaceId) {
      const payload = await request('POST', 'general/trash/clear', { workspaceId })
      return { removed: typeof payload.removed === 'number' && Number.isFinite(payload.removed) ? payload.removed : 0 }
    }

export {
  generalDayParts,
  workspaceOptionLabel,
  selectGeneralSessions,
  groupGeneralSessions,
  splitPinnedGeneralSessions,
  generalSearchHits,
  splitGeneralHighlight,
  splitAssistantSegments,
  generalReasoningByKey,
  generalLibraryContextText,
  normalizeGeneralEntry,
  loadGeneralSessions,
  registerGeneralSession,
  clearGeneralTrash,
}
