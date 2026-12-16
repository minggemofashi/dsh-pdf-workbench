/**
 * The chapter-notes task adapter (N2c).
 *
 * The Host owns the job: `POST /pdfdesk/note-task` starts one per chapter,
 * `GET /pdfdesk/note-task?task=<id>` reports it, and `POST /pdfdesk/note-preview`
 * turns the cards accumulated so far into the self-contained preview page. This
 * module is the one place the browser half knows those three shapes, so a Host
 * tweak is a one-file change here.
 *
 * It also owns the client-side policies the panel would otherwise repeat:
 * same-chapter single-flight (a second click joins the running job instead of
 * starting another), the preview throttle limits, and the entry's prefix/OCR
 * readiness gate, kept as pure functions so plain Node can test them without a
 * DOM or a network (the gate's one read lives in the hook beside them).
 *
 * No localStorage: an in-memory map is deliberately enough for "one running
 * task per chapter"; the Host notebook is the durable record.
 * @module dsh-pdf-workbench/client/features/notes/task
 */
import { readChapterPrefix } from '../chat/prefix.js'
import { forgetChapterSource, readChapterSource } from '../reader/address.js'
import { readAiChoice } from '../settings/prefs.js'
import { requestRaw } from '../../shared/api.js'
import { useCallback, useEffect, useRef, useState } from '../../shared/react.js'

    /** Poll cadence while a task is waiting or running. */
    const NOTE_POLL_MS = 1000
    /** Re-read cadence for a chapter whose prefix/OCR is not there yet. */
    const NOTE_SOURCE_POLL_MS = 8000
    /** Faster re-read while the Host is visibly building the missing piece. */
    const NOTE_SOURCE_BUSY_MS = 1500
    /** The most often the live preview may be refreshed. */
    const NOTE_PREVIEW_MIN_MS = 1000
    /** How long the live preview keeps refreshing after its first request. */
    const NOTE_PREVIEW_MAX_MS = 8000
    /** Stop requesting previews once the accumulated cards pass this size. */
    const NOTE_PREVIEW_MAX_BYTES = 200 * 1024
    /** Characters of Host log the panel keeps. */
    const NOTE_LOG_MAX_CHARS = 12000
    /** Budget for starting/reading a task. */
    const NOTE_TASK_TIMEOUT_MS = 20000
    /** Rendering a preview can walk every card, so it gets a wider budget. */
    const NOTE_PREVIEW_TIMEOUT_MS = 30000

    /** The 409/404 codes the Host names, mapped to the panel's copy. */
    const NOTE_TASK_ERROR_KEYS = {
      'need-prefix': 'noteErrorNeedPrefix',
      'no-source': 'noteErrorNoSource',
      'no-ocr': 'noteErrorNoOcr',
      'no-text': 'noteErrorNoText',
      'missing-chapter': 'noteErrorMissing',
      timeout: 'noteErrorTimeout',
      // The Host rebuilds an ended task from its support log, so this only
      // survives for a run interrupted before it wrote one. The tab shows the
      // saved notes and this line over them (see `view.js`); the generic copy
      // carries the Host's sentence, which is the closest existing wording —
      // a dedicated 「生成已中断」 key is still to be added to the locale.
      'unknown-task': 'noteErrorInterrupted',
    }

    /** One in-flight or finished task per chapter, for the component's lifetime. */
    const noteTasks = new Map()

    /* ------------------------------------------------------------- helpers -- */

    /** A trimmed string, or '' for anything else. */
    function textOf(value) {
      if (typeof value === 'string') return value.trim()
      if (typeof value === 'number' && Number.isFinite(value)) return String(value)
      return ''
    }

    /** Epoch milliseconds from a number, an ISO string or a Date; 0 otherwise. */
    function noteTime(value) {
      if (typeof value === 'number' && Number.isFinite(value)) return value
      if (value instanceof Date) return value.getTime()
      if (typeof value === 'string' && value !== '') {
        const parsed = Date.parse(value)
        return Number.isFinite(parsed) ? parsed : 0
      }
      return 0
    }

    /** Parse a response body that may not be JSON at all. */
    function parsePayload(result) {
      if (result === null || result === undefined || typeof result !== 'object') return null
      if (typeof result.text !== 'string' || result.text === '') return null
      try {
        return JSON.parse(result.text)
      } catch {
        return null
      }
    }

    /**
     * Build one Error from a failed response. The Host answers flat
     * `{ code, message }` on 409/404 and the generic envelope elsewhere; both
     * shapes are accepted so the panel never shows "HTTP 409".
     * @param {object | null} result - `{ status, ok, text }`.
     * @param {object | null} payload - parsed body, when it was JSON.
     * @param {string} [fallback] - code when the body carries none.
     * @returns {Error} the failure with `code` and optional `status`.
     */
    function failureOf(result, payload, fallback) {
      const status = result !== null && result !== undefined && Number.isFinite(result.status) ? result.status : 0
      const record = payload !== null && payload !== undefined && typeof payload === 'object' ? payload : {}
      const nested = record.error !== null && record.error !== undefined && typeof record.error === 'object'
        ? record.error
        : null
      const code = textOf(record.code)
        || (nested === null ? '' : textOf(nested.code))
        || fallback
        || (status > 0 ? `http-${status}` : 'request-failed')
      const message = textOf(record.message)
        || (nested === null ? '' : textOf(nested.message))
        || (status > 0 ? `HTTP ${status}` : 'request failed')
      /** @type {Error & { code?: string, status?: number }} */
      const failure = new Error(message)
      failure.code = code
      if (status > 0) failure.status = status
      return failure
    }

    /** The transport the panel passes; tests inject a fake. */
    function noteTaskTransport(options) {
      return options !== null && options !== undefined && typeof options === 'object'
        && typeof options.request === 'function'
        ? options.request
        : requestRaw
    }

    /**
     * The one notebook read the 「生成本章笔记」 entry uses to tell an unwritten
     * chapter from a written one (2026-12-13): a chapter with no card opens its
     * notes page — the Host always projects the skeleton — and starts no model
     * run; a chapter that already has cards keeps the entry's old meaning,
     * regenerate the whole chapter.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} `notebook?book=…&code=…`, the existing N3 read.
     */
    function noteNotebookPath(bookId, code) {
      return `notebook?book=${encodeURIComponent(textOf(bookId))}&code=${encodeURIComponent(textOf(code))}`
    }

    /**
     * Whether one notebook already holds a card.
     *
     * Any addressed card counts, pruned or not: the card is what a whole-chapter
     * regeneration replaces, and a chapter the reader already wrote something in
     * is not an unwritten chapter. A malformed notebook (or a card without an
     * address) holds nothing this client can name.
     * @param {unknown} notebook - the Host's notebook.
     * @returns {boolean} true when at least one card is addressed.
     */
    function noteNotebookHasCards(notebook) {
      if (notebook === null || notebook === undefined || typeof notebook !== 'object') return false
      // `unknown` narrows to `object` above; the notebook's shape comes from the
      // Host route, so it is read through a local record view.
      const record = /** @type {{ cards?: unknown }} */ (notebook)
      const cards = Array.isArray(record.cards) ? record.cards : []
      for (const card of cards) {
        if (card === null || card === undefined || typeof card !== 'object') continue
        if (textOf(/** @type {{ address?: unknown }} */ (card).address) !== '') return true
      }
      return false
    }

    /**
     * Read one chapter's notebook through the existing `GET notebook` route.
     *
     * A missing file is the empty notebook, exactly as the route answers it. A
     * refused or malformed read rejects with the Host's code, so the caller can
     * show the existing failure line instead of guessing whether the chapter is
     * written.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ request?: Function }} [options] - a transport for tests.
     * @returns {Promise<object | null>} the notebook, or null for a bad chapter.
     */
    function readNoteNotebook(bookId, code, options) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      if (book === '' || chapter === '') return Promise.resolve(null)
      const transport = noteTaskTransport(options)
      return Promise.resolve()
        .then(() => transport('GET', noteNotebookPath(book, chapter), undefined, NOTE_TASK_TIMEOUT_MS))
        .then(result => {
          const payload = parsePayload(result)
          if (result === null || result === undefined || result.ok !== true || payload === null || payload.ok !== true) {
            throw failureOf(result, payload)
          }
          return payload.notebook !== null && payload.notebook !== undefined && typeof payload.notebook === 'object'
            ? payload.notebook
            : null
        })
    }

    /**
     * The addresses a whole-chapter fill is expected to cover. It mirrors the
     * Host's expected set: theorem-like rows except exercises, plus proofs and
     * their steps; sections, figures and tables never receive a note card.
     * @param {unknown} source - one chapter-source record.
     * @returns {string[]} eligible addresses in source order.
     */
    function noteFillableAddresses(source) {
      const record = source !== null && source !== undefined && typeof source === 'object' ? source : {}
      const addresses = []
      const seen = new Set()
      const add = value => {
        if (typeof value !== 'string' || value === '' || seen.has(value)) return
        seen.add(value)
        addresses.push(value)
      }
      const theorems = Array.isArray(record.theorems) ? record.theorems : []
      for (const theorem of theorems) {
        if (theorem === null || typeof theorem !== 'object') continue
        const address = textOf(theorem.id)
        if (address === '') continue
        const match = /^thm-([a-z]+)-/u.exec(address)
        if (match !== null) {
          if (match[1] === 'exr') continue
          if (['thm', 'lem', 'cor', 'prop', 'ax', 'def', 'ex', 'point'].includes(match[1])) add(address)
          else if (textOf(theorem.kind) !== 'exr') add(address)
          continue
        }
        if (textOf(theorem.kind) !== 'exr') add(address)
      }
      const proofs = Array.isArray(record.proofs) ? record.proofs : []
      for (const proof of proofs) {
        if (proof === null || typeof proof !== 'object') continue
        add(textOf(proof.id))
        const base = textOf(proof.theoremId) !== '' ? textOf(proof.theoremId) : textOf(proof.id)
        if (base === '') continue
        const steps = Array.isArray(proof.steps) ? proof.steps : []
        for (const step of steps) {
          if (step === null || typeof step !== 'object') continue
          add(`step-${base}-${step.n}`)
        }
      }
      return addresses
    }

    /**
     * Whether one stored card already has a usable guide-card. A card whose
     * only guide block is a gap (or a deleted card) still counts as empty.
     * @param {unknown} card - one notebook card.
     * @returns {boolean} true when there is a named guide-card with content.
     */
    function noteCardHasGuide(card) {
      if (card === null || card === undefined || typeof card !== 'object') return false
      if (card.deletedAt !== undefined && card.deletedAt !== null) return false
      const blocks = Array.isArray(card.blocks) ? card.blocks : []
      const guide = blocks.find(block => block !== null && typeof block === 'object' && block.type === 'guide-card')
      if (guide === undefined) return false
      if (typeof guide.text === 'string' && guide.text.trim() !== '') return true
      const fields = guide.fields !== null && guide.fields !== undefined && typeof guide.fields === 'object'
        ? guide.fields : {}
      // A legacy four-field card (condition/conclusion/...) has no `name` or
      // `text`; the new example card carries `example`. Only a name alone is
      // not an answer, so ignore `name` when testing for content.
      return Object.keys(fields).some(key => key !== 'name'
        && typeof fields[key] === 'string' && fields[key].trim() !== '')
    }

    /**
     * Whether one stored card was pruned out of the polished page. Fill-empty
     * must leave such addresses alone: generated cards preserve pruning and
     * writing them would stay invisible (the Host uses the same rule).
     * @param {unknown} card - one notebook card.
     * @returns {boolean} true when hidden or tombstoned.
     */
    function noteCardPruned(card) {
      return card !== null && card !== undefined && typeof card === 'object'
        && (card.hidden === true || (card.deletedAt !== undefined && card.deletedAt !== null))
    }

    /**
     * Whether the whole-chapter 「填入全文的空卡片」 action has real work.
     *
     * The chapter must already hold at least one addressed card (an entirely
     * empty chapter uses the normal generation entry), and at least one eligible
     * address must not yet carry a usable guide-card. A failed/partial read is
     * never proof of work: callers keep the button disabled until this says true.
     * @param {unknown} source - one chapter-source record.
     * @param {unknown} notebook - its notebook.
     * @returns {boolean} true when a fill run would have at least one card to add.
     */
    function noteFillEmptyReady(source, notebook) {
      if (!noteNotebookHasCards(notebook)) return false
      const cards = Array.isArray(notebook.cards) ? notebook.cards : []
      const covered = new Set()
      for (const card of cards) {
        if (noteCardHasGuide(card) || noteCardPruned(card)) {
          const address = textOf(card.address)
          if (address !== '') covered.add(address)
        }
      }
      return noteFillableAddresses(source).some(address => !covered.has(address))
    }

    /** One key per chapter, matching the reader's chapter identity. */
    function noteChapterKey(bookId, code) {
      return `${textOf(bookId)}|${textOf(code)}`
    }

    /**
     * Stop remembering one chapter's task. The next start posts again; used by
     * the panel's Retry and by tests.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {void}
     */
    function forgetNoteTask(bookId, code) {
      noteTasks.delete(noteChapterKey(bookId, code))
    }

    /**
     * Drop every remembered task (tests; also a reader-level reset).
     * @returns {void}
     */
    function clearNoteTaskFlights() {
      noteTasks.clear()
    }

    /* ------------------------------------------------------------- the task -- */

    /**
     * Start the chapter's notes job, or join the one already running.
     *
     * Same-chapter clicks share one POST while that POST is in flight: the first
     * call stores its promise and every later call gets the same one. A failed
     * start is forgotten so the user can retry, and a successful one is kept so
     * closing and reopening the panel attaches to the job instead of starting a
     * second one.
     *
     * A *settled* entry is not proof the Host's job is still alive: the start
     * POST answers as soon as the job is accepted. So every later press — a
     * 「生成本节」 on another section and a whole-chapter 「生成本章笔记」 alike —
     * reads the remembered job once (see the probe below) and only joins it
     * while the Host reports waiting/running. A done/failed/cancelled/unknown
     * one is replaced by a new POST. Without that read a press after a finished
     * run handed back the finished task id and started nothing, while the page
     * went on showing 「生成完成」 and the old cards (2026-12-13, the reported
     * 「点生成笔记没反应」).
     *
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ request?: Function, section?: string, only?: string[], resumeFrom?: string, fillEmpty?: boolean }} [options] - a
     *   transport for tests, the section a per-section run is scoped to (`s-4.1`),
     *   the addresses a 「补齐缺的」 run may write, and the failed/cancelled
     *   task whose accepted drafts a continuation reuses. An absent or blank
     *   section, `resumeFrom`, and an absent/empty `only`, keep the body
     *   unchanged.
     * @returns {Promise<string>} the Host task id.
     */
    function startNoteTask(bookId, code, options) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      if (book === '' || chapter === '') {
        /** @type {Error & { code?: string }} */
        const failure = new Error('missing chapter')
        failure.code = 'missing-chapter'
        return Promise.reject(failure)
      }
      const key = `${book}|${chapter}`
      // N7e: the note page's per-section button runs this same job scoped to one
      // section. `scope` is the Host's switch for that: only `scope: 'section'`
      // windows the run and limits where it writes — without it the Host runs
      // (and rewrites) the whole chapter, however `section` is spelled. So a
      // section sends both keys, and the whole-chapter body keeps none of them
      // and stays byte-for-byte what it was.
      const wantedSection = options !== null && options !== undefined && typeof options === 'object'
        ? options.section
        : undefined
      const section = typeof wantedSection === 'string' ? wantedSection.trim() : ''
      // 片 G: 「补齐缺的」 re-issues a generate start for the addresses a finished
      // run left unwritten. The list is normalized here — trimmed, de-duplicated
      // and with blanks dropped — and an absent or empty one adds no key at all,
      // so every body that existed before this field stays byte-for-byte the same.
      const wantedOnly = options !== null && options !== undefined && typeof options === 'object'
        ? options.only
        : undefined
      const only = Array.isArray(wantedOnly)
        ? [...new Set(wantedOnly.map(item => (typeof item === 'string' ? item.trim() : '')).filter(item => item !== ''))]
        : []
      // A continuation reuses the accepted drafts of one failed/cancelled run.
      // Only a non-empty trimmed task id is sent, so the ordinary whole-chapter
      // and section/only bodies keep their exact existing shape.
      const wantedResumeFrom = options !== null && options !== undefined && typeof options === 'object'
        ? options.resumeFrom
        : undefined
      const resumeFrom = typeof wantedResumeFrom === 'string' ? wantedResumeFrom.trim() : ''
      const fillEmpty = options !== null && options !== undefined && typeof options === 'object'
        && options.fillEmpty === true
      const transport = noteTaskTransport(options)
      /**
       * The fresh start: one POST, remembered under the chapter key until it
       * answers. The settled id it leaves is what a later click may join.
       * @returns {Promise<string>} the Host task id.
       */
      const start = () => {
        const pending = Promise.resolve()
          // The panel's only generate entry is 「生成本章笔记」/ 重试, so every call
          // is an explicit run: replace an old guide class instead of only
          // filling the missing ones. A first generation has no notebook to
          // replace, so the flag is inert there; an older Host ignores it.
          .then(() => {
            // The answer's model choice travels with the start the same way the
            // chat's prefix request sends it: a pinned 阅读器会话 model must also
            // drive this silent note job instead of always following the global
            // default (2026-12-15). `follow` is a valid choice; the Host ignores
            // an absent one from an older client.
            /** @type {{ kind: string, book: string, code: string, replace: boolean, choice?: object, scope?: string, section?: string, only?: string[], resumeFrom?: string, fillEmpty?: boolean }} */
            const body = { kind: 'generate', book, code: chapter, replace: true, choice: readAiChoice('session') }
            if (section !== '') {
              body.scope = 'section'
              body.section = section
            }
            if (only.length > 0) body.only = only
            if (resumeFrom !== '') body.resumeFrom = resumeFrom
            if (fillEmpty) {
              // Additive work only: preserve every existing guide-card and never
              // replace/reorder any part of the notebook; Host fills only the
              // addresses which have no guide-card yet.
              body.replace = false
              body.fillEmpty = true
            }
            return transport('POST', 'note-task', body, NOTE_TASK_TIMEOUT_MS)
          })
          .then(result => {
            const payload = parsePayload(result)
            if (result === null || result === undefined || result.ok !== true || payload === null || payload.ok !== true) {
              throw failureOf(result, payload)
            }
            const taskId = textOf(payload.taskId)
            if (taskId === '') throw failureOf(result, payload, 'missing-task-id')
            noteTasks.set(key, { taskId, pending: null })
            return taskId
          })
          .catch(reason => {
            noteTasks.delete(key)
            throw reason
          })
        noteTasks.set(key, { taskId: '', pending })
        return pending
      }
      const active = noteTasks.get(key)
      if (active === undefined) return start()
      // A start still in flight is shared — one per chapter, keyed by
      // `book|code`: a second click in the same tick cannot know what the first
      // is about to answer, so it joins its POST instead of racing it.
      if (active.pending !== null) return active.pending
      // A settled entry is not proof the Host's job ended: the start POST
      // answers as soon as the job is accepted. So every press reads the
      // remembered job once — every non-terminal state (an unknown one too, see
      // {@link noteTaskStatus}) is joined, and only a finished, failed,
      // cancelled or unknown task is replaced by a new POST. A whole-chapter
      // press goes through the same read: 「生成本章笔记」 after a finished run
      // means 重新生成整章, not "attach to the run that already ended". The probe
      // itself is the placeholder, so two clicks in one tick still share one
      // decision.
      const current = active.taskId
      const joinOrStart = Promise.resolve()
        .then(() => listNoteTask(current, options))
        .then(task => {
          const state = noteTaskStatus(task)
          if (state === 'done' || state === 'failed' || state === 'cancelled') {
            noteTasks.delete(key)
            return start()
          }
          noteTasks.set(key, { taskId: current, pending: null })
          return current
        }, () => {
          // A job the Host no longer holds (`404 unknown-task`), a dead read or
          // a timeout is not a job to join: replace it like a finished one.
          noteTasks.delete(key)
          return start()
        })
      noteTasks.set(key, { taskId: '', pending: joinOrStart })
      return joinOrStart
    }

    /**
     * Read one task. `options.log` asks the Host to attach the plain-text log;
     * the returned task carries it as `task.log` whether the Host put it in the
     * task or beside it.
     * @param {string} taskId - the id `startNoteTask` returned.
     * @param {{ log?: boolean, request?: Function }} [options] - log switch and test transport.
     * @returns {Promise<object>} the task record.
     */
    function listNoteTask(taskId, options) {
      const id = textOf(taskId)
      if (id === '') {
        /** @type {Error & { code?: string }} */
        const failure = new Error('missing task id')
        failure.code = 'missing-task-id'
        return Promise.reject(failure)
      }
      const wantLog = options !== null && options !== undefined && typeof options === 'object' && options.log === true
      const path = `note-task?task=${encodeURIComponent(id)}${wantLog ? '&log=1' : ''}`
      const transport = noteTaskTransport(options)
      return Promise.resolve()
        .then(() => transport('GET', path, undefined, NOTE_TASK_TIMEOUT_MS))
        .then(result => {
          const payload = parsePayload(result)
          if (result === null || result === undefined || result.ok !== true || payload === null || payload.ok !== true) {
            throw failureOf(result, payload)
          }
          const task = payload.task !== null && payload.task !== undefined && typeof payload.task === 'object'
            ? payload.task
            : null
          if (task === null) throw failureOf(result, payload, 'missing-task')
          if (task.log === undefined && payload.log !== undefined) task.log = payload.log
          return task
        })
    }

    /**
     * Ask the Host to stop one live task (「停止生成笔记」).
     *
     * The cancel is a POST on the same endpoint with `{ action: 'cancel',
     * taskId }`; the Host answers `{ ok, task }`, ends the running turn, archives
     * its branch and frees the chapter for the next generation. The task it
     * returns may still read `running` — that is the truth until the turn has
     * ended — so the caller keeps polling and leaves the live stage when a poll
     * reports `cancelled` (see {@link noteTaskStatus}).
     *
     * A Host that answers 409 `not-running` means the job already ended (or
     * this process never knew it): the caller treats that as "nothing left to
     * stop", not as a failure of the stop itself.
     * @param {string} taskId - the id `startNoteTask` returned.
     * @param {{ request?: Function }} [options] - a transport for tests.
     * @returns {Promise<object>} the Host's task record.
     */
    function cancelNoteTask(taskId, options) {
      const id = textOf(taskId)
      if (id === '') {
        /** @type {Error & { code?: string }} */
        const failure = new Error('missing task id')
        failure.code = 'missing-task-id'
        return Promise.reject(failure)
      }
      const transport = noteTaskTransport(options)
      return Promise.resolve()
        .then(() => transport('POST', 'note-task', { action: 'cancel', taskId: id }, NOTE_TASK_TIMEOUT_MS))
        .then(result => {
          const payload = parsePayload(result)
          if (result === null || result === undefined || result.ok !== true || payload === null || payload.ok !== true) {
            throw failureOf(result, payload)
          }
          const task = payload.task !== null && payload.task !== undefined && typeof payload.task === 'object'
            ? payload.task
            : null
          if (task === null) throw failureOf(result, payload, 'missing-task')
          return task
        })
    }

    /**
     * Ask the Host to render the cards accumulated so far as one self-contained
     * HTML page. The response is HTML, not the `{ ok }` JSON envelope, so this
     * goes through the raw request helper.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {object[]} cards - the task's cumulative cards.
     * @param {{ request?: Function }} [options] - a transport for tests.
     * @returns {Promise<string>} the HTML page.
     */
    function postNotePreview(bookId, code, cards, options) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      if (book === '' || chapter === '') {
        /** @type {Error & { code?: string }} */
        const failure = new Error('missing chapter')
        failure.code = 'missing-chapter'
        return Promise.reject(failure)
      }
      const list = Array.isArray(cards) ? cards : []
      const transport = noteTaskTransport(options)
      return Promise.resolve()
        .then(() => transport('POST', 'note-preview', { book, code: chapter, cards: list }, NOTE_PREVIEW_TIMEOUT_MS))
        .then(result => {
          if (result === null || result === undefined || result.ok !== true) {
            throw failureOf(result, parsePayload(result))
          }
          const html = typeof result.text === 'string' ? result.text : ''
          if (html === '') {
            /** @type {Error & { code?: string }} */
            const failure = new Error('empty preview')
            failure.code = 'empty-preview'
            throw failure
          }
          return html
        })
    }

    /* ------------------------------------------------- the source gate -- */

    /**
     * Whether this chapter can start 「生成本章笔记」 at all, derived from the
     * same read-only `GET chapter-prefix` the chat pane already makes (no new
     * route, no OCR, no session, no model turn).
     *
     * The Host refuses a start with 409 `need-prefix` unless the shared prefix
     * is `ready`, and with 409 `no-ocr` on a scanned chapter whose OCR sidecar
     * is not usable. This mirrors that check so the entry can say why *before*
     * the press, but it is deliberately weaker than the Host:
     *
     *   loading    the read has not answered yet — the entry stays pressable.
     *              Disabling here would flash disabled→enabled on every open,
     *              and a click during the read still ends in the Host's 409.
     *   ready      prefix ready and, on a scan, an OCR sidecar is present.
     *   no-prefix  `missing` or `stale` — the Host asks for a read-through.
     *   no-ocr     a scan with no finished OCR sidecar.
     *
     * A *failed* read is not evidence of a missing prerequisite, so it fails
     * open to `ready`; starting then falls back to the Host's 409 exactly as
     * before. `ocr.state === 'done'` is the sidecar's presence, not the Host's
     * quality gate (coverage / pages to review): an OCR that fails that gate
     * still answers 409 `no-ocr`, which the entry already shows beside itself.
     * @param {{ status?: object | null, failed?: boolean }} [input] - the last status read.
     * @returns {'loading' | 'ready' | 'no-prefix' | 'no-ocr'} the gate.
     */
    function noteSourceGate(input) {
      const record = input !== null && input !== undefined && typeof input === 'object' ? input : {}
      if (record.failed === true) return 'ready'
      const status = record.status
      if (status === null || status === undefined || typeof status !== 'object') return 'loading'
      // 'missing' and 'stale' both mean "no map this chapter can be read from":
      // the Host answers need-prefix for either, and a stale one must be rebuilt.
      if (status.prefix !== 'ready') return 'no-prefix'
      const ocr = status.ocr !== null && status.ocr !== undefined && typeof status.ocr === 'object' ? status.ocr : null
      if (status.scan === true && (ocr === null || ocr.state !== 'done')) return 'no-ocr'
      return 'ready'
    }

    /**
     * Whether the entry may be pressed: only a known missing prerequisite
     * closes it. `loading` stays open on purpose — see {@link noteSourceGate}.
     * @param {string} gate - a {@link noteSourceGate} result.
     * @returns {boolean} true when the entry is pressable.
     */
    function noteSourceGateOpen(gate) {
      return gate !== 'no-prefix' && gate !== 'no-ocr'
    }

    /**
     * The existing 409 copy that explains a closed gate — the same sentence a
     * failed start already shows, so the entry reuses the wording instead of
     * adding a locale key.
     * @param {string} gate - a {@link noteSourceGate} result.
     * @returns {string} a locale key, '' when the gate is open.
     */
    function noteSourceGateKey(gate) {
      if (gate === 'no-prefix') return 'noteErrorNeedPrefix'
      if (gate === 'no-ocr') return 'noteErrorNoOcr'
      return ''
    }

    /**
     * Milliseconds until the next quiet re-read of the gate; 0 stops it.
     *
     * A blocked entry must come back by itself once the prefix build or the OCR
     * run finishes elsewhere (in the chat pane, in the OCR dialog), so the read
     * is replayed: fast while the Host is visibly busy, slowly otherwise. An
     * open gate makes no further request.
     * @param {string} gate - a {@link noteSourceGate} result.
     * @param {object | null} [status] - the payload the gate was derived from.
     * @returns {number} the delay in milliseconds, 0 when the entry is open.
     */
    function noteSourceGateDelay(gate, status) {
      if (noteSourceGateOpen(gate)) return 0
      const record = status !== null && status !== undefined && typeof status === 'object' ? status : {}
      if (record.building === true) return NOTE_SOURCE_BUSY_MS
      const ocr = record.ocr !== null && record.ocr !== undefined && typeof record.ocr === 'object' ? record.ocr : null
      if (ocr !== null && ocr.state === 'running') return NOTE_SOURCE_BUSY_MS
      return NOTE_SOURCE_POLL_MS
    }

    /**
     * Read the chapter's prefix/OCR status for the entry's gate.
     *
     * One read on mount or chapter change, then quiet re-reads only while the
     * gate is closed (see {@link noteSourceGateDelay}); a ready chapter makes no
     * request at all after the first. Concurrent identical GETs are shared by
     * `shared/api.js`, so the reader bar, a split pane's notes row and the chat
     * pane opening together cost one request, not three.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {'loading' | 'ready' | 'no-prefix' | 'no-ocr'} the gate.
     */
    function useNoteSourceGate(bookId, code) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      const [read, setRead] = useState({ status: null, failed: false })
      const alive = useRef(true)
      const generation = useRef(0)
      const reload = useCallback(() => {
        const run = generation.current + 1
        generation.current = run
        if (book === '' || chapter === '') {
          // Nothing to ask about (a whole book, a produced PDF): nothing to
          // gate either, so the Host's 409 stays the only check.
          setRead({ status: null, failed: true })
          return Promise.resolve()
        }
        return readChapterPrefix(book, chapter).then(payload => {
          if (generation.current !== run || !alive.current) return
          setRead({ status: payload, failed: false })
        }, () => {
          if (generation.current !== run || !alive.current) return
          // Fail open: a broken read must not disable a chapter that may be fine.
          setRead({ status: null, failed: true })
        })
      }, [book, chapter])
      useEffect(() => {
        alive.current = true
        void reload()
        return () => {
          alive.current = false
        }
      }, [reload])
      const gate = noteSourceGate(read)
      const delay = noteSourceGateDelay(gate, read.status)
      useEffect(() => {
        if (delay <= 0) return undefined
        // Plain Node has no timer board; the entry then keeps its first read.
        if (typeof window === 'undefined' || typeof window.setInterval !== 'function') return undefined
        const timer = window.setInterval(() => {
          void reload()
        }, delay)
        return () => {
          window.clearInterval(timer)
        }
      }, [delay, reload, read.status])
      return gate
    }

    /**
     * Read the chapter source and notebook to decide whether the additive
     * fill-empty action is available. `revision` is bumped by the surfaces
     * after notebook changes / settled runs, and `enabled` keeps the read off
     * while a generation still owns the chapter.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {unknown} revision - any value that changes to force a re-read.
     * @param {boolean} enabled - whether the chapter is in a settled state.
     * @returns {boolean} true only when both reads proved there is a gap.
     */
    function useNoteFillEmptyReady(bookId, code, revision, enabled) {
      const [ready, setReady] = useState(false)
      const book = textOf(bookId)
      const chapter = textOf(code)
      useEffect(() => {
        let cancelled = false
        if (enabled !== true || book === '' || chapter === '') {
          setReady(false)
          return undefined
        }
        // A discovery step may have written new prose definitions into the
        // derived source; always bypass the reader's in-memory copy here.
        forgetChapterSource(book, chapter)
        void Promise.all([readNoteNotebook(book, chapter), readChapterSource(book, chapter)])
          .then(([notebook, source]) => {
            if (cancelled) return
            setReady(noteFillEmptyReady(source, notebook))
          }, () => {
            if (!cancelled) setReady(false)
          })
        return () => { cancelled = true }
      }, [book, chapter, revision, enabled])
      return ready
    }

    /* ---------------------------------------------------- pure status/text -- */

    /**
     * The task's state, normalized for the panel. `idle` means "no task yet";
     * an unknown non-empty state is treated as running so polling continues
     * instead of silently stopping on a Host addition. `cancelled` is the
     * user's own stop: a terminal state, never a failure.
     * @param {object | null} task - a task record.
     * @returns {'idle' | 'waiting' | 'running' | 'done' | 'failed' | 'cancelled'} the state.
     */
    function noteTaskStatus(task) {
      if (task === null || task === undefined || typeof task !== 'object') return 'idle'
      const state = textOf(task.state)
      if (state === 'waiting' || state === 'running' || state === 'done' || state === 'failed' || state === 'cancelled') {
        return state
      }
      return state === '' ? 'waiting' : 'running'
    }

    /**
     * Milliseconds until the next poll; 0 stops the loop.
     * @param {object | null} task - a task record.
     * @returns {number} the delay.
     */
    function noteTaskNextDelay(task) {
      const state = noteTaskStatus(task)
      return state === 'done' || state === 'failed' || state === 'cancelled' ? 0 : NOTE_POLL_MS
    }

    /**
     * Whole seconds a task has taken: `endedAt` when it is finished, otherwise
     * the supplied clock (or the wall clock).
     * @param {object | null} task - a task record.
     * @param {number} [now] - the render clock, in epoch milliseconds.
     * @returns {number} seconds, 0 when the Host gave no start time.
     */
    function noteTaskElapsed(task, now) {
      if (task === null || task === undefined || typeof task !== 'object') return 0
      const started = noteTime(task.startedAt)
      if (started <= 0) return 0
      const ended = noteTime(task.endedAt)
      const current = noteTime(now) || Date.now()
      return Math.max(0, Math.round(((ended > 0 ? ended : current) - started) / 1000))
    }

    /**
     * Map any thrown/recorded failure to display copy.
     * @param {unknown} reason - an Error, its `.code`, or the task's `error` field.
     * @returns {{ code: string, key: string, detail: string }} the mapping.
     */
    function noteTaskError(reason) {
      const record = /** @type {Record<string, unknown>} */ (
        reason !== null && reason !== undefined && typeof reason === 'object' ? reason : {}
      )
      let code = textOf(record.code)
      let message = textOf(record.message)
      if (code === '' && typeof reason === 'string') {
        message = reason
        if (reason === 'timeout') code = 'timeout'
      }
      if (code === '') code = 'unknown'
      const key = NOTE_TASK_ERROR_KEYS[code] === undefined ? 'noteErrorGeneric' : NOTE_TASK_ERROR_KEYS[code]
      return { code, key, detail: message }
    }

    /** A short, stable hash for a card with no id/title to name it. */
    function shortHash(text) {
      let hash = 2166136261
      for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index)
        hash = Math.imul(hash, 16777619)
      }
      return (hash >>> 0).toString(36)
    }

    /**
     * A comparable key for the accumulated cards, so the panel requests a
     * preview only when something was actually added. The count alone misses a
     * retry that rewrites the last card; its id (or a short hash of its shape)
     * closes that gap.
     * @param {object[]} cards - the task's cards.
     * @returns {string} the key, '' with no cards.
     */
    function notePreviewKey(cards) {
      if (!Array.isArray(cards) || cards.length === 0) return ''
      const last = cards[cards.length - 1]
      let fingerprint = ''
      if (last !== null && last !== undefined && typeof last === 'object') {
        if (typeof last.id === 'string' && last.id !== '') fingerprint = last.id
        else if (typeof last.title === 'string' && last.title !== '') fingerprint = last.title
      }
      if (fingerprint === '') {
        let encoded = ''
        try {
          encoded = JSON.stringify(last) ?? ''
        } catch {
          encoded = String(last)
        }
        fingerprint = `${encoded.length}:${shortHash(encoded)}`
      }
      return `${cards.length}:${fingerprint}`
    }

    /**
     * Byte size of the cards as they travel to the Host. The UI language is
     * approximate ("cards over 200 KB"), so JSON bytes are the honest measure.
     * @param {object[]} cards - the task's cards.
     * @returns {number} bytes, 0 with no cards.
     */
    function notePreviewBytes(cards) {
      if (!Array.isArray(cards) || cards.length === 0) return 0
      let text = ''
      try {
        text = JSON.stringify(cards) ?? ''
      } catch {
        return Number.MAX_SAFE_INTEGER
      }
      if (typeof TextEncoder === 'function') return new TextEncoder().encode(text).length
      return text.length
    }

    /**
     * Decide whether this tick should refresh the preview. Pure so the three
     * limits (1 s throttle, 200 KB cap, 8 s window) are testable without timers.
     *
     * `action` is `request`, `wait` or `stop`; `reason` names why. A `stop`
     * means the panel shows "预览已暂停"; a `wait` is not a failure. A finished
     * task skips the 8 s window so the final cards still get one render (the
     * window is about streaming refreshes, not the last preview).
     *
     * @param {{ cards?: object[], key?: string, lastKey?: string, lastAt?: number, startedAt?: number, bytes?: number, now?: number, paused?: boolean, failed?: boolean, finished?: boolean }} input - the preview clock.
     * @returns {{ action: 'request' | 'wait' | 'stop', reason: string }} the decision.
     */
    function notePreviewDecision(input) {
      const record = input !== null && input !== undefined && typeof input === 'object' ? input : {}
      const cards = Array.isArray(record.cards) ? record.cards : []
      const key = typeof record.key === 'string' ? record.key : notePreviewKey(cards)
      const now = noteTime(record.now)
      if (record.paused === true) return { action: 'stop', reason: 'paused' }
      if (record.failed === true) return { action: 'stop', reason: 'task-failed' }
      if (cards.length === 0 || key === '') return { action: 'wait', reason: 'no-cards' }
      if (Number(record.bytes) > NOTE_PREVIEW_MAX_BYTES) return { action: 'stop', reason: 'too-large' }
      const startedAt = noteTime(record.startedAt)
      if (record.finished !== true && startedAt > 0 && now > 0 && now - startedAt >= NOTE_PREVIEW_MAX_MS) {
        return { action: 'stop', reason: 'time-limit' }
      }
      if (typeof record.lastKey === 'string' && record.lastKey === key) return { action: 'wait', reason: 'no-new' }
      const lastAt = noteTime(record.lastAt)
      if (lastAt > 0 && now > 0 && now - lastAt < NOTE_PREVIEW_MIN_MS) return { action: 'wait', reason: 'throttled' }
      return { action: 'request', reason: '' }
    }

    /**
     * The Host log as display text, cut to a readable length.
     *
     * `log=1` returns the support-log JSON object, not a string: pretty-print it
     * so the read-only pane still shows the prompt, output and error as text.
     * @param {string | string[] | object | null} log - the Host log.
     * @param {number} [maxChars] - cap; the panel uses the default.
     * @returns {{ text: string, truncated: boolean, total: number }} the cut log.
     */
    function noteLogText(log, maxChars) {
      let text = ''
      if (Array.isArray(log)) text = log.map(item => String(item)).join('\n')
      else if (typeof log === 'string') text = log
      else if (log !== null && log !== undefined && typeof log === 'object') {
        try {
          text = JSON.stringify(log, null, 2) ?? ''
        } catch {
          text = String(log)
        }
      } else if (log !== null && log !== undefined) text = String(log)
      const limit = typeof maxChars === 'number' && Number.isFinite(maxChars) && maxChars > 0
        ? Math.floor(maxChars)
        : NOTE_LOG_MAX_CHARS
      if (text.length <= limit) return { text, truncated: false, total: text.length }
      return { text: text.slice(0, limit), truncated: true, total: text.length }
    }

export {
  NOTE_LOG_MAX_CHARS,
  NOTE_POLL_MS,
  NOTE_PREVIEW_MAX_BYTES,
  NOTE_PREVIEW_MAX_MS,
  NOTE_PREVIEW_MIN_MS,
  NOTE_PREVIEW_TIMEOUT_MS,
  NOTE_SOURCE_BUSY_MS,
  NOTE_SOURCE_POLL_MS,
  NOTE_TASK_TIMEOUT_MS,
  clearNoteTaskFlights,
  cancelNoteTask,
  forgetNoteTask,
  listNoteTask,
  noteLogText,
  noteNotebookHasCards,
  noteNotebookPath,
  noteCardHasGuide,
  noteCardPruned,
  noteFillEmptyReady,
  noteFillableAddresses,
  notePreviewBytes,
  notePreviewDecision,
  notePreviewKey,
  noteSourceGate,
  noteSourceGateDelay,
  noteSourceGateKey,
  noteSourceGateOpen,
  noteTaskElapsed,
  noteTaskError,
  noteTaskNextDelay,
  noteTaskStatus,
  postNotePreview,
  readNoteNotebook,
  startNoteTask,
  useNoteFillEmptyReady,
  useNoteSourceGate,
}
