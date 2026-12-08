/**
 * Chapter OCR from the browser half: start it, poll it, and remember that the
 * question was already asked for a chapter.
 *
 * The price question is the point of this module: recognition bills per page,
 * so nothing here starts on its own. `ocrAsked` keeps a declined chapter from
 * asking again on every new mode.
 * @module dsh-pdf-workbench/client/features/ocr/client
 */
import { request } from '../../shared/api.js'
import { OCR_ASKED_PREFIX } from '../../shared/storage-keys.js'

    /** The route suffix under `/pdfdesk/`. */
    const OCR_PATH = 'chapter-ocr'

    /**
     * One chapter's OCR state: `idle` / `running` / `done` / `cancelled` /
     * `error`, plus `pages`, `estimateCny` and the counters to show.
     * @param {string} book - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<object>} the status payload.
     */
    function ocrStatus(book, code) {
      return request('POST', OCR_PATH, { action: 'status', book, code })
    }

    /**
     * What settings needs to state the OCR contract: which DeepSeek credential
     * would pay, the published price and the two page ceilings. It reads no
     * credential.
     * @returns {Promise<{ configured: 'api-key' | 'account' | null, priceCnyPerPage: number,
     *   maxWholePages: number, maxChapterPages: number }>} the info payload.
     */
    function ocrInfo() {
      return request('POST', OCR_PATH, { action: 'info' })
    }

    /**
     * Start recognition. Answers immediately with the running job; the work
     * continues in the Host even if this page closes.
     * @param {string} book - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<object>} the job snapshot.
     */
    function ocrStart(book, code) {
      return request('POST', OCR_PATH, { action: 'start', book, code }, 60000)
    }

    /**
     * Ask a running recognition to stop. Pages already recognised are billed.
     * @param {string} book - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<object>} the job snapshot.
     */
    function ocrCancel(book, code) {
      return request('POST', OCR_PATH, { action: 'cancel', book, code })
    }

    /**
     * The localStorage key for "this chapter was already asked about OCR".
     * @param {string} book - book id.
     * @param {string} code - chapter code.
     * @returns {string} the key.
     */
    function ocrAskedKey(book, code) {
      return `${OCR_ASKED_PREFIX}${book}:${code}`
    }

    /**
     * Whether this chapter's question was already answered in this browser.
     * @param {string} book - book id.
     * @param {string} code - chapter code.
     * @returns {boolean} true when the dialog must not open again.
     */
    function ocrAsked(book, code) {
      try {
        return window.localStorage.getItem(ocrAskedKey(book, code)) === '1'
      } catch {
        return false
      }
    }

    /**
     * Remember that the question was answered, so it is asked once per chapter.
     * @param {string} book - book id.
     * @param {string} code - chapter code.
     * @returns {void}
     */
    function markOcrAsked(book, code) {
      try {
        window.localStorage.setItem(ocrAskedKey(book, code), '1')
      } catch {
        // A full or blocked storage only means the question may repeat.
      }
    }

export { ocrStatus, ocrStart, ocrCancel, ocrInfo, ocrAsked, markOcrAsked, ocrAskedKey }
