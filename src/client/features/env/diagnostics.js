/**
 * The diagnostics drawer: one row per chapter (pages, sessions, attachments,
 * artifacts), the sheet that lists a book's chapters, and the footer that says
 * how the catalog was obtained.
 * @module dsh-pdf-workbench/client/features/env/diagnostics
 */

import { ChapterEntries } from '../artifacts/artifacts.js'
import { BookOcrControl } from '../ocr/book.js'
import { annotIcon } from '../reader/icons.js'
import { readStoredPage } from '../reader/state.js'
import { request } from '../../shared/api.js'
import { bookPageTotal } from '../../shared/books.js'
import { KitButton, KitModal } from '../../shared/kit.js'
import { format, translate } from '../../shared/locale.js'
import { h, useCallback, useEffect, useRef, useState } from '../../shared/react.js'
import { ALL_MODES } from '../../shared/session-modes.js'

    /** Pin glyph for the book header's locate-last-read button. */
    const LOCATE_LAST_READ_ICON = 'M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z M12 7.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z'

    /**
     * Count the sessions grouped under one chapter.
     * @param {{ extract?: object[], qa?: object[], exercise?: object[] } | undefined} groups - chapter groups.
     * @returns {number} the session count.
     */
    function sessionCount(groups) {
      if (groups === undefined) return 0
      return ALL_MODES.reduce((sum, mode) => sum + (Array.isArray(groups[mode]) ? groups[mode].length : 0), 0)
    }

    /**
     * One chapter row plus its expanded detail.
     * @param {{ bookId: string, bookTitle: string, chapter: object, open: boolean, groups: object | undefined, artifacts: object | undefined, counts: object | undefined, cache: object | undefined, creatingMode: string, createError: string, errorSession: string | null, loaded: boolean, available: boolean, figureAddon?: boolean, onClick: Function, onOpenPdf: Function, onNewSession: Function, onOpenSession: Function, onOpenNotebook?: Function, onRetryRename: Function, onOpenArtifact: Function, onRetryArtifacts: Function, onReloadArtifacts: Function, onLoadCache: Function, onRebuildCache: Function, onCopyPath: Function, registerRef: Function, registerFileRef: Function }} props - chapter state and handlers; `figureAddon` is the optional math-figure gate.
     * @returns {import('react').ReactElement} the row.
     */
    /** Which inline view an attachment name gets in the drawer. */
    function attachmentKindOf(name) {
      const extension = String(name).toLowerCase().split('.').pop() ?? ''
      if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif'].includes(extension)) return 'image'
      if (extension === 'pdf') return 'pdf'
      if (['md', 'markdown', 'txt', 'json', 'csv', 'tex', 'log'].includes(extension)) return 'text'
      return 'other'
    }

    /**
     * One attachment in a drawer: pictures and PDFs render in place, small text
     * files are read as text, anything else points at the browser. The official
     * right column only accepts `dsh-resource://file/session/<sid>/<rel>` while a
     * conversation is mounted, and the chapter panel is a plugin page with no
     * session, so this drawer is the reachable preview (C-06).
     * @param {{ name: string, url: string, onClose: Function }} props - the file, its same-origin URL and the close handler.
     * @returns {import('react').ReactElement} the drawer.
     */
    function AttachmentPreview(props) {
      const kind = attachmentKindOf(props.name)
      const [text, setText] = useState(null)
      const [failed, setFailed] = useState(false)
      useEffect(() => {
        if (kind !== 'text') return undefined
        let cancelled = false
        void fetch(props.url, { credentials: 'same-origin' })
          .then(response => (response.ok ? response.text() : Promise.reject(new Error(`HTTP ${response.status}`))))
          .then(body => {
            if (!cancelled) setText(body.slice(0, 200000))
          })
          .catch(() => {
            if (!cancelled) setFailed(true)
          })
        return () => { cancelled = true }
      }, [kind, props.url])
      const body = kind === 'image'
        ? h('img', { className: 'md-attach-image', src: props.url, alt: props.name })
        : kind === 'pdf'
          ? h('iframe', { className: 'md-attach-frame', src: props.url, title: props.name })
          : kind === 'text'
            ? (failed
              ? h('p', { className: 'md-alert-text', role: 'alert' }, format('attachPreviewFailed'))
              : text === null
                ? h('p', { className: 'md-shelf-sub', role: 'status' }, format('attachPreviewLoading'))
                : h('pre', { className: 'md-attach-text' }, text))
            : h('p', { className: 'md-shelf-sub' }, format('attachNoPreview'))
      return h(KitModal, {
        title: `${format('attachPreview')} · ${props.name}`,
        onClose: props.onClose,
        className: 'md-attach-modal',
        children: body,
        footer: [
          h('a', {
            key: 'open',
            className: 'md-btn md-btn-small',
            href: props.url,
            target: '_blank',
            rel: 'noreferrer',
          }, format('attachOpenTab')),
          h(KitButton, { key: 'close', variant: 'ghost', onClick: props.onClose }, format('previewClose')),
        ],
      })
    }

    /**
     * The translation status pill: a small "已有译文" capsule whose menu names
     * the translation's language and carries open/delete, so a chapter needs no
     * dedicated row for one file.
     * @param {{ target: string, onOpen: Function, onDelete: Function }} props - language and actions.
     * @returns {import('react').ReactElement} the pill and its menu.
     */
    function TranslatedPill(props) {
      const [open, setOpen] = useState(false)
      const [pos, setPos] = useState({ left: 8, top: 8 })
      const wrapRef = useRef(null)
      const language = props.target === 'zh' || props.target === 'en'
        ? format('translatedExists', { lang: format(props.target === 'zh' ? 'langZh' : 'langEn') })
        : format('translatedExistsUnknown')
      const place = () => {
        const node = wrapRef.current
        if (node === null) return
        const rect = node.getBoundingClientRect()
        const width = 200
        const height = 96
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
        const top = rect.bottom + 4 + height > window.innerHeight - 8
          ? Math.max(8, rect.top - height - 4)
          : rect.bottom + 4
        setPos({ left, top })
      }
      useEffect(() => {
        if (!open) return undefined
        const onDown = event => {
          if (wrapRef.current !== null && !wrapRef.current.contains(event.target)) setOpen(false)
        }
        const onKey = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          setOpen(false)
        }
        // A fixed-position menu would stay put while the chapter list scrolls;
        // close it on any scroll or resize instead of leaving it detached.
        const onMove = () => setOpen(false)
        document.addEventListener('mousedown', onDown, true)
        document.addEventListener('keydown', onKey, true)
        window.addEventListener('scroll', onMove, true)
        window.addEventListener('resize', onMove)
        return () => {
          document.removeEventListener('mousedown', onDown, true)
          document.removeEventListener('keydown', onKey, true)
          window.removeEventListener('scroll', onMove, true)
          window.removeEventListener('resize', onMove)
        }
      }, [open])
      return h('span', { className: 'md-translated-wrap', ref: wrapRef },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-translated-pill',
          'aria-haspopup': 'menu',
          'aria-expanded': open ? 'true' : 'false',
          title: language,
          onClick: () => {
            if (open) {
              setOpen(false)
              return
            }
            place()
            setOpen(true)
          },
        }, `${language} ${open ? '▴' : '▾'}`),
        open
          ? h('div', { className: 'md-session-menu md-translated-menu', role: 'menu', style: { left: `${pos.left}px`, top: `${pos.top}px` } },
            h('div', { className: 'md-session-menu-label md-translated-menu-head' }, language),
            h('div', { className: 'md-session-menu-sep', role: 'separator' }),
            h('button', {
              type: 'button', className: 'md-session-menu-row', role: 'menuitem',
              onClick: () => {
                setOpen(false)
                props.onOpen()
              },
            }, h('span', { className: 'md-session-menu-label' }, format('openPdf'))),
            h('button', {
              type: 'button', className: 'md-session-menu-row', role: 'menuitem',
              onClick: () => {
                setOpen(false)
                props.onDelete()
              },
            }, h('span', { className: 'md-session-menu-label' }, format('translatedDelete'))))
          : null)
    }

    function ChapterRow(props) {
      const chapter = props.chapter
      const [translatedPdf, setTranslatedPdf] = useState('')
      // Which language the finished translation is in; empty when the Host
      // cannot tell (translated before the language sidecar existed).
      const [translatedTarget, setTranslatedTarget] = useState('')
      // Where the reader last stopped in this chapter; no record means no hint.
      const lastPage = readStoredPage(props.bookId, chapter.code)
      // Attachments: listed once per open, then refreshed after an upload or
      // delete. The file is read in the browser and copied by the Host.
      const [attachments, setAttachments] = useState(null)
      const [attachBusy, setAttachBusy] = useState(false)
      // The attachment whose drawer is open; null means closed.
      const [attachPreview, setAttachPreview] = useState(null)
      const attachInput = useRef(null)
      const reloadAttachments = () => setAttachments(null)
      useEffect(() => {
        if (!props.open || attachments !== null) return undefined
        let cancelled = false
        request('GET', `attachments?book=${encodeURIComponent(props.bookId)}&code=${encodeURIComponent(chapter.code)}`)
          .then(payload => {
            if (!cancelled) setAttachments(Array.isArray(payload.items) ? payload.items : [])
          })
          .catch(() => {
            if (!cancelled) setAttachments([])
          })
        return () => { cancelled = true }
      }, [props.open, attachments, props.bookId, chapter.code])
      const uploadAttachment = async event => {
        const file = event.target.files !== undefined && event.target.files.length > 0 ? event.target.files[0] : null
        event.target.value = ''
        if (file === null || file === undefined) return
        if (file.size > 50 * 1024 * 1024) {
          window.alert(format('attachTooLarge'))
          return
        }
        setAttachBusy(true)
        try {
          const data = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => {
              const result = String(reader.result ?? '')
              resolve(result.slice(result.indexOf(',') + 1))
            }
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(file)
          })
          await request('POST', 'attachments', { book: props.bookId, code: chapter.code, name: file.name, data })
          reloadAttachments()
        } catch (error) {
          window.alert(`${format('attachFailed')} (${error !== null && error !== undefined && error.message ? error.message : String(error)})`)
        } finally {
          setAttachBusy(false)
        }
      }
      const deleteAttachment = async name => {
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(format('attachDeleteConfirm'))) return
        try {
          await request('POST', 'attachments/remove', { book: props.bookId, code: chapter.code, name })
          reloadAttachments()
        } catch (error) {
          window.alert(`${format('attachFailed')} (${error !== null && error !== undefined && error.message ? error.message : String(error)})`)
        }
      }
      const attachmentUrl = name => `/pdfdesk/attachments/file?book=${encodeURIComponent(props.bookId)}&code=${encodeURIComponent(chapter.code)}&name=${encodeURIComponent(name)}`
      useEffect(() => {
        if (!props.open || chapter.file === '') {
          setTranslatedPdf('')
          setTranslatedTarget('')
          return undefined
        }
        let cancelled = false
        request('GET', `translated-info?book=${encodeURIComponent(props.bookId)}&code=${encodeURIComponent(chapter.code)}&name=${encodeURIComponent(`${chapter.file}.pdf`)}`)
          .then(payload => {
            if (cancelled || payload === null || payload.exists !== true) return
            setTranslatedPdf(String(payload.pdf))
            setTranslatedTarget(payload.target === 'zh' || payload.target === 'en' ? payload.target : '')
          })
          .catch(() => {})
        return () => {
          cancelled = true
        }
      }, [props.open, chapter.file, props.bookId])
      const open = props.open
      const detailId = `md-detail-${encodeURIComponent(props.bookId)}-${chapter.code}`
      const kindKey = chapter.kind !== undefined && chapter.kind !== 'chapter' ? `kind.${chapter.kind}` : ''
      const kindText = kindKey !== '' && translate(kindKey) !== kindKey ? format(kindKey) : ''
      const count = sessionCount(props.groups)
      const loadedFiles = props.artifacts !== undefined && Array.isArray(props.artifacts.items) ? props.artifacts.items.length : undefined
      const counted = props.counts !== undefined && typeof props.counts === 'object' ? props.counts[chapter.code] : undefined
      const files = loadedFiles === undefined ? (typeof counted?.n === 'number' ? counted.n : 0) : loadedFiles
      const filesMore = loadedFiles === undefined ? counted?.truncated === true : props.artifacts.truncated === true
      const counts = [
        count === 0 ? '' : format('sessionsCount', { n: count }),
        files === 0 ? '' : format(filesMore ? 'filesCountPlus' : 'filesCount', { n: files }),
      ].filter(Boolean).join(' · ')
      return h('li', {
        className: 'md-chapter',
        'data-open': open ? 'true' : undefined,
        'data-located': props.located === true ? 'true' : undefined,
      },
        h(KitButton, {
          type: 'button',
          className: 'md-row',
          'aria-expanded': open ? 'true' : 'false',
          'aria-controls': open ? detailId : undefined,
          ref: node => props.registerRef(chapter.code, node),
          onClick: event => props.onClick(event, chapter),
        },
          h('span', { className: 'md-code' }, chapter.code),
          h('span', { className: 'md-ch-title' }, chapter.title === '' ? format('untitled', { code: chapter.code }) : chapter.title),
          counts === '' ? null : h('span', { className: 'md-session-count' }, counts),
          kindText === '' ? null : h('span', { className: 'md-kind' }, kindText),
          chapter.pages === '' ? null : h('span', { className: 'md-pages' }, format('pages', { range: chapter.pages })),
          lastPage === null || lastPage <= 1
            ? null
            : h('span', { className: 'md-last-page', title: format('lastPageHint') }, format('lastPageAt', { n: lastPage })),
          h('span', { className: 'md-chevron', 'aria-hidden': true })
        ),
        open ? h('div', { className: 'md-detail', id: detailId },
          chapter.file === '' ? null : h('div', { className: 'md-detail-line' },
            h('span', { className: 'md-detail-key' }, format('pdfLabel')),
            h('span', { className: 'md-detail-value' }, `${chapter.file}.pdf`),
            typeof chapter.pdfPath === 'string' && chapter.pdfPath !== ''
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                title: chapter.pdfPath,
                onClick: () => props.onCopyPath(chapter.pdfPath),
              }, format('copyPath'))
              : null,
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-detail-open',
              onClick: () => props.onOpenPdf(chapter),
            }, format('openPdf')),
            // The translation is a property of this PDF, not a row of its own:
            // a small status pill opens the language and the two actions.
            translatedPdf === '' ? null : h(TranslatedPill, {
              target: translatedTarget,
              onOpen: () => props.onOpenPdf(chapter, 'translated'),
              onDelete: async () => {
                if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                  && !window.confirm(format('translatedDeleteConfirm'))) return
                try {
                  await request('POST', 'trash-translated', { book: props.bookId, code: chapter.code, name: `${chapter.file}.pdf` })
                  setTranslatedPdf('')
                  setTranslatedTarget('')
                } catch (error) {
                  window.alert(error !== null && error !== undefined && error.message ? error.message : String(error))
                }
              },
            })
          ),
          h('div', { className: 'md-detail-line md-attach-line' },
            h('span', { className: 'md-detail-key' }, format('attachLabel')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: attachBusy,
              title: format('attachHint'),
              onClick: () => { if (attachInput.current !== null) attachInput.current.click() },
            }, format('attachAdd')),
            attachments === null
              ? null
              : attachments.length === 0
                ? h('span', { className: 'md-shelf-sub' }, format('attachEmpty'))
                : attachments.map(item => h('span', { key: item.name, className: 'md-attach-item' },
                  h('button', {
                    type: 'button',
                    className: 'md-attach-link',
                    title: `${item.name} · ${format('attachPreviewHint')}`,
                    'aria-label': `${format('attachPreview')}：${item.name}`,
                    onClick: () => setAttachPreview(item),
                  }, item.name),
                  h('button', {
                    type: 'button', className: 'md-attach-del',
                    title: format('attachDelete'),
                    onClick: () => deleteAttachment(item.name),
                  }, '×')
                )),
            attachPreview === null
              ? null
              : h(AttachmentPreview, {
                key: attachPreview.name,
                name: attachPreview.name,
                url: attachmentUrl(attachPreview.name),
                onClose: () => setAttachPreview(null),
              })
          ),
          h('input', {
            ref: attachInput,
            type: 'file',
            accept: '.pdf,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.ppt,.pptx',
            style: { display: 'none' },
            onChange: uploadAttachment,
          }),
          lastPage === null
            ? null
            : h('div', { className: 'md-detail-line' },
              h('span', { className: 'md-detail-key' }, format('lastPageLabel')),
              h('span', { className: 'md-detail-value' }, format('lastPageAt', { n: lastPage })),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                title: format('lastPageHint'),
                onClick: () => props.onOpenPdf(chapter),
              }, format('lastPageResume'))
            ),
          // 2026-12-16: the old 会话 + 产物 area is now the chapter's three
          // entries — 笔记 / 习题 / 过往产物 (and the 白纸 group below them).
          h(ChapterEntries, {
            bookId: props.bookId,
            bookTitle: props.bookTitle,
            chapter,
            code: chapter.code,
            sessionIndex: props.sessionIndex,
            canRender: props.canRender,
            onEnvRequired: props.onEnvRequired,
            onArtifactSession: props.onArtifactSession,
            onTraceProducts: props.onTraceProducts,
            allowNonPdfDelete: props.allowNonPdfDelete,
            onOpenSession: props.onOpenSession,
            // B10: the produced-files list leads with the chapter's notebook, so
            // the row's click needs the page's one notebook opener.
            onOpenNotebook: props.onOpenNotebook,
            state: props.artifacts,
            onOpen: item => props.onOpenArtifact(chapter, item),
            onRetry: props.onRetryArtifacts,
            onReload: props.onReloadArtifacts,
            onRender: (item, code) => props.onRenderArtifact(item, code),
            onPrint: (item, code) => props.onPrint(item, code),
            onTrashArtifact: (item, code) => props.onTrashArtifact(item, code),
            onReveal: (item, code) => props.onRevealArtifact(item, code),
            onCopyPath: props.onCopyPath,
            registerRef: props.registerFileRef,
            onNewSession: props.onNewSession,
            // 2026-12-19 (片 B): the optional math-figure add-on swaps the old
            // 习题 entries for the one 「课本习题」 reserved-tab entry.
            figureAddon: props.figureAddon === true,
          })
        ) : null
      )
    }

    /**
     * One book's chapter list.
     * @param {{ book: object, expanded: string[], sessionIndex: object, artifacts: object, counts: object, caches: object, onLoadCache: Function, onRebuildCache: Function, creatingKey: string, creatingMode: string, createError: object | null, onClickRow: Function, onOpenPdf: Function, onNewSession: Function, onOpenSession: Function, onOpenNotebook?: Function, onRetryRename: Function, onOpenArtifact: Function, onRetryArtifacts: Function, onReloadArtifacts: Function, onCopyPath: Function, registerChapterRef: Function, registerFileRef: Function, headingRef?: object, onSplit?: Function, onArtifactSession?: Function, onTraceProducts?: Function, canRender?: boolean, onEnvRequired?: Function, allowNonPdfDelete?: boolean, onOpenQuestion?: Function, sessionAvailable?: boolean, onArchiveSession?: Function, onDigest?: Function, onRenderArtifact?: Function, onTrashArtifact?: Function, onRevealArtifact?: Function, onPrint?: Function, renaming?: { bookId: string, code: string } | null, onImport?: Function, onUnlink?: Function, onStartRename?: Function, onRenameInput?: Function, onCommitRename?: Function, onCancelRename?: Function, lastReadChapter?: string, figureAddon?: boolean }} props - book, expanded codes, session and artifact state, handlers; `headingRef` focuses the sheet title, `onSplit` splits a whole-file book, `sessionAvailable`/`allowNonPdfDelete`/`canRender` are the environment flags, `lastReadChapter` is the persisted chapter opened last in the reader, `figureAddon` is the optional math-figure gate, and `renaming` is the chapter whose inline rename box is open.
     * @returns {import('react').ReactElement} the book sheet.
     */
    function BookSheet(props) {
      const book = props.book
      const chapters = Array.isArray(book.chapters) ? book.chapters : []
      // Read once: the `typeof` guard below narrows this const, not a
      // `props.onSplit` read inside the button's click closure.
      const onSplit = props.onSplit
      const lastReadCode = typeof props.lastReadChapter === 'string' ? props.lastReadChapter : ''
      const lastReadIndex = lastReadCode === '' ? -1 : chapters.findIndex(chapter => chapter.code === lastReadCode)
      const canLocate = lastReadIndex >= 0
      // A 300-chapter book used to mount every row (with its observers) at once.
      // Render a window and grow it when the sentinel comes near the viewport.
      const WINDOW = 40
      const [visible, setVisible] = useState(() => Math.max(WINDOW, lastReadIndex + 1))
      const sentinel = useRef(null)
      const rowNodes = useRef(new Map())
      const pendingLocate = useRef('')
      const locateTimer = useRef(null)
      const [located, setLocated] = useState('')
      const [locateTick, setLocateTick] = useState(0)
      const registerRow = useCallback((code, node) => {
        if (node === null) rowNodes.current.delete(code)
        else rowNodes.current.set(code, node)
        if (typeof props.registerChapterRef === 'function') props.registerChapterRef(code, node)
      }, [props.registerChapterRef])
      useEffect(() => () => {
        if (locateTimer.current !== null) {
          clearTimeout(locateTimer.current)
          locateTimer.current = null
        }
      }, [])
      // Entering the sheet restores the last actually-opened chapter, including
      // a chapter beyond the first render window. Changing the highlight timer
      // never re-centres the list by itself.
      useEffect(() => {
        if (locateTimer.current !== null) {
          clearTimeout(locateTimer.current)
          locateTimer.current = null
        }
        setVisible(Math.max(WINDOW, lastReadIndex + 1))
        setLocated('')
        pendingLocate.current = lastReadIndex >= 0 ? lastReadCode : ''
        if (lastReadIndex >= 0) setLocateTick(value => value + 1)
      }, [book.id])
      useEffect(() => {
        const code = pendingLocate.current
        if (code === '') return
        const node = rowNodes.current.get(code)
        if (node === undefined || node === null) return
        pendingLocate.current = ''
        if (typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'center', inline: 'nearest' })
        if (typeof node.focus === 'function') node.focus({ preventScroll: true })
        setLocated(code)
        if (locateTimer.current !== null) clearTimeout(locateTimer.current)
        locateTimer.current = setTimeout(() => {
          locateTimer.current = null
          setLocated(previous => previous === code ? '' : previous)
        }, 1200)
      }, [visible, locateTick, book.id])
      useEffect(() => {
        const node = sentinel.current
        if (node === null || typeof IntersectionObserver !== 'function' || visible >= chapters.length) return undefined
        const observer = new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) {
            setVisible(count => Math.min(chapters.length, count + WINDOW))
          }
        }, { rootMargin: '600px 0px' })
        observer.observe(node)
        return () => observer.disconnect()
      }, [visible, chapters.length, book.id])
      const shown = chapters.slice(0, visible)
      const pageTotal = bookPageTotal(book)
      const locateLabel = canLocate
        ? format('bookLocateLastRead')
        : lastReadCode === '' ? format('bookLocateEmpty') : format('bookLocateStale')
      const requestLocate = () => {
        if (!canLocate) return
        if (lastReadIndex >= visible) setVisible(lastReadIndex + 1)
        pendingLocate.current = lastReadCode
        setLocateTick(value => value + 1)
      }
      const errorForChapter = chapter => props.createError !== null
        && props.createError.bookId === book.id
        && props.createError.code === chapter.code
        ? props.createError
        : null
      return h('div', { className: 'md-book' },
        h('div', { className: 'md-book-head' },
          h('div', { className: 'md-book-heading' },
            h('h2', { className: 'md-book-title', tabIndex: -1, ref: props.headingRef }, book.title),
            h('button', {
              type: 'button',
              className: 'md-book-locate',
              title: locateLabel,
              'aria-label': locateLabel,
              disabled: !canLocate,
              onClick: requestLocate,
            }, annotIcon(LOCATE_LAST_READ_ICON, 16)),
            h(BookOcrControl, { book })),
          h('div', { className: 'md-book-meta' },
            book.author === '' ? null : h('span', { className: 'md-book-author' }, book.author),
            h('span', { className: 'md-book-count' }, format('chapters', { n: chapters.length })),
            pageTotal > 0 ? h('span', { className: 'md-book-pages' }, format('pages', { range: String(pageTotal) })) : null,
            book.whole === true && typeof onSplit === 'function'
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                title: format('splitHint'),
                onClick: () => onSplit(book),
              }, format('splitButton'))
              : null
          )
        ),
        chapters.length === 0
          ? h('div', { className: 'md-empty' }, h('div', { className: 'md-empty-title' }, format('bookEmpty')))
          : h('ul', { className: 'md-chapters' },
            shown.map(chapter => {
              const key = `${book.id}|${chapter.code}`
              const error = errorForChapter(chapter)
              return h(ChapterRow, {
                key: chapter.code,
                bookId: book.id,
                bookTitle: book.title,
                chapter,
                open: props.expanded.includes(chapter.code),
                groups: props.sessionIndex.byChapter.get(key),
                sessionIndex: props.sessionIndex,
                onArtifactSession: props.onArtifactSession,
                onTraceProducts: props.onTraceProducts,
                canRender: props.canRender,
                onEnvRequired: props.onEnvRequired,
                allowNonPdfDelete: props.allowNonPdfDelete,
                artifacts: props.artifacts[key],
                counts: props.counts,
                onOpenQuestion: props.onOpenQuestion,
                creatingMode: props.creatingKey === key ? props.creatingMode : '',
                createError: error === null ? '' : error.message,
                errorSession: error !== null && typeof error.sessionId === 'string' ? error.sessionId : null,
                loaded: props.sessionIndex.loaded,
                available: props.sessionAvailable,
                onClick: props.onClickRow,
                onOpenPdf: props.onOpenPdf,
                located: located === chapter.code,
                onNewSession: props.onNewSession,
                onOpenSession: props.onOpenSession,
                onOpenNotebook: props.onOpenNotebook,
                onArchiveSession: props.onArchiveSession,
                onRetryRename: props.onRetryRename,
                onDigest: props.onDigest,
                onOpenArtifact: props.onOpenArtifact,
                figureAddon: props.figureAddon === true,
                onRenderArtifact: props.onRenderArtifact,
                onTrashArtifact: props.onTrashArtifact,
                onRevealArtifact: props.onRevealArtifact,
                onPrint: props.onPrint,
                onRetryArtifacts: props.onRetryArtifacts,
                onReloadArtifacts: props.onReloadArtifacts,
                onCopyPath: props.onCopyPath,
                renaming: props.renaming === null || props.renaming === undefined
                  ? null
                  : props.renaming.bookId === book.id && props.renaming.code === chapter.code
                    ? props.renaming
                    : null,
                onImport: props.onImport,
                onUnlink: props.onUnlink,
                onStartRename: props.onStartRename,
                onRenameInput: props.onRenameInput,
                onCommitRename: props.onCommitRename,
                onCancelRename: props.onCancelRename,
                registerRef: registerRow,
                registerFileRef: props.registerFileRef,
              })
            }),
            visible < chapters.length
              ? h('li', { key: '__more', className: 'md-chapters-more', ref: sentinel },
                h(KitButton, {
                  type: 'button',
                  className: 'md-btn md-btn-small',
                  onClick: () => setVisible(count => Math.min(chapters.length, count + WINDOW)),
                }, format('chaptersMore', { n: chapters.length - visible })))
              : null
          )
      )
    }

    /**
     * Footer diagnostics: how the catalog was obtained, what was skipped, where
     * sessions are created, the book-id legend, and titles that matched nothing.
     * @param {{ catalog: object, books: object[], unresolved: number }} props - catalog, rows, unmatched titles.
     * @returns {import('react').ReactElement} the footer.
     */
    function Diagnostics(props) {
      const catalog = props.catalog
      const lines = []
      lines.push(catalog.source === 'index.json' ? format('sourceIndex') : format('sourceScan'))
      if (catalog.indexIgnored) lines.push(format('indexIgnored'))
      lines.push(format('libraryAt', { dir: catalog.libraryDir }))
      if (typeof catalog.artifactDir === 'string' && catalog.artifactDir !== '') {
        lines.push(format('artifactAt', { dir: catalog.artifactDir }))
      }
      if (catalog.target.cwd !== '') lines.push(format('sessionTarget', { dir: catalog.target.cwd }))
      for (const book of props.books) {
        if (typeof book.unparsed === 'number' && book.unparsed > 0) {
          lines.push(format('bookUnparsed', { title: book.title, n: book.unparsed }))
        }
      }
      for (const item of catalog.skipped) lines.push(format('skipped', { dir: item.dir, n: item.pdfCount }))
      const legend = props.books
        .filter(book => book.id !== book.title)
        .map(book => `${book.id} = ${book.title}`)
        .join('；')
      if (legend !== '') lines.push(format('titleLegend', { pairs: legend }))
      for (const warning of catalog.warnings) lines.push(warning)
      if (props.unresolved > 0) lines.push(format('sessionUnresolved', { n: props.unresolved }))
      return h('div', { className: 'md-diag' },
        lines.map((line, index) => h('p', { key: index, className: 'md-diag-line' }, line))
      )
    }

export {
  sessionCount,
  attachmentKindOf,
  AttachmentPreview,
  ChapterRow,
  BookSheet,
  Diagnostics,
}
