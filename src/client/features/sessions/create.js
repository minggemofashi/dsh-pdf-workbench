/**
 * The workbench's session-creation verbs: the pending record a click creates,
 * reuse of a blank, the context seed (paths, outline, brief, tier) and
 * the create/resume calls themselves. Everything that decides **what a new
 * conversation knows** lives here; the page keeps the panel, the catalog and the
 * reader state and hands them in.
 * @module dsh-pdf-workbench/client/features/sessions/create
 */

import { chapterQuestionsBrief } from '../questions/brief.js'
import { attachmentsSeed, sessionSeedText } from '../questions/inject.js'
import { loadChapterAttachmentPaths, loadChapterConcepts } from '../reader/chapter-data.js'
import { readAiMode } from '../settings/prefs.js'
import { storedSplitSessionIds } from '../split/session.js'
import { NO_IDS, PANEL_ID, openHostSession, workspacesService } from './host.js'
import { continuationOf, createSessionId, ensureSharedBranch, renameSession, sameDirectory, sessionIsRetained, writeSessionTier } from './index.js'
import { beginPrefill, parseSessionTitle, readSessionTier, sessionService } from './state.js'
import { errorText, request } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { clientContext } from '../../shared/plugin-context.js'
import { useCallback } from '../../shared/react.js'
import { GENERAL_MODE, SESSION_TIERS, TIER_TITLE, TITLE_MODE } from '../../shared/session-modes.js'
import { sideAddress, sideTabsReady } from '../../shared/side-panel.js'

    /**
     * The rule block scoping a conversation to one product. It names the two
     * files, says the conversation may only rewrite them, and tells the model
     * what to say when the user asks for a *new* product: the plugin's product
     * area would not store it, so the honest answer is "open a chapter session".
     * @param {string} artifact - the product stem.
     * @param {{ artifactDir?: string } | null} paths - the chapter's locations.
     * @returns {string} the seeded block.
     */
    function artifactSeed(artifact, paths) {
      const dir = paths !== null && paths !== undefined && typeof paths.artifactDir === 'string' ? paths.artifactDir : ''
      return [
        `产物：${artifact}（本章产物区里的这个文件，.md 和 .pdf 同名）`,
        dir === '' ? '' : `产物文件：${dir}${artifact}.md、${dir}${artifact}.pdf`,
        '本会话是这个产物的专属会话：只修改它（article_pdf 用同一个 title 覆盖，不要改标题），不要新建其它 PDF 或 Markdown。',
        '如果用户要求新的产物：先说明「新产物不会存进本插件的产物区」，并建议回到本章另开一个会话；不要在产物目录里落新文件。',
      ].filter(Boolean).join('\n')
    }

    /**
     * The verbs that create, resume, seed and settle a workbench conversation.
     *
     * The page owns every value below (its state, refs and setters); the hook
     * only closes over them, so the functions keep the identity rules they had
     * inside the component — a `useCallback` re-runs exactly when one of those
     * inputs changes. Nothing here writes the reading position, the shelf or the
     * catalog: those stay the page's.
     *
     * @param {object} deps - the page's handles.
     * @param {*} deps.archivedIds - the ids of archived sessions (no continuation lands on one).
     * @param {*} deps.book - the open work chapter's book row (`null` when the shelf is showing).
     * @param {*} deps.books - every book in the open library.
     * @param {*} deps.catalog - the loaded catalog (library and artifact paths).
     * @param {*} deps.createSessionRef - ref pointing at `createSession`, for callers that must not re-bind.
     * @param {*} deps.creatingRef - the "one creation at a time" guard.
     * @param {*} deps.flushSave - writes the debounced reading position right away.
     * @param {*} deps.freshPending - ref set of pending ids that were never handed a draft.
     * @param {*} deps.pendingDrafts - ref map of drafts by pending session id.
     * @param {*} deps.pendingRef - ref mirroring the pending record.
     * @param {*} deps.previewPdf - open the chapter PDF next to a new session.
     * @param {*} deps.readerRef - ref mirroring the reader state (which page is on screen).
     * @param {*} deps.refreshSessions - re-reads the session list from the host.
     * @param {*} deps.sessionList - the host session list (ids and summaries).
     * @param {*} deps.setCreateError - reports a failed creation on the chapter row.
     * @param {*} deps.setCreatingKey - marks which chapter row is being created.
     * @param {*} deps.setCreatingMode - marks which mode is being created.
     * @param {*} deps.setPending - rewrites the pending record.
     * @param {*} deps.showNotice - the transient notice line.
     * @returns {object} the seven verbs the page still calls itself:
     *   `createSession`, `findCurrentSession`, `nextContinuation`,
     *   `seedExistingSession`, `openPdfInSession`, `settlePending`,
     *   `archiveSessionRow`.
     */
    export function useSessionFactory(deps) {
      const {
        archivedIds,
        book,
        books,
        catalog,
        createSessionRef,
        creatingRef,
        flushSave,
        freshPending,
        links,
        pendingDrafts,
        pendingRef,
        previewPdf,
        readerRef,
        refreshSessions,
        sessionList,
        setCreateError,
        setCreatingKey,
        setCreatingMode,
        setPending,
        showNotice,
      } = deps

      const removePendingRecord = useCallback(async id => {
        freshPending.current.delete(id)
        setPending(previous => {
          if (!(id in previous)) return previous
          const next = { ...previous }
          delete next[id]
          return next
        })
        try {
          const payload = await request('POST', 'pending/remove', { sessionId: id })
          if (payload.pending !== null && typeof payload.pending === 'object') setPending(payload.pending)
        } catch {
          // The local removal above is enough; a stale record expires on the next settle.
        }
      }, [])

      const registerPending = useCallback(async record => {
        freshPending.current.add(record.sessionId)
        const payload = await request('POST', 'pending', record)
        if (payload.pending !== null && typeof payload.pending === 'object') setPending(payload.pending)
      }, [])

      /** Bring the workbench panel back if archiving a selected session cleared it. */
      const restorePanel = useCallback(() => {
        const layout = clientContext === null ? null : clientContext.get('layout')
        if (layout === null || layout === undefined || typeof layout.selectPanel !== 'function') return
        const info = layout.panelInfo
        const active = info !== undefined && typeof info.getSnapshot === 'function'
          ? info.getSnapshot().activePanelId
          : PANEL_ID
        if (active !== PANEL_ID) layout.selectPanel(PANEL_ID)
      }, [])

      const archiveSessionRow = useCallback(async id => {
        const workspaces = workspacesService()
        if (workspaces === null || typeof workspaces.archiveSession !== 'function') return false
        try {
          await workspaces.archiveSession(id)
          return true
        } catch {
          return false
        } finally {
          restorePanel()
        }
      }, [restorePanel])

      /**
       * Resolve every session the workbench started but nobody used: a started
       * one gets its workbench title; an unused blank is archived and forgotten.
       * Legacy titled blanks from earlier versions are archived too. `keepId` is
       * the blank about to be reused by the current New and is left alone.
       * @param {string | null | undefined} keepId - a blank to leave alone.
       * @param {boolean} [force] - also archive the currently selected blank (explicit cleanup).
       * @param {boolean} [quiet] - skip the page notice when the settings dialog reports it.
       * @returns {Promise<number>} how many blank sessions were archived.
       */
      const settlePending = useCallback(async (keepId, force, quiet) => {
        const sessions = sessionService()
        if (sessions === null || sessions.list === undefined) return 0
        const list = sessions.list.getSnapshot()
        // Only settle against a complete list; a pending phase would look like "session gone".
        if (list === null || list.phase !== 'ready' || list.byId === undefined) return 0
        const targetPath = catalog === null ? '' : catalog.target.cwd
        const pending = pendingRef.current
        let archived = 0
        for (const [id, entry] of Object.entries(pending)) {
          if (id === keepId) continue
          const summary = list.byId[id]
          if (summary === undefined) {
            await removePendingRecord(id)
            continue
          }
          if (summary.blank === true) {
            // The selected blank must not be archived automatically: that would
            // clear the main selection and pull the page into the Conversation.
            if (force !== true && sessionIsRetained(id)) continue
            if (await archiveSessionRow(id)) archived += 1
            await removePendingRecord(id)
            continue
          }
          try {
            await renameSession(id, entry.title)
            await removePendingRecord(id)
          } catch {
            // Try again on the next mount or creation.
          }
        }
        // Blanks left by earlier versions already carry a workbench title.
        const workspaces = workspacesService()
        const archivedIds = workspaces === null || workspaces.list === undefined
          ? NO_IDS
          : new Set(workspaces.list.getSnapshot().archivedSessionIds ?? [])
        for (const id of list.ids) {
          if (id === keepId || id in pending || archivedIds.has(id)) continue
          const summary = list.byId[id]
          if (summary === undefined || summary.blank !== true || summary.origin === 'subagent') continue
          if (pendingDrafts.current.has(id)) continue
          if (typeof summary.cwd === 'string' && summary.cwd !== '' && targetPath !== '' && !sameDirectory(summary.cwd, targetPath)) continue
          if (parseSessionTitle(summary.title) === null) continue
          if (force !== true && sessionIsRetained(id)) continue
          if (await archiveSessionRow(id)) archived += 1
        }
        if (archived > 0) {
          refreshSessions()
          if (quiet !== true) showNotice(format('cleanupNotice', { n: archived }))
        }
        return archived
      }, [archiveSessionRow, catalog, refreshSessions, removePendingRecord, showNotice])

      /**
       * Find an existing untitled blank in the target Workspace, so New reuses
       * the workspace's blank instead of leaving another corpse behind. Titled
       * blanks are never reused: their stale title would stick to the session.
       * @returns {string | null} the blank session id.
       */
      const findReusableBlank = useCallback(() => {
        const sessions = sessionService()
        const workspaces = workspacesService()
        if (sessions === null || sessions.list === undefined || catalog === null) return null
        const list = sessions.list.getSnapshot()
        if (list === null || list.phase !== 'ready' || list.byId === undefined) return null
        const target = catalog.target
        const archivedIds = workspaces === null || workspaces.list === undefined
          ? NO_IDS
          : new Set(workspaces.list.getSnapshot().archivedSessionIds ?? [])
        // A split conversation holds the split preset as its composer draft while
        // it is still blank; adopting it would hand that preset to a chapter.
        const splitIds = storedSplitSessionIds()
        const workspace = target.workspaceId !== null && workspaces !== null && workspaces.list !== undefined
          ? workspaces.list.getSnapshot().items.find(item => item.workspaceId === target.workspaceId)
          : undefined
        for (const id of list.ids) {
          if (archivedIds.has(id)) continue
          if (splitIds.has(id)) continue
          const summary = list.byId[id]
          if (summary === undefined || summary.blank !== true || summary.origin === 'subagent') continue
          // A workbench-created pending blank already carries one preset prompt
          // (or is about to). Reusing it for another mode would append the next
          // preset to that draft; leave it for cleanup instead.
          if (id in (pendingRef.current ?? {}) || freshPending.current.has(id)) continue
          if (pendingDrafts.current.has(id)) continue
          if (typeof summary.title === 'string' && summary.title !== '') continue
          if (typeof summary.cwd === 'string' && summary.cwd !== '' && target.cwd !== '' && !sameDirectory(summary.cwd, target.cwd)) continue
          if (workspace !== undefined && Array.isArray(workspace.sessionIds) && !workspace.sessionIds.includes(id)) continue
          return id
        }
        return null
      }, [catalog])

      /**
       * The product a session's placement names, when its title was truncated
       * (the Host caps titles at 80 characters, so the link may be the only
       * surviving evidence).
       * @param {string} id - session id.
       * @param {string} bookId - catalog book id.
       * @param {string} code - chapter code.
       * @returns {string} the product stem, or ''.
       */
      const linkedArtifact = useCallback((id, bookId, code) => {
        const entries = links !== null && typeof links === 'object' && Array.isArray(links[id]) ? links[id] : []
        const hit = entries.find(entry => entry !== null && typeof entry === 'object'
          && entry.bookId === bookId && entry.code === code && typeof entry.artifact === 'string' && entry.artifact !== '')
        return hit === undefined ? '' : hit.artifact
      }, [links])

      /**
       * The session a chapter's mode group should continue, if any: the newest
       * titled session for that chapter, mode and (when given) product, or a
       * pending blank created but never sent. Linked (imported) placements are
       * deliberately not candidates: a conversation keeps the chapter its own
       * title names.
       * @param {string} bookId - catalog book id.
       * @param {string} code - chapter code.
       * @param {string} mode - the group.
       * @param {string} [artifact] - the product the group belongs to, or '' for a chapter conversation.
       * @returns {{ id: string, pending: boolean } | null} the session to continue.
       */
      const findCurrentSession = useCallback((bookId, code, mode, artifact = '') => {
        for (const [id, entry] of Object.entries(pendingRef.current ?? {})) {
          if (entry.bookId !== bookId || entry.code !== code || entry.mode !== mode) continue
          const parsed = parseSessionTitle(entry.title)
          if ((parsed === null ? '' : parsed.artifact) !== artifact) continue
          const summary = sessionList === null || sessionList.byId === undefined ? undefined : sessionList.byId[id]
          if (summary !== undefined && summary.blank !== true) continue
          if (archivedIds.has(id)) continue
          return { id, pending: true, blank: true }
        }
        if (sessionList === null || sessionList === undefined || sessionList.phase !== 'ready' || !Array.isArray(sessionList.ids)) return null
        let best = null
        for (const id of sessionList.ids) {
          const summary = sessionList.byId[id]
          if (summary === undefined || archivedIds.has(id) || summary.origin === 'subagent') continue
          const parsed = parseSessionTitle(summary.title)
          if (parsed === null || parsed.code !== code || parsed.mode !== mode) continue
          const book = books.find(item => item.id === parsed.bookKey)
            ?? books.find(item => item.title === parsed.bookKey)
          if (book === undefined || book.id !== bookId) continue
          // A chapter group never continues an artifact conversation, and an
          // artifact group only continues its own product's conversations.
          const owns = parsed.artifact !== '' ? parsed.artifact : linkedArtifact(id, bookId, code)
          if (owns !== artifact) continue
          const updatedAt = typeof summary.updatedAt === 'number' ? summary.updatedAt : 0
          if (best === null || updatedAt > best.updatedAt) best = { id, updatedAt, blank: summary.blank === true }
        }
        return best === null ? null : { id: best.id, pending: false, blank: best.blank }
      }, [archivedIds, books, linkedArtifact, sessionList])

      /**
       * The next chain number for one chapter, mode and product (0 when the
       * first session is still missing).
       * @param {string} bookId - catalog book id.
       * @param {string} code - chapter code.
       * @param {string} mode - the group.
       * @param {string} [artifact] - the product the group belongs to, or ''.
       * @returns {number} the number a continuation title should carry.
       */
      const nextContinuation = useCallback((bookId, code, mode, artifact = '') => {
        if (sessionList === null || sessionList === undefined || !Array.isArray(sessionList.ids)) return 0
        let max = 0
        for (const id of sessionList.ids) {
          const summary = sessionList.byId[id]
          if (summary === undefined || archivedIds.has(id) || summary.origin === 'subagent') continue
          const parsed = parseSessionTitle(summary.title)
          if (parsed === null || parsed.code !== code || parsed.mode !== mode) continue
          const book = books.find(item => item.id === parsed.bookKey)
            ?? books.find(item => item.title === parsed.bookKey)
          if (book === undefined || book.id !== bookId) continue
          const owns = parsed.artifact !== '' ? parsed.artifact : linkedArtifact(id, bookId, code)
          if (owns !== artifact) continue
          max = Math.max(max, continuationOf(summary.title))
        }
        return max === 0 ? 0 : max + 1
      }, [archivedIds, books, linkedArtifact, sessionList])

      /**
       * Read the chapter outline saved by the digest, if one exists.
       * @param {string} bookId - catalog book id.
       * @param {string} code - chapter code.
       * @returns {Promise<string>} the outline Markdown, or an empty string.
       */
      const loadOutline = useCallback(async (bookId, code) => {
        try {
          const payload = await request('GET', `artifact?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}&name=${encodeURIComponent('提纲-all.md')}`)
          return typeof payload.text === 'string' ? payload.text : ''
        } catch {
          return ''
        }
      }, [])

      /**
       * The context line every new conversation starts with: which book, chapter
       * and PDF it belongs to. The open reader only contributes the PDF name it
       * shows; its page is UI state and is never injected.
       * @param {object} bookRow - catalog book row.
       * @param {object} chapter - catalog chapter row.
       * @returns {string} the header line.
       */
      const seedFor = useCallback((bookRow, chapter, paths, tier, attachments, concepts, mode) => {
        const shown = readerRef.current
        const sameChapter = shown !== null && shown.bookId === bookRow.id && shown.code === chapter.code
        const position = sameChapter
          ? {
            pdf: shown.name === '' ? `${shown.fileName}.pdf` : shown.name,
            page: shown.page,
            mode: shown.mode,
          }
          : null
        return sessionSeedText(bookRow, chapter, position, paths ?? null, readAiMode() === 'daily', tier, attachments, concepts, mode)
      }, [])

      /**
       * Restore the address seed when a blank session's draft is empty, without
       * appending it to a draft the user is already editing.
       * @param {string} sessionId - the session about to open.
       * @param {object} chapter - catalog chapter row.
       * @param {string} mode - session type.
       * @param {string} [artifact] - the product this conversation belongs to, or ''.
       * @returns {Promise<void>} completion (best effort).
       */
      const seedExistingSession = useCallback(async (sessionId, chapter, mode, artifact = '') => {
        if (book === null || catalog === null) return
        const paths = {
          libraryDir: typeof catalog.libraryDir === 'string' ? catalog.libraryDir : '',
          bookDir: typeof catalog.fragmentDir === 'string' && catalog.fragmentDir !== ''
            && typeof book.dir === 'string' && book.dir !== ''
            ? `${catalog.fragmentDir}\\${book.dir}`
            : '',
          pdfPath: typeof chapter.pdfPath === 'string' ? chapter.pdfPath : '',
          artifactDir: typeof catalog.artifactDir === 'string' && catalog.artifactDir !== ''
            ? `${catalog.artifactDir}\\${book.id}\\${chapter.code}\\`
            : '',
        }
        // The shared-prefix base session already read this chapter; no brief is
        // injected into the conversation any more.
        const cachePart = ''
        const tier = mode === 'qa' ? readSessionTier(sessionId) : ''
        const questionPart = mode === GENERAL_MODE ? '' : await chapterQuestionsBrief(book.id, chapter.code)
        // Every session type is chapter-scoped, so every type learns where the
        // chapter's attachments are — a general conversation used to stay "bare"
        // and the model could not open a file the reader had just attached.
        const attachments = await loadChapterAttachmentPaths(book.id, chapter.code)
        const concepts = mode === GENERAL_MODE ? [] : await loadChapterConcepts(book.id, chapter.code)
        const draft = mode === GENERAL_MODE
          ? [
            `${format('generalSeedBook')}：${book.title === '' ? book.id : `${book.title}（${book.id}）`}`,
            `${format('generalSeedLibrary')}：${paths.libraryDir}`,
            paths.bookDir === '' ? '' : `${format('generalSeedBookDir')}：${paths.bookDir}`,
            paths.pdfPath === '' ? '' : `${format('generalSeedPdf')}：${paths.pdfPath}`,
            attachmentsSeed(attachments),
            cachePart,
          ].filter(Boolean).join('\n')
          : [seedFor(book, chapter, paths, tier, attachments, concepts, mode), artifact === '' ? '' : artifactSeed(artifact, paths), questionPart, cachePart, format('sessionQuestionLead')].filter(Boolean).join('\n\n')
        const prefill = await beginPrefill(sessionId, draft, 'keep')
        if (prefill.reference !== null) {
          try { prefill.reference.release() } catch { /* already released */ }
        }
      }, [beginPrefill, book, catalog, seedFor])

      /**
       * Whether the right column would open our own chapter tab. An address no
       * type claims would throw inside `openResource`, so ask the registry first.
       * @param {string} address - the chapter address.
       * @returns {boolean} true when our tab type is in force.
       */
      const sideTabAvailable = address => {
        const tabs = clientContext === null ? null : clientContext.get('sidebarRightTabs')
        if (tabs === null || tabs === undefined) return false
        if (typeof tabs.candidates === 'function') {
          try {
            return tabs.candidates(address).length > 0
          } catch {
            return false
          }
        }
        if (typeof tabs.claim === 'function') {
          try {
            tabs.claim(address)
            return true
          } catch {
            return false
          }
        }
        return false
      }

      /**
       * After leaving for a conversation, show the chapter PDF in that session's
       * right column. The column only accepts an open once the conversation's
       * seat has mounted, so this waits for it briefly instead of failing.
       * @param {string} sessionId - the session just opened.
       * @returns {Promise<void>} completion (best effort).
       */
      const openPdfInSession = useCallback(async sessionId => {
        const shown = readerRef.current
        if (shown === null) return
        const params = new URLSearchParams({ book: shown.bookId, code: shown.code })
        if (shown.name !== '') params.set('name', shown.name)
        let rel = ''
        try {
          const payload = await request('GET', `pdf-ref?${params.toString()}`)
          rel = typeof payload.rel === 'string' ? payload.rel : ''
        } catch {
          return
        }
        if (rel === '') return
        const sidebar = clientContext === null ? null : clientContext.get('sidebarRight')
        if (sidebar === null || sidebar === undefined || typeof sidebar.openResource !== 'function') return
        // Our own tab type has the reader's page navigation and follows it; the
        // plain file tab stays as the fallback for a build without that column.
        const own = sideAddress(shown.bookId, shown.code)
        const useOwn = sideTabsReady && sideTabAvailable(own)
        const address = useOwn ? own : `dsh-resource://file/session/${sessionId}/${rel}`
        const options = useOwn
          ? {
            destination: 'sidebar',
            params: { page: shown.page, variant: shown.variant === 'translated' ? 'translated' : '' },
          }
          : { destination: 'sidebar' }
        let attempts = 0
        const tryOpen = () => {
          attempts += 1
          const mounted = sidebar.mounted !== undefined && typeof sidebar.mounted.getSnapshot === 'function'
            ? sidebar.mounted.getSnapshot()
            : undefined
          if (mounted === sessionId) {
            try {
              sidebar.openResource(address, options)
              return
            } catch {
              // The seat is mounted but not adopted yet; try again.
            }
          }
          if (attempts < 40) {
            window.setTimeout(tryOpen, 100)
            return
          }
          showNotice(format('readerInSessionFailed'))
        }
        window.setTimeout(tryOpen, 80)
      }, [showNotice])

      const createSession = useCallback(async (chapter, mode, options) => {
        if (book === null || catalog === null || creatingRef.current) return
        const target = options !== undefined && options.target !== undefined ? options.target : catalog.target
        if (target.workspaceId === null || target.workspaceId === '') {
          setCreateError({ bookId: book.id, code: chapter.code, message: format('workspaceRequired') })
          return
        }
        creatingRef.current = true
        const continuation = options !== undefined && Number(options.continuation) >= 2 ? Number(options.continuation) : 0
        const artifact = options !== undefined && typeof options.artifact === 'string' ? options.artifact.trim() : ''
        const tier = mode === 'qa' && options !== undefined && SESSION_TIERS.includes(options.tier) ? options.tier : ''
        // The title carries the tier word right after the mode (`答疑·精读（续 2）`),
        // so a session list says which answer style it was created with.
        const modeTitle = artifact === '' ? TITLE_MODE[mode] : `${artifact} · ${TITLE_MODE[mode]}`
        const tierTitle = tier === '' ? '' : `·${TIER_TITLE[tier]}`
        const title = `[${book.id} ${chapter.code}] ${modeTitle}${tierTitle}${continuation === 0 ? '' : `（续 ${continuation}）`}`
        setCreatingKey(`${book.id}|${chapter.code}`)
        setCreatingMode(mode)
        setCreateError(null)
        try {
          // Both modes keep the whole-chapter prefix: the user confirmed a
          // page-only context answers worse. What the mode changes is the answer
          // style (see the seed text) — thinking depth itself comes from the DSH
          // model, which this plugin does not override.
          let sessionId = ''
          try {
            sessionId = await ensureSharedBranch(book.id, chapter.code, mode === GENERAL_MODE ? 'general' : mode)
          } catch {
            sessionId = ''
          }
          if (sessionId === '') {
            // Reuse the workspace blank when there is one; settle everything else.
            const reuseId = findReusableBlank()
            await settlePending(reuseId)
            const base = target.workspaceId !== null ? { workspaceId: target.workspaceId } : { cwd: target.cwd }
            try {
              sessionId = await createSessionId(reuseId === null ? base : { ...base, sessionId: reuseId })
            } catch (error) {
              // A refused reuse (cwd, membership, preset) falls back to a fresh session.
              if (reuseId === null) {
                setCreateError({
                  bookId: book.id,
                  code: chapter.code,
                  message: `${format('sessionCreateFailed')} (${errorText(error)})`,
                })
                return
              }
              try {
                sessionId = await createSessionId(base)
              } catch (fallbackError) {
                setCreateError({
                  bookId: book.id,
                  code: chapter.code,
                  message: `${format('sessionCreateFailed')} (${errorText(fallbackError)})`,
                })
                return
              }
            }
          }
          if (tier !== '') writeSessionTier(sessionId, tier)
          // A durable chapter placement. The title alone is not enough: the host
          // caps a session title at 80 characters, so a long book id (15 Puzzle)
          // truncates before `cNN] mode` and the title parser cannot place the
          // session. The link keeps it in the chapter list and in the year stats.
          try {
            await request('POST', 'links', { sessionId, bookId: book.id, code: chapter.code, mode, artifact })
          } catch {
            // Without a link the title still places well-formed sessions.
          }
          try {
            await registerPending({ sessionId, bookId: book.id, code: chapter.code, mode, title })
          } catch {
            // Without a pending record the session would stay unclassified; name it now.
            try {
              await renameSession(sessionId, title)
            } catch (error) {
              setCreateError({
                bookId: book.id,
                code: chapter.code,
                message: `${format('sessionRenameFailed')} (${errorText(error)})`,
                sessionId,
                title,
              })
              refreshSessions()
              return
            }
          }
          refreshSessions()
          showNotice(format('sessionCreated', { title }))
          // Every new conversation starts knowing which book, chapter and PDF it
          // belongs to, and where that file sits on disk; a continuation also
          // starts from the chapter outline.
          const paths = catalog === null
            ? null
            : {
              libraryDir: typeof catalog.libraryDir === 'string' ? catalog.libraryDir : '',
              bookDir: typeof catalog.fragmentDir === 'string' && catalog.fragmentDir !== ''
                && typeof book.dir === 'string' && book.dir !== ''
                ? `${catalog.fragmentDir}\\${book.dir}`
                : '',
              pdfPath: typeof chapter.pdfPath === 'string' ? chapter.pdfPath : '',
              artifactDir: typeof catalog.artifactDir === 'string' && catalog.artifactDir !== ''
                ? `${catalog.artifactDir}\\${book.id}\\${chapter.code}\\`
                : '',
            }
          let hasOutline = false
          // The chapter's shared brief: a ready one replaces reading the PDF
          // again; otherwise this session is asked to build it. General sessions
          // take it too, because they are still chapter-scoped.
          const pdfPath = paths === null || typeof paths.pdfPath !== 'string' ? '' : paths.pdfPath
          // The shared-prefix base session already read this chapter; no brief is
          // injected into the conversation any more.
          const cachePart = ''
          let draft
          if (mode === GENERAL_MODE) {
            // The universal session carries addresses (and the chapter's
            // attachments): no outline and no purpose prompt.
            const bookDir = paths !== null && typeof paths.bookDir === 'string' ? paths.bookDir : ''
            const attachments = await loadChapterAttachmentPaths(book.id, chapter.code)
            draft = [
              `${format('generalSeedBook')}：${book.title === '' ? book.id : `${book.title}（${book.id}）`}`,
              `${format('generalSeedLibrary')}：${paths === null ? '' : paths.libraryDir}`,
              bookDir === '' ? '' : `${format('generalSeedBookDir')}：${bookDir}`,
              pdfPath === '' ? '' : `${format('generalSeedPdf')}：${pdfPath}`,
              attachmentsSeed(attachments),
              cachePart,
            ].filter(Boolean).join('\n')
          } else {
            const attachments = await loadChapterAttachmentPaths(book.id, chapter.code)
            const concepts = await loadChapterConcepts(book.id, chapter.code)
            const parts = [seedFor(book, chapter, paths, tier, attachments, concepts, mode)]
            const questionPart = await chapterQuestionsBrief(book.id, chapter.code)
            if (questionPart !== '') parts.push(questionPart)
            if (cachePart !== '') parts.push(cachePart)
            if (artifact !== '') parts.push(artifactSeed(artifact, paths))
            if (continuation >= 2) {
              const outline = await loadOutline(book.id, chapter.code)
              if (outline !== '') {
                parts.push(outline)
                hasOutline = true
              }
            }
            // The reader's page is deliberately not poured into the seed any more:
            // the model reaches for it itself (`pdf_page` with no page argument
            // answers with the page on screen), which keeps a fresh conversation
            // cheap and never pins it to a page the user has already left.
            // End every preset prompt with a lead-in: some hosts mishandle a prompt
            // that ends without a separator, and this line gives the user a cursor.
            draft = `${parts.join('\n\n')}\n\n${format('sessionQuestionLead')}`
          }
          let draftReference = null
          const prefill = await beginPrefill(sessionId, draft)
          if (prefill.applied) {
            showNotice(format(hasOutline ? 'sessionWithOutline' : 'sessionWithContext'))
          }
          if (options !== undefined && options.jump === true) {
            draftReference = prefill.reference
          } else {
            // Without a jump the draft may not survive until the row is opened,
            // so remember it and apply it again when that happens.
            pendingDrafts.current.set(sessionId, draft)
            if (prefill.reference !== null) {
              try { prefill.reference.release() } catch { /* already released */ }
            }
          }
          // The reader's New buttons leave for the new conversation directly, and
          // take the PDF with them into the session's right column.
          if (options !== undefined && options.jump === true) {
            await flushSave()
            openHostSession(sessionId)
            if (previewPdf) void openPdfInSession(sessionId)
          }
          if (draftReference !== null) {
            try { draftReference.release() } catch { /* already released */ }
          }
          return sessionId
        } finally {
          creatingRef.current = false
          setCreatingKey('')
          setCreatingMode('')
        }
      }, [book, catalog, findReusableBlank, flushSave, loadOutline, openPdfInSession, previewPdf, refreshSessions, registerPending, seedFor, settlePending, showNotice])
      createSessionRef.current = createSession

      return {
        archiveSessionRow,
        createSession,
        findCurrentSession,
        nextContinuation,
        openPdfInSession,
        seedExistingSession,
        settlePending,
      }
    }
