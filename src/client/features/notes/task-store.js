/**
 * The one in-memory record of the chapter-notes task a tab follows (B2).
 *
 * The 100% reader bar and a split pane's notes row are outside the notebook
 * tab, so "生成本章笔记" needs to tell the tab which Host job it belongs to.
 * This module is that hand-over: one module-level `book|code → { taskId,
 * startedAt, error }` map plus a tiny subscription, no React and no storage.
 * `NoteViewStage` reads it, polls the task and renders the generation; the
 * entry button only starts it. The Host notebook stays the durable record.
 *
 * Deliberately not localStorage: a page refresh loses the task id while the
 * Host job keeps running, and the reopened tab falls back to the saved notes
 * (the footer still offers a fresh generation).
 * @module dsh-pdf-workbench/client/features/notes/task-store
 */
import { noteNotebookHasCards, noteTaskError, readNoteNotebook, startNoteTask } from './task.js'

    /** One record per `book|code`, for the lifetime of this page. */
    const noteTaskRecords = new Map()

    /** Everything currently listening for a change. */
    const noteTaskListeners = new Set()

    /* ------------------------------------------------------------- helpers -- */

    /** A trimmed string, or '' for anything else (same rule as the adapter). */
    function textOf(value) {
      if (typeof value === 'string') return value.trim()
      if (typeof value === 'number' && Number.isFinite(value)) return String(value)
      return ''
    }

    /**
     * The map key for one chapter, matching the task adapter's identity.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} `book|code`.
     */
    function noteTaskKey(bookId, code) {
      return `${textOf(bookId)}|${textOf(code)}`
    }

    /**
     * A caller-safe copy of one record: the tab may render it, but never edit
     * the map entry by accident.
     *
     * `section` is the scope the start asked for (`s-4.1`, '' for the whole
     * chapter). A retry has to re-issue the same request, and the section is the
     * difference between 「重试这一节」 and 「重跑整章」 (2026-12-13).
     * @param {object|null} record - the stored record.
     * @returns {{ taskId: string, startedAt: number, error: object|null, section: string }|null} the copy.
     */
    function noteTaskSnapshot(record) {
      if (record === null || record === undefined || typeof record !== 'object') return null
      return {
        taskId: textOf(record.taskId),
        startedAt: typeof record.startedAt === 'number' && Number.isFinite(record.startedAt) ? record.startedAt : 0,
        error: record.error !== null && record.error !== undefined && typeof record.error === 'object'
          ? record.error
          : null,
        section: textOf(/** @type {{ section?: unknown }} */ (record).section),
      }
    }

    /** Tell every listener about one chapter's new record; a bad listener cannot break the rest. */
    function notifyNoteTask(key, record) {
      for (const listener of [...noteTaskListeners]) {
        try {
          listener(key, noteTaskSnapshot(record))
        } catch {
          // A listener is a render callback, not a transaction: one throw must
          // not stop the others or the start itself.
        }
      }
    }

    /* ------------------------------------------------------------- the map -- */

    /**
     * The task this chapter's notebook tab should follow, when there is one.
     * A `taskId` of '' with no `error` means "the start is still in flight".
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {{ taskId: string, startedAt: number, error: object|null }|null} the record.
     */
    function getNoteTask(bookId, code) {
      return noteTaskSnapshot(noteTaskRecords.get(noteTaskKey(bookId, code)))
    }

    /**
     * Listen for records being started, replaced or cleared.
     * @param {(key: string, record: object|null) => void} listener - the callback.
     * @returns {() => void} unsubscribe.
     */
    function subscribeNoteTask(listener) {
      if (typeof listener !== 'function') return () => {}
      noteTaskListeners.add(listener)
      return () => { noteTaskListeners.delete(listener) }
    }

    /**
     * Forget one chapter's task. The next `getNoteTask` is null and a reopened
     * tab shows the saved notes again. Does not touch the Host job; pair with
     * `forgetNoteTask` from the adapter when a fresh POST is wanted.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {void}
     */
    function clearNoteTask(bookId, code) {
      const key = noteTaskKey(bookId, code)
      noteTaskRecords.delete(key)
      notifyNoteTask(key, null)
    }

    /**
     * Drop every chapter's record (tests; a reader-level reset). Subscriptions
     * stay in place, because they belong to live components.
     * @returns {void}
     */
    function clearNoteTasks() {
      for (const key of [...noteTaskRecords.keys()]) {
        noteTaskRecords.delete(key)
        notifyNoteTask(key, null)
      }
    }

    /* ------------------------------------------------------------- the task -- */

    /**
     * Start the chapter's notes job and make it the tab's task.
     *
     * The pending record is written before the POST resolves, so the tab that
     * just opened shows 「正在提交生成任务…」 instead of the saved page while
     * the Host answers. A failure keeps the mapped `noteTaskError` in the
     * record: the tab renders it with a retry button instead of silently
     * falling back, and the rethrow still reaches the entry button's own copy.
     *
     * Same-chapter single-flight is the adapter's job; calling this again while
     * the POST is in flight joins that promise and ends on the same record.
     *
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ request?: Function, section?: string, only?: string[] }} [options] - for the
     *   adapter: a test transport, the section one run is scoped to, and the
     *   addresses a 「补齐缺的」 run may write. The section is kept on the record
     *   so a retry re-issues the same request.
     * @returns {Promise<string>} the Host task id.
     */
    function startNoteTaskFor(bookId, code, options) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      if (book === '' || chapter === '') {
        /** @type {Error & { code?: string }} */
        const failure = new Error('missing chapter')
        failure.code = 'missing-chapter'
        return Promise.reject(failure)
      }
      const wanted = options !== null && options !== undefined && typeof options === 'object'
        ? options.section
        : undefined
      const section = typeof wanted === 'string' ? wanted.trim() : ''
      const key = `${book}|${chapter}`
      const startedAt = Date.now()
      const pending = { taskId: '', startedAt, error: null, section }
      noteTaskRecords.set(key, pending)
      notifyNoteTask(key, pending)
      return startNoteTask(book, chapter, options).then(taskId => {
        const record = { taskId, startedAt, error: null, section }
        noteTaskRecords.set(key, record)
        notifyNoteTask(key, record)
        return taskId
      }, reason => {
        const record = { taskId: '', startedAt, error: noteTaskError(reason), section }
        noteTaskRecords.set(key, record)
        notifyNoteTask(key, record)
        throw reason
      })
    }

    /**
     * The 「生成本章笔记」 entry's whole-chapter start (2026-12-13): only a
     * chapter whose notebook already holds a card regenerates here.
     *
     * The first generation of an unwritten chapter used to be a whole-chapter
     * model run that read every page of the chapter (203 s for the 22-page
     * chapter in the real log) while the Host's page already opens as the
     * complete skeleton. So the entry reads the notebook first: no card means
     * '' and no POST — the caller only shows the notes page — and a written
     * chapter keeps the old meaning of the entry, regenerate the whole chapter.
     * The read is the existing `GET notebook`; its failure rejects with the
     * Host's code and posts nothing, so a broken read can never start a long
     * run by accident.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ request?: Function, section?: string }} [options] - the adapter's transport (tests).
     * @returns {Promise<string>} the Host task id, or '' when the chapter has no card yet.
     */
    function startNoteTaskIfWritten(bookId, code, options) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      if (book === '' || chapter === '') {
        /** @type {Error & { code?: string }} */
        const failure = new Error('missing chapter')
        failure.code = 'missing-chapter'
        return Promise.reject(failure)
      }
      return readNoteNotebook(book, chapter, options).then(notebook => {
        if (!noteNotebookHasCards(notebook)) return ''
        // 2026-12-14: 「重建」 rewrites the cards the chapter already has. It
        // used to start a whole-chapter run, which also wrote the sections the
        // reader never chose (a real complaint: 「重建会顺便把其它部分也补了」).
        // Naming the existing addresses keeps the run on exactly what is
        // already there; a missing section is written by its own
        // 「生成本节」 or by the coverage line's 「补齐缺的」.
        const cards = Array.isArray(notebook?.cards) ? notebook.cards : []
        const addresses = []
        const seen = new Set()
        for (const card of cards) {
          if (card === null || typeof card !== 'object') continue
          const address = typeof card.address === 'string' ? card.address.trim() : ''
          if (address === '' || seen.has(address)) continue
          seen.add(address)
          addresses.push(address)
          if (addresses.length >= 200) break
        }
        const extra = options !== null && options !== undefined && typeof options === 'object' ? options : {}
        return startNoteTaskFor(book, chapter, addresses.length === 0 ? extra : { ...extra, only: addresses })
      })
    }

export {
  clearNoteTask,
  clearNoteTasks,
  getNoteTask,
  noteTaskKey,
  startNoteTaskFor,
  startNoteTaskIfWritten,
  subscribeNoteTask,
}
