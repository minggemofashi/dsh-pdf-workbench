/**
 * The session dialogs: the chapter's session list and its group menu, the
 * picker a reader opens to continue a session, the digest, and the bookmark /
 * print dialogs the reader toolbar raises.
 * @module dsh-pdf-workbench/client/features/sessions/dialogs
 */

import React from 'react'
import { ChapterBlanks } from '../blanks/blanks.js'
import { ChapterQuestions } from '../questions/questions.js'
import { readSessionTier } from './state.js'
import { errorText, request } from '../../shared/api.js'
import { formatTime } from '../../shared/format.js'
import { KitButton, KitInput, KitModal, NoticeBar } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { CHAT_SLOTS, SESSION_TIERS } from '../../shared/session-modes.js'

    /**
     * One chapter's bookmarks: add the page on screen, jump to one, delete one.
     * A scanned chapter has no outline of its own, so this flat, named list is
     * the outline; the Host keeps it beside the library.
     * @param {{ page: number, items: object[], onSave: Function, onJump: Function, onClose: Function }} props - the page, the list and the handlers.
     * @returns {import('react').ReactElement} the dialog.
     */
    function BookmarkDialog(props) {
      const [items, setItems] = useState(Array.isArray(props.items) ? props.items : [])
      const [title, setTitle] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const page = Number(props.page) > 0 ? Math.round(Number(props.page)) : 1
      const persist = async list => {
        setBusy(true)
        setError('')
        try {
          const saved = await props.onSave(list)
          setItems(Array.isArray(saved) ? saved : list)
          return true
        } catch (cause) {
          setError(String(cause !== null && cause !== undefined && cause.message !== undefined ? cause.message : cause))
          return false
        } finally {
          setBusy(false)
        }
      }
      const add = async () => {
        const text = title.trim() === '' ? format('bookmarkDefaultTitle', { page }) : title.trim()
        const entry = {
          id: `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          title: text.slice(0, 100),
          page,
          createdAt: Date.now(),
        }
        if (await persist([...items, entry])) setTitle('')
      }
      return h(KitModal, {
        title: format('bookmarksTitle'),
        onClose: props.onClose,
        children: h('div', { className: 'md-picker' },
          h('div', { className: 'md-picker-sub' }, format('bookmarksHint')),
          h('div', { className: 'md-settings-row' },
            h(KitInput, {
              className: 'md-settings-input',
              value: title,
              placeholder: format('bookmarkDefaultTitle', { page }),
              'aria-label': format('bookmarkTitleLabel'),
              onChange: value => setTitle(value),
              onKeyDown: event => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                void add()
              },
            }),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: busy,
              onClick: () => { void add() },
            }, format('bookmarkAdd', { page }))),
          error === ''
            ? null
            : h('p', { className: 'md-settings-note' }, `${format('bookmarkSaveFailed')}${error}`),
          items.length === 0
            ? h('div', { className: 'md-picker-empty' }, format('bookmarksEmpty'))
            : h('ul', { className: 'md-picker-list' }, items.map(item => h('li', { key: item.id },
              h('div', { className: 'md-settings-row' },
                h(KitButton, {
                  type: 'button',
                  className: 'md-picker-row',
                  disabled: busy,
                  onClick: () => props.onJump(item.page),
                },
                  h('span', { className: 'md-picker-name' }, item.title),
                  h('span', { className: 'md-picker-time' }, format('bookmarkPage', { page: item.page }))),
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  'aria-label': format('bookmarkDelete'),
                  title: format('bookmarkDelete'),
                  disabled: busy,
                  onClick: () => { void persist(items.filter(entry => entry.id !== item.id)) },
                }, '×')))))),
        footer: [h(KitButton, { key: 'close', variant: 'ghost', onClick: props.onClose }, format('previewClose'))],
      })
    }

    /**
     * One session group's single button and its popover menu. The Q&A group
     * chooses an answer tier; the other groups keep New / Start new / Import.
     * Hover opens after a short delay, leaving closes after a longer one, and
     * click (touch or keyboard) opens immediately.
     * @param {{ chapter: object, mode: string, artifact?: string, busy: boolean, available: boolean, creating: boolean, onNewSession: Function, onImport: Function }} props - the group and its handlers; `artifact` scopes the menu to one product (an imported conversation cannot be placed under a product).
     * @returns {import('react').ReactElement} the button and menu.
     */
    function SessionGroupMenu(props) {
      const [open, setOpen] = useState(false)
      const [pos, setPos] = useState({ left: 8, top: 8 })
      const wrapRef = useRef(null)
      const openTimer = useRef(null)
      const closeTimer = useRef(null)
      const disabled = props.busy || !props.available
      const artifact = typeof props.artifact === 'string' ? props.artifact : ''
      const modeLabel = format(`mode.${props.mode}`)
      const clearTimers = () => {
        if (openTimer.current !== null) window.clearTimeout(openTimer.current)
        if (closeTimer.current !== null) window.clearTimeout(closeTimer.current)
        openTimer.current = null
        closeTimer.current = null
      }
      // Importing a conversation into a product scope is not supported: the
      // imported title carries no product, so it would immediately look like a
      // chapter conversation. Product menus therefore offer New / Start new only.
      const importAllowed = artifact === '' && typeof props.onImport === 'function'
      const place = () => {
        const node = wrapRef.current
        if (node === null) return
        const rect = node.getBoundingClientRect()
        const width = 236
        // Two rows always (continue / start new), three tier rows for Q&A, and
        // the import pair only when the caller offers it.
        const rowCount = props.mode === 'qa' ? 5 : 2
        const height = 12 + rowCount * 45 + (props.mode === 'qa' ? 9 : 0)
          + (importAllowed ? 54 : 0)
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
        const below = rect.bottom + 4
        const top = below + height > window.innerHeight - 8
          ? Math.max(8, rect.top - height - 4)
          : below
        setPos({ left, top })
      }
      const showNow = () => {
        if (disabled) return
        clearTimers()
        place()
        setOpen(true)
      }
      const showSoon = () => {
        if (disabled) return
        clearTimers()
        openTimer.current = window.setTimeout(showNow, 120)
      }
      const hideSoon = () => {
        clearTimers()
        closeTimer.current = window.setTimeout(() => setOpen(false), 200)
      }
      const closeNow = () => {
        clearTimers()
        setOpen(false)
      }
      useEffect(() => () => clearTimers(), [])
      useEffect(() => {
        if (!open) return undefined
        const onDown = event => {
          if (wrapRef.current !== null && !wrapRef.current.contains(event.target)) closeNow()
        }
        const onKey = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          closeNow()
        }
        document.addEventListener('mousedown', onDown, true)
        document.addEventListener('keydown', onKey, true)
        return () => {
          document.removeEventListener('mousedown', onDown, true)
          document.removeEventListener('keydown', onKey, true)
        }
      }, [open])
      const importRows = importAllowed
        ? [
          { id: 'sep', separator: true },
          { id: 'import', label: format('importSessions'), run: () => props.onImport(props.chapter, props.mode) },
        ]
        : []
      // Every New button opens this one layer: continue the chapter's
      // conversation, start a fresh one, or (Q&A) pick the answer tier. The tier
      // rows always start a new session, because the tier is part of a seed.
      const rows = [
        {
          id: 'continue',
          label: format('sessionContinue'),
          hint: format('sessionContinueHint'),
          run: () => props.onNewSession(props.chapter, props.mode, artifact === '' ? {} : { artifact }),
        },
        {
          id: 'fresh',
          label: format('sessionStartNew'),
          hint: format('sessionStartNewHint'),
          run: () => props.onNewSession(props.chapter, props.mode, artifact === '' ? { forceNew: true } : { artifact, forceNew: true }),
        },
        ...(props.mode === 'qa'
          ? [
            { id: 'sep-tier', separator: true },
            ...SESSION_TIERS.map(tier => ({
              id: tier,
              label: `${format('sessionSwitchTier')} · ${format(`tier.${tier}`)}`,
              hint: format(`tierHint.${tier}`),
              run: () => props.onNewSession(props.chapter, props.mode, artifact === ''
                ? { tier, forceNew: true }
                : { artifact, tier, forceNew: true }),
            })),
          ]
          : []),
        ...importRows,
      ]
      const run = row => {
        closeNow()
        row.run()
      }
      return h('div', {
        className: 'md-session-menu-wrap',
        ref: wrapRef,
        onMouseEnter: showSoon,
        onMouseLeave: hideSoon,
      },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-session-new',
          disabled,
          'aria-haspopup': 'menu',
          'aria-expanded': open ? 'true' : 'false',
          title: format('sessionMenuHint', { mode: modeLabel }),
          onClick: () => {
            if (open) closeNow()
            else showNow()
          },
          onKeyDown: event => {
            if (event.key !== 'ArrowDown' && event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            showNow()
          },
        }, props.creating ? format('creating') : `＋ ${modeLabel}`),
        open
          ? h('div', {
            className: 'md-session-menu',
            role: 'menu',
            style: { left: `${pos.left}px`, top: `${pos.top}px` },
            onMouseEnter: clearTimers,
            onMouseLeave: hideSoon,
          }, rows.map(row => row.separator
            ? h('div', { key: row.id, className: 'md-session-menu-sep', role: 'separator' })
            : h('button', {
              key: row.id,
              type: 'button',
              className: 'md-session-menu-row',
              role: 'menuitem',
              onClick: () => run(row),
            },
              h('span', { className: 'md-session-menu-label' }, row.label),
              row.hint === undefined ? null : h('span', { className: 'md-session-menu-hint' }, row.hint)
            )))
          : null
      )
    }

    function ChapterSessions(props) {
      const busy = props.creatingMode !== ''
      // Only the three chat slots get a group here: 提取 / 导读 no longer start
      // new conversations, and their old records stay readable in the native
      // session list. An older caller may still pass `ALL_MODES`, so the list
      // is intersected instead of trusted.
      const requested = Array.isArray(props.modes) ? props.modes : CHAT_SLOTS
      const modes = requested.filter(mode => CHAT_SLOTS.includes(mode))
      const renaming = props.renaming
      const row = (item, mode) => {
        const label = item.title === '' ? item.displayTitle : item.title
        const tier = mode === 'qa' ? readSessionTier(item.id) : ''
        const editing = renaming !== null && renaming.sessionId === item.id
        const title = [
          label,
          item.pending ? format('pendingHint') : '',
          item.viaLink ? format('linkedHint') : '',
          item.bookTitle,
          item.chapterTitle,
        ].filter(Boolean).join(' · ')
        return h('li', { key: item.id, className: 'md-session-row', 'data-via-link': item.viaLink ? 'true' : undefined },
          editing
            ? h('div', { className: 'md-session-edit' },
              h(KitInput, {
                className: 'md-session-input',
                value: renaming.value,
                'aria-label': format('rename'),
                title: format('renameHint'),
                autoFocus: true,
                onChange: value => props.onRenameInput(value),
                onKeyDown: event => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    props.onCommitRename()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    props.onCancelRename()
                  }
                },
              }),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small', disabled: renaming.saving,
                onClick: props.onCommitRename,
              }, format('renameSave')),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-btn-ghost', disabled: renaming.saving,
                onClick: props.onCancelRename,
              }, format('renameCancel')),
              renaming.error === '' ? null : h('span', { className: 'md-session-edit-error', role: 'alert' }, renaming.error)
            )
            : h(KitButton, {
              type: 'button',
              className: 'md-session',
              title,
              'aria-label': label,
              onClick: () => props.onOpenSession(item.id),
            },
              h('span', { className: 'md-session-name' }, label),
              tier === ''
                ? null
                : h('span', { className: 'md-session-tier', title: format('tierBadgeHint') }, format(`tier.${tier}`)),
              item.viaLink
                ? h('span', {
                  className: 'md-session-link',
                  role: 'img',
                  title: format('linkedHint'),
                  'aria-label': format('linkedHint'),
                }, '↪')
                : null,
              item.running ? h('span', { className: 'md-session-dot', role: 'img', 'aria-label': format('running'), title: format('running') }) : null,
              h('span', { className: 'md-session-time', 'aria-hidden': true }, formatTime(item.updatedAt))
            ),
          editing ? null : h('span', { className: 'md-session-actions' },
            item.pending
              ? null
              : h(KitButton, {
                type: 'button', className: 'md-icon-btn', title: format('rename'),
                'aria-label': `${format('rename')}：${label}`,
                onClick: () => props.onStartRename(props.chapter, item),
              }, '✎'),
            item.pending
              ? null
              : h(KitButton, {
                type: 'button', className: 'md-icon-btn md-icon-btn-text', title: `${format('archiveSession')}（不删除，可在 DSH 归档里恢复）`,
                'aria-label': `${format('archiveSession')}：${label}`,
                onClick: () => {
                  if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                    && !window.confirm(format('archiveConfirm'))) return
                  props.onArchiveSession(item.id)
                },
              }, format('archiveSession')),
            item.viaLink
              ? h(KitButton, {
                type: 'button', className: 'md-icon-btn', title: format('unlink'),
                'aria-label': `${format('unlink')}：${label}`,
                onClick: () => props.onUnlink(item),
              }, '×')
              : null
          )
        )
      }
      return h('div', { className: 'md-sessions', 'aria-busy': busy ? 'true' : undefined },
        h('div', { className: 'md-sessions-head' },
          h('span', { className: 'md-sessions-title' }, format('sessionsTitle')),
          props.loaded
            ? null
            : h('span', { className: 'md-session-state' }, format(props.available ? 'sessionLoading' : 'sessionUnavailable')),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
            onClick: props.onToggle,
          }, props.open === false ? format('artifactsExpand') : format('artifactsCollapse')),
          props.loaded && props.available
            ? h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost md-session-digest',
              title: format('digestHint'),
              'aria-label': format('digestOf'),
              onClick: () => props.onDigest(props.chapter),
            }, format('digest'))
            : null
        ),
        props.error === '' ? null : h(NoticeBar, { className: 'md-alert md-alert-inline', role: 'alert', resetKey: props.error },
          h('span', { className: 'md-alert-text' }, props.error),
          props.errorSession === null ? null : h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small', disabled: busy,
            onClick: props.onRetryRename,
          }, format('retryRename'))
        ),
        modes.length === 0
          ? h('p', { className: 'md-session-state' }, format('sessionsNoModes'))
          : modes.map(mode => {
          const items = props.groups !== undefined && Array.isArray(props.groups[mode]) ? props.groups[mode] : []
          return h('div', { key: mode, className: 'md-session-group' },
            h('div', { className: 'md-session-group-head' },
              h('span', { className: 'md-session-mode' }, format(`mode.${mode}`)),
              h(SessionGroupMenu, {
                chapter: props.chapter,
                mode,
                busy,
                available: props.available,
                creating: props.creatingMode === mode,
                onNewSession: props.onNewSession,
                onImport: props.onImport,
              })
            ),
            items.length === 0 ? null : h('ul', { className: 'md-session-list' }, items.map(item => row(item, mode)))
          )
        }),
        // Question marks sit beside the conversations: same row shape, but a
        // click only jumps the PDF there (no New, no Import, no session).
        h('div', { key: 'questions', className: 'md-session-group' },
          h('div', { className: 'md-session-group-head' },
            h('span', { className: 'md-session-mode' }, format('questionsTitle'))
          ),
          h(ChapterQuestions, {
            bookId: props.bookId,
            code: props.chapter.code,
            onOpen: question => props.onOpenQuestion(question),
          })
        ),
        // A blank sheet is a writing surface, not a conversation: it gets its own
        // group so the three session groups stay about asking.
        h(ChapterBlanks, {
          key: 'blanks',
          bookId: props.bookId,
          code: props.chapter.code,
        })
      )
    }

    /**
     * The HTML print page in a modal: the Host renders Markdown to a
     * self-contained page, the browser prints it. No TeX, no temporary PDF.
     * @param {{ name: string, html: string, busy: boolean, error: string, onClose: Function }} props - the page and handlers.
     * @returns {import('react').ReactElement} the dialog.
     */
    function PrintDialog(props) {
      const frame = useRef(null)
      const [blocked, setBlocked] = useState('')
      const print = () => {
        const node = frame.current
        const win = node === null ? null : node.contentWindow
        if (win === null) {
          setBlocked(format('printBlocked'))
          return
        }
        try {
          win.focus()
          win.print()
        } catch {
          setBlocked(format('printBlocked'))
        }
      }
      return h(KitModal, {
        title: `${format('printTitle')}：${props.name}`,
        onClose: props.onClose,
        className: 'md-print-modal',
        contentClassName: 'md-print-content',
        children: h(React.Fragment, null,
          props.busy
            ? h('p', { className: 'md-shelf-sub', role: 'status' }, format('printBusy'))
            : props.error !== ''
              ? h('p', { className: 'md-alert-text', role: 'alert' }, `${format('printFailed')}（${props.error}）`)
              : h('iframe', {
                className: 'md-print-frame',
                ref: frame,
                title: props.name,
                srcDoc: props.html,
                // The page needs scripts for the optional formula renderer, and
                // modals for the print dialog. It is our own generated markup.
                sandbox: 'allow-scripts allow-modals',
              }),
          h('div', { className: 'md-settings-actions' },
            h(KitButton, {
              type: 'button', className: 'md-btn',
              disabled: props.busy || props.error !== '',
              onClick: print,
            }, format('printAction')),
            h(KitButton, { type: 'button', className: 'md-btn md-btn-ghost', onClick: props.onClose }, format('close'))
          ),
          blocked === '' ? null : h('p', { className: 'md-alert-text', role: 'alert' }, blocked)
        ),
      })
    }

    /**
     * Pick an existing conversation to place under one chapter. A modal, because
     * it replaces the page's attention: search, a list, and nothing else.
     * @param {{ target: object, candidates: object[], onPick: Function, onClose: Function }} props - the chapter to attach to, candidate rows, picker handlers.
     * @returns {import('react').ReactElement} the dialog.
     */
    function SessionPicker(props) {
      const [query, setQuery] = useState('')
      const needle = query.trim().toLowerCase()
      const filtered = needle === '' ? props.candidates : props.candidates.filter(item => item.label.toLowerCase().includes(needle))
      const shown = filtered.slice(0, 300)
      return h(KitModal, {
        title: format('importTitle'),
        onClose: props.onClose,
        children: h(React.Fragment, null,
          h('div', { className: 'md-picker-sub' },
            format('importChapter', { code: props.target.code, title: props.target.title })),
          h(KitInput, {
            className: 'md-picker-search',
            type: 'search',
            placeholder: format('importSearch'),
            'aria-label': format('importSearch'),
            value: query,
            autoFocus: true,
            onChange: value => setQuery(value),
            onKeyDown: event => {
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                props.onClose()
              }
            },
          }),
          filtered.length === 0
            ? h('div', { className: 'md-picker-empty' }, format('importEmpty'))
            : h('ul', { className: 'md-picker-list' },
              shown.map(item => h('li', { key: item.id },
                h(KitButton, {
                  type: 'button',
                  className: 'md-picker-row',
                  disabled: item.linked,
                  onClick: () => props.onPick(item.id, item.label),
                },
                  h('span', { className: 'md-picker-name' }, item.label),
                  item.linked
                    ? h('span', { className: 'md-picker-flag' }, format('importAlready'))
                    : item.foreign ? h('span', { className: 'md-picker-flag' }, format('importForeign')) : null,
                  h('span', { className: 'md-picker-time', 'aria-hidden': true }, formatTime(item.updatedAt))
                )
              ))
            ),
          filtered.length > shown.length
            ? h('div', { className: 'md-picker-note' }, format('importTruncated', { n: shown.length }))
            : null,
          h('div', { className: 'md-picker-note' }, format('importHint'))
        ),
        footer: [h(KitButton, { key: 'close', variant: 'ghost', onClick: props.onClose }, format('previewClose'))],
      })
    }

    /**
     * The chapter outline: one model call over the chapter's conversations.
     * @param {{ digest: object, onClose: Function, onCopy: Function }} props - the outline and handlers.
     * @returns {import('react').ReactElement} the dialog.
     */
    function DigestDialog(props) {
      const digest = props.digest
      return h(KitModal, {
        title: format('digestTitle'),
        onClose: props.onClose,
        children: h(React.Fragment, null,
          digest.phase === 'working'
            ? h('div', { className: 'md-picker-empty', role: 'status' }, format('digestWorking'))
            : digest.phase === 'error'
              ? h('div', { className: 'md-picker-empty md-state-error', role: 'alert' },
                digest.error === '' ? format('digestFailed') : digest.error)
              : h(React.Fragment, null,
                h('pre', { className: 'md-digest-text' }, digest.text),
                h('div', { className: 'md-digest-actions' },
                  h(KitButton, {
                    variant: 'outline',
                    onClick: () => props.onCopy(digest.text),
                  }, format('digestCopy')),
                  digest.path === '' ? null : h('code', { className: 'md-path' }, digest.path)
                )
              ),
          h('div', { className: 'md-picker-note' }, format('digestHint'))
        ),
        footer: [h(KitButton, { key: 'close', variant: 'ghost', onClick: props.onClose }, format('previewClose'))],
      })
    }

export {
  BookmarkDialog,
  SessionGroupMenu,
  ChapterSessions,
  PrintDialog,
  SessionPicker,
  DigestDialog,
}
