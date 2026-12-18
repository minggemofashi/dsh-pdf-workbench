/**
 * The shelf surface: the book grid, its collection cards, and the two small
 * dialogs the shelf opens (name, pick a shelf).
 *
 * The view itself comes from `view.js` (membership, counts, order) and the
 * covers from `cover.js`; these components only render that data and raise the
 * callbacks the workbench owns.
 * @module dsh-pdf-workbench/client/features/shelf/shelf
 */

import React from 'react'
import { bookPageTotal } from '../../shared/books.js'
import { KitButton, KitInput, KitModal } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useRef, useState } from '../../shared/react.js'
import { StudyHeatmapCard } from '../heatmap/card.js'
import { CoverView } from './cover.js'
import { BookRenameDialog } from './rename.js'
import { displayTopOrder } from './view.js'

    /**
     * One book card on the shelf.
     * @param {{ book: object, onOpen: (id: string) => void, registerRef: Function, selected?: boolean, dragging?: boolean, onSelect: (id: string) => void, onContextMenu?: Function, hasCover?: boolean, generated?: boolean }} props - book row, opener, focus ref, selection/drag state, the toggle and context-menu verbs, and the cover facts.
     * @returns {import('react').ReactElement} the card.
     */
    function BookCard(props) {
      const book = props.book
      const onContextMenu = props.onContextMenu
      const clickTimer = useRef(null)
      const chapters = Array.isArray(book.chapters) ? book.chapters.length : 0
      const sub = book.whole === true
        ? `${format('wholeBadge')} · ${format('wholeHint')}`
        : [book.author, format('chapters', { n: chapters })].filter(item => item !== '').join(' · ')
      return h(KitButton, {
        type: 'button',
        className: props.selected ? 'md-card md-card-selected' : 'md-card',
        'data-book-id': book.id,
        'data-dragging': props.dragging === true ? 'true' : undefined,
        draggable: false,
        onDragStart: event => event.preventDefault(),
        onClick: () => {
          // A single click toggles selection, but wait briefly: a second click is
          // "open the book", and must not flash the selection first.
          if (clickTimer.current !== null) {
            window.clearTimeout(clickTimer.current)
            clickTimer.current = null
            props.onOpen(book.id)
            return
          }
          clickTimer.current = window.setTimeout(() => {
            clickTimer.current = null
            props.onSelect(book.id)
          }, 220)
        },
        onContextMenu: onContextMenu === undefined ? undefined : event => {
          event.preventDefault()
          onContextMenu()
        },
        title: sub === '' ? book.title : `${book.title} · ${sub}`,
        ref: node => props.registerRef(book.id, node),
      },        h(CoverView, { book, hasCover: props.hasCover, generated: props.generated, selected: props.selected === true }),
        h('span', { className: 'md-card-body' },
          h('span', { className: 'md-card-title' }, book.title),
          h('span', { className: 'md-card-sub' }, sub)
        ),
        props.selected ? h('span', { className: 'md-card-check', 'aria-hidden': true }, '✓') : null
      )
    }

    /**
     * A multi-file tile: the "hidden books" folder or a user-made shelf.
     * @param {{ id: string, name: string, count: number, droppable?: boolean, drop?: boolean, draggingTop?: boolean, draggableTop?: boolean, onOpen: Function, onDelete: Function }} props - tile content, drop/drag state and opener. `draggableTop` lets the undeletable general tile join the ordinary top-card order without enabling delete.
     * @returns {import('react').ReactElement} the tile.
     */
    function CollectionCard(props) {
      // The stack's depth follows the shelf's size: one book is a thin volume,
      // sixteen are a thick block. Clamped so a huge shelf still fits the card.
      const depth = props.count <= 1 ? 7 : props.count <= 5 ? 10 : props.count <= 12 ? 14 : props.count <= 30 ? 17 : 20
      // One book is a single volume, two to five are a thin pair, not a fake
      // three-book stack; the count still shows under the tile.
      const shape = props.count <= 1 ? ' md-collection-one' : props.count <= 5 ? ' md-collection-thin' : ''
      return h(KitButton, {
        type: 'button',
        className: `md-collection${shape}`,
        'data-shelf-id': props.droppable === false ? undefined : props.id,
        'data-top-id': props.fixed === true && props.draggableTop !== true ? undefined : props.id,
        'data-top-dragging': props.draggingTop === true ? 'true' : undefined,
        'data-drop': props.drop === true ? 'true' : undefined,
        draggable: false,
        onDragStart: event => event.preventDefault(),
        onClick: props.onOpen,
        onContextMenu: event => {
          event.preventDefault()
          if (props.fixed !== true && typeof props.onDelete === 'function') props.onDelete()
        },
        title: typeof props.hint === 'string' && props.hint !== ''
          ? props.hint
          : `${props.name} · ${format('shelfCount', { n: props.count })} · ${format('shelfDeleteHint')}`,
      },
        h('span', { className: 'md-collection-stack', 'aria-hidden': true, style: { '--stack-depth': `${depth}px` } },
          h('span', { className: 'md-collection-sheet md-sheet-3' }),
          h('span', { className: 'md-collection-sheet md-sheet-2' }),
          h('span', { className: 'md-collection-sheet md-sheet-1' }),
          h('span', { className: 'md-collection-title' }, props.name)
        ),
        h('span', { className: 'md-collection-count' }, typeof props.subtitle === 'string' && props.subtitle !== ''
          ? props.subtitle
          : format('shelfCount', { n: props.count }))
      )
    }

    /**
     * The general-conversation entry is a chat tile, not another volume on the
     * shelf. It keeps the collection grid footprint (3:4 artwork plus subtitle)
     * and the ordinary top-card drag contract, while the preview itself is a
     * pair of message bubbles on the same white paper surface as the heat-map
     * tile. Every colour follows the same light/dark `--pdf-*` tokens as the rest
     * of the shelf.
     * @param {{ id: string, name: string, subtitle: string, hint: string, dragging?: boolean, onOpen: Function }} props - tile copy, drag state and opener.
     * @returns {import('react').ReactElement} the chat-styled shelf tile.
     */
    function GeneralShelfTile(props) {
      const open = () => {
        if (typeof props.onOpen === 'function') props.onOpen()
      }
      return h('div', {
        className: 'md-card md-gen-shelf-tile',
        'data-top-id': props.id,
        'data-top-dragging': props.dragging === true ? 'true' : undefined,
        draggable: false,
        onDragStart: event => event.preventDefault(),
        role: 'button',
        tabIndex: 0,
        onClick: open,
        onKeyDown: event => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          open()
        },
        onContextMenu: event => event.preventDefault(),
        title: props.hint,
        'aria-label': props.name,
      },
        h('span', { className: 'md-cover' },
          h('span', { className: 'md-cover-rule' }),
          h('span', { className: 'md-gen-shelf-tile-title' }, props.name),
          h('span', { className: 'md-gen-shelf-tile-art', 'aria-hidden': true },
            h('span', { className: 'md-gen-shelf-tile-bubbles' },
              h('span', { className: 'md-gen-shelf-tile-bubble is-in' },
                h('span', { className: 'md-gen-shelf-tile-dots' },
                  h('span', { className: 'md-gen-shelf-tile-dot' }),
                  h('span', { className: 'md-gen-shelf-tile-dot' }),
                  h('span', { className: 'md-gen-shelf-tile-dot' }))),
              h('span', { className: 'md-gen-shelf-tile-bubble is-out' },
                h('span', { className: 'md-gen-shelf-tile-line' }),
                h('span', { className: 'md-gen-shelf-tile-line is-short' }))))),
        h('span', { className: 'md-gen-shelf-tile-sub' }, props.subtitle))
    }

    /**
     * The shelf grid, its selection marquee and the per-shelf actions. Which
     * books belong here, which are shown and how many there are arrives as
     * `view` from `shelfView`; this component only renders it and handles the
     * pointer.
     * @param {{ view: object, showWhole: boolean, showLoose: boolean, onToggleWhole: Function, onToggleLoose: Function, cardRefs: object, selected: Set<string>, covers: Set<string>, group: string | null, showAddPdf: boolean, canAddToShelf: boolean, wholeFormApplicable: boolean, wholeFormAllPinned: boolean, onSelect: Function, onToggle: Function, onOpen: Function, registerRef: Function, onOpenGroup: Function, onDeleteGroup: Function, onCreateShelf: Function, onAddToShelf: Function, onHide: Function, onUnhide: Function, onRemoveFromShelf: Function, onWholeForm: Function, onResetWholeForms: Function, onTrashSelected: Function, onClear: Function, onImportPdf?: Function, onOpenHeatmap?: Function, onReorderDrop?: Function, onReorderTop?: (input: { itemId: string, beforeId: string | null, items: string[] }) => void, showHeatmap?: boolean, topOrder?: string[], libraryId?: string, generated?: Set<string>, onRenameBook?: Function, bookRename?: object | null, onRenameClose?: Function, onRenamed?: Function }} props - the view and the workbench's actions.
     * @returns {import('react').ReactElement} the shelf.
     */
    function Shelf(props) {
      const view = props.view
      const onlyId = props.selected.size === 1 ? [...props.selected][0] : ''
      const onlyBook = onlyId === '' || !Array.isArray(view.members)
        ? null
        : view.members.find(item => item !== null && typeof item === 'object' && item.id === onlyId) ?? null
      const onRenameBook = typeof props.onRenameBook === 'function' ? props.onRenameBook : null
      const surfaceRef = useRef(null)
      const startRef = useRef(null)
      const boxRef = useRef(null)
      const [box, setBox] = useState(null)
      // Direct drag: a pointer-down on a book card is pending until it moves
      // 4px; only then does a drag exist and the click after pointer-up get
      // suppressed. Collections are drop targets; the heat map and import
      // tiles deliberately are not.
      const dragRef = useRef(null)
      const [drag, setDrag] = useState(null)
      const topDragRef = useRef(null)
      const [topDrag, setTopDrag] = useState(null)
      const ghostRef = useRef(null)
      const suppressClickRef = useRef(false)
      const boundsOf = () => (surfaceRef.current === null ? null : surfaceRef.current.getBoundingClientRect())
      // Card geometry is measured once when the drag starts (and refreshed a few
      // times a second in case the page scrolls). Re-measuring every pointermove
      // caused layout thrash and made the drop target flicker between neighbours.
      const measureTargets = () => {
        const surface = surfaceRef.current
        if (surface === null) return { cards: [], collections: [], blocked: [], grid: null }
        const rectOf = node => {
          const rect = node.getBoundingClientRect()
          return {
            left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
            width: rect.width, height: rect.height,
          }
        }
        const cards = [...surface.querySelectorAll('[data-book-id]')]
          .map(node => ({ id: node.getAttribute('data-book-id'), ...rectOf(node) }))
          .filter(item => item.id !== null && item.id !== '')
        const collections = [...surface.querySelectorAll('[data-shelf-id]')]
          .map(node => ({ id: node.getAttribute('data-shelf-id'), ...rectOf(node) }))
          .filter(item => item.id !== null && item.id !== '')
        const blocked = [...surface.querySelectorAll('.md-card:not([data-book-id]), .md-collection:not([data-shelf-id])')]
          .map(rectOf)
        const grid = surface.querySelector('.md-grid')
        const exit = surface.querySelector('[data-exit]')
        return {
          cards,
          collections,
          blocked,
          grid: grid === null ? null : rectOf(grid),
          exit: exit === null ? null : rectOf(exit),
        }
      }
      const targetAt = (clientX, clientY, moving) => {
        const targets = moving.targets
        if (targets === null || targets.grid === null) return null
        const inside = rect => clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
        if (!inside(targets.grid)) return null
        if (targets.exit !== null && inside(targets.exit)) return { kind: 'exit' }
        for (const collection of targets.collections) {
          if (inside(collection)) return { kind: 'shelf', shelfId: collection.id }
        }
        for (const rect of targets.blocked) {
          if (inside(rect)) return null
        }
        const cards = targets.cards
        if (cards.length === 0) return null
        let index = cards.length
        for (let position = 0; position < cards.length; position += 1) {
          const rect = cards[position]
          if (clientY < rect.top + rect.height / 2
            || (clientY <= rect.bottom && clientX < rect.left + rect.width / 2)) {
            index = position
            break
          }
        }
        const rect = index < cards.length ? cards[index] : cards[cards.length - 1]
        const line = index < cards.length
          ? { left: rect.left - 5, top: rect.top, height: rect.height }
          : { left: rect.right + 3, top: rect.top, height: rect.height }
        return { kind: 'book', beforeId: index < cards.length ? cards[index].id : null, line }
      }
      const setGhostPosition = (clientX, clientY) => {
        const surface = surfaceRef.current
        if (surface === null) return
        surface.style.setProperty('--drag-x', `${clientX + 12}px`)
        surface.style.setProperty('--drag-y', `${clientY + 12}px`)
      }
      const measureTopTargets = () => {
        const surface = surfaceRef.current
        if (surface === null) return { cards: [] }
        const cards = [...surface.querySelectorAll('[data-top-id]')].map(node => {
          const rect = node.getBoundingClientRect()
          return {
            id: node.getAttribute('data-top-id'),
            left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom,
            width: rect.width, height: rect.height,
          }
        }).filter(item => item.id !== null && item.id !== '')
        return { cards }
      }
      const topAt = (clientX, clientY, moving) => {
        const cards = moving.targets === null ? [] : moving.targets.cards
        if (cards.length === 0) return null
        let bandTop = Infinity
        let bandBottom = -Infinity
        for (const card of cards) {
          if (card.top < bandTop) bandTop = card.top
          if (card.bottom > bandBottom) bandBottom = card.bottom
        }
        if (clientY < bandTop - 8 || clientY > bandBottom + 8) return null
        let index = cards.length
        for (let position = 0; position < cards.length; position += 1) {
          const rect = cards[position]
          if (clientY < rect.top + rect.height / 2
            || (clientY <= rect.bottom && clientX < rect.left + rect.width / 2)) {
            index = position
            break
          }
        }
        const rect = index < cards.length ? cards[index] : cards[cards.length - 1]
        const line = index < cards.length
          ? { left: rect.left - 5, top: rect.top, height: rect.height }
          : { left: rect.right + 3, top: rect.top, height: rect.height }
        return { kind: 'top', beforeId: index < cards.length ? cards[index].id : null, line }
      }
      const topTitleOf = itemId => itemId === 'heatmap'
        ? format('heatmapYearTitle', { year: new Date().getFullYear() })
        : itemId === '__general'
          ? format('generalTitle')
        : itemId === 'hidden'
          ? format('hiddenShelf')
          : view.collections.find(item => item.id === itemId)?.name ?? itemId
      const onPointerDown = event => {
        if (event.button !== 0) return
        if (event.target === null || typeof event.target.closest !== 'function') return
        const topNode = event.target.closest('[data-top-id]')
        if (topNode !== null) {
          const itemId = topNode.getAttribute('data-top-id')
          if (itemId !== null && itemId !== '') {
            topDragRef.current = {
              itemId,
              title: topTitleOf(itemId),
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              active: false,
              targets: null,
              targetKey: '',
              target: null,
            }
          }
          return
        }
        const bookNode = event.target.closest('[data-book-id]')
        if (bookNode !== null) {
          const bookId = bookNode.getAttribute('data-book-id')
          const book = view.visibleBooks.find(item => item.id === bookId)
          if (book !== undefined) {
            dragRef.current = {
              bookId,
              title: book.title,
              sourceGroup: view.group,
              pointerId: event.pointerId,
              startX: event.clientX,
              startY: event.clientY,
              active: false,
              targets: null,
              measuredAt: 0,
              targetKey: '',
              target: null,
            }
          }
          return
        }
        // Any control inside the shelf must keep its click: host buttons drop the
        // `md-*` classes, so checking `.md-btn` alone let the marquee surface
        // capture the pointer and swallow the click.
        if (event.target.closest('.md-card, .md-collection, .md-btn, button, a, [role="button"], input, select')) return
        const bounds = boundsOf()
        if (bounds === null) return
        startRef.current = { x: event.clientX - bounds.left, y: event.clientY - bounds.top, additive: event.shiftKey }
        boxRef.current = { x: startRef.current.x, y: startRef.current.y, w: 0, h: 0 }
        setBox(boxRef.current)
        try { surfaceRef.current.setPointerCapture(event.pointerId) } catch { /* pointer already gone */ }
      }
      const onPointerMove = event => {
        const topMoving = topDragRef.current
        if (topMoving !== null) {
          if (!topMoving.active) {
            const dx = event.clientX - topMoving.startX
            const dy = event.clientY - topMoving.startY
            if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return
            topMoving.active = true
            topMoving.targets = measureTopTargets()
            suppressClickRef.current = true
            setGhostPosition(event.clientX, event.clientY)
            setTopDrag({ itemId: topMoving.itemId, title: topMoving.title, target: null })
            try { surfaceRef.current.setPointerCapture(event.pointerId) } catch { /* pointer already gone */ }
          }
          setGhostPosition(event.clientX, event.clientY)
          const target = topAt(event.clientX, event.clientY, topMoving)
          const targetKey = target === null ? '' : `top:${target.beforeId ?? 'end'}`
          if (targetKey !== topMoving.targetKey) {
            topMoving.targetKey = targetKey
            topMoving.target = target
            setTopDrag({ itemId: topMoving.itemId, title: topMoving.title, target })
          }
          return
        }
        const moving = dragRef.current
        if (moving !== null) {
          if (!moving.active) {
            const dx = event.clientX - moving.startX
            const dy = event.clientY - moving.startY
            if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return
            moving.active = true
            moving.targets = measureTargets()
            moving.measuredAt = Date.now()
            suppressClickRef.current = true
            setGhostPosition(event.clientX, event.clientY)
            setDrag({ bookId: moving.bookId, title: moving.title, target: null })
            try { surfaceRef.current.setPointerCapture(event.pointerId) } catch { /* pointer already gone */ }
          }
          setGhostPosition(event.clientX, event.clientY)
          const now = Date.now()
          if (now - moving.measuredAt > 120) {
            moving.targets = measureTargets()
            moving.measuredAt = now
          }
          const target = targetAt(event.clientX, event.clientY, moving)
          const targetKey = target === null
            ? ''
            : target.kind === 'shelf' ? `shelf:${target.shelfId}` : `book:${target.beforeId ?? 'end'}`
          const previous = moving.target
          // `line` belongs to the book target; naming it after the kind check
          // keeps the narrow without touching the drag decision itself.
          const targetLine = target !== null && target.kind === 'book' ? target.line ?? null : null
          const previousLine = previous !== null && previous.kind === 'book' ? previous.line ?? null : null
          const lineMoved = targetLine !== null && previousLine !== null
            && (Math.abs(targetLine.left - previousLine.left) > 1
              || Math.abs(targetLine.top - previousLine.top) > 1
              || targetLine.height !== previousLine.height)
          if (targetKey !== moving.targetKey || lineMoved) {
            moving.targetKey = targetKey
            moving.target = target
            setDrag({ bookId: moving.bookId, title: moving.title, target })
          }
          return
        }
        if (startRef.current === null || surfaceRef.current === null) return
        const bounds = boundsOf()
        if (bounds === null) return
        const x = event.clientX - bounds.left
        const y = event.clientY - bounds.top
        const start = startRef.current
        boxRef.current = {
          x: Math.min(start.x, x),
          y: Math.min(start.y, y),
          w: Math.abs(x - start.x),
          h: Math.abs(y - start.y),
        }
        setBox(boxRef.current)
      }
      const onPointerUp = event => {
        const topMoving = topDragRef.current
        if (topMoving !== null) {
          topDragRef.current = null
          setTopDrag(null)
          const surface = surfaceRef.current
          if (surface !== null) {
            surface.style.removeProperty('--drag-x')
            surface.style.removeProperty('--drag-y')
          }
          if (!topMoving.active) return
          try { surfaceRef.current.releasePointerCapture(event.pointerId) } catch { /* already released */ }
          window.setTimeout(() => { suppressClickRef.current = false }, 0)
          const target = topAt(event.clientX, event.clientY, topMoving)
          if (typeof props.onReorderTop === 'function' && target !== null) {
            const items = surfaceRef.current === null
              ? []
              : [...surfaceRef.current.querySelectorAll('[data-top-id]')]
                .map(node => node.getAttribute('data-top-id'))
                .filter(id => id !== null && id !== '')
            props.onReorderTop({ itemId: topMoving.itemId, beforeId: target.beforeId, items })
          }
          return
        }
        const moving = dragRef.current
        if (moving !== null) {
          dragRef.current = null
          setDrag(null)
          const surface = surfaceRef.current
          if (surface !== null) {
            surface.style.removeProperty('--drag-x')
            surface.style.removeProperty('--drag-y')
          }
          if (!moving.active) return
          try { surfaceRef.current.releasePointerCapture(event.pointerId) } catch { /* already released */ }
          // The click fires after pointer-up; suppress it for one tick, then let
          // the next ordinary click through even if no click event arrived.
          window.setTimeout(() => { suppressClickRef.current = false }, 0)
          if (moving.targets !== null && Date.now() - moving.measuredAt > 120) {
            moving.targets = measureTargets()
            moving.measuredAt = Date.now()
          }
          const target = targetAt(event.clientX, event.clientY, moving)
          if (typeof props.onReorderDrop === 'function' && target !== null) {
            props.onReorderDrop({ bookId: moving.bookId, sourceGroup: moving.sourceGroup, target })
          }
          return
        }
        if (startRef.current === null) return
        const start = startRef.current
        startRef.current = null
        const area = boxRef.current
        boxRef.current = null
        setBox(null)
        if (area === null || start === null || surfaceRef.current === null) return
        if (area.w < 6 && area.h < 6) return
        const bounds = boundsOf()
        if (bounds === null) return
        const ids = []
        for (const [id, node] of props.cardRefs.current) {
          if (node === null || node === undefined) continue
          const rect = node.getBoundingClientRect()
          const left = rect.left - bounds.left
          const top = rect.top - bounds.top
          if (left < area.x + area.w && left + rect.width > area.x && top < area.y + area.h && top + rect.height > area.y) ids.push(id)
        }
        props.onSelect(ids, start.additive)
      }
      const onPointerCancel = () => {
        dragRef.current = null
        topDragRef.current = null
        setDrag(null)
        setTopDrag(null)
        suppressClickRef.current = false
        const surface = surfaceRef.current
        if (surface !== null) {
          surface.style.removeProperty('--drag-x')
          surface.style.removeProperty('--drag-y')
        }
        startRef.current = null
        boxRef.current = null
        setBox(null)
      }
      const empty = view.empty
      const wholeTotal = view.counts.whole
      const looseTotal = view.counts.loose
      const wholeAlwaysTotal = view.counts.pinned
      // The add-PDF card belongs to the main shelf and to a custom shelf whose
      // header switch is on; the hidden shelf never offers it.
      const importTile = typeof props.onImportPdf === 'function'
        && (props.group === null || (props.group !== 'hidden' && props.showAddPdf !== false))
      // One card for both places the import entry appears: the end of the grid
      // and the empty shelf (a plain button there looked like a different
      // feature). Same classes, same copy.
      const importCard = key => importTile
        ? h(KitButton, {
          key,
          type: 'button', className: 'md-card md-card-add',
          title: format('importTileHint'),
          onClick: props.onImportPdf,
        },
          h('span', { className: 'md-card-add-box', 'aria-hidden': true },
            h('span', { className: 'md-card-add-plus' }, '+')),
          h('span', { className: 'md-card-body' },
            h('span', { className: 'md-card-title' }, format('importTileTitle')),
            h('span', { className: 'md-card-sub' }, format('importTileHint'))))
        : null
      // The shelf's own scale: how many books, chapters and pages live here.
      // Pages only count when every chapter carries a range (same rule as the
      // book plate), so the figure is never a guess.
      const memberBooks = Array.isArray(view.members) ? view.members : []
      const memberChapters = memberBooks.reduce((total, book) => total + (Array.isArray(book.chapters) ? book.chapters.length : 0), 0)
      const memberPages = memberBooks.reduce((total, book) => total + bookPageTotal(book), 0)
      // Sub-shelves are cards, not members: count their books so the figure is
      // the shelf's size, and drop chapters/pages when they are not all direct
      // (a sub-shelf's page ranges are not loaded at this level).
      const collectionBooks = Array.isArray(view.collections)
        ? view.collections.reduce((total, item) => total + (Number(item.count) || 0), 0)
        : 0
      const shelfBookCount = memberBooks.length + collectionBooks
      const directOnly = collectionBooks === 0
      const shelfStat = shelfBookCount === 0
        ? ''
        : [
          format('shelfCount', { n: shelfBookCount }),
          directOnly && memberChapters > 0 ? format('chapters', { n: memberChapters }) : '',
          directOnly && memberPages > 0 ? format('pages', { range: String(memberPages) }) : '',
        ].filter(Boolean).join(' · ')
      // Top cards: heat map (main only), hidden shelf, custom shelves. Their
      // order is a per-device display preference; books stay a separate grid.
      const topItems = []
      if (view.group === null && props.showHeatmap !== false) topItems.push({ id: 'heatmap', kind: 'heatmap' })
      if (view.group === null && typeof props.onOpenGeneral === 'function') topItems.push({ id: '__general', kind: 'general' })
      for (const item of view.collections) topItems.push({ id: item.id, kind: 'collection', item })
      const topOrder = Array.isArray(props.topOrder) ? props.topOrder : []
      // Older saved orders predate the general-conversation tile. Place it
      // next to the heat map for that first display; once a drag saves a full
      // order (which includes `__general`), the reader's own placement wins.
      const effectiveTopOrder = displayTopOrder(topOrder)
      if (effectiveTopOrder.length > 0) {
        const rank = new Map(effectiveTopOrder.map((id, index) => [id, index]))
        const defaultRank = new Map(topItems.map((item, index) => [item.id, index]))
        const rankOf = item => rank.get(item.id) ?? (effectiveTopOrder.length + (defaultRank.get(item.id) ?? 0))
        topItems.sort((left, right) => rankOf(left) - rankOf(right))
      }
      return h('div', {
        className: 'md-shelf',
        ref: surfaceRef,
        onPointerDown,
        onPointerMove,
        onPointerUp,
        onPointerCancel,
        onDragStart: event => event.preventDefault(),
        onDragStartCapture: event => event.preventDefault(),
        onClickCapture: event => {
          if (!suppressClickRef.current) return
          suppressClickRef.current = false
          event.preventDefault()
          event.stopPropagation()
        },
      },
        shelfStat === '' ? null : h('p', { className: 'md-shelf-stat' }, shelfStat),
        // The switches describe the main shelf; explicit shelves show all contents.
        view.explicit || (wholeTotal === 0 && looseTotal === 0 && wholeAlwaysTotal === 0)
          ? null
          : h('div', { className: 'md-shelf-loose' },
            wholeTotal === 0 ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              title: format('shelfWholeHint'),
              'aria-pressed': props.showWhole ? 'true' : 'false',
              onClick: props.onToggleWhole,
            }, `${format('shelfWhole')}${props.showWhole ? format('shelfShown') : format('shelfHidden')} (${wholeTotal})`),
            looseTotal === 0 ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              title: format('shelfLooseHint'),
              'aria-pressed': props.showLoose ? 'true' : 'false',
              onClick: props.onToggleLoose,
            }, `${format('shelfLoose')}${props.showLoose ? format('shelfShown') : format('shelfHidden')} (${looseTotal})`),
            wholeAlwaysTotal === 0 ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              title: format('shelfWholeResetHint'),
              onClick: props.onResetWholeForms,
            }, format('shelfWholeReset', { n: wholeAlwaysTotal }))
          ),
        empty
          ? h('div', { className: 'md-empty' },
            h('div', { className: 'md-empty-title' }, format('shelfEmpty')),
            h('div', { className: 'md-empty-hint' }, format('emptyHint')),
            importTile
              ? h('div', { className: 'md-empty-cards' }, importCard('__emptyImport'))
              : null
          )
          : view.visibleBooks.length === 0 && view.collections.length === 0
            ? h('div', { className: 'md-empty' },
              h('div', { className: 'md-empty-title' }, format('looseOnlyEmpty')),
              // A fresh import is exactly this state (a whole/loose book that the
              // switches hide). Say so with a button instead of a dead end: the
              // split dialog may be dismissed, and the book must still be one
              // click away.
              h('div', { className: 'md-empty-actions' },
                wholeTotal === 0 ? null : h(KitButton, {
                  type: 'button', className: 'md-btn',
                  title: format('shelfWholeHint'),
                  onClick: props.onToggleWhole,
                }, `${format('shelfWhole')} (${wholeTotal})`),
                looseTotal === 0 ? null : h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-ghost',
                  title: format('shelfLooseHint'),
                  onClick: props.onToggleLoose,
                }, `${format('shelfLoose')} (${looseTotal})`)
              ))
            : h('div', { className: 'md-grid' },
              topItems.map(item => item.kind === 'heatmap'
                ? h(StudyHeatmapCard, {
                  key: '__study-heat',
                  libraryId: props.libraryId,
                  onOpen: props.onOpenHeatmap,
                  dragging: topDrag !== null && topDrag.itemId === 'heatmap',
                })
                : item.kind === 'general'
                  ? h(GeneralShelfTile, {
                    key: '__general',
                    id: '__general',
                    name: format('generalTitle'),
                    subtitle: format('generalShelfSub'),
                    hint: format('generalShelfHint'),
                    dragging: topDrag !== null && topDrag.itemId === '__general',
                    onOpen: props.onOpenGeneral,
                  })
                  : h(CollectionCard, {
                  key: item.item.id,
                  id: item.item.id,
                  name: item.item.name,
                  count: item.item.count,
                  droppable: item.item.id !== 'hidden',
                  draggingTop: topDrag !== null && topDrag.itemId === item.item.id,
                  drop: drag !== null && drag.target !== null && drag.target.kind === 'shelf' && drag.target.shelfId === item.item.id,
                  onOpen: () => props.onOpenGroup(item.item.id),
                  onDelete: () => props.onDeleteGroup(item.item.id),
                })),
              view.visibleBooks.map(book => h(BookCard, {
                key: book.id,
                book,
                dragging: drag !== null && drag.bookId === book.id,
                selected: props.selected.has(book.id),
                hasCover: props.covers.has(book.id),
                generated: props.generated !== undefined && props.generated.has(book.id),
                onSelect: props.onToggle,
                onOpen: props.onOpen,
                registerRef: props.registerRef,
              })),
              // The import tile ends the main shelf and a custom shelf (its header
              // switch decides); the imported file still lands in 整本\.
              importCard('__import'),
              // The exit is shown only inside an explicit shelf and is always
              // the last grid cell: a book must be dropped *inside* it to leave.
              view.group === null
                ? null
                : h('div', {
                  className: 'md-card md-card-add md-card-exit',
                  'data-exit': 'true',
                  'data-drop': drag !== null && drag.target !== null && drag.target.kind === 'exit' ? 'true' : undefined,
                  title: format('shelfExitHint'),
                  role: 'note',
                  'aria-label': format('shelfExitHint'),
                },
                  h('span', { className: 'md-card-add-box', 'aria-hidden': true },
                    h('svg', {
                      className: 'md-card-exit-icon',
                      viewBox: '0 0 32 32',
                      width: 36,
                      height: 36,
                      fill: 'none',
                      stroke: 'currentColor',
                      strokeWidth: 2,
                      strokeLinecap: 'round',
                      strokeLinejoin: 'round',
                      'aria-hidden': true,
                    },
                      h('path', { d: 'M19 7h6v18h-6' }),
                      h('path', { d: 'M9 16h14' }),
                      h('path', { d: 'M18 11l5 5-5 5' }))),
                  h('span', { className: 'md-card-body' },
                    h('span', { className: 'md-card-title' }, format(view.group === 'hidden' ? 'shelfExitHidden' : 'shelfExitTitle')),
                    h('span', { className: 'md-card-sub' }, format('shelfExitHint'))))
            ),
        (drag !== null && drag.target !== null && drag.target.kind === 'book')
          || (topDrag !== null && topDrag.target !== null)
          ? h('span', {
            className: 'md-drag-line',
            'aria-hidden': true,
            style: drag !== null && drag.target !== null && drag.target.kind === 'book'
              ? drag.target.line
              : topDrag.target.line,
          })
          : null,
        drag === null && topDrag === null
          ? null
          : h('div', {
            ref: ghostRef,
            className: 'md-drag-ghost',
            'aria-hidden': true,
          }, topDrag !== null ? topDrag.title : drag.title),
        box === null
          ? null
          : h('div', {
            className: 'md-marquee',
            'aria-hidden': true,
            style: { left: box.x, top: box.y, width: box.w, height: box.h },
          }),
        props.selected.size === 0
          ? null
          : h('div', { className: 'md-shelf-actions' },
            h('span', { className: 'md-shelf-selected' }, format('shelfSelected', { n: props.selected.size })),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: props.onCreateShelf,
            }, format('shelfNew')),
            props.selected.size === 1 && onlyBook !== null && onRenameBook !== null
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                title: format('bookRenameHint'),
                onClick: () => onRenameBook(onlyBook),
              }, format('bookRenameAction'))
              : null,
            // Second way to file a selection: onto a child shelf (or, at the
            // main shelf, onto a top-level one). Inside a shelf this moves the
            // books out of it, which is what nesting means.
            props.group === 'hidden'
              ? null
              : h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                disabled: props.canAddToShelf !== true,
                title: props.canAddToShelf === true
                  ? undefined
                  : format(props.group === null ? 'shelfAddToEmpty' : 'shelfMoveEmpty'),
                onClick: props.onAddToShelf,
              }, format(props.group === null ? 'shelfAddTo' : 'shelfMoveTo')),
            props.group === 'hidden'
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                onClick: props.onUnhide,
              }, format('shelfUnhide'))
              : h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                onClick: props.onHide,
              }, format('shelfHide')),
            // Next to "hide": pin this book's whole-PDF form so the global
            // switch cannot hide it, or unpin it again. The card stays visible
            // either way, so the choice can always be undone.
            props.group === 'hidden'
              ? null
              : h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                title: format('shelfWholeFormHint'),
                disabled: props.wholeFormApplicable !== true,
                onClick: props.onWholeForm,
              }, props.wholeFormAllPinned === true ? format('shelfWholeUnpinForm') : format('shelfWholePinForm')),
            props.group === 'hidden'
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                onClick: props.onTrashSelected,
              }, format('shelfTrash'))
              : null,
            props.group !== null && props.group !== 'hidden'
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                onClick: props.onRemoveFromShelf,
              }, format('shelfRemove'))
              : null,
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
              onClick: props.onClear,
            }, format('shelfClear'))
          ),
        props.bookRename === null || props.bookRename === undefined
          ? null
          : h(BookRenameDialog, {
            book: props.bookRename,
            onClose: props.onRenameClose,
            onRenamed: props.onRenamed,
          })
      )
    }

    /**
     * Name prompt for a new shelf made from the current selection.
     * @param {{ name: string, onChange: Function, onConfirm: Function, onClose: Function, error: string }} props - the draft and handlers.
     * @returns {import('react').ReactElement} the dialog.
     */
    function ShelfNameDialog(props) {
      return h(KitModal, {
        title: format('shelfName'),
        onClose: props.onClose,
        children: h(React.Fragment, null,
          h(KitInput, {
            className: 'md-input', value: props.name, autoFocus: true,
            placeholder: format('shelfName'),
            onChange: value => props.onChange(value),
            onKeyDown: event => {
              if (event.key === 'Enter') props.onConfirm()
            },
          }),
          props.error === '' ? null : h('div', { className: 'md-state-error', role: 'alert' }, props.error)
        ),
        footer: [
          h(KitButton, { key: 'cancel', variant: 'ghost', onClick: props.onClose }, format('previewClose')),
          h(KitButton, { key: 'save', variant: 'primary', onClick: props.onConfirm }, format('shelfCreate')),
        ],
      })
    }

    /**
     * Pick which existing shelf the selected books move into. Inside a shelf the
     * list is its direct children and the books leave the current shelf; on the
     * main shelf it is the top-level shelves and the books are simply filed.
     * @param {{ shelves: object[], count: number, nested: boolean, onPick: Function, onClose: Function }} props - shelves, selection size, whether this is a nested move, and handlers.
     * @returns {import('react').ReactElement} the dialog.
     */
    function ShelfPickDialog(props) {
      const shelves = Array.isArray(props.shelves) ? props.shelves : []
      const nested = props.nested === true
      return h(KitModal, {
        title: format(nested ? 'shelfMoveToTitle' : 'shelfAddToTitle'),
        onClose: props.onClose,
        children: h('div', { className: 'md-picker' },
          h('div', { className: 'md-picker-sub' }, format(nested ? 'shelfMoveToHint' : 'shelfAddToHint', { n: props.count })),
          shelves.length === 0
            ? h('div', { className: 'md-picker-empty' }, format(nested ? 'shelfMoveEmpty' : 'shelfAddToEmpty'))
            : h('ul', { className: 'md-picker-list' }, shelves.map(shelf => h('li', { key: shelf.id },
              h(KitButton, {
                type: 'button',
                className: 'md-picker-row',
                onClick: () => props.onPick(shelf.id),
              },
                h('span', { className: 'md-picker-name' }, shelf.name),
                h('span', { className: 'md-picker-time' }, format('shelfBookCount', { n: shelf.books.length })))))),
        ),
        footer: [h(KitButton, { key: 'close', variant: 'ghost', onClick: props.onClose }, format('previewClose'))],
      })
    }

export {
  Shelf,
  BookCard,
  CollectionCard,
  ShelfNameDialog,
  ShelfPickDialog,
}
