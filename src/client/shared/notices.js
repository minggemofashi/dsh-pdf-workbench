/**
 * The reader's failure log, seen from the browser half.
 *
 * A failure bar can be closed; the failure itself should not be forgotten. The
 * reader sends one row per failed action and the Host keeps the last fifty under
 * `~/.dsh/pdfdesk/notices.json`, where the settings page can list and copy them
 * and 「清理不重要缓存」 can delete them.
 *
 * Recording never blocks or fails the action that produced it: a missing log is
 * a smaller problem than a missing error dialog.
 * @module dsh-pdf-workbench/client/shared/notices
 */

import { request } from './api.js'

    /** Longest text the Host keeps; the bar text is already shorter than this. */
    const NOTICE_TEXT_LIMIT = 500

    /**
     * Record one failed action.
     * @param {{ book?: string, code?: string, page?: number, text: string }} entry - what failed and where.
     * @returns {Promise<unknown>} the append request, settled to null on failure.
     */
    function recordNotice(entry) {
      const source = entry !== null && typeof entry === 'object' ? entry : {}
      const text = typeof source.text === 'string' ? source.text.trim() : ''
      if (text === '') return Promise.resolve(null)
      const page = Math.round(Number(source.page))
      return request('POST', 'notices', {
        book: typeof source.book === 'string' ? source.book.slice(0, 120) : '',
        code: typeof source.code === 'string' ? source.code.slice(0, 40) : '',
        page: Number.isFinite(page) && page > 0 ? page : 0,
        text: text.slice(0, NOTICE_TEXT_LIMIT),
      }).catch(() => null)
    }

    /**
     * Read the stored failures, newest first.
     * @returns {Promise<object[]>} the rows (empty when the log cannot be read).
     */
    function listNotices() {
      return request('GET', 'notices')
        .then(payload => {
          const rows = payload !== null && typeof payload === 'object' && Array.isArray(payload.notices) ? payload.notices : []
          return rows.filter(row => row !== null && typeof row === 'object')
        })
        .catch(() => [])
    }

export { NOTICE_TEXT_LIMIT, recordNotice, listNotices }
