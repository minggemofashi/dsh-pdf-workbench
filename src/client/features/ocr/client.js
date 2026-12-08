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
     * Follow a running recognition from outside the dialog, for the case where
     * the prefix was already cached and its progress line never appeared.
     * Bounded: 60 polls at 2 s, then it simply stops watching.
     * @param {{ book: string, code: string }} target - the chapter.
     * @param {(pages: number) => void} onDone - called with the page count.
     * @param {(message: string) => void} onFailed - called with the reason.
     * @returns {void}
     */
    function watchOcr(target, onDone, onFailed) {
      let attempts = 0
      const tick = () => {
        attempts += 1
        ocrStatus(target.book, target.code)
          .then(payload => {
            if (payload.state === 'done') {
              onDone(Number(payload.done) || Number(payload.pages) || 0)
              return
            }
            if (payload.state === 'error') {
              onFailed(String(payload.error || ''))
              return
            }
            if (payload.state === 'cancelled') return
            if (attempts < 60) window.setTimeout(tick, 2000)
          })
          .catch(() => {
            if (attempts < 60) window.setTimeout(tick, 2000)
          })
      }
      window.setTimeout(tick, 2000)
    }

export { ocrStatus, ocrStart, ocrCancel, ocrInfo, watchOcr }
