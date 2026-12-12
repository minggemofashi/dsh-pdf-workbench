/**
 * Moving around the catalog and the session list: opening a book or a chapter,
 * the chapter's question rows, opening/resuming a session row, importing a
 * session, renaming a workspace, and the two "new conversation" entry points
 * that the reader and the right column call.
 * @module dsh-pdf-workbench/client/features/sessions/navigation
 */

import { deskOpenListeners, deskSessionListeners, openHostSession, pendingDeskOpen, pendingDeskSession, setPendingDeskOpen, setPendingDeskSession } from './host.js'
import { isSharedBranch, renameSession, writeStoredWorkspace } from './index.js'
import { beginPrefill, readSessionTier, sessionService } from './state.js'
import { blankTabActions, chapterLayout, chapterOpenActions, dispatchWorkspace, getWorkspace, layoutKey, layoutTabOfDocument } from '../workspace/layout.js'
import { errorText, request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { samePath } from '../../shared/paths.js'
import { clientContext } from '../../shared/plugin-context.js'
import { useCallback, useEffect } from '../../shared/react.js'
import { SESSION_TIERS } from '../../shared/session-modes.js'

    /**
     * The navigation verbs, bound to the page's state and to the session verbs.
     *
     * @param {object} deps - the page's handles (state, refs, setters and the
     *   seven verbs `useSessionFactory` returns).
     * @returns {object} the twenty verbs the page still calls.
     */
    export function useSessionNavigation(deps) {
      const {
        archivedIds,
        book,
        books,
        catalog,
        chapterRefs,
        clickGuardRef,
        commit,
        createSession,
        createSessionRef,
        creatingRef,
        deskRequest,
        findCurrentSession,
        flushSave,
        freshPending,
        inFlightSessions,
        library,
        loadArtifacts,
        nextContinuation,
        openPdfInSession,
        openReader,
        pendingDrafts,
        pendingFileFocus,
        pendingFocus,
        pendingRef,
        picker,
        previewPdf,
        previewRef,
        previewToken,
        reader,
        readerRef,
        refreshSessions,
        renameRef,
        seedExistingSession,
        sessionList,
        sessionRequest,
        setCatalog,
        setCreateError,
        setCreatingKey,
        setCreatingMode,
        setDeskRequest,
        setLinks,
        setPending,
        setPicker,
        setPreview,
        setRenaming,
        setSessionRequest,
        setWorkspacePrompt,
        setWorkspaces,
        showNotice,
        work,
        workRef,
        workspaceRequest,
        workspaceTarget,
        workspaces,
      } = deps

      const openBook = useCallback(id => {
        pendingFocus.current = 'heading'
        setCreateError(null)
        setPreview(null)
        // Rapid taps that opened the book must not fall through onto the chapter
        // rows that appear under the cursor on the next screen.
        clickGuardRef.current = Date.now() + 400
        const expandedByBook = work === null ? {} : work.expandedByBook
        commit({ view: 'book', bookId: id, activeChapter: null, expandedByBook })
      }, [commit, work])

      const backToShelf = useCallback(() => {
        if (work !== null && work.bookId !== null) pendingFocus.current = `card:${work.bookId}`
        setCreateError(null)
        setPreview(null)
        commit({ view: 'shelf', bookId: null, activeChapter: null, expandedByBook: work === null ? {} : work.expandedByBook })
      }, [commit, work])

      const toggleChapter = useCallback(code => {
        if (work === null || work.bookId === null) return
        const expandedByBook = { ...work.expandedByBook }
        const current = Array.isArray(expandedByBook[work.bookId]) ? expandedByBook[work.bookId] : []
        const opening = !current.includes(code)
        const next = opening ? current.concat([code]) : current.filter(item => item !== code)
        if (next.length === 0) delete expandedByBook[work.bookId]
        else expandedByBook[work.bookId] = next
        commit({ view: 'book', bookId: work.bookId, activeChapter: code, expandedByBook })
        if (opening) {
          loadArtifacts(work.bookId, code)
          return
        }
        // Collapsing the chapter whose file is open would leave the drawer with
        // no row to return focus to, so close it here and land on the chapter.
        const shown = previewRef.current
        if (shown !== null && shown.bookId === work.bookId && shown.code === code) {
          previewToken.current += 1
          pendingFileFocus.current = ''
          setPreview(null)
          const row = chapterRefs.current.get(code)
          if (row !== undefined) row.focus()
        }
      }, [commit, loadArtifacts, work])

      const openPdf = useCallback((chapter, variant) => {
        if (work === null || work.bookId === null) return
        const current = Array.isArray(work.expandedByBook[work.bookId]) ? work.expandedByBook[work.bookId] : []
        if (!current.includes(chapter.code)) {
          commit({
            view: 'book',
            bookId: work.bookId,
            activeChapter: chapter.code,
            expandedByBook: { ...work.expandedByBook, [work.bookId]: current.concat([chapter.code]) },
          })
        }
        // The chapter page's 打开 PDF / 继续阅读 always enters in the single
        // layout (2026-12-09, boss): a chapter left in split must not reopen
        // split from here. Inside the reader the split still persists until the
        // next chapter-page open. Lighting the document's tab is part of the
        // same switch (2026-12-12): the one column draws the tab its focused
        // pane has lit, so a record left on the notebook or a note tab would
        // otherwise keep drawing that tab instead of the file being opened.
        const key = layoutKey(work.bookId, chapter.code)
        const tab = layoutTabOfDocument({ name: '', variant: variant === 'translated' ? 'translated' : '' })
        for (const action of chapterOpenActions(chapterLayout(getWorkspace(), key), key, tab)) dispatchWorkspace(action)
        openReader({
          bookId: work.bookId,
          code: chapter.code,
          title: chapter.title,
          fileName: chapter.file,
          variant: variant === 'translated' ? 'translated' : '',
          bookTitle: book === null ? '' : book.title,
        })
      }, [book, commit, openReader, work])

      /**
       * Jump to one question mark: open the chapter's PDF at its page and flash
       * the rectangle. This never opens, creates or switches a conversation.
       * @param {object} chapter - catalog chapter row.
       * @param {object} question - the mark to show.
       * @returns {void}
       */
      const openQuestionRow = useCallback((chapter, question) => {
        if (book === null || catalog === null || question === null || question === undefined) return
        const entry = catalog.books.find(candidate => candidate.id === book.id)
        openReader({
          bookId: book.id,
          code: chapter.code,
          title: chapter.title ?? '',
          fileName: chapter.file ?? '',
          bookTitle: entry === undefined ? '' : entry.title,
          page: Math.max(1, Math.round(Number(question.page) || 1)),
          questionFocus: String(question.id ?? ''),
        })
      }, [book, catalog, openReader])

      /**
       * Open the chapter the right column asked for: switch the page to its book
       * when needed, so 返回章节 lands next to it, then open the reader at the
       * requested page.
       * @param {{ bookId: string, code: string, page: number }} target - the request.
       * @returns {void}
       */
      const openFromSide = useCallback(target => {
        if (catalog === null) return
        const entry = catalog.books.find(candidate => candidate.id === target.bookId)
        const chapter = entry === undefined
          ? undefined
          : (entry.chapters ?? []).find(candidate => candidate.code === target.code)
        if (entry === undefined || chapter === undefined) {
          showNotice(format('sideForeign'))
          return
        }
        if (workRef.current === null || workRef.current.bookId !== target.bookId) openBook(target.bookId)
        openReader({
          bookId: target.bookId,
          code: chapter.code,
          title: chapter.title ?? '',
          fileName: chapter.file ?? '',
          bookTitle: entry.title ?? '',
          page: target.page,
        })
        // A blank sheet asked to be opened with its PDF: the page is up now, so
        // the sheet opens as the split's right-hand tab (P1.5b). The tab names
        // the chapter, not one file: the pane always shows the newest sheet.
        if (typeof target.blankId === 'string' && target.blankId !== '') {
          const key = layoutKey(target.bookId, chapter.code)
          for (const action of blankTabActions(chapterLayout(getWorkspace(), key), key)) dispatchWorkspace(action)
        }
      }, [catalog, openBook, openReader, showNotice])

      // The right column's 在工作台打开 arrives here; a request made while the
      // catalog was still loading is replayed once it lands.
      useEffect(() => {
        const listener = target => setDeskRequest(target)
        deskOpenListeners.add(listener)
        if (pendingDeskOpen !== null) {
          const target = pendingDeskOpen
          setPendingDeskOpen(null)
          listener(target)
        }
        return () => { deskOpenListeners.delete(listener) }
      }, [])
      useEffect(() => {
        if (deskRequest === null || catalog === null) return
        setDeskRequest(null)
        openFromSide(deskRequest)
      }, [catalog, deskRequest, openFromSide])

      // The right column's 跳到会话 arrives on the same pattern; the request is
      // processed after resumeOrCreate is defined below, because it needs it.
      useEffect(() => {
        const listener = target => setSessionRequest(target)
        deskSessionListeners.add(listener)
        if (pendingDeskSession !== null) {
          const target = pendingDeskSession
          setPendingDeskSession(null)
          listener(target)
        }
        return () => { deskSessionListeners.delete(listener) }
      }, [])

      // A double click's first click already toggled the row; `detail > 1` is its second click.
      const onClickRow = useCallback((event, chapter) => {
        if (Date.now() < clickGuardRef.current) return
        toggleChapter(chapter.code)
      }, [toggleChapter])

      const openSessionRow = useCallback(id => {
        const outline = pendingDrafts.current.get(id)
        if (outline === undefined) {
          if (!openHostSession(id)) showNotice(format('sessionUnavailable'))
          return
        }
        // A continuation created from the chapter page carries its outline only as
        // a remembered string; apply it now, while the session is about to open.
        pendingDrafts.current.delete(id)
        void (async () => {
          const prefill = await beginPrefill(id, outline)
          if (!openHostSession(id)) showNotice(format('sessionUnavailable'))
          if (prefill.applied) showNotice(format('sessionWithOutline'))
          if (prefill.reference !== null) {
            window.setTimeout(() => {
              try { prefill.reference.release() } catch { /* already released */ }
            }, 500)
          }
        })()
      }, [sessionList, showNotice])

      /**
       * Open the import dialog for one chapter's mode group.
       * @param {object} chapter - the chapter to attach to.
       * @param {string} mode - the group's mode.
       * @returns {void}
       */
      const openImport = useCallback((chapter, mode) => {
        if (work === null || work.bookId === null) return
        setPreview(null)
        setRenaming(null)
        setPicker({ bookId: work.bookId, code: chapter.code, title: chapter.title ?? '', mode })
      }, [work])

      const closeImport = useCallback(() => setPicker(null), [])

      /**
       * Attach one existing session to the chapter the dialog was opened for.
       * @param {string} sessionId - the chosen session.
       * @param {string} label - its title, for the confirmation notice.
       * @returns {void}
       */
      const importSession = useCallback((sessionId, label) => {
        const target = picker
        if (target === null) return
        setPicker(null)
        request('POST', 'links', { sessionId, bookId: target.bookId, code: target.code, mode: target.mode })
          .then(payload => {
            if (payload.links !== null && typeof payload.links === 'object') setLinks(payload.links)
            refreshSessions()
            showNotice(format('importDone', { title: label }))
          })
          .catch(reason => showNotice(`${format('importFailed')} (${errorText(reason)})`))
      }, [picker, refreshSessions, showNotice])

      /**
       * Detach one chapter from a linked session; its title and other chapters
       * are left alone.
       * @param {object} row - the session row, carrying its link.
       * @returns {void}
       */
      const unlinkSession = useCallback(row => {
        const link = row.link
        if (link === undefined) return
        request('POST', 'links/remove', { sessionId: row.id, bookId: link.bookId, code: link.code })
          .then(payload => {
            if (payload.links !== null && typeof payload.links === 'object') setLinks(payload.links)
            showNotice(format('unlinkDone'))
          })
          .catch(reason => showNotice(`${format('importFailed')} (${errorText(reason)})`))
      }, [showNotice])

      /**
       * Start editing one session row's title, in the chapter it was clicked in.
       * @param {object} chapter - the chapter the row is shown under.
       * @param {object} row - the session row.
       * @returns {void}
       */
      const startRename = useCallback((chapter, row) => {
        if (work === null || work.bookId === null) return
        setPreview(null)
        setPicker(null)
        setRenaming({
          sessionId: row.id,
          bookId: work.bookId,
          code: chapter.code,
          value: row.title === '' ? row.displayTitle : row.title,
          saving: false,
          error: '',
        })
      }, [work])

      const renameInput = useCallback(value => {
        setRenaming(previous => previous === null ? null : { ...previous, value, error: '' })
      }, [])

      const cancelRename = useCallback(() => setRenaming(null), [])

      const commitRename = useCallback(async () => {
        const current = renameRef.current
        if (current === null || current.saving) return
        const title = String(current.value).trim()
        if (title === '') {
          setRenaming({ ...current, error: format('renameEmpty') })
          return
        }
        setRenaming({ ...current, saving: true, error: '' })
        try {
          await renameSession(current.sessionId, title)
          setRenaming(null)
          refreshSessions()
          showNotice(format('renameDone'))
        } catch (reason) {
          setRenaming(previous => previous === null ? null : {
            ...previous,
            saving: false,
            error: `${format('renameFailed')} (${errorText(reason)})`,
          })
        }
      }, [refreshSessions, showNotice])

      /** The reader's three New buttons: create the session, leave for it. */
      /**
       * "New" for one chapter and mode: continue that chapter's existing
       * conversation while it has room, and start a numbered continuation once
       * its context is nearly full. A conversation's native chapter is its title
       * prefix, so a continuation stays with the chapter it belongs to.
       * @param {object} chapter - the chapter.
       * @param {string} mode - the group.
       * @param {{ jumpOnCreate?: boolean, forceNew?: boolean }} [options] - `jumpOnCreate`
       *   leaves immediately when a new session had to be created (the reader
       *   does; the chapter page does not); `forceNew` skips continuing on purpose.
       * @returns {Promise<void>} completion.
       */
      const resolveWorkspacePrompt = useCallback(target => {
        workspaceRequest.current = null
        setWorkspacePrompt(current => {
          if (current !== null) current.resolve(target)
          return null
        })
      }, [])

      /**
       * Open the workspace picker even when one is already remembered, so the
       * choice shown on the split-tool card can be changed explicitly.
       * @returns {void}
       */
      const chooseWorkspace = useCallback(() => {
        if (workspaceRequest.current !== null) return
        const request = new Promise(resolve => setWorkspacePrompt({ resolve }))
        workspaceRequest.current = request
      }, [])

      /**
       * A session needs an explicit workspace. Never silently fall back to a
       * cwd: when the library has no owning workspace, ask the user.
       * @returns {Promise<{ workspaceId: string, cwd: string } | null>} the chosen target, or null when cancelled.
       */
      const ensureWorkspaceTarget = useCallback(async () => {
        const chosen = workspaceTarget.current
        if (chosen !== null && typeof chosen.workspaceId === 'string' && chosen.workspaceId !== '') return chosen
        if (workspaceRequest.current !== null) return await workspaceRequest.current
        if (catalog !== null && catalog.target !== null && typeof catalog.target.workspaceId === 'string' && catalog.target.workspaceId !== '') {
          return { workspaceId: catalog.target.workspaceId, cwd: typeof catalog.target.cwd === 'string' ? catalog.target.cwd : '' }
        }
        // The Host matches the library folder by its own path rules; when that
        // misses (separator/case/trailing-slash spelling), the bootstrap list
        // still holds the workspace. Reuse it instead of asking the user to
        // create a second workspace for the same folder.
        if (catalog !== null && typeof catalog.libraryDir === 'string' && catalog.libraryDir !== '') {
          const match = (Array.isArray(workspaces) ? workspaces : []).find(item => item !== null && typeof item === 'object'
            && samePath(item.path, catalog.libraryDir))
          if (match !== undefined) {
            const target = { workspaceId: String(match.id), cwd: typeof match.path === 'string' ? match.path : catalog.libraryDir }
            workspaceTarget.current = target
            if (library !== null) writeStoredWorkspace(library.id, target)
            setCatalog(current => current === null ? current : { ...current, target })
            return target
          }
        }
        const request = new Promise(resolve => setWorkspacePrompt({ resolve }))
        workspaceRequest.current = request
        const picked = await request
        // Cancelling is not a failure, but silence made every session entry look
        // broken. One notice here covers split, chapter and right-column entries.
        if (picked === null) showNotice(format('workspaceRequired'))
        return picked
      }, [catalog, library, showNotice, workspaces])

      const createWorkspace = useCallback(async path => {
        const service = clientContext === null || clientContext === undefined ? null : clientContext.get('workspaces')
        if (service === null || service === undefined || typeof service.create !== 'function') {
          throw new Error(format('workspaceUnavailable'))
        }
        let view
        try {
          view = await service.create({ path })
        } catch (error) {
          throw new Error(`${format('workspaceCreateFailed')} (${errorText(error)})`)
        }
        const target = { workspaceId: String(view.id), cwd: typeof view.path === 'string' ? view.path : path }
        workspaceTarget.current = target
        if (library !== null) writeStoredWorkspace(library.id, target)
        setCatalog(current => current === null ? current : { ...current, target })
        setWorkspaces(current => {
          const entry = { id: target.workspaceId, title: typeof view.title === 'string' ? view.title : '', path: target.cwd }
          return [entry, ...current.filter(item => item.id !== entry.id)]
        })
        resolveWorkspacePrompt(target)
        return target
      }, [library, resolveWorkspacePrompt])

      const pickWorkspace = useCallback(workspace => {
        const target = { workspaceId: String(workspace.id), cwd: workspace.path }
        workspaceTarget.current = target
        if (library !== null) writeStoredWorkspace(library.id, target)
        setCatalog(current => current === null ? current : { ...current, target })
        resolveWorkspacePrompt(target)
      }, [library, resolveWorkspacePrompt])

      const resumeOrCreate = useCallback(async (chapter, mode, options) => {
        if (book === null || catalog === null || creatingRef.current) return
        const artifact = options !== undefined && typeof options.artifact === 'string' ? options.artifact.trim() : ''
        const key = `${book.id}|${chapter.code}|${mode}|${artifact}`
        if (inFlightSessions.current.has(key)) return
        inFlightSessions.current.add(key)
        try {
        const tier = mode === 'qa' && options !== undefined && SESSION_TIERS.includes(options.tier) ? options.tier : ''
        const limit = typeof catalog.resumeRatio === 'number' ? catalog.resumeRatio : 0.85
        const current = options !== undefined && options.forceNew === true
          ? null
          : findCurrentSession(book.id, chapter.code, mode, artifact)
        // A continuation keeps the answer style of the conversation it extends,
        // so `答疑·精读` stays `答疑·精读（续 2）` instead of losing the tier word.
        const carriedTier = tier !== '' ? tier : current !== null ? readSessionTier(current.id) : ''
        const sameTier = current === null || tier === '' || readSessionTier(current.id) === tier
        if (current !== null && sameTier) {
          let ratio = 0
          let known = current.pending !== true
          if (current.pending !== true) {
            try {
              const payload = await request('GET', `context?session=${encodeURIComponent(current.id)}`)
              const context = payload.context
              if (context !== null && context !== undefined && typeof context.ratio === 'number') ratio = context.ratio
              else known = false
            } catch {
              known = false
            }
          }
          if (ratio < limit) {
            // A blank session whose draft was deleted gets its address block back.
            // A non-empty draft is preserved because beginPrefill uses `keep`.
            if ((current.pending === true || current.blank === true) && !isSharedBranch(current.id)) {
              await seedExistingSession(current.id, chapter, mode, artifact)
            }
            await flushSave()
            openHostSession(current.id)
            if (previewPdf) void openPdfInSession(current.id)
            showNotice(format('sessionResumed', {
              mode: format(`mode.${mode}`),
              pct: known ? Math.round(ratio * 100) : '?',
            }))
            return
          }
          const continuation = nextContinuation(book.id, chapter.code, mode, artifact)
          const target = await ensureWorkspaceTarget()
          if (target === null) return
          showNotice(format('sessionContinued', { pct: Math.round(ratio * 100) }))
          await createSession(chapter, mode, {
            jump: options !== undefined && options.jumpOnCreate === true,
            continuation,
            target,
            tier: carriedTier,
            artifact,
          })
          return
        }
        // No session to continue (or the caller asked for a fresh one): number the
        // new session after whatever chain the chapter already has.
        const target = await ensureWorkspaceTarget()
        if (target === null) return
        await createSession(chapter, mode, {
          jump: options !== undefined && options.jumpOnCreate === true,
          continuation: nextContinuation(book.id, chapter.code, mode, artifact),
          target,
          tier: carriedTier,
          artifact,
        })
        } finally {
          inFlightSessions.current.delete(key)
        }
      }, [book, catalog, createSession, ensureWorkspaceTarget, findCurrentSession, flushSave, nextContinuation, openPdfInSession, previewPdf, seedExistingSession, showNotice])

      /**
       * The reader's universal session entry. N7b merged 会话(general) into
       * 答疑: the old general slot no longer exists, so this verb resumes or
       * creates the chapter's Q&A conversation (its old general sessions are
       * listed in the same slot). The name stays because the reader's prop
       * contract still calls it this.
       * @returns {Promise<void>} completion.
       */
      const openGeneralSession = useCallback(async () => {
        if (book === null || reader === null || creatingRef.current) return
        const chapter = Array.isArray(book.chapters)
          ? book.chapters.find(item => item !== null && typeof item === 'object' && item.code === reader.code)
          : null
        if (chapter === undefined) {
          showNotice(format('targetMissing'))
          return
        }
        await resumeOrCreate(chapter, 'qa', { jumpOnCreate: true })
      }, [book, reader, resumeOrCreate, showNotice])

      // A 提取/答疑/习题 request from the right column: switch the page to that
      // book first, then let this effect run again with the chapter list in hand.
      useEffect(() => {
        if (sessionRequest === null || catalog === null) return
        const entry = catalog.books.find(candidate => candidate.id === sessionRequest.bookId)
        const chapter = entry === undefined
          ? undefined
          : (entry.chapters ?? []).find(candidate => candidate.code === sessionRequest.code)
        if (entry === undefined || chapter === undefined) {
          setSessionRequest(null)
          showNotice(format('sideForeign'))
          return
        }
        if (book === null || book.id !== sessionRequest.bookId) {
          if (workRef.current === null || workRef.current.bookId !== sessionRequest.bookId) {
            openBook(sessionRequest.bookId)
          }
          return
        }
        setSessionRequest(null)
        void resumeOrCreate(chapter, sessionRequest.mode, { jumpOnCreate: true })
      }, [book, catalog, openBook, resumeOrCreate, sessionRequest, showNotice])

      return {
        openBook,
        backToShelf,
        cancelRename,
        chooseWorkspace,
        closeImport,
        commitRename,
        createWorkspace,
        ensureWorkspaceTarget,
        importSession,
        onClickRow,
        openGeneralSession,
        openImport,
        openPdf,
        openQuestionRow,
        openSessionRow,
        pickWorkspace,
        renameInput,
        resolveWorkspacePrompt,
        resumeOrCreate,
        startRename,
        unlinkSession,
      }
    }
