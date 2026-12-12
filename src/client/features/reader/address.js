/**
 * A chapter's address chip (P4c): the read-only "current section / theorem"
 * label, the menu it opens, and the one read of `/pdfdesk/chapter-source`
 * behind them.
 *
 * The Host already derives the chapter's structure; this module never infers
 * one. It caches the answer in memory only, returns null for a chapter without
 * text, and writes no page of its own: picking a row goes through the existing
 * page writer (`setChapterPage`, or the split pane's own `goPage` where the
 * pane owns its page).
 * @module dsh-pdf-workbench/client/features/reader/address
 */

import { createPortal } from 'react-dom'
import { request } from '../../shared/api.js'
import { en, format, useT, zh } from '../../shared/locale.js'
import { h, useEffect, useMemo, useRef, useState } from '../../shared/react.js'
import { documentLang } from '../../shared/text-lang.js'
import { setChapterPage } from './state.js'

    /** Successful source reads kept per browser session; failures are not cached. */
    const SOURCE_CACHE_LIMIT = 32

    /** `book|code` → source record. Never persisted: the Host owns the record. */
    const sourceCache = new Map()

    /** The locale key for each theorem-like kind. `习题` is a session preset too. */
    const KIND_LABEL_KEYS = {
      thm: 'addressThm',
      def: 'addressDef',
      lem: 'addressLem',
      cor: 'addressCor',
      prop: 'addressProp',
      ex: 'addressEx',
      ax: 'addressAx',
      exr: 'mode.exercise',
    }

    /**
     * The two dictionaries, by the language the document itself is written in.
     * The Chinese table is the one every other table mirrors, so a key that is
     * missing in `en` falls back to the UI language below, never to a blank.
     */
    const LABELS_BY_LANG = { zh, en }

    /**
     * A trimmed string, or ''.
     * @param {unknown} value - candidate.
     * @returns {string} the text.
     */
    function textOf(value) {
      return typeof value === 'string' ? value.trim() : ''
    }

    /**
     * A positive page number, or 0.
     * @param {unknown} value - candidate.
     * @returns {number} the page.
     */
    function pageOf(value) {
      const page = Math.round(Number(value))
      return Number.isFinite(page) && page > 0 ? page : 0
    }

    /**
     * The book's own printed page for one chapter page.
     *
     * The catalog's chapter range (`11-17`) starts the chapter on book page 11,
     * so the chapter's page 3 is p13. Only a positive integer start counts: a
     * missing or malformed range leaves the menu with the chapter page alone.
     * @param {unknown} pages - the chapter's range from the catalog.
     * @param {unknown} page - the chapter's page.
     * @returns {number} the book page, or 0 when either side is unusable.
     */
    function bookPageOf(pages, page) {
      const match = /(\d+)/.exec(String(pages ?? ''))
      if (match === null) return 0
      const start = Number(match[1])
      const current = pageOf(page)
      if (!Number.isInteger(start) || start < 1 || current === 0) return 0
      return start + current - 1
    }

    /**
     * Read one chapter's derived source (sections, theorems, proofs).
     *
     * A chapter without text is a normal answer, not an error: the route
     * answers 404 `no-chapter-text`, and this returns null so no chip appears.
     * Every other failure is silent too — a menu must not stop the reading.
     *
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ request?: Function }} [options] - a request function for tests; the browser half passes none.
     * @returns {Promise<object | null>} the source record, or null.
     */
    function readChapterSource(bookId, code, options) {
      const book = typeof bookId === 'string' ? bookId : ''
      const chapter = typeof code === 'string' ? code : ''
      if (book === '' || chapter === '') return Promise.resolve(null)
      const key = `${book}|${chapter}`
      if (sourceCache.has(key)) {
        const cached = sourceCache.get(key)
        // Refresh insertion order: the map is a small LRU, not a history.
        sourceCache.delete(key)
        sourceCache.set(key, cached)
        return Promise.resolve(cached)
      }
      const injected = options !== null && options !== undefined
        && typeof options === 'object' && typeof options.request === 'function'
        ? options.request
        : null
      // The literal request(…) call below is what `scripts/arch-snapshot.mjs`
      // scans for the browser's endpoint list; the injected branch is tests only.
      let call
      try {
        call = injected === null
          ? request('GET', `chapter-source?book=${encodeURIComponent(book)}&code=${encodeURIComponent(chapter)}`)
          : Promise.resolve().then(() => injected('GET', `chapter-source?book=${encodeURIComponent(book)}&code=${encodeURIComponent(chapter)}`))
      } catch {
        return Promise.resolve(null)
      }
      return call
        .then(payload => {
          const source = payload !== null && typeof payload === 'object'
            && payload.source !== null && typeof payload.source === 'object'
            ? payload.source
            : null
          if (source === null) return null
          sourceCache.delete(key)
          sourceCache.set(key, source)
          while (sourceCache.size > SOURCE_CACHE_LIMIT) {
            const oldest = sourceCache.keys().next().value
            sourceCache.delete(oldest)
          }
          return source
        })
        .catch(() => null)
    }

    /**
     * Drop the in-memory source cache (tests, or a caller that knows the text
     * just changed).
     * @returns {void}
     */
    function clearChapterSourceCache() {
      sourceCache.clear()
    }

    /**
     * The rows the chip's menu lists: sections and theorem-like statements, in
     * reading order. Proof steps are deliberately absent in v1; a proof is
     * reached through the theorem it belongs to.
     * @param {object | null} source - a source record.
     * @returns {object[]} rows `{ id, type, kind, number, title, page, pageEnd, order }`.
     */
    function sourceMenuRows(source) {
      const record = source !== null && typeof source === 'object' ? source : {}
      const rows = []
      const seen = new Set()
      let order = 0
      const add = (item, type) => {
        if (item === null || typeof item !== 'object') return
        const id = textOf(item.id)
        const page = pageOf(item.page)
        if (id === '' || page === 0 || seen.has(id)) return
        seen.add(id)
        rows.push({
          id,
          type,
          kind: type === 'section' ? 'section' : textOf(item.kind),
          number: textOf(item.number),
          title: textOf(item.title),
          page,
          pageEnd: type === 'theorem' ? Math.max(page, pageOf(item.pageEnd)) : page,
          order,
        })
        order += 1
      }
      const sections = Array.isArray(record.sections) ? record.sections : []
      for (const section of sections) add(section, 'section')
      const theorems = Array.isArray(record.theorems) ? record.theorems : []
      for (const theorem of theorems) add(theorem, 'theorem')
      // Page first; a section opens the page it shares with a statement. The
      // serial keeps two rows on the same page in the order the text printed
      // them, never in the order the arrays happen to be read.
      rows.sort((left, right) => left.page - right.page
        || (left.type === right.type ? 0 : left.type === 'section' ? -1 : 1)
        || left.order - right.order)
      return rows
    }

    /**
     * The address a page is inside, or the last one it passed.
     *
     * A theorem owns every page from `page` through `pageEnd`; when several do,
     * the one that started latest wins. Outside a statement the row that starts
     * nearest before the page names where the reader is; a page before the
     * first address gets the first one.
     * @param {object | null} source - a source record.
     * @param {number} page - the chapter's current page.
     * @returns {object | null} the address row, or null when the chapter has none.
     */
    function addressAtPage(source, page) {
      const rows = sourceMenuRows(source)
      if (rows.length === 0) return null
      const current = pageOf(page)
      if (current === 0) return null
      let containing = null
      for (const row of rows) {
        if (row.type !== 'theorem') continue
        if (current < row.page || current > row.pageEnd) continue
        if (containing === null || row.page > containing.page) containing = row
      }
      if (containing !== null) return containing
      let nearest = null
      for (const row of rows) {
        if (row.page > current) break
        nearest = row
      }
      return nearest === null ? rows[0] : nearest
    }

    /**
     * One label read from a document language's dictionary, not the UI's.
     *
     * `format()` follows the active UI locale. A book's own labels must not, so
     * this is the "read a key by language" path: the caller supplies the
     * language (`documentLang` derives it from the chapter's text), and an
     * unknown language — or a key the table does not have — reads through
     * `format()` exactly as before, which keeps the UI locale's word.
     * @param {string} lang - 'zh', 'en', or '' when the document has no text.
     * @param {string} key - a locale key.
     * @returns {string} the label.
     */
    function labelIn(lang, key) {
      const table = LABELS_BY_LANG[lang]
      const value = table === undefined ? undefined : table[key]
      return typeof value === 'string' && value !== '' ? value : format(key)
    }

    /**
     * The locale word for one theorem-like kind, in the document's language.
     * @param {string} kind - stored theorem kind.
     * @param {string} lang - the document language, '' when unknown.
     * @returns {string} the word.
     */
    function kindLabel(kind, lang) {
      const key = KIND_LABEL_KEYS[textOf(kind)]
      if (key !== undefined) return labelIn(lang, key)
      const fallback = textOf(kind)
      return fallback === '' ? labelIn(lang, 'addressThm') : fallback
    }

    /**
     * The short label one address shows.
     *
     * The kind word follows the document, not the UI: an English chapter says
     * `Theorem 9` under a Chinese UI, a Chinese chapter keeps `定理 9` under an
     * English one. A chapter whose text cannot be judged keeps the UI word.
     * @param {object | null} source - the chapter's source record: its titles and first statement name the document's language.
     * @param {object | null} address - a row from `addressAtPage` / `sourceMenuRows`.
     * @param {string} [lang] - the document language when the caller already knows it (the chip derives it once per source).
     * @returns {string} the label, '' without an address.
     */
    function addressLabel(source, address, lang) {
      if (address === null || address === undefined || typeof address !== 'object') return ''
      const language = typeof lang === 'string' ? lang : documentLang(source)
      const number = textOf(address.number)
      const title = textOf(address.title)
      if (address.type === 'section') {
        if (number === '') return title === '' ? labelIn(language, 'addressSection') : title
        return title === '' ? `§${number}` : `§${number} ${title}`
      }
      const kind = kindLabel(address.kind, language)
      const head = number === '' ? kind : `${kind} ${number}`
      return title === '' ? head : `${head} ${title}`
    }

    /**
     * The chapter's source, loaded once per mounted chip. A chapter switch hides
     * the old chip immediately instead of showing the previous chapter's label.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {boolean} enabled - false skips the read (a produced PDF has no source page).
     * @returns {object | null} the source record, or null.
     */
    function useChapterSource(bookId, code, enabled) {
      const key = enabled === false || bookId === '' || code === '' ? '' : `${bookId}|${code}`
      const [loaded, setLoaded] = useState({ key: '', source: null })
      useEffect(() => {
        if (key === '') return undefined
        let cancelled = false
        void readChapterSource(bookId, code).then(source => {
          if (!cancelled) setLoaded({ key, source })
        })
        return () => { cancelled = true }
      }, [key, bookId, code])
      return loaded.key === key && key !== '' ? loaded.source : null
    }

    /**
     * The read-only address chip and its menu. It renders nothing without a
     * source: a scan chapter with no text has no addresses, and a chip that
     * cannot jump must not take space.
     * @param {{ bookId: string, code: string, page: number, pages?: string, origin: 'reader'|'side', enabled?: boolean, onJump?: Function }} props - the chapter, the page, the chapter's printed range and the jump writer.
     * @returns {import('react').ReactElement|null} the chip, or null.
     */
    function AddressChip(props) {
      useT()
      const bookId = typeof props.bookId === 'string' ? props.bookId : ''
      const code = typeof props.code === 'string' ? props.code : ''
      const origin = props.origin === 'side' ? 'side' : 'reader'
      const source = useChapterSource(bookId, code, props.enabled !== false)
      const page = pageOf(props.page) || 1
      // The chapter's printed range from the catalog (`11-17`). Without one,
      // every row keeps the chapter page only, as before.
      const pages = typeof props.pages === 'string' ? props.pages : ''
      const rows = useMemo(() => (source === null ? [] : sourceMenuRows(source)), [source])
      const current = useMemo(() => (source === null ? null : addressAtPage(source, page)), [source, page])
      // The book's own language, read once per source: every row label below
      // switches on it, so an English chapter never says 「定理」.
      const lang = useMemo(() => documentLang(source), [source])
      const [open, setOpen] = useState(false)
      const [menuAt, setMenuAt] = useState(null)
      const chipRef = useRef(null)
      // An open menu is a one-shot surface: pointerdown outside, Escape, any
      // scroll and a window resize all put it away, and every listener is
      // removed with the same effect that added it.
      useEffect(() => {
        if (!open) return undefined
        const close = () => setOpen(false)
        const onPointerDown = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-address-chip, .md-address-menu') !== null) return
          close()
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          close()
          const chip = chipRef.current
          if (chip !== null && chip !== undefined && typeof chip.focus === 'function') chip.focus()
        }
        // A scroll inside the menu itself must not close it; anything else does.
        const onScroll = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-address-menu') !== null) return
          close()
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        document.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', close)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
          document.removeEventListener('scroll', onScroll, true)
          window.removeEventListener('resize', close)
        }
      }, [open])
      if (props.enabled === false || source === null || current === null || rows.length === 0) return null
      const label = addressLabel(source, current, lang)
      const jump = row => {
        setOpen(false)
        if (typeof props.onJump === 'function') {
          props.onJump(row)
          return
        }
        setChapterPage(bookId, code, origin, row.page)
      }
      const toggleMenu = () => {
        if (open) {
          setOpen(false)
          return
        }
        const node = chipRef.current
        if (node === null || node === undefined || typeof node.getBoundingClientRect !== 'function') return
        const box = node.getBoundingClientRect()
        const width = 300
        const left = Math.max(8, Math.min(Math.round(box.left), window.innerWidth - width - 8))
        const top = Math.round(box.bottom + 4)
        // The menu sits under the chip and scrolls inside the rest of the
        // viewport, so a long chapter never runs it off the screen. It is
        // portalled to <body>: `.md-reader` is a size container, and layout
        // containment would make it the containing block for a fixed menu,
        // breaking these viewport coordinates.
        setMenuAt({
          top,
          left,
          maxHeight: Math.max(160, Math.round(window.innerHeight - top - 12)),
        })
        setOpen(true)
      }
      const menu = open && menuAt !== null
        ? createPortal(h('div', {
          // md-chat-model-menu keeps the portalled menu's colour tokens.
          className: 'md-pane-menu md-chat-model-menu md-address-menu',
          role: 'menu',
          'aria-label': format('addressMenu'),
          style: {
            position: 'fixed',
            top: menuAt.top,
            left: menuAt.left,
            right: 'auto',
            maxHeight: menuAt.maxHeight,
            overflowY: 'auto',
            minWidth: '220px',
          },
        }, rows.map(row => {
          const selected = row.id === current.id
          const rowLabel = addressLabel(source, row, lang)
          // The chapter page first, then the book's own page when the
          // catalog's range makes it exact: `第 3 页 · p13`.
          const bookPage = bookPageOf(pages, row.page)
          const pageLabel = `${format('bookmarkPage', { page: row.page })}${bookPage === 0 ? '' : ` · p${bookPage}`}`
          return h('button', {
            key: row.id,
            type: 'button',
            role: 'menuitemradio',
            className: 'md-chat-model-option',
            'aria-checked': selected ? 'true' : 'false',
            title: `${rowLabel} · ${pageLabel}`,
            onClick: () => jump(row),
          },
            h('span', { className: 'md-chat-model-check', 'aria-hidden': true }, selected ? '✓' : ''),
            h('span', {
              className: 'md-address-menu-label',
              style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, rowLabel),
            h('span', {
              className: 'md-address-menu-page',
              style: {
                marginLeft: 'auto',
                flex: '0 0 auto',
                fontSize: '11px',
                color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
              },
            }, pageLabel))
        })), document.body)
        : null
      return h('span', {
        className: 'md-address-wrap',
        style: { display: 'inline-flex', alignItems: 'center', minWidth: 0, flex: '0 1 auto' },
      },
        h('button', {
          ref: chipRef,
          type: 'button',
          className: 'md-chat-chip md-chat-chip-select md-address-chip',
          title: format('addressMenu'),
          'aria-label': `${format('addressChip')}：${label}`,
          'aria-haspopup': 'menu',
          'aria-expanded': open ? 'true' : 'false',
          onClick: toggleMenu,
        }, h('span', { className: 'md-chat-chip-value' }, label)),
        menu)
    }

export {
  readChapterSource,
  clearChapterSourceCache,
  sourceMenuRows,
  addressAtPage,
  addressLabel,
  bookPageOf,
  AddressChip,
}
