/**
 * Chapter artifacts: the list of files a chapter produced, and the preview
 * pane that reads one text file without leaving the workbench.
 *
 * Both are read-only: the Host owns the files, `chapterPdfUrl`-style routes
 * serve them, and the preview truncates at `MAX_PREVIEW_LINES` so a huge
 * Markdown file cannot freeze the panel.
 * @module dsh-pdf-workbench/client/features/artifacts/artifacts
 */

import { request } from '../../shared/api.js'
import { formatSize, formatDate } from '../../shared/format.js'
import { KitButton, NoticeBar } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { TEXTBOOK_EXERCISES_LABEL, TEXTBOOK_EXERCISES_TAB } from '../../shared/textbook.js'
import { ChapterBlanks } from '../blanks/blanks.js'

    /** Lines the preview renders before it says the view is cut. */
    const MAX_PREVIEW_LINES = 4000

    /**
     * The badge a produced file's row shows.
     * @param {object} artifact - `{ name, kind }`.
     * @returns {string} `MD`, `PDF`, … or `FILE`.
     */
    function artifactBadge(artifact) {
      const match = /\.([^.\\/]+)$/.exec(String(artifact.name))
      if (match === null) return 'FILE'
      const extension = match[1].toUpperCase()
      return extension.length > 4 ? extension.slice(0, 4) : extension
    }

    /** The stem (file name without its extension) that ties a product's formats together. */
    function productStem(name) {
      return String(name === null || name === undefined ? '' : name).replace(/\.[^.]+$/u, '')
    }

    /**
     * Display rank inside one product: the screen product (`html`) first, then
     * Markdown, then PDF, then anything else. A product with Markdown but no
     * HTML file yet is opened through its generated HTML (see `productsOf`), so
     * for the primary choice Markdown stands in the html slot.
     */
    function productRank(kind) {
      if (kind === 'html') return 0
      if (kind === 'text') return 1
      if (kind === 'pdf') return 2
      return 3
    }

    /**
     * The screen product of one product, when its HTML file has not been
     * written yet.
     *
     * The Host only generates `<stem>.html` on the first request for it, so a
     * product made before S2b has Markdown but no HTML on disk. Opening the
     * generated name is what makes that first request: the iframe asks for
     * `<stem>.html` and the Host renders (and writes) it then. The descriptor
     * deliberately stays out of `product.files`: the badges, sizes and the
     * delete menu describe real files only.
     * @param {object|null} markdown - the product's Markdown file, or null.
     * @returns {{ name: string, kind: string, size: number, mtime: number } | null} the descriptor, or null.
     */
    function generatedHtmlOf(markdown) {
      if (markdown === null || markdown === undefined) return null
      const name = String(markdown.name).replace(/\.(?:md|markdown)$/iu, '')
      if (name === '') return null
      return { name: `${name}.html`, kind: 'html', size: 0, mtime: Number(markdown.mtime) || 0 }
    }

    /**
     * The files of one chapter, folded into products (P2 2.3, boss 2026-12-10):
     * `<stem>.md` and `<stem>.pdf` are one row with two format badges, so the
     * list stays short. The row opens its screen product (S2b: the HTML file,
     * or the `generatedHtmlOf` name the Host renders on first request), else
     * its PDF, else its Markdown.
     * @param {object[]} items - `{ name, kind, size, mtime }` rows from the Host.
     * @returns {object[]} one row per product, with its files sorted.
     */
    function productsOf(items) {
      const byStem = new Map()
      for (const item of Array.isArray(items) ? items : []) {
        if (item === null || typeof item !== 'object' || typeof item.name !== 'string') continue
        const stem = productStem(item.name)
        if (stem === '') continue
        const product = byStem.get(stem) ?? { stem, files: [] }
        product.files.push(item)
        byStem.set(stem, product)
      }
      const products = [...byStem.values()]
      for (const product of products) {
        product.files.sort((left, right) => productRank(left.kind) - productRank(right.kind) || left.name.localeCompare(right.name))
        product.markdown = product.files.find(file => /\.md$/i.test(file.name)) ?? null
        // The render/print actions stay `.md`-only (`product.markdown`); the
        // bootstrap accepts `.markdown` too so the generated name follows the
        // Host, which renders either source.
        const markdownSource = product.files.find(file => /\.(?:md|markdown)$/iu.test(file.name)) ?? null
        const html = product.files.find(file => file.kind === 'html')
        product.primary = html
          ?? generatedHtmlOf(markdownSource)
          ?? product.files.find(file => file.kind === 'pdf')
          ?? product.files.find(file => file.kind === 'text')
          ?? product.files[0]
        product.mtime = product.files.reduce((max, file) => Math.max(max, Number(file.mtime) || 0), 0)
        product.size = product.files.reduce((sum, file) => sum + (Number(file.size) || 0), 0)
      }
      return products
    }

    /**
     * How an old exercise product is named (片 G1, 2026-12-19): the same rule
     * the 习题 quick-open row has always used — a book/chapter prefix, then
     * 习题, or an English `exercise` / `exercises` word.
     */
    const LEGACY_EXERCISE_NAME = /习题|exercises?/iu

    /**
     * Whether one artifact listing row names an old exercise product.
     *
     * The Host answers `{ name, kind, size, mtime }` rows; the name (with its
     * extension) is what the list row shows and opens. The stem is accepted
     * too, so a product descriptor or a test row may be judged by either form.
     * @param {unknown} item - one listing row, or a product descriptor.
     * @returns {boolean} true when the file is an old exercise product.
     */
    function legacyExerciseArtifactOf(item) {
      if (item === null || item === undefined || typeof item !== 'object') return false
      const record = /** @type {Record<string, unknown>} */ (item)
      const name = typeof record.name === 'string' ? record.name : ''
      const stem = typeof record.stem === 'string' && record.stem !== '' ? record.stem : productStem(name)
      return LEGACY_EXERCISE_NAME.test(name) || LEGACY_EXERCISE_NAME.test(stem)
    }

    /**
     * The listing state the 过往产物 block receives when the math-figure add-on
     * is live (片 G1, 2026-12-19).
     *
     * The old exercise `.md` / `.html` / `.pdf` products stay on disk — nothing
     * is deleted or rewritten — but they are folded out of the historical list,
     * so the chapter page no longer offers a second, old exercise entrance
     * beside 「课本习题」.（旧产物保留磁盘，只从「过往产物」列表收起；关闭 addon 后重新可见。）
     * Only a copy of `items` is filtered; every other
     * product (notes, guide PDFs, attachments) and the 白纸 group stay exactly
     * as they were. With the add-on off the caller passes the original state
     * through untouched (same object, same bytes); turning the add-on off shows
     * the old exercise files again, because the disk was never touched.
     * @param {object | undefined} state - the chapter's artifact listing state.
     * @returns {object | undefined} a copy without old exercise rows, or the original state when nothing is hidden.
     */
    function withoutLegacyExerciseArtifacts(state) {
      if (state === null || state === undefined || typeof state !== 'object' || !Array.isArray(state.items)) return state
      const items = state.items.filter(item => !legacyExerciseArtifactOf(item))
      if (items.length === state.items.length) return state
      return { ...state, items }
    }

    /**
     * The note row of one chapter's product list (B10, 2026-12-13 — boss:
     * 「笔记也是一种产物」, and 置顶).
     *
     * The notebook is not a file, so its row is not a product: it says how many
     * cards the chapter's notebook holds and when it was last written, and it
     * exists only when there is something to read — an empty notebook is not a
     * product yet. The Host answers `GET notebook` with the whole notebook
     * (`{ book, code, updatedAt, cards: [...] }`); anything unreadable hides the
     * row instead of drawing an empty one.
     * @param {{ cards?: object[], updatedAt?: number } | null | undefined} input - the notebook the Host read.
     * @returns {{ note: true, cards: number, mtime: number } | null} the row, or null when it must not show.
     */
    function noteRowOf(input) {
      if (input === null || input === undefined || typeof input !== 'object') return null
      const cards = Array.isArray(input.cards) ? input.cards.length : 0
      if (cards === 0) return null
      const stamp = Number(input.updatedAt)
      return { note: true, cards, mtime: Number.isFinite(stamp) && stamp > 0 ? stamp : 0 }
    }

    /**
     * Put the chapter's note row at the head of the list (B10): whatever the
     * products are, the notebook is the first row, and the file rows keep the
     * order `productsOf` gave them. Only the note's position changes.
     * @param {object[]} rows - the product rows, in display order.
     * @param {object | null | undefined} noteRow - what `noteRowOf` returned, if anything.
     * @returns {object[]} the rows to draw.
     */
    function withNoteRowFirst(rows, noteRow) {
      const list = Array.isArray(rows) ? rows : []
      if (noteRow === null || noteRow === undefined) return list
      return [noteRow, ...list]
    }

    /**
     * Whether a product's provenance names a conversation this browser can open
     * (P2 2.2b). `source` is the flat provenance row the artifacts route sends
     * back (`sessionId` / `title` / `mode`); a session missing from a loaded
     * index is gone — another machine, or archived — so the row says so instead
     * of opening whatever session the host happens to have.
     * @param {object|undefined|null} source - the product's provenance row.
     * @param {object|undefined|null} sessionIndex - the workbench session index.
     * @returns {{ sessionId: string, available: boolean }} what the row may do.
     */
    function sourceSessionState(source, sessionIndex) {
      const sessionId = source !== null && typeof source === 'object' && typeof source.sessionId === 'string'
        ? source.sessionId
        : ''
      if (sessionId === '') return { sessionId: '', available: false }
      // Before the index is loaded nothing is known yet: offer the action and let
      // the open path report a session that turns out to be gone.
      const known = sessionIndex !== undefined && sessionIndex !== null && sessionIndex.loaded === true
        && sessionIndex.knownIds instanceof Set
        ? sessionIndex.knownIds
        : null
      return { sessionId, available: known === null || known.has(sessionId) }
    }

    /**
     * Per chapter, the set of unrecorded stems the last trace pass was asked
     * about. A product written later changes the set, so the panel traces again
     * instead of staying on the first (possibly empty) pass forever.
     */
    const tracedSignatures = new Map()

    /**
     * Every session id the chapter shows, chapter-owned and product-owned. The
     * legacy trace scans exactly these logs.
     * @param {object | undefined} sessionIndex - the workbench index.
     * @param {string} bookId - catalog book id.
     * @param {string} code - chapter code.
     * @returns {string[]} unique ids.
     */
    function chapterSessionIds(sessionIndex, bookId, code) {
      if (sessionIndex === undefined || sessionIndex === null) return []
      const ids = new Set()
      const collect = groups => {
        if (groups === undefined || groups === null) return
        for (const rows of Object.values(groups)) {
          if (!Array.isArray(rows)) continue
          for (const row of rows) {
            if (row !== null && typeof row === 'object' && typeof row.id === 'string' && row.id !== '') ids.add(row.id)
          }
        }
      }
      if (sessionIndex.byChapter !== undefined) collect(sessionIndex.byChapter.get(`${bookId}|${code}`))
      if (sessionIndex.byArtifact !== undefined) {
        const prefix = `${bookId}|${code}|`
        for (const [key, groups] of sessionIndex.byArtifact) {
          if (key.startsWith(prefix)) collect(groups)
        }
      }
      return [...ids]
    }

    /**
     * The product row's "more" menu: reveal, render, print and per-format delete.
     * The popover borrows the session menu's classes so both read as one system.
     * @param {{ rows: object[], label?: string }} props - the rows and the button label.
     * @returns {import('react').ReactElement} the wrapper.
     */
    function ProductMoreMenu(props) {
      const [open, setOpen] = useState(false)
      const [pos, setPos] = useState({ left: 8, top: 8 })
      const wrapRef = useRef(null)
      const place = () => {
        const node = wrapRef.current
        if (node === null) return
        const rect = node.getBoundingClientRect()
        const width = 220
        const height = 12 + props.rows.length * 33
        const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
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
        document.addEventListener('mousedown', onDown, true)
        document.addEventListener('keydown', onKey, true)
        return () => {
          document.removeEventListener('mousedown', onDown, true)
          document.removeEventListener('keydown', onKey, true)
        }
      }, [open])
      return h('div', { className: 'md-product-more-wrap', ref: wrapRef },
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-btn-ghost md-product-more',
          'aria-haspopup': 'menu',
          'aria-expanded': open ? 'true' : 'false',
          title: format('artifactMore'),
          'aria-label': format('artifactMore'),
          onClick: () => {
            if (open) {
              setOpen(false)
              return
            }
            place()
            setOpen(true)
          },
        }, '⋯'),
        open
          ? h('div', { className: 'md-session-menu', role: 'menu', style: { left: `${pos.left}px`, top: `${pos.top}px` } },
            props.rows.map(row => row.separator
              ? h('div', { key: row.id, className: 'md-session-menu-sep', role: 'separator' })
              : h('button', {
                key: row.id,
                type: 'button',
                className: 'md-session-menu-row',
                role: 'menuitem',
                disabled: row.disabled === true,
                onClick: () => {
                  if (row.disabled === true) return
                  setOpen(false)
                  row.run()
                },
              }, h('span', { className: 'md-session-menu-label' }, row.label))))
          : null
      )
    }

    /**
     * One chapter's produced files (P2 2.3): a flat, read-only file list. The
     * old by-session grouping is gone — every row is one file — and a row's
     * "more" popover keeps the disk verbs plus the source conversation (2.2b).
     * A PDF opens into the split pane (the page passes a workspace-aware
     * `onOpen`); text keeps the preview drawer.
     * @param {{ bookId: string, bookTitle: string, code: string, chapter: object, state: object | undefined,
     *   sessionIndex: object | undefined, canRender?: boolean, allowNonPdfDelete?: boolean,
     *   onEnvRequired?: Function, onTraceProducts?: Function, onOpenSession?: Function,
     *   onOpenNotebook?: Function,
     *   onOpen: Function, onRetry: Function, onReload: Function, onCopyPath: Function,
     *   onReveal?: Function, onRender?: Function, onPrint?: Function, onTrashArtifact?: Function,
     *   registerRef: Function, expanded?: boolean }} props - book and chapter, the listing state and every row action.
     *   `expanded: true` starts the list open (SSR tests read the rows); the default
     *   is unchanged: a long chapter's list starts folded.
     * @returns {import('react').ReactElement} the block.
     */
    function ChapterFiles(props) {
      const state = props.state
      const phase = state === undefined ? 'loading' : state.phase
      const items = state !== undefined && Array.isArray(state.items) ? state.items : []
      const records = state !== undefined && state.products !== null && typeof state.products === 'object' ? state.products : {}
      const truncated = state !== undefined && state.truncated === true
      // Long chapters get a lot of files; the list starts folded. `expanded`
      // (optional, default false) only changes the first render — the SSR
      // filtering tests use it to read the rows; every real caller is unchanged.
      const [collapsed, setCollapsed] = useState(props.expanded !== true)
      // One row per product: `<stem>.md` and `<stem>.pdf` share a row (boss
      // 2026-12-10: a file-per-row list was too long).
      const products = productsOf(items)
      // B10 (2026-12-13): the chapter's notebook is a product too, so the list
      // leads with it. The row's facts are the Host's answer to the existing
      // `GET notebook`; a read that fails only hides the row — the produced
      // files never wait for it.
      const [notebook, setNotebook] = useState(null)
      useEffect(() => {
        const bookId = props.bookId
        const code = props.code
        if (typeof bookId !== 'string' || bookId === '' || typeof code !== 'string' || code === '') return undefined
        let alive = true
        setNotebook(null)
        request('GET', `notebook?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`).then(payload => {
          if (!alive) return
          const read = payload !== null && payload !== undefined && typeof payload === 'object' ? payload.notebook : null
          setNotebook(read !== null && read !== undefined && typeof read === 'object' ? read : null)
        }).catch(() => {
          if (alive) setNotebook(null)
        })
        return () => { alive = false }
      }, [props.bookId, props.code])
      const noteRow = noteRowOf({
        cards: notebook !== null && Array.isArray(notebook.cards) ? notebook.cards : [],
        updatedAt: notebook === null ? 0 : notebook.updatedAt,
      })
      // Old products have no provenance row; their sessions still hold the tool
      // call that wrote the file. Ask the Host to trace them once per set of
      // unrecorded products, then the listing reloads with real provenance (the
      // source conversation 2.2b can open).
      useEffect(() => {
        if (phase !== 'ready' || typeof props.onTraceProducts !== 'function') return
        const missing = products.filter(product => records[product.stem] === undefined).map(product => product.stem).sort()
        if (missing.length === 0) return
        const key = `${props.bookId}|${props.code}`
        const signature = missing.join('|')
        if (tracedSignatures.get(key) === signature) return
        const ids = chapterSessionIds(props.sessionIndex, props.bookId, props.code)
        if (ids.length === 0) return
        tracedSignatures.set(key, signature)
        props.onTraceProducts(props.chapter, ids)
      }, [phase, products, records, props.sessionIndex, props.bookId, props.code, props.chapter, props.onTraceProducts])
      const rowKey = file => `${props.bookId}|${props.code}|${file.name}`
      const renderMarkdown = file => {
        if (props.canRender === true && typeof props.onRender === 'function') props.onRender(file, props.code)
        else if (typeof props.onEnvRequired === 'function') props.onEnvRequired('render')
      }
      // S2b: the generated HTML is a build product of the Markdown, so it is
      // always deletable — unlike a hand-written note, it never needs the
      // `allowNonPdfDelete` opt-in.
      const canDelete = file => file.kind === 'pdf' || file.kind === 'html' || props.allowNonPdfDelete === true || /_export\.annots\.json$/i.test(file.name)
      // A row's primary may name the HTML the Host has not written yet (S2b's
      // bootstrap); the file manager can only reveal a real file, so that verb
      // falls back to the product's Markdown (or its first listed file).
      const revealTargetOf = product => product.files.find(file => file.name === product.primary.name)
        ?? product.markdown
        ?? product.files[0]
      /** One product's "more" rows: disk verbs, the source conversation, delete. */
      const menuFor = product => {
        const rows = []
        // The store verbs are read once: a `typeof` guard outside a row's
        // closure narrows a const, not a `props.x` read inside it.
        const onReveal = props.onReveal
        const onRender = props.onRender
        const onPrint = props.onPrint
        const onTrashArtifact = props.onTrashArtifact
        if (typeof onReveal === 'function') {
          rows.push({ id: 'reveal', label: format('revealAction'), run: () => onReveal(revealTargetOf(product), props.code) })
        }
        if (product.markdown !== null) {
          if (typeof onRender === 'function') rows.push({ id: 'render', label: format('renderAction'), run: () => renderMarkdown(product.markdown) })
          if (typeof onPrint === 'function') rows.push({ id: 'print', label: format('printAction'), run: () => onPrint(product.markdown, props.code) })
        }
        const source = sourceSessionState(records[product.stem], props.sessionIndex)
        if (source.sessionId !== '') {
          if (rows.length > 0) rows.push({ id: 'sep-source', separator: true })
          rows.push({
            id: 'source-session',
            label: source.available ? format('artifactSourceOpen') : format('artifactSourceGone'),
            disabled: !source.available || typeof props.onOpenSession !== 'function',
            run: () => {
              if (source.available && typeof props.onOpenSession === 'function') props.onOpenSession(source.sessionId)
            },
          })
        }
        const deletable = product.files.filter(canDelete)
        if (deletable.length > 0 && typeof onTrashArtifact === 'function') {
          if (rows.length > 0) rows.push({ id: 'sep-trash', separator: true })
          for (const file of deletable) {
            rows.push({
              id: `trash-${file.name}`,
              label: `${format('trashAction')} ${artifactBadge(file)}`,
              run: () => onTrashArtifact(file, props.code),
            })
          }
        }
        return rows
      }
      // B10: the chapter's notebook, drawn with the product row's own markup —
      // badge, name and 打开 — so the list has one row shape, not two. Both
      // clickable parts are buttons, which is what makes the row Tab/Enter
      // reachable without a second keyboard path.
      const noteItem = row => {
        const openNotebook = () => {
          if (typeof props.onOpenNotebook === 'function') props.onOpenNotebook(props.chapter)
        }
        return h('li', { key: '__note', className: 'md-product' },
          h('div', { className: 'md-product-head' },
            h('span', { className: 'md-product-formats' },
              h('span', {
                // The badge names the row's kind, like `MD`/`PDF` on a file.
                // It is not a second control: no pointer affordance.
                className: 'md-file-kind md-product-badge',
                style: { cursor: 'default' },
                'aria-hidden': true,
              }, format('noteGroup'))),
            h('button', {
              type: 'button',
              className: 'md-product-name',
              title: format('noteViewTitle'),
              onClick: openNotebook,
            }, format('noteGroup')),
            h('span', { className: 'md-product-meta', 'aria-hidden': true },
              [format('noteCards', { n: row.cards }), formatDate(row.mtime)].filter(Boolean).join(' · ')),
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small md-product-open',
              title: format('artifactOpen'),
              onClick: openNotebook,
            }, format('artifactOpen'))
          )
        )
      }
      let body
      if (phase === 'error') {
        const failed = state.error === '' ? format('artifactsFailed') : state.error
        body = h(NoticeBar, { className: 'md-alert md-alert-inline', role: 'alert', resetKey: failed },
          h('span', { className: 'md-alert-text' }, failed),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small',
            'aria-label': format('artifactsReloadAria'),
            onClick: () => props.onRetry(props.code),
          }, format('artifactsRetry'))
        )
      } else if (phase !== 'ready') {
        body = h('div', { className: 'md-session-state', role: 'status' }, format('artifactsLoading'))
      } else if (items.length === 0 && noteRow === null) {
        body = h('div', { className: 'md-artifacts-empty' },
          h('span', null, state.missing === true ? format('artifactsMissing') : format('artifactsEmpty')),
          h('span', { className: 'md-artifacts-hint' }, format('artifactsEmptyHint')),
          h('code', { className: 'md-path' }, state.dir),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            onClick: () => props.onCopyPath(state.dir),
          }, format('copyPath')),
          props.bookTitle !== '' && props.bookTitle !== props.bookId
            ? h('span', { className: 'md-artifacts-hint' }, format('artifactsBookId', { id: props.bookId }))
            : null,
          h('span', { className: 'md-artifacts-hint' }, format('artifactsScope'))
        )
      } else {
        // B10: `withNoteRowFirst` owns the pin, so the notebook is the list's
        // first row even when a chapter has no produced file at all.
        const listRows = withNoteRowFirst(products, noteRow)
        body = h('ul', { className: 'md-product-list' }, listRows.map(row => {
          if (row.note === true) return noteItem(row)
          const product = row
          const rows = menuFor(product)
          return h('li', {
            key: product.stem,
            className: 'md-product',
            ref: node => {
              // One row serves every format: the page's focus refs are per file.
              for (const file of product.files) props.registerRef(rowKey(file), node)
            },
          },
            h('div', { className: 'md-product-head' },
              h('span', { className: 'md-product-formats' }, product.files.map(file => h('button', {
                key: file.name,
                type: 'button',
                className: 'md-file-kind md-product-badge',
                'data-kind': file.kind,
                title: `${file.name} · ${formatSize(file.size)}`,
                onClick: event => {
                  event.stopPropagation()
                  props.onOpen(file)
                },
              }, artifactBadge(file)))),
              h('button', {
                type: 'button',
                className: 'md-product-name',
                title: product.primary.name,
                onClick: () => props.onOpen(product.primary),
              }, product.stem),
              h('span', { className: 'md-product-meta', 'aria-hidden': true }, [formatSize(product.size), formatDate(product.mtime)].filter(Boolean).join(' · ')),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-product-open',
                title: format('artifactOpen'),
                onClick: () => props.onOpen(product.primary),
              }, format('artifactOpen')),
              rows.length === 0 ? null : h(ProductMoreMenu, { rows })
            ))
        }))
      }
      const title = typeof props.title === 'string' && props.title !== '' ? props.title : format('artifactsTitle')
      return h('section', {
        className: 'md-artifacts',
        'aria-label': `${props.code} ${title}`,
        'aria-busy': phase === 'loading' ? 'true' : undefined,
      },
        h('div', { className: 'md-artifacts-head' },
          h('span', { className: 'md-artifacts-title' }, title),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
            onClick: () => setCollapsed(value => !value),
          }, collapsed ? format('artifactsExpand') : format('artifactsCollapse')),
          phase === 'ready' && items.length > 0 && !truncated
            ? h('span', { className: 'md-session-count' }, format('artifactProductsCount', { products: products.length, files: items.length }))
            : null,
          phase === 'ready' && truncated
            ? h('span', { className: 'md-session-count' }, format('filesTruncated', { n: items.length }))
            : null,
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            'aria-label': format('artifactsReloadAria'),
            title: format('artifactsReloadAria'),
            onClick: () => props.onReload(props.code),
          }, format('artifactsReload'))
        ),
        collapsed ? null : body
      )
    }

    /**
     * The chapter page's three entries (2026-12-16, user-chosen shape):
     * 笔记 (generate / view / review), 习题 (open an existing exercise bank or
     * start one through the exercise conversation) and 过往产物 (the complete
     * historical file list). It replaces the old 会话 + 产物 area only; the PDF
     * row, attachments and last-page line above it are untouched, and the
     * 白纸 group stays below it.
     *
     * The note buttons are the reader toolbar's own components, so their
     * source gate, live task state and wording cannot drift from the reader.
     * The historical list is the existing ChapterFiles block with the section
     * title it now sits under.
     * @param {object} props - the ChapterFiles props plus `onNewSession`; the
     *   chapter's own entries are derived from the loaded artifact listing.
     *   `figureAddon: true` (the optional math-figure add-on is live) replaces
     *   the old 生成习题 / old exercise-product quick-open entries with the one
     *   「课本习题」 entry that opens the reserved HTML tab.
     * @returns {import('react').ReactElement} the chapter's learning entries.
     */
    function ChapterEntries(props) {
      const chapter = props.chapter
      const bookId = props.bookId
      const code = typeof props.code === 'string' && props.code !== '' ? props.code : chapter.code
      const state = props.state
      const phase = state === undefined ? 'loading' : state.phase
      const items = state !== undefined && Array.isArray(state.items) ? state.items : []
      const products = productsOf(items)
      // Exercise products are named by the exercise contract: an optional
      // book/chapter prefix, then 习题 (or an English exercise word) and usually
      // 解答. This only selects the quick-open rows; every file stays listed in
      // 过往产物 below, including old notes and old exercise PDFs.
      const exercises = products.filter(product => /习题|exercises?/iu.test(product.stem))
      // 2026-12-16: the chapter page only offers the safe note entry: an empty
      // notebook says 「生成笔记」 and opens the index skeleton without a model
      // call; a notebook with cards says 「打开笔记」 and only opens it. The old
      // NoteTaskButton auto-regenerated a written chapter on one press.
      const [noteCards, setNoteCards] = useState(null)
      useEffect(() => {
        let alive = true
        setNoteCards(null)
        request('GET', `notebook?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`).then(payload => {
          if (!alive) return
          const notebook = payload !== null && typeof payload === 'object' ? payload.notebook : null
          setNoteCards(noteRowOf(notebook) !== null)
        }).catch(() => {
          if (alive) setNoteCards(false)
        })
        return () => { alive = false }
      }, [bookId, code, phase])
      const openNotebook = () => {
        if (typeof props.onOpenNotebook === 'function') props.onOpenNotebook(chapter)
      }
      const openExercise = item => {
        if (typeof props.onOpen === 'function') props.onOpen(item)
      }
      const startExercise = () => {
        if (typeof props.onNewSession === 'function') props.onNewSession(chapter, 'exercise', {})
      }
      // 2026-12-19 (片 B): with the optional math-figure add-on live, the
      // chapter's exercises open in the one reserved 「课本习题」 tab (the
      // three-level page built from the canonical index). The old 生成习题 and
      // old exercise-product quick-open entries are not offered beside it.
      // 2026-12-19 (片 G1): the old exercise products also fold out of 过往产物
      // (the ChapterFiles state below is filtered) — 旧产物保留磁盘，只从过往
      // 产物列表收起；关闭 addon 仍可见. Other files, the notes entry and the
      // 白纸 group are untouched. With the add-on off this branch is not taken
      // and the old rows/state are byte-identical.
      const figureAddon = props.figureAddon === true
      const pastState = figureAddon ? withoutLegacyExerciseArtifacts(state) : state
      const textbookEntry = h(KitButton, {
        type: 'button',
        className: 'md-btn md-btn-small md-chapter-exercise-textbook',
        title: `打开本章${TEXTBOOK_EXERCISES_LABEL}`,
        onClick: () => {
          if (typeof props.onOpen === 'function') props.onOpen({ kind: 'html', name: TEXTBOOK_EXERCISES_TAB })
        },
      }, TEXTBOOK_EXERCISES_LABEL)
      const exerciseBody = figureAddon
        ? textbookEntry
        : phase !== 'ready'
        ? h('span', { className: 'md-detail-empty' },
          format(phase === 'error' ? 'artifactsFailed' : 'artifactsLoading'))
        : exercises.length === 0
          ? h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-chapter-exercise-start',
            onClick: startExercise,
          }, format('chapterExerciseGenerate'))
          : h('span', { className: 'md-chapter-entry-actions' }, exercises.map(product => h(KitButton, {
            key: product.stem,
            type: 'button',
            className: 'md-btn md-btn-small md-chapter-exercise-open',
            title: product.primary.name,
            onClick: () => openExercise(product.primary),
          }, product.stem)))
      return h('div', { className: 'md-chapter-entries' },
        h('div', { className: 'md-detail-line md-chapter-entry', 'data-chapter-entry': 'notes' },
          h('span', { className: 'md-detail-key' }, format('noteGroup')),
          h('span', { className: 'md-chapter-entry-actions' },
            noteCards === null
              ? null
              : h(KitButton, {
                key: `note-entry|${bookId}|${code}|${noteCards ? 'open' : 'create'}`,
                type: 'button',
                className: 'md-btn md-btn-small md-chapter-note-open',
                title: format(noteCards ? 'noteViewHint' : 'noteGenerateHint'),
                onClick: openNotebook,
                'data-note-entry': noteCards ? 'open' : 'create',
              }, format(noteCards ? 'noteView' : 'noteCreate'))
          )
        ),
        h('div', { className: 'md-detail-line md-chapter-entry', 'data-chapter-entry': 'exercises' },
          h('span', { className: 'md-detail-key' }, format('mode.exercise')),
          exerciseBody
        ),
        h(ChapterFiles, { ...props, state: pastState, title: format('pastArtifacts') }),
        h('div', { className: 'md-chapter-blanks' }, h(ChapterBlanks, { bookId, code }))
      )
    }

    /**
     * The page's own preview of one produced file: text with line numbers, fed
     * by the Host because the browser has no filesystem access. PDFs and other
     * binaries get the same drawer, with the note instead of the text, so a
     * click always answers where it happened.
     * @param {{ preview: object, paneRef: Function, bodyRef: Function, onClose: Function, onRetry: Function }} props - the open preview and its handlers.
     * @returns {import('react').ReactElement} the pane.
     */
    function PreviewPane(props) {
      const preview = props.preview
      const ready = preview.phase === 'ready'
      const text = ready ? String(preview.text ?? '') : ''
      const lines = ready ? text.split('\n') : []
      const shown = lines.slice(0, MAX_PREVIEW_LINES)
      const cut = lines.length > shown.length
      const gutter = shown.map((line, index) => String(index + 1)).join('\n')
      const context = preview.chapterTitle === undefined || preview.chapterTitle === ''
        ? ''
        : format('previewContext', { code: preview.code, title: preview.chapterTitle })
      const notes = []
      if (ready && preview.truncated === true) notes.push(format('previewTruncatedBytes'))
      if (ready && cut) notes.push(format('previewTruncatedLines', { n: shown.length }))
      if (ready && preview.encoding !== undefined && preview.encoding !== 'utf-8') {
        notes.push(format('previewEncoding', { encoding: preview.encoding }))
      }
      let body
      if (preview.phase === 'error') {
        body = h('div', { className: 'md-preview-state md-state-error', role: 'alert' },
          h('div', null, preview.error === '' ? format('previewFailed') : preview.error),
          preview.errorCode === 'not-found' ? h('div', null, format('previewGone')) : null,
          h('div', { className: 'md-state-actions' },
            h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: props.onRetry }, format('previewRetry'))
          )
        )
      } else if (preview.phase === 'unsupported') {
        body = h('div', { className: 'md-preview-state', role: 'note' }, format('previewUnsupported'))
      } else if (!ready) {
        body = h('div', { className: 'md-preview-state', role: 'status' }, format('previewLoading'))
      } else {
        body = h('div', {
          className: 'md-preview-body',
          tabIndex: 0,
          role: 'document',
          'aria-label': preview.name,
          ref: props.bodyRef,
          key: `${preview.code}|${preview.name}`,
        },
          text === ''
            ? h('div', { className: 'md-preview-state' }, format('previewEmptyFile', { size: formatSize(preview.size) }))
            : h('div', { className: 'md-code-block' },
              h('pre', { className: 'md-code-gutter', 'aria-hidden': true }, gutter),
              h('pre', { className: 'md-code-text' }, shown.join('\n'))
            )
        )
      }
      return h('aside', {
        className: 'md-preview',
        'aria-label': `${format('previewTitle')}：${preview.name}`,
        'data-kind': preview.kind,
        tabIndex: -1,
        ref: props.paneRef,
      },
        h('div', { className: 'md-preview-head' },
          h('span', { className: 'md-file-kind', 'aria-hidden': true }, artifactBadge(preview)),
          h('div', { className: 'md-preview-titles' },
            h('div', { className: 'md-preview-name', title: preview.name }, preview.name),
            context === '' ? null : h('div', { className: 'md-preview-context' }, context),
            h('div', { className: 'md-preview-meta' },
              [formatSize(preview.size), formatDate(preview.mtime)].filter(Boolean).join(' · '))
          ),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            'aria-label': format('previewClose'),
            title: format('previewClose'),
            onClick: props.onClose,
          }, '×')
        ),
        notes.length === 0
          ? null
          : h('div', { className: 'md-preview-notices' },
            notes.map((note, index) => h('span', { key: index, className: 'md-preview-note' }, note))),
        body
      )
    }

export {
  ChapterEntries,
  ChapterFiles,
  PreviewPane,
  legacyExerciseArtifactOf,
  noteRowOf,
  productRank,
  productsOf,
  sourceSessionState,
  withNoteRowFirst,
  withoutLegacyExerciseArtifacts,
}
