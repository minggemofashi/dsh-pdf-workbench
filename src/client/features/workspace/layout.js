/**
 * WorkspaceLayout: the workbench layout the reader remembers per chapter.
 *
 * Contract (P0 §3.1, frozen 2026-12-09): one record per `book|code` holding the
 * layout (`single` | `split`), the split ratio, which pane has focus, and each
 * pane's tabs. Only descriptions live here; the page, zoom and scroll belong to
 * the pane that is reading. Stored JSON is UI metadata — a bad or unknown
 * record reads as the empty layout (single column, just the chapter PDF) and
 * never as an exception.
 *
 * `reduceWorkspace` is pure so the rules are testable without a browser, and it
 * returns the same object when an action changes nothing. `dispatchWorkspace`
 * is the one writer: it applies the reducer, persists and notifies.
 * @module dsh-pdf-workbench/client/features/workspace/layout
 */

import { WORKSPACE_LAYOUT_KEY } from '../../shared/storage-keys.js'

    /** Schema version of `pdfdesk:workspace`. */
    const WORKSPACE_VERSION = 1
    /** Split ratio used before any chapter or the retired blank split has one. */
    const DEFAULT_RATIO = 0.5
    /** The contract's clamp: a pane may take a quarter to three quarters. */
    const RATIO_MIN = 0.25
    const RATIO_MAX = 0.75
    /** Left then right. `single` shows pane 0 only, and keeps pane 1 for later. */
    const PANE_COUNT = 2
    const LAYOUT_SINGLE = 'single'
    const LAYOUT_SPLIT = 'split'
    /**
     * Content kinds the contract names. `chat` is P3; `html` is a produced
     * product (S2b); `notebook` is the chapter's saved notes page (B1,
     * 2026-12-11), one per chapter and shown in either surface.
     */
    const TAB_KINDS = new Set(['reader', 'note', 'blank', 'translated', 'chat', 'html', 'notebook', 'addon'])
    /** Kinds whose tab names one file; the others are the chapter itself. */
    const NAMED_KINDS = new Set(['note', 'chat', 'html'])
    /**
     * The shape of an add-on tab's name: `<provider>:<view>` (D3, 2026-12-19).
     * The workbench only stores and renders the name; the optional add-on owns
     * what it means, its label and the page URL behind it.
     */
    const ADDON_TAB_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}:[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u
    /** Longest stored page title for an add-on tab. */
    const ADDON_TAB_TITLE_MAX = 120
    /** The optional note-section scope of one add-on tab (new mindmaps). */
    const ADDON_SECTION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/u

    /**
     * Whether a value is a well-formed add-on tab name (`provider:view`).
     * @param {*} value - the candidate.
     * @returns {boolean} true when it names one provider view.
     */
    function isAddonTabName(value) {
      return typeof value === 'string' && ADDON_TAB_NAME_PATTERN.test(value)
    }

    /**
     * A ratio inside `[0.25, 0.75]`, rounded to three decimals so a drag cannot
     * grow the stored JSON without bound.
     * @param {*} value - the wanted ratio.
     * @param {number} [fallback] - value to use when the input is not a number.
     * @returns {number} the clamped ratio.
     */
    function clampRatio(value, fallback = DEFAULT_RATIO) {
      const ratio = Number(value)
      if (!Number.isFinite(ratio)) return fallback
      const clamped = Math.min(RATIO_MAX, Math.max(RATIO_MIN, ratio))
      return Math.round(clamped * 1000) / 1000
    }

    /**
     * The storage key of one chapter: `<bookId>|<code>`.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} the key, or '' when either half is missing.
     */
    function layoutKey(bookId, code) {
      if (typeof bookId !== 'string' || typeof code !== 'string') return ''
      if (bookId === '' || code === '') return ''
      return `${bookId}|${code}`
    }

    /**
     * The chapter an owned tab belongs to. A `reader` tab has carried an owner
     * since P3 W1 (2026-12-10, another chapter's PDF opened into this pane);
     * 2026-12-16 the owned `blank` tab joins it so a worksheet opened while
     * reading chapter 19 stays chapter 19's, even inside chapter 18's record.
     * A bare kind (no owner) belongs to the chapter that owns the record.
     * @param {*} tab - the candidate.
     * @returns {{ bookId: string, code: string } | null} the owner, or null.
     */
    function chapterOwnerOf(tab) {
      if (tab === null || typeof tab !== 'object') return null
      if (tab.kind !== 'reader' && tab.kind !== 'blank') return null
      if (typeof tab.bookId !== 'string' || typeof tab.code !== 'string') return null
      if (tab.bookId === '' || tab.code === '') return null
      return { bookId: tab.bookId, code: tab.code }
    }

    /**
     * The chapter a `reader` tab reads from, when it is not this chapter's own
     * PDF (P3 W1, 2026-12-10). Kept reader-only: most callers reason about PDF
     * documents, while {@link chapterOwnerOf} also sees an owned worksheet.
     * @param {*} tab - the candidate.
     * @returns {{ bookId: string, code: string } | null} the owner, or null.
     */
    function tabChapterOf(tab) {
      if (tab === null || typeof tab !== 'object' || tab.kind !== 'reader') return null
      return chapterOwnerOf(tab)
    }

    /**
     * A tab as it is allowed to be stored: a known kind, and a name for the
     * kinds that identify a file.
     * @param {*} tab - the candidate.
     * @returns {{ kind: string, name?: string, bookId?: string, code?: string, title?: string } | null} the cleaned tab, or null.
     */
    function validTab(tab) {
      if (tab === null || typeof tab !== 'object') return null
      const kind = typeof tab.kind === 'string' ? tab.kind : ''
      if (!TAB_KINDS.has(kind)) return null
      // An add-on tab (D3, 2026-12-19) is named `<provider>:<view>` and keeps
      // the chapter it belongs to: the page it draws is per chapter, so one
      // add-on view in chapter 2 is not the same tab as the same view in
      // chapter 3. A bad name or a missing chapter drops the whole tab; the
      // rest of the stored record survives.
      if (kind === 'addon') {
        const name = typeof tab.name === 'string' ? tab.name : ''
        if (!isAddonTabName(name)) return null
        if (typeof tab.bookId !== 'string' || tab.bookId === '') return null
        if (typeof tab.code !== 'string' || tab.code === '') return null
        const title = typeof tab.title === 'string'
          ? tab.title.replace(/\s+/gu, ' ').trim().slice(0, ADDON_TAB_TITLE_MAX)
          : ''
        const sectionId = typeof tab.sectionId === 'string' && ADDON_SECTION_PATTERN.test(tab.sectionId.trim())
          ? tab.sectionId.trim() : ''
        return {
          kind, name, bookId: tab.bookId, code: tab.code,
          ...(title === '' ? {} : { title }),
          ...(sectionId === '' ? {} : { sectionId }),
        }
      }
      if (kind === 'reader' || kind === 'blank') {
        const owner = chapterOwnerOf(tab)
        if (owner === null) return { kind }
        const title = typeof tab.title === 'string' ? tab.title : ''
        return title === ''
          ? { kind, bookId: owner.bookId, code: owner.code }
          : { kind, bookId: owner.bookId, code: owner.code, title }
      }
      const name = typeof tab.name === 'string' ? tab.name : ''
      if (NAMED_KINDS.has(kind)) return name === '' ? null : { kind, name }
      // `translated` describes the chapter itself; a stray name on it is
      // dropped rather than stored.
      return { kind }
    }

    /**
     * The identity of a tab: two tabs with the same id are the same content.
     * @param {{ kind: string, name?: string, bookId?: string, code?: string }} tab - a valid tab.
     * @returns {string} the id.
     */
    function layoutTabId(tab) {
      const owner = chapterOwnerOf(tab)
      if (owner !== null) return `${tab.kind}|${owner.bookId}|${owner.code}`
      if (tab.kind === 'reader' || tab.kind === 'blank') return `${tab.kind}|`
    if (tab.kind === 'addon') {
      const section = typeof tab.sectionId === 'string' && tab.sectionId !== '' ? `|${tab.sectionId}` : ''
      return `${tab.kind}|${tab.name ?? ''}|${tab.bookId ?? ''}|${tab.code ?? ''}${section}`
    }
      return `${tab.kind}|${tab.name ?? ''}`
    }

    /**
     * The tab that describes one open document.
     *
     * A chapter PDF is `reader`, its translated file is `translated`, and a
     * produced PDF is `note` under its file name. The reader state is the only
     * truth about what is open; this translates it into the stored description.
     * @param {{ name?: string, variant?: string }} doc - the reader's document.
     * @returns {{ kind: string, name?: string }} the tab.
     */
    function layoutTabOfDocument(doc) {
      const variant = doc !== null && doc !== undefined && doc.variant === 'translated' ? 'translated' : ''
      if (variant !== '') return { kind: 'translated' }
      const name = doc !== null && doc !== undefined && typeof doc.name === 'string' ? doc.name : ''
      return name === '' ? { kind: 'reader' } : { kind: 'note', name }
    }

    /**
     * The `openReader` target a tab names.
     *
     * `reader` and `translated` are the chapter itself, so only the variant
     * changes. A `note` tab names one produced PDF. `blank`, `chat`, `html`
     * and `notebook` have no reader target (P1/P3/S2b/B1), so the caller must
     * not switch to them: the single layout draws them itself and leaving the
     * split cannot open them.
     * A `reader` tab owned by another chapter has no target here too: P3 W1
     * keeps the 100% reader on one chapter, so the tab strip hides it and
     * leaving the split cannot open a foreign PDF under this chapter's name.
     * @param {{ kind: string, name?: string, bookId?: string, code?: string }} tab - a valid tab.
     * @param {{ bookId: string, code: string, title?: string, bookTitle?: string, fileName?: string }} base - the chapter around it.
     * @returns {object | null} an `openReader` target, or null when unsupported.
     */
    function layoutTabTarget(tab, base) {
      if (tab === null || typeof tab !== 'object') return null
      if (tab.kind === 'reader') {
        if (tabChapterOf(tab) !== null) return null
        return { ...base, fileName: base.fileName ?? '', name: '' }
      }
      if (tab.kind === 'translated') return { ...base, fileName: base.fileName ?? '', name: '', variant: 'translated' }
      if (tab.kind === 'note') return { ...base, fileName: '', name: tab.name ?? '' }
      return null
    }

    /**
     * The chapters a chat tab may be switched to (P3 W1, 2026-12-10): only the
     * chapter PDFs this chapter's panes already have open.
     *
     * A pane's `reader` tab with no owner is this chapter's own PDF, so it
     * counts as `base`; a tab with an owner is another chapter's PDF opened
     * into the pane. One chapter appears once, in pane order then tab order,
     * and a chapter nobody opened is not injected: the chat switch changes the
     * conversation's `bookId`/`code`, not the layout.
     * @param {object} chapter - the chapter layout.
     * @param {{ bookId: string, code: string, title?: string }} base - the chapter around it.
     * @returns {Array<{ bookId: string, code: string, title: string }>} the open chapters.
     */
    function openChapterOptions(chapter, base) {
      const around = base !== null && typeof base === 'object' ? base : {}
      const baseBookId = typeof around.bookId === 'string' ? around.bookId : ''
      const baseCode = typeof around.code === 'string' ? around.code : ''
      const baseTitle = typeof around.title === 'string' ? around.title : ''
      const panes = chapter !== null && typeof chapter === 'object' && Array.isArray(chapter.panes) ? chapter.panes : []
      const options = []
      const seen = new Set()
      for (const pane of panes) {
        const tabs = pane !== null && typeof pane === 'object' && Array.isArray(pane.tabs) ? pane.tabs : []
        for (const tab of tabs) {
          if (tab === null || typeof tab !== 'object' || tab.kind !== 'reader') continue
          const owner = tabChapterOf(tab)
          const bookId = owner === null ? baseBookId : owner.bookId
          const code = owner === null ? baseCode : owner.code
          const key = layoutKey(bookId, code)
          if (key === '' || seen.has(key)) continue
          seen.add(key)
          const ownTitle = owner !== null && typeof tab.title === 'string' ? tab.title : ''
          const sameAsBase = owner === null || (owner.bookId === baseBookId && owner.code === baseCode)
          const title = ownTitle !== '' ? ownTitle : (sameAsBase && baseTitle !== '' ? baseTitle : code)
          options.push({ bookId, code, title })
        }
      }
      return options
    }

    /**
     * Put one tab in the single main column: the focused pane receives it and
     * the chapter leaves the split. `openTab` owns the one-copy rule, so an
     * existing copy in either pane is lit in place instead of duplicated.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @param {{ kind: string, name?: string }} tab - the tab to show in main.
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function mainTabActions(chapter, key, tab) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      const source = validTab(tab)
      if (source === null) return []
      const pane = chapter.focus === 1 ? 1 : 0
      return [
        { type: 'openTab', chapter: key, pane, tab: source },
        { type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE },
      ]
    }

    /**
     * The store actions that open the chapter's blank sheet in the main column.
     * A blank tab names the chapter, not one file: the contract carries no id,
     * and the stage always shows the newest sheet. An existing copy in either
     * pane is lit in place; a new one joins the focused pane and the chapter
     * returns to the single layout so the sheet fills the main column.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @param {{ bookId?: string, code?: string, title?: string }} [owner] - another chapter's worksheet (2026-12-16); omitted opens this record's own blank.
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function blankTabActions(chapter, key, owner) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      const owned = owner !== null && owner !== undefined && typeof owner === 'object'
        && typeof owner.bookId === 'string' && owner.bookId !== ''
        && typeof owner.code === 'string' && owner.code !== ''
      const tab = owned
        ? { kind: 'blank', bookId: owner.bookId, code: owner.code, ...(typeof owner.title === 'string' && owner.title !== '' ? { title: owner.title } : {}) }
        : { kind: 'blank' }
      return mainTabActions(chapter, key, tab)
    }

    /**
     * The store actions that put one document into a chosen pane (P1.5b-2
     * follow-up, 2026-12-09). The view switch's split picture is a placement
     * control, not a focus switch: the document being read goes to the half
     * that was clicked.
     *
     * The store keeps one copy of a content per chapter, so a tab that still
     * lives in the other pane is closed there first and reopened on the target.
     * A null tab only focuses the target (there is nothing to place).
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @param {{ kind: string, name?: string } | null | undefined} tab - the content to place.
     * @param {number} [pane] - the target pane (0 or 1).
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function placeTabActions(chapter, key, tab, pane) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      const target = pane === 1 ? 1 : 0
      const source = validTab(tab)
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      const actions = []
      if (source !== null) {
        const id = layoutTabId(source)
        // An add-on view may sit in both panes at once (D3): placing it in one
        // pane must not close the copy the other pane owns. Every other content
        // keeps the chapter-wide one-copy rule and is closed in the other pane.
        if (source.kind !== 'addon') {
          for (let index = 0; index < panes.length; index += 1) {
            if (index === target) continue
            const tabs = Array.isArray(panes[index].tabs) ? panes[index].tabs : []
            const found = tabs.findIndex(item => layoutTabId(item) === id)
            if (found >= 0) {
              actions.push({ type: 'closeTab', chapter: key, pane: index, index: found })
              break
            }
          }
        }
        actions.push({ type: 'openTab', chapter: key, pane: target, tab: source })
      }
      actions.push({ type: 'focusPane', chapter: key, pane: target })
      actions.push({ type: 'setLayout', chapter: key, layout: LAYOUT_SPLIT })
      return actions
    }

    /**
     * The actions that open one produced document beside the chapter (P2 2.3):
     * the split's focused pane receives it, and a chapter still in the single
     * layout opens its right pane. The chapter PDF stays where it is.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @param {{ kind: string, name?: string } | null | undefined} tab - the document to open.
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function documentOpenActions(chapter, key, tab) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      const pane = chapter.layout === LAYOUT_SPLIT && chapter.focus === 0 ? 0 : 1
      return placeTabActions(chapter, key, tab, pane)
    }

    /**
     * The store actions that light the chapter PDF in the pane a produced
     * document does not take (2026-12-13).
     *
     * Opening a product from the book drawer placed it in one half but left
     * the other half on whatever tab the record held, so the page being read
     * could be missing from the screen. `openTab` lights the `reader` tab
     * where it already sits — the store keeps one copy of a content per
     * chapter — and appends it otherwise; a half that already shows the
     * chapter PDF is left alone. The single column keeps its old placement:
     * the split it opens already has the chapter PDF on the left, and the
     * caller asked for no change there.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function readerBesideActions(chapter, key) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      if (!Array.isArray(chapter.panes) || chapter.panes.length < PANE_COUNT) return []
      if (chapter.layout !== LAYOUT_SPLIT) return []
      const documentPane = chapter.focus === 1 ? 1 : 0
      const other = documentPane === 1 ? 0 : 1
      const pane = chapter.panes[other]
      if (pane === null || pane === undefined || typeof pane !== 'object') return []
      const tabs = Array.isArray(pane.tabs) ? pane.tabs : []
      const lit = tabs[pane.active]
      const alreadyLit = lit !== null && lit !== undefined && typeof lit === 'object'
        && lit.kind === 'reader' && tabChapterOf(lit) === null
      if (alreadyLit) return []
      return [{ type: 'openTab', chapter: key, pane: other, tab: { kind: 'reader' } }]
    }

    /**
     * The store actions behind an entry that opens the chapter's document from
     * outside the reader (2026-12-12), such as the chapter page's `打开 PDF`.
     *
     * The 100% column draws the tab its focused pane has lit, and the notebook
     * is the visible case (B1), so loading a file is not enough: a record left
     * on a note, notebook or other tab would keep drawing that tab instead of
     * the PDF the caller is about to open. This lights the tab that names the
     * document — `openTab` finds it in either pane, focuses that pane and
     * lights it; otherwise it appends to the focused pane — and then enters the
     * single layout. The `setLayout` is unconditional because the chapter page
     * always enters in the one column (2026-12-09), however the record was
     * stored. An empty record already holds this chapter's lit reader tab, so
     * applying the list changes nothing and the store writes nothing.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @param {{ kind: string, name?: string } | null | undefined} tab - the document to light.
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function chapterOpenActions(chapter, key, tab) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      if (!Array.isArray(chapter.panes)) return []
      const document = validTab(tab)
      if (document === null) return []
      const focus = chapter.focus === 1 ? 1 : 0
      return [
        { type: 'openTab', chapter: key, pane: focus, tab: document },
        { type: 'setLayout', chapter: key, layout: LAYOUT_SINGLE },
      ]
    }

    /**
     * The store actions behind the main column's `聊天` entry (2026-12-17):
     * chat is a first-class main-column stage like the notebook and produced
     * HTML. A chapter's chat opens in the focused pane and the layout becomes
     * single; an existing copy in either pane is lit in place under the
     * store's one-copy rule. Split-pane `＋ → 聊天` keeps its own pane-local
     * `placeTabActions` path and is not routed through here.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function chatOpenActions(chapter, key) {
      return mainTabActions(chapter, key, { kind: 'chat', name: 'chat' })
    }

    /**
     * The actions that light the chapter's saved notebook in one pane (B1,
     * 2026-12-11). The notebook is a tab, not a document: it names the chapter
     * and the page draws it, so there is no reader target.
     *
     * Boss's pick: both surfaces show it, the 100% column and a split pane, and
     * since 2026-12-11 17:5x it always sits *beside* the document: the caller
     * names the other half (the 100% column passes the pane opposite its strip,
     * a split pane the one opposite the entry). The store keeps one copy of a
     * content per chapter, so a copy the other pane still holds is closed first
     * (that close moves no focus), and the explicit `focusPane` keeps the
     * outcome even when the tab was already open in the target pane.
     *
     * A chapter still in the single layout opens the split: there is no second
     * half to show the notebook in otherwise. The caller is expected to put the
     * document being read into the opposite pane first, so the switch never
     * replaces what the user was reading.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @param {number} pane - the pane the notebook belongs in (0 or 1).
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function notebookOpenActions(chapter, key, pane) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      const target = pane === 1 ? 1 : 0
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      const actions = []
      for (let index = 0; index < panes.length; index += 1) {
        if (index === target) continue
        const other = panes[index]
        if (other === null || typeof other !== 'object') continue
        const tabs = Array.isArray(other.tabs) ? other.tabs : []
        const found = tabs.findIndex(tab => tab !== null && typeof tab === 'object' && tab.kind === 'notebook')
        if (found >= 0) {
          actions.push({ type: 'closeTab', chapter: key, pane: index, index: found })
          break
        }
      }
      actions.push({ type: 'openTab', chapter: key, pane: target, tab: { kind: 'notebook' } })
      actions.push({ type: 'focusPane', chapter: key, pane: target })
      // The notebook is a second half, not a replacement (boss 2026-12-11
      // 17:5x): the 100% column has to show both, so the single layout opens
      // the split. A chapter already split keeps its layout and ratio.
      if (chapter.layout === LAYOUT_SINGLE) {
        actions.push({ type: 'setLayout', chapter: key, layout: LAYOUT_SPLIT })
      }
      return actions
    }

    /**
     * The actions that close every tab of one deleted document (P2 2.3): a
     * produced PDF or HTML (S2b) may sit in either pane, and a stale tab would
     * open a file that no longer exists. Indices are emitted high-to-low per
     * pane, so applying them in order stays valid.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @param {string} name - the document's file name.
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function closeDocumentTabActions(chapter, key, name) {
      if (key === '' || typeof name !== 'string' || name === '' || chapter === null || typeof chapter !== 'object') return []
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      const actions = []
      for (let pane = 0; pane < panes.length; pane += 1) {
        const tabs = Array.isArray(panes[pane].tabs) ? panes[pane].tabs : []
        for (let index = tabs.length - 1; index >= 0; index -= 1) {
          const tab = tabs[index]
          if (tab !== null && typeof tab === 'object' && (tab.kind === 'note' || tab.kind === 'html') && tab.name === name) {
            actions.push({ type: 'closeTab', chapter: key, pane, index })
          }
        }
      }
      return actions
    }

    /**
     * The store actions that keep one emptied pane from becoming a dead end
     * (2026-12-13): closing a pane's last tab, deleting the product it showed
     * or moving the notebook out of it leaves `tabs: []`, and the split then
     * draws nothing but the `＋` hint.
     *
     * The chapter PDF is the page the workspace always has, so an empty half
     * asks for its `reader` tab. The store keeps one copy of a content per
     * chapter, so the reducer never duplicates it: when the PDF already sits
     * in the other pane the action focuses that pane and lights it there, and
     * the user is handed the reading page instead of an empty half.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @param {number} pane - the pane that must not stay empty (0 or 1).
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function emptyPaneActions(chapter, key, pane) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      const index = pane === 1 ? 1 : 0
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      const target = panes[index]
      if (target === null || target === undefined || typeof target !== 'object') return []
      const tabs = Array.isArray(target.tabs) ? target.tabs : []
      if (tabs.length > 0) return []
      return [{ type: 'openTab', chapter: key, pane: index, tab: { kind: 'reader' } }]
    }

    /**
     * One empty pane.
     * @returns {{ tabs: Array<object>, active: number }} the pane.
     */
    function emptyPane() {
      return { tabs: [], active: 0 }
    }

    /**
     * The panes of a chapter that has no stored record: just the chapter PDF on
     * the left, an empty right pane.
     * @returns {Array<{ tabs: Array<object>, active: number }>} two panes.
     */
    function emptyPanes() {
      return [
        { tabs: [{ kind: 'reader' }], active: 0 },
        emptyPane(),
      ]
    }

    /**
     * A chapter with no stored record: single column, the chapter PDF.
     * @param {number} [ratio] - the split ratio to remember (clamped).
     * @returns {object} the chapter layout.
     */
    function emptyChapter(ratio) {
      return {
        layout: LAYOUT_SINGLE,
        ratio: clampRatio(ratio),
        focus: 0,
        panes: emptyPanes(),
      }
    }

    /**
     * The whole stored record with no chapters.
     * @param {number} [seedRatio] - the ratio new chapters start at (clamped).
     * @returns {{ version: number, defaultRatio: number, chapters: object }} the layout.
     */
    function emptyLayout(seedRatio) {
      return {
        version: WORKSPACE_VERSION,
        defaultRatio: clampRatio(seedRatio),
        chapters: {},
      }
    }

    /**
     * Read one pane from storage: unknown tabs dropped, duplicates dropped, the
     * active index clamped into the surviving list.
     * @param {*} raw - the stored pane.
     * @returns {{ tabs: Array<object>, active: number }} the cleaned pane.
     */
    function readPane(raw) {
      if (raw === null || typeof raw !== 'object') return emptyPane()
      const tabs = []
      const seen = new Set()
      const source = Array.isArray(raw.tabs) ? raw.tabs : []
      for (const candidate of source) {
        const tab = validTab(candidate)
        if (tab === null) continue
        const id = layoutTabId(tab)
        if (seen.has(id)) continue
        seen.add(id)
        tabs.push(tab)
      }
      const wanted = Number.isInteger(raw.active) ? raw.active : 0
      const active = tabs.length === 0 ? 0 : Math.min(Math.max(0, wanted), tabs.length - 1)
      return { tabs, active }
    }

    /**
     * Read one chapter from storage.
     * @param {*} raw - the stored chapter.
     * @param {number} defaultRatio - the record's default ratio.
     * @returns {object} the cleaned chapter.
     */
    function readChapter(raw, defaultRatio) {
      if (raw === null || typeof raw !== 'object') return emptyChapter(defaultRatio)
      const ratio = clampRatio(raw.ratio, defaultRatio)
      const layout = raw.layout === LAYOUT_SPLIT ? LAYOUT_SPLIT : LAYOUT_SINGLE
      const focus = raw.focus === 1 ? 1 : 0
      const stored = Array.isArray(raw.panes) ? raw.panes : []
      // A record with no panes is as unusable as a missing one: fall back to
      // the chapter PDF rather than an empty strip the reader cannot escape.
      if (stored.length === 0) return { layout, ratio, focus, panes: emptyPanes() }
      const panes = []
      for (let index = 0; index < PANE_COUNT; index += 1) panes.push(index < stored.length ? readPane(stored[index]) : emptyPane())
      return { layout, ratio, focus, panes }
    }

    /**
     * Validate one parsed `pdfdesk:workspace` value. Anything this build cannot
     * understand becomes the empty layout instead of an exception.
     * @param {*} raw - the parsed JSON (or anything else).
     * @returns {{ version: number, defaultRatio: number, chapters: object }} the layout.
     */
    function readLayout(raw) {
      if (raw === null || typeof raw !== 'object') return emptyLayout()
      if (raw.version !== WORKSPACE_VERSION) return emptyLayout()
      const layout = emptyLayout(raw.defaultRatio)
      const chapters = raw.chapters !== null && typeof raw.chapters === 'object' ? raw.chapters : {}
      for (const [key, value] of Object.entries(chapters)) {
        if (key === '') continue
        layout.chapters[key] = readChapter(value, layout.defaultRatio)
      }
      return layout
    }

    /**
     * Take a record seeded from the retired blank split back to the 50/50
     * default (P1.5b-2 follow-up, 2026-12-09).
     *
     * `defaultRatio` used to be read once from `pdfdesk:blankSplit`, the share
     * the old blank pane had. That number is not a split ratio (0.382 in the
     * boss's profile): using it made the left pane look much narrower than the
     * right. A chapter that still carries the seed is reset to 50/50; a chapter
     * the user has dragged keeps its own ratio. The migration is idempotent and
     * self-limiting: after the first read `defaultRatio` is 0.5, so it never
     * runs again.
     * @param {object} layout - the layout read from storage.
     * @returns {object} the same layout when clean, else a migrated copy.
     */
    function migrateSeededRatio(layout) {
      if (layout === null || typeof layout !== 'object') return layout
      if (layout.defaultRatio === DEFAULT_RATIO) return layout
      const seeded = layout.defaultRatio
      const chapters = {}
      for (const [key, chapter] of Object.entries(layout.chapters ?? {})) {
        chapters[key] = chapter !== null && typeof chapter === 'object' && chapter.ratio === seeded
          ? { ...chapter, ratio: DEFAULT_RATIO }
          : chapter
      }
      return { ...layout, defaultRatio: DEFAULT_RATIO, chapters }
    }

    /**
     * Read `pdfdesk:workspace`. A missing key starts a fresh 50/50 layout; a
     * broken one reads as the empty layout; a record seeded from the retired
     * blank split is migrated once and written back.
     * @returns {object} the layout.
     */
    function readWorkspaceStorage() {
      let raw
      try {
        raw = window.localStorage.getItem(WORKSPACE_LAYOUT_KEY)
      } catch {
        return emptyLayout()
      }
      let layout
      if (raw === null || raw === '') {
        layout = emptyLayout()
      } else {
        try {
          layout = readLayout(JSON.parse(raw))
        } catch {
          layout = emptyLayout()
        }
      }
      const migrated = migrateSeededRatio(layout)
      if (migrated !== layout) writeWorkspaceStorage(migrated)
      return migrated
    }

    /**
     * Write `pdfdesk:workspace`. A storage failure is nothing the caller can
     * act on: the in-memory layout still works for this session.
     * @param {object} layout - the layout to store.
     * @returns {void}
     */
    function writeWorkspaceStorage(layout) {
      try {
        window.localStorage.setItem(WORKSPACE_LAYOUT_KEY, JSON.stringify(layout))
      } catch {
        // storage unavailable or full: keep the session value
      }
    }

    /**
     * One pane of a chapter, falling back to the empty chapter when the record
     * has none. Never mutates the stored layout.
     * @param {object} layout - the layout.
     * @param {string} key - the `book|code` key.
     * @returns {object} the chapter.
     */
    function chapterLayout(layout, key) {
      if (key === '') return emptyChapter(layout.defaultRatio)
      const stored = layout.chapters[key]
      return stored === undefined ? emptyChapter(layout.defaultRatio) : stored
    }

    /**
     * Apply one action, returning a new layout (or the same object when the
     * action changes nothing).
     *
     * Actions: `setLayout` (chapter `layout`), `setRatio` (chapter `ratio`),
     * `openTab` (`pane`, `tab`), `closeTab` (`pane`, `index`), `activateTab`
     * (`pane`, `index`), `moveTab` (`pane`, `from`, `to`) and `focusPane`
     * (`pane`). Every action names its `chapter`, the `book|code` key.
     * @param {object} layout - the layout.
     * @param {object} action - the action.
     * @returns {object} the next layout.
     */
    function reduceWorkspace(layout, action) {
      if (layout === null || typeof layout !== 'object') return layout
      if (action === null || typeof action !== 'object') return layout
      const key = typeof action.chapter === 'string' ? action.chapter : ''
      if (key === '') return layout
      const current = chapterLayout(layout, key)
      const next = reduceChapter(current, action)
      if (next === current) return layout
      return { ...layout, chapters: { ...layout.chapters, [key]: next } }
    }

    /**
     * Apply one action to one chapter.
     * @param {object} chapter - the chapter layout.
     * @param {object} action - the action.
     * @returns {object} the next chapter (the same object when nothing changed).
     */
    function reduceChapter(chapter, action) {
      const pane = action.pane === 1 ? 1 : 0
      if (action.type === 'setLayout') {
        const mode = action.layout === LAYOUT_SPLIT ? LAYOUT_SPLIT : LAYOUT_SINGLE
        return chapter.layout === mode ? chapter : { ...chapter, layout: mode }
      }
      if (action.type === 'setRatio') {
        const ratio = clampRatio(action.ratio, chapter.ratio)
        return chapter.ratio === ratio ? chapter : { ...chapter, ratio }
      }
      if (action.type === 'focusPane') {
        return chapter.focus === pane ? chapter : { ...chapter, focus: pane }
      }
      if (action.type === 'activateTab') {
        const target = chapter.panes[pane]
        const index = Number.isInteger(action.index) ? action.index : -1
        if (index < 0 || index >= target.tabs.length) return chapter
        if (chapter.focus === pane && target.active === index) return chapter
        const panes = chapter.panes.map((item, position) => (position === pane ? { ...item, active: index } : item))
        return { ...chapter, focus: pane, panes }
      }
      if (action.type === 'openTab') {
        const tab = validTab(action.tab)
        if (tab === null) return chapter
        const id = layoutTabId(tab)
        // Every chapter content keeps one copy per record — except an add-on
        // view (D3, 2026-12-19): the same provider view may sit in both panes
        // (each pane polls the same server bundle, so the two frames share one
        // version). Within the target pane the one-copy rule still holds:
        // opening it again focuses the existing tab instead of adding another.
        const candidates = tab.kind === 'addon'
          ? [pane]
          : chapter.panes.map((item, position) => position)
        for (const position of candidates) {
          const found = chapter.panes[position].tabs.findIndex(item => layoutTabId(item) === id)
          if (found < 0) continue
          // Within a pane the content lives once: opening it again focuses
          // that pane and its tab instead of adding a second copy.
          if (chapter.focus === position && chapter.panes[position].active === found) return chapter
          const panes = chapter.panes.map((item, index) => (index === position ? { ...item, active: found } : item))
          return { ...chapter, focus: position, panes }
        }
        const target = chapter.panes[pane]
        const tabs = [...target.tabs, tab]
        const panes = chapter.panes.map((item, position) => (position === pane ? { tabs, active: tabs.length - 1 } : item))
        return { ...chapter, focus: pane, panes }
      }
      if (action.type === 'moveTab') {
        // Dragging a tab within its pane (T-20261211-01). `to` is the target
        // index in the list *after* the source was removed, so the strip's
        // drop slot maps directly. The active tab follows the content it
        // pointed at, not the index it happened to have. Unlike the older
        // actions, a `pane` outside 0/1 is refused instead of normalised: only
        // the two strips ever emit this action.
        if (action.pane !== 0 && action.pane !== 1) return chapter
        const target = chapter.panes[pane]
        if (target === undefined) return chapter
        if (target.tabs.length < 2) return chapter
        const from = Number.isInteger(action.from) ? action.from : -1
        const to = Number.isInteger(action.to) ? action.to : -1
        if (from < 0 || from >= target.tabs.length) return chapter
        if (to < 0 || to >= target.tabs.length) return chapter
        if (from === to) return chapter
        const tabs = [...target.tabs]
        const moved = tabs.splice(from, 1)[0]
        tabs.splice(Math.min(Math.max(0, to), tabs.length), 0, moved)
        let active = target.active
        if (active === from) active = to
        else if (from < active && to >= active) active -= 1
        else if (from > active && to <= active) active += 1
        const panes = chapter.panes.map((item, position) => (position === pane ? { tabs, active } : item))
        return { ...chapter, panes }
      }
      if (action.type === 'closeTab') {
        const target = chapter.panes[pane]
        const index = Number.isInteger(action.index) ? action.index : -1
        if (index < 0 || index >= target.tabs.length) return chapter
        const tabs = target.tabs.filter((item, position) => position !== index)
        let active = target.active
        if (index < active) active -= 1
        else if (index === active) active = Math.min(index, tabs.length - 1)
        active = tabs.length === 0 ? 0 : Math.max(0, active)
        const panes = chapter.panes.map((item, position) => (position === pane ? { tabs, active } : item))
        return { ...chapter, panes }
      }
      return chapter
    }

    /** The live layout and its subscribers; the storage read happens once. */
    const workspace = { layout: null, listeners: new Set() }

    /**
     * The current layout, read from storage on first use.
     * @returns {object} the layout.
     */
    function getWorkspace() {
      if (workspace.layout === null) workspace.layout = readWorkspaceStorage()
      return workspace.layout
    }

    /**
     * Listen for layout changes.
     * @param {Function} listener - receives the new layout.
     * @returns {Function} the disposer.
     */
    function subscribeWorkspace(listener) {
      workspace.listeners.add(listener)
      return () => { workspace.listeners.delete(listener) }
    }

    /**
     * The one writer: reduce, persist, notify. A no-op action neither writes nor
     * wakes the readers, so a render that re-states the open document is free.
     * @param {object} action - see {@link reduceWorkspace}.
     * @returns {object} the layout after the action.
     */
    function dispatchWorkspace(action) {
      const current = getWorkspace()
      const next = reduceWorkspace(current, action)
      if (next === current) return current
      workspace.layout = next
      writeWorkspaceStorage(next)
      for (const listener of [...workspace.listeners]) {
        try {
          listener(next)
        } catch {
          // one broken subscriber must not stop the others
        }
      }
      return next
    }

    /**
     * Drop the in-memory copy so the next read goes to storage again. Tests use
     * this; nothing in the app does.
     * @returns {void}
     */
    function resetWorkspace() {
      workspace.layout = null
      workspace.listeners.clear()
    }

export {
  WORKSPACE_VERSION,
  DEFAULT_RATIO,
  RATIO_MIN,
  RATIO_MAX,
  LAYOUT_SINGLE,
  LAYOUT_SPLIT,
  ADDON_TAB_NAME_PATTERN,
  ADDON_TAB_TITLE_MAX,
  isAddonTabName,
  clampRatio,
  layoutKey,
  chapterOwnerOf,
  tabChapterOf,
  validTab,
  layoutTabId,
  layoutTabOfDocument,
  layoutTabTarget,
  openChapterOptions,
  blankTabActions,
  placeTabActions,
  documentOpenActions,
  readerBesideActions,
  chapterOpenActions,
  chatOpenActions,
  notebookOpenActions,
  closeDocumentTabActions,
  emptyPaneActions,
  emptyChapter,
  emptyLayout,
  readLayout,
  readWorkspaceStorage,
  migrateSeededRatio,
  writeWorkspaceStorage,
  chapterLayout,
  reduceWorkspace,
  getWorkspace,
  subscribeWorkspace,
  dispatchWorkspace,
  resetWorkspace,
}
