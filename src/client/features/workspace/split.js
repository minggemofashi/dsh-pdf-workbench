/**
 * The split workspace (P1 1.3): a thin global bar over two panes, each with its
 * own tab strip and its content, plus a draggable divider whose ratio is
 * remembered per chapter. A PDF tab is the right column's `SidePdfView` in
 * `pane` mode; a blank tab (P1.5b) is the chapter's sheet editor, which owns no
 * document at all; an html tab (S2b) is the product's self-contained page in an
 * iframe; a notebook tab (B1) is the chapter's saved notes page, the same stage
 * the 100% column draws.
 *
 * The layout record (`features/workspace/layout.js`) is the only stored truth:
 * which tabs each pane has, which one is lit, which pane has the focus and how
 * wide the panes are. Pages, zoom and the reading mode are *not* stored: they
 * belong to the pane that is reading, so this module keeps them in memory and
 * only uses them when the user leaves the split — the focused pane's document
 * and page are handed to `openReader`, exactly like the one-page layout would
 * have kept them.
 *
 * A pane's PDF is the right column's `SidePdfView` in `pane` mode (plan §8: one
 * pane, one instance), not a third viewer. That mode owns its document (the
 * chapter, a translated variant or a produced PDF), its page and its zoom, and
 * it publishes nothing to the chapter's shared view link.
 * @module dsh-pdf-workbench/client/features/workspace/split
 */

