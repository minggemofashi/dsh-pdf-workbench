/**
 * Chapter OCR from the browser half: the status probe, the automatic start, and
 * the entry gate that waits for it.
 *
 * Recognition is no longer a question: the Host decides whether a chapter is a
 * scan, and the browser starts it before the prefix so both jobs run together.
 * `waitOcrSettled` is what holds the conversation back until the recognition has
 * finished — a failure releases it too, so nobody is locked out.
 * @module dsh-pdf-workbench/client/features/ocr/client
 */
import { request } from '../../shared/api.js'

    /** The route suffix under `/pdfdesk/`. */
    const OCR_PATH = 'chapter-ocr'

    /**
     * One chapter's OCR state: `idle` / `running` / `done` / `cancelled` /
     * `error`, plus `pages`, `native`, `estimateCny` and the counters to show.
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
     * Wait for one recognition to settle, polling the status route.
     *
     * This is the entry gate: the conversation must not open until the
     * recognition has finished (done, error or cancelled). A job that vanished
     * (Host restart) settles at once as an error; a very long job settles at the
     * timeout so nobody is locked out.
     * @param {{ book: string, code: string }} target - the chapter.
     * @param {number} [timeoutMs] - give up waiting after this long.
     * @returns {Promise<{ state: string, error: string, pages: number }>} how it ended.
     */
    function waitOcrSettled(target, timeoutMs = 600000) {
      const startedAt = Date.now()
      return new Promise(resolve => {
        const tick = () => {
          ocrStatus(target.book, target.code)
            .then(payload => {
              const state = typeof payload.state === 'string' ? payload.state : 'idle'
              if (state === 'done' || state === 'error' || state === 'cancelled') {
                resolve({
                  state,
                  error: String(payload.error || ''),
                  pages: Number(payload.done) || Number(payload.pages) || 0,
                })
                return
              }
              if (state === 'idle') {
                resolve({ state: 'error', error: '', pages: 0 })
                return
              }
              if (Date.now() - startedAt >= timeoutMs) {
                resolve({ state: 'timeout', error: '', pages: Number(payload.done) || 0 })
                return
              }
              window.setTimeout(tick, 1500)
            })
            .catch(() => {
              if (Date.now() - startedAt >= timeoutMs) {
                resolve({ state: 'timeout', error: '', pages: 0 })
                return
              }
              window.setTimeout(tick, 1500)
            })
        }
        tick()
      })
    }

export { ocrStatus, ocrStart, ocrInfo, waitOcrSettled }
