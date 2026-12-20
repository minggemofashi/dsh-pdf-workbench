/**
 * The general-conversation surface: the Workspace store page and the main-column
 * chat for a real native `chat` Session.
 *
 * No model backend is invented here. Creation, retention, streaming events,
 * prompt, cancel and rename all go through DSH's own Session service; the
 * plugin only adds its shelf/Workspace UI, registry tag, day grouping and the
 * re-used FLUX message renderer and official speech hook.
 *
 * @module dsh-pdf-workbench/client/features/general/pane
 */
import React from 'react'
import { format } from '../../shared/locale.js'
import { h, useCallback, useEffect, useMemo, useRef, useState } from '../../shared/react.js'
import { clientContext } from '../../shared/plugin-context.js'
import { ChatBubble, chatMessages, emptyChatView } from '../chat/pane.js'
import { useChatContext } from '../chat/context.js'
import { ChatStatusBar } from '../chat/status-bar.js'
import { useVoiceDictation } from '../chat/voice-input.js'
import { loadKatex } from '../reader/overlay.js'
import { useArchivedIds, usePinnedIds } from '../sessions/host.js'
import { sessionService, useSessionList } from '../sessions/state.js'
import {
  archiveGeneralSession,
  clearGeneralTrashForWorkspace,
  promoteNewGeneralSession,
  renameGeneralSession,
  restoreGeneralSession,
  setGeneralPinned,
  trashGeneralSession,
  unarchiveGeneralSession,
} from './actions.js'
import {
  MAX_GENERAL_ATTACHMENT_BYTES,
  generalAttachmentContextText,
  generalAttachmentSize,
  generalAttachmentLibrary,
  generalAttachmentUrl,
  generalDraftAttachmentWarnings,
  isGeneralTextAttachmentName,
  loadGeneralLibraryOverview,
  loadGeneralModelCapabilities,
  loadGeneralWebStatus,
  readGeneralPdfAttachmentExcerpt,
  readGeneralTextAttachmentExcerpt,
  removeGeneralAttachmentFile,
  searchGeneralAttachmentNames,
  uploadGeneralAttachmentFile,
} from './attachments.js'
import { GeneralAttachmentPdfViewer } from './pdf-viewer.js'
import {
  generalDayParts,
  generalLibraryContextText,
  generalReasoningByKey,
  generalSearchHits,
  groupGeneralSessions,
  registerGeneralSession,
  selectGeneralSessions,
  splitAssistantSegments,
  splitGeneralHighlight,
  splitPinnedGeneralSessions,
  workspaceOptionLabel,
} from './model.js'
import {
  exportGeneralQuestionDocumentPdf,
  loadGeneralQuestionState,
  removeGeneralQuestionDocument,
  removeGeneralQuestionFromDocument,
  renameGeneralQuestionDocument,
  saveGeneralQuestionDocument,
  searchGeneralQuestionDocuments,
  setGeneralQuestionMode,
  setGeneralQuestionDocumentMap,
  updateGeneralQuestionInDocument,
  updatedGeneralQuestionMap,
} from './documents.js'
import {
  QUESTION_FAILURE_TEXT,
  QUESTION_ORGANIZE_MARK,
  generalQuestionCandidateInstruction,
  generalQuestionDocumentInstruction,
  generalQuestionFeedbackVisibleText,
  generalQuestionFollowupInstruction,
  generalQuestionManualTranscript,
  generalQuestionUpdateInstruction,
  parseGeneralQuestionFeedback,
  questionProtocolOf,
} from './questions.js'
import { useGeneralRegistry } from './registry.js'
import {
  backToGeneralList,
  chooseGeneralWorkspace,
  closeGeneral,
  findGeneralWorkspace,
  openGeneralChat,
  readGeneralChatView,
  rememberGeneralChatView,
  settleGeneralNew,
  startGeneralNew,
} from './state.js'

    /**
     * Readable text for anything thrown or returned as a RemoteFailure.
     * @param {*} reason - failure value.
     * @returns {string} display detail.
     */
    function errorMessageOf(reason) {
      if (reason === null || reason === undefined) return 'unknown error'
      if (typeof reason === 'string') return reason
      if (typeof reason === 'object' && reason.error !== null && reason.error !== undefined && reason.error !== reason && typeof reason.error.message === 'string') {
        return reason.error.message
      }
      if (typeof reason === 'object' && typeof reason.message === 'string' && reason.message !== '') return reason.message
      return String(reason)
    }

    /**
     * One Workspace selector shared by both general pages.
     * @param {{ workspaces?: Array<object>, value?: string, onChange: (id: string) => void, compact?: boolean, disabled?: boolean }} props - choices and handler.
     * @returns {import('react').ReactElement} the labelled select.
     */
    function GeneralWorkspaceSelect(props) {
      const workspaces = Array.isArray(props.workspaces) ? props.workspaces : []
      const value = typeof props.value === 'string' ? props.value : ''
      return h('label', { className: props.compact === true ? 'md-gen-workspace is-compact' : 'md-gen-workspace' },
        props.compact === true ? null : h('span', { className: 'md-gen-workspace-label' }, format('generalWorkspace')),
        h('select', {
          className: 'md-gen-select',
          value,
          disabled: props.disabled === true || workspaces.length === 0,
          'aria-label': format('generalWorkspace'),
          title: format('generalWorkspace'),
          onChange: event => props.onChange(event.target.value),
        },
          h('option', { value: '' }, format('generalChooseWorkspace')),
          workspaces.map(workspace => h('option', { key: String(workspace.id), value: String(workspace.id) }, workspaceOptionLabel(workspace)))
        ))
    }

    /**
     * One Session's attachment library popover. Files are uploaded directly to
     * the Host library; the panel lists names/sizes, opens PDFs in the plugin's
     * isolated in-column viewer (modifier-click keeps the raw new-tab link),
     * opens other kinds raw in a new tab, and removes a file on request.
     * @param {{ sessionId: string, onClose: () => void, onOpenPdf?: (item: object) => void, onRemoved?: (name: string) => void }} props - owning Session, close verb and optional PDF tab callbacks.
     * @returns {import('react').ReactElement} the panel.
     */
    function GeneralAttachmentsPanel(props) {
      const sessionId = props.sessionId
      const inputRef = useRef(null)
      const [items, setItems] = useState([])
      const [dir, setDir] = useState('')
      const [copied, setCopied] = useState(false)
      const [status, setStatus] = useState('loading')
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)

      const refresh = useCallback(async () => {
        setStatus('loading')
        setError('')
        try {
          const loaded = await generalAttachmentLibrary(sessionId)
          setItems(loaded.items)
          setDir(loaded.dir)
          setStatus('ready')
        } catch (reason) {
          setStatus('error')
          setError(format('generalAttachmentListFailed', { message: errorMessageOf(reason) }))
        }
      }, [sessionId])

      useEffect(() => { void refresh() }, [refresh, props.revision])

      const upload = async files => {
        if (busy || !Array.isArray(files) || files.length === 0) return
        setBusy(true)
        setError('')
        try {
          for (const file of files) {
            await uploadGeneralAttachmentFile(sessionId, file)
          }
          await refresh()
        } catch (reason) {
          setError(format('generalAttachmentUploadFailed', { message: errorMessageOf(reason) }))
        } finally {
          setBusy(false)
        }
      }

      const remove = async name => {
        if (busy) return
        setBusy(true)
        setError('')
        try {
          await removeGeneralAttachmentFile(sessionId, name)
          setItems(previous => previous.filter(item => item.name !== name))
          if (typeof props.onRemoved === 'function') props.onRemoved(name)
        } catch (reason) {
          setError(format('generalAttachmentRemoveFailed', { message: errorMessageOf(reason) }))
        } finally {
          setBusy(false)
        }
      }

      const copyDir = () => {
        if (dir === '') return
        const clipboard = typeof navigator !== 'undefined' && navigator.clipboard !== undefined && navigator.clipboard !== null
          ? navigator.clipboard
          : null
        if (clipboard === null || typeof clipboard.writeText !== 'function') {
          setError(format('generalAttachmentCopyFailed'))
          return
        }
        void clipboard.writeText(dir).then(() => {
          setCopied(true)
          setError('')
        }).catch(() => setError(format('generalAttachmentCopyFailed')))
      }

      return h('aside', {
        className: 'md-gen-attachments',
        role: 'dialog',
        'aria-label': format('generalAttachmentsTitle'),
      },
        h('div', { className: 'md-gen-att-head' },
          h('h2', { className: 'md-gen-att-title' }, format('generalAttachmentsTitle')),
          h('button', {
            type: 'button', className: 'md-gen-btn md-gen-btn-quiet',
            title: format('generalAttachmentsClose'), 'aria-label': format('generalAttachmentsClose'),
            onClick: props.onClose,
          }, '×')),
        h('p', { className: 'md-gen-att-hint' }, format('generalAttachmentsHint')),
        dir === ''
          ? null
          : h('div', { className: 'md-gen-att-location' },
            h('span', { className: 'md-gen-att-location-label' }, format('generalAttachmentsLocation')),
            h('code', { className: 'md-gen-att-path', title: dir }, dir),
            h('button', {
              type: 'button', className: 'md-gen-btn md-gen-btn-quiet md-gen-att-copy',
              onClick: copyDir,
            }, copied ? format('generalAttachmentsCopied') : format('generalAttachmentsCopyPath'))),
        h('div', { className: 'md-gen-att-tools' },
          h('button', {
            type: 'button', className: 'md-gen-btn md-gen-btn-primary',
            disabled: busy,
            onClick: () => { if (inputRef.current !== null) inputRef.current.click() },
          }, busy ? format('generalAttachmentsUploading') : `＋ ${format('generalAttachmentsAdd')}`),
          h('input', {
            type: 'file', multiple: true, ref: inputRef, style: { display: 'none' },
            onChange: event => {
              const files = Array.from(event.target.files ?? [])
              event.target.value = ''
              if (files.length > 0) void upload(files)
            },
          })),
        error === '' ? null : h('div', { className: 'md-gen-notice is-error', role: 'alert' },
          h('span', { className: 'md-gen-notice-text' }, error),
          status === 'error' ? h('button', { type: 'button', className: 'md-gen-btn', onClick: () => { void refresh() } }, format('generalRetry')) : null),
        status === 'loading'
          ? h('div', { className: 'md-gen-att-empty' }, format('generalAttachmentsLoading'))
          : status === 'ready' && items.length === 0
            ? h('div', { className: 'md-gen-att-empty' }, format('generalAttachmentsEmpty'))
            : items.length > 0
              ? h('ul', { className: 'md-gen-att-list' }, items.map(item => h('li', { key: item.name, className: 'md-gen-att-row' },
                h('a', {
                  className: 'md-gen-att-open',
                  href: generalAttachmentUrl(sessionId, item.name),
                  target: '_blank', rel: 'noopener noreferrer',
                  'data-general-pdf-open': item.kind === 'pdf' ? 'inline' : undefined,
                  title: item.kind === 'pdf' ? format('generalAttachmentOpenPdf') : format('generalAttachmentOpen'),
                  onClick: item.kind === 'pdf' && typeof props.onOpenPdf === 'function'
                    ? event => {
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                      event.preventDefault()
                      props.onOpenPdf(item)
                    }
                    : undefined,
                },
                  item.kind === 'image'
                    ? h('img', {
                      className: 'md-gen-att-thumb',
                      src: generalAttachmentUrl(sessionId, item.name),
                      alt: '', loading: 'lazy',
                    })
                    : null,
                  h('span', { className: 'md-gen-att-text' },
                    h('span', { className: 'md-gen-att-name' }, item.name),
                    h('span', { className: 'md-gen-att-meta' }, `${generalAttachmentSize(item.bytes)} · ${format(item.kind === 'pdf' ? 'generalAttachmentOpenPdf' : 'generalAttachmentOpen')}`))),
                isGeneralTextAttachmentName(item.name) || item.kind === 'pdf'
                  ? h('button', {
                    type: 'button', className: 'md-gen-btn md-gen-btn-quiet md-gen-att-quote',
                    disabled: busy || props.quotingName === item.name || (Array.isArray(props.quotedNames) && props.quotedNames.includes(item.name)),
                    title: format('generalAttachmentQuote'), 'aria-label': format('generalAttachmentQuote'),
                    onClick: () => { if (typeof props.onQuoteText === 'function') props.onQuoteText(item) },
                  }, props.quotingName === item.name
                    ? format('generalAttachmentQuoting')
                    : Array.isArray(props.quotedNames) && props.quotedNames.includes(item.name)
                      ? format('generalAttachmentQuoted') : format('generalAttachmentQuote'))
                  : null,
                h('button', {
                  type: 'button', className: 'md-gen-btn md-gen-btn-quiet md-gen-btn-danger md-gen-att-remove',
                  disabled: busy,
                  title: format('generalAttachmentRemove'), 'aria-label': format('generalAttachmentRemove'),
                  onClick: () => { void remove(item.name) },
                }, format('generalAttachmentRemove')))))
              : null)
    }

    /**
     * The Workspace store list: active / archived / plugin trash, with title +
     * native-message search, pinning, archival and inline rename.
     * @param {object} props - registry, native list, Workspace flags and verbs.
     * @returns {import('react').ReactElement} the list page.
     */
    function GeneralList(props) {
      const registry = props.registry
      const [tab, setTab] = useState('active')
      const [query, setQuery] = useState('')
      const [search, setSearch] = useState({ status: 'idle', items: [], hasMore: false, error: '' })
      const [searchRevision, setSearchRevision] = useState(0)
      const [menu, setMenu] = useState(null)
      const [renameId, setRenameId] = useState('')
      const [renameValue, setRenameValue] = useState('')
      const [rowBusy, setRowBusy] = useState('')
      const [rowError, setRowError] = useState('')
      const [notice, setNotice] = useState('')
      const [clearConfirm, setClearConfirm] = useState(false)

      useEffect(() => {
        setTab('active')
        setQuery('')
        setSearch({ status: 'idle', items: [], hasMore: false, error: '' })
        setMenu(null)
        setRenameId('')
        setRenameValue('')
        setRowBusy('')
        setRowError('')
        setNotice('')
        setClearConfirm(false)
      }, [props.workspaceId])

      useEffect(() => {
        if (menu === null) return undefined
        const onKeyDown = event => {
          if (event.key === 'Escape') setMenu(null)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [menu])

      const activeRows = useMemo(() => selectGeneralSessions({
        entries: registry.entries,
        sessionList: props.sessionList,
        workspaceId: props.workspaceId,
        archivedIds: props.archivedIds,
        status: 'active',
      }), [registry.entries, props.sessionList, props.workspaceId, props.archivedIds])
      const archivedRows = useMemo(() => selectGeneralSessions({
        entries: registry.entries,
        sessionList: props.sessionList,
        workspaceId: props.workspaceId,
        archivedIds: props.archivedIds,
        status: 'archived',
      }), [registry.entries, props.sessionList, props.workspaceId, props.archivedIds])
      const trashRows = useMemo(() => selectGeneralSessions({
        entries: registry.entries,
        sessionList: props.sessionList,
        workspaceId: props.workspaceId,
        archivedIds: props.archivedIds,
        status: 'trash',
      }).slice().sort((left, right) => (Number(right.trashedAt) || 0) - (Number(left.trashedAt) || 0)), [registry.entries, props.sessionList, props.workspaceId, props.archivedIds])
      const activeSplit = useMemo(() => splitPinnedGeneralSessions(activeRows, props.pinnedIds), [activeRows, props.pinnedIds])
      const ordinaryGroups = useMemo(() => groupGeneralSessions(activeSplit.ordinary), [activeSplit.ordinary])
      const archivedGroups = useMemo(() => groupGeneralSessions(archivedRows), [archivedRows])
      const activeSignature = activeRows.map(row => `${row.sessionId}\u0000${row.title}`).join('\u0001')
      const hasWorkspace = typeof props.workspaceId === 'string' && props.workspaceId !== ''
      const pinnedIds = props.pinnedIds instanceof Set ? props.pinnedIds : new Set()

      // Search = local title metadata + the native visible-message index. Every
      // keystroke cancels the previous request (debounced 180 ms); the selected
      // active rows remain the Workspace/archive/trash authority for hits.
      useEffect(() => {
        if (tab !== 'active') return undefined
        const text = query.trim()
        if (text === '') {
          setSearch({ status: 'idle', items: [], hasMore: false, error: '' })
          return undefined
        }
        const controller = new AbortController()
        let alive = true
        setSearch(previous => ({ ...previous, status: 'loading', error: '' }))
        const timer = window.setTimeout(() => {
          void (async () => {
            const service = sessionService()
            let nativeItems = []
            let attachmentMatches = []
            let documentMatches = []
            let hasMore = false
            let error = ''
            const attachmentSearch = searchGeneralAttachmentNames(props.workspaceId, text).catch(() => [])
            const documentSearch = searchGeneralQuestionDocuments(props.workspaceId, text).catch(() => [])
            try {
              if (service === null || service === undefined || typeof service.search !== 'function') {
                throw new Error('search unavailable')
              }
              const result = await service.search(text, controller.signal)
              if (!alive || controller.signal.aborted) return
              if (result === null || result === undefined || result.ok !== true) {
                throw new Error(errorMessageOf(result !== null && result !== undefined ? (result.error ?? result) : 'search failed'))
              }
              const value = result.value !== null && typeof result.value === 'object' ? result.value : {}
              nativeItems = Array.isArray(value.items) ? value.items : []
              hasMore = value.hasMore === true
            } catch (reason) {
              if (!alive || controller.signal.aborted) return
              error = errorMessageOf(reason)
            }
            attachmentMatches = await attachmentSearch
            documentMatches = await documentSearch
            if (!alive || controller.signal.aborted) return
            setSearch({
              status: 'ready',
              items: generalSearchHits(activeRows, text, nativeItems, attachmentMatches, documentMatches),
              hasMore,
              error,
            })
          })()
        }, 180)
        return () => {
          alive = false
          window.clearTimeout(timer)
          controller.abort()
        }
      }, [query, tab, activeSignature, searchRevision, props.workspaceId])

      const labelOf = title => typeof title === 'string' && title !== '' ? title : format('generalUntitled')

      const runRow = async (key, task) => {
        if (rowBusy !== '') return
        setRowBusy(key)
        setRowError('')
        setNotice('')
        try {
          await task()
        } catch (reason) {
          setRowError(format('generalActionFailed', { message: errorMessageOf(reason) }))
        } finally {
          setRowBusy('')
        }
      }

      const startRowRename = row => {
        setMenu(null)
        setRowError('')
        setNotice('')
        setRenameId(row.sessionId)
        setRenameValue(typeof row.title === 'string' ? row.title : '')
      }
      const cancelRowRename = () => {
        setRenameId('')
        setRenameValue('')
      }
      const submitRowRename = async (event, row) => {
        if (event !== null && event !== undefined && typeof event.preventDefault === 'function') event.preventDefault()
        const next = renameValue.trim()
        if (next === '' || rowBusy !== '') return
        setRowBusy(row.sessionId)
        setRowError('')
        setNotice('')
        try {
          await renameGeneralSession(row.sessionId, next)
          setRenameId('')
          setRenameValue('')
        } catch (reason) {
          setRowError(format('generalActionFailed', { message: errorMessageOf(reason) }))
        } finally {
          setRowBusy('')
        }
      }

      const onPin = row => {
        setMenu(null)
        const pinned = pinnedIds.has(row.sessionId)
        void runRow(row.sessionId, () => setGeneralPinned(row.sessionId, !pinned))
      }
      const onArchive = row => {
        setMenu(null)
        void runRow(row.sessionId, () => archiveGeneralSession(row.sessionId))
      }
      const onUnarchive = row => {
        setMenu(null)
        void runRow(row.sessionId, () => unarchiveGeneralSession(row.sessionId))
      }
      const onTrash = row => {
        setMenu(null)
        const wasArchived = props.archivedIds instanceof Set && props.archivedIds.has(row.sessionId)
        void runRow(row.sessionId, async () => {
          const entry = await trashGeneralSession(row.sessionId, { wasArchived })
          if (entry !== null && entry !== undefined) props.onRegistryRemember(entry)
        })
      }
      const onRestoreTrash = row => {
        void runRow(row.sessionId, async () => {
          const entry = await restoreGeneralSession(row.sessionId)
          if (entry !== null && entry !== undefined) props.onRegistryRemember(entry)
        })
      }
      const onClearTrash = async () => {
        if (rowBusy !== '') return
        setRowBusy('__clear')
        setRowError('')
        setNotice('')
        try {
          const result = await clearGeneralTrashForWorkspace(props.workspaceId)
          setClearConfirm(false)
          setNotice(format('generalClearDone', { n: result.removed }))
          await registry.refresh()
        } catch (reason) {
          setRowError(format('generalActionFailed', { message: errorMessageOf(reason) }))
        } finally {
          setRowBusy('')
        }
      }

      const openRowMenu = (event, row) => {
        if (event !== null && event !== undefined) {
          if (typeof event.preventDefault === 'function') event.preventDefault()
          if (typeof event.stopPropagation === 'function') event.stopPropagation()
        }
        if (rowBusy !== '') return
        const current = event !== null && event !== undefined ? event.currentTarget : null
        if (current === null || current === undefined) return
        const rootNode = typeof current.closest === 'function' ? current.closest('.md-general') : null
        const rootRect = rootNode !== null ? rootNode.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
        const rect = current.getBoundingClientRect()
        const menuWidth = 208
        const menuHeight = tab === 'archived' ? 116 : 196
        const left = Math.max(8, Math.min(rect.right - rootRect.left - menuWidth, rootRect.width - menuWidth - 8))
        let top = rect.bottom - rootRect.top + 4
        if (top + menuHeight > rootRect.height - 8) top = Math.max(8, rect.top - rootRect.top - menuHeight - 4)
        setMenu({ sessionId: row.sessionId, x: left, y: top })
      }

      const menuItemsFor = row => {
        if (tab === 'active') {
          return [
            { id: 'rename', label: format('generalActionRename'), run: () => startRowRename(row) },
            { id: 'pin', label: pinnedIds.has(row.sessionId) ? format('generalActionUnpin') : format('generalActionPin'), run: () => onPin(row) },
            { id: 'archive', label: format('generalActionArchive'), run: () => onArchive(row) },
            { id: 'sep', separator: true },
            { id: 'delete', label: format('generalActionDelete'), danger: true, run: () => onTrash(row) },
          ]
        }
        if (tab === 'archived') {
          return [
            { id: 'unarchive', label: format('generalActionUnarchive'), run: () => onUnarchive(row) },
            { id: 'sep', separator: true },
            { id: 'delete', label: format('generalActionDelete'), danger: true, run: () => onTrash(row) },
          ]
        }
        return []
      }

      const renderRow = (row, context) => {
        const label = labelOf(row.title)
        if (renameId === row.sessionId) {
          return h('li', { key: row.sessionId, className: 'md-gen-session-row' },
            h('form', {
              className: 'md-gen-row-rename',
              onSubmit: event => { void submitRowRename(event, row) },
            },
              h('input', {
                className: 'md-gen-row-input',
                value: renameValue,
                autoFocus: true,
                maxLength: 120,
                disabled: rowBusy === row.sessionId,
                'aria-label': format('generalRenamePlaceholder'),
                placeholder: format('generalRenamePlaceholder'),
                onChange: event => setRenameValue(event.target.value),
                onKeyDown: event => {
                  if (event.key === 'Escape' && rowBusy !== row.sessionId) {
                    event.preventDefault()
                    cancelRowRename()
                  }
                },
              }),
              h('button', {
                type: 'submit', className: 'md-gen-btn md-gen-btn-primary',
                disabled: rowBusy === row.sessionId || renameValue.trim() === '',
              }, format('generalRenameSave')),
              h('button', {
                type: 'button', className: 'md-gen-btn',
                disabled: rowBusy === row.sessionId,
                onClick: cancelRowRename,
              }, format('generalRenameCancel'))))
        }
        const trashed = context === 'trash'
        const trashedParts = trashed && typeof row.trashedAt === 'number' ? generalDayParts(row.trashedAt) : null
        const meta = trashedParts === null
          ? null
          : h('span', { className: 'md-gen-trash-meta' }, format('generalTrashDeletedAt', {
            date: format('generalDate', { y: trashedParts.year, m: trashedParts.month, d: trashedParts.day }),
          }))
        const name = h(React.Fragment, null,
          h('span', { className: 'md-gen-session-name' }, label),
          meta,
          row.running === true ? h('span', { className: 'md-gen-running' }, format('generalRunning')) : null)
        if (trashed) {
          return h('li', { key: row.sessionId, className: 'md-gen-session-row', 'data-general-row': row.sessionId },
            h('div', { className: 'md-gen-session is-trashed' }, name),
            h('button', {
              type: 'button', className: 'md-gen-btn md-gen-btn-quiet md-gen-restore',
              disabled: rowBusy === row.sessionId,
              onClick: () => onRestoreTrash(row),
            }, format('generalActionRestore')))
        }
        return h('li', { key: row.sessionId, className: 'md-gen-session-row', 'data-general-row': row.sessionId },
          h('button', {
            type: 'button',
            className: 'md-gen-session',
            title: label,
            'aria-label': format('generalOpenSession', { title: label }),
            onClick: () => props.onOpen(row.sessionId),
          }, name, h('span', { className: 'md-gen-session-go', 'aria-hidden': 'true' }, '›')),
          h('button', {
            type: 'button',
            className: 'md-gen-session-more',
            'aria-haspopup': 'menu',
            'aria-expanded': menu !== null && menu.sessionId === row.sessionId ? 'true' : 'false',
            'aria-label': format('generalMoreActions', { title: label }),
            title: format('generalMoreActions', { title: label }),
            disabled: rowBusy === row.sessionId,
            onClick: event => openRowMenu(event, row),
          }, '⋯'))
      }

      const renderSection = (key, title, rows, context, extraClass) => rows.length === 0
        ? null
        : h('section', { key, className: `md-gen-day${typeof extraClass === 'string' ? extraClass : ''}` },
          h('h2', { className: 'md-gen-day-title' }, title),
          h('ul', { className: 'md-gen-session-list' }, rows.map(row => renderRow(row, context))))

      const chunks = []
      if (registry.status === 'error') {
        chunks.push(h('div', { key: 'registry-error', className: 'md-gen-notice is-error', role: 'alert' },
          h('span', { className: 'md-gen-notice-text' }, format('generalListFailed', { message: registry.error })),
          h('button', { type: 'button', className: 'md-gen-btn', onClick: () => { void registry.refresh() } }, format('generalRetry'))))
      }
      if (registry.status === 'loading' && registry.entries.length === 0) {
        chunks.push(h('div', { key: 'registry-loading', className: 'md-gen-state' },
          h('p', null, format('generalListLoading'))))
      } else if (!hasWorkspace) {
        chunks.push(h('div', { key: 'workspace-needed', className: 'md-gen-state' },
          h('p', { className: 'md-gen-state-title' }, format(props.workspaces.length === 0 ? 'generalNoWorkspace' : 'generalChooseWorkspace')),
          props.workspaces.length === 0 ? null : h('p', null, format('generalWorkspacePrompt'))))
      } else if (props.sessionList === null) {
        chunks.push(h('div', { key: 'list-loading', className: 'md-gen-state' },
          h('p', null, format('generalListLoading'))))
      } else if (tab === 'active' && query.trim() !== '') {
        const text = query.trim()
        if (search.error !== '') {
          chunks.push(h('div', { key: 'search-error', className: 'md-gen-notice is-error', role: 'alert' },
            h('span', { className: 'md-gen-notice-text' }, format('generalSearchFailed', { message: search.error })),
            h('button', { type: 'button', className: 'md-gen-btn', onClick: () => setSearchRevision(value => value + 1) }, format('generalRetry'))))
        }
        if (search.status === 'loading' || search.status === 'idle') {
          chunks.push(h('div', { key: 'search-loading', className: 'md-gen-state' }, h('p', null, format('generalSearchLoading'))))
        } else {
          chunks.push(h('div', { key: 'search-summary', className: 'md-gen-search-summary' },
            h('span', null, format('generalSearchCount', { n: search.items.length })),
            search.hasMore === true ? h('span', null, format('generalSearchMore', { n: search.items.length })) : null))
          if (search.items.length === 0 && search.error === '') {
            chunks.push(h('div', { key: 'search-empty', className: 'md-gen-state' },
              h('p', { className: 'md-gen-state-title' }, format('generalSearchEmpty'))))
          } else if (search.items.length > 0) {
            chunks.push(h('div', { key: 'search-results', className: 'md-gen-search-results' },
              search.items.map(hit => h('button', {
                key: hit.key,
                type: 'button',
                className: 'md-gen-search-hit',
                title: labelOf(hit.title),
                'aria-label': format('generalOpenSession', { title: labelOf(hit.title) }),
                onClick: () => props.onOpen(hit.sessionId, hit.source === 'body'
                  ? { highlightQuery: text }
                  : hit.source === 'attachment' ? { openAttachments: true }
                    : hit.source === 'html' ? { openDocumentId: hit.documentId ?? '', openDocumentQuestionId: hit.questionId ?? '' } : undefined),
              },
                h('span', { className: 'md-gen-search-meta' },
                  h('span', { className: 'md-gen-search-title' }, labelOf(hit.title)),
                  h('span', { className: 'md-gen-search-source' }, format(hit.source === 'title'
                    ? 'generalSearchTitleSource'
                    : hit.source === 'attachment' ? 'generalSearchAttachmentSource'
                      : hit.source === 'html' ? 'generalSearchHtmlSource' : 'generalSearchBodySource'))),
                h('span', { className: 'md-gen-search-snippet' }, splitGeneralHighlight(hit.snippet, text).map((part, index) => part.hit
                  ? h('mark', { key: index }, part.text)
                  : part.text))))))
          }
        }
      } else if (tab === 'active') {
        const nodes = []
        nodes.push(renderSection('pinned', format('generalPinned'), activeSplit.pinned, 'active', ' md-gen-pinned'))
        for (const group of ordinaryGroups) {
          nodes.push(renderSection(`day:${group.key}`, format('generalDate', {
            y: group.date.year, m: group.date.month, d: group.date.day,
          }), group.rows, 'active'))
        }
        if (nodes.every(node => node === null)) {
          chunks.push(h('div', { key: 'empty', className: 'md-gen-state' },
            h('p', { className: 'md-gen-state-title' }, format('generalEmpty')),
            h('p', null, format('generalEmptyHint')),
            h('button', { type: 'button', className: 'md-gen-btn md-gen-btn-primary', onClick: props.onNew }, `＋ ${format('generalNew')}`)))
        } else {
          chunks.push(...nodes.filter(node => node !== null))
        }
      } else if (tab === 'archived') {
        if (archivedRows.length === 0) {
          chunks.push(h('div', { key: 'archived-empty', className: 'md-gen-state' },
            h('p', { className: 'md-gen-state-title' }, format('generalArchivedEmpty'))))
        } else {
          for (const group of archivedGroups) {
            chunks.push(renderSection(`archive:${group.key}`, format('generalDate', {
              y: group.date.year, m: group.date.month, d: group.date.day,
            }), group.rows, 'archived'))
          }
        }
      } else if (trashRows.length === 0) {
        if (registry.status !== 'error' || registry.entries.length > 0) {
          chunks.push(h('div', { key: 'trash-empty', className: 'md-gen-state' },
            h('p', { className: 'md-gen-state-title' }, format('generalTrashEmpty'))))
        }
      } else {
        chunks.push(h('div', { key: 'trash-tools', className: 'md-gen-trash-tools' },
          h('p', { className: 'md-gen-trash-hint' }, format('generalTrashHint')),
          h('button', {
            type: 'button', className: 'md-gen-btn md-gen-btn-danger',
            disabled: clearConfirm || rowBusy === '__clear',
            onClick: () => setClearConfirm(true),
          }, format('generalActionClearTrash'))))
        if (clearConfirm) {
          chunks.push(h('div', { key: 'clear-confirm', className: 'md-gen-confirm', role: 'alertdialog' },
            h('p', null, format('generalClearConfirm', { n: trashRows.length })),
            h('div', { className: 'md-gen-confirm-actions' },
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-btn-danger',
                disabled: rowBusy === '__clear',
                onClick: () => { void onClearTrash() },
              }, rowBusy === '__clear' ? format('generalActionClearing') : format('generalClearConfirmAction')),
              h('button', {
                type: 'button', className: 'md-gen-btn',
                disabled: rowBusy === '__clear',
                onClick: () => setClearConfirm(false),
              }, format('generalClearCancel')))))
        }
        chunks.push(h('ul', { key: 'trash-list', className: 'md-gen-session-list' }, trashRows.map(row => renderRow(row, 'trash'))))
      }

      const tabs = hasWorkspace
        ? h('div', { className: 'md-gen-toolbar' },
          h('div', { className: 'md-gen-tabs', role: 'tablist', 'aria-label': format('generalTitle') },
            [
              ['active', 'generalTabActive', activeRows.length],
              ['archived', 'generalTabArchived', archivedRows.length],
              ['trash', 'generalTabTrash', trashRows.length],
            ].map(([id, key, count]) => h('button', {
              key: id,
              type: 'button',
              role: 'tab',
              className: 'md-gen-tab',
              'aria-selected': tab === id ? 'true' : 'false',
              onClick: () => {
                setTab(id)
                setQuery('')
                setMenu(null)
                setRenameId('')
                setClearConfirm(false)
                setRowError('')
                setNotice('')
              },
            }, h('span', null, format(key)), h('span', { className: 'md-gen-tab-count' }, String(count))))),
          tab === 'active'
            ? h('div', { className: 'md-gen-search' },
              h('input', {
                className: 'md-gen-search-input',
                type: 'text',
                value: query,
                placeholder: format('generalSearchPlaceholder'),
                'aria-label': format('generalSearchAria'),
                onChange: event => setQuery(event.target.value),
              }),
              query === '' ? null : h('button', {
                type: 'button', className: 'md-gen-search-clear',
                title: format('generalSearchClear'), 'aria-label': format('generalSearchClear'),
                onClick: () => setQuery(''),
              }, '×'))
            : null)
        : null

      const allRows = tab === 'active' ? activeRows : tab === 'archived' ? archivedRows : trashRows
      const selectedWorkspace = hasWorkspace
        ? props.workspaces.find(workspace => String(workspace.id) === props.workspaceId) ?? null
        : null
      const workspaceCrumb = selectedWorkspace === null ? '' : workspaceOptionLabel(selectedWorkspace)
      const menuRow = menu === null ? undefined : allRows.find(row => row.sessionId === menu.sessionId)
      const menuLayer = menu === null || menuRow === undefined
        ? null
        : h('div', {
          className: 'md-gen-menu-layer',
          onClick: () => setMenu(null),
          onContextMenu: event => { event.preventDefault(); setMenu(null) },
        },
          h('div', {
            className: 'md-gen-menu',
            role: 'menu',
            style: { left: `${menu.x}px`, top: `${menu.y}px` },
            onClick: event => event.stopPropagation(),
          }, menuItemsFor(menuRow).map(item => item.separator
            ? h('div', { key: item.id, className: 'md-gen-menu-sep', role: 'separator' })
            : h('button', {
              key: item.id,
              type: 'button',
              role: 'menuitem',
              className: item.danger === true ? 'md-gen-menu-row is-danger' : 'md-gen-menu-row',
              disabled: rowBusy !== '',
              onClick: item.run,
            }, item.label))))

      return h('div', { className: 'md-general md-general-list', 'data-general-page': 'list' },
        h('div', { className: 'md-inner md-gen-inner' },
          h('header', { className: 'md-head md-gen-head' },
            h('div', { className: 'md-head-titles md-gen-head-main' },
              h('h1', { className: 'md-title md-gen-title' }, format('generalTitle')),
              h('p', { className: 'md-subtitle md-gen-subtitle' }, format('generalSubtitle'))),
            h('div', { className: 'md-head-actions md-gen-head-tools' },
              h(GeneralWorkspaceSelect, {
                workspaces: props.workspaces,
                value: hasWorkspace ? props.workspaceId : '',
                onChange: props.onWorkspaceChange,
              }),
              h('button', {
                type: 'button',
                className: 'md-gen-btn md-gen-btn-primary md-gen-new',
                disabled: !hasWorkspace,
                onClick: props.onNew,
              }, `＋ ${format('generalNew')}`))),
          h('nav', { className: 'md-crumbs md-gen-crumbs', 'aria-label': format('crumbsLabel') },
            h('button', { type: 'button', className: 'md-crumb md-gen-crumb', onClick: props.onBack }, format('title')),
            h('span', { className: 'md-crumb-sep', 'aria-hidden': true }, '/'),
            workspaceCrumb === ''
              ? h('span', { className: 'md-crumb-current md-gen-crumb-current', 'aria-current': 'page' }, format('generalTitle'))
              : h('span', {
                className: 'md-crumb-current md-gen-crumb-current',
                'aria-current': 'page', title: workspaceCrumb,
              },
                h('span', { className: 'md-gen-crumb-section' }, `${format('generalTitle')}：`),
                workspaceCrumb)),
          h('div', {
            className: 'md-body md-gen-body',
            onScroll: () => { if (menu !== null) setMenu(null) },
          }, h('div', { className: 'md-gen-list-inner' },
            tabs,
            rowError === '' ? null : h('div', { className: 'md-gen-notice is-error', role: 'alert' },
              h('span', { className: 'md-gen-notice-text' }, rowError)),
            notice === '' ? null : h('div', { className: 'md-gen-notice', role: 'status' },
              h('span', { className: 'md-gen-notice-text' }, notice)),
            chunks))),
        menuLayer)
    }

    /**
     * One main-column general conversation. Empty `sessionId` means the page has
     * just been opened for a new chat and is creating its native `chat` Session.
     * @param {object} props - retained session id, Workspace and shared services.
     * @returns {import('react').ReactElement} the chat page.
     */
    /**
     * One model-authored candidate list. Rows can be unchecked or edited before
     * confirmation; confirmed/cancelled lists collapse and never expose a
     * second submit path. A later document response derives the final summary
     * after reopening, so no extra UI store is needed for the confirmation.
     * @param {{ messageKey: string, title: string, candidates: string[], documents?: Array<object>,
     *   preferredDocumentId?: string, targetDocumentId?: string, resolved?: object, status?: string,
     *   error?: string, onConfirm: Function, onCancel: Function }} props - parsed message, documents and callbacks.
     * @returns {import('react').ReactElement} candidate bubble content.
     */
    function GeneralQuestionCandidates(props) {
      const [checked, setChecked] = useState(() => props.candidates.map(() => true))
      const [edits, setEdits] = useState(() => props.candidates.slice())
      const [mergeTarget, setMergeTarget] = useState(() => {
        const list = Array.isArray(props.documents) ? props.documents : []
        return list.some(document => document.id === props.preferredDocumentId)
          ? props.preferredDocumentId : list[0]?.id ?? ''
      })
      if (props.resolved !== undefined && props.resolved !== null) {
        const prompts = Array.isArray(props.resolved.questions) ? props.resolved.questions : []
        return h('div', { className: 'md-gen-qc is-collapsed' },
          h('p', { className: 'md-gen-qc-title' }, format('generalQuestionConfirmed', { count: prompts.length })),
          h('details', { className: 'md-gen-qc-summary' },
            h('summary', null, format('generalQuestionShowSummary')),
            h('ol', { className: 'md-gen-qc-summary-list' }, prompts.map((prompt, index) =>
              h('li', { key: `${props.messageKey}:final:${index}` }, prompt)))))
      }
      if (props.status === 'cancelled') {
        return h('div', { className: 'md-gen-qc is-collapsed' },
          h('p', { className: 'md-gen-qc-title' }, format('generalQuestionCanceled')))
      }
      if (props.status === 'ordinary') {
        return h('div', { className: 'md-gen-qc is-collapsed' },
          h('p', { className: 'md-gen-qc-title' }, format('generalQuestionConverted')))
      }
      const busy = props.status === 'submitting' || props.status === 'busy'
      const selected = edits
        .map((value, index) => ({ value: value.trim(), checked: checked[index] === true }))
        .filter(item => item.checked && item.value !== '')
      const canSubmit = selected.length > 0 && !busy
        && edits.every((value, index) => checked[index] !== true || value.trim() !== '')
      const documents = Array.isArray(props.documents) ? props.documents : []
      const targetFromModel = typeof props.targetDocumentId === 'string' ? props.targetDocumentId : ''
      const matchingTarget = documents.find(document => document.id === targetFromModel) ?? null
      const needsTopicChoice = documents.length > 0
        && (targetFromModel === 'new' || (targetFromModel !== '' && matchingTarget === null))
      const selectedMergeId = documents.some(document => document.id === mergeTarget) ? mergeTarget : documents[0]?.id ?? ''
      const resolvedTarget = needsTopicChoice ? '' : matchingTarget !== null ? matchingTarget.id
        : documents.length > 0 ? selectedMergeId : 'new'
      const prompts = selected.map(item => item.value)
      return h('div', { className: 'md-gen-qc' },
        h('p', { className: 'md-gen-qc-title' }, props.title !== '' ? props.title : format('generalQuestionCandidatesTitle')),
        h('p', { className: 'md-gen-qc-hint' }, format('generalQuestionCandidatesEdit')),
        h('ol', { className: 'md-gen-qc-list' }, edits.map((value, index) =>
          h('li', { key: `${props.messageKey}:candidate:${index}`, className: 'md-gen-qc-row' },
            h('label', { className: 'md-gen-qc-check' },
              h('input', {
                type: 'checkbox', checked: checked[index] === true, disabled: busy,
                'aria-label': format('generalQuestionCandidateInclude', { number: index + 1 }),
                onChange: event => {
                  const next = event.target.checked === true
                  setChecked(previous => previous.map((flag, at) => at === index ? next : flag))
                },
              })),
            h('textarea', {
              className: 'md-gen-qc-input', rows: 2, value, disabled: busy, maxLength: 12000,
              'aria-label': format('generalQuestionCandidateWording', { number: index + 1 }),
              onChange: event => {
                const next = event.target.value
                setEdits(previous => previous.map((text, at) => at === index ? next : text))
              },
            })))),
        props.error !== undefined && props.error !== '' && !busy
          ? h('p', { className: 'md-gen-qc-error', role: 'alert' }, props.error) : null,
        needsTopicChoice
          ? h('div', { className: 'md-gen-qc-topic', role: 'group', 'aria-label': format('generalQuestionTopicTitle') },
            h('p', { className: 'md-gen-qc-topic-hint' }, format('generalQuestionTopicHint')),
            documents.length > 1
              ? h('label', { className: 'md-gen-qc-topic-field' },
                h('span', null, format('generalQuestionTopicMergeLabel')),
                h('select', {
                  className: 'md-gen-qc-topic-select',
                  value: selectedMergeId,
                  disabled: busy,
                  'aria-label': format('generalQuestionTopicMergeLabel'),
                  onChange: event => setMergeTarget(event.target.value),
                }, documents.map(document => h('option', { key: document.id, value: document.id }, document.title))))
              : null,
            h('div', { className: 'md-gen-qc-actions' },
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-btn-primary md-gen-qc-new',
                disabled: !canSubmit,
                onClick: () => { if (canSubmit) props.onConfirm(prompts, 'new') },
              }, format('generalQuestionTopicNew')),
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-qc-merge',
                disabled: !canSubmit || selectedMergeId === '',
                onClick: () => { if (canSubmit && selectedMergeId !== '') props.onConfirm(prompts, selectedMergeId) },
              }, format('generalQuestionTopicMerge')),
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-qc-topic-cancel', disabled: busy,
                onClick: () => { if (!busy) props.onCancel() },
              }, format('generalQuestionCancel'))))
          : h('div', { className: 'md-gen-qc-actions' },
            h('button', {
              type: 'button', className: 'md-gen-btn md-gen-btn-primary md-gen-qc-submit',
              disabled: !canSubmit,
              onClick: () => { if (canSubmit) props.onConfirm(prompts, resolvedTarget) },
            }, busy ? format('generalQuestionSubmitting') : format('generalQuestionGenerate')),
            h('button', {
              type: 'button', className: 'md-gen-btn md-gen-qc-cancel', disabled: busy,
              onClick: () => { if (!busy) props.onCancel() },
            }, format('generalQuestionCancel'))))
    }

    /**
     * The gentle no-question branch. It never auto-sends: 转普通聊天 sends the
     * original text through the ordinary path, while 改一下问题 only puts the
     * original wording back into the editable composer.
     */
    function GeneralQuestionFailure(props) {
      return h('div', { className: 'md-gen-qf' },
        h('p', { className: 'md-gen-qf-text' }, QUESTION_FAILURE_TEXT),
        props.detail !== undefined && props.detail !== ''
          ? h('p', { className: 'md-gen-qf-detail' }, props.detail) : null,
        props.manual === true
          ? null
          : h('div', { className: 'md-gen-qf-actions' },
            h('button', {
              type: 'button', className: 'md-gen-btn md-gen-btn-primary md-gen-qf-ordinary',
              disabled: props.busy === true, onClick: () => props.onOrdinary(),
            }, format('generalQuestionToOrdinary')),
            h('button', {
              type: 'button', className: 'md-gen-btn md-gen-qf-revise',
              disabled: props.busy === true, onClick: () => props.onRevise(),
            }, format('generalQuestionRevise'))))
    }

    /**
     * The artifact button shown in place of the raw structured document reply.
     * Saving/retry errors stay visible; the full answer is never repeated here.
     */
    function GeneralQuestionArtifact(props) {
      const state = props.state !== null && typeof props.state === 'object' ? props.state : { status: 'saving' }
      if (state.status === 'saved') {
        return h('div', { className: 'md-gen-qart' },
          h('div', { className: 'md-gen-qart-text' },
            h('p', { className: 'md-gen-qart-title' }, state.created === true
              ? format('generalQuestionDocumentCreated') : format('generalQuestionDocumentUpdated')),
            h('p', { className: 'md-gen-qart-meta' }, state.title),
            h('p', { className: 'md-gen-qart-meta' }, format('generalQuestionDocumentMeta', { count: state.questionCount }))),
          h('a', {
            className: 'md-gen-btn md-gen-btn-primary md-gen-qart-open',
            href: state.htmlUrl, target: '_blank', rel: 'noopener noreferrer',
            onClick: event => {
              if (typeof props.onOpen !== 'function' || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              props.onOpen(state.documentId)
            },
          }, format('generalQuestionOpenDocument')))
      }
      if (state.status === 'error') {
        return h('div', { className: 'md-gen-qart is-error', role: 'alert' },
          h('p', { className: 'md-gen-qc-error' }, format('generalQuestionSaveFailed', { message: state.message })),
          h('button', {
            type: 'button', className: 'md-gen-btn md-gen-qart-retry',
            onClick: () => props.onRetry(),
          }, format('generalRetry')))
      }
      return h('p', { className: 'md-gen-qart-working', role: 'status' }, format('generalQuestionSaving'))
    }

    /**
     * One open question-HTML tab in the main reading area. The generated page
     * carries the star map, previews and the single-question reader itself;
     * this shell only keeps the document title, rename/remove controls, error
     * and a full-height iframe. Question actions travel back from that page as
     * fixed same-origin messages and reuse the chat's update/remove requests.
     */
    function GeneralDocumentView(props) {
      const document = props.document
      const [renaming, setRenaming] = useState(false)
      const [renameDraft, setRenameDraft] = useState(document.title)
      const [confirmDelete, setConfirmDelete] = useState(false)
      const busy = props.busy !== ''
      const submitRename = async event => {
        if (event !== null && event !== undefined && typeof event.preventDefault === 'function') event.preventDefault()
        const next = renameDraft.trim()
        if (next === '' || busy) return
        const ok = await props.onRename(next)
        if (ok) setRenaming(false)
      }
      const startRename = () => {
        setRenameDraft(document.title)
        setRenaming(true)
        setConfirmDelete(false)
      }
      return h('section', {
        className: 'md-gen-docview', role: 'tabpanel',
        'aria-label': format('generalDocumentViewLabel', { title: document.title }),
      },
        h('div', { className: 'md-gen-docview-head' },
          renaming
            ? h('form', { className: 'md-gen-doc-rename-form', onSubmit: submitRename },
              h('input', {
                className: 'md-gen-rename-input md-gen-doc-rename-input', value: renameDraft, autoFocus: true, maxLength: 200,
                'aria-label': format('generalDocumentRenamePlaceholder'), placeholder: format('generalDocumentRenamePlaceholder'),
                disabled: busy, onChange: event => setRenameDraft(event.target.value),
                onKeyDown: event => {
                  if (event.key === 'Escape' && !busy) {
                    event.preventDefault()
                    setRenaming(false)
                  }
                },
              }),
              h('button', {
                type: 'submit', className: 'md-gen-btn md-gen-btn-primary md-gen-doc-rename-save',
                disabled: busy || renameDraft.trim() === '',
              }, format('generalRenameSave')),
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-doc-rename-cancel', disabled: busy,
                onClick: () => setRenaming(false),
              }, format('generalRenameCancel')))
            : h(React.Fragment, null,
              h('h2', { className: 'md-gen-docview-title', title: document.title }, document.title),
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-doc-rename', disabled: busy, onClick: startRename,
              }, format('generalDocumentRename')),
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-doc-remove', disabled: busy,
                onClick: () => setConfirmDelete(true),
              }, format('generalDocumentRemove')))),
        confirmDelete
          ? h('div', { className: 'md-gen-doc-confirm', role: 'alertdialog', 'aria-label': format('generalDocumentRemove') },
            h('p', null, format('generalDocumentRemoveConfirm', { title: document.title })),
            h('div', { className: 'md-gen-doc-confirm-actions' },
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-btn-danger md-gen-doc-remove-confirm', disabled: busy,
                onClick: async () => {
                  const ok = await props.onRemove()
                  if (ok) setConfirmDelete(false)
                },
              }, format('generalDocumentRemoveAction')),
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-doc-remove-cancel', disabled: busy,
                onClick: () => setConfirmDelete(false),
              }, format('generalRenameCancel'))))
          : null,
        props.error !== '' ? h('p', { className: 'md-gen-doc-error', role: 'alert' }, props.error) : null,
        h('iframe', {
          key: `${document.id}:${document.updatedAt}`, className: 'md-gen-doc-frame',
          src: typeof props.questionId === 'string' && props.questionId !== ''
            ? `${props.htmlUrl}#gd-q-${encodeURIComponent(props.questionId)}` : props.htmlUrl,
          title: format('generalDocumentFrameTitle', { title: document.title }),
        }))
    }

    function GeneralChat(props) {
      const sessionId = props.sessionId
      const workspaceId = props.workspaceId
      const highlightQuery = typeof props.highlightQuery === 'string' ? props.highlightQuery.trim() : ''
      const inputRef = useRef(null)
      const composerFileRef = useRef(null)
      const draftFileSeq = useRef(0)
      const draftAttachmentsRef = useRef([])
      const streamRef = useRef(null)
      const followRef = useRef(true)
      const sendingRef = useRef(false)
      const sessionRef = useRef(null)
      const modelDirectoryRef = useRef(null)
      const highlightLoadRef = useRef(false)
      const highlightAttempts = useRef(0)
      const questionStateRef = useRef({ status: 'loading', mode: 'ordinary', modeChosen: false, documents: [] })
      const handledDocumentMessages = useRef(new Set())
      const savingDocumentMessages = useRef(new Set())
      const [draft, setDraft] = useState('')
      const [view, setView] = useState(emptyChatView)
      const [reasoningByKey, setReasoningByKey] = useState({})
      const [expandedReasoning, setExpandedReasoning] = useState({})
      const [face, setFace] = useState(null)
      const [openError, setOpenError] = useState('')
      const [reloadKey, setReloadKey] = useState(0)
      const [sendError, setSendError] = useState('')
      const [sendBusy, setSendBusy] = useState(false)
      const [stopError, setStopError] = useState('')
      const [stopping, setStopping] = useState(false)
      const [olderError, setOlderError] = useState('')
      const [loadingOlder, setLoadingOlder] = useState(false)
      const [katex, setKatex] = useState(null)
      const [renaming, setRenaming] = useState(false)
      const [renameDraft, setRenameDraft] = useState('')
      const [renameBusy, setRenameBusy] = useState(false)
      const [renameError, setRenameError] = useState('')
      const [titleOverride, setTitleOverride] = useState('')
      const [attachmentsOpen, setAttachmentsOpen] = useState(() => readGeneralChatView(sessionId).openAttachments === true)
      const [attachmentRevision, setAttachmentRevision] = useState(0)
      const [draftAttachments, setDraftAttachments] = useState([])
      const [libraryQuotes, setLibraryQuotes] = useState([])
      const [quotingName, setQuotingName] = useState('')
      const [attachmentError, setAttachmentError] = useState('')
      const [modelState, setModelState] = useState(null)
      const [modelError, setModelError] = useState('')
      const [webState, setWebState] = useState(null)
      const [modelCapabilities, setModelCapabilities] = useState(null)
      const [includeLibraryOverview, setIncludeLibraryOverview] = useState(true)
      const [questionState, setQuestionState] = useState({ status: 'loading', mode: 'ordinary', modeChosen: false, documents: [] })
      const [questionModeError, setQuestionModeError] = useState('')
      const [pendingFirst, setPendingFirst] = useState(null)
      const [candidateStates, setCandidateStates] = useState({})
      const [documentStates, setDocumentStates] = useState({})
      const [openDocumentId, setOpenDocumentId] = useState(() => readGeneralChatView(sessionId).openDocumentId)
      const [openDocumentQuestionId, setOpenDocumentQuestionId] = useState(() => readGeneralChatView(sessionId).openDocumentQuestionId)
      const [openPdfTabs, setOpenPdfTabs] = useState(() => readGeneralChatView(sessionId).openPdfTabs)
      const [activePdfName, setActivePdfName] = useState(() => readGeneralChatView(sessionId).activePdfName)
      const [closedDocumentIds, setClosedDocumentIds] = useState(() => readGeneralChatView(sessionId).closedDocumentIds)
      const [docAction, setDocAction] = useState('')
      const [docActionError, setDocActionError] = useState('')
      const currentProvider = modelState !== null && modelState.current !== null && typeof modelState.current === 'object'
        && typeof modelState.current.provider === 'string' ? modelState.current.provider : ''
      const currentModelId = modelState !== null && modelState.current !== null && typeof modelState.current === 'object'
        && typeof modelState.current.model === 'string' ? modelState.current.model : ''
      const [creating, setCreating] = useState(sessionId === '')
      const [createError, setCreateError] = useState('')
      const [createRevision, setCreateRevision] = useState(0)
      const creationJob = useRef(null)

      const dictation = useVoiceDictation({
        inputRef,
        value: draft,
        onChange: setDraft,
        scopeKey: sessionId === '' ? `new:${props.general.newToken}` : sessionId,
      })
      draftAttachmentsRef.current = draftAttachments
      useEffect(() => () => {
        for (const item of draftAttachmentsRef.current) {
          if (typeof item.url === 'string' && item.url !== '' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(item.url)
        }
      }, [])
      useEffect(() => {
        if (!attachmentsOpen) return undefined
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          setAttachmentsOpen(false)
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [attachmentsOpen])
      useEffect(() => {
        modelDirectoryRef.current = null
        setModelError('')
        setModelState(null)
        if (sessionId === '') return undefined
        let resolver = null
        try { resolver = clientContext === null ? null : clientContext.get('modelDirectories') } catch { resolver = null }
        if (resolver === null || resolver === undefined || typeof resolver.directoryFor !== 'function') return undefined
        let alive = true
        let directory = null
        let unsubscribe = null
        try {
          directory = resolver.directoryFor(sessionId)
          modelDirectoryRef.current = directory
          const sync = () => {
            if (!alive) return
            try { setModelState(directory.store.getSnapshot()) } catch (reason) { setModelError(errorMessageOf(reason)) }
          }
          unsubscribe = directory.store.subscribe(sync)
          sync()
          void Promise.resolve(directory.load()).catch(reason => { if (alive) setModelError(errorMessageOf(reason)) })
        } catch (reason) {
          setModelError(errorMessageOf(reason))
        }
        return () => {
          alive = false
          if (typeof unsubscribe === 'function') unsubscribe()
          if (modelDirectoryRef.current === directory) modelDirectoryRef.current = null
        }
      }, [sessionId])
      useEffect(() => {
        if (currentProvider === '') {
          setWebState(null)
          return undefined
        }
        let alive = true
        setWebState({ status: 'loading', search: null, fetch: null, known: false })
        void loadGeneralWebStatus(currentProvider).then(value => {
          if (alive) setWebState({ status: 'ready', ...value })
        }).catch(() => {
          if (alive) setWebState({ status: 'error', search: null, fetch: null, known: false })
        })
        return () => { alive = false }
      }, [currentProvider])
      useEffect(() => {
        if (currentProvider === '' || currentModelId === '') {
          setModelCapabilities(null)
          return undefined
        }
        let alive = true
        setModelCapabilities({ status: 'loading', known: false, inputModalities: null })
        void loadGeneralModelCapabilities(currentProvider, currentModelId).then(value => {
          if (alive) setModelCapabilities({ status: 'ready', ...value })
        }).catch(() => {
          if (alive) setModelCapabilities({ status: 'ready', known: false, inputModalities: null })
        })
        return () => { alive = false }
      }, [currentProvider, currentModelId])

      questionStateRef.current = questionState
      useEffect(() => {
        const savedView = readGeneralChatView(sessionId)
        handledDocumentMessages.current = new Set()
        savingDocumentMessages.current.clear()
        setCandidateStates({})
        setDocumentStates({})
        setPendingFirst(null)
        setQuestionModeError('')
        setOpenDocumentId(savedView.openDocumentId)
        setOpenDocumentQuestionId(savedView.openDocumentQuestionId)
        setOpenPdfTabs(savedView.openPdfTabs)
        setActivePdfName(savedView.activePdfName)
        setClosedDocumentIds(savedView.closedDocumentIds)
        setDocAction('')
        setDocActionError('')
        const initial = { status: 'loading', mode: 'ordinary', modeChosen: false, documents: [] }
        questionStateRef.current = initial
        setQuestionState(initial)
        if (sessionId === '') return undefined
        let alive = true
        void loadGeneralQuestionState(sessionId).then(state => {
          if (!alive) return
          const ready = { status: 'ready', ...state }
          questionStateRef.current = ready
          setQuestionState(ready)
        }).catch(reason => {
          if (!alive) return
          // An unreachable document store must not break ordinary chat. Treat
          // the page as ordinary (no first-send chooser) and show the error.
          const failed = { status: 'error', mode: 'ordinary', modeChosen: true, documents: [] }
          questionStateRef.current = failed
          setQuestionState(failed)
          setQuestionModeError(format('generalQuestionModeLoadFailed', { message: errorMessageOf(reason) }))
        })
        return () => { alive = false }
      }, [sessionId, reloadKey])

      // The DSH main slot unmounts this page when a native sidebar session is
      // opened. Keep the visible surface (chat / question-HTML document /
      // attachment PDF tabs / attachment library) in page memory so returning
      // to PDF阅读 lands on the same screen instead of being reset to chat.
      useEffect(() => {
        if (sessionId === '') return
        rememberGeneralChatView(sessionId, {
          openAttachments: attachmentsOpen,
          openDocumentId,
          openDocumentQuestionId,
          openPdfTabs,
          activePdfName,
          closedDocumentIds,
        })
      }, [sessionId, attachmentsOpen, openDocumentId, openDocumentQuestionId, openPdfTabs, activePdfName, closedDocumentIds])

      // A remembered document can vanish while this page was away. Once the
      // document list is known, drop an id it no longer contains instead of
      // leaving the tab bar pointing at a missing document.
      useEffect(() => {
        if (questionState.status !== 'ready' || openDocumentId === '') return
        if (questionState.documents.some(document => document !== null && document !== undefined && document.id === openDocumentId)) return
        setOpenDocumentId('')
        setOpenDocumentQuestionId('')
      }, [questionState.status, questionState.documents, openDocumentId])

      // A blank page creates its real native chat Session once. The new token is
      // one-shot so a React re-render (including StrictMode's setup/cleanup/setup)
      // attaches to the same promise and cannot silently create a second Session.
      useEffect(() => {
        if (sessionId !== '') return undefined
        if (workspaceId === '') {
          setCreating(false)
          setCreateError(format('generalNoWorkspace'))
          return undefined
        }
        const token = props.general.newToken
        let job = creationJob.current
        if (job === null || job.token !== token || job.revision !== createRevision) {
          job = {
            token,
            revision: createRevision,
            promise: (async () => {
              const service = sessionService()
              if (service === null || service === undefined || typeof service.create !== 'function') {
                return { ok: false, message: 'session service unavailable' }
              }
              try {
                const id = await service.create({ workspaceId, agentPreset: 'chat' })
                // A general chat is created outside the native current-blank
                // flow that saves a new Session at the front of the manual
                // sidebar order. This public-service promotion is cosmetic:
                // it runs after creation and never blocks opening the chat.
                void promoteNewGeneralSession(id)
                try {
                  const entry = await registerGeneralSession({
                    sessionId: id, workspaceId, cwd: props.workspaceCwd,
                  })
                  if (entry !== null && entry !== undefined) props.onRegistryRemember(entry)
                } catch {
                  // The chat can still open; a backfill effect retries once the
                  // registry is ready, and the first accepted send also tags it.
                }
                return { ok: true, id }
              } catch (reason) {
                return { ok: false, message: errorMessageOf(reason) }
              }
            })(),
          }
          creationJob.current = job
        }
        let alive = true
        setCreating(true)
        setCreateError('')
        void job.promise.then(result => {
          if (!alive) return
          if (result.ok === true) {
            setCreating(false)
            settleGeneralNew(token, result.id)
          } else {
            setCreating(false)
            setCreateError(format('generalCreateFailed', { message: result.message }))
          }
        })
        return () => { alive = false }
      }, [sessionId, workspaceId, props.workspaceCwd, props.general.newToken, createRevision])

      // A chat opened from the list must stay tagged if creation registration
      // raced a refresher; once the registry is ready, fill only a missing row.
      const registered = Array.isArray(props.registryEntries)
        && props.registryEntries.some(entry => entry !== null && entry !== undefined && entry.sessionId === sessionId)
      useEffect(() => {
        if (sessionId === '' || registered || props.registryStatus !== 'ready' || workspaceId === '') return undefined
        let cancelled = false
        void registerGeneralSession({ sessionId, workspaceId, cwd: props.workspaceCwd }).then(entry => {
          if (!cancelled && entry !== null && entry !== undefined) props.onRegistryRemember(entry)
        }).catch(() => {})
        return () => { cancelled = true }
      }, [sessionId, registered, props.registryStatus, workspaceId, props.workspaceCwd, props.onRegistryRemember])

      // Retain the exact native Session generation, subscribe before painting,
      // and release cleanly on unmount / switch. Releasing is not cancellation:
      // a running answer keeps going on the Host while the user is elsewhere.
      useEffect(() => {
        setView(emptyChatView())
        setReasoningByKey({})
        setExpandedReasoning({})
        setFace(null)
        setOpenError('')
        setSendError('')
        setStopError('')
        setOlderError('')
        setSendBusy(false)
        sendingRef.current = false
        setStopping(false)
        setLoadingOlder(false)
        followRef.current = true
        sessionRef.current = null
        const id = sessionId
        if (id === '') return undefined
        const service = sessionService()
        if (service === null || service === undefined || typeof service.retain !== 'function') {
          setOpenError('sessions.retain is unavailable')
          return undefined
        }
        let reference = null
        try {
          reference = service.retain(id, { source: 'controllerOperation' })
        } catch (reason) {
          setOpenError(errorMessageOf(reason))
          return undefined
        }
        let cancelled = false
        let released = false
        let stopEvents = null
        let stopFace = null
        const release = () => {
          if (released) return
          released = true
          for (const stop of [stopEvents, stopFace]) {
            if (typeof stop !== 'function') continue
            try { stop() } catch { /* source already closed */ }
          }
          if (sessionRef.current !== null) sessionRef.current = null
          try { reference.release() } catch { /* already released */ }
        }
        void reference.ready.then(binding => {
          if (cancelled) return
          if (binding === null || binding === undefined) {
            setOpenError('empty session binding')
            release()
            return
          }
          const session = binding.session
          sessionRef.current = session
          const paintWindow = () => {
            if (cancelled) return
            try {
              const eventWindow = binding.eventSource.getSnapshot()
              setView(chatMessages(eventWindow))
              setReasoningByKey(generalReasoningByKey(eventWindow))
            } catch (reason) {
              setOpenError(errorMessageOf(reason))
            }
          }
          const paintFace = () => {
            if (cancelled) return
            try { setFace(session.getSnapshot()) } catch { /* removed session keeps the last face */ }
          }
          try { stopEvents = binding.eventSource.subscribe(paintWindow) } catch { /* no source */ }
          try { stopFace = session.subscribe(paintFace) } catch { /* no face */ }
          paintWindow()
          paintFace()
        }).catch(reason => {
          if (!cancelled) setOpenError(errorMessageOf(reason))
          release()
        })
        return () => {
          cancelled = true
          release()
        }
      }, [sessionId, reloadKey])

      const summary = props.sessionList !== null && typeof props.sessionList === 'object'
        && props.sessionList.byId !== null && typeof props.sessionList.byId === 'object'
        ? props.sessionList.byId[sessionId]
        : undefined
      const summaryBlank = summary !== null && typeof summary === 'object' && summary.blank === true
      const nativeTitle = summary !== null && typeof summary === 'object'
        ? (typeof summary.title === 'string' && summary.title !== ''
          ? summary.title
          : (typeof summary.displayTitle === 'string' ? summary.displayTitle : ''))
        : ''
      const displayTitle = titleOverride !== ''
        ? titleOverride
        : sessionId === ''
          ? format('generalNewChat')
          : summaryBlank
            ? format('generalNewChat')
            : (nativeTitle !== '' ? nativeTitle : format('generalUntitled'))
      const renameStartsFrom = titleOverride !== ''
        ? titleOverride
        : summaryBlank
          ? (typeof summary.title === 'string' ? summary.title : '')
          : nativeTitle
      const running = face !== null && face !== undefined && face.running === true
      const awaiting = face !== null && face !== undefined && face.awaitingFirstTurn === true
      // Reuse the chapter chat's real telemetry line: same Host context route,
      // same polling hook, no invented token numbers and no separate storage.
      const lastMessageKey = view.messages.length === 0
        ? ''
        : String(view.messages[view.messages.length - 1].key ?? '')
      const chatStatus = useChatContext(sessionId, running, lastMessageKey)
      const stoppable = running || awaiting
      const openFailure = openError !== ''
        ? openError
        : (face !== null && face !== undefined && face.openState === 'error' ? errorMessageOf(face.openError) : '')
      const loadingSession = sessionId !== '' && openFailure === ''
        && (face === null || face === undefined || face.openState === 'loading' || face.openState === 'cold')
      const agentError = face !== null && face !== undefined && typeof face.lastAgentError === 'string'
        ? face.lastAgentError
        : ''
      const promptFailure = face !== null && face !== undefined && face.promptError !== null
        && face.promptError !== undefined && typeof face.promptError === 'object' ? face.promptError : null
      const shownSendError = sendError !== ''
        ? sendError
        : promptFailure !== null && promptFailure.op === 'send'
          ? format('generalSendFailed', { message: errorMessageOf(promptFailure.error) })
          : ''
      const shownStopError = stopError !== ''
        ? stopError
        : promptFailure !== null && promptFailure.op === 'stop'
          ? format('generalStopFailed', { message: errorMessageOf(promptFailure.error) })
          : ''

      const highlightKey = useMemo(() => {
        if (highlightQuery === '') return ''
        const needle = highlightQuery.toLocaleLowerCase()
        for (const message of view.messages) {
          if (message === null || typeof message !== 'object' || typeof message.text !== 'string') continue
          if (message.text.toLocaleLowerCase().includes(needle)) return message.key
        }
        return ''
      }, [highlightQuery, view.messages])

      const questionView = useMemo(() => {
        const byKey = new Map()
        const resolved = new Map()
        let lastCandidateKey = ''
        let lastUserText = ''
        for (let index = 0; index < view.messages.length; index += 1) {
          const message = view.messages[index]
          if (message === null || typeof message !== 'object') continue
          if (message.role === 'user') {
            lastUserText = typeof message.text === 'string' ? message.text : ''
            continue
          }
          if (message.role !== 'assistant') continue
          const protocol = questionProtocolOf(message.text)
          if (protocol.kind === 'none') continue
          byKey.set(message.key, { protocol, index, original: lastUserText })
          if (protocol.kind === 'candidates') lastCandidateKey = message.key
          else if (protocol.kind === 'document' && lastCandidateKey !== '') {
            resolved.set(lastCandidateKey, {
              title: protocol.title,
              questions: protocol.questions.map(question => question.prompt),
            })
            lastCandidateKey = ''
          } else if (protocol.kind === 'empty' || protocol.kind === 'invalid') lastCandidateKey = ''
        }
        return { byKey, resolved }
      }, [view.messages])

      const wantsMath = useMemo(
        () => view.messages.some(message => message !== null && typeof message === 'object'
          && message.streaming !== true && typeof message.text === 'string' && message.text.includes('$')),
        [view.messages],
      )
      useEffect(() => {
        if (wantsMath !== true) return undefined
        let alive = true
        void loadKatex().then(loaded => { if (alive) setKatex(loaded ?? null) }).catch(() => {})
        return () => { alive = false }
      }, [wantsMath])

      useEffect(() => {
        const node = streamRef.current
        if (node === null || node === undefined) return
        if (followRef.current === true) node.scrollTop = node.scrollHeight
      }, [view.messages, view.streaming, running, awaiting])

      // A search hit may be older than the first attached window: page older
      // history a bounded number of times until it appears, then stop.
      useEffect(() => {
        highlightAttempts.current = 0
      }, [highlightQuery, sessionId])
      useEffect(() => {
        if (highlightQuery === '' || highlightKey !== '' || loadingSession || loadingOlder || openFailure !== '' || view.hasMore !== true) return
        const session = sessionRef.current
        if (session === null || session === undefined || typeof session.loadOlder !== 'function' || highlightLoadRef.current) return
        if (highlightAttempts.current >= 20) return
        highlightAttempts.current += 1
        highlightLoadRef.current = true
        let alive = true
        void Promise.resolve().then(() => session.loadOlder()).catch(() => {}).finally(() => {
          highlightLoadRef.current = false
          if (!alive) return
          // The event-source subscription re-renders after the page lands.
        })
        return () => { alive = false }
      }, [highlightQuery, highlightKey, loadingSession, loadingOlder, openFailure, view.hasMore, view.messages, sessionId])
      useEffect(() => {
        if (highlightKey === '') return
        const node = streamRef.current
        if (node === null || node === undefined) return
        const target = node.querySelector('[data-general-hit="true"]')
        if (target !== null && typeof target.scrollIntoView === 'function') {
          followRef.current = false
          target.scrollIntoView({ block: 'center' })
        }
      }, [highlightKey, view.messages.length])

      const onStreamScroll = event => {
        const node = event.currentTarget
        followRef.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80
      }

      const attachmentDisabled = creating || sessionId === '' || openFailure !== ''
        || face === null || face === undefined || sendBusy || stoppable || pendingFirst !== null

      const revokeDraftUrl = item => {
        if (item !== null && item !== undefined && typeof item.url === 'string' && item.url !== ''
          && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(item.url)
      }

      const quoteLibraryText = async item => {
        if (sessionId === '' || quotingName !== '') return
        setQuotingName(item.name)
        try {
          const loaded = isGeneralTextAttachmentName(item.name)
            ? await readGeneralTextAttachmentExcerpt(sessionId, item.name)
            : item.kind === 'pdf'
              ? await readGeneralPdfAttachmentExcerpt(sessionId, item.name)
              : null
          if (loaded === null) return
          setAttachmentError('')
          setLibraryQuotes(previous => previous.some(quote => quote.name === item.name)
            ? previous
            : [...previous, {
              name: item.name,
              text: `${loaded.text}${loaded.truncated ? '\n\n[内容过长，引用时已截断]' : ''}`,
            }])
        } catch (reason) {
          setAttachmentError(format('generalAttachmentQuoteFailed', { message: errorMessageOf(reason) }))
        } finally {
          setQuotingName('')
        }
      }

      const addDraftFiles = files => {
        if (attachmentDisabled) return
        const incoming = Array.from(files ?? []).filter(file => file !== null && file !== undefined && typeof file === 'object')
        if (incoming.length === 0) return
        const accepted = []
        const oversized = []
        for (const file of incoming) {
          const size = typeof file.size === 'number' && Number.isFinite(file.size) ? file.size : 0
          if (size > MAX_GENERAL_ATTACHMENT_BYTES) {
            oversized.push(typeof file.name === 'string' && file.name !== '' ? file.name : 'attachment')
            continue
          }
          draftFileSeq.current += 1
          accepted.push({
            id: `draft-file-${draftFileSeq.current}`,
            file,
            name: typeof file.name === 'string' && file.name !== '' ? file.name : 'attachment',
            size,
            url: typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : '',
          })
        }
        setAttachmentError(oversized.length === 0
          ? ''
          : format('generalAttachmentTooLarge', { name: oversized.join('、') }))
        if (accepted.length > 0) setDraftAttachments(previous => [...previous, ...accepted])
      }

      const removeDraftFile = id => {
        if (attachmentDisabled) return
        setAttachmentError('')
        revokeDraftUrl(draftAttachments.find(item => item.id === id))
        setDraftAttachments(previous => previous.filter(item => item.id !== id))
      }

      const clipboardFilesOf = event => {
        const clipboard = event !== null && event !== undefined ? event.clipboardData : null
        if (clipboard === null || clipboard === undefined) return []
        const direct = Array.from(clipboard.files ?? [])
        if (direct.length > 0) return direct
        const files = []
        for (const item of Array.from(clipboard.items ?? [])) {
          if (item !== null && item !== undefined && item.kind === 'file' && typeof item.getAsFile === 'function') {
            const file = item.getAsFile()
            if (file !== null && file !== undefined) files.push(file)
          }
        }
        return files
      }

      const composerFileDrag = event => {
        const transfer = event !== null && event !== undefined ? event.dataTransfer : null
        if (transfer === null || transfer === undefined) return false
        return Array.from(transfer.types ?? []).includes('Files')
      }
      const onComposerDragEnter = event => {
        if (!composerFileDrag(event) || attachmentDisabled) return
        event.preventDefault()
        const node = event.currentTarget
        node.__generalFileDepth = (node.__generalFileDepth ?? 0) + 1
        node.setAttribute('data-drop', 'true')
      }
      const onComposerDragOver = event => {
        if (!composerFileDrag(event) || attachmentDisabled) return
        event.preventDefault()
        if (event.dataTransfer !== null && event.dataTransfer !== undefined) event.dataTransfer.dropEffect = 'copy'
      }
      const onComposerDragLeave = event => {
        if (!composerFileDrag(event)) return
        const node = event.currentTarget
        node.__generalFileDepth = Math.max(0, (node.__generalFileDepth ?? 1) - 1)
        if (node.__generalFileDepth === 0) node.removeAttribute('data-drop')
      }
      const onComposerDrop = event => {
        if (!composerFileDrag(event) || attachmentDisabled) return
        event.preventDefault()
        const node = event.currentTarget
        node.__generalFileDepth = 0
        node.removeAttribute('data-drop')
        addDraftFiles(event.dataTransfer?.files ?? [])
      }

      const ensureQuestionState = async () => {
        const current = questionStateRef.current
        if (current.status === 'ready') return current
        if (sessionId === '') return current
        try {
          const loaded = await loadGeneralQuestionState(sessionId)
          const ready = { status: 'ready', ...loaded }
          questionStateRef.current = ready
          setQuestionState(ready)
          setQuestionModeError('')
          return ready
        } catch (reason) {
          const failed = { status: 'error', mode: 'ordinary', modeChosen: true, documents: [] }
          questionStateRef.current = failed
          setQuestionState(failed)
          setQuestionModeError(format('generalQuestionModeLoadFailed', { message: errorMessageOf(reason) }))
          return failed
        }
      }

      const deliverDraft = async (routeMode, fixedText) => {
        const session = sessionRef.current
        const text = (typeof fixedText === 'string' ? fixedText : draft).trim()
        if (text === '' || sendingRef.current || running || awaiting || session === null
          || session === undefined || typeof session.prompt !== 'function') return false
        const route = routeMode === 'ordinary' || routeMode === 'question-html'
          ? routeMode
          : (questionStateRef.current.mode === 'question-html' ? 'question-html' : 'ordinary')
        sendingRef.current = true
        setSendBusy(true)
        setSendError('')
        setAttachmentError('')
        setStopError('')
        followRef.current = true
        const pendingFiles = draftAttachments.slice()
        const pendingQuotes = libraryQuotes.slice()
        const uploadedNames = []
        let promptStarted = false
        const rollbackUploads = async () => {
          if (sessionId === '' || uploadedNames.length === 0) return
          for (const name of uploadedNames.splice(0)) {
            try { await removeGeneralAttachmentFile(sessionId, name) } catch { /* keep the original error */ }
          }
          setAttachmentRevision(value => value + 1)
        }
        try {
          for (const item of pendingFiles) {
            const stored = await uploadGeneralAttachmentFile(sessionId, item.file)
            uploadedNames.push(stored.name)
          }
          if (uploadedNames.length > 0) setAttachmentRevision(value => value + 1)
          const contextParts = []
          if (includeLibraryOverview) {
            let overview = null
            try { overview = await loadGeneralLibraryOverview() } catch { overview = null }
            const libraryContext = generalLibraryContextText(overview)
            if (libraryContext !== '') contextParts.push(libraryContext)
          }
          if (pendingFiles.length > 0 || pendingQuotes.length > 0) {
            const contextItems = [
              ...pendingFiles,
              ...pendingQuotes.map(quote => ({
                file: { name: quote.name, type: 'text/plain', text: async () => quote.text },
                name: quote.name, size: quote.text.length,
              })),
            ]
            const attachmentContext = await generalAttachmentContextText(contextItems)
            if (attachmentContext !== '') contextParts.push(attachmentContext)
          }
          if (route === 'question-html') {
            contextParts.push(generalQuestionCandidateInstruction({ documents: questionStateRef.current.documents }))
          } else if (questionStateRef.current.documents.length > 0) {
            const followup = generalQuestionFollowupInstruction({ documents: questionStateRef.current.documents })
            if (followup !== '') contextParts.push(followup)
          }
          const promptText = contextParts.length > 0 ? `${contextParts.join('\n\n')}\n\n${text}` : text
          promptStarted = true
          const result = await session.prompt([{ type: 'text', text: promptText }], 'queue')
          if (result === null || result === undefined || result.ok !== true) {
            await rollbackUploads()
            setSendError(format('generalSendFailed', { message: errorMessageOf(result !== null && result !== undefined ? result : 'no prompt result') }))
            return false
          }
          setDraft(previous => previous.trim() === text ? '' : previous)
          // Only an accepted send consumes the draft attachment chips. The
          // files have already been uploaded to this Session's own library.
          for (const item of pendingFiles) revokeDraftUrl(item)
          setDraftAttachments([])
          setLibraryQuotes([])
          setPendingFirst(null)
          // First accepted prompt makes the blank show in the list. A later
          // send keeps the original createdAt/startedAt (the store preserves it).
          if (sessionId !== '') {
            try {
              const entry = await registerGeneralSession({
                sessionId, workspaceId, cwd: props.workspaceCwd, startedAt: Date.now(),
              })
              if (entry !== null && entry !== undefined) props.onRegistryRemember(entry)
            } catch {
              // Native history still records the message; the next send or
              // registry backfill can tag it when the local route is reachable.
            }
            const service = sessionService()
            if (service !== null && service !== undefined && typeof service.refresh === 'function') {
              try { void service.refresh().catch(() => {}) } catch { /* list refresh is best effort */ }
            }
          }
          return true
        } catch (reason) {
          await rollbackUploads()
          if (promptStarted) setSendError(format('generalSendFailed', { message: errorMessageOf(reason) }))
          else setAttachmentError(format('generalAttachmentUploadFailed', { message: errorMessageOf(reason) }))
          return false
        } finally {
          sendingRef.current = false
          setSendBusy(false)
        }
      }

      /**
       * The first send of an unchosen Session stops at the lightweight choice.
       * No model call and no document write happens until the user picks.
       */
      const sendDraft = async () => {
        const text = draft.trim()
        if (text === '' || sendingRef.current || running || awaiting || pendingFirst !== null) return
        sendingRef.current = true
        try {
          const state = await ensureQuestionState()
          if (state.modeChosen !== true) {
            setPendingFirst({ text, busy: false })
            return
          }
        } finally {
          sendingRef.current = false
        }
        await deliverDraft(null, text)
      }

      const chooseFirstMode = async mode => {
        if (pendingFirst === null || pendingFirst.busy === true || sendingRef.current || running || awaiting) return
        if (sessionId === '' || (mode !== 'ordinary' && mode !== 'question-html')) return
        setPendingFirst(previous => previous === null ? null : { ...previous, busy: true })
        setQuestionModeError('')
        try {
          const saved = await setGeneralQuestionMode(sessionId, mode)
          const next = {
            ...questionStateRef.current,
            status: 'ready',
            mode: saved.mode,
            modeChosen: true,
          }
          questionStateRef.current = next
          setQuestionState(next)
        } catch (reason) {
          setQuestionModeError(format('generalQuestionModeSwitchFailed', { message: errorMessageOf(reason) }))
          setPendingFirst(previous => previous === null ? null : { ...previous, busy: false })
          return
        }
        const accepted = await deliverDraft(mode, pendingFirst.text)
        if (!accepted) setPendingFirst(previous => previous === null ? null : { ...previous, busy: false })
      }

      const changeQuestionMode = async mode => {
        if (sessionId === '' || (mode !== 'ordinary' && mode !== 'question-html')) return
        const current = questionStateRef.current
        if (current.mode === mode && current.modeChosen === true) return
        setQuestionModeError('')
        try {
          const saved = await setGeneralQuestionMode(sessionId, mode)
          const next = {
            ...questionStateRef.current,
            status: 'ready',
            mode: saved.mode,
            modeChosen: true,
          }
          questionStateRef.current = next
          setQuestionState(next)
        } catch (reason) {
          setQuestionModeError(format('generalQuestionModeSwitchFailed', { message: errorMessageOf(reason) }))
        }
      }

      const saveQuestionDocumentResponse = async (messageKey, protocol) => {
        if (sessionId === '' || savingDocumentMessages.current.has(messageKey)) return
        savingDocumentMessages.current.add(messageKey)
        setDocumentStates(previous => ({ ...previous, [messageKey]: { status: 'saving' } }))
        try {
          const result = await saveGeneralQuestionDocument(
            sessionId,
            {
              title: protocol.title, questions: protocol.questions,
              ...(protocol.targetDocumentId === undefined ? {} : { targetDocumentId: protocol.targetDocumentId }),
              ...(protocol.map === undefined ? {} : { map: protocol.map }),
            },
            openDocumentId === '' ? questionStateRef.current.documents[0]?.id ?? '' : openDocumentId,
          )
          const document = result.document
          const htmlUrl = `/pdfdesk/general/documents/html?session=${encodeURIComponent(sessionId)}&document=${encodeURIComponent(document.id)}`
          setDocumentStates(previous => ({
            ...previous,
            [messageKey]: {
              status: 'saved', created: result.created === true, reused: result.reused === true,
              title: document.title, questionCount: document.questions.length, htmlUrl, documentId: document.id,
            },
          }))
          setQuestionState(previous => {
            const documents = previous.documents.some(item => item.id === document.id)
              ? previous.documents.map(item => item.id === document.id ? document : item)
              : [...previous.documents, document]
            const next = { ...previous, status: 'ready', modeChosen: true, documents }
            questionStateRef.current = next
            return next
          })
        } catch (reason) {
          setDocumentStates(previous => ({
            ...previous,
            [messageKey]: { status: 'error', message: errorMessageOf(reason) },
          }))
        } finally {
          savingDocumentMessages.current.delete(messageKey)
        }
      }

      const saveQuestionUpdateResponse = async (messageKey, protocol) => {
        if (sessionId === '' || savingDocumentMessages.current.has(messageKey)) return
        savingDocumentMessages.current.add(messageKey)
        setDocumentStates(previous => ({ ...previous, [messageKey]: { status: 'saving' } }))
        try {
          let document = await updateGeneralQuestionInDocument(sessionId, protocol)
          if (Array.isArray(protocol.keywords) && protocol.keywords.length > 0) {
            const map = updatedGeneralQuestionMap(document, protocol.questionId, protocol.keywords)
            if (map !== null) {
              const mapped = await setGeneralQuestionDocumentMap(sessionId, document.id, map)
              if (mapped !== null) document = mapped
            }
          }
          const htmlUrl = `/pdfdesk/general/documents/html?session=${encodeURIComponent(sessionId)}&document=${encodeURIComponent(document.id)}&v=${document.updatedAt}`
          setDocumentStates(previous => ({
            ...previous,
            [messageKey]: {
              status: 'saved', created: false, updatedQuestion: true,
              title: document.title, questionCount: document.questions.length, htmlUrl, documentId: document.id,
            },
          }))
          updateQuestionDocument(document)
        } catch (reason) {
          setDocumentStates(previous => ({
            ...previous,
            [messageKey]: { status: 'error', message: errorMessageOf(reason) },
          }))
        } finally {
          savingDocumentMessages.current.delete(messageKey)
        }
      }

      useEffect(() => {
        if (sessionId === '') return
        for (const [messageKey, entry] of questionView.byKey) {
          if (entry.protocol.kind !== 'document' && entry.protocol.kind !== 'question-update') continue
          const message = view.messages[entry.index]
          if (message.streaming === true || handledDocumentMessages.current.has(messageKey)) continue
          handledDocumentMessages.current.add(messageKey)
          if (entry.protocol.kind === 'question-update') void saveQuestionUpdateResponse(messageKey, entry.protocol)
          else void saveQuestionDocumentResponse(messageKey, entry.protocol)
        }
      }, [sessionId, questionView, view.messages])

      const retryQuestionDocument = messageKey => {
        const entry = questionView.byKey.get(messageKey)
        if (entry === undefined) return
        if (entry.protocol.kind === 'question-update') void saveQuestionUpdateResponse(messageKey, entry.protocol)
        else if (entry.protocol.kind === 'document') void saveQuestionDocumentResponse(messageKey, entry.protocol)
      }

      const confirmQuestionCandidates = async (messageKey, prompts, targetDocumentId) => {
        const session = sessionRef.current
        const entry = questionView.byKey.get(messageKey)
        if (entry === undefined || sessionId === '' || session === null || session === undefined
          || typeof session.prompt !== 'function' || prompts.length === 0
          || sendingRef.current || running || awaiting) return
        sendingRef.current = true
        setSendBusy(true)
        setSendError('')
        setCandidateStates(previous => ({ ...previous, [messageKey]: { status: 'submitting' } }))
        try {
          const documents = questionStateRef.current.documents
          const targetDocument = targetDocumentId !== 'new'
            ? (documents.find(document => document.id === targetDocumentId) ?? documents[0] ?? null)
            : null
          const chosenTarget = targetDocument === null ? 'new' : targetDocument.id
          const instruction = generalQuestionDocumentInstruction({
            title: entry.protocol.title,
            prompts,
            existingTitle: targetDocument?.title ?? '',
            targetDocumentId: chosenTarget,
          })
          const result = await session.prompt([{
            type: 'text', text: `${instruction}\n\n${format('generalQuestionGenerate')}`,
          }], 'queue')
          if (result === null || result === undefined || result.ok !== true) {
            throw result !== null && result !== undefined ? (result.error ?? result) : new Error('no prompt result')
          }
          setCandidateStates(previous => ({
            ...previous, [messageKey]: { status: 'collapsed', prompts, title: entry.protocol.title, targetDocumentId: chosenTarget },
          }))
          if (sessionId !== '') {
            const service = sessionService()
            if (service !== null && service !== undefined && typeof service.refresh === 'function') {
              try { void service.refresh().catch(() => {}) } catch { /* best effort */ }
            }
          }
        } catch (reason) {
          setCandidateStates(previous => ({ ...previous, [messageKey]: { status: 'error', error: errorMessageOf(reason) } }))
          setSendError(format('generalSendFailed', { message: errorMessageOf(reason) }))
        } finally {
          sendingRef.current = false
          setSendBusy(false)
        }
      }

      const sendManualOrganize = async (scope, messageKey = '') => {
        const session = sessionRef.current
        if (sessionId === '' || session === null || session === undefined || typeof session.prompt !== 'function'
          || sendingRef.current || running || awaiting || pendingFirst !== null) return false
        let selected = null
        let transcript = ''
        if (scope === 'single') {
          const index = view.messages.findIndex(message => message.key === messageKey)
          const answer = index < 0 ? null : view.messages[index]
          if (answer === null || answer.role !== 'assistant' || answer.streaming === true) return false
          let question = ''
          for (let at = index - 1; at >= 0; at -= 1) {
            const candidate = view.messages[at]
            if (candidate.role !== 'user') continue
            if (candidate.text.startsWith(QUESTION_ORGANIZE_MARK) || parseGeneralQuestionFeedback(candidate.text) !== null) continue
            question = candidate.text
            break
          }
          selected = { question, answer: answer.text }
        } else {
          transcript = generalQuestionManualTranscript(view.messages)
          if (transcript.trim() === '') return false
        }
        const instruction = generalQuestionCandidateInstruction({
          documents: questionStateRef.current.documents,
          ...(scope === 'single' ? { scope: 'single', selected } : { scope: 'all', transcript }),
        })
        const visible = scope === 'single'
          ? `${QUESTION_ORGANIZE_MARK}${format('generalQuestionManualSingleVisible')}`
          : `${QUESTION_ORGANIZE_MARK}${format('generalQuestionManualAllVisible')}`
        setSendError('')
        sendingRef.current = true
        setSendBusy(true)
        followRef.current = true
        try {
          const result = await session.prompt([{ type: 'text', text: `${instruction}\n\n${visible}` }], 'queue')
          if (result === null || result === undefined || result.ok !== true) {
            throw result !== null && result !== undefined ? (result.error ?? result) : new Error('no prompt result')
          }
          if (sessionId !== '') {
            const service = sessionService()
            if (service !== null && service !== undefined && typeof service.refresh === 'function') {
              try { void service.refresh().catch(() => {}) } catch { /* best effort */ }
            }
          }
          return true
        } catch (reason) {
          setSendError(format('generalSendFailed', { message: errorMessageOf(reason) }))
          return false
        } finally {
          sendingRef.current = false
          setSendBusy(false)
        }
      }

      const cancelQuestionCandidates = messageKey => {
        setCandidateStates(previous => ({ ...previous, [messageKey]: { status: 'cancelled' } }))
      }

      const convertQuestionFailure = async (messageKey, originalText) => {
        const session = sessionRef.current
        if (sessionId === '' || session === null || session === undefined || typeof session.prompt !== 'function'
          || typeof originalText !== 'string' || originalText.trim() === ''
          || sendingRef.current || running || awaiting) return
        setQuestionModeError('')
        try {
          await setGeneralQuestionMode(sessionId, 'ordinary')
          const next = { ...questionStateRef.current, status: 'ready', mode: 'ordinary', modeChosen: true }
          questionStateRef.current = next
          setQuestionState(next)
        } catch (reason) {
          setQuestionModeError(format('generalQuestionModeSwitchFailed', { message: errorMessageOf(reason) }))
          return
        }
        sendingRef.current = true
        setSendBusy(true)
        setSendError('')
        try {
          const result = await session.prompt([{ type: 'text', text: originalText.trim() }], 'queue')
          if (result === null || result === undefined || result.ok !== true) {
            throw result !== null && result !== undefined ? (result.error ?? result) : new Error('no prompt result')
          }
          setCandidateStates(previous => ({ ...previous, [messageKey]: { status: 'ordinary' } }))
        } catch (reason) {
          setSendError(format('generalSendFailed', { message: errorMessageOf(reason) }))
        } finally {
          sendingRef.current = false
          setSendBusy(false)
        }
      }

      const reviseQuestionFailure = originalText => {
        if (typeof originalText !== 'string') return
        setDraft(originalText)
        if (inputRef.current !== null && inputRef.current !== undefined && typeof inputRef.current.focus === 'function') {
          inputRef.current.focus()
        }
      }

      const updateQuestionDocument = document => {
        const next = {
          ...questionStateRef.current,
          status: 'ready',
          modeChosen: true,
          documents: questionStateRef.current.documents.map(item => item.id === document.id ? document : item),
        }
        questionStateRef.current = next
        setQuestionState(next)
      }

      const renameOpenQuestionDocument = async title => {
        const documentId = openDocumentId
        const value = typeof title === 'string' ? title.trim() : ''
        if (sessionId === '' || documentId === '' || value === '' || docAction !== '') return false
        setDocAction('rename')
        setDocActionError('')
        try {
          const document = await renameGeneralQuestionDocument(sessionId, documentId, value)
          updateQuestionDocument(document)
          return true
        } catch (reason) {
          setDocActionError(format('generalDocumentRenameFailed', { message: errorMessageOf(reason) }))
          return false
        } finally {
          setDocAction('')
        }
      }

      const removeOpenQuestion = async questionId => {
        const documentId = openDocumentId
        if (sessionId === '' || documentId === '' || questionId === '' || docAction !== '') return false
        setDocAction('remove-question')
        setDocActionError('')
        try {
          const document = await removeGeneralQuestionFromDocument(sessionId, documentId, questionId)
          updateQuestionDocument(document)
          setOpenDocumentQuestionId('')
          return true
        } catch (reason) {
          setDocActionError(format('generalDocumentQuestionRemoveFailed', { message: errorMessageOf(reason) }))
          return false
        } finally {
          setDocAction('')
        }
      }

      const removeQuestionDocument = async documentId => {
        if (sessionId === '' || documentId === '' || docAction !== '') return false
        setDocAction('remove-document')
        setDocActionError('')
        try {
          const removed = await removeGeneralQuestionDocument(sessionId, documentId)
          if (!removed) throw new Error('文档不存在')
          const next = {
            ...questionStateRef.current,
            status: 'ready',
            documents: questionStateRef.current.documents.filter(item => item.id !== documentId),
          }
          questionStateRef.current = next
          setQuestionState(next)
          setClosedDocumentIds(previous => previous.filter(id => id !== documentId))
          if (openDocumentId === documentId) {
            setOpenDocumentId('')
            setOpenDocumentQuestionId('')
          }
          return true
        } catch (reason) {
          setDocActionError(format('generalDocumentRemoveFailed', { message: errorMessageOf(reason) }))
          return false
        } finally {
          setDocAction('')
        }
      }
      const removeOpenQuestionDocument = async () => removeQuestionDocument(openDocumentId)

      const handleExportFromHtml = async (data, source) => {
        const documentId = openDocumentId
        let ok = false
        if (data !== null && typeof data === 'object' && data.documentId === documentId
          && sessionId !== '' && documentId !== '' && docAction === '') {
          setDocAction('export-pdf')
          setDocActionError('')
          try {
            await exportGeneralQuestionDocumentPdf(sessionId, documentId)
            ok = true
          } catch (reason) {
            setDocActionError(format('generalDocumentExportFailed', { message: errorMessageOf(reason) }))
          } finally {
            setDocAction('')
          }
        }
        if (source !== null && source !== undefined && typeof source.postMessage === 'function') {
          try {
            source.postMessage({
              type: 'pdfdesk:general-export-pdf-result', documentId, ok,
            }, window.location.origin)
          } catch {
            // The document tab may have closed while Chromium was rendering.
          }
        }
      }

      const updateOpenQuestion = async payload => {
        const session = sessionRef.current
        const documentId = openDocumentId
        const document = questionStateRef.current.documents.find(item => item.id === documentId)
        const question = document?.questions.find(item => item.id === payload?.questionId)
        if (sessionId === '' || document === undefined || question === undefined || session === null
          || session === undefined || typeof session.prompt !== 'function'
          || sendingRef.current || running || awaiting || docAction !== '') return false
        const action = payload.action === 'edit' || payload.action === 'supplement' ? payload.action : 'reanswer'
        const prompt = action === 'edit' ? payload.prompt : question.prompt
        if (typeof prompt !== 'string' || prompt.trim() === '') return false
        const instruction = generalQuestionUpdateInstruction({
          documentId: document.id, documentTitle: document.title, questionId: question.id,
          prompt, action, note: typeof payload.note === 'string' ? payload.note : '',
          updateMap: document.map !== undefined,
        })
        const visible = format('generalDocumentQuestionVisible', {
          action: format(action === 'edit' ? 'generalDocumentQuestionEdit'
            : action === 'supplement' ? 'generalDocumentQuestionSupplement' : 'generalDocumentQuestionReanswer'),
          prompt,
        })
        setDocAction('answer-question')
        setDocActionError('')
        setSendError('')
        sendingRef.current = true
        setSendBusy(true)
        followRef.current = true
        try {
          const result = await session.prompt([{ type: 'text', text: `${instruction}\n\n${visible}` }], 'queue')
          if (result === null || result === undefined || result.ok !== true) {
            throw result !== null && result !== undefined ? (result.error ?? result) : new Error('no prompt result')
          }
          setOpenDocumentId('')
          setOpenDocumentQuestionId('')
          return true
        } catch (reason) {
          setDocActionError(format('generalDocumentQuestionAnswerFailed', { message: errorMessageOf(reason) }))
          return false
        } finally {
          sendingRef.current = false
          setSendBusy(false)
          setDocAction('')
        }
      }

      const sendQuestionFeedbackFromHtml = async data => {
        const session = sessionRef.current
        if (data === null || typeof data !== 'object' || typeof data.text !== 'string' || data.text.trim() === '') return
        if (openDocumentId === '' || data.documentId !== openDocumentId || sessionId === '') return
        const document = questionStateRef.current.documents.find(item => item.id === data.documentId)
        const questionIndex = document === undefined ? -1 : document.questions.findIndex(item => item.id === data.questionId)
        const question = questionIndex < 0 ? undefined : document.questions[questionIndex]
        if (question === undefined || session === null || session === undefined || typeof session.prompt !== 'function'
          || sendingRef.current || running || awaiting || docAction !== '') return
        const text = data.text.trim().slice(0, 4000)
        const instruction = generalQuestionUpdateInstruction({
          documentId: document.id, documentTitle: document.title, questionId: question.id,
          prompt: question.prompt, action: 'reanswer', note: text,
          updateMap: document.map !== undefined,
        })
        const visible = generalQuestionFeedbackVisibleText(document.title, questionIndex + 1, text)
        setDocAction('answer-question')
        setDocActionError('')
        setSendError('')
        sendingRef.current = true
        setSendBusy(true)
        followRef.current = true
        try {
          const result = await session.prompt([{ type: 'text', text: `${instruction}\n\n${visible}` }], 'queue')
          if (result === null || result === undefined || result.ok !== true) {
            throw result !== null && result !== undefined ? (result.error ?? result) : new Error('no prompt result')
          }
          setOpenDocumentId('')
          setOpenDocumentQuestionId('')
        } catch (reason) {
          setDocActionError(format('generalDocumentQuestionAnswerFailed', { message: errorMessageOf(reason) }))
        } finally {
          sendingRef.current = false
          setSendBusy(false)
          setDocAction('')
        }
      }

      const handleQuestionActionFromHtml = async (data, source) => {
        if (data === null || typeof data !== 'object' || data.documentId !== openDocumentId || sessionId === '') return
        const action = data.action
        const questionId = typeof data.questionId === 'string' ? data.questionId : ''
        if (questionId === '' || (action !== 'reanswer' && action !== 'edit' && action !== 'supplement' && action !== 'remove')) return
        const doc = questionStateRef.current.documents.find(item => item.id === data.documentId)
        if (doc === undefined || !doc.questions.some(item => item.id === questionId)) return
        let ok = false
        if (action === 'remove') {
          ok = await removeOpenQuestion(questionId)
        } else {
          const prompt = typeof data.prompt === 'string' ? data.prompt : ''
          const note = typeof data.note === 'string' ? data.note : ''
          if ((action === 'edit' && prompt.trim() === '') || (action === 'supplement' && note.trim() === '')) ok = false
          else ok = await updateOpenQuestion({ action, questionId, prompt, note })
        }
        if (source !== null && source !== undefined && typeof source.postMessage === 'function') {
          try {
            source.postMessage({
              type: 'pdfdesk:general-question-action-result', documentId: data.documentId,
              questionId, action, ok,
            }, window.location.origin)
          } catch (reason) {
            // A successful update returns to chat, so the iframe can already be gone.
          }
        }
      }

      useEffect(() => {
        const onMessage = event => {
          if (event.origin !== window.location.origin) return
          const data = event.data
          if (data === null || typeof data !== 'object') return
          if (data.type === 'pdfdesk:general-question-feedback') {
            void sendQuestionFeedbackFromHtml(data)
            return
          }
          if (data.type === 'pdfdesk:general-question-action') void handleQuestionActionFromHtml(data, event.source)
          if (data.type === 'pdfdesk:general-export-pdf') void handleExportFromHtml(data, event.source)
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [sessionId, openDocumentId, docAction, running, awaiting])

      const stopRun = async () => {
        const session = sessionRef.current
        if (session === null || session === undefined || typeof session.cancel !== 'function' || stopping) return
        setStopping(true)
        setStopError('')
        try {
          const result = await session.cancel()
          if (result !== null && result !== undefined && result.ok !== true) {
            setStopError(format('generalStopFailed', { message: errorMessageOf(result) }))
          }
        } catch (reason) {
          setStopError(format('generalStopFailed', { message: errorMessageOf(reason) }))
        } finally {
          setStopping(false)
        }
      }

      const loadOlder = async () => {
        const session = sessionRef.current
        if (session === null || session === undefined || typeof session.loadOlder !== 'function' || loadingOlder) return
        setLoadingOlder(true)
        setOlderError('')
        try {
          await session.loadOlder()
        } catch (reason) {
          setOlderError(format('generalLoadOlderFailed', { message: errorMessageOf(reason) }))
        } finally {
          setLoadingOlder(false)
        }
      }

      const beginRename = () => {
        setRenameDraft(renameStartsFrom)
        setRenameError('')
        setRenaming(true)
      }

      const submitRename = async event => {
        if (event !== null && event !== undefined && typeof event.preventDefault === 'function') event.preventDefault()
        const next = renameDraft.trim()
        if (next === '' || renameBusy || sessionId === '') return
        setRenameBusy(true)
        setRenameError('')
        try {
          await renameGeneralSession(sessionId, next)
          setTitleOverride(next)
          setRenaming(false)
        } catch (reason) {
          setRenameError(format('generalRenameFailed', { message: errorMessageOf(reason) }))
        } finally {
          setRenameBusy(false)
        }
      }

      const returnToList = () => {
        const service = sessionService()
        if (service !== null && service !== undefined && typeof service.refresh === 'function') {
          try { void service.refresh().catch(() => {}) } catch { /* best effort */ }
        }
        backToGeneralList()
      }

      const titleBlock = renaming
        ? h('form', { className: 'md-gen-rename-form', onSubmit: submitRename },
          h('input', {
            className: 'md-gen-rename-input',
            value: renameDraft,
            autoFocus: true,
            maxLength: 120,
            placeholder: format('generalRenamePlaceholder'),
            'aria-label': format('generalRenamePlaceholder'),
            disabled: renameBusy,
            onChange: event => setRenameDraft(event.target.value),
            onKeyDown: event => {
              if (event.key === 'Escape' && !renameBusy) {
                event.preventDefault()
                setRenaming(false)
                setRenameError('')
              }
            },
          }),
          h('button', {
            type: 'submit', className: 'md-gen-btn md-gen-btn-primary',
            disabled: renameBusy || renameDraft.trim() === '',
          }, format('generalRenameSave')),
          h('button', {
            type: 'button', className: 'md-gen-btn',
            disabled: renameBusy,
            onClick: () => { setRenaming(false); setRenameError('') },
          }, format('generalRenameCancel')))
        : h(React.Fragment, null,
          h('h1', { className: 'md-gen-chat-title', title: displayTitle }, displayTitle),
          sessionId !== '' && !creating
            ? h('button', { type: 'button', className: 'md-gen-btn md-gen-btn-quiet', title: format('generalRename'), onClick: beginRename }, format('generalRename'))
            : null)

      const header = h('header', { className: 'md-gen-chat-head' },
        h('button', { type: 'button', className: 'md-gen-btn md-gen-btn-quiet md-gen-back', title: format('generalBackToList'), onClick: returnToList }, `‹ ${format('generalBackToList')}`),
        h('div', { className: 'md-gen-chat-titlewrap' }, titleBlock),
        sessionId !== '' && !creating
          ? h('button', {
            type: 'button', className: 'md-gen-btn md-gen-btn-quiet md-gen-att-trigger',
            'aria-pressed': attachmentsOpen ? 'true' : 'false',
            title: format('generalAttachments'), onClick: () => setAttachmentsOpen(value => !value),
          }, format('generalAttachments'))
          : null,
        h(GeneralWorkspaceSelect, {
          compact: true,
          workspaces: props.workspaces,
          value: workspaceId,
          disabled: creating,
          onChange: id => {
            if (id !== '' && id !== workspaceId) chooseGeneralWorkspace(id)
          },
        }))

      const notice = (key, text) => text === ''
        ? null
        : h('div', { key, className: 'md-gen-notice is-error md-gen-chat-notice', role: 'alert' },
          h('span', { className: 'md-gen-notice-text' }, text))

      // No Session exists yet: creation is immediate but asynchronous.
      if (creating || (sessionId === '' && createError !== '')) {
        return h('div', { className: 'md-general md-general-chat md-chat-pane md-flux', 'data-general-page': 'chat' },
          header,
          h('div', { className: 'md-gen-chat-state', role: 'status' },
            sessionId === '' && createError !== ''
              ? h(React.Fragment, null,
                h('p', { role: 'alert' }, createError),
                h('button', {
                  type: 'button', className: 'md-gen-btn md-gen-btn-primary',
                  onClick: () => { setCreateError(''); setCreating(true); setCreateRevision(value => value + 1) },
                }, format('generalRetry')))
              : h('p', null, format('generalCreating'))))
      }

      const streamChildren = []
      if (loadingSession || (face === null && openFailure === '')) {
        streamChildren.push(h('li', { key: 'loading', className: 'md-flux-empty md-gen-empty' }, format('generalConnecting')))
      } else if (openFailure !== '') {
        streamChildren.push(h('li', { key: 'open-error', className: 'md-gen-empty' },
          h('div', { className: 'md-gen-chat-state' },
            h('p', { role: 'alert' }, format('generalOpenFailed', { message: openFailure })),
            h('button', { type: 'button', className: 'md-gen-btn', onClick: () => setReloadKey(value => value + 1) }, format('generalRetry')))))
      } else {
        if (view.hasMore) {
          streamChildren.push(h('li', { key: 'more', className: 'md-gen-more' },
            h('button', {
              type: 'button', className: 'md-gen-btn', disabled: loadingOlder,
              onClick: () => { void loadOlder() },
            }, loadingOlder ? format('generalLoadingOlder') : format('generalLoadOlder'))))
        }
        if (view.messages.length === 0 && pendingFirst === null) {
          streamChildren.push(h('li', { key: 'empty', className: 'md-flux-empty md-gen-empty' }, format('generalEmptyChat')))
        } else if (view.messages.length > 0) {
          let bubbleIndex = 0
          view.messages.forEach(message => {
            const user = message.role === 'user'
            const questionEntry = message.role === 'assistant' ? questionView.byKey.get(message.key) : undefined
            if (questionEntry !== undefined) {
              bubbleIndex += 1
              const code = `F / ${String(bubbleIndex).padStart(2, '0')}`
              const protocol = questionEntry.protocol
              if (protocol.kind === 'streaming') {
                streamChildren.push(h('li', {
                  key: message.key, className: 'md-flux-entry', 'data-role': 'assistant',
                  'data-general-key': message.key, 'data-general-question': protocol.target,
                }, h(ChatBubble, {
                  role: 'assistant', streaming: true,
                  text: format(protocol.target === 'document' ? 'generalQuestionGenerating'
                    : protocol.target === 'update' ? 'generalQuestionUpdating' : 'generalQuestionWorking'), code,
                })))
                return
              }
              if (protocol.kind === 'candidates') {
                const state = candidateStates[message.key]
                const resolved = questionView.resolved.get(message.key)
                  ?? (state !== undefined && state.status === 'collapsed'
                    ? { title: state.title, questions: state.prompts } : undefined)
                const candidateStatus = state?.status ?? (sendBusy || stoppable ? 'busy' : 'idle')
                streamChildren.push(h('li', {
                  key: message.key, className: 'md-flux-entry', 'data-role': 'assistant',
                  'data-general-key': message.key, 'data-general-question': 'candidates',
                }, h(ChatBubble, { role: 'assistant', code }, h(GeneralQuestionCandidates, {
                  messageKey: message.key, title: protocol.title, candidates: protocol.candidates,
                  documents: questionState.documents,
                  preferredDocumentId: openDocumentId,
                  ...(protocol.targetDocumentId === undefined ? {} : { targetDocumentId: protocol.targetDocumentId }),
                  resolved,
                  status: candidateStatus, error: state?.error ?? '',
                  onConfirm: (prompts, targetDocumentId) => { void confirmQuestionCandidates(message.key, prompts, targetDocumentId) },
                  onCancel: () => cancelQuestionCandidates(message.key),
                }))))
                return
              }
              if (protocol.kind === 'empty' || protocol.kind === 'invalid') {
                const state = candidateStates[message.key]
                if (state !== undefined && (state.status === 'ordinary' || state.status === 'cancelled')) {
                  streamChildren.push(h('li', {
                    key: message.key, className: 'md-flux-entry', 'data-role': 'assistant',
                    'data-general-key': message.key, 'data-general-question': 'failure',
                  }, h(ChatBubble, { role: 'assistant', code }, h('p', { className: 'md-gen-qc-title' },
                    format(state.status === 'ordinary' ? 'generalQuestionConverted' : 'generalQuestionCanceled')))))
                  return
                }
                if (protocol.kind === 'invalid' && protocol.target !== 'candidates') {
                  streamChildren.push(h('li', {
                    key: message.key, className: 'md-flux-entry', 'data-role': 'assistant',
                    'data-general-key': message.key, 'data-general-question': 'invalid-document',
                  }, h(ChatBubble, { role: 'assistant', code }, h('p', { className: 'md-gen-qc-error', role: 'alert' },
                    format('generalQuestionInvalidDetail', { message: protocol.error })))))
                  return
                }
                streamChildren.push(h('li', {
                  key: message.key, className: 'md-flux-entry', 'data-role': 'assistant',
                  'data-general-key': message.key, 'data-general-question': 'failure',
                }, h(ChatBubble, { role: 'assistant', code }, h(GeneralQuestionFailure, {
                  detail: protocol.kind === 'invalid' && protocol.target === 'candidates'
                    ? format('generalQuestionInvalidDetail', { message: protocol.error }) : '',
                  busy: sendBusy || stoppable,
                  manual: questionState.mode !== 'question-html',
                  onOrdinary: () => { void convertQuestionFailure(message.key, questionEntry.original) },
                  onRevise: () => reviseQuestionFailure(questionEntry.original),
                }))))
                return
              }
              if (protocol.kind === 'document' || protocol.kind === 'question-update') {
                streamChildren.push(h('li', {
                  key: message.key, className: 'md-flux-entry', 'data-role': 'assistant',
                  'data-general-key': message.key, 'data-general-question': 'document',
                }, h(ChatBubble, { role: 'assistant', code }, h(GeneralQuestionArtifact, {
                  state: documentStates[message.key] ?? { status: 'saving' },
                  onRetry: () => retryQuestionDocument(message.key),
                  onOpen: documentId => {
                    if (typeof documentId === 'string' && documentId !== '') {
                      setDocActionError('')
                      setClosedDocumentIds(previous => previous.filter(id => id !== documentId))
                      setActivePdfName('')
                      setOpenDocumentId(documentId)
                      setOpenDocumentQuestionId('')
                    }
                  },
                }))))
                return
              }
            }
            if (user) {
              const feedback = parseGeneralQuestionFeedback(message.text)
              if (feedback !== null) {
                bubbleIndex += 1
                streamChildren.push(h('li', {
                  key: message.key, className: 'md-flux-entry', 'data-role': 'user',
                  'data-general-key': message.key, 'data-general-feedback': 'true',
                }, h(ChatBubble, {
                  role: 'user', code: `YOU / ${String(bubbleIndex).padStart(2, '0')}`,
                }, h('div', { className: 'md-gen-feedback-sent' },
                  h('div', { className: 'md-gen-feedback-quote' }, `问题 HTML · ${feedback.documentTitle} · 问题 ${feedback.questionNumber}`),
                  h('div', { className: 'md-gen-feedback-text' }, feedback.text)))))
                return
              }
            }
            const pieces = user || message.streaming === true
              ? [message.text]
              : splitAssistantSegments(message.text)
            const hitIndex = highlightKey !== '' && message.key === highlightKey
              ? Math.max(0, pieces.findIndex(piece => typeof piece === 'string'
                && piece.toLocaleLowerCase().includes(highlightQuery.toLocaleLowerCase())))
              : -1
            const reasoning = message.role === 'assistant' && typeof reasoningByKey[message.key] === 'string'
              ? reasoningByKey[message.key]
              : ''
            pieces.forEach((piece, segmentIndex) => {
              bubbleIndex += 1
              const isHit = hitIndex >= 0 && segmentIndex === hitIndex
              const openReasoning = expandedReasoning[message.key] === true
              const thinking = reasoning !== '' && segmentIndex === 0
                ? h('div', { className: 'md-gen-thinking' },
                  h('button', {
                    type: 'button', className: 'md-gen-thinking-toggle',
                    'aria-expanded': openReasoning ? 'true' : 'false',
                    onClick: () => setExpandedReasoning(previous => ({ ...previous, [message.key]: previous[message.key] !== true })),
                  }, format('generalThinking')),
                  openReasoning ? h('pre', { className: 'md-gen-thinking-text' }, reasoning) : null)
                : null
              const manualSingle = questionState.mode !== 'question-html' && !user && message.streaming !== true
                && segmentIndex === pieces.length - 1
                ? h('div', { className: 'md-gen-manual-single' },
                  h('button', {
                    type: 'button', className: 'md-gen-manual-btn md-gen-manual-single-btn',
                    disabled: questionState.status !== 'ready' || sendBusy || stoppable || pendingFirst !== null,
                    title: format('generalQuestionManualSingleHint'),
                    onClick: () => { void sendManualOrganize('single', message.key) },
                  }, format('generalQuestionManualSingle')))
                : null
              streamChildren.push(h('li', {
                key: pieces.length > 1 ? `${message.key}:seg:${segmentIndex}` : message.key,
                className: isHit ? 'md-flux-entry md-gen-hit' : 'md-flux-entry',
                'data-role': message.role,
                'data-general-key': message.key,
                'data-general-hit': isHit ? 'true' : undefined,
              }, h(ChatBubble, {
                role: message.role,
                text: piece,
                streaming: message.streaming,
                katex,
                code: `${user ? 'YOU' : 'F'} / ${String(bubbleIndex).padStart(2, '0')}`,
              }), thinking, manualSingle))
            })
          })
        }
        if (pendingFirst !== null) {
          const choosing = pendingFirst.busy === true
          streamChildren.push(h('li', {
            key: 'pending-first-user', className: 'md-flux-entry', 'data-role': 'user',
          }, h(ChatBubble, { role: 'user', text: pendingFirst.text, code: 'YOU / NEW' })))
          streamChildren.push(h('li', {
            key: 'pending-first-choice', className: 'md-gen-first-choice md-flux-entry', 'data-role': 'question-mode',
          }, h('div', { className: 'md-gen-mode-card', role: 'group', 'aria-label': format('generalQuestionChoose') },
            h('p', { className: 'md-gen-mode-card-title' }, format('generalQuestionChoose')),
            h('div', { className: 'md-gen-mode-card-actions' },
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-btn-primary md-gen-mode-html',
                disabled: choosing || sendBusy || stoppable,
                onClick: () => { void chooseFirstMode('question-html') },
              }, choosing ? format('generalQuestionChoosing') : format('generalQuestionChooseHtml')),
              h('button', {
                type: 'button', className: 'md-gen-btn md-gen-mode-ordinary',
                disabled: choosing || sendBusy || stoppable,
                onClick: () => { void chooseFirstMode('ordinary') },
              }, format('generalQuestionChooseOrdinary'))))))
        }
      }

      const stream = h('div', { className: 'md-flux-log' },
        h('ol', { className: 'md-gen-stream', ref: streamRef, onScroll: onStreamScroll }, streamChildren))
      const composerDisabled = creating || sessionId === '' || openFailure !== ''
        || pendingFirst !== null
      const sendDisabled = stoppable
        ? stopping
        : draft.trim() === '' || sendBusy || creating || face === null || face === undefined || openFailure !== ''
          || pendingFirst !== null
      const statusLine = stoppable
        ? format('generalRunning')
        : sendBusy || awaiting
          ? format('generalConnecting')
          : ''
      const draftWarnings = generalDraftAttachmentWarnings(
        draftAttachments,
        modelCapabilities !== null && modelCapabilities.status === 'ready'
          ? modelCapabilities
          : { known: false, inputModalities: null })
      const draftAttachmentRow = draftAttachments.length === 0 && libraryQuotes.length === 0
        ? null
        : h(React.Fragment, null,
          h('p', { className: 'md-gen-draft-warning', role: 'status' }, format('generalAttachmentsNotReadable')),
          draftWarnings.imageWarning
            ? h('p', {
              className: 'md-gen-draft-warning md-gen-draft-capability-warning', role: 'status',
              'data-general-warning': 'image',
            }, format('generalAttachmentModelImageWarning'))
            : null,
          draftWarnings.binaryNames.length > 0
            ? h('p', {
              className: 'md-gen-draft-warning md-gen-draft-capability-warning', role: 'status',
              'data-general-warning': 'binary',
            }, format('generalAttachmentBinaryWarning'))
            : null,
          h('div', { className: 'md-gen-draft-attachments', role: 'list', 'aria-label': format('generalAttachments') },
            draftAttachments.map(item => {
              const info = h(React.Fragment, null,
                item.url !== '' && typeof item.file.type === 'string' && item.file.type.startsWith('image/')
                  ? h('img', { className: 'md-gen-att-thumb', src: item.url, alt: '' })
                  : null,
                h('span', { className: 'md-gen-draft-text' },
                  h('span', { className: 'md-gen-draft-name', title: item.name }, item.name),
                  h('span', { className: 'md-gen-draft-size' }, generalAttachmentSize(item.size))))
              return h('span', { key: item.id, className: 'md-gen-draft-file', role: 'listitem' },
                item.url !== ''
                  ? h('a', {
                    className: 'md-gen-draft-open', href: item.url,
                    target: '_blank', rel: 'noopener noreferrer',
                    title: format('generalAttachmentOpen'), 'aria-label': format('generalAttachmentOpen'),
                  }, info)
                  : info,
                h('button', {
                  type: 'button', className: 'md-gen-draft-remove',
                  disabled: attachmentDisabled,
                  title: format('generalComposerRemoveAttachment'),
                  'aria-label': format('generalComposerRemoveAttachment'),
                  onClick: () => { removeDraftFile(item.id) },
                }, '×'))})),
          libraryQuotes.length === 0
            ? null
            : h('div', {
              className: 'md-gen-draft-attachments md-gen-library-quotes', role: 'list',
              'aria-label': format('generalAttachmentQuotes'),
            }, libraryQuotes.map(quote => h('span', {
              key: `quote:${quote.name}`, className: 'md-gen-draft-file md-gen-draft-quote', role: 'listitem',
            },
              h('span', { className: 'md-gen-draft-name', title: quote.name }, quote.name),
              h('button', {
                type: 'button', className: 'md-gen-draft-remove',
                disabled: attachmentDisabled,
                title: format('generalAttachmentQuoteRemove'), 'aria-label': format('generalAttachmentQuoteRemove'),
                onClick: () => {
                  if (!attachmentDisabled) setLibraryQuotes(previous => previous.filter(item => item.name !== quote.name))
                },
              }, '×')))))
      const questionModeDisabled = creating || sessionId === '' || openFailure !== ''
        || sendBusy || stoppable || pendingFirst !== null || questionState.status === 'loading'
      const manualAllReady = questionState.mode !== 'question-html' && questionState.status === 'ready'
        && generalQuestionManualTranscript(view.messages).trim() !== ''
      const questionModeControls = h('div', {
        className: 'md-gen-question-mode', role: 'group', 'aria-label': format('generalQuestionModeLabel'),
      },
        h('span', { className: 'md-gen-question-mode-label' }, format('generalQuestionModeLabel')),
        h('button', {
          type: 'button', className: questionState.mode !== 'question-html'
            ? 'md-gen-question-mode-btn is-on' : 'md-gen-question-mode-btn',
          'aria-pressed': questionState.mode !== 'question-html' ? 'true' : 'false',
          disabled: questionModeDisabled,
          title: format('generalQuestionOrdinaryHint'),
          onClick: () => { if (questionState.mode === 'question-html') void changeQuestionMode('ordinary') },
        }, format('generalQuestionModeOrdinary')),
        h('button', {
          type: 'button', className: questionState.mode === 'question-html'
            ? 'md-gen-question-mode-btn is-on' : 'md-gen-question-mode-btn',
          'aria-pressed': questionState.mode === 'question-html' ? 'true' : 'false',
          disabled: questionModeDisabled,
          title: format('generalQuestionHtmlHint'),
          onClick: () => { if (questionState.mode !== 'question-html') void changeQuestionMode('question-html') },
        }, format('generalQuestionModeHtml')),
        manualAllReady
          ? h('button', {
            type: 'button', className: 'md-gen-manual-btn md-gen-manual-all-btn',
            disabled: questionModeDisabled,
            title: format('generalQuestionManualAllHint'),
            onClick: () => { void sendManualOrganize('all') },
          }, format('generalQuestionManualAll'))
          : null)
      const changeModelSelection = async selection => {
        const directory = modelDirectoryRef.current
        if (directory === null || typeof directory.select !== 'function') return
        if (modelState !== null && modelState.pending !== null && modelState.pending !== undefined) return
        setModelError('')
        try {
          const result = await directory.select(selection)
          if (result === null || result === undefined || result.ok !== true) {
            setModelError(format('generalModelSwitchFailed', {
              message: errorMessageOf(result !== null && result !== undefined ? (result.error ?? result) : 'no model selection result'),
            }))
          }
        } catch (reason) {
          setModelError(format('generalModelSwitchFailed', { message: errorMessageOf(reason) }))
        }
      }
      const retryModelDirectory = async () => {
        const directory = modelDirectoryRef.current
        if (directory === null || typeof directory.load !== 'function') return
        setModelError('')
        try {
          setModelState(await directory.load())
        } catch (reason) {
          setModelError(format('generalModelSwitchFailed', { message: errorMessageOf(reason) }))
        }
      }
      const modelOptions = []
      for (const group of modelState === null || !Array.isArray(modelState.groups) ? [] : modelState.groups) {
        if (group === null || typeof group !== 'object' || !Array.isArray(group.models)) continue
        for (const model of group.models) {
          if (model === null || typeof model !== 'object' || typeof model.id !== 'string') continue
          modelOptions.push({
            value: `${group.id}|${model.id}`,
            label: `${typeof group.name === 'string' && group.name !== '' ? group.name : group.id} / ${typeof model.name === 'string' && model.name !== '' ? model.name : model.id}`,
            provider: group.id, model,
          })
        }
      }
      const currentModel = modelState !== null && modelState.current !== null && typeof modelState.current === 'object'
        ? modelState.current
        : null
      const currentModelValue = currentModel === null ? '' : `${currentModel.provider}|${currentModel.model}`
      const currentModelChoice = modelOptions.find(option => option.value === currentModelValue) ?? null
      if (currentModel !== null && currentModelChoice === null) {
        modelOptions.push({
          value: currentModelValue,
          label: `${currentModel.provider} / ${currentModel.model}`,
          provider: currentModel.provider, model: null,
        })
      }
      const reasoningInfo = currentModelChoice !== null && currentModelChoice.model !== null
        && currentModelChoice.model.reasoning !== null && typeof currentModelChoice.model.reasoning === 'object'
        ? currentModelChoice.model.reasoning
        : null
      const effortOptions = reasoningInfo !== null && Array.isArray(reasoningInfo.efforts) ? reasoningInfo.efforts : []
      const defaultEffort = reasoningInfo !== null && typeof reasoningInfo.defaultEffort === 'string' ? reasoningInfo.defaultEffort : ''
      const currentEffort = currentModel !== null && typeof currentModel.reasoningEffort === 'string'
        ? currentModel.reasoningEffort
        : defaultEffort
      const modelBusy = modelState !== null && (modelState.status === 'selecting' || (modelState.pending !== null && modelState.pending !== undefined))
      const modelNotice = modelError !== '' ? modelError
        : modelState !== null && typeof modelState.error === 'string' && modelState.error !== '' ? modelState.error : ''
      const webStatusText = webState === null ? ''
        : webState.status === 'loading' ? format('generalWebChecking')
          : webState.status === 'ready' && (webState.search === true || webState.fetch === true)
            ? format('generalWebAvailable')
            : webState.status === 'ready' && (webState.search === false || webState.fetch === false)
              ? format('generalWebUnavailable')
              : format('generalWebUnknown')
      const modelControls = modelState === null ? null : h('div', { className: 'md-gen-model-row' },
        h('label', { className: 'md-gen-model-field' },
          h('span', { className: 'md-gen-model-label' }, format('generalModelLabel')),
          h('select', {
            className: 'md-gen-model-select md-gen-model-pick',
            value: currentModelValue,
            disabled: modelBusy || modelOptions.length === 0,
            'aria-label': format('generalModelLabel'),
            onChange: event => {
              const chosen = modelOptions.find(option => option.value === event.target.value)
              if (chosen === undefined || chosen.value === currentModelValue) return
              void changeModelSelection({ provider: chosen.provider, model: chosen.value.slice(chosen.provider.length + 1) })
            },
          }, modelOptions.map(option => h('option', { key: option.value, value: option.value }, option.label)))),
        currentModel !== null && effortOptions.length > 0
          ? h('label', { className: 'md-gen-model-field' },
            h('span', { className: 'md-gen-model-label' }, format('generalReasoningLabel')),
            h('select', {
              className: 'md-gen-model-select md-gen-effort-select',
              value: currentEffort,
              disabled: modelBusy,
              'aria-label': format('generalReasoningLabel'),
              onChange: event => {
                if (currentModel === null) return
                const selection = { provider: currentModel.provider, model: currentModel.model }
                if (event.target.value !== '') selection.reasoningEffort = event.target.value
                void changeModelSelection(selection)
              },
            }, [
              ...(defaultEffort === '' ? [h('option', { key: 'default', value: '' }, format('generalModelDefaultEffort'))] : []),
              ...effortOptions.map(effort => h('option', { key: effort.id, value: effort.id }, typeof effort.name === 'string' && effort.name !== '' ? effort.name : effort.id)),
              ...(currentEffort !== '' && !effortOptions.some(effort => effort.id === currentEffort)
                ? [h('option', { key: `retained:${currentEffort}`, value: currentEffort }, currentEffort)] : []),
            ])) : null,
        webStatusText === ''
          ? null
          : h('span', {
            className: 'md-gen-web-status', role: 'status', title: format('generalWebHint'),
          }, `${format('generalWebLabel')}: ${webStatusText}`),
        h('button', {
          type: 'button',
          className: includeLibraryOverview
            ? 'md-gen-library-toggle is-on' : 'md-gen-library-toggle',
          'aria-pressed': includeLibraryOverview ? 'true' : 'false',
          title: format('generalLibraryToggleHint'),
          onClick: () => setIncludeLibraryOverview(value => !value),
        }, `${format('generalLibraryToggle')}: ${includeLibraryOverview
          ? format('generalLibraryToggleOn') : format('generalLibraryToggleOff')}`),
        modelNotice !== ''
          ? h('span', { className: 'md-gen-model-error', role: 'alert' },
            modelNotice,
            modelDirectoryRef.current !== null
              ? h('button', {
                type: 'button', className: 'md-gen-btn md-gen-btn-quiet md-gen-model-retry',
                onClick: () => { void retryModelDirectory() },
              }, format('generalRetry'))
              : null)
          : modelBusy
            ? h('span', { className: 'md-gen-model-status', role: 'status' }, format('generalModelSelecting'))
            : modelOptions.length === 0 ? h('span', { className: 'md-gen-model-status', role: 'status' }, format('generalModelLoading')) : null)
      const composer = h('div', { className: 'md-flux-composer' },
        h('div', { className: 'md-flux-composer-inner' },
          dictation.row,
          modelControls,
          draftAttachmentRow,
          questionModeControls,
          h('div', {
            className: 'md-flux-box',
            onDragEnter: onComposerDragEnter,
            onDragOver: onComposerDragOver,
            onDragLeave: onComposerDragLeave,
            onDrop: onComposerDrop,
          },
            h('input', {
              type: 'file', multiple: true, ref: composerFileRef, style: { display: 'none' },
              disabled: attachmentDisabled,
              onChange: event => {
                const files = Array.from(event.target.files ?? [])
                event.target.value = ''
                addDraftFiles(files)
              },
            }),
            h('textarea', {
              className: 'md-settings-input md-flux-input',
              ref: inputRef,
              value: draft,
              rows: 2,
              placeholder: format('generalInputPlaceholder'),
              'aria-label': format('generalInputPlaceholder'),
              disabled: composerDisabled,
              onChange: event => setDraft(event.target.value),
              onPaste: event => {
                const files = clipboardFilesOf(event)
                if (files.length === 0 || attachmentDisabled) return
                event.preventDefault()
                addDraftFiles(files)
              },
              onKeyDown: event => {
                if (event.key !== 'Enter' || event.shiftKey === true) return
                const native = event.nativeEvent
                if (native !== null && native !== undefined && native.isComposing === true) return
                event.preventDefault()
                if (!stoppable) void sendDraft()
              },
            }),
            openFailure === '' && face !== null && face !== undefined ? dictation.trigger : null,
            h('button', {
              type: 'button', className: 'md-gen-attach-add',
              disabled: attachmentDisabled,
              title: format('generalComposerAddAttachment'),
              'aria-label': format('generalComposerAddAttachment'),
              onClick: () => { if (composerFileRef.current !== null) composerFileRef.current.click() },
            }, '＋'),
            h('button', {
              type: 'button',
              className: stoppable ? 'md-flux-send md-gen-send md-gen-send-stop' : 'md-flux-send md-gen-send',
              disabled: sendDisabled,
              title: stoppable ? format('generalStop') : format('generalSend'),
              'aria-label': stoppable ? format('generalStop') : format('generalSend'),
              onClick: () => { if (stoppable) void stopRun(); else void sendDraft() },
            }, stoppable ? (stopping ? format('generalStopping') : format('generalStop')) : format('generalSend'))),
          statusLine === '' ? null : h('p', { className: 'md-gen-composer-note', role: 'status' }, statusLine),
          h(ChatStatusBar, {
            data: chatStatus,
            running,
            labels: {
              steps: format('chatStatusSteps'),
              counts: format('chatStatusCounts'),
              tokens: format('chatStatusTokens'),
              cache: format('chatStatusCache'),
              context: format('chatStatusContext'),
            },
          })))

      const openDocument = openDocumentId === ''
        ? null
        : questionState.documents.find(document => document.id === openDocumentId) ?? null
      const activePdf = activePdfName !== '' && openPdfTabs.includes(activePdfName) ? activePdfName : ''
      const visibleDocuments = questionState.documents.filter(document => !closedDocumentIds.includes(document.id))
      const documentTabs = visibleDocuments.length === 0 && openPdfTabs.length === 0
        ? null
        : h('div', { className: 'md-gen-doctabs', role: 'tablist', 'aria-label': format('generalDocumentsLabel') },
          h('button', {
            type: 'button', role: 'tab', className: openDocument === null && activePdf === '' ? 'md-gen-doctab is-on' : 'md-gen-doctab',
            'aria-selected': openDocument === null && activePdf === '' ? 'true' : 'false',
            onClick: () => { setDocActionError(''); setActivePdfName(''); setOpenDocumentId(''); setOpenDocumentQuestionId('') },
          }, format('generalDocumentsChat')),
          visibleDocuments.map(document => {
            const selected = activePdf === '' && openDocument !== null && openDocument.id === document.id
            return h('span', {
              key: document.id, role: 'presentation',
              className: selected ? 'md-gen-doctab-group is-on' : 'md-gen-doctab-group',
            },
              h('button', {
                type: 'button', role: 'tab',
                className: selected ? 'md-gen-doctab is-on' : 'md-gen-doctab',
                'aria-selected': selected ? 'true' : 'false',
                title: document.title,
                onClick: () => { setDocActionError(''); setActivePdfName(''); setOpenDocumentId(document.id); setOpenDocumentQuestionId('') },
              }, document.title),
              h('button', {
                type: 'button', className: 'md-gen-doctab-remove',
                title: format('generalDocumentCloseTab'), 'aria-label': format('generalDocumentCloseTab'),
                onClick: event => {
                  if (typeof event.stopPropagation === 'function') event.stopPropagation()
                  setDocActionError('')
                  setClosedDocumentIds(previous => previous.includes(document.id) ? previous : [...previous, document.id])
                  if (openDocumentId === document.id) {
                    setOpenDocumentId('')
                    setOpenDocumentQuestionId('')
                  }
                },
              }, '×'))
          }),
          openPdfTabs.map(name => h('button', {
            key: `pdf:${name}`, type: 'button', role: 'tab',
            className: activePdf === name ? 'md-gen-doctab is-on' : 'md-gen-doctab',
            'aria-selected': activePdf === name ? 'true' : 'false',
            'data-general-pdf-tab': name,
            title: format('generalPdfTabTitle', { name }),
            onClick: () => {
              setDocActionError('')
              setOpenDocumentId('')
              setOpenDocumentQuestionId('')
              setActivePdfName(name)
            },
          }, format('generalPdfTab', { name }))))
      const documentView = openDocument === null
        ? null
        : h(GeneralDocumentView, {
          key: openDocument.id, document: openDocument,
          htmlUrl: `/pdfdesk/general/documents/html?session=${encodeURIComponent(sessionId)}&document=${encodeURIComponent(openDocument.id)}&v=${openDocument.updatedAt}`,
          questionId: openDocumentQuestionId,
          busy: docAction, error: docActionError,
          onRename: renameOpenQuestionDocument,
          onRemove: removeOpenQuestionDocument,
        })
      const openPdfAttachment = name => {
        if (typeof name !== 'string' || name === '') return
        setDocActionError('')
        setOpenPdfTabs(previous => previous.includes(name) ? previous : [...previous, name])
        setActivePdfName(name)
        setOpenDocumentId('')
        setOpenDocumentQuestionId('')
        setAttachmentsOpen(false)
      }

      return h('div', { className: 'md-general md-general-chat md-chat-pane md-flux', 'data-general-page': 'chat' },
        header,
        attachmentsOpen && sessionId !== '' && !creating
          ? h(GeneralAttachmentsPanel, {
            key: sessionId, sessionId, revision: attachmentRevision,
            quotedNames: libraryQuotes.map(quote => quote.name),
            quotingName,
            onQuoteText: item => { void quoteLibraryText(item) },
            onOpenPdf: item => openPdfAttachment(item.name),
            onRemoved: name => {
              setOpenPdfTabs(previous => previous.filter(item => item !== name))
              setActivePdfName(previous => previous === name ? '' : previous)
            },
            onClose: () => setAttachmentsOpen(false),
          })
          : null,
        notice('rename-error', renameError),
        notice('attachment-error', attachmentError),
        notice('question-mode-error', questionModeError),
        notice('send-error', shownSendError),
        notice('stop-error', shownStopError),
        notice('agent-error', agentError),
        notice('older-error', olderError),
        documentTabs,
        openDocument === null ? notice('doc-action-error', docActionError) : null,
        activePdf !== ''
          ? h(GeneralAttachmentPdfViewer, { key: `${sessionId}:${activePdf}`, sessionId, name: activePdf })
          : documentView === null
            ? h(React.Fragment, null, h('div', { className: 'md-gen-chat-main' }, stream), composer)
            : documentView)
    }

    /**
     * The general-conversation page mounted inside the plugin root while its
     * navigation is open. It sits above the shelf/reader so closing it reveals
     * the previous page intact.
     * @param {object} props - the workbench pane props plus resolved general navigation.
     * @returns {import('react').ReactElement} list or chat.
     */
    function GeneralPane(props) {
      const general = props.general
      const workspaces = Array.isArray(props.workspaces) ? props.workspaces : []
      const registry = useGeneralRegistry()
      const sessionList = useSessionList()
      const archivedIds = useArchivedIds()
      const pinnedIds = usePinnedIds()
      // A missing entry can mean the async Workspace list is still loading or
      // temporarily unavailable. Degrade this render to the picker only: keep
      // general.workspaceId and the remembered localStorage value so the same
      // selection returns when the list does.
      const workspace = findGeneralWorkspace(workspaces, general.workspaceId)
      const workspaceId = workspace === null ? '' : String(workspace.id)
      const workspaceCwd = workspace !== null && typeof workspace.path === 'string' ? workspace.path : ''

      if (general.view === 'list') {
        return h(GeneralList, {
          workspaces,
          workspaceId,
          registry,
          sessionList,
          archivedIds,
          pinnedIds,
          onRegistryRemember: registry.remember,
          onWorkspaceChange: chooseGeneralWorkspace,
          onNew: () => { if (workspaceId !== '') startGeneralNew() },
          onBack: closeGeneral,
          onOpen: (sessionId, options) => openGeneralChat(sessionId, options),
        })
      }
      return h(GeneralChat, {
        key: general.sessionId === '' ? `new:${general.newToken}` : general.sessionId,
        general,
        sessionId: general.sessionId,
        workspaceId,
        workspaceCwd,
        workspaces,
        sessionList,
        highlightQuery: general.highlightQuery,
        registryEntries: registry.entries,
        registryStatus: registry.status,
        onRegistryRemember: registry.remember,
      })
    }

export { GeneralPane, GeneralChat, GeneralList, GeneralWorkspaceSelect }