import { SidePdfView, usePaneInfo } from '../reader/side.js'
import { BlankPane } from '../blanks/blanks.js'
import { ChatPane } from '../chat/pane.js'
import { QuotePickButton } from '../chat/attachments.js'
import { NoteViewStage, fetchNoteHtml } from '../notes/view.js'
import { addQuoteToChat, counterpartHtmlTab, isBridgeAddress, isBridgeExtensionAct, isBridgePaneAct, readActMessage, readOpenAddress, readScrollMessage, readSelectionMessage, registerAddressFrame, rememberScrollPosition, requestFrameFocus, restoreScrollPosition, scrollMemoryKey } from './address-bridge.js'
import { addonProviderOf, subscribeAddonTabs, useAddonTabRevision } from './addon-registry.js'
import { bankViewKey, bankViewOf, readBankViewMessage, rememberBankView, restoreBankView } from './html-view.js'
import { ADDRESS_LOCATING, addressMissingText, addressPageOf, findAddressPages, readCachedChapterSource, readChapterSource } from '../reader/address.js'
import { readStoredPage, saveReaderPage } from '../reader/state.js'
import { KitButton } from '../../shared/kit.js'
import { artifactHtmlUrl, downloadArtifactPdf, errorText } from '../../shared/api.js'
import { useThemeDark } from '../../shared/theme.js'
import { useMindmapStyle, writeMindmapStyle } from '../../shared/mindmap-style.js'
import { format, useT } from '../../shared/locale.js'
import { h, useCallback, useEffect, useMemo, useRef, useState } from '../../shared/react.js'
import { CHAPTER_EXERCISES_CHANGED_EVENT } from '../../shared/events.js'
import { TEXTBOOK_EXERCISES_LABEL, TEXTBOOK_EXERCISES_TAB } from '../../shared/textbook.js'
import {
  LAYOUT_SINGLE,
  chapterLayout,
  chapterOwnerOf,
  clampRatio,
  dispatchWorkspace,
  emptyPaneActions,
  getWorkspace,
  layoutKey,
  layoutTabId,
  layoutTabOfDocument,
  layoutTabTarget,
  notebookOpenActions,
  openChapterOptions,
  placeTabActions,
  tabChapterOf,
} from './layout.js'
import { tabDisplayOf, tabLabel, useChapterLayout, ViewMenu } from './tabs.js'
import { TabItem, useTabDrag } from './tab-drag.js'
import { refreshTranslationFacts, useTranslationFacts } from '../translation/facts.js'

    /** The divider's width in CSS pixels; the body's grid and the drag share it. */
    const SPLIT_DIVIDER_PX = 8

    /** Panel width under which the split falls back to the single layout (plan §1.2). */
    const SPLIT_MIN_WIDTH = 900

    /**
     * How long an exercise page waits before the notebook page behind its clicks
     * is read in the background. The page on screen owns the Host's render loop
     * first; this only has to finish before the user clicks a card, and the
     * memory cache makes the read one-per-chapter anyway.
     */
    const NOTE_WARMUP_DELAY_MS = 1200

    /**
     * Whether the reader area is too narrow for two panes. Below the contract's
     * 900px the split shows the single layout instead (the stored record is not
     * rewritten, so widening the panel brings the two panes back).
     * @param {{ current: Element | null }} ref - the reader area.
     * @returns {boolean} true while the area is at or below {@link SPLIT_MIN_WIDTH}.
     */
    function useTooNarrow(ref) {
      const [tooNarrow, setTooNarrow] = useState(false)
      useEffect(() => {
        const node = ref.current
        if (node === null || typeof ResizeObserver !== 'function') return undefined
        const apply = width => setTooNarrow(width > 0 && width <= SPLIT_MIN_WIDTH)
        const observer = new ResizeObserver(entries => {
          apply(entries[0] !== undefined && entries[0].contentRect !== undefined
            ? entries[0].contentRect.width
            : node.clientWidth)
        })
        observer.observe(node)
        apply(node.clientWidth)
        return () => observer.disconnect()
      }, [ref])
      return tooNarrow
    }

    /**
     * The ratio a divider drag asks for: where the border was when the press
     * started, plus the distance the pointer has travelled over the panes'
     * width. The result is always inside the contract's `[0.25, 0.75]`.
     * @param {number} startRatio - the chapter's ratio when the drag began.
     * @param {number} startX - the pointer's x at the press.
     * @param {number} currentX - the pointer's x now.
     * @param {number} width - the two panes' combined width.
     * @returns {number} the clamped ratio.
     */
    function ratioFromDrag(startRatio, startX, currentX, width) {
      const span = Number(width)
      if (!(span > 0)) return clampRatio(startRatio)
      const moved = (Number(currentX) - Number(startX)) / span
      return clampRatio(Number(startRatio) + moved)
    }

    /**
     * Whether either pane of one chapter holds the notebook tab (B1). The note
     * page is only ever drawn in the pane that has it lit, but the tab itself
     * stays in the record, so this answers "this chapter has notes on screen
     * somewhere" without asking the Host.
     * @param {object|null|undefined} chapter - the chapter layout record.
     * @returns {boolean} true when a pane's strip has a notebook tab.
     */
    function chapterHasNotebook(chapter) {
      if (chapter === null || chapter === undefined || typeof chapter !== 'object') return false
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      for (const pane of panes) {
        if (pane === null || typeof pane !== 'object' || !Array.isArray(pane.tabs)) continue
        for (const tab of pane.tabs) {
          if (tab !== null && typeof tab === 'object' && tab.kind === 'notebook') return true
        }
      }
      return false
    }

    /**
     * The first tab of one chapter's original PDF among a chapter's panes.
     *
     * A `reader` tab without an owner belongs to the workspace chapter (the
     * `base`); one with an owner belongs to that other chapter (P3 W2). Only
     * the original counts: a translated file, a produced PDF or the notebook
     * is not the page an address names.
     * @param {object|null|undefined} chapter - the chapter layout record.
     * @param {{ bookId: string, code: string }} target - the chapter to find.
     * @param {{ bookId: string, code: string }} base - the workspace's chapter.
     * @returns {{ pane: number, index: number, tab: object } | null} the tab, or null.
     */
    function chapterPdfTabOf(chapter, target, base) {
      if (chapter === null || chapter === undefined || typeof chapter !== 'object') return null
      if (target === null || typeof target !== 'object' || base === null || typeof base !== 'object') return null
      const targetBook = typeof target.bookId === 'string' ? target.bookId : ''
      const targetCode = typeof target.code === 'string' ? target.code : ''
      if (targetBook === '' || targetCode === '') return null
      const baseBook = typeof base.bookId === 'string' ? base.bookId : ''
      const baseCode = typeof base.code === 'string' ? base.code : ''
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      for (let pane = 0; pane < panes.length; pane += 1) {
        const record = panes[pane]
        if (record === null || typeof record !== 'object' || !Array.isArray(record.tabs)) continue
        for (let index = 0; index < record.tabs.length; index += 1) {
          const tab = record.tabs[index]
          if (tab === null || typeof tab !== 'object' || tab.kind !== 'reader') continue
          const owner = tabChapterOf(tab)
          const bookId = owner === null ? baseBook : owner.bookId
          const code = owner === null ? baseCode : owner.code
          if (bookId !== targetBook || code !== targetCode) continue
          return { pane, index, tab }
        }
      }
      return null
    }

    /**
     * The pane an address's original PDF belongs in.
     *
     * Prefer the sender itself when it already holds that PDF (the pane the
     * click came from), then the other pane, then the sender for a new tab.
     * That is the split rule: never conjure a third pane, and never replace a
     * PDF that is already open somewhere with a second copy.
     * @param {object|null|undefined} chapter - the chapter layout record.
     * @param {number} fromPane - the pane whose note/exercise page sent the click.
     * @param {{ bookId: string, code: string }} target - the chapter the address belongs to.
     * @param {{ bookId: string, code: string }} base - the workspace's chapter.
     * @returns {number} pane 0 or 1.
     */
    function addressTargetPane(chapter, fromPane, target, base) {
      const sender = fromPane === 1 ? 1 : 0
      const panes = chapter !== null && chapter !== undefined && typeof chapter === 'object'
        && Array.isArray(chapter.panes) ? chapter.panes : []
      const senderRecord = panes[sender]
      if (senderRecord !== undefined && senderRecord !== null && typeof senderRecord === 'object') {
        const senderHit = chapterPdfTabOf({ ...chapter, panes: [senderRecord] }, target, base)
        if (senderHit !== null) return sender
      }
      const found = chapterPdfTabOf(chapter, target, base)
      if (found === null) return sender
      return found.pane === 1 ? 1 : 0
    }

    /**
     * The chapter's produced files, as `＋` menu rows. The Host lists every
     * produced file; a pane can show a produced PDF (`note` tab) and, since S2b,
     * the screen product's HTML — the same `html` tab kind the artifacts panel
     * opens. One row per stem, and the HTML screen product wins over the same
     * stem's PDF, exactly like the chat targets and the panel.
     *
     * 2026-12-14: a product written with `format:"html"` has no `.html` file on
     * disk until the reader first opens it — only its `.md` source. The menu now
     * names the screen page that source produces (`<stem>.html`), so a fresh
     * 习题页 appears at once instead of showing a stale same-stem PDF or nothing
     * at all; the ranking is the chat targets' own (`.html` > `.md` > `.pdf`).
     * @param {{ items?: object[] } | undefined} entry - one chapter's artifact listing.
     * @returns {Array<{ name: string, kind: string }>} the files, one entry per product, sorted by display name.
     */
    function productFiles(entry) {
      const items = entry !== null && entry !== undefined && Array.isArray(entry.items) ? entry.items : []
      const byStem = new Map()
      for (const item of items) {
        if (item === null || typeof item !== 'object' || typeof item.name !== 'string') continue
        const name = item.name
        // 0 = a real screen page, 1 = the Markdown it is rendered from, 2 = a PDF.
        const rank = /\.html$/iu.test(name) ? 0 : (/\.(?:md|markdown)$/iu.test(name) ? 1 : (/\.pdf$/iu.test(name) ? 2 : -1))
        if (rank < 0) continue
        const stem = name.replace(/\.(?:html|pdf|md|markdown)$/iu, '')
        if (stem === '') continue
        const current = byStem.get(stem)
        if (current !== undefined && current.rank <= rank) continue
        // Only a real `.html` keeps its own name; the other two open the screen
        // page the Host renders from them.
        byStem.set(stem, {
          rank,
          name: rank === 1 ? `${stem}.html` : name,
          kind: rank === 2 ? 'note' : 'html',
        })
      }
      const found = []
      for (const [stem, product] of byStem) found.push({ stem, name: product.name, kind: product.kind })
      found.sort((left, right) => left.stem.localeCompare(right.stem))
      return found.map(product => ({ name: product.name, kind: product.kind }))
    }

    /**
     * The chapter's produced files as chat targets (S4): one entry per product,
     * naming the screen product the conversation refers to.
     *
     * The Host lists every format of a product under the same stem, so the same
     * `a.md` / `a.markdown` / `a.html` / `a.pdf` is one product here. A real
     * `<stem>.html` wins; Markdown without one synthesizes `<stem>.html` (the
     * Host renders and writes it on the first `artifact-html` request, exactly
     * like the artifacts panel's `generatedHtmlOf`); only a PDF-only product
     * stays a PDF. The `html` kind is the layout's html tab kind, so opening a
     * target uses the same tab the artifacts panel draws. The `＋` menu has its
     * own `productFiles` list; this one only feeds the chat.
     * @param {{ items?: object[] } | undefined} entry - one chapter's artifact listing.
     * @returns {Array<{ name: string, kind: string }>} the chat products, sorted by name.
     */
    function chatProducts(entry) {
      const items = entry !== null && entry !== undefined && Array.isArray(entry.items) ? entry.items : []
      // Screen product first: an HTML file, then its Markdown source, then PDF.
      const byStem = new Map()
      for (const item of items) {
        if (item === null || typeof item !== 'object' || typeof item.name !== 'string') continue
        const name = item.name
        let rank = -1
        if (/\.html$/iu.test(name)) rank = 0
        else if (/\.(?:md|markdown)$/iu.test(name)) rank = 1
        else if (/\.pdf$/iu.test(name)) rank = 2
        if (rank < 0) continue
        const stem = name.replace(/\.[^.]+$/u, '')
        if (stem === '') continue
        const current = byStem.get(stem)
        if (current === undefined || rank < current.rank) byStem.set(stem, { stem, rank, name })
      }
      const found = []
      const seen = new Set()
      for (const product of byStem.values()) {
        const target = product.rank === 2
          ? { name: product.name, kind: 'note' }
          : { name: product.rank === 0 ? product.name : `${product.stem}.html`, kind: 'html' }
        if (seen.has(target.name)) continue
        seen.add(target.name)
        found.push(target)
      }
      found.sort((left, right) => left.name.localeCompare(right.name))
      return found
    }

    /**
     * The page a pane's document starts at when nothing was read there yet.
     *
     * The left pane continues what the reader was showing; the right pane is a
     * fresh pane and starts at page 1 (slice §3.1). A produced PDF has its own
     * pages and no chapter position, so it starts at 1 unless the reader was
     * already showing that same file. A foreign chapter's PDF (P3 W2) starts at
     * that chapter's own stored page: it has no relationship to this chapter's
     * position.
     * @param {{ kind: string, name?: string, bookId?: string, code?: string }} tab - the pane's active tab.
     * @param {{ bookId: string, code: string, paneIndex: number, reader: object|null, remembered?: number }} context - where the pane lives.
     * @returns {number} a page number of at least 1.
     */
    function paneStartPage(tab, context) {
      const remembered = Number(context.remembered)
      if (Number.isFinite(remembered) && remembered > 0) return Math.round(remembered)
      const reader = context.reader
      if (reader !== null && reader !== undefined) {
        const open = layoutTabOfDocument({ name: reader.name, variant: reader.variant })
        const page = Number(reader.page)
        if (layoutTabId(open) === layoutTabId(tab) && Number.isFinite(page) && page > 0) return Math.round(page)
      }
      if (tab.kind === 'reader' || tab.kind === 'translated') {
        if (context.paneIndex === 1) return 1
        const owner = tabChapterOf(tab)
        const bookId = owner === null ? context.bookId : owner.bookId
        const code = owner === null ? context.code : owner.code
        const stored = readStoredPage(bookId, code)
        return stored !== null && stored > 0 ? stored : 1
      }
      return 1
    }

    /**
     * The document the reader should show when the split is left (slice §3.2):
     * the focused pane's active tab; when that pane has nothing to show, the
     * left pane's; when neither has, null (the reader keeps what it had).
     *
     * A chapter document carries its pane's page into the target; a produced
     * PDF does not (its page is not persisted in this slice).
     *
     * The notebook, produced HTML, chat and blank sheet are first-class
     * single-column stages, not PDF documents. A focused pane showing one of
     * them returns null so leaving the split keeps it lit in the single main
     * column instead of borrowing a PDF from the other pane.
     * @param {object} chapter - the chapter layout.
     * @param {{ bookId: string, code: string, title?: string, bookTitle?: string }} base - the chapter around the tabs.
     * @param {Function} [pageOf] - `(paneIndex, tab) => page`.
     * @returns {object|null} an `openReader` target, or null.
     */
    function exitTargetOf(chapter, base, pageOf) {
      if (chapter === null || typeof chapter !== 'object') return null
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      const order = chapter.focus === 1 ? [1, 0] : [0, 1]
      for (const index of order) {
        const pane = panes[index]
        if (pane === null || pane === undefined || !Array.isArray(pane.tabs) || pane.tabs.length === 0) continue
        const tab = pane.tabs[pane.active]
        if (tab === undefined) continue
        const target = layoutTabTarget(tab, base)
        // These four kinds have no `openReader` document target; the single
        // column draws them directly. Stop here (null) so exiting from that
        // focused pane preserves what the user was looking at, rather than
        // replacing it with another pane's PDF.
        if (target === null) {
          if (tab.kind === 'notebook' || tab.kind === 'html' || tab.kind === 'chat' || tab.kind === 'blank' || tab.kind === 'addon') return null
          continue
        }
        if (tab.kind === 'reader' || tab.kind === 'translated') {
          const page = typeof pageOf === 'function' ? Number(pageOf(index, tab)) : NaN
          if (Number.isFinite(page) && page > 0) target.page = Math.round(page)
        }
        return target
      }
      return null
    }

    /**
     * The page a split exit writes to the chapter's stored position.
     *
     * `exitTargetOf` has already chosen the document. Only this chapter's own
     * PDF may write `pdfdesk:page:<book>:<code>`: a produced PDF has its own
     * pagination and another chapter owns its own key. The "视图 → 整页"
     * hand-over and closing the reader from the split bar use this one rule,
     * so leaving cannot lose the pane's page or let one pane overwrite another
     * chapter's memory.
     * @param {object|null} target - what exitTargetOf returns.
     * @param {{ bookId: string, code: string }} props - the chapter around the tabs.
     * @returns {number} a positive page to save, or 0 when this exit has none.
     */
    function savedExitPageOf(target, props) {
      if (target === null || target === undefined || typeof target !== 'object') return 0
      if (props === null || props === undefined || typeof props !== 'object') return 0
      const sameChapter = target.bookId === props.bookId && target.code === props.code
      if (target.name !== '' || !sameChapter) return 0
      const page = Math.round(Number(target.page))
      return Number.isFinite(page) && page > 0 ? page : 0
    }

    /**
     * The target to save when the split is left without its own buttons
     * (unmount, chapter switch, hidden page). `exitTargetOf` returns null for
     * a focused notebook/HTML/chat/blank stage too, so the fallback deliberately
     * looks through to the other pane to save its PDF page; it is only a page
     * memory lookup and never changes the layout the explicit exit preserves.
     * @param {object} chapter - the chapter layout.
     * @param {{ bookId: string, code: string, title?: string }} base - the chapter around the tabs.
     * @param {Function} [pageOf] - `(paneIndex, tab) => page`.
     * @returns {object|null} an `openReader` target, or null.
     */
    function leaveTargetOf(chapter, base, pageOf) {
      if (chapter === null || typeof chapter !== 'object') return null
      const target = exitTargetOf(chapter, base, pageOf)
      if (target === null) {
        const otherFocus = chapter.focus === 1 ? 0 : 1
        return exitTargetOf({ ...chapter, focus: otherFocus }, base, pageOf)
      }
      return target
    }

    /**
     * Whether a pane's page report may write the chapter's stored position
     * right away. Only the focused pane showing this chapter's own PDF or its
     * translated file counts: an unfocused pane mounting, or its translated
     * file finishing a backfill, must not overwrite the page being read in the
     * other pane; a produced PDF or another chapter's PDF has its own
     * pagination and never writes `pdfdesk:page:<book>:<code>`.
     * @param {object} chapter - the chapter layout.
     * @param {number} index - the pane that reported.
     * @param {object} tab - the tab the pane reported for.
     * @param {{ bookId: string, code: string }} base - the chapter around the tabs.
     * @returns {boolean} true when this report is this chapter's reading page.
     */
    function writeThroughPageOf(chapter, index, tab, base) {
      if (chapter === null || typeof chapter !== 'object') return false
      if (base === null || typeof base !== 'object') return false
      if (base.bookId === '' || base.code === '') return false
      if (chapter.focus !== index) return false
      if (tab === null || typeof tab !== 'object') return false
      if (tab.kind !== 'reader' && tab.kind !== 'translated') return false
      if (tabChapterOf(tab) !== null) return false
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      const pane = panes[index]
      if (pane === null || pane === undefined || !Array.isArray(pane.tabs)) return false
      const active = pane.tabs[pane.active]
      if (active === undefined || active === null) return false
      return layoutTabId(active) === layoutTabId(tab)
    }

    /**
     * The chapter a chat started from one pane belongs to (P3 W2,
     * 2026-12-10): the chapter PDF that pane is actually showing. A pane
     * reading another chapter's PDF starts the conversation on that chapter;
     * any other tab (this chapter's PDF, a product, the blank sheet or the
     * chat itself) starts it on the chapter around the workspace.
     * @param {object} chapter - the chapter layout.
     * @param {number} index - the pane whose strip asked.
     * @param {{ bookId: string, code: string, title?: string }} base - the chapter around the tabs.
     * @returns {{ bookId: string, code: string, title: string }} the chat's chapter.
     */
    function chatChapterOf(chapter, index, base) {
      // `base` promises bookId/code, but the empty fallback below must still
      // satisfy the return shape; the assertion names the record once instead of
      // repeating it at both returns.
      const around = /** @type {{ bookId: string, code: string, title: string }} */ (base !== null && typeof base === 'object' ? base : {})
      const panes = chapter !== null && typeof chapter === 'object' && Array.isArray(chapter.panes) ? chapter.panes : []
      const pane = panes[index]
      if (pane === null || typeof pane !== 'object') return { ...around }
      const tabs = Array.isArray(pane.tabs) ? pane.tabs : []
      const tab = tabs[pane.active]
      const owner = chapterOwnerOf(tab)
      if (owner === null) return { ...around }
      const title = typeof tab.title === 'string' && tab.title !== '' ? tab.title : owner.code
      return { bookId: owner.bookId, code: owner.code, title }
    }

    /**
     * The store actions that turn one chapter's record into the bilingual
     * preset (P1.4): the chapter PDF lit in the left pane, the translated
     * variant lit in the right. A translated tab the left pane is still holding
     * moves out of the way first, because the store keeps one copy of a document
     * per chapter and would otherwise focus it there instead of opening the
     * right pane's copy. Another chapter's PDF (P3 W2) is not this chapter's
     * original, so it does not count as the left pane's reader.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function bilingualActions(chapter, key) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      const panes = Array.isArray(chapter.panes) ? chapter.panes : []
      const left = panes[0] ?? { tabs: [], active: 0 }
      const right = panes[1] ?? { tabs: [], active: 0 }
      const idOf = tab => layoutTabId(tab)
      const readerId = 'reader|'
      const translatedId = 'translated|'
      const actions = []
      const leftTranslated = left.tabs.findIndex(tab => idOf(tab) === translatedId)
      let readerIndex = left.tabs.findIndex(tab => idOf(tab) === readerId)
      if (leftTranslated >= 0) {
        actions.push({ type: 'closeTab', chapter: key, pane: 0, index: leftTranslated })
        // Closing a tab before the chapter's shifts its index by one.
        if (readerIndex > leftTranslated) readerIndex -= 1
      }
      if (readerIndex >= 0) actions.push({ type: 'activateTab', chapter: key, pane: 0, index: readerIndex })
      else actions.push({ type: 'openTab', chapter: key, pane: 0, tab: { kind: 'reader' } })
      const rightTranslated = right.tabs.findIndex(tab => idOf(tab) === translatedId)
      if (rightTranslated >= 0) actions.push({ type: 'activateTab', chapter: key, pane: 1, index: rightTranslated })
      else actions.push({ type: 'openTab', chapter: key, pane: 1, tab: { kind: 'translated' } })
      // Both panes are set up; reading starts on the original, so the left pane
      // keeps the focus (the last openTab/activateTab moved it right).
      actions.push({ type: 'focusPane', chapter: key, pane: 0 })
      return actions
    }

    /**
     * The store actions for "双语对照" picked in one split pane's translation
     * menu (boss 23:3x). The other half of the pair opens in the other pane and
     * the menu's own pane keeps the focus: the pair is arranged around the
     * document the user is looking at, unlike the 100% preset which always puts
     * the original on the left. Another chapter's PDF (P3 W2) is not this
     * chapter's original either, so its menu offers no pair.
     * @param {object} chapter - the chapter layout.
     * @param {string} key - the `book|code` key.
     * @param {number} index - the pane whose menu was used (0 or 1).
     * @returns {object[]} actions, in the order they must be dispatched.
     */
    function bilingualPaneActions(chapter, key, index) {
      if (key === '' || chapter === null || typeof chapter !== 'object') return []
      if (index !== 0 && index !== 1) return []
      const pane = Array.isArray(chapter.panes) ? chapter.panes[index] : undefined
      if (pane === null || pane === undefined) return []
      const tab = Array.isArray(pane.tabs) ? pane.tabs[pane.active] : undefined
      if (tab === null || tab === undefined) return []
      if (tabChapterOf(tab) !== null) return []
      const counterpart = tab.kind === 'reader'
        ? { kind: 'translated' }
        : tab.kind === 'translated' ? { kind: 'reader' } : null
      if (counterpart === null) return []
      const other = index === 0 ? 1 : 0
      return [
        ...placeTabActions(chapter, key, counterpart, other),
        // The menu lives on this pane: filling the other half must not move the
        // keyboard, the page memory or the next gesture over there.
        { type: 'focusPane', chapter: key, pane: index },
      ]
    }

    /**
     * The `＋` menu of one pane: the chapter PDF, the chapter's blank sheet, the
     * chapter's saved notes (B1), the translation (only when the chapter has
     * one), the chat, then two folded groups — the book's other chapters and
     * the chapter's produced PDFs. Boss 2026-12-10 19:0x moved the chat row
     * here from the strip; boss 2026-12-11 10:2x made it open the conversation
     * in *this* pane, beside the PDF it was started from, and leave the other
     * pane alone; a pane already showing the chat (or the notebook) hides that
     * row.
     * @param {{
     *   products: Array<{ name: string }>,
     *   chapters: Array<{ code: string, title: string }>,
     *   translation: { exists: boolean | null, translating: boolean },
     *   chatActive: boolean,
     *   notebookActive?: boolean,
     *   exerciseActive?: boolean,
     *   onReader: Function, onBlank: Function, onProduct: Function, onTranslated: Function,
     *   onChapter: Function, onStartChat: Function, onNotebook: Function, onTextbook?: Function,
     * }} props - the menu entries and what picking one does.
     * @returns {import('react').ReactElement} the menu.
     */
    function PaneAddMenu(props) {
      // A chapter with many produced PDFs made this menu long, so the product
      // group starts folded (P1.5b 收尾, boss 22:10) and opens on demand. The
      // menu unmounts when it closes, so every open starts folded again.
      const [productsOpen, setProductsOpen] = useState(false)
      // P3 W2: the book's other chapters fold too; this is a secondary door.
      const [chaptersOpen, setChaptersOpen] = useState(false)
      const chapters = Array.isArray(props.chapters) ? props.chapters : []
      const translated = props.translation !== null && props.translation !== undefined
        && props.translation.exists === true
      return h('div', { className: 'md-pane-menu', role: 'menu', 'aria-label': format('workspacePaneAdd') },
        h('button', {
          type: 'button',
          className: 'md-view-row',
          role: 'menuitem',
          title: format('blankNewHint'),
          onClick: () => props.onBlank(),
        }, format('blankNew')),
        // B1 (2026-12-11): the chapter's saved notebook is a tab, exactly like
        // the chat below; a pane already showing it drops the row, because
        // picking it again would only re-light it. The row opens it in this
        // same pane (boss 2026-12-11 19:0x): the notebook joins this pane's tab
        // strip beside the document being read. The PDF notes row and the 100%
        // reader bar are the entries that name the other half (boss 20:3x).
        props.notebookActive === true
          ? null
          : h('button', {
            type: 'button',
            className: 'md-view-row',
            role: 'menuitem',
            onClick: () => props.onNotebook(),
          }, format('noteGroup')),
        // Boss 2026-12-10 19:0x: no translation means no row at all; a greyed
        // sentinel row only made the menu look broken.
        translated
          ? h('button', {
            type: 'button',
            className: 'md-view-row',
            role: 'menuitem',
            title: format('workspacePaneAddTranslated'),
            onClick: () => props.onTranslated(),
          }, format('workspacePaneAddTranslated'))
          : null,
        props.chatActive === true
          ? null
          : h('button', {
            type: 'button',
            className: 'md-view-row',
            role: 'menuitem',
            onClick: () => props.onStartChat(),
          }, format('chatStart')),
        typeof props.onTextbook === 'function' && props.exerciseActive !== true
          ? h('button', {
            type: 'button',
            className: 'md-view-row',
            role: 'menuitem',
            title: TEXTBOOK_EXERCISES_LABEL,
            onClick: () => props.onTextbook(),
          }, TEXTBOOK_EXERCISES_LABEL)
          : null,
        chapters.length === 0
          ? null
          : h('button', {
            type: 'button',
            className: 'md-pane-menu-toggle',
            'aria-expanded': chaptersOpen ? 'true' : 'false',
            onClick: () => setChaptersOpen(open => !open),
          },
            h('span', { className: 'md-pane-menu-caret', 'aria-hidden': true }, '>'),
            h('span', null, format('workspacePaneAddChapters'))),
        chapters.length === 0 || !chaptersOpen
          ? null
          : chapters.map(item => h('button', {
            key: item.code,
            type: 'button',
            className: 'md-view-row',
            role: 'menuitem',
            title: item.title || item.code,
            onClick: () => props.onChapter(item),
          }, item.title || item.code)),
        h('button', {
          type: 'button',
          className: 'md-pane-menu-toggle',
          'aria-expanded': productsOpen ? 'true' : 'false',
          onClick: () => setProductsOpen(open => !open),
        },
          h('span', { className: 'md-pane-menu-caret', 'aria-hidden': true }, '>'),
          h('span', null, format('workspacePaneAddProducts'))),
        productsOpen
          ? props.products.length === 0
            ? h('span', { className: 'md-pane-menu-empty' }, format('workspacePaneNoProducts'))
            : props.products.map(item => h('button', {
              key: item.name,
              type: 'button',
              className: 'md-view-row',
              role: 'menuitem',
              title: item.name,
              onClick: () => props.onProduct(item.name),
            }, item.name.replace(/\.(?:pdf|html)$/iu, '')))
          : null)
    }

    /**
     * One pane's tab strip: the chapter's tabs for this pane, with the lit one,
     * `×` on each and the `＋` that opens the add menu. Starting the chat is a
     * row in that menu (boss 2026-12-10 19:0x), not a button on the strip.
     * Tabs are reordered by dragging within this strip (T-20261211-01), through
     * the same hook and tab block the 100% strip uses.
     * @param {{
     *   pane: object, index: number, focus: boolean, title: string,
     *   onActivate: Function, onClose: Function, onMove: Function,
     *   onAdd: Function, addOpen: boolean,
     * }} props - the pane and its verbs.
     * @returns {import('react').ReactElement} the strip.
     */
    function PaneTabStrip(props) {
      const paneTabs = props.pane.tabs
      const items = paneTabs.map((tab, index) => ({ tab, index }))
      const move = typeof props.onMove === 'function' ? props.onMove : null
      const drag = useTabDrag({
        items,
        enabled: move !== null && items.length > 1,
        onMove: move === null ? null : (from, to) => move(props.index, from, to),
      })
      return h('div', {
        ...drag.rootProps,
        className: 'md-split-tabs',
        role: 'tablist',
        'aria-label': format('workspaceTabs'),
        'data-focus': props.focus ? 'true' : 'false',
      },
        props.pane.tabs.map((tab, index) => {
          const label = tabLabel(tab, props.title)
          const active = index === props.pane.active
          return h(TabItem, {
            key: layoutTabId(tab),
            label,
            index,
            active,
            dragging: drag.draggingIndex === index,
            drop: drag.dropAt(index),
            onActivate: () => {
              if (drag.consumeClick()) return
              props.onActivate(index)
            },
            onClose: event => {
              event.stopPropagation()
              props.onClose(index)
            },
          })
        }),
        h('span', { className: 'md-pane-add-wrap' },
          h('button', {
            type: 'button',
            className: 'md-pane-add',
            title: format('workspacePaneAdd'),
            'aria-label': format('workspacePaneAdd'),
            'aria-haspopup': 'menu',
            'aria-expanded': props.addOpen ? 'true' : 'false',
            onClick: () => props.onAdd(),
          }, '＋')))
    }

    /**
     * One produced HTML page (S2b; 2026-12-16: also shown in the 100% column).
     *
     * The page is a self-contained document inside a script-only sandbox. This
     * component owns the one iframe and its parent-side memories — the
     * exercise bank's inner view, its scroll position and a pending selection —
     * and registers the frame with the address bridge. A split pane and the
     * single column mount the same stage, so switching between them keeps the
     * page, its question/subpage and its scroll place.
     *
     * `index` is the sender the address resolver gets (the split pane index;
     * the single column passes one it ignores). `notebookOpen` only gates the
     * background note warm-up: a chapter with no notebook tab asks nobody.
     * @param {{
     *   bookId: string, code: string, name: string, index: number,
     *   artifactRevision?: number, notebookOpen?: boolean,
     *   onHtmlAction?: Function, onOpenAddress?: Function,
     * }} props - the page, the surface showing it and the workspace verbs.
     * @returns {import('react').ReactElement} the frame box.
     */
    function ArtifactHtmlStage(props) {
      const themeDark = useThemeDark()
      const artifactRevision = typeof props.artifactRevision === 'number' ? props.artifactRevision : 0
      const tab = { kind: 'html', name: props.name }
      const htmlFrame = useRef(null)
      const htmlFrameOff = useRef(null)
      const artifactExportBusy = useRef(false)
      // The passage this page last reported, waiting for the「引用」click.
      const [quotePick, setQuotePick] = useState(null)
      // The produced page's own scroll memory key (`html|book|code|tabName`):
      // a chapter can open several products, and each one has to come back at
      // its own place instead of sharing one number with its neighbours.
      const htmlScrollKey = scrollMemoryKey('html', props.bookId, props.code, tab.name)
      // The bank's inner view (home/question/subpage) survives the iframe
      // rebuild that a scaffold/solution write triggers. Parent memory only —
      // never localStorage — restored before scroll/focus so older jumps win.
      const htmlViewKey = bankViewKey(props.bookId, props.code, tab.name)

      // A page selection belongs to the document that reported it: a tab or
      // chapter change drops it, so an old passage can never be quoted into the
      // next page's chapter.
      useEffect(() => {
        setQuotePick(null)
      }, [htmlScrollKey, props.bookId, props.code])

      /**
       * The iframe's ref callback. It is stable so React does not detach and
       * re-attach the frame on a repaint; on unmount it drops the bridge
       * registration, so a message is never posted into a replaced window.
       * @param {object|null} node - the iframe, or null when it unmounts.
       * @returns {void}
       */
      const attachHtmlFrame = useCallback(node => {
        htmlFrame.current = node
        if (node !== null && node !== undefined) return
        if (htmlFrameOff.current === null) return
        htmlFrameOff.current()
        htmlFrameOff.current = null
      }, [])

      /**
       * Register the loaded exercise page with the bridge and deliver the focus
       * message that arrived before its script existed.
       *
       * The remembered view and scroll position go first: registering may post
       * a pending `focus-address` for a card the reader just clicked, and the
       * explicit jump has to be the later message so it wins.
       * @returns {void}
       */
      const bindHtmlFrame = () => {
        const node = htmlFrame.current
        const win = node === null || node === undefined ? null : node.contentWindow
        if (win === null || win === undefined) return
        if (htmlFrameOff.current !== null) htmlFrameOff.current()
        restoreBankView(win, bankViewOf(htmlViewKey))
        restoreScrollPosition(win, htmlScrollKey)
        htmlFrameOff.current = registerAddressFrame(win, { kind: 'html', bookId: props.bookId, code: props.code })
      }

      /**
       * The one「引用」action for a selection reported by this page: now — not
       * when the words were selected — the passage becomes the same generic
       * chip a 疑问 writes, in this chapter's 答疑 draft. Nothing is sent and
       * no conversation is switched.
       * @returns {void}
       */
      const pickQuote = () => {
        const pick = quotePick
        setQuotePick(null)
        if (pick === null) return
        addQuoteToChat(props.bookId, props.code, pick)
      }

      /**
       * The 「导出 PDF」 request from this stage's exercise page.
       * The page only asks; this surface owns the current book/chapter/product
       * and asks the Host to render that exact product's static print page.
       * @param {Window} win - this stage's html iframe window.
       * @param {string} [section] - canonical section id reported by a chapter-exercise page.
       * @returns {Promise<void>}
       */
      const exportArtifactPdf = useCallback(async (win, section = '') => {
        if (artifactExportBusy.current) return
        artifactExportBusy.current = true
        const result = { type: 'pdfdesk:artifact-export-pdf-result', ok: false, message: '' }
        try {
          await downloadArtifactPdf(props.bookId, props.code, props.name, section)
          result.ok = true
        } catch (reason) {
          result.message = errorText(reason)
        } finally {
          artifactExportBusy.current = false
        }
        try {
          win.postMessage(result, '*')
        } catch {
          // The artifact tab may have closed while Chromium was rendering.
        }
      }, [props.bookId, props.code, props.name])

      // The produced page reports a clicked card to this surface. Only this
      // frame's messages count (`event.source`), and only a P4 address survives
      // the gate; the workspace never reads a path or product name from it.
      useEffect(() => {
        if (typeof window === 'undefined') return undefined
        const onMessage = event => {
          const node = htmlFrame.current
          const win = node === null || node === undefined ? null : node.contentWindow
          if (win === null) return
          const data = event.data
          if (event.source === win && data !== null && typeof data === 'object'
            && data.type === 'pdfdesk:artifact-export-pdf') {
            const section = props.name === TEXTBOOK_EXERCISES_TAB
              && typeof data.section === 'string'
              && /^[A-Za-z0-9_][A-Za-z0-9._:-]{0,199}$/u.test(data.section.trim())
              ? data.section.trim()
              : ''
            void exportArtifactPdf(win, section)
            return
          }
          const bankView = readBankViewMessage(event, win)
          if (bankView !== null) {
            rememberBankView(htmlViewKey, bankView)
            return
          }
          // The page's place in itself: the sandbox has no same-origin, so the
          // parent can only be told where the reader is and hand it back when
          // this tab is rebuilt. It is never a click and never climbs further.
          const top = readScrollMessage(event, win)
          if (top !== null) {
            rememberScrollPosition(htmlScrollKey, top)
            return
          }
          // A finished text selection is not a click and not an address jump:
          // it only offers the surface's「引用」button, and nothing is written
          // until that button is pressed.
          const picked = readSelectionMessage(event, win)
          if (picked !== null) {
            setQuotePick(picked)
            return
          }
          // The page's 给简单题 button is an act, not an address jump. It goes
          // up with the frame's own chapter (an address is chapter-local) and
          // leaves the open-address path below untouched.
          const act = readActMessage(event, win)
          if (act !== null) {
            // N2b/N3 (2026-12-13): 隐藏/恢复 one note block and opening the
            // counterpart document are the page layer's own moves — it hears
            // every registered frame, this surface included. They are never a
            // chat turn, so they stop here instead of entering the queue.
            if (isBridgePaneAct(act.action) || isBridgeExtensionAct(act.action)) return
            if (typeof props.onHtmlAction === 'function') {
              props.onHtmlAction({ ...act, kind: 'html', bookId: props.bookId, code: props.code })
            }
            return
          }
          const address = readOpenAddress(event, win)
          if (address === '') return
          if (typeof props.onOpenAddress !== 'function') return
          props.onOpenAddress(props.index, address, 'html', props.bookId, props.code)
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [props.index, props.bookId, props.code, props.name, htmlScrollKey, htmlViewKey, props.onOpenAddress, props.onHtmlAction, exportArtifactPdf])

      // N6b-3 follow-up (2026-12-13, boss: 超链跳转像卡住): an exercise page's
      // own click lights this chapter's notebook in the other half, and that
      // stage can only appear after the Host has projected and rendered the
      // whole notebook (0.5–2.8 MB, 0.1–0.3 s) and the frame has parsed it.
      // While the exercise page is the one on screen, read that page in the
      // background, so the click finds it in the memory cache and the frame has
      // only its own parse left. Only when the chapter already keeps a notebook
      // tab: a chapter whose notes were never opened asks the Host for nothing.
      // The delay is deliberate: the page being read must win the Host's one
      // render loop first. The cache de-duplicates (one read per `book|code|view`).
      useEffect(() => {
        if (typeof window === 'undefined') return undefined
        if (!props.notebookOpen) return undefined
        const bookId = props.bookId
        const code = props.code
        const timer = window.setTimeout(() => {
          void fetchNoteHtml(bookId, code, 'full').catch(() => {})
        }, NOTE_WARMUP_DELAY_MS)
        return () => window.clearTimeout(timer)
      }, [props.notebookOpen, props.bookId, props.code])

      // 2026-12-19 (片 B): the old solving chain writes `.solutions.json` and
      // the product Markdown, then broadcasts this event. A 课本习题 tab that
      // stays mounted beside the chat (the split case) asks the Host for the
      // just-rebuilt page; the page reloads itself and the parent then hands
      // back the remembered view/scroll. A remounted or newly opened tab reads
      // the route on load anyway, so this listener only covers the live case.
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        if (props.name !== TEXTBOOK_EXERCISES_TAB) return undefined
        const onChanged = event => {
          const detail = event === null || typeof event !== 'object' ? null : event.detail
          if (detail === null || typeof detail !== 'object') return
          if (detail.bookId !== props.bookId || detail.code !== props.code) return
          const node = htmlFrame.current
          const win = node === null || node === undefined ? null : node.contentWindow
          if (win === null || win === undefined || typeof win.postMessage !== 'function') return
          try {
            win.postMessage({ type: 'pdfdesk:refresh-bank' }, '*')
          } catch {
            // the frame went away between the event and the post
          }
        }
        window.addEventListener(CHAPTER_EXERCISES_CHANGED_EVENT, onChanged)
        return () => window.removeEventListener(CHAPTER_EXERCISES_CHANGED_EVENT, onChanged)
      }, [props.name, props.bookId, props.code])

      return h('div', {
        // The frame's own box: the page fills it and a live text selection gets
        // one「引用」button in the corner. The box is always here (not only while
        // a selection exists), so the iframe is never remounted — a remount
        // would reload the page and lose the reader's place.
        style: {
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          flex: '1 1 auto',
          minWidth: 0,
          minHeight: 0,
        },
      },
        h('iframe', {
          // One frame per tab: switching tabs drops the old document (and its
          // script state) instead of reusing the element. S4: the revision
          // joins the key on purpose — a written 拆解 section is a new page, so
          // the old frame is replaced instead of being repainted with stale data.
          key: `${props.index}|${layoutTabId(tab)}|${artifactRevision}`,
          className: 'md-artifact-html',
          src: artifactHtmlUrl(props.bookId, props.code, tab.name, themeDark ? 'dark' : 'light'),
          title: tab.name,
          // N6b-3: the page's fixed bridge reports a clicked card or exercise
          // section to this surface; `onLoad` is when its own message listener
          // exists, so registration waits for it.
          ref: attachHtmlFrame,
          onLoad: bindHtmlFrame,
          // The page is inert data with inline CSS/fonts/images; only its fixed
          // print helper and bridge script may run. No `allow-same-origin`: the
          // artifact must not reach the workbench's storage or parent document.
          sandbox: 'allow-scripts allow-modals',
          // 2026-12-19 (片 B): a sandboxed frame has an opaque origin, so the
          // default focus-without-user-activation allowlist would block the
          // chapter page's heading focus (a real click/keydown may still move
          // focus for accessibility) and log a policy violation. Delegate only
          // this one feature; no other permission is granted.
          allow: 'focus-without-user-activation *',
          style: { border: '0', width: '100%', height: '100%', background: 'var(--dsw-alias-bg-base)', display: 'block' },
        }),
        quotePick === null ? null : h(QuotePickButton, { onPick: pickQuote }))
    }

    /**
     * Read one message from an add-on frame (D3, 2026-12-19): only this
     * frame's own `contentWindow`, only the provider's own envelope, and only
     * messages about this chapter. Returns a small action record or null; the
     * stage owns what each action does.
     * @param {*} event - the window `message` event.
     * @param {*} win - this stage's `iframe.contentWindow`.
     * @param {{ messageType?: string, bookId?: string, code?: string }} meta - the frame's contract.
     * @returns {{ action: 'ready' } | { action: 'open-exercise', address: string, sectionId: string } | null} the action.
     */
    function readAddonStageMessage(event, win, meta) {
      if (win === null || win === undefined || event === null || typeof event !== 'object' || event.source !== win) return null
      const around = meta !== null && meta !== undefined && typeof meta === 'object' ? meta : {}
      const messageType = typeof around.messageType === 'string' ? around.messageType : ''
      if (messageType === '') return null
      const location = typeof window !== 'undefined' && window !== null ? window.location : null
      const origin = location !== null && location !== undefined && typeof location.origin === 'string' ? location.origin : ''
      // The frame is same-origin in the real host; a page that navigated to
      // another origin is not this stage's page any more, even if the window
      // object is the same. A missing origin (a test event) is left to the
      // source check above.
      if (origin !== '' && origin !== 'null' && typeof event.origin === 'string' && event.origin !== '' && event.origin !== origin) return null
      const data = event.data
      if (data === null || typeof data !== 'object' || data.type !== messageType) return null
      if (data.action === 'ready') return { action: 'ready' }
      if (data.action === 'style-changed' && (data.style === 'focus' || data.style === 'rail')) {
        return { action: 'style-changed', style: data.style }
      }
      if (data.action !== 'open-exercise') return null
      // Chapter-local: a page may only send the workbench to the chapter the
      // tab belongs to, never another book's or chapter's exercises.
      if (data.bookId !== around.bookId || data.code !== around.code) return null
      const address = typeof data.address === 'string' ? data.address : ''
      const sectionId = typeof data.sectionId === 'string' ? data.sectionId : ''
      if (address !== '' && !isBridgeAddress(address)) return null
      if (sectionId !== '' && !isBridgeAddress(sectionId)) return null
      // Nothing to focus: the page does not ask for a chapter-wide open.
      if (address === '' && sectionId === '') return null
      return { action: 'open-exercise', address, sectionId }
    }

    /**
     * One add-on page (D3, 2026-12-19): the optional companion's own screen in
     * a workspace tab — the math-figure mindmap is the first one.
     *
     * The workbench stores only `{ kind: 'addon', name, bookId, code, title? }`
     * and never names a companion route. A registered provider builds the URL
     * from the chapter and the theme, and the page is embedded same-origin so
     * it can fetch its own `/math-figure/*` routes. The frame is sandboxed
     * (`allow-scripts allow-modals allow-same-origin` is the contract's set:
     * same-origin is what lets those relative fetches and the page's own
     * `localStorage` work) and the workbench only listens to that frame's own
     * `window.postMessage`:
     *
     *   - `ready`           → reply with the current theme;
     *   - `open-exercise`   → open/focus this chapter's reserved 课本习题 tab at
     *                          the pressed address (the parent owns the tab);
     *   - anything else     → ignored.
     *
     * The first URL carries the scheme that was live at mount. A later theme
     * flip is one `theme` postMessage, never a new `src`: reloading would lose
     * the page's zoom, breadcrumb and selection. With no provider (companion
     * disabled or not loaded) the stage is a quiet placeholder and makes no
     * request.
     * @param {{
     *   bookId: string, code: string, name: string, index?: number, title?: string,
     *   onOpenExercise?: (address: string, sectionId: string) => void,
     * }} props - the chapter the tab belongs to, its provider name and the parent verb.
     * @returns {import('react').ReactElement} the stage.
     */
    function AddonTabStage(props) {
      const themeDark = useThemeDark()
      const theme = themeDark ? 'dark' : 'light'
      const readingStyle = useMindmapStyle()
      const iframe = useRef(null)
      // The page sets this when its own listener is running. Theme changes
      // before that are already covered by the URL, so they are not posted.
      const ready = useRef(false)
      const themeNow = useRef(theme)
      themeNow.current = theme
      const styleNow = useRef(readingStyle)
      styleNow.current = readingStyle
      const [provider, setProvider] = useState(() => addonProviderOf(props.name))
      useEffect(() => {
        setProvider(addonProviderOf(props.name))
        return subscribeAddonTabs(() => setProvider(addonProviderOf(props.name)))
      }, [props.name])
      // The URL is built for the scheme on screen when the provider becomes
      // known. `theme` is deliberately not a dependency: a later flip must not
      // change `src` (that would reload the frame and lose its view).
      const built = useMemo(() => {
        if (provider === null || typeof provider.urlOf !== 'function') return { src: '' }
        let raw = ''
        try {
          raw = provider.urlOf({ bookId: props.bookId, code: props.code, theme: themeNow.current, style: provider.styleAware === true ? styleNow.current : '' })
        } catch {
          return { src: '' }
        }
        if (typeof raw !== 'string') return { src: '' }
        const src = raw.trim()
        // A provider names a page on this workbench: a same-origin path only.
        if (src === '' || !src.startsWith('/') || src.startsWith('//')) return { src: '' }
        return { src }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [provider, props.bookId, props.code])
      const src = built.src
      const messageType = provider !== null && typeof provider.messageType === 'string' ? provider.messageType : ''

      /**
       * Post one host message into this stage's own frame. The frame is
       * same-origin, so its origin is the page's origin; `'*'` is only the
       * fallback for a page with no usable origin (a test shim).
       */
      const postToFrame = useCallback(message => {
        const node = iframe.current
        const win = node === null || node === undefined ? null : node.contentWindow
        if (win === null || win === undefined || typeof win.postMessage !== 'function') return false
        const location = typeof window !== 'undefined' && window !== null ? window.location : null
        const origin = location !== null && location !== undefined && typeof location.origin === 'string' && location.origin !== '' && location.origin !== 'null'
          ? location.origin
          : '*'
        try {
          win.postMessage(message, origin)
          return true
        } catch {
          return false
        }
      }, [])

      // A new document (a different src) has to say ready again before it is
      // sent theme messages.
      useEffect(() => {
        ready.current = false
      }, [src])

      // A live theme flip: one message, no reload. The page flips its own
      // `data-theme` and keeps its zoom / map / selection.
      useEffect(() => {
        if (messageType === '' || !ready.current) return
        postToFrame({ type: messageType, action: 'theme', theme })
      }, [theme, messageType, postToFrame])

      // A live reading-style change is also one message, never a new src/key.
      useEffect(() => {
        const styleAware = provider !== null && provider.styleAware === true
        if (messageType === '' || !styleAware || !ready.current) return
        postToFrame({ type: messageType, action: 'style', style: readingStyle })
      }, [readingStyle, messageType, provider, postToFrame])

      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        if (messageType === '') return undefined
        const onMessage = event => {
          const node = iframe.current
          const win = node === null || node === undefined ? null : node.contentWindow
          // Only this stage's own frame is heard. A sibling pane, another
          // add-on tab or the workbench itself can never steer this chapter.
          const message = readAddonStageMessage(event, win, {
            messageType,
            bookId: props.bookId,
            code: props.code,
          })
          if (message === null) return
          if (message.action === 'ready') {
            ready.current = true
            postToFrame({ type: messageType, action: 'theme', theme: themeNow.current })
            if (provider !== null && provider.styleAware === true) postToFrame({ type: messageType, action: 'style', style: styleNow.current })
            return
          }
          if (message.action === 'style-changed') {
            writeMindmapStyle(message.style)
            return
          }
          if (typeof props.onOpenExercise !== 'function') return
          props.onOpenExercise(message.address, message.sectionId)
        }
        window.addEventListener('message', onMessage)
        return () => window.removeEventListener('message', onMessage)
      }, [messageType, props.bookId, props.code, props.onOpenExercise, postToFrame, provider])

      const frameStyle = {
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        flex: '1 1 auto',
        minWidth: 0,
        minHeight: 0,
      }
      if (provider === null || src === '') {
        // The companion is off or did not supply a usable page. A tab left in
        // storage stays visible and closable; nothing is requested.
        return h('div', { className: 'md-addon-stage md-addon-stage--empty', 'data-addon-name': props.name, style: frameStyle },
          h('div', { className: 'md-pane-empty md-addon-empty', role: 'status' },
            h('div', { className: 'md-addon-empty-title', style: { fontSize: '13px', fontWeight: 600 } }, format('addonUnavailable')),
            h('p', { className: 'md-pane-empty-hint', style: { margin: 0, maxWidth: '38ch', textAlign: 'center', lineHeight: 1.6 } }, format('addonUnavailableHint'))))
      }
      const ownTitle = typeof props.title === 'string' ? props.title.trim() : ''
      // Same priority as the tab strip: the provider's own label first, then
      // the title stored with the tab, then the generic add-on word.
      const label = provider.label !== '' ? provider.label : (ownTitle !== '' ? ownTitle : format('addonTabFallback'))
      const styleAware = provider !== null && provider.styleAware === true
      return h('div', {
        className: 'md-addon-stage',
        'data-addon-name': props.name,
        'data-reading-style': styleAware ? readingStyle : undefined,
        'data-reading-theme': styleAware ? theme : undefined,
        style: frameStyle,
      },
        h('iframe', {
          // One frame per tab: switching tabs drops the page (and its script
          // state) instead of reusing the element. The theme is NOT in the key:
          // a theme flip is postMessage'd, not a reload.
          key: `${props.index ?? 0}|${layoutTabId({ kind: 'addon', name: props.name, bookId: props.bookId, code: props.code })}`,
          className: 'md-addon-frame',
          src,
          title: label,
          'aria-label': label,
          ref: iframe,
          onLoad: () => {
            // A page that never says ready (older companion) still gets the
            // current scheme; one that does will also get it on ready.
            if (messageType !== '') {
              postToFrame({ type: messageType, action: 'theme', theme: themeNow.current })
              if (provider !== null && provider.styleAware === true) postToFrame({ type: messageType, action: 'style', style: styleNow.current })
            }
          },
          // The page fetches its own same-origin routes. `allow-same-origin`
          // is what keeps those relative fetches (and the page's own storage)
          // working, so the companion page is trusted add-on code; the stage
          // still only reads what it posts, never its DOM, and only from this
          // frame's window. No top navigation / popups / pointer lock.
          sandbox: 'allow-scripts allow-modals allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox',
          // Same focus delegation as the html tab, plus fullscreen for the
          // mindmap's own 放大阅读 action (requestFullscreen on its document).
          allow: 'focus-without-user-activation *; fullscreen *',
          allowFullScreen: true,
          style: { border: '0', width: '100%', height: '100%', background: 'var(--pdf-bg, var(--dsw-alias-bg-base))', display: 'block' },
        }))
    }

    /**
     * One pane: its tab strip and either the document or the empty state.
     * @param {{
     *   chapter: object, index: number, bookId: string, code: string, title: string,
     *   products: Array<object>, chatProducts: Array<object>, chapters: Array<object>, addOpen: boolean, bookTitle: string,
     *   translation?: { known?: boolean, exists: boolean | null, translating: boolean },
     *   pageOf: Function, onPageChange: Function,
     *   onFocus: Function, onActivate: Function, onClose: Function, onMove: Function,
     *   onAdd: Function, onOpenReader: Function, onOpenBlank: Function, onOpenProduct: Function,
     *   onOpenTranslated: Function, onOpenBilingual: Function, onOpenNotebook: Function,
     *   onOpenChapter: Function, openChapters: Array<object>, productsFor: Function,
     *   loadArtifacts: Function, chatRequest: object|null, onChatRequest: Function,
     *   onStartChat: Function, sessionRecords: Array<object>, onCreateChatSession: Function,
     *   onCreateChatPrefix: Function, aiCatalog: object|null, sessionModel: object|null,
     *   sessionModelPinned: boolean, onChooseSessionModel: Function,
     *   workspaceTarget: object|null, workspaceLabel: string, onChooseWorkspace: Function,
     *   bookChapters?: Array<object>, onOpenAddress?: Function, onOpenPage?: Function, onHtmlAction?: Function,
     *   pageJump?: { index: number, page: number, nonce: number, tabId: string } | null,
     *   onPageJumpConsumed?: Function,
     *   noteRevision?: number, onNoteWritten?: Function,
     *   figureAddon?: boolean,
     *   artifactRevision?: number, onArtifactWritten?: Function,
     *   onOpenExercise?: Function,
 *   onOpenTextbook?: (index: number) => void,
     * }} props - the pane and everything around it.
     * @returns {import('react').ReactElement} the pane.
     */
    function SplitPane(props) {
      const { sessionRecords, onCreateChatSession, onCreateChatPrefix } = props
      const {
        aiCatalog, sessionModel, sessionModelPinned, onChooseSessionModel,
        workspaceTarget, workspaceLabel, onChooseWorkspace,
      } = props
      const pane = props.chapter.panes[props.index]
      const focused = props.chapter.focus === props.index
      const tab = pane.tabs[pane.active]
      // One transient request, not a second page truth: the workspace sets it
      // after it has already remembered the page for this tab, and the viewer
      // consumes it through its own `goPage`. `0` means "nothing pending".
      const pageJump = props.pageJump !== null && props.pageJump !== undefined
        && props.pageJump.index === props.index
        && tab !== undefined
        && props.pageJump.tabId === layoutTabId(tab) ? props.pageJump : null
      // The workspace's address-jump sink, held in a local so the callback below
      // can call the function its own guard has already proved is one.
      const onPageJumpConsumed = props.onPageJumpConsumed
      // A pane already showing the chat keeps the `＋` menu free of the chat row:
      // starting it here would only re-light the tab that is already open.
      const chatActive = tab !== undefined && tab.kind === 'chat'
      // The same holds for the notebook (B1): it is a tab of this pane too.
      const notebookActive = tab !== undefined && tab.kind === 'notebook'
      // The reserved chapter-exercise HTML tab is a normal tab of this pane.
      const exerciseActive = tab !== undefined && tab.kind === 'html' && tab.name === TEXTBOOK_EXERCISES_TAB
      // Whether this chapter keeps the notebook open at all (either pane): the
      // exercise page's clicks can only light a tab that exists, so this is the
      // gate for reading that page before a click asks for it.
      const notebookOpen = chapterHasNotebook(props.chapter)
      // N2b/N3: the page's note-page revision. It rides the notebook stage's key
      // so a hide/restore write (made by the page layer) makes this pane re-read.
      const noteRevision = typeof props.noteRevision === 'number' ? props.noteRevision : 0
      // S4: the produced-page revision. It rides the html tab's key so a 拆解
      // answer written by the chat pane makes the page this chapter already has
      // open load again; a page that is not open is never opened by it.
      const artifactRevision = typeof props.artifactRevision === 'number' ? props.artifactRevision : 0
      // P3 W2: a `reader` tab may belong to another chapter of the book. Its
      // document is the viewing chapter; everything the workspace names for
      // this pane (page memory, bilingual pair) stays with this chapter.
      const owner = tabChapterOf(tab)
      const blankChapter = chapterOwnerOf(tab)
      // The catalog's printed range (`11-17`) for the document this pane shows,
      // so its address menu can pair the chapter page with the book's own page.
      // A tab owned by another book is not in this list; the chip then keeps
      // the chapter page alone.
      const shownChapterPages = (() => {
        const shownBook = owner === null ? props.bookId : owner.bookId
        const shownCode = owner === null ? props.code : owner.code
        if (shownBook !== props.bookId || !Array.isArray(props.bookChapters)) return ''
        const row = props.bookChapters.find(item => item !== null && typeof item === 'object'
          && String(item.code) === String(shownCode))
        return row === undefined || typeof row.pages !== 'string' ? '' : row.pages
      })()
      // The note stage inside this pane hands its clicks up with the pane's own
      // index; the workspace decides which half shows the counterpart.
      const noteAddress = useCallback((address, kind, bookId, code) => {
        if (typeof props.onOpenAddress !== 'function') return
        props.onOpenAddress(props.index, address, kind, bookId, code)
      }, [props.onOpenAddress, props.index])

      const menu = h(PaneAddMenu, {
        products: props.products,
        chapters: props.chapters,
        translation: props.translation,
        chatActive,
        notebookActive,
        exerciseActive,
        onReader: () => props.onOpenReader(props.index),
        onChapter: item => props.onOpenChapter(props.index, item),
        onBlank: () => props.onOpenBlank(props.index),
        // B1 follow-up (boss 2026-12-11 19:0x): the notebook is a tab of this
        // pane, so the row opens it here — the same pane whose `＋` menu asked
        // for it — and the PDF being read stays in this pane's strip. The PDF
        // notes row and the 100% reader bar name the other half (boss 20:3x).
        onNotebook: () => props.onOpenNotebook(props.index),
        onTranslated: () => props.onOpenTranslated(props.index),
        onProduct: name => props.onOpenProduct(props.index, name),
        // Boss 2026-12-11 10:2x: the chat row opens in this pane — the one whose
        // `＋` menu was used — so the PDF being read stays here beside it.
        onStartChat: () => props.onStartChat(props.index),
        onTextbook: typeof props.onOpenTextbook === 'function'
          ? () => props.onOpenTextbook(props.index)
          : undefined,
      })
      return h('div', {
        className: 'md-split-pane',
        'data-pane': String(props.index),
        'data-focus': focused ? 'true' : 'false',
        onPointerDownCapture: () => props.onFocus(props.index),
      },
        h(PaneTabStrip, {
          pane,
          index: props.index,
          focus: focused,
          title: props.title,
          onActivate: index => props.onActivate(props.index, index),
          onClose: index => props.onClose(props.index, index),
          // PaneTabStrip pairs `props.index` with the strip-local from/to
          // itself; wrapping it here again would shift both arguments.
          onMove: props.onMove,
          onAdd: () => props.onAdd(props.index),
          addOpen: props.addOpen,
        }),
        props.addOpen ? menu : null,
        tab === undefined
          ? h('div', { className: 'md-pane-empty' },
            h('button', {
              type: 'button',
              className: 'md-pane-empty-add md-pane-add',
              title: format('workspacePaneAdd'),
              'aria-label': format('workspacePaneAdd'),
              'aria-haspopup': 'menu',
              onClick: () => props.onAdd(props.index),
            }, '＋'),
            h('span', { className: 'md-pane-empty-hint' }, format('workspacePaneEmpty')))
          : h('div', { className: 'md-split-doc' },
            tab.kind === 'blank'
              // One sheet per chapter: the tab carries no id, and the loader
              // shows the newest sheet (or a 新建 button when there is none).
              // The tab strip already closes the tab, so the sheet draws no
              // close button of its own.
              ? h(BlankPane, {
                key: `${props.index}|${layoutTabId(tab)}`,
                bookId: blankChapter === null ? props.bookId : blankChapter.bookId,
                code: blankChapter === null ? props.code : blankChapter.code,
              })
              // P3 + FLUX: a chat tab is the chat view, never the chapter PDF.
              // In the split it fills this pane; when it is the lit tab of the
              // single column, ReaderView draws the same ChatPane full-width.
              : tab.kind === 'chat'
                ? h(ChatPane, {
                  key: `${props.index}|${layoutTabId(tab)}`,
                  bookId: props.bookId,
                  code: props.code,
                  title: props.title,
                  bookTitle: props.bookTitle,
                  // S4: every product of the chapter, folded by stem with its
                  // HTML screen product first; the `＋` menu keeps only PDFs.
                  products: props.chatProducts,
                  // The chapter session list reads the page's one Record model;
                  // creating a slot's session is the page's verb (P3-2b).
                  sessionRecords,
                  onCreateChatSession,
                  // P3-2f: the prefix button builds the shared base alone.
                  onCreateChatPrefix,
                  // P3 W2/W3: the chapters this working set has open, and the
                  // product listing of any chapter the conversation switches
                  // to, travel from the workspace.
                  openChapters: props.openChapters,
                  productsFor: props.productsFor,
                  loadArtifacts: props.loadArtifacts,
                  chatRequest: props.chatRequest,
                  onChatRequest: props.onChatRequest,
                  // C2b: the model chip's inventory/choice and the workspace
                  // chip/first-create gate travel from the page.
                  aiCatalog,
                  sessionModel,
                  sessionModelPinned,
                  onChooseSessionModel,
                  workspaceTarget,
                  workspaceLabel,
                  onChooseWorkspace,
                  // C4: the whole book's chapters (the current one included)
                  // group the chat's session panel; a pick in another chapter
                  // opens that chapter's PDF in the pane the chat is not in.
                  bookChapters: props.bookChapters,
                  focusChapter: props.focusChapter,
                  onOpenChatChapter: item => props.onOpenChapter(props.index === 0 ? 1 : 0, item),
                  // S4: a 拆解 write in this chat makes this chapter's produced
                  // page read again; the workspace owns that counter.
                  onArtifactWritten: props.onArtifactWritten,
                  // T-104: a notebook write made by this chat makes the
                  // chapter's open note page read again.
                  onNoteWritten: props.onNoteWritten,
                  // A quote row goes back to the passage it names through the
                  // workspace's one address jump (`openAddress`), with this
                  // pane's index as the sender.
                  paneIndex: props.index,
                  onOpenAddress: props.onOpenAddress,
                  // A 长文 page link jumps the other pane's PDF; the workspace's
                  // own page-jump path owns the move.
                  onOpenPage: (page, pageBookId, pageCode, pageTitle) => {
                    if (typeof props.onOpenPage === 'function') props.onOpenPage(props.index, page, pageBookId, pageCode, pageTitle)
                  },
                })
                // S2b: a produced HTML is the screen product. The Host serves
                // the finished, self-contained page, so the pane embeds it in an
                // iframe instead of handing it to the PDF viewer. `validTab`
                // stores no owner for an html tab, so it always reads the
                // chapter this pane shows; a foreign html tab cannot be
                // produced (one written by hand would only ask this chapter for
                // a file of that name, never read another chapter's file).
                : tab.kind === 'html'
                  ? h(ArtifactHtmlStage, {
                    bookId: props.bookId,
                    code: props.code,
                    name: tab.name,
                    index: props.index,
                    artifactRevision,
                    notebookOpen,
                    onHtmlAction: props.onHtmlAction,
                    onOpenAddress: props.onOpenAddress,
                  })
                  // D3 (2026-12-19): an optional companion's own screen (the
                  // math-figure mindmap first). The tab carries its chapter
                  // and the provider name; the stage asks the registry for the
                  // URL, so no companion route is spelled here. With no
                  // provider registered it draws a quiet placeholder instead.
                  : tab.kind === 'addon'
                    ? h(AddonTabStage, {
                      key: `${props.index}|${layoutTabId(tab)}`,
                      bookId: typeof tab.bookId === 'string' ? tab.bookId : props.bookId,
                      code: typeof tab.code === 'string' ? tab.code : props.code,
                      name: tab.name,
                      title: typeof tab.title === 'string' ? tab.title : '',
                      index: props.index,
                      onOpenExercise: props.onOpenExercise,
                    })
                  // B1 (2026-12-11): the chapter's saved notebook is a tab like
                  // any other, so a pane can hold it beside the PDF in the other
                  // half. It owns no document and asks the Host for its page;
                  // the key carries the chapter so a switch starts on 全程.
                  // N6b-3: a clicked note card asks this workspace for the
                  // exercise page in the other half.
                  : tab.kind === 'notebook'
                    ? h(NoteViewStage, {
                      key: `${props.index}|${layoutTabId(tab)}|${props.bookId}|${props.code}|${noteRevision}`,
                      bookId: props.bookId,
                      code: props.code,
                      fill: true,
                      focused,
                      active: true,
                      onOpenAddress: noteAddress,
                      figureAddon: props.figureAddon === true,
                      onCreateNotePrefix: props.onCreateChatPrefix,
                    })
                    : h(SidePdfView, {
                // One instance per tab: switching documents must not carry the
                // old file's page, drafts or zoom into the new one.
                key: `${props.index}|${layoutTabId(tab)}`,
                // The viewer asks for its tab hook either way; a pane has no host
                // tab, so it hands in the constant empty record.
                useTabInfo: usePaneInfo,
                // The document's printed range: the pane's address menu shows
                // the book page beside the chapter page.
                pages: shownChapterPages,
                // The pane's ⋯ / right-click menu is registered under this key:
                // the pane index keeps two panes on one chapter apart, so a menu
                // action always runs against the pane it was opened in.
                menuKey: `${props.bookId}:${props.code}:pane:${props.index}`,
                // The pane's notes row uses the same illustration gate as the
                // notebook stage it can open.
                figureAddon: props.figureAddon === true,
                pane: {
                  // Another chapter's PDF reads from that chapter, not from the
                  // one the workspace is about (P3 W2).
                  bookId: owner === null ? props.bookId : owner.bookId,
                  code: owner === null ? props.code : owner.code,
                  name: tab.kind === 'note' ? tab.name : '',
                  variant: tab.kind === 'translated' ? 'translated' : '',
                  page: props.pageOf(props.index, tab),
                  // A pending jump from the address link/menu. The viewer's
                  // `goPage` is the only writer; the nonce makes two jumps to
                  // the same page distinguishable.
                  pageJump: pageJump === null ? 0 : pageJump.nonce,
                  pageJumpPage: pageJump === null ? 0 : pageJump.page,
                  onPageJumpConsumed: pageJump === null || typeof onPageJumpConsumed !== 'function'
                    ? null
                    : () => onPageJumpConsumed(pageJump.nonce),
                  focus: focused,
                  onPage: page => props.onPageChange(props.index, tab, page),
                },
                // 双语对照 lives in this pane's translation menu; the workspace
                // puts the other document in the other half. It pairs this
                // chapter's original with its translation, so another chapter's
                // PDF (P3 W2) has no such pair to offer.
                ...(owner === null ? { onBilingual: () => props.onOpenBilingual(props.index) } : {}),
                // B1: a pane's notes row opens the notebook in the *other*
                // half (boss 2026-12-11 20:3x), like the 100% reader bar, so
                // the document this pane is reading stays beside it. The pane's
                // `＋` menu keeps the notebook in its own strip.
                ...(typeof props.onOpenNotebook === 'function'
                  ? { onOpenNotebook: () => props.onOpenNotebook(props.index === 0 ? 1 : 0) }
                  : {}),
              })))
    }

    /**
     * The split layout: the thin global bar (shelf / back / title / view), two
     * panes and the divider that remembers its ratio.
     * @param {{
     *   bookId: string, code: string, title: string, bookTitle: string,
     *   chapters: Array<object>,
     *   reader: object|null, artifacts: object, loadArtifacts: Function,
     *   onExit: Function, onShelf: Function, onBack: Function,
     *   sessionRecords: Array<object>, onCreateChatSession: Function,
     *   onCreateChatPrefix: Function, aiCatalog: object|null, sessionModel: object|null,
     *   sessionModelPinned: boolean, onChooseSessionModel: Function,
     *   workspaceTarget: object|null, workspaceLabel: string, onChooseWorkspace: Function,
     *   bookChapters?: Array<object>, onNotice?: Function, onOpenPage?: Function, onHtmlAction?: Function,
     *   onReaderPage?: Function,
     *   noteRevision?: number, onNoteWritten?: Function,
     *   figureAddon?: boolean,
     *   artifactRevision?: number, onArtifactWritten?: Function,
     *   onOpenExercise?: Function,
 *   onOpenTextbook?: (index: number) => void,
     * }} props - the chapter, the pane document list and the reader's verbs.
     * @returns {import('react').ReactElement} the workspace.
     */
    function SplitWorkspace(props) {
      useT()
      // A restored add-on tab may render before its companion registers its
      // provider; the revision re-reads the label and re-renders the stage.
      useAddonTabRevision()
      // P3-2b: the chat's chapter session list (the page's one Record model)
      // and its create verbs travel to whichever pane hosts the chat tab.
      const { sessionRecords, onCreateChatSession, onCreateChatPrefix } = props
      const {
        aiCatalog, sessionModel, sessionModelPinned, onChooseSessionModel,
        workspaceTarget, workspaceLabel, onChooseWorkspace,
      } = props
      const chapter = useChapterLayout(props.bookId, props.code)
      const key = layoutKey(props.bookId, props.code)
      // The `＋` menu offers the translated variant only when the Host says the
      // chapter has one; asking on mount is what the reader does for 叠加 too.
      const translation = useTranslationFacts(props.bookId, props.code)
      // The chapter's file name travels with the exit target: without it the
      // reader rebuilt from a pane would show a file name of "-.pdf".
      const readerFileName = props.reader === null || props.reader === undefined ? '' : (props.reader.fileName ?? '')
      const base = useMemo(() => ({
        bookId: props.bookId,
        code: props.code,
        title: props.title,
        bookTitle: props.bookTitle,
        fileName: readerFileName,
      }), [props.bookId, props.code, props.title, props.bookTitle, readerFileName])
      // S4: the `＋` menu lists the produced PDFs and the HTML screen products
      // (both open as pane documents), one row per stem with the HTML first,
      // while the chat names every product by stem. Both read this chapter's
      // one listing.
      const artifactEntry = props.artifacts === undefined || props.artifacts === null
        ? undefined
        : props.artifacts[`${props.bookId}|${props.code}`]
      const products = productFiles(artifactEntry)
      const chatProductList = chatProducts(artifactEntry)
      // 2026-12-16: the `＋` menu's 「本书 PDF」 list is a chapter menu for the
      // whole book: it includes this chapter and the book's other PDF chapters
      // (the whole-book form and a chapter with no PDF stay out).
      const otherChapters = useMemo(() => {
        const source = Array.isArray(props.chapters) ? props.chapters : []
        const found = []
        const seen = new Set()
        for (const item of source) {
          if (item === null || typeof item !== 'object') continue
          const code = typeof item.code === 'string' ? item.code : ''
          if (code === '' || item.whole === true) continue
          const file = typeof item.file === 'string' ? item.file : ''
          const pdfPath = typeof item.pdfPath === 'string' ? item.pdfPath : ''
          if (file === '' && pdfPath === '') continue
          if (seen.has(code)) continue
          seen.add(code)
          found.push({ code, title: typeof item.title === 'string' && item.title !== '' ? item.title : code })
        }
        return found
      }, [props.chapters, props.code])
      // P3 W3's chapter switcher lists only the chapter PDFs already open in
      // the panes; the layout contract (W1) owns that rule.
      const openChapters = useMemo(() => openChapterOptions(chapter, base), [chapter, base])
      // 2026-12-16: the bar and the verbs below follow the focused pane's lit
      // tab, not only the chapter that owns this layout record. A foreign PDF
      // or an owned worksheet names its own chapter; a chat tab keeps the last
      // focused page's chapter so returning to chat does not snap back to base.
      const focusedPaneRecord = chapter.panes[chapter.focus === 1 ? 1 : 0]
      const focusedTab = focusedPaneRecord !== null && focusedPaneRecord !== undefined
        && Array.isArray(focusedPaneRecord.tabs) ? focusedPaneRecord.tabs[focusedPaneRecord.active] : undefined
      const focusedDisplay = tabDisplayOf(focusedTab, base, props.bookChapters ?? props.chapters)
      const focusedOwner = chapterOwnerOf(focusedTab)
      const lastFocusChapter = useRef({ bookId: props.bookId, code: props.code, title: props.title })
      const focusEpoch = useRef(0)
      const lastFocusTabKey = useRef('')
      const focusTabKey = focusedTab === undefined || focusedTab === null
        ? ''
        : `${chapter.focus}|${layoutTabId(focusedTab)}`
      if (lastFocusTabKey.current !== focusTabKey) {
        lastFocusTabKey.current = focusTabKey
        focusEpoch.current += 1
      }
      let focusChapter = null
      if (focusedTab !== undefined && focusedTab !== null && focusedTab.kind !== 'chat') {
        focusChapter = {
          bookId: focusedOwner === null ? props.bookId : focusedOwner.bookId,
          code: focusedOwner === null ? props.code : focusedOwner.code,
          title: focusedDisplay.chapterTitle !== '' ? focusedDisplay.chapterTitle : props.title,
        }
        lastFocusChapter.current = focusChapter
      } else if (focusedTab !== undefined && focusedTab !== null && focusedTab.kind === 'chat') {
        focusChapter = lastFocusChapter.current
      }
      // The epoch lets the chat follow even a focus move back to the same
      // chapter after a chatRequest started it elsewhere; it only changes when
      // the focused tab changes, so a manual chapter pick is not overwritten.
      if (focusChapter !== null) focusChapter = { ...focusChapter, focusNonce: focusEpoch.current }
      // P3 W3: a chapter the chat switches to has its own produced-file list,
      // folded by stem with its HTML screen product first (S4).
      const productsFor = useCallback((bookId, code) => chatProducts(props.artifacts?.[`${bookId}|${code}`]), [props.artifacts])
      const bodyRef = useRef(null)
      // What each tab was last reading. Not stored, not state: only the exit
      // hand-over and a tab switch read it, and neither needs a render.
      const pages = useRef(new Map())
      const drag = useRef(null)
      const [addPane, setAddPane] = useState(-1)
      // The last address jump asked for one pane. It is a one-shot signal that
      // wakes the viewer's existing `goPage`; the page itself stays in `pages`.
      const [pageJump, setPageJump] = useState({ index: -1, page: 0, nonce: 0, tabId: '' })
      const pageJumpNonce = useRef(0)
      // A cold source read must not overtake the click that replaced it, nor
      // land in a workspace that has since switched chapters.
      const addressRequest = useRef(0)
      const chapterNow = useRef({ bookId: props.bookId, code: props.code })
      chapterNow.current = { bookId: props.bookId, code: props.code }
      const notice = useCallback(text => {
        if (typeof props.onNotice === 'function') props.onNotice(text)
      }, [props.onNotice])
      // P3 W2: `开始聊天` names the chapter the conversation starts on; the chat
      // pane consumes the request (W3). `nonce` makes two identical requests
      // distinguishable, and the ref keeps it monotonic.
      const [chatRequest, setChatRequest] = useState(null)
      const chatNonce = useRef(0)

      // One chapter's page memory does not belong to the next chapter.
      useEffect(() => { pages.current = new Map() }, [key])

      // The `＋` menu needs the chapter's produced files; the page's listing is
      // shared with the shelf's artifact panel and cached per chapter.
      useEffect(() => {
        if (props.bookId === '' || props.code === '') return
        if (typeof props.loadArtifacts === 'function') props.loadArtifacts(props.bookId, props.code)
      }, [props.bookId, props.code, props.loadArtifacts])

      // The add menu closes on a press elsewhere or Escape, like the view menu.
      useEffect(() => {
        if (addPane < 0 || typeof document === 'undefined') return undefined
        const onPointerDown = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-pane-add, .md-pane-menu') !== null) return
          setAddPane(-1)
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setAddPane(-1)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [addPane])

      // The latest state the automatic leave-save needs: the current chapter,
      // its tabs/focus and the page each tab last reported. The record is
      // mutated in place for one chapter, so an effect cleanup registered for
      // that chapter reads the newest values (and the `pages` ref is current)
      // without touching component state after unmount. A chapter switch gives
      // the next chapter its own record; the outgoing cleanup keeps the old one.
      const exitNow = useRef(null)
      const pageOf = useCallback((index, tab) => {
        const remembered = pages.current.get(`${index}|${layoutTabId(tab)}`)
        return paneStartPage(tab, {
          bookId: props.bookId,
          code: props.code,
          paneIndex: index,
          reader: props.reader,
          remembered: remembered === undefined ? NaN : Number(remembered),
        })
      }, [props.bookId, props.code, props.reader])
      if (exitNow.current === null || exitNow.current.key !== key) exitNow.current = { key }
      exitNow.current.chapter = chapter
      exitNow.current.base = base
      exitNow.current.pageOf = pageOf
      exitNow.current.onReaderPage = props.onReaderPage

      const rememberPage = useCallback((index, tab, page) => {
        const value = Math.round(Number(page))
        if (!Number.isFinite(value) || value < 1) return
        pages.current.set(`${index}|${layoutTabId(tab)}`, value)
        // One layer of the page memory: the focused pane of this chapter's
        // original/translated PDF writes the existing chapter key as the page
        // turns. An unfocused pane (an initial mount or a translated backfill)
        // and a produced or foreign PDF do not write it.
        const current = exitNow.current
        if (current === null || current === undefined) return
        if (!writeThroughPageOf(current.chapter, index, tab, current.base)) return
        saveReaderPage(current.base.bookId, current.base.code, value)
        if (typeof current.onReaderPage === 'function') {
          current.onReaderPage(current.base.bookId, current.base.code, tab.kind, value)
        }
      }, [])

      /**
       * Move one pane's PDF to a page: remember it for the tab (the pane's own
       * page memory, unchanged) and wake that viewer with a fresh nonce. The
       * viewer does the actual scroll through its existing `goPage`.
       * @param {number} index - the pane.
       * @param {object} tab - the tab the page belongs to.
       * @param {number} page - the chapter page.
       * @returns {void}
       */
      const jumpPane = useCallback((index, tab, page) => {
        const wanted = Math.round(Number(page))
        if (!Number.isFinite(wanted) || wanted < 1) return
        rememberPage(index, tab, wanted)
        pageJumpNonce.current += 1
        setPageJump({ index, page: wanted, nonce: pageJumpNonce.current, tabId: layoutTabId(tab) })
      }, [rememberPage])

      /**
       * The viewer says it has consumed one page-jump token. Clearing the token
       * is what keeps a later mount of the same pane (a tab switch, a reopened
       * PDF) from replaying an old page move.
       * @param {number} nonce - the token the viewer consumed.
       * @returns {void}
       */
      const clearPageJump = useCallback(nonce => {
        setPageJump(current => (current.nonce === nonce
          ? { index: -1, page: 0, nonce: 0, tabId: '' }
          : current))
      }, [])

      /**
       * Make one chapter's original PDF the lit tab and go to a page.
       *
       * The target pane comes from the live layout record, not from a render
       * captured before a cold source read: the user may have changed tabs
       * while the request was in flight. `openTab` is the store's one verb for
       * "light an existing tab or append it"; it also focuses the pane. The
       * page then travels through `jumpPane`, so no second page state exists.
       * @param {string} bookId - the chapter's book.
       * @param {string} code - the chapter code.
       * @param {string} title - the chapter title for a foreign tab.
       * @param {number} page - the chapter page.
       * @param {number} fromPane - the pane the click came from.
       * @param {number} [requestId] - the address request that owns this move.
       * @returns {boolean} true when the move was dispatched.
       */
      const openPdfAt = useCallback((bookId, code, title, page, fromPane, requestId) => {
        if (typeof bookId !== 'string' || bookId === '') return false
        if (typeof code !== 'string' || code === '') return false
        const wanted = Math.round(Number(page))
        if (!Number.isFinite(wanted) || wanted < 1) return false
        if (requestId !== undefined && requestId !== addressRequest.current) return false
        const live = chapterLayout(getWorkspace(), key)
        const target = { bookId, code }
        const base = { bookId: props.bookId, code: props.code }
        const targetPane = addressTargetPane(live, fromPane, target, base)
        const tab = bookId === props.bookId && code === props.code
          ? { kind: 'reader' }
          : { kind: 'reader', bookId, code, title: typeof title === 'string' && title !== '' ? title : code }
        dispatchWorkspace({ type: 'openTab', chapter: key, pane: targetPane, tab })
        jumpPane(targetPane, tab, wanted)
        return true
      }, [key, props.bookId, props.code, jumpPane])

      /**
       * A page link in this pane's chat (the 长文·细节 exam-review answer).
       *
       * The click targets the OTHER pane: the chat stays on screen and the
       * chapter PDF shows beside it through the existing `openPdfAt` →
       * `jumpPane` path (the viewer's own `goPage`). The page belongs to the
       * chapter the conversation is on, which W3 lets differ from the
       * workspace chapter; another chapter of the same book opens as a foreign
       * reader tab exactly like an address jump. No new page state.
       * @param {number} pane - the pane whose chat sent the click.
       * @param {number} page - the PDF page (1-based).
       * @param {string} bookId - the conversation's book.
       * @param {string} code - the conversation's chapter.
       * @param {string} title - the conversation's chapter title.
       * @returns {void}
       */
      const openChatPage = useCallback((pane, page, bookId, code, title) => {
        const wanted = Math.round(Number(page))
        if (!Number.isFinite(wanted) || wanted < 1) return
        const targetBook = typeof bookId === 'string' && bookId !== '' ? bookId : props.bookId
        const targetCode = typeof code === 'string' && code !== '' ? code : props.code
        if (targetBook !== props.bookId) return
        if (targetCode !== props.code) {
          const rows = Array.isArray(props.chapters) ? props.chapters : []
          const row = rows.find(item => item !== null && typeof item === 'object' && String(item.code) === String(targetCode))
          if (row === undefined) return
          const hasFile = (typeof row.file === 'string' && row.file !== '')
            || (typeof row.pdfPath === 'string' && row.pdfPath !== '')
          if (!hasFile) return
        }
        addressRequest.current += 1
        openPdfAt(
          targetBook,
          targetCode,
          typeof title === 'string' && title !== '' ? title : targetCode,
          wanted,
          pane === 1 ? 0 : 1,
          addressRequest.current,
        )
      }, [props.bookId, props.code, props.chapters, openPdfAt])

      const focus = useCallback(index => {
        dispatchWorkspace({ type: 'focusPane', chapter: key, pane: index })
      }, [key])

      const activate = useCallback((index, tabIndex) => {
        dispatchWorkspace({ type: 'activateTab', chapter: key, pane: index, index: tabIndex })
      }, [key])

      // Dragging a tab inside one pane (T-20261211-01): the drop is one
      // `moveTab` on release, never a dispatch during the drag.
      const move = useCallback((index, from, to) => {
        dispatchWorkspace({ type: 'moveTab', chapter: key, pane: index, from, to })
      }, [key])

      /**
       * The chapter PDF is the reading page an emptied pane falls back to
       * (2026-12-13): the split used to leave only the `＋` hint there
       * (`md-pane-empty`), while the PDF sat in the other half or one tab away.
       * The store keeps one copy of the tab, so the action lights the existing
       * one (focusing its pane) or appends it to the empty pane.
       * @param {number} index - the pane that may have just lost its last tab.
       * @returns {void}
       */
      const fillEmptyPane = useCallback(index => {
        const after = chapterLayout(getWorkspace(), key)
        for (const action of emptyPaneActions(after, key, index)) dispatchWorkspace(action)
      }, [key])

      /**
       * After a grouped action list (a notebook switch, a chat, a bilingual
       * move) the pane holding the focus must not be left on the bare `＋`
       * hint: the content was moved to the other half, so the focus follows it
       * instead of re-lighting a tab over the caller's choice. With both
       * halves empty, the chapter PDF is opened in the focused one.
       * @returns {void}
       */
      const settleFocus = useCallback(() => {
        const after = chapterLayout(getWorkspace(), key)
        const index = after.focus === 1 ? 1 : 0
        const pane = after.panes[index]
        if (pane === null || pane === undefined || typeof pane !== 'object') return
        if (Array.isArray(pane.tabs) && pane.tabs.length > 0) return
        const other = index === 1 ? 0 : 1
        const otherPane = after.panes[other]
        if (otherPane !== null && otherPane !== undefined && typeof otherPane === 'object'
          && Array.isArray(otherPane.tabs) && otherPane.tabs.length > 0) {
          dispatchWorkspace({ type: 'focusPane', chapter: key, pane: other })
          return
        }
        for (const action of emptyPaneActions(after, key, index)) dispatchWorkspace(action)
      }, [key])

      const close = useCallback((index, tabIndex) => {
        const pane = chapter.panes[index]
        const tab = pane === undefined ? undefined : pane.tabs[tabIndex]
        if (tab !== undefined) pages.current.delete(`${index}|${layoutTabId(tab)}`)
        dispatchWorkspace({ type: 'closeTab', chapter: key, pane: index, index: tabIndex })
        fillEmptyPane(index)
      }, [chapter, key, fillEmptyPane])

      const openInPane = useCallback((index, tab) => {
        setAddPane(-1)
        dispatchWorkspace({ type: 'openTab', chapter: key, pane: index, tab })
      }, [key])

      const openReader = useCallback(index => openInPane(index, { kind: 'reader' }), [openInPane])
      const openBlank = useCallback(index => {
        // 2026-12-16: a worksheet opened beside chapter 19 belongs to chapter
        // 19 even while the layout record is chapter 18's. The blank's owner
        // rides on the tab, so its pane reads the right chapter's sheet.
        const pane = chapter.panes[index]
        const active = pane !== undefined && pane !== null && Array.isArray(pane.tabs) ? pane.tabs[pane.active] : undefined
        const owner = chapterOwnerOf(active)
        const activeTitle = active !== undefined && active !== null && typeof active.title === 'string' ? active.title : ''
        openInPane(index, owner === null
          ? { kind: 'blank' }
          : { kind: 'blank', bookId: owner.bookId, code: owner.code, ...(activeTitle === '' ? {} : { title: activeTitle }) })
      }, [chapter, openInPane])
      // S2b: the screen product's HTML opens the same tab the artifacts panel
      // opens; everything else (a produced PDF) stays a `note` tab.
      const openProduct = useCallback((index, name) => openInPane(
        index,
        typeof name === 'string' && /\.html$/iu.test(name) ? { kind: 'html', name } : { kind: 'note', name },
      ), [openInPane])
      // H22: the split `＋ → 章节习题` opens the reserved chapter-exercise HTML
      // tab in the pane whose menu was used, beside the PDF; no layout switch.
      const openTextbook = useCallback(index => openInPane(index, { kind: 'html', name: TEXTBOOK_EXERCISES_TAB }), [openInPane])
      const openTranslated = useCallback(index => openInPane(index, { kind: 'translated' }), [openInPane])
      // B1 (2026-12-11): the chapter's saved notebook opens as a tab of the
      // pane the caller names. The `＋` menu names *this* pane, so the notebook
      // joins its strip beside the PDF; the PDF notes row and the 100% reader
      // bar name the *other* half, so the document being read stays here (boss
      // 2026-12-11 20:3x). The notebook is one per chapter, so a copy the
      // other pane holds moves there; nothing about the layout changes,
      // because this chapter is already split.
      const openNotebook = useCallback(index => {
        setAddPane(-1)
        for (const action of notebookOpenActions(chapter, key, index)) dispatchWorkspace(action)
        settleFocus()
      }, [chapter, key, settleFocus])
      // P3 W2: another chapter's PDF opens as a `reader` tab that names its
      // owner chapter, in the pane whose `＋` menu was used.
      const openChapter = useCallback((index, item) => {
        if (item === null || typeof item !== 'object') return
        const code = typeof item.code === 'string' ? item.code : ''
        if (code === '') return
        // The current chapter's PDF is the workspace's own reader tab. Opening
        // it through the other-chapter shape would create a second, owned
        // `reader|book|code` tab beside `reader|`.
        if (code === props.code) { openReader(index); return }
        const title = typeof item.title === 'string' && item.title !== '' ? item.title : code
        openInPane(index, { kind: 'reader', bookId: props.bookId, code, title })
      }, [openInPane, openReader, props.bookId, props.code])
      // Boss 2026-12-11 10:2x: the `＋` menu's chat row opens the chat in this
      // pane — the half whose menu was used — as a normal tab beside the PDF it
      // was started from; the other pane is left alone. The store's one-copy
      // rule still decides the rest: a chat the other pane holds is closed there
      // and reopened here, one already here is focused.
      // P3 W2: the conversation belongs to the chapter PDF this pane shows, so
      // another chapter's PDF starts its own chapter's chat.
      // Boss 2026-12-10 19:0x: this verb now lives in the `＋` menu, not on the
      // strip itself.
      const startChat = useCallback(index => {
        // The chat row lives in the `＋` menu now; picking it puts the menu away.
        setAddPane(-1)
        const target = chatChapterOf(chapter, index, { bookId: props.bookId, code: props.code, title: props.title })
        chatNonce.current += 1
        setChatRequest({ nonce: chatNonce.current, ...target })
        for (const action of placeTabActions(chapter, key, { kind: 'chat', name: 'chat' }, index)) {
          dispatchWorkspace(action)
        }
        settleFocus()
      }, [chapter, key, props.bookId, props.code, props.title, settleFocus])
      // 双语对照 from a pane's translation menu: fill the other half and leave
      // the focus where the menu was.
      const openBilingualInPane = useCallback(index => {
        for (const action of bilingualPaneActions(chapter, key, index)) dispatchWorkspace(action)
        settleFocus()
      }, [chapter, key, settleFocus])

      /**
       * A bridged address, or an address-menu row, asked for its original PDF
       * page.
       *
       * The source is the only truth for "which page is this address": a menu
       * row already carries its page, while a clicked link sends only the P4
       * address. The warm cache answers synchronously; a cold read shows one
       * line before it awaits, so a click never looks dead. A hit lights the
       * chapter's original `reader` tab (the sender if it already has one,
       * otherwise the other pane, else the sender) and hands the page to the
       * viewer's existing `goPage` through `pageJump`.
       *
       * This chapter is tried first. A page from another chapter (the bridge
       * reports its own chapter) opens that chapter's PDF through the same
       * `openTab` path; a miss looks at the other chapters already open in the
       * panes. Only then does the old counterpart move run, and that fallback
       * is still announced: an address must never fail silently.
       *
       * @param {number} pane - the pane whose page sent the click.
       * @param {string} address - the P4 address.
       * @param {string} kind - the page kind that sent it (`note` or `html`).
       * @param {string} bookId - the chapter the page belongs to.
       * @param {string} code - the chapter code.
       * @returns {void}
       */
      const openAddress = useCallback((pane, address, kind, bookId, code) => {
        if (!isBridgeAddress(address)) return
        addressRequest.current += 1
        const requestId = addressRequest.current
        const requestBook = props.bookId
        const requestCode = props.code
        const stillHere = () => chapterNow.current.bookId === requestBook && chapterNow.current.code === requestCode
        const fromPane = pane === 1 ? 1 : 0
        const base = { bookId: props.bookId, code: props.code, title: props.title }
        const liveChapter = () => chapterLayout(getWorkspace(), key)
        // The old note ↔ exercise / notebook counterpart. It is no longer the
        // first answer (the original page is), but an address with no source
        // page still has this useful move and gets the failure line with it.
        const fallback = () => {
          if (kind === 'note') {
            const target = counterpartHtmlTab(liveChapter(), fromPane)
            if (target === null) return false
            dispatchWorkspace({ type: 'openTab', chapter: key, pane: target.pane, tab: { kind: 'html', name: target.name } })
            requestFrameFocus('html', props.bookId, props.code, address)
            return true
          }
          if (kind !== 'html') return false
          const other = fromPane === 1 ? 0 : 1
          for (const action of notebookOpenActions(liveChapter(), key, other)) dispatchWorkspace(action)
          settleFocus()
          requestFrameFocus('note', props.bookId, props.code, address)
          return true
        }
        const fail = detail => {
          if (requestId !== addressRequest.current) return
          if (!stillHere()) return
          const counterpart = fallback()
          notice(addressMissingText(address))
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:address] ${address}: ${detail}${counterpart ? ' (counterpart opened)' : ''}`)
          }
        }
        const chapterRowOf = targetCode => {
          const rows = Array.isArray(props.chapters) ? props.chapters : []
          return rows.find(item => item !== null && typeof item === 'object' && String(item.code) === String(targetCode))
        }
        const messageBook = typeof bookId === 'string' && bookId !== '' ? bookId : props.bookId
        const messageCode = typeof code === 'string' && code !== '' ? code : props.code
        // The page belongs to another chapter: resolve that chapter's source
        // and open its PDF. A tab of the same chapter may already be open.
        if (messageBook !== props.bookId || messageCode !== props.code) {
          if (messageBook !== props.bookId) {
            fail('another book is not reachable from this workspace')
            return
          }
          const row = chapterRowOf(messageCode)
          if (row === undefined) {
            fail('unknown chapter')
            return
          }
          const hasFile = (typeof row.file === 'string' && row.file !== '')
            || (typeof row.pdfPath === 'string' && row.pdfPath !== '')
          if (!hasFile) {
            fail('chapter has no PDF')
            return
          }
          const apply = source => {
            if (requestId !== addressRequest.current) return
            if (!stillHere()) return
            const page = addressPageOf(source, address)
            if (page === 0) {
              fail('address is not in that chapter source')
              return
            }
            const title = typeof row.title === 'string' && row.title !== '' ? row.title : messageCode
            openPdfAt(messageBook, messageCode, title, page, fromPane, requestId)
          }
          const cached = readCachedChapterSource(messageBook, messageCode)
          if (cached !== null) {
            apply(cached)
            return
          }
          notice(ADDRESS_LOCATING)
          void readChapterSource(messageBook, messageCode).then(apply).catch(() => fail('source read failed'))
          return
        }
        const afterSource = source => {
          if (requestId !== addressRequest.current) return
          if (!stillHere()) return
          const page = addressPageOf(source, address)
          if (page > 0) {
            openPdfAt(props.bookId, props.code, props.title, page, fromPane, requestId)
            return
          }
          // A note may cite a chapter that is already open in the other pane.
          // Only those are searched: they are cheap (their source is often
          // warm) and they can be opened with the existing `openTab` path.
          const candidates = openChapterOptions(liveChapter(), base)
            .filter(item => item.bookId === props.bookId && item.code !== props.code)
          if (candidates.length === 0) {
            fail('address is not in this chapter source')
            return
          }
          const scan = async () => {
            const entries = []
            let locating = false
            for (const item of candidates) {
              let itemSource = readCachedChapterSource(item.bookId, item.code)
              if (itemSource === null) {
                if (!locating) {
                  notice(ADDRESS_LOCATING)
                  locating = true
                }
                itemSource = await readChapterSource(item.bookId, item.code)
                if (requestId !== addressRequest.current || !stillHere()) return
              }
              entries.push({ bookId: item.bookId, code: item.code, title: item.title, source: itemSource })
            }
            const hits = findAddressPages(entries, address)
            if (requestId !== addressRequest.current || !stillHere()) return
            if (hits.length === 1) {
              openPdfAt(hits[0].bookId, hits[0].code, hits[0].title, hits[0].page, fromPane, requestId)
              return
            }
            fail(hits.length > 1 ? 'address is ambiguous across open chapters' : 'address is not in any open chapter')
          }
          void scan()
        }
        const cached = readCachedChapterSource(props.bookId, props.code)
        if (cached !== null) {
          afterSource(cached)
          return
        }
        notice(ADDRESS_LOCATING)
        void readChapterSource(props.bookId, props.code).then(afterSource).catch(() => fail('source read failed'))
      }, [key, props.bookId, props.code, props.title, props.chapters, openPdfAt, notice, settleFocus])

      // Ask the Host once whether this chapter has a translation, so the `＋`
      // menu can offer the translated variant (or say it does not exist yet).
      useEffect(() => {
        if (props.bookId === '' || props.code === '') return
        if (translation.known) return
        void refreshTranslationFacts(props.bookId, props.code)
      }, [props.bookId, props.code, translation.known])

      // One hand-over rule for every way out of the split: "视图 → 整页"
      // opens the target, while the bar's 返回章节 / 返回书架 only need its
      // page saved before the reader closes. Pages stay pane-local until here;
      // nothing is published through setChapterPage/syncView.
      const saveExitPage = useCallback(target => {
        const page = savedExitPageOf(target, { bookId: props.bookId, code: props.code })
        if (page > 0) saveReaderPage(props.bookId, props.code, page)
      }, [props.bookId, props.code])

      const leave = useCallback(after => {
        const target = leaveTargetOf(chapter, base, pageOf)
        saveExitPage(target)
        if (typeof after === 'function') after()
      }, [chapter, base, pageOf, saveExitPage])

      const exit = useCallback(() => {
        const target = exitTargetOf(chapter, base, (index, tab) => pageOf(index, tab))
        saveExitPage(target)
        props.onExit(target)
      }, [chapter, base, pageOf, props.onExit, saveExitPage])

      // The save that does not depend on one of the split bar's own exit
      // buttons. It uses the record for its chapter and reads only refs (the
      // record's fields are refreshed by every render and `pages` lives in a
      // ref), so a cleanup after unmount still sees the newest focus, tab and
      // page without touching component state.
      const saveLeavingPage = useCallback(record => {
        if (record === null || record === undefined) return
        const target = leaveTargetOf(record.chapter, record.base, record.pageOf)
        const page = savedExitPageOf(target, record.base)
        if (page > 0) saveReaderPage(record.base.bookId, record.base.code, page)
      }, [])

      // Opening a Host session unmounts the split, a chapter switch replaces
      // its record, and a hidden browser page may never reach React's unmount.
      // The cleanup closes over the record created for its own chapter; its
      // fields stay current because every render updates them in place.
      useEffect(() => {
        const leaving = exitNow.current
        return () => saveLeavingPage(leaving)
      }, [key, saveLeavingPage])

      // A hidden browser tab can stop normal work before React cleans anything
      // up; save from the same latest record there too.
      useEffect(() => {
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return undefined
        const onVisibility = () => {
          if (document.visibilityState === 'visible') return
          saveLeavingPage(exitNow.current)
        }
        document.addEventListener('visibilitychange', onVisibility)
        return () => document.removeEventListener('visibilitychange', onVisibility)
      }, [saveLeavingPage])

      // The divider is dragged with window listeners and writes the CSS
      // variable straight onto the grid: a re-render per pointermove would
      // repaint both PDFs while dragging.
      const startDrag = event => {
        if (event !== null && event !== undefined && event.button !== undefined && event.button !== 0) return
        const body = bodyRef.current
        if (body === null || typeof window === 'undefined') return
        if (event !== null && event !== undefined && typeof event.preventDefault === 'function') event.preventDefault()
        const total = body.getBoundingClientRect().width
        const width = Math.max(1, total - SPLIT_DIVIDER_PX)
        drag.current = { startX: event.clientX, ratio: chapter.ratio, width, ratioNow: chapter.ratio }
        const previousUserSelect = document.body.style.userSelect
        const previousCursor = document.body.style.cursor
        document.body.style.userSelect = 'none'
        document.body.style.cursor = 'col-resize'
        const onMove = move => {
          const current = drag.current
          if (current === null) return
          const next = ratioFromDrag(current.ratio, current.startX, move.clientX, current.width)
          current.ratioNow = next
          body.style.setProperty('--md-split-ratio', String(next))
        }
        const onUp = () => {
          const current = drag.current
          drag.current = null
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          window.removeEventListener('pointercancel', onUp)
          document.body.style.userSelect = previousUserSelect
          document.body.style.cursor = previousCursor
          if (current === null) return
          dispatchWorkspace({ type: 'setRatio', chapter: key, ratio: current.ratioNow })
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
        window.addEventListener('pointercancel', onUp)
      }

      return h('section', {
        className: 'md-workspace-split',
        role: 'group',
        'aria-label': format('workspaceViewSplit'),
        'data-focus': String(chapter.focus),
      },
        h('div', { className: 'md-split-bar' },
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            title: format('readerShelfHint'),
            'aria-label': format('readerShelf'),
            onClick: () => leave(props.onShelf),
          }, `⌂ ${format('readerShelf')}`),
          h(KitButton, {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            title: format('readerBackHint'),
            'aria-label': format('readerBack'),
            onClick: () => leave(props.onBack),
          }, `‹ ${format('readerBack')}`),
          h('div', { className: 'md-split-titles' },
            h('span', { className: 'md-reader-name', title: focusedDisplay.title }, focusedDisplay.title),
            focusedDisplay.subtitle === ''
              ? null
              : h('span', { className: 'md-reader-sub', title: focusedDisplay.subtitle }, focusedDisplay.subtitle)),
          h(ViewMenu, {
            bookId: props.bookId,
            code: props.code,
            onPick: (mode, pane) => {
              if (mode === LAYOUT_SINGLE) {
                exit()
                return
              }
              if (pane !== 0 && pane !== 1) return
              // The split picture is a placement control: the focused pane's
              // active document moves to the clicked half. The store keeps one
              // copy per content, so the old pane loses it.
              const source = chapter.panes[chapter.focus === 1 ? 1 : 0]
              const tab = source === undefined ? undefined : source.tabs[source.active]
              for (const action of placeTabActions(chapter, key, tab, pane)) dispatchWorkspace(action)
              settleFocus()
            },
          })),
        h('div', {
          className: 'md-workspace-split-body',
          ref: bodyRef,
          style: { '--md-split-ratio': String(chapter.ratio) },
        },
          h(SplitPane, {
            chapter,
            index: 0,
            bookId: props.bookId,
            code: props.code,
            title: props.title,
            bookTitle: props.bookTitle,
            // N2b/N3: the page's note-page revision, part of the notebook stage key.
            noteRevision: props.noteRevision,
            // The illustration entries follow the add-on gate from the page.
            figureAddon: props.figureAddon === true,
            // S4: the produced-page revision, part of the html tab's iframe key.
            artifactRevision: props.artifactRevision,
            onArtifactWritten: props.onArtifactWritten,
            onNoteWritten: props.onNoteWritten,
            products,
            chatProducts: chatProductList,
            chapters: otherChapters,
            translation,
            openChapters,
            productsFor,
            loadArtifacts: props.loadArtifacts,
            chatRequest,
            onChatRequest: () => setChatRequest(null),
            sessionRecords,
            onCreateChatSession,
            onCreateChatPrefix,
            aiCatalog,
            sessionModel,
            sessionModelPinned,
            onChooseSessionModel,
            workspaceTarget,
            workspaceLabel,
            onChooseWorkspace,
            bookChapters: props.bookChapters,
            focusChapter,
            addOpen: addPane === 0,
            pageJump,
            onPageJumpConsumed: clearPageJump,
            pageOf,
            onPageChange: rememberPage,
            onFocus: focus,
            onActivate: activate,
            onClose: close,
            onMove: move,
            onAdd: index => setAddPane(current => (current === index ? -1 : index)),
            onOpenReader: openReader,
            onOpenBlank: openBlank,
            onOpenProduct: openProduct,
            onOpenTextbook: openTextbook,
            onOpenTranslated: openTranslated,
            onOpenChapter: openChapter,
            onOpenBilingual: openBilingualInPane,
            onOpenAddress: openAddress,
            onOpenPage: openChatPage,
            onHtmlAction: props.onHtmlAction,
            onOpenExercise: props.onOpenExercise,
            onOpenNotebook: openNotebook,
            onStartChat: startChat,
          }),
          h('div', {
            className: 'md-split-divider',
            role: 'separator',
            'aria-orientation': 'vertical',
            'aria-label': format('workspacePaneResizer'),
            title: format('workspacePaneResizer'),
            onPointerDown: startDrag,
          }),
          h(SplitPane, {
            chapter,
            index: 1,
            bookId: props.bookId,
            code: props.code,
            title: props.title,
            bookTitle: props.bookTitle,
            // N2b/N3: the page's note-page revision, part of the notebook stage key.
            noteRevision: props.noteRevision,
            // The illustration entries follow the add-on gate from the page.
            figureAddon: props.figureAddon === true,
            // S4: the produced-page revision, part of the html tab's iframe key.
            artifactRevision: props.artifactRevision,
            onArtifactWritten: props.onArtifactWritten,
            onNoteWritten: props.onNoteWritten,
            products,
            chatProducts: chatProductList,
            chapters: otherChapters,
            translation,
            openChapters,
            productsFor,
            loadArtifacts: props.loadArtifacts,
            chatRequest,
            onChatRequest: () => setChatRequest(null),
            sessionRecords,
            onCreateChatSession,
            onCreateChatPrefix,
            aiCatalog,
            sessionModel,
            sessionModelPinned,
            onChooseSessionModel,
            workspaceTarget,
            workspaceLabel,
            onChooseWorkspace,
            bookChapters: props.bookChapters,
            focusChapter,
            addOpen: addPane === 1,
            pageJump,
            onPageJumpConsumed: clearPageJump,
            pageOf,
            onPageChange: rememberPage,
            onFocus: focus,
            onActivate: activate,
            onClose: close,
            onMove: move,
            onAdd: index => setAddPane(current => (current === index ? -1 : index)),
            onOpenReader: openReader,
            onOpenBlank: openBlank,
            onOpenProduct: openProduct,
            onOpenTextbook: openTextbook,
            onOpenTranslated: openTranslated,
            onOpenChapter: openChapter,
            onOpenBilingual: openBilingualInPane,
            onOpenAddress: openAddress,
            onOpenPage: openChatPage,
            onHtmlAction: props.onHtmlAction,
            onOpenExercise: props.onOpenExercise,
            onOpenNotebook: openNotebook,
            onStartChat: startChat,
          })))
    }

export {
  SPLIT_DIVIDER_PX,
  SPLIT_MIN_WIDTH,
  NOTE_WARMUP_DELAY_MS,
  useTooNarrow,
  ratioFromDrag,
  productFiles,
  chatProducts,
  chapterHasNotebook,
  chapterPdfTabOf,
  addressTargetPane,
  paneStartPage,
  exitTargetOf,
  savedExitPageOf,
  leaveTargetOf,
  writeThroughPageOf,
  chatChapterOf,
  bilingualActions,
  bilingualPaneActions,
  PaneAddMenu,
  PaneTabStrip,
  ArtifactHtmlStage,
  AddonTabStage,
  readAddonStageMessage,
  SplitPane,
  SplitWorkspace,
}
