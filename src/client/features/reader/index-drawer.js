/**
 * The reader's one index surface: the SVG entry button and its left overlay
 * drawer. Directory, personal bookmarks and local full-text search share this
 * panel; the main reader and every split pane mount the same component.
 *
 * The drawer is portalled into its own `.md-reader` / `.md-side` root so it
 * overlays only that reading area and never changes the PDF's width.
 *
 * @module dsh-pdf-workbench/client/features/reader/index-drawer
 */
import { createPortal } from 'react-dom'

import {
  loadChapterBookmarks, saveChapterBookmarks, searchChapterText,
} from './chapter-data.js'
import {
  addressAtPage, addressLabel, bookPageOf, sourceMenuRows, useChapterSource,
} from './address.js'
import { setChapterPage } from './state.js'
import { format, useT } from '../../shared/locale.js'
import { h, useEffect, useMemo, useRef, useState } from '../../shared/react.js'
import { documentLang } from '../../shared/text-lang.js'

    const ICON_PATHS = [
      'M4 6h16M4 11h10M4 16h7',
      'M17 12a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9zM20.5 19.5L23 22',
    ]

    /**
     * Group the flat sorted source rows under their section, preserving order.
     * A theorem before the first section stays visible in an orphan group.
     * @param {object[]} rows - sourceMenuRows()
     * @returns {Array<{ key: string, section: object | null, items: object[] }>} groups
     */
    function groupIndexRows(rows) {
      const groups = []
      for (const row of Array.isArray(rows) ? rows : []) {
        if (row.type === 'section') {
          groups.push({ key: row.id, section: row, items: [] })
        } else {
          const last = groups[groups.length - 1]
          if (last === undefined) groups.push({ key: '__orphans', section: null, items: [row] })
          else last.items.push(row)
        }
      }
      return groups
    }

    /** Newest selected section in this page, for automatic expansion/highlight. */
    function currentSectionOf(groups, current) {
      if (current !== null) {
        const owner = groups.find(group => group.section?.id === current.id
          || group.items.some(item => item.id === current.id))
        if (owner !== undefined && owner.section !== null) return owner.section.id
      }
      return groups[0]?.section?.id ?? ''
    }

    function localHit(text, query) {
      return String(text ?? '').toLowerCase().includes(String(query ?? '').toLowerCase())
    }

    /**
     * The shared index entry button + overlay drawer.
     * @param {{ bookId: string, code: string, page: number, pages?: string, origin?: 'reader'|'side',
     *   enabled?: boolean, onJump?: (target: { page: number, title?: string, id?: string, row?: object }) => void }} props
     * @returns {import('react').ReactElement} the trigger and optional portal drawer.
     */
    function IndexDrawer(props) {
      useT()
      const bookId = typeof props.bookId === 'string' ? props.bookId : ''
      const code = typeof props.code === 'string' ? props.code : ''
      const origin = props.origin === 'side' ? 'side' : 'reader'
      const enabled = props.enabled !== false
      const page = Math.max(1, Math.round(Number(props.page) || 1))
      const pagesRange = typeof props.pages === 'string' ? props.pages : ''
      const [open, setOpen] = useState(false)
      const [portalNode, setPortalNode] = useState(null)
      const [tab, setTab] = useState('toc')
      const [selectedId, setSelectedId] = useState('')
      const [expanded, setExpanded] = useState(() => new Set())
      const [query, setQuery] = useState('')
      const [textHits, setTextHits] = useState([])
      const [searchSource, setSearchSource] = useState('none')
      const [searching, setSearching] = useState(false)
      const [bookmarks, setBookmarks] = useState([])
      const [bookmarkBusy, setBookmarkBusy] = useState(false)
      const [bookmarkError, setBookmarkError] = useState('')
      const [titleDraft, setTitleDraft] = useState('')
      const [editingId, setEditingId] = useState('')
      const [renameDraft, setRenameDraft] = useState('')
      const triggerRef = useRef(null)
      const searchRef = useRef(null)
      const source = useChapterSource(bookId, code, enabled && open)
      const lang = useMemo(() => documentLang(source), [source])
      const rows = useMemo(() => (source === null ? [] : sourceMenuRows(source)), [source])
      const groups = useMemo(() => groupIndexRows(rows), [rows])
      const current = useMemo(() => (source === null ? null : addressAtPage(source, page)), [source, page])
      const currentSection = useMemo(() => currentSectionOf(groups, current), [groups, current])

      useEffect(() => {
        if (!open || currentSection === '') return
        setExpanded(previous => {
          if (previous.has(currentSection)) return previous
          const next = new Set(previous)
          next.add(currentSection)
          return next
        })
      }, [open, currentSection])
      useEffect(() => {
        if (!open) return
        setSelectedId(current?.id ?? currentSection)
      }, [open, current?.id, currentSection])
      useEffect(() => {
        if (!open) return undefined
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
          triggerRef.current?.focus?.()
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [open])
      useEffect(() => {
        if (!enabled) return undefined
        const onFind = event => {
          if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
          if (String(event.key).toLowerCase() !== 'f') return
          const node = triggerRef.current
          const root = node !== null && node !== undefined && typeof node.closest === 'function'
            ? node.closest('.md-reader, .md-side')
            : null
          if (root === null) return
          const active = document.activeElement
          if (active === null || active === document.body) {
            // With no focused control, Ctrl/Cmd+F belongs to the main reader.
            if (!root.classList.contains('md-reader')) return
          } else if (!root.contains(active)) {
            return
          }
          event.preventDefault()
          event.stopPropagation()
          setPortalNode(root)
          setOpen(true)
          window.setTimeout(() => {
            searchRef.current?.focus?.()
            searchRef.current?.select?.()
          }, 0)
        }
        document.addEventListener('keydown', onFind, true)
        return () => document.removeEventListener('keydown', onFind, true)
      }, [enabled, open])
      useEffect(() => {
        if (!open) return undefined
        let cancelled = false
        setBookmarkError('')
        loadChapterBookmarks(bookId, code).then(list => {
          if (!cancelled) setBookmarks(list)
        }).catch(error => {
          if (!cancelled) setBookmarkError(String(error?.message ?? error))
        })
        return () => { cancelled = true }
      }, [open, bookId, code])
      useEffect(() => {
        const q = query.trim()
        if (!open || q === '') {
          setTextHits([])
          setSearchSource('none')
          setSearching(false)
          return undefined
        }
        let cancelled = false
        setSearching(true)
        const timer = window.setTimeout(() => {
          searchChapterText(bookId, code, q).then(found => {
            if (cancelled) return
            setTextHits(found.hits)
            setSearchSource(found.source)
          }).catch(() => {
            if (cancelled) return
            setTextHits([])
            setSearchSource('none')
          }).finally(() => {
            if (!cancelled) setSearching(false)
          })
        }, 180)
        return () => {
          cancelled = true
          window.clearTimeout(timer)
        }
      }, [open, query, bookId, code])
      useEffect(() => {
        if (!open) {
          setEditingId('')
          setQuery('')
        }
      }, [open])

      const jump = target => {
        if (target === null || typeof target !== 'object') return
        const wanted = Math.max(1, Math.round(Number(target.page) || 1))
        setSelectedId(typeof target.id === 'string' ? target.id : selectedId)
        if (typeof props.onJump === 'function') props.onJump({ ...target, page: wanted })
        else setChapterPage(bookId, code, origin, wanted)
      }
      const persistBookmarks = async list => {
        setBookmarkBusy(true)
        setBookmarkError('')
        try {
          const saved = await saveChapterBookmarks(bookId, code, list)
          setBookmarks(Array.isArray(saved) ? saved : list)
          return true
        } catch (error) {
          setBookmarkError(String(error?.message ?? error))
          return false
        } finally {
          setBookmarkBusy(false)
        }
      }
      const addBookmark = async () => {
        const bookmarkTitle = titleDraft.trim() === '' ? format('bookmarkDefaultTitle', { page }) : titleDraft.trim()
        const entry = {
          id: `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          title: bookmarkTitle.slice(0, 100),
          page,
          createdAt: Date.now(),
        }
        if (await persistBookmarks([...bookmarks, entry])) setTitleDraft('')
      }
      const commitRename = async () => {
        if (editingId === '') return
        const nextTitle = renameDraft.trim()
        if (nextTitle === '') {
          setEditingId('')
          return
        }
        const ok = await persistBookmarks(bookmarks.map(item => item.id === editingId ? { ...item, title: nextTitle.slice(0, 100) } : item))
        if (ok) {
          setEditingId('')
          setRenameDraft('')
        }
      }
      const toggle = () => {
        if (open) {
          setOpen(false)
          return
        }
        const node = triggerRef.current
        const root = node !== null && node !== undefined && typeof node.closest === 'function'
          ? node.closest('.md-reader, .md-side')
          : null
        setPortalNode(root ?? (typeof document !== 'undefined' ? document.body : null))
        setOpen(true)
        window.setTimeout(() => searchRef.current?.focus?.(), 0)
      }

      const q = query.trim()
      const tocHits = useMemo(() => (q === '' ? [] : rows.filter(row => localHit(addressLabel(source, row, lang), q))), [q, rows, source, lang])
      const bookmarkHits = useMemo(() => (q === '' ? [] : bookmarks.filter(item => localHit(item.title, q))), [q, bookmarks])
      const anyHits = tocHits.length + bookmarkHits.length + textHits.length > 0
      const groupRow = (row, level) => {
        const rowLabel = addressLabel(source, row, lang)
        const bookPage = bookPageOf(pagesRange, row.page)
        const selected = selectedId === row.id
        const currentRow = current !== null && current.id === row.id
        if (row.type === 'section') {
          const isOpen = expanded.has(row.id)
          return h('button', {
            key: row.id,
            type: 'button',
            className: 'md-index-row md-index-section',
            'data-level': String(level),
            'data-selected': selected ? 'true' : 'false',
            'data-current': currentRow ? 'true' : 'false',
            'aria-expanded': isOpen ? 'true' : 'false',
            'aria-pressed': selected ? 'true' : 'false',
            title: `${rowLabel} · ${format('bookmarkPage', { page: row.page })}${bookPage === 0 ? '' : ` · p${bookPage}`}`,
            onClick: () => {
              setSelectedId(row.id)
              setExpanded(previous => {
                const next = new Set(previous)
                if (next.has(row.id)) next.delete(row.id)
                else next.add(row.id)
                return next
              })
            },
            onDoubleClick: () => jump(row),
            onKeyDown: event => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              jump(row)
            },
          },
            h('span', { className: 'md-index-caret', 'aria-hidden': true }, isOpen ? '▾' : '▸'),
            h('span', { className: 'md-index-row-title' }, rowLabel),
            h('span', { className: 'md-index-row-page' }, `p${bookPage === 0 ? row.page : bookPage}`))
        }
        return h('button', {
          key: row.id,
          type: 'button',
          className: 'md-index-row md-index-item',
          'data-level': String(level),
          'data-selected': selected ? 'true' : 'false',
          'data-current': currentRow ? 'true' : 'false',
          'aria-pressed': selected ? 'true' : 'false',
          title: `${rowLabel} · ${format('bookmarkPage', { page: row.page })}`,
          onClick: () => setSelectedId(row.id),
          onDoubleClick: () => jump(row),
          onKeyDown: event => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            jump(row)
          },
        },
          h('span', { className: 'md-index-row-title' }, rowLabel),
          h('span', { className: 'md-index-row-page' }, `p${bookPage === 0 ? row.page : bookPage}`))
      }
      const searchResults = q === ''
        ? null
        : h('div', { className: 'md-index-results' },
          tocHits.slice(0, 20).map(row => h('button', {
            key: `toc-${row.id}`, type: 'button', className: 'md-index-result',
            onClick: () => jump(row),
          },
            h('span', { className: 'md-index-result-tag' }, format('indexTocTag')),
            h('span', { className: 'md-index-result-text' }, addressLabel(source, row, lang)),
            h('span', { className: 'md-index-row-page' }, `p${row.page}`))),
          bookmarkHits.slice(0, 20).map(item => h('button', {
            key: `bm-${item.id}`, type: 'button', className: 'md-index-result',
            onClick: () => jump({ ...item, id: item.id }),
          },
            h('span', { className: 'md-index-result-tag' }, format('indexBookmarkTag')),
            h('span', { className: 'md-index-result-text' }, item.title),
            h('span', { className: 'md-index-row-page' }, `p${item.page}`))),
          textHits.map((hit, index) => h('button', {
            key: `tx-${hit.page}-${index}`, type: 'button', className: 'md-index-result md-index-result-text-hit',
            onClick: () => jump({ page: hit.page, title: hit.snippet }),
          },
            h('span', { className: 'md-index-result-tag' }, format('indexTextTag')),
            h('span', { className: 'md-index-result-text' }, hit.snippet),
            h('span', { className: 'md-index-row-page' }, `p${hit.page}`))),
          searching
            ? h('p', { className: 'md-index-note', role: 'status' }, format('indexSearching'))
            : anyHits ? null : h('div', { className: 'md-index-empty' },
              h('p', null, format('indexEmptySearch')),
              searchSource === 'none' ? h('p', { className: 'md-index-note' }, format('indexSearchNoText')) : null))

      const bookmarkPanel = h('div', { className: 'md-index-bookmarks' },
        h('div', { className: 'md-index-add' },
          h('input', {
            className: 'md-index-input', value: titleDraft,
            placeholder: format('bookmarkDefaultTitle', { page }),
            'aria-label': format('bookmarkTitleLabel'),
            onChange: event => setTitleDraft(event.target.value),
            onKeyDown: event => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              void addBookmark()
            },
          }),
          h('button', {
            type: 'button', className: 'md-index-add-btn', disabled: bookmarkBusy,
            onClick: () => { void addBookmark() },
          }, format('indexBookmarkAdd'))),
        bookmarkError === '' ? null : h('p', { className: 'md-index-error', role: 'alert' }, `${format('bookmarkSaveFailed')}${bookmarkError}`),
        bookmarks.length === 0
          ? h('div', { className: 'md-index-empty' }, h('p', null, format('bookmarksEmpty')))
          : h('div', { className: 'md-index-list' }, bookmarks.map(item => editingId === item.id
            ? h('div', { key: item.id, className: 'md-index-row md-index-bookmark-edit', 'data-level': '0' },
              h('input', {
                className: 'md-index-input', value: renameDraft,
                'aria-label': format('indexRenameLabel'),
                onChange: event => setRenameDraft(event.target.value),
                onKeyDown: event => {
                  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setEditingId('') }
                  if (event.key === 'Enter') { event.preventDefault(); void commitRename() }
                },
              }),
              h('button', { type: 'button', className: 'md-index-icon-btn', disabled: bookmarkBusy, title: format('indexSave'), onClick: () => { void commitRename() } }, '✓'),
              h('button', { type: 'button', className: 'md-index-icon-btn', disabled: bookmarkBusy, title: format('indexCancel'), onClick: () => setEditingId('') }, '×'))
            : h('div', {
              key: item.id, className: 'md-index-row md-index-bookmark', 'data-level': '0',
              'data-selected': selectedId === item.id ? 'true' : 'false',
            },
              h('button', {
                type: 'button', className: 'md-index-row-main',
                'aria-pressed': selectedId === item.id ? 'true' : 'false',
                onClick: () => setSelectedId(item.id),
                onDoubleClick: () => jump({ ...item, id: item.id }),
                onKeyDown: event => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  jump({ ...item, id: item.id })
                },
              },
                h('span', { className: 'md-index-row-title' }, item.title),
                h('span', { className: 'md-index-row-page' }, `p${item.page}`)),
              h('button', {
                type: 'button', className: 'md-index-icon-btn', disabled: bookmarkBusy,
                title: format('indexRename'), 'aria-label': format('indexRename'),
                onClick: () => { setEditingId(item.id); setRenameDraft(item.title) },
              }, '✎'),
              h('button', {
                type: 'button', className: 'md-index-icon-btn', disabled: bookmarkBusy,
                title: format('bookmarkDelete'), 'aria-label': format('bookmarkDelete'),
                onClick: () => { void persistBookmarks(bookmarks.filter(entry => entry.id !== item.id)) },
              }, '×')))))

      const tocPanel = groups.length === 0
        ? h('div', { className: 'md-index-empty' }, h('p', null, format('indexEmptyToc')))
        : h('div', { className: 'md-index-list' }, groups.map(group => h('div', { key: group.key, className: 'md-index-group' },
          group.section === null ? null : groupRow(group.section, 0),
          group.section === null || expanded.has(group.section.id)
            ? group.items.map(item => groupRow(item, 1))
            : null)))

      const drawer = open && portalNode !== null
        ? createPortal(h('aside', {
          className: 'md-index-drawer', role: 'dialog', 'aria-label': format('indexTitle'),
        },
          h('div', { className: 'md-index-head' },
            h('span', { className: 'md-index-title' }, format('indexTitle')),
            h('button', {
              type: 'button', className: 'md-index-icon-btn md-index-close',
              title: format('indexClose'), 'aria-label': format('indexClose'),
              onClick: () => { setOpen(false); triggerRef.current?.focus?.() },
            }, '×')),
          h('div', { className: 'md-index-search' },
            h('input', {
              ref: searchRef, className: 'md-index-input md-index-search-input', type: 'search',
              value: query, placeholder: format('indexSearchPlaceholder'),
              'aria-label': format('indexSearchPlaceholder'),
              onChange: event => setQuery(event.target.value),
            })),
          q === ''
            ? h('div', { className: 'md-index-tabs', role: 'tablist', 'aria-label': format('indexTitle') },
              h('button', {
                type: 'button', role: 'tab', className: 'md-index-tab', 'data-on': tab === 'toc' ? 'true' : 'false',
                'aria-selected': tab === 'toc' ? 'true' : 'false', onClick: () => setTab('toc'),
              }, format('indexTabToc')),
              h('button', {
                type: 'button', role: 'tab', className: 'md-index-tab', 'data-on': tab === 'bookmarks' ? 'true' : 'false',
                'aria-selected': tab === 'bookmarks' ? 'true' : 'false', onClick: () => setTab('bookmarks'),
              }, format('indexTabBookmarks')))
            : null,
          h('div', { className: 'md-index-body' },
            q !== '' ? searchResults : tab === 'bookmarks' ? bookmarkPanel : tocPanel),
          q === '' && tab === 'toc' && groups.length > 0
            ? h('p', { className: 'md-index-hint' }, format('indexJumpHint'))
            : null), portalNode)
        : null

      return h('span', { className: 'md-index-wrap' },
        h('button', {
          ref: triggerRef,
          type: 'button',
          className: 'md-btn md-btn-small md-icon-btn md-index-trigger',
          title: format('indexToggle'), 'aria-label': format('indexToggle'),
          'aria-haspopup': 'dialog', 'aria-expanded': open ? 'true' : 'false',
          disabled: !enabled,
          onClick: toggle,
        }, h('svg', {
          viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
        }, ICON_PATHS.map((d, index) => h('path', { key: String(index), d })))),
        drawer)
    }

export { IndexDrawer, groupIndexRows, currentSectionOf }
