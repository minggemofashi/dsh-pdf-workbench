/**
 * Translation facts: what the Host says about a chapter's translation job and
 * pages, cached per chapter and broadcast to every pane that shows it, plus the
 * remembered "translate this" target.
 * @module dsh-pdf-workbench/client/features/translation/facts
 */

import { request } from '../../shared/api.js'
import { chapterKey, chapterPdfUrl } from '../../shared/chapter.js'
import { en, translate, zh } from '../../shared/locale.js'
import { useEffect, useState } from '../../shared/react.js'
import { TRANSLATE_TARGET } from '../../shared/storage-keys.js'
import { trace } from '../../shared/trace.js'

    /**
     * One chapter's translation facts, shared by every end in this page: whether
     * a usable translation file exists, and whether a translation is running.
     * Keyed by `chapterKey`, held only in memory, and the single source for both
     * "叠加" entries. The durable state stays where it was: the translated file
     * on disk and the `pdfdesk:job:*` key; this cache only remembers/answers it.
     */
    const translationFacts = new Map()

    /**
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} the localStorage key of the chapter's translation job.
     */
    function translationJobKey(bookId, code) {
      return `pdfdesk:job:${bookId}:${code}`
    }

    /**
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} the persisted job id, or '' when none is stored.
     */
    function readStoredJob(bookId, code) {
      try {
        const job = window.localStorage.getItem(translationJobKey(bookId, code))
        return typeof job === 'string' ? job : ''
      } catch {
        return ''
      }
    }

    /**
     * Drop the persisted job id, so a job that cannot be verified is not
     * resumed. With a job id, only that job's key is removed: a newer job for the
     * same chapter must keep its own key.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} [jobId] - the job that is allowed to clear the key.
     * @returns {void}
     */
    function forgetStoredJob(bookId, code, jobId) {
      try {
        const key = translationJobKey(bookId, code)
        if (jobId !== undefined && jobId !== '' && window.localStorage.getItem(key) !== jobId) return
        window.localStorage.removeItem(key)
      } catch {
        // storage unavailable
      }
    }

    /**
     * Whether a finishing job still owns its chapter's persisted job key. An
     * empty key means no newer job replaced it; a different id means the user
     * started another translation and the old loop must not clear its state.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} jobId - the job asking.
     * @returns {boolean} true when writing that job's terminal facts is safe.
     */
    function ownsStoredJob(bookId, code, jobId) {
      const stored = readStoredJob(bookId, code)
      return stored === '' || stored === jobId
    }

    /**
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {{ known: boolean, exists: boolean | null, translating: boolean, version: number, pending: Promise<void> | null, listeners: Set<Function> }} the chapter record.
     */
    function translationFactsOf(bookId, code) {
      const key = chapterKey(bookId, code)
      let facts = translationFacts.get(key)
      if (facts === undefined) {
        facts = { known: false, exists: null, translating: false, version: 0, pending: null, listeners: new Set() }
        translationFacts.set(key, facts)
      }
      return facts
    }

    /**
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {{ known: boolean, exists: boolean | null, translating: boolean }} a snapshot for the UI.
     */
    function readTranslationFacts(bookId, code) {
      if (bookId === '' || code === '') return { known: false, exists: null, translating: false }
      const facts = translationFactsOf(bookId, code)
      return { known: facts.known, exists: facts.exists, translating: facts.translating }
    }

    /**
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {Function} listener - receives the new snapshot.
     * @returns {Function} the disposer.
     */
    function subscribeTranslationFacts(bookId, code, listener) {
      const facts = translationFactsOf(bookId, code)
      facts.listeners.add(listener)
      return () => { facts.listeners.delete(listener) }
    }

    /**
     * @param {{ known: boolean, exists: boolean | null, translating: boolean, listeners: Set<Function> }} facts - one chapter record.
     * @returns {void}
     */
    function broadcastTranslationFacts(facts) {
      const snapshot = { known: facts.known, exists: facts.exists, translating: facts.translating }
      facts.listeners.forEach(listener => {
        try {
          listener(snapshot)
        } catch (error) {
          trace('side', 'translation listener failed', String(error))
        }
      })
    }

    /**
     * Write one chapter's translation facts. Supplying `exists` also marks the
     * chapter as checked, so the UI leaves the "unknown" state. Every change
     * bumps `version`, which makes an older in-flight probe discard its answer.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ known?: boolean, exists?: boolean, translating?: boolean }} patch - fields to merge.
     * @returns {void}
     */
    function writeTranslationFacts(bookId, code, patch) {
      if (bookId === '' || code === '') return
      const facts = translationFactsOf(bookId, code)
      let changed = false
      if (patch.exists !== undefined) {
        const known = patch.known === undefined ? true : patch.known === true
        if (facts.exists !== patch.exists) { facts.exists = patch.exists; changed = true }
        if (facts.known !== known) { facts.known = known; changed = true }
      } else if (patch.known !== undefined && facts.known !== patch.known) {
        facts.known = patch.known
        changed = true
      }
      if (patch.translating !== undefined && facts.translating !== patch.translating) {
        facts.translating = patch.translating
        changed = true
      }
      if (!changed) return
      facts.version += 1
      broadcastTranslationFacts(facts)
    }

    /**
     * Ask the Host once for one chapter's translation facts and remember them.
     * A persisted job is reconciled first (running / done / lost); otherwise the
     * translated PDF is probed with HEAD, so the preview can answer without the
     * reader ever being mounted. A failed or unexpected probe keeps the record
     * unknown instead of claiming there is no translation; the next mount or
     * chapter change asks again.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<void>} resolves when this chapter's facts have been asked for.
     */
    function refreshTranslationFacts(bookId, code) {
      if (bookId === '' || code === '') return Promise.resolve()
      const facts = translationFactsOf(bookId, code)
      if (facts.pending !== null) return facts.pending
      const run = (async () => {
        const jobId = readStoredJob(bookId, code)
        if (jobId !== '') {
          try {
            const state = await request('GET', `translate-status?job=${encodeURIComponent(jobId)}`)
            // A newer job may have replaced this key while the status was read;
            // its lifecycle owns the chapter now.
            if (!ownsStoredJob(bookId, code, jobId)) return
            const status = state !== null && typeof state === 'object' ? state.status : ''
            if (status === 'running') {
              writeTranslationFacts(bookId, code, { translating: true })
              return
            }
            forgetStoredJob(bookId, code, jobId)
            if (status === 'done') {
              writeTranslationFacts(bookId, code, { translating: false, exists: true })
              return
            }
            // error, or a state this build does not know: the job is over.
            writeTranslationFacts(bookId, code, { translating: false })
          } catch {
            // The job file is gone or the route failed: it cannot be claimed as
            // running any more (review W2). Fall through to the file probe.
            if (!ownsStoredJob(bookId, code, jobId)) return
            forgetStoredJob(bookId, code, jobId)
            writeTranslationFacts(bookId, code, { translating: false })
          }
        }
        const version = facts.version
        let exists = null
        try {
          const url = chapterPdfUrl(bookId, code, { variant: 'translated' })
          const response = await fetch(url, { method: 'HEAD', credentials: 'same-origin' })
          if (response.status === 404) exists = false
          else if (response.ok) exists = true
        } catch {
          exists = null
        }
        // A job lifecycle write while the probe ran is newer than this answer.
        if (facts.version !== version) return
        if (exists === null) return
        writeTranslationFacts(bookId, code, { exists })
      })().finally(() => {
        facts.pending = null
      })
      facts.pending = run
      return run
    }

    /**
     * Live view of one chapter's translation facts. Both ends read this record;
     * neither keeps a second copy.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {{ known: boolean, exists: boolean | null, translating: boolean }} the chapter facts.
     */
    function useTranslationFacts(bookId, code) {
      const chapter = chapterKey(bookId, code)
      // The record is keyed: when the reader switches chapters, the very first
      // render must already answer for the new chapter, not show the previous
      // one's facts until an effect catches up.
      const [entry, setEntry] = useState(() => ({ chapter, facts: readTranslationFacts(bookId, code) }))
      useEffect(() => {
        setEntry({ chapter, facts: readTranslationFacts(bookId, code) })
        if (bookId === '' || code === '') return undefined
        return subscribeTranslationFacts(bookId, code, facts => setEntry({ chapter, facts }))
      }, [bookId, code])
      return entry.chapter === chapter ? entry.facts : readTranslationFacts(bookId, code)
    }

    /** The last target language picked (zh/en), so it survives reopening. */
    function readTranslateTarget() {
      try {
        return window.localStorage.getItem(TRANSLATE_TARGET) === 'en' ? 'en' : 'zh'
      } catch {
        return 'zh'
      }
    }

    function writeTranslateTarget(value) {
      try {
        window.localStorage.setItem(TRANSLATE_TARGET, value === 'en' ? 'en' : 'zh')
      } catch {
        // storage unavailable
      }
    }

export {
  translationFacts,
  translationJobKey,
  readStoredJob,
  forgetStoredJob,
  ownsStoredJob,
  translationFactsOf,
  readTranslationFacts,
  subscribeTranslationFacts,
  broadcastTranslationFacts,
  writeTranslationFacts,
  refreshTranslationFacts,
  useTranslationFacts,
  readTranslateTarget,
  writeTranslateTarget,
}
