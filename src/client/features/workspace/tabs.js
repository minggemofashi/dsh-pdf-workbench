/**
 * The workspace tab strip and the view switch.
 *
 * 1.2 keeps the single-column reader exactly as it was and adds two pieces of
 * chrome below its top bar: one tab per open document of this chapter (the
 * chapter PDF, produced PDFs) and a `视图` button that will switch to the split
 * layout in 1.3. The tab strip reads the per-chapter layout from
 * `features/workspace/layout.js`; page, zoom and scroll stay with the reader
 * that is showing the document.
 * @module dsh-pdf-workbench/client/features/workspace/tabs
 */

import { LAYOUT_SINGLE, LAYOUT_SPLIT, chapterLayout, chapterOwnerOf, dispatchWorkspace, getWorkspace, layoutKey, layoutTabId, layoutTabOfDocument, layoutTabTarget, subscribeWorkspace, tabChapterOf } from './layout.js'
import { addonProviderOf, useAddonTabRevision } from './addon-registry.js'
import { TabItem, useTabDrag } from './tab-drag.js'
import { annotIcon } from '../reader/icons.js'
import { KitButton } from '../../shared/kit.js'
import { format, useT } from '../../shared/locale.js'
import { h, useCallback, useEffect, useRef, useState } from '../../shared/react.js'
import { TEXTBOOK_EXERCISES_LABEL, TEXTBOOK_EXERCISES_TAB } from '../../shared/textbook.js'
import { createPortal } from 'react-dom'

    /**
     * One chapter's layout, re-read whenever any part of the workspace changes.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {object} the chapter layout (the empty chapter when unknown).
     */
    function useChapterLayout(bookId, code) {
      const key = layoutKey(bookId, code)
      const [chapter, setChapter] = useState(() => chapterLayout(getWorkspace(), key))
      useEffect(() => {
        setChapter(chapterLayout(getWorkspace(), key))
        return subscribeWorkspace(next => setChapter(chapterLayout(next, key)))
      }, [key])
      return chapter
    }

    /**
     * The name a tab shows. The chapter tab is the chapter title; a foreign
     * chapter's PDF (P3 W1) shows the title stored with the tab, or its code;
     * a produced PDF or HTML (S2b) drops its extension; the notebook (B1) is
     * the chapter's notes page, named by the reader's own word for it; the rest
     * use the reader's own words.
     * @param {{ kind: string, name?: string, bookId?: string, code?: string, title?: string }} tab - the tab.
     * @param {string} title - the chapter title.
     * @returns {string} the label.
     */
    function tabLabel(tab, title) {
      if (tab.kind === 'reader') {
        if (typeof tab.title === 'string' && tab.title !== '') return tab.title
        const owner = tabChapterOf(tab)
        if (owner !== null) return owner.code
        return title === '' ? format('pdfLabel') : title
      }
      if (tab.kind === 'translated') return format('translatedLabel')
      if (tab.kind === 'blank') return format('blankTitle')
      if (tab.kind === 'chat') return format('chatTabLabel')
      if (tab.kind === 'notebook') return format('noteGroup')
      if (tab.kind === 'html' && tab.name === TEXTBOOK_EXERCISES_TAB) return TEXTBOOK_EXERCISES_LABEL
      // An add-on tab (D3, 2026-12-19) is named by the companion that
      // registered its provider. A tab restored before the companion loads (or
      // left behind after it was disabled) falls back to the title stored with
      // the tab, then to the generic add-on word: it is still a tab and can
      // still be closed, never a blank label.
      if (tab.kind === 'addon') {
        const provider = addonProviderOf(tab.name)
        const label = provider !== null && typeof provider.label === 'string' ? provider.label.trim() : ''
        if (label !== '') return label
        if (typeof tab.title === 'string' && tab.title.trim() !== '') return tab.title.trim()
        return format('addonTabFallback')
      }
      return tab.name === undefined ? format('pdfLabel') : tab.name.replace(/\.(?:pdf|html)$/iu, '')
    }

    /**
     * The short title a produced page shows at the top of the workspace:
     * drop the extension and the book / chapter prefix the artifact name
     * carries, so `书 第十八章 … 习题二 解答.html` reads `习题二 解答`.
     * @param {string} name - the file name.
     * @param {{ title?: string, bookTitle?: string }} base - the chapter around it.
     * @returns {string} the short title (the stem when nothing is left).
     */
    function shortProductLabel(name, base) {
      if (name === TEXTBOOK_EXERCISES_TAB) return TEXTBOOK_EXERCISES_LABEL
      const stem = String(name === null || name === undefined ? '' : name).replace(/\.(?:pdf|html)$/iu, '')
      let label = stem
      const around = base !== null && typeof base === 'object' ? base : {}
      const book = typeof around.bookTitle === 'string' ? around.bookTitle.trim() : ''
      const chapter = typeof around.title === 'string' ? around.title.trim() : ''
      if (book !== '' && label.startsWith(book)) label = label.slice(book.length).replace(/^[\s·•\-—_：:]+/u, '')
      if (chapter !== '' && label.startsWith(chapter)) label = label.slice(chapter.length).replace(/^[\s·•\-—_：:]+/u, '')
      label = label.trim()
      return label === '' ? stem : label
    }

    /**
     * The title and subtitle of the page the reader is focused on (2026-12-16):
     * a chapter PDF reads its chapter title, a produced page reads its short
     * product title, and notebook / chat / blank read their own tab names.
     * An owned blank (another chapter's worksheet) keeps that chapter's title
     * in the subtitle, so `白纸` still says which chapter it belongs to.
     * @param {{ kind?: string, name?: string, bookId?: string, code?: string, title?: string } | null | undefined} tab - the focused pane's lit tab.
     * @param {{ bookId?: string, code?: string, title?: string, bookTitle?: string }} base - the workspace chapter.
     * @param {Array<{ code?: string, title?: string }>} [chapters] - the book's chapter rows (owner-title lookup).
     * @returns {{ title: string, subtitle: string, chapterTitle: string, owner: { bookId: string, code: string } | null }} the display strings.
     */
    function tabDisplayOf(tab, base, chapters) {
      const around = base !== null && typeof base === 'object' ? base : {}
      const bookTitle = typeof around.bookTitle === 'string' ? around.bookTitle : ''
      const baseTitle = typeof around.title === 'string' && around.title !== '' ? around.title : format('pdfLabel')
      const rows = Array.isArray(chapters) ? chapters : []
      const rowTitleOf = owner => {
        const row = rows.find(item => item !== null && typeof item === 'object' && String(item.code) === String(owner.code))
        return row !== undefined && typeof row.title === 'string' ? row.title : ''
      }
      if (tab === null || typeof tab !== 'object') {
        return { title: baseTitle, subtitle: bookTitle, chapterTitle: typeof around.title === 'string' ? around.title : '', owner: null }
      }
      if (tab.kind === 'reader') {
        const owner = tabChapterOf(tab)
        if (owner === null) {
          return { title: baseTitle, subtitle: bookTitle, chapterTitle: typeof around.title === 'string' ? around.title : '', owner: null }
        }
        const own = typeof tab.title === 'string' && tab.title.trim() !== '' ? tab.title.trim() : ''
        const title = own !== '' ? own : (rowTitleOf(owner) || owner.code)
        return { title, subtitle: bookTitle, chapterTitle: title, owner }
      }
      const owner = chapterOwnerOf(tab)
      let chapterTitle = typeof around.title === 'string' ? around.title : ''
      if (owner !== null) {
        const own = typeof tab.title === 'string' && tab.title.trim() !== '' ? tab.title.trim() : ''
        chapterTitle = rowTitleOf(owner) || own || owner.code
      }
      let title
      if (tab.kind === 'translated') title = format('translatedLabel')
      else if (tab.kind === 'blank') title = format('blankTitle')
      else if (tab.kind === 'chat') title = format('chatTabLabel')
      else if (tab.kind === 'notebook') title = format('noteGroup')
      else if (tab.kind === 'html' || tab.kind === 'note') title = shortProductLabel(tab.name, { ...around, title: chapterTitle })
      else title = tabLabel(tab, baseTitle)
      const subtitle = [chapterTitle, bookTitle].filter(item => typeof item === 'string' && item !== '').join(' · ')
      return { title: title === '' ? baseTitle : title, subtitle, chapterTitle, owner }
    }

    /**
     * The tab a strip should light after the active one closes when some tabs
     * cannot be shown in the single layout (`blank`, `chat`): the reducer's
     * choice when it can be shown, otherwise the nearest showable tab to its
     * right, then the nearest to its left.
     * @param {Array<object>} tabs - the pane's tabs.
     * @param {number} active - the index the reducer chose.
     * @param {Function} showable - whether one tab can be shown here.
     * @returns {number} the index, or -1 when none can be shown.
     */
    function showableIndex(tabs, active, showable) {
      if (!Array.isArray(tabs) || tabs.length === 0) return -1
      const wanted = Math.min(Math.max(0, Number.isInteger(active) ? active : 0), tabs.length - 1)
      if (showable(tabs[wanted])) return wanted
      for (let index = wanted + 1; index < tabs.length; index += 1) {
        if (showable(tabs[index])) return index
      }
      for (let index = wanted - 1; index >= 0; index -= 1) {
        if (showable(tabs[index])) return index
      }
      return -1
    }

    /**
     * The tab strip under the reader's top bar: one entry per open document of
     * the focused pane, with the active one lit. Clicking a tab opens that
     * document (or shows the notebook, B1); `×` closes it. Closing the last tab
     * leaves the reader.
     *
     * Only tabs this column can draw are shown: `blank` and `chat` describe
     * split-pane content (P1.5b/P2), so the single layout has no place for
     * them. A `notebook` (B1) is the chapter's saved notes page and an `html`
     * (S2b, 2026-12-16) is a produced screen page; the column draws both in
     * place of the document. The hidden kinds stay in the stored record, so
     * entering the split brings them back.
     * @param {{
     *   bookId: string, code: string, title: string, bookTitle: string,
     *   name: string, variant: string, page: number,
     *   onOpen: Function, onCloseReader: Function, onOpenNotebook?: Function,
     * }} props - the open document, the reader's verbs and the notebook's entry.
     * @returns {import('react').ReactElement} the strip.
     */
    function WorkspaceTabs(props) {
      useT()
      // A restored add-on tab may render before its companion registers a
      // provider; the revision re-reads the label as soon as that happens.
      useAddonTabRevision()
      const chapter = useChapterLayout(props.bookId, props.code)
      const key = layoutKey(props.bookId, props.code)
      const paneIndex = chapter.focus === 1 ? 1 : 0
      const pane = chapter.panes[paneIndex]
      // Pages of documents the reader is not showing right now. This is the
      // pane's own memory (the contract keeps pages out of the layout), so a
      // switch back lands where it was read; unset documents fall back to the
      // chapter's stored page. The chapter is part of the key: one reader tab
      // id must not carry c04's page into c05.
      const pages = useRef(new Map())
      const documentTab = layoutTabOfDocument({ name: props.name, variant: props.variant })
      const documentId = layoutTabId(documentTab)
      const pageKey = tab => `${props.bookId}|${props.code}|${layoutTabId(tab)}`
      // The reader's own document, as this strip last followed it. The first
      // look at a chapter is a restore: a notebook the record lights is what
      // the page is showing (B1), so the document tab must not take the
      // activation back. A later change of the reader's document is a real
      // jump (the right column, a history step) and is followed as before; a
      // pane switch with nothing new to follow is no reason to steal a tab.
      const followed = useRef({ key: '', documentId: '' })
      // Keep the open document in the strip. A restored reader or a jump from
      // the right column also opens a document without touching the tabs, so
      // the strip follows the reader instead of the other way round.
      useEffect(() => {
        if (key === '') return
        const before = followed.current
        const first = before.key !== key
        const changed = before.documentId !== documentId
        followed.current = { key, documentId }
        if (!first && !changed) return
        const live = chapterLayout(getWorkspace(), key).panes[paneIndex]
        const lit = live.tabs[live.active]
        if (first && lit !== undefined && lit.kind === 'notebook') return
        // The 100% column draws an HTML tab itself now. Opening an HTML page
        // also re-states the reader's PDF behind it, so a later documentId
        // change must not steal the lit tab back to the PDF.
        if (lit !== undefined && lit.kind === 'html') return
        // The same holds for an add-on stage (D3): the main column draws it
        // directly, so the PDF behind it must not take the light back.
        if (lit !== undefined && lit.kind === 'addon') return
        dispatchWorkspace({ type: 'openTab', chapter: key, pane: paneIndex, tab: documentTab })
      }, [key, paneIndex, documentTab.kind, documentTab.name])
      const base = {
        bookId: props.bookId,
        code: props.code,
        title: props.title,
        bookTitle: props.bookTitle,
      }
      // A blank/chat tab has no reader target, so the single layout cannot
      // show it; it stays stored for the split (P1.5b). The notebook and a
      // produced HTML page are drawn by the reader where the document would be.
      const showable = tab => tab.kind === 'notebook' || tab.kind === 'html' || tab.kind === 'addon' || layoutTabTarget(tab, base) !== null
      const shown = pane.tabs
        .map((tab, index) => ({ tab, index }))
        .filter(entry => showable(entry.tab))
      const shownActive = pane.tabs[pane.active] === undefined || !showable(pane.tabs[pane.active]) ? -1 : pane.active
      // Reorder the shown tabs by dragging (T-20261211-01): the drop is one
      // `moveTab` on release, and a click the drag leaves behind is swallowed.
      const drag = useTabDrag({
        items: shown,
        enabled: shown.length > 1,
        onMove: (from, to) => dispatchWorkspace({ type: 'moveTab', chapter: key, pane: paneIndex, from, to }),
      })
      // Rebuild the callbacks when the chapter or the open document changes,
      // not on every render: the strip is a child of the scrolling reader.
      const identity = `${props.bookId}|${props.code}|${props.title}|${props.bookTitle}`
      const activate = useCallback(index => {
        if (index === pane.active) return
        const tab = pane.tabs[index]
        if (tab === undefined) return
        // Remember where the document being left was read whichever way the
        // user leaves it: closing the notebook returns to that same page.
        pages.current.set(pageKey(documentTab), props.page)
        if (tab.kind === 'notebook') {
          // The notebook is a tab, not a reader document (B1): lighting it is
          // the whole switch — the page draws it from the layout, and the
          // document being read, its page and its ink stay where they were.
          dispatchWorkspace({ type: 'activateTab', chapter: key, pane: paneIndex, index })
          if (typeof props.onOpenNotebook === 'function') props.onOpenNotebook()
          return
        }
        if (tab.kind === 'html') {
          // The column derives the HTML iframe stage from the lit tab, like
          // the notebook; the PDF behind it keeps its page and ink.
          dispatchWorkspace({ type: 'activateTab', chapter: key, pane: paneIndex, index })
          return
        }
        if (tab.kind === 'addon') {
          // An add-on page is a main-column stage like HTML (D3): lighting the
          // tab is the whole switch; the PDF behind it keeps its page and ink.
          dispatchWorkspace({ type: 'activateTab', chapter: key, pane: paneIndex, index })
          return
        }
        const target = layoutTabTarget(tab, base)
        if (target === null) return
        // Light the tab before the reader swaps documents, so the strip does
        // not show the old tab while the new one loads.
        dispatchWorkspace({ type: 'activateTab', chapter: key, pane: paneIndex, index })
        const saved = pages.current.get(pageKey(tab))
        if (typeof saved === 'number' && saved > 0) target.page = saved
        props.onOpen(target)
      }, [identity, key, paneIndex, documentId, pane, props.page])
      const close = useCallback((event, index) => {
        if (event !== null && event !== undefined && typeof event.stopPropagation === 'function') event.stopPropagation()
        const tab = pane.tabs[index]
        if (tab === undefined) return
        const wasActive = index === pane.active
        if (wasActive) pages.current.delete(pageKey(tab))
        dispatchWorkspace({ type: 'closeTab', chapter: key, pane: paneIndex, index })
        if (!wasActive) return
        // The reducer already picked the neighbour; open whatever is lit now.
        const after = chapterLayout(getWorkspace(), key)
        const nextPane = after.panes[paneIndex]
        const nextIndex = showableIndex(nextPane.tabs, nextPane.active, showable)
        if (nextIndex < 0) {
          if (typeof props.onCloseReader === 'function') props.onCloseReader()
          return
        }
        const nextTab = nextPane.tabs[nextIndex]
        if (nextTab.kind === 'notebook') {
          // The notebook took the light (B1): the page shows it, so the reader
          // keeps its document instead of opening a stale one.
          if (typeof props.onOpenNotebook === 'function') props.onOpenNotebook()
          return
        }
        if (nextTab.kind === 'html') {
          if (nextIndex !== nextPane.active) {
            dispatchWorkspace({ type: 'activateTab', chapter: key, pane: paneIndex, index: nextIndex })
          }
          return
        }
        if (nextTab.kind === 'addon') {
          // The add-on stage takes the main column without touching the PDF.
          if (nextIndex !== nextPane.active) {
            dispatchWorkspace({ type: 'activateTab', chapter: key, pane: paneIndex, index: nextIndex })
          }
          return
        }
        const target = layoutTabTarget(nextTab, base)
        if (target === null) {
          // A kind this slice cannot show (blank/chat are P1/P3): leaving the
          // closed document on screen would lie about the strip, so leave the
          // reader instead.
          if (typeof props.onCloseReader === 'function') props.onCloseReader()
          return
        }
        const saved = pages.current.get(pageKey(nextTab))
        if (typeof saved === 'number' && saved > 0) target.page = saved
        props.onOpen(target)
      }, [identity, key, pane, paneIndex])
      if (shown.length === 0) return null
      return h('div', { ...drag.rootProps, className: 'md-workspace-tabs', role: 'tablist', 'aria-label': format('workspaceTabs') },
        shown.map(({ tab, index }, position) => {
          const label = tabLabel(tab, props.title)
          const active = index === shownActive
          return h(TabItem, {
            key: layoutTabId(tab),
            label,
            index,
            active,
            dragging: drag.draggingIndex === index,
            drop: drag.dropAt(position),
            onActivate: () => {
              if (drag.consumeClick()) return
              activate(index)
            },
            onClose: event => close(event, index),
          })
        }))
    }

    /**
     * The `＋` menu at the end of the 100% tab strip (boss 2026-12-10 19:0x):
     * `开始聊天` and `白纸` moved off the reader's top bar into one menu. The
     * button follows the last tab and scrolls with the strip, so the menu is
     * portaled to the reader (outside the scrolling row) and placed under the
     * button; otherwise the row's overflow would clip it.
     * A missing verb hides its row, and with neither verb the button does not
     * render at all.
     * @param {{ onStartChat?: Function, onNewBlank?: Function, onOpenTextbook?: Function }} props - the
     *   actions the menu may offer.
     * @returns {import('react').ReactElement|null} the button and its menu.
     */
    function TabAddMenu(props) {
      useT()
      const [open, setOpen] = useState(false)
      const [menuAt, setMenuAt] = useState(null)
      const addRef = useRef(null)
      useEffect(() => {
        if (!open) return undefined
        const close = () => setOpen(false)
        const onPointerDown = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-workspace-add-wrap, .md-workspace-add-menu') !== null) return
          close()
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          close()
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        // The button scrolls with the strip: an open menu would drift away
        // from it, so any scroll or resize puts the menu away.
        document.addEventListener('scroll', close, true)
        window.addEventListener('resize', close)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          document.removeEventListener('scroll', close, true)
          window.removeEventListener('resize', close)
        }
      }, [open])
      const startChat = typeof props.onStartChat === 'function' ? props.onStartChat : null
      const newBlank = typeof props.onNewBlank === 'function' ? props.onNewBlank : null
      const openTextbook = typeof props.onOpenTextbook === 'function' ? props.onOpenTextbook : null
      if (startChat === null && newBlank === null && openTextbook === null) return null
      const reader = addRef.current === null || typeof addRef.current.closest !== 'function'
        ? null
        : addRef.current.closest('.md-reader')
      const toggleMenu = () => {
        if (open) {
          setOpen(false)
          return
        }
        const node = addRef.current
        const target = node === null || typeof node.closest !== 'function' ? null : node.closest('.md-reader')
        if (node === null || target === null) return
        const box = node.getBoundingClientRect()
        const frame = target.getBoundingClientRect()
        setMenuAt({
          top: Math.round(box.bottom - frame.top + 4),
          left: Math.round(Math.max(8, Math.min(box.left - frame.left, frame.width - 196))),
        })
        setOpen(true)
      }
      const pick = action => {
        setOpen(false)
        action()
      }
      const menu = open && menuAt !== null && reader !== null
        ? createPortal(h('div', {
          className: 'md-pane-menu md-workspace-add-menu',
          role: 'menu',
          'aria-label': format('workspacePaneAdd'),
          style: { top: menuAt.top, left: menuAt.left, right: 'auto' },
        },
          startChat === null
            ? null
            : h('button', {
              type: 'button',
              className: 'md-view-row',
              role: 'menuitem',
              onClick: () => pick(startChat),
            }, format('chatStart')),
          openTextbook === null
            ? null
            : h('button', {
              type: 'button',
              className: 'md-view-row',
              role: 'menuitem',
              title: TEXTBOOK_EXERCISES_LABEL,
              onClick: () => pick(openTextbook),
            }, TEXTBOOK_EXERCISES_LABEL),
          newBlank === null
            ? null
            : h('button', {
              type: 'button',
              className: 'md-view-row',
              role: 'menuitem',
              title: format('blankNewHint'),
              onClick: () => pick(newBlank),
            }, format('blankNew'))), reader)
        : null
      return h('span', { className: 'md-workspace-add-wrap' },
        h('button', {
          ref: addRef,
          type: 'button',
          className: 'md-pane-add md-workspace-add',
          title: format('workspacePaneAdd'),
          'aria-label': format('workspacePaneAdd'),
          'aria-haspopup': 'menu',
          'aria-expanded': open ? 'true' : 'false',
          onClick: toggleMenu,
        }, '＋'),
        menu)
    }

    /**
     * The `视图` switch: one row per layout, the current one lit.
     *
     * Choosing the other layout is the caller's move, not a store write: going
     * from one page to the split has to put the open document in the left pane
     * first, and coming back has to hand the focused pane's document (and its
     * page) to the reader. This component reports the pick and leaves that
     * hand-over to `app/panes/reader.js`; without a caller it only stores the
     * choice.
     * @param {{ bookId: string, code: string, onPick?: Function }} props - the
     *   chapter whose layout this switch edits, and the hand-over.
     * @returns {import('react').ReactElement} the button and its menu.
     */
    function ViewMenu(props) {
      useT()
      const [open, setOpen] = useState(false)
      const chapter = useChapterLayout(props.bookId, props.code)
      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-view-control') !== null) return
          setOpen(false)
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [open])
      const pick = (mode, pane) => {
        setOpen(false)
        const same = mode === chapter.layout
        if (same && pane === undefined) return
        if (typeof props.onPick === 'function') {
          props.onPick(mode, pane)
          return
        }
        const key = layoutKey(props.bookId, props.code)
        if (!same) dispatchWorkspace({ type: 'setLayout', chapter: key, layout: mode })
        if (mode === LAYOUT_SPLIT && (pane === 0 || pane === 1)) {
          dispatchWorkspace({ type: 'focusPane', chapter: key, pane })
        }
      }
      const splitActive = chapter.layout === LAYOUT_SPLIT
      const focusedPane = splitActive ? chapter.focus : -1
      const half = (pane, labelKey) => h('button', {
        type: 'button',
        className: 'md-view-half',
        'data-focus': focusedPane === pane ? 'true' : undefined,
        title: `${format('workspaceViewSplit')} · ${format(labelKey)}`,
        'aria-label': `${format('workspaceViewSplit')} · ${format(labelKey)}`,
        onClick: () => pick(LAYOUT_SPLIT, pane),
      }, h('span', { className: 'md-view-page', 'aria-hidden': true }))
      return h('span', { className: 'md-view-control' },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-icon-btn md-view-toggle',
          title: format('workspaceView'),
          'aria-label': format('workspaceView'),
          'aria-haspopup': 'menu',
          'aria-expanded': open ? 'true' : 'false',
          onClick: () => setOpen(value => !value),
        }, annotIcon('M3 5h18v14H3zM5 7.5h6v9H5zM13 7.5h6v9h-6z', 17)),
        open
          ? h('div', { className: 'md-view-menu', role: 'menu', 'aria-label': format('workspaceView') },
            h('div', { className: 'md-view-thumbs' },
              h('button', {
                type: 'button',
                className: 'md-view-thumb',
                role: 'menuitemradio',
                'aria-checked': chapter.layout === LAYOUT_SINGLE ? 'true' : 'false',
                'data-active': chapter.layout === LAYOUT_SINGLE ? 'true' : undefined,
                title: format('workspaceViewSingle'),
                'aria-label': format('workspaceViewSingle'),
                onClick: () => pick(LAYOUT_SINGLE),
              },
                h('span', { className: 'md-view-figure', 'aria-hidden': true },
                  h('span', { className: 'md-view-page' })),
                h('span', { className: 'md-view-caption' }, format('workspaceViewSingle'))),
              // One picture, two click regions: the left and right pane of the
              // split. Clicking a half switches to the split and focuses it.
              h('div', {
                className: 'md-view-thumb md-view-thumb-split',
                role: 'group',
                title: format('workspaceViewSplitHint'),
                'aria-label': format('workspaceViewSplit'),
                'data-active': splitActive ? 'true' : undefined,
              },
                h('span', { className: 'md-view-figure md-view-figure-split' },
                  half(0, 'workspaceViewSplitLeft'),
                  half(1, 'workspaceViewSplitRight')),
                h('span', { className: 'md-view-caption' }, format('workspaceViewSplit')))))
          : null)
    }

export {
  useChapterLayout,
  tabLabel,
  shortProductLabel,
  tabDisplayOf,
  showableIndex,
  WorkspaceTabs,
  TabAddMenu,
  ViewMenu,
}
