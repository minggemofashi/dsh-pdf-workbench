/**
 * The split conversation entry and the session housekeeping around it: start
 * the split toolkit conversation, leave for the libraries page, open a new
 * conversation for the open chapter, retry a rename, purge blank conversations
 * and run the manual cleanup.
 * @module dsh-pdf-workbench/client/features/sessions/panel
 */

import { createSessionId, renameSession } from './index.js'
import { beginPrefill, sessionService } from './state.js'
import { openHostSession, workspacesService } from './host.js'
import { clearStoredSplitSession, readStoredSplitSession, splitSessionReusable, writeStoredSplitSession } from '../split/session.js'
import { errorText, request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { useCallback, useEffect, useRef } from '../../shared/react.js'
import { trace } from '../../shared/trace.js'

    /**
     * The split/session housekeeping verbs.
     *
     * @param {object} deps - the page's handles.
     * @returns {object} `startSplitSession`, `backToLibraries`,
     *   `readerNewSession`, `retryRename` and `cleanupNow`.
     */
    export function useSessionPanel(deps) {
      const {
        book,
        catalog,
        createError,
        creatingRef,
        ensureWorkspaceTarget,
        libBusy,
        library,
        pendingFocus,
        reader,
        readerRef,
        refreshSessions,
        resumeOrCreate,
        sessionIndex,
        setCreateError,
        setCreatingKey,
        setCreatingMode,
        setGroup,
        setLibBusy,
        setLibError,
        setPreview,
        setReader,
        setSelected,
        settlePending,
        setWork,
        showNotice,
      } = deps

      const startSplitSession = useCallback(async options => {
        if (libBusy || catalog === null) return false
        // 「新建拆分对话」passes `fresh`: the toolbar's first button reopens the
        // remembered conversation, this one always starts a second, independent
        // one (each click gets its own pointer; the previous one keeps running).
        const fresh = options !== null && options !== undefined && options.fresh === true
        setLibBusy(true)
        setLibError('')
        try {
          const target = await ensureWorkspaceTarget()
          if (target === null) return false
          const libraryId = library === null ? catalog.libraryId : library.id
          const libraryDir = library === null ? catalog.libraryDir : library.libraryDir
          const dir = typeof libraryDir === 'string' ? libraryDir : ''
          const sessions = sessionService()
          const list = sessions === null || sessions.list === undefined ? null : sessions.list.getSnapshot()
          const workspaces = workspacesService()
          const archived = workspaces === null || workspaces.list === undefined
            ? new Set()
            : new Set(workspaces.list.getSnapshot().archivedSessionIds ?? [])
          if (!fresh) {
            const stored = readStoredSplitSession(libraryId)
            if (splitSessionReusable({ stored, target, list, archived, cwd: dir })) {
              if (openHostSession(stored.sessionId)) {
                showNotice(format('splitReopened'))
                return true
              }
              clearStoredSplitSession(libraryId)
            }
          }
          try {
            await request('POST', 'toolkit/install', {})
          } catch {
            // Without the copy the conversation can still guide the user.
          }
          const sessionId = await createSessionId({ workspaceId: target.workspaceId, cwd: target.cwd })
          if (typeof sessionId !== 'string' || sessionId === '') throw new Error('session service returned no id')
          const prefill = await beginPrefill(sessionId, format('splitPrompt', { dir }))
          if (!openHostSession(sessionId)) {
            clearStoredSplitSession(libraryId)
            showNotice(format('splitResultOpenFailed'))
            if (prefill.reference !== null) prefill.reference.release()
            return false
          }
          // Only a conversation that is actually on screen may be remembered;
          // a failed open must never leave a pointer for later "reopening".
          writeStoredSplitSession(libraryId, sessionId, target.workspaceId, dir)
          if (!prefill.applied) {
            // The blank exists and is known to this visit (chapter New must not
            // adopt it), but it cannot prove a split conversation next time.
            clearStoredSplitSession(libraryId)
            showNotice(format('splitPromptMissing'))
          }
          if (prefill.reference !== null) {
            window.setTimeout(() => {
              try { prefill.reference.release() } catch { /* already released */ }
            }, 500)
          }
          return true
        } catch (reason) {
          setLibError(`${format('splitFailed')} (${errorText(reason)})`)
          showNotice(format('splitResultOpenFailed'))
          return false
        } finally {
          setLibBusy(false)
        }
      }, [catalog, ensureWorkspaceTarget, libBusy, library, showNotice])

      const backToLibraries = useCallback(() => {
        setReader(null)
        readerRef.current = null
        setPreview(null)
        setGroup(null)
        setSelected(new Set())
        pendingFocus.current = ''
        setWork(previous => previous === null ? previous : { ...previous, view: 'libraries', bookId: null, activeChapter: null })
      }, [])

      /** The reader's three New buttons: continue or start, then leave for it. */
      const readerNewSession = useCallback((mode, forceNew, tier) => {
        if (reader === null || book === null || book.id !== reader.bookId) return
        // Use the catalog row so the new conversation also gets the chapter's
        // PDF path; the reader only knows the title.
        const entry = catalog === null ? undefined : catalog.books.find(candidate => candidate.id === reader.bookId)
        const chapter = entry === undefined
          ? { code: reader.code, title: reader.title }
          : ((entry.chapters ?? []).find(candidate => candidate.code === reader.code)
            ?? { code: reader.code, title: reader.title })
        void resumeOrCreate(chapter, mode, {
          jumpOnCreate: true,
          forceNew: forceNew === true,
          tier: tier === undefined ? '' : tier,
        })
      }, [book, catalog, reader, resumeOrCreate])

      const retryRename = useCallback(async () => {
        if (createError === null || typeof createError.sessionId !== 'string' || creatingRef.current) return
        creatingRef.current = true
        setCreatingKey(`${createError.bookId}|${createError.code}`)
        setCreatingMode('retry')
        try {
          await renameSession(createError.sessionId, createError.title)
          setCreateError(null)
          refreshSessions()
          showNotice(format('sessionCreated', { title: createError.title }))
        } catch (error) {
          setCreateError({ ...createError, message: `${format('sessionRenameFailed')} (${errorText(error)})` })
        } finally {
          creatingRef.current = false
          setCreatingKey('')
          setCreatingMode('')
        }
      }, [createError, refreshSessions, showNotice])

      // On every mount, resolve intents a previous workbench visit left behind:
      // name a started session, archive an unused blank, and remove archived
      // blank records nobody can otherwise delete.
      const purgeBlanks = useCallback(async (quiet) => {
        try {
          const payload = await request('POST', 'purge')
          const purged = typeof payload.purged === 'number' ? payload.purged : 0
          if (purged > 0) {
            refreshSessions()
            if (quiet !== true) showNotice(format('cleanupNotice', { n: purged }))
          }
          return purged
        } catch (reason) {
          // Cleanup is best effort; the next visit tries again.
          trace('purge failed', errorText(reason))
          return 0
        }
      }, [refreshSessions, showNotice])

      const reconciled = useRef(false)
      useEffect(() => {
        if (reconciled.current || catalog === null || sessionIndex.loaded !== true) return
        reconciled.current = true
        void settlePending().then(() => purgeBlanks())
      }, [catalog, purgeBlanks, sessionIndex.loaded, settlePending])

      const cleanupNow = useCallback(async () => {
        if (creatingRef.current) return 0
        creatingRef.current = true
        try {
          const archived = await settlePending(null, true, true)
          const purged = await purgeBlanks(true)
          return (archived ?? 0) + purged
        } finally {
          creatingRef.current = false
        }
      }, [purgeBlanks, settlePending])

      return {
        backToLibraries,
        cleanupNow,
        readerNewSession,
        retryRename,
        startSplitSession,
      }
    }
