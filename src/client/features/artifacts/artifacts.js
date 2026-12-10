/**
 * Chapter artifacts: the list of files a chapter produced, and the preview
 * pane that reads one text file without leaving the workbench.
 *
 * Both are read-only: the Host owns the files, `chapterPdfUrl`-style routes
 * serve them, and the preview truncates at `MAX_PREVIEW_LINES` so a huge
 * Markdown file cannot freeze the panel.
 * @module dsh-pdf-workbench/client/features/artifacts/artifacts
 */

import { formatSize, formatDate } from '../../shared/format.js'
import { KitButton, NoticeBar } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { SessionGroupMenu } from '../sessions/dialogs.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'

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

    /**
     * The produced files a chapter's sessions wrote, listed under its sessions.
     * @param {{ bookId: string, bookTitle: string, code: string, state: object | undefined, counts: object | undefined, onOpen: Function, onRetry: Function, onReload: Function, onCopyPath: Function, onReveal?: Function, registerRef: Function }} props - book and chapter, the chapter's listing state and counts, open/retry/reveal handlers, row focus refs.
     * @returns {import('react').ReactElement} the block.
     */
    /** The stem (file name without its extension) that ties a product's formats together. */
    function productStem(name) {
      return String(name === null || name === undefined ? '' : name).replace(/\.[^.]+$/u, '')
    }

    /** Display rank inside one product: Markdown first, then PDF, then anything else. */
    function productRank(kind) {
      if (kind === 'text') return 0
      if (kind === 'pdf') return 1
      return 2
    }

    /**
     * The files of one chapter, folded into products: `<stem>.md` and
     * `<stem>.pdf` are one product with two formats, which is what the section
     * groups and what the provenance record is keyed by.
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
        // The PDF is what the user usually wants to look at; a Markdown-only
        // product opens as text.
        product.primary = product.files.find(file => file.kind === 'pdf')
          ?? product.files.find(file => file.kind === 'text')
          ?? product.files[0]
        product.markdown = product.files.find(file => /\.md$/i.test(file.name)) ?? null
        product.mtime = product.files.reduce((max, file) => Math.max(max, Number(file.mtime) || 0), 0)
        product.size = product.files.reduce((sum, file) => sum + (Number(file.size) || 0), 0)
      }
      return products
    }

    /**
     * Group products by the session that first published them; products with no
     * provenance row share one "source unknown" group at the end.
     * @param {object[]} products - folded products.
     * @param {Record<string, object>} records - provenance rows by stem.
     * @returns {{ key: string, source: object | null, products: object[] }[]} the groups, newest source first.
     */
    function groupsBySource(products, records) {
      const byKey = new Map()
      const groups = []
      for (const product of products) {
        const record = records !== null && typeof records === 'object' ? records[product.stem] : undefined
        const source = record !== null && typeof record === 'object' && typeof record.sessionId === 'string' && record.sessionId !== ''
          ? record
          : null
        const key = source === null ? 'legacy' : `s:${source.sessionId}`
        let group = byKey.get(key)
        if (group === undefined) {
          group = { key, source, products: [] }
          byKey.set(key, group)
          groups.push(group)
        }
        group.products.push(product)
      }
      for (const group of groups) {
        group.products.sort((left, right) => right.mtime - left.mtime || left.stem.localeCompare(right.stem))
        group.order = group.source === null
          ? group.products.reduce((max, product) => Math.max(max, product.mtime), 0)
          : Number(group.source.updatedAt) || 0
      }
      groups.sort((left, right) => {
        if ((left.key === 'legacy') !== (right.key === 'legacy')) return left.key === 'legacy' ? 1 : -1
        return right.order - left.order
      })
      return groups
    }

    /** Artifact-owned conversations of one product, by mode. */
    function sessionsOfProduct(sessionIndex, bookId, code, stem) {
      if (sessionIndex === undefined || sessionIndex === null || sessionIndex.byArtifact === undefined) return undefined
      return sessionIndex.byArtifact.get(`${bookId}|${code}|${stem}`)
    }

    /** How many artifact conversations one product has (guides are chapter-level, not per product). */
    function artifactSessionCount(groups) {
      if (groups === undefined) return 0
      return ['extract', 'qa', 'exercise'].reduce((sum, mode) => sum + (Array.isArray(groups[mode]) ? groups[mode].length : 0), 0)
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
     * The produced files a chapter's sessions wrote, grouped by the session that
     * published them; every product keeps its own artifact conversations below.
     * @param {{ bookId: string, bookTitle: string, code: string, state: object | undefined, sessionIndex: object | undefined, canRender?: boolean, mathMode?: boolean, allowNonPdfDelete?: boolean, onEnvRequired?: Function, onArtifactSession?: Function, onTraceProducts?: Function, onOpenSession?: Function, onOpen: Function, onRetry: Function, onReload: Function, onCopyPath: Function, onReveal?: Function, onRender?: Function, onPrint?: Function, onTrashArtifact?: Function, registerRef: Function }} props - book and chapter, the listing state and every row action.
     * @returns {import('react').ReactElement} the block.
     */
    function ChapterArtifacts(props) {
      const state = props.state
      const phase = state === undefined ? 'loading' : state.phase
      const items = state !== undefined && Array.isArray(state.items) ? state.items : []
      const records = state !== undefined && state.products !== null && typeof state.products === 'object' ? state.products : {}
      const truncated = state !== undefined && state.truncated === true
      // Long chapters get a lot of products; collapse long lists by default.
      const [collapsed, setCollapsed] = useState(true)
      // One open/closed flag per product for its artifact conversations.
      const [openProducts, setOpenProducts] = useState(() => new Set())
      // One flag per producer group. Collapsed by default: the artifact area
      // answers "which session wrote what" first, and the files only on demand.
      const [openGroups, setOpenGroups] = useState(() => new Set())
      const products = productsOf(items)
      const groups = groupsBySource(products, records)
      // Old products have no provenance row; their sessions still hold the tool
      // call that wrote the file. Ask the Host to trace them once per set of
      // unrecorded products, then the listing reloads with real groups. The
      // signature makes a product written later trigger its own pass.
      useEffect(() => {
        if (phase !== 'ready' || typeof props.onTraceProducts !== 'function') return
        const missing = products
          .filter(product => records[product.stem] === undefined)
          .map(product => product.stem)
          .sort()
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
      const toggleProduct = stem => setOpenProducts(previous => {
        const next = new Set(previous)
        if (next.has(stem)) next.delete(stem)
        else next.add(stem)
        return next
      })
      const toggleGroup = key => setOpenGroups(previous => {
        const next = new Set(previous)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
      const renderMarkdown = file => {
        if (props.canRender === true && typeof props.onRender === 'function') props.onRender(file, props.code)
        else if (typeof props.onEnvRequired === 'function') props.onEnvRequired('render')
      }

      /** One product card: formats, name, size/time, open, more, artifact conversations. */
      const productCard = product => {
        const sessions = sessionsOfProduct(props.sessionIndex, props.bookId, props.code, product.stem)
        const sessionTotal = artifactSessionCount(sessions)
        const sessionsOpen = openProducts.has(product.stem)
        const canDelete = file => file.kind === 'pdf' || props.allowNonPdfDelete === true || /_export\.annots\.json$/i.test(file.name)
        const menuRows = []
        if (typeof props.onReveal === 'function') {
          menuRows.push({ id: 'reveal', label: format('revealAction'), run: () => props.onReveal(product.primary, props.code) })
        }
        if (product.markdown !== null && typeof props.onRender === 'function') {
          menuRows.push({ id: 'render', label: format('renderAction'), run: () => renderMarkdown(product.markdown) })
        }
        if (product.markdown !== null && typeof props.onPrint === 'function') {
          menuRows.push({ id: 'print', label: format('printAction'), run: () => props.onPrint(product.markdown, props.code) })
        }
        // P2 2.2b: the provenance row names the conversation that published this
        // product. Opening it goes back to that conversation directly, so the
        // product can be continued where it was produced (the artifact-scoped
        // "续用/另起" stays in the 产物会话 list below).
        const source = sourceSessionState(records[product.stem], props.sessionIndex)
        if (source.sessionId !== '') {
          if (menuRows.length > 0) menuRows.push({ id: 'sep-source', separator: true })
          menuRows.push({
            id: 'source-session',
            label: source.available ? format('artifactSourceOpen') : format('artifactSourceGone'),
            disabled: !source.available || typeof props.onOpenSession !== 'function',
            run: () => {
              if (source.available && typeof props.onOpenSession === 'function') props.onOpenSession(source.sessionId)
            },
          })
        }
        const deletable = product.files.filter(canDelete)
        if (deletable.length > 0 && typeof props.onTrashArtifact === 'function') {
          if (menuRows.length > 0) menuRows.push({ id: 'sep', separator: true })
          for (const file of deletable) {
            menuRows.push({
              id: `trash-${file.name}`,
              label: `${format('trashAction')} ${artifactBadge(file)}`,
              run: () => props.onTrashArtifact(file, props.code),
            })
          }
        }
        return h('li', {
          key: product.stem,
          className: 'md-product',
          ref: node => {
            for (const file of product.files) props.registerRef(rowKey(file), node)
          },
        },
          h('div', {
            className: 'md-product-head',
            onContextMenu: event => {
              // Keep the old right-click shortcuts for mouse users: Markdown
              // renders, a PDF goes to the trash.
              if (product.markdown !== null) {
                event.preventDefault()
                renderMarkdown(product.markdown)
                return
              }
              if (product.primary.kind === 'pdf' && typeof props.onTrashArtifact === 'function') {
                event.preventDefault()
                props.onTrashArtifact(product.primary, props.code)
              }
            },
          },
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
            menuRows.length === 0 ? null : h(ProductMoreMenu, { rows: menuRows })
          ),
          props.mathMode === true
            ? h('div', { className: 'md-product-sessions' },
              h('button', {
                type: 'button',
                className: 'md-artifact-session-toggle',
                'aria-expanded': sessionsOpen ? 'true' : 'false',
                onClick: () => toggleProduct(product.stem),
              }, `${format('artifactSessions')} ${sessionTotal} · ${sessionsOpen ? format('artifactsCollapse') : format('artifactsExpand')}`),
              sessionsOpen
                ? h('div', { className: 'md-product-session-groups' },
                  ['extract', 'qa', 'exercise'].map(mode => {
                    const rows = sessions !== undefined && Array.isArray(sessions[mode]) ? sessions[mode] : []
                    return h('div', { key: mode, className: 'md-session-group' },
                      h('div', { className: 'md-session-group-head' },
                        h('span', { className: 'md-session-mode' }, format(`mode.${mode}`)),
                        typeof props.onArtifactSession === 'function'
                          ? h(SessionGroupMenu, {
                            chapter: props.chapter,
                            mode,
                            artifact: product.stem,
                            busy: false,
                            available: props.sessionIndex !== undefined && props.sessionIndex !== null && props.sessionIndex.loaded === true,
                            creating: false,
                            onNewSession: (chapter, sessionMode, options) => props.onArtifactSession(props.chapter, product.stem, sessionMode, options),
                          })
                          : null),
                      rows.length === 0
                        ? null
                        : h('ul', { className: 'md-session-list' }, rows.map(entry => h('li', { key: entry.id, className: 'md-session-row' },
                          h(KitButton, {
                            type: 'button',
                            className: 'md-session',
                            onClick: () => props.onOpenSession(entry.id),
                          }, h('span', { className: 'md-session-name' }, entry.title === '' ? entry.displayTitle : entry.title)))))
                    )
                  }))
                : null)
            : null
        )
      }

      /**
       * The producer group's head: one row per session that has products. The
       * whole row is the expand/collapse control; it never opens the session
       * (that lives in the 会话 list above), and the mode is not repeated here —
       * the session title already says it, and a mode-first row read as grouping
       * by type.
       */
      const sourceHead = (group, open) => {
        const count = group.products.length
        const label = group.source === null
          ? format('artifactSourceUnknown')
          : (typeof group.source.title === 'string' && group.source.title !== '' ? group.source.title : format('artifactSourceUnnamed'))
        const head = h('button', {
          type: 'button',
          className: 'md-product-group-head',
          'aria-expanded': open ? 'true' : 'false',
          onClick: () => toggleGroup(group.key),
        },
          h('span', { className: 'md-product-group-chevron', 'aria-hidden': true }, open ? '▾' : '▸'),
          h('span', { className: 'md-product-source-name', title: label }, label),
          h('span', { className: 'md-product-group-count' }, format('artifactGroupCount', { n: count })),
          group.source === null
            ? null
            : h('span', { className: 'md-product-source-time' }, formatDate(group.source.updatedAt)))
        if (group.source === null) return head
        // 2.2b: the source row opens the conversation that published these
        // products; a session the index no longer knows stays a disabled label.
        const sourceState = sourceSessionState(group.source, props.sessionIndex)
        return h('div', { className: 'md-product-group-row' },
          head,
          h('button', {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost md-product-group-open',
            title: sourceState.available ? format('artifactSourceOpen') : format('artifactSourceGone'),
            disabled: !sourceState.available || typeof props.onOpenSession !== 'function',
            onClick: () => {
              if (sourceState.available && typeof props.onOpenSession === 'function') props.onOpenSession(sourceState.sessionId)
            },
          }, format('artifactSourceOpen')))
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
      } else if (items.length === 0) {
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
        body = h('div', { className: 'md-product-groups' }, groups.map(group => {
          const open = openGroups.has(group.key)
          return h('section', { key: group.key, className: 'md-product-group' },
            sourceHead(group, open),
            open ? h('ul', { className: 'md-product-list' }, group.products.map(productCard)) : null)
        }))
      }
      return h('section', {
        className: 'md-artifacts',
        'aria-label': `${props.code} ${format('artifactsTitle')}`,
        'aria-busy': phase === 'loading' ? 'true' : undefined,
      },
        h('div', { className: 'md-artifacts-head' },
          h('span', { className: 'md-artifacts-title' }, format('artifactsTitle')),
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
  ChapterArtifacts,
  PreviewPane,
  sourceSessionState,
}
