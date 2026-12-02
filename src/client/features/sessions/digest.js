/**
 * Chapter digests: ask the Host to summarize one chapter's conversations into an
 * outline file, close the digest panel, and copy its markdown.
 * @module dsh-pdf-workbench/client/features/sessions/digest
 */

import { errorText, request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { useCallback } from '../../shared/react.js'
import { MODES } from '../../shared/session-modes.js'

    /**
     * The digest verbs.
     *
     * @param {object} deps - the page's handles.
     * @returns {object} `generateDigest`, `closeDigest` and `copyDigest`.
     */
    export function useDigest(deps) {
      const {
        book,
        digestRef,
        error,
        loadArtifacts,
        phase,
        sessionIndex,
        setDigest,
        showNotice,
      } = deps

      const generateDigest = useCallback(async chapter => {
        if (book === null || digestRef.current) return
        const groups = sessionIndex.byChapter.get(`${book.id}|${chapter.code}`)
        const ids = []
        if (groups !== undefined) {
          for (const mode of MODES) {
            for (const row of Array.isArray(groups[mode]) ? groups[mode] : []) {
              if (row.pending === true || ids.includes(row.id)) continue
              ids.push(row.id)
            }
          }
        }
        if (ids.length === 0) {
          showNotice(format('digestEmpty'))
          return
        }
        digestRef.current = true
        setDigest({ chapter, phase: 'working', text: '', path: '', error: '' })
        try {
          const payload = await request('POST', 'digest', { bookId: book.id, code: chapter.code, sessionIds: ids })
          setDigest({
            chapter,
            phase: 'ready',
            text: typeof payload.text === 'string' ? payload.text : '',
            path: typeof payload.path === 'string' ? payload.path : '',
            error: '',
          })
          loadArtifacts(book.id, chapter.code, true)
          showNotice(format('digestDone'))
        } catch (reason) {
          setDigest({ chapter, phase: 'error', text: '', path: '', error: errorText(reason) })
        } finally {
          digestRef.current = false
        }
      }, [book, loadArtifacts, sessionIndex, showNotice])

      const closeDigest = useCallback(() => setDigest(null), [])

      const copyDigest = useCallback(text => {
        const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
        if (clipboard === undefined || typeof clipboard.writeText !== 'function') {
          showNotice(format('copyFailed'))
          return
        }
        void clipboard.writeText(text)
          .then(() => showNotice(format('digestCopied')))
          .catch(() => showNotice(format('copyFailed')))
      }, [showNotice])

      return {
        closeDigest,
        copyDigest,
        generateDigest,
      }
    }
