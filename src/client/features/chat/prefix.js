/**
 * P3-2a: the read-only status probe for one chapter's shared prefix and OCR.
 *
 * The chat pane must know whether this chapter already has a prefix before it
 * can offer 新建前缀与 OCR. Asking by POST would create the hidden base session,
 * so this module only reads the GET status route: it never creates a base,
 * forks a branch, starts OCR or spends anything. The state machine and the
 * placeholder UI are a later slice; today only the read lives here.
 * @module dsh-pdf-workbench/client/features/chat/prefix
 */
import { request } from '../../shared/api.js'

    /** The route suffix under `/pdfdesk/`. */
    const PREFIX_PATH = 'chapter-prefix'

    /**
     * The GET query for one chapter's prefix status. Pure, no I/O: the code is
     * lowercased to match the Host's catalog, and both values are encoded so a
     * book id with spaces or Chinese characters survives the URL.
     * @param {string} book - book id.
     * @param {string} code - chapter code (`c01`).
     * @returns {string} `chapter-prefix?book=…&code=…`.
     */
    function chapterPrefixQuery(book, code) {
      const bookId = typeof book === 'string' ? book : ''
      const chapter = (typeof code === 'string' ? code : '').toLowerCase()
      return `${PREFIX_PATH}?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(chapter)}`
    }

    /**
     * Read one chapter's shared-prefix and OCR status.
     *
     * Read-only: the Host may at most write the derived `text.md` cache (the
     * same side effect GET `/chapter-text` has); it never creates a session,
     * writes a prefix or starts a recognition. Callers use this to decide
     * whether to offer 新建前缀与 OCR, not to trigger it.
     * @param {string} book - book id.
     * @param {string} code - chapter code (`c01`).
     * @returns {Promise<{ ok: true,
     *   prefix: 'ready' | 'missing' | 'stale',
     *   scan: boolean,
     *   base: { id: string } | null,
     *   branches: Record<string, string>,
     *   ocr: { state: 'done' | 'running' | 'missing' | 'error', done: number, total: number }
     * }>} the status payload.
     */
    function readChapterPrefix(book, code) {
      return request('GET', chapterPrefixQuery(book, code))
    }

export { chapterPrefixQuery, readChapterPrefix }
