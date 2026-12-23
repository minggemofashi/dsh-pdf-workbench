/**
 * P3: the chat tab of one chapter, the compact conversation view inside a split
 * pane (visible by default).
 *
 * v1 keeps one conversation per chat slot (`会话` / `答疑` / `习题`, in the
 * shared `CHAT_SLOTS` order) and one explicit target product chip: the stop is
 * always the chapter's own sessions, the target only says which open document
 * the questions refer to (a produced PDF or its HTML screen page still asks
 * through the chapter's session). Old `提取` / `导读` sessions are not chat
 * slots; they stay readable from the native session surfaces and are never
 * listed here.
 * The pane lists the slot's chapter sessions, retains the chosen one, renders
 * the event window and sends text through the session face; it never opens the
 * native session page or creates sessions.
 * @module dsh-pdf-workbench/client/features/chat/pane
 */

import { sessionService } from '../sessions/state.js'
import { useChapterLayout } from '../workspace/tabs.js'
import { chapterLayout, dispatchWorkspace, documentOpenActions, getWorkspace, layoutKey, notebookOpenActions } from '../workspace/layout.js'
import { BRIDGE_ACT_ACTIONS, BRIDGE_ACT_TEXT_MAX, isBridgeAddress, requestFrameFocus } from '../workspace/address-bridge.js'
import { addressIdOf } from '../reader/address.js'
import { setChapterPage } from '../reader/state.js'
import { chatPrefixAction, chatPrefixLocked, chatPrefixPhase, useChatPrefix } from './prefix.js'
import { ConceptAction } from '../concepts/concepts.js'
import { OcrProgressLine } from '../ocr/progress.js'
import { FallbackMenu } from '../reader/chrome.js'
import { annotIcon } from '../reader/icons.js'
import { loadKatex } from '../reader/overlay.js'
import {
  ALL_MODES,
  CHAT_DEFAULT_SLOT,
  CHAT_SLOTS as CHAT_SLOT_MODES,
  TITLE_MODE,
  chatSlotOf,
} from '../../shared/session-modes.js'
import { request } from '../../shared/api.js'
import { readChatLastSession, rememberChatLastSession } from '../../shared/chat-last.js'
import { CHAPTER_EXERCISES_CHANGED_EVENT, HTML_ACTION_EVENT, QUESTION_INJECT_EVENT } from '../../shared/events.js'
import { format, useT } from '../../shared/locale.js'
import { KitButton, KitSelect } from '../../shared/kit.js'
import { h, useCallback, useEffect, useMemo, useRef, useState } from '../../shared/react.js'
import { createPortal } from 'react-dom'
import { dropChatAct, peekChatAct, peekChatFocus, takeChatAct, takeChatFocus } from './act-queue.js'
import { chatContextQuery, useChatContext } from './context.js'
import { isEmptyDrafts, attachmentDraftKey, readDrafts, writeDrafts } from './draft-store.js'
import { canonicalSolutionTargets, extractExerciseMetaFence, extractSolutionsFence, solutionsAddressesOf } from './solutions.js'
import {
  addAttachment,
  attachmentKey,
  attachmentsOf,
  parseAttachmentContext,
  promptWithAttachments,
  quoteAttachmentOf,
  removeAttachment,
  stripAttachmentContext,
} from './attachment-model.js'
import { ComposerAttachments, MessageAttachmentQuote, QuotePickButton } from './attachments.js'
import { useVoiceDictation } from './voice-input.js'
import {
  QA_SLOT,
  appendQuestionText,
  questionInboxTarget,
} from './questions-inbox.js'
import { bookSessionGroups } from './session-groups.js'
import { ChatSessionPanel } from './session-panel.js'
import { ChatStatusBar, chatStatusData } from './status-bar.js'
import { chatHasFileCard, chatMessageNodes } from './message.js'
import {
  isLongformDetailRequest,
  longformConfirmSend,
  longformDetailPrompt,
  longformFollowupDecision,
  longformOutlinePrompt,
  stripLongformOutline,
} from './longform.js'
import { splitQaLead } from './qa-lead.js'
import {
  absorbErrorText,
  absorbTaskState,
  addNotebookBlock,
  addNotebookBlocks,
  answerCardBlockOf,
  answerCardButton,
  answerCardFailureCode,
  answerCardKey,
  answerCardPhaseAfter,
  answerCardRetryAction,
  answerCardTargets,
  artifactScaffoldBody,
  artifactScaffoldName,
  cardAddressOf,
  cardHasAddress,
  cardTokenEstimate,
  cardWriteBlockOf,
  cardWithFigure,
  deleteNotebookBlock,
  extractCard,
  exerciseBlockOf,
  exerciseCardButton,
  fetchAnswerCard,
  fetchNotebook,
  figureBlocksOf,
  forgetAnswerCard,
  incomeLabelKey,
  incomePhaseAfter,
  incomeState,
  linkedAnswerBlock,
  linkedAnswerCardBlock,
  markAnswerCardLoaded,
  nextAbsorbDelay,
  notebookHasExerciseLink,
  postArtifactScaffold,
  qaBlockOf,
  qaCardOf,
  readAbsorbTask,
  readAnswerCardMemory,
  rememberAnswerCard,
  scaffoldMathIssue,
  scaffoldOf,
  startAbsorbTask,
  stepsOf,
  stripCardFence,
  turnAddressKey,
} from './card.js'
import { OVERVIEW_INTENT, classifyChatIntent } from './intent.js'
import {
  chatAutoSessionWanted,
  chatGuardNeeded,
  chatGuardVisible,
  chatPrefixCtaVisible,
  exercisePresetKey,
  exercisePresetVisible,
} from './guard.js'

    /* ---------------------------------- scroll & turn memory (module) -- */
    // The pane is unmounted whenever its tab is not the active one, so a
    // per-mount ref cannot remember where the reader was or when the running
    // turn started. Both live at module level, keyed by `scrollKey`
    // (`chatKey|slot|sessionId`): a remount restores the reading position, and
    // a turn that is still running is adopted instead of restarting at zero.
    // Client memory only: no storage key, no session event, no third state.

    /** How close to the bottom still counts as「在底部」, in px. */
    const CHAT_BOTTOM_GAP = 48

    /** `scrollKey` → `{ top, atBottom }`, the message list's last position. */
    const chatScrolls = new Map()

    /** `scrollKey` → `Date.now()` when that conversation's running turn began. */
    const chatTurnStarts = new Map()

    /**
     * sessionId → the one-shot 长文 flow waiting for its outline answer.
     * Module-level (like chatTurnStarts) so a ChatPane remount in the same
     * session still sends the detail follow-up: the component ref alone was
     * gone on the first real session (2026-12-15: only the outline went out).
     */
    const longformFlows = new Map()

    /**
     * sessionId → the one-shot write a controlled exercise answer still owes.
     * Module-level like longformFlows: ChatPane is unmounted when its tab is
     * not lit, and a component ref lost the target before the answer settled
     * (2026-12-16 real session: four answers generated, no scaffold or solution
     * sidecar written). A remount in the same session adopts the target.
     */
    const pendingAnswerWrites = new Map()

    /**
     * `${book}|${code}|${session}` → the last answer checked by the free-form
     * exercise auto-write. Module-level so switching tabs (which unmounts
     * ChatPane) keeps the watermark: an answer that settled while away is
     * picked up on return, while older history is not replayed.
     */
    const manualSolutionAnswersSeen = new Map()

    /** How many mounted chat panes currently show one session. */
    const activeChatSessionCounts = new Map()

    /**
     * session ids this page itself created as blank conversations (the
     * automatic one once the prefix is ready, plus the explicit 新建会话 and
     * 另起 buttons). Only these may take the first solve while their current
     * event window is empty; an older conversation whose history has not been
     * loaded has an empty `view.messages` too, but it is not blank. A prompt
     * accepted into the session removes its id again.
     */
    const reusableBlankSessions = new Set()

    /** @param {string} sessionId - id reported by a page-initiated blank create. */
    function markReusableBlankSession(sessionId) {
      if (typeof sessionId === 'string' && sessionId !== '') reusableBlankSessions.add(sessionId)
    }

    /** @param {string} sessionId - id that no longer represents a blank session. */
    function forgetReusableBlankSession(sessionId) {
      if (typeof sessionId === 'string' && sessionId !== '') reusableBlankSessions.delete(sessionId)
    }

    /** @param {string} sessionId - id to test. */
    function isReusableBlankSession(sessionId) {
      return typeof sessionId === 'string' && sessionId !== '' && reusableBlankSessions.has(sessionId)
    }

    /**
     * Whether a page act must open a new 习题 conversation instead of reusing
     * the one on screen. A blank conversation (for example the one auto-created
     * by opening 习题 or the one explicitly started by 新建/另起) can take the
     * first request only when this page recorded it as blank (`knownBlank`).
     * An old conversation whose event window has not loaded also reports zero
     * messages, but nothing proves it is blank, so it gets a fresh branch. Any
     * prior exchange, running turn, in-flight send or waiting solve gets its
     * own fresh conversation; otherwise a second solve is queued behind the
     * first and never starts while the first is stuck.
     * @param {{ kind?: string, effectiveId?: string, hasRows?: boolean, messageCount?: number,
     *   knownBlank?: boolean, running?: boolean, sending?: boolean, pendingRequest?: boolean,
     *   pendingTurn?: boolean }} input - the pane state at the click.
     * @returns {boolean} true when the act needs a fresh branch.
     */
    function exerciseActNeedsFreshSession(input) {
      const value = input !== null && typeof input === 'object' ? input : {}
      const kind = typeof value.kind === 'string' ? value.kind : ''
      if (kind !== 'exercise-product' && kind !== 'exercise-solution' && kind !== 'scaffold') return false
      if (value.pendingRequest === true || value.pendingTurn === true
        || value.sending === true || value.running === true) return true
      if (typeof value.effectiveId === 'string' && value.effectiveId !== '') {
        const messageCount = Number(value.messageCount)
        return value.knownBlank !== true || messageCount !== 0
      }
      return value.hasRows === true
    }

    /**
     * Keep reading a detached solution turn and write its fence when it settles.
     *
     * A fresh solve can move the visible pane to its successor while the prior
     * conversation is still running. The normal settle effect only watches the
     * retained/visible session, so this small controller retains the hidden
     * one until its new durable answer lands, then hands the same fence to the
     * existing dual write. It never sends a model turn and never handles a
     * missing fence: that answer stays in pendingAnswerWrites for the pane's
     * 「收入习题页」 row when the reader returns.
     * @param {{ readTarget: Function, isActive: Function, retain: Function,
     *   observe: Function, snapshot: Function, extract: Function, take: Function, post: Function }} deps - session access and the shared fence writer.
     * @returns {{ watch: Function, stop: Function }} controller.
     */
    function createAwaySolutionWriteController(deps) {
      const watches = new Map()
      const stop = sessionId => {
        const close = watches.get(sessionId)
        if (close !== undefined) close()
      }
      const watch = sessionId => {
        const id = typeof sessionId === 'string' ? sessionId : ''
        if (id === '' || watches.has(id)) return false
        const target = deps.readTarget(id)
        if (target === null || target === undefined || target.kind !== 'exercise-solution'
          || deps.isActive(id) === true) return false
        let reference = null
        try {
          reference = deps.retain(id)
        } catch {
          return false
        }
        if (reference === null || reference === undefined) return false
        let stopped = false
        let handled = false
        let cleanup = null
        const close = () => {
          if (stopped) return
          stopped = true
          watches.delete(id)
          if (typeof cleanup === 'function') {
            try { cleanup() } catch { /* already closed */ }
          }
          try {
            if (typeof reference.release === 'function') reference.release()
          } catch { /* already released */ }
        }
        watches.set(id, close)
        const check = () => {
          if (stopped || handled) return
          // Returning to this conversation hands ownership back to its pane,
          // whose existing settle effect owns the visible row and retry.
          if (deps.isActive(id) === true || deps.readTarget(id) !== target) {
            close()
            return
          }
          let state = null
          try { state = deps.snapshot(binding) } catch { return }
          if (state === null || state === undefined || state.running === true || state.streaming === true) return
          const messages = Array.isArray(state.messages) ? state.messages : []
          let last = null
          for (let index = messages.length - 1; index >= 0; index -= 1) {
            const message = messages[index]
            if (message !== null && typeof message === 'object'
              && message.role === 'assistant' && message.streaming !== true) {
              last = message
              break
            }
          }
          if (last === null) return
          const key = String(last.key ?? '')
          if (key === '' || key === String(target.baselineKey ?? '')) return
          handled = true
          const solution = deps.extract(typeof last.text === 'string' ? last.text : '')
          if (solution === null || solution === undefined) {
            close()
            return
          }
          // Take the target before the async write so the visible pane cannot
          // post the same fence a second time if the reader switches back.
          deps.take(id, target)
          close()
          void Promise.resolve(deps.post(target, solution)).catch(() => {})
        }
        let binding = null
        Promise.resolve(reference.ready).then(ready => {
          if (stopped) return
          binding = ready
          if (binding === null || binding === undefined) {
            close()
            return
          }
          try {
            cleanup = deps.observe(binding, check)
          } catch {
            close()
            return
          }
          check()
        }, () => close())
        return true
      }
      return { watch, stop }
    }

    /**
     * Write one solution fence to the legacy exercise page and the canonical
     * chapter index in parallel. Either successful leg is a write; a broken leg
     * only logs its own warning. The chapter-exercise tabs hear the change
     * through the one existing change event.
     * @param {object} target - `{ bookId, code, address, ... }`.
     * @param {string} body - solution Markdown from the fence.
     * @param {unknown} catalog - optional exercise metadata fence.
     * @returns {Promise<boolean>} whether at least one leg landed.
     */
    function postExerciseSolutions(target, body, catalog) {
      if (target === null || typeof target !== 'object' || typeof body !== 'string' || body === '') {
        return Promise.resolve(false)
      }
      const payload = {
        action: 'solutions',
        book: target.bookId,
        code: target.code,
        address: target.address,
        text: body,
      }
      // 2026-12-16: the optional structured metadata fence rides along with
      // the same write. Older answers without it keep the exact old body and
      // the page shows honest pending placeholders.
      if (Array.isArray(catalog) && catalog.length > 0) payload.catalog = catalog
      // 2026-12-19 (片 G1): the same answer is written to two places in
      // parallel. The old `exercise-page` chain keeps producing the
      // `.solutions.json` + Markdown product (so the old flow can still fall
      // back to it); the canonical route writes the chapter index B's 课本习题
      // page reads, so a generated answer no longer depends on the old
      // product surviving. Both legs get the same payload and settle
      // independently: one failing is only its own warning — never an
      // unhandled rejection and never a reason to skip the other leg's
      // refresh.
      const legacyWrite = request('POST', 'exercise-page', payload, 60000).then(
        () => true,
        reason => {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:exercise-solve] the solutions write failed: ${errorTextOf(reason)}`)
          }
          return false
        },
      )
      const canonicalWrite = request('POST', 'chapter-exercises/answers', payload, 60000).then(
        () => true,
        reason => {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:chapter-answers] the canonical solutions write failed: ${errorTextOf(reason)}`)
          }
          return false
        },
      )
      return Promise.all([legacyWrite, canonicalWrite]).then(([legacyOk, canonicalOk]) => {
        if (!legacyOk && !canonicalOk) return false
        // 2026-12-19 (片 B): the new chapter HTML needs to know the answers
        // changed. A mounted 课本习题 tab hears this and reloads; a tab
        // rebuilt later re-reads the route anyway.
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
          try {
            window.dispatchEvent(new CustomEvent(CHAPTER_EXERCISES_CHANGED_EVENT, {
              detail: { bookId: target.bookId, code: target.code },
            }))
          } catch {
            // ignore a broken listener
          }
        }
        return true
      })
    }

    /**
     * Write a solutions fence from a plain exercise-chat answer into the
     * canonical chapter-exercise index. A manual request carries no picker
     * target, so the fence's address markers find the owning groups through
     * the chapter index. Each group write is sequential because the Host
     * rewrites the one index file; catalogue metadata rides along only when
     * the answer supplied it.
     * @param {string} bookId - the chapter's book id.
     * @param {string} code - the chapter code.
     * @param {string} body - the `pdfdesk-solutions` fence.
     * @param {unknown} catalog - optional `pdfdesk-exercise-meta` items.
     * @returns {Promise<boolean>} whether at least one canonical write landed.
     */
    async function postCanonicalSolutionsForAnswer(bookId, code, body, catalog) {
      const addresses = solutionsAddressesOf(body)
      if (addresses.length === 0) return false
      let index = null
      try {
        const payload = await request(
          'GET',
          `chapter-exercises/index?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`,
          undefined,
          30000,
        )
        index = payload !== null && payload !== undefined ? payload.index : null
      } catch (reason) {
        if (typeof console !== 'undefined' && typeof console.warn === 'function') {
          console.warn(`[pdfdesk:chapter-answers] cannot read the chapter index: ${errorTextOf(reason)}`)
        }
        return false
      }
      const targets = canonicalSolutionTargets(index, addresses)
      let wrote = false
      for (const target of targets) {
        /** @type {Record<string, unknown>} */
        const payload = {
          action: 'solutions',
          book: bookId,
          code,
          address: target.targetAddress,
          text: body,
        }
        if (Array.isArray(catalog) && catalog.length > 0) payload.catalog = catalog
        try {
          await request('POST', 'chapter-exercises/answers', payload, 60000)
          wrote = true
        } catch (reason) {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:chapter-answers] the manual solutions write failed: ${errorTextOf(reason)}`)
          }
        }
      }
      if (wrote && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        try {
          window.dispatchEvent(new CustomEvent(CHAPTER_EXERCISES_CHANGED_EVENT, {
            detail: { bookId, code },
          }))
        } catch {
          // ignore a broken listener
        }
      }
      return wrote
    }

    const awaySolutionWrites = createAwaySolutionWriteController({
      readTarget: sessionId => pendingAnswerWrites.get(sessionId) ?? null,
      isActive: sessionId => (activeChatSessionCounts.get(sessionId) ?? 0) > 0,
      retain: sessionId => {
        const service = sessionService()
        return service !== null && service !== undefined && typeof service.retain === 'function'
          ? service.retain(sessionId, { source: 'controllerOperation' })
          : null
      },
      observe: (binding, check) => {
        const stops = []
        try { stops.push(binding.eventSource.subscribe(check)) } catch { /* no source */ }
        try { stops.push(binding.session.subscribe(check)) } catch { /* no face */ }
        return () => {
          for (const stop of stops) {
            if (typeof stop === 'function') stop()
          }
        }
      },
      snapshot: binding => ({
        running: binding.session.getSnapshot().running === true,
        streaming: binding.eventSource.getSnapshot().streaming === true,
        messages: chatMessages(binding.eventSource.getSnapshot()),
      }),
      extract: text => {
        const body = extractSolutionsFence(text)
        return body === null ? null : { body, catalog: extractExerciseMetaFence(text) }
      },
      take: (sessionId, target) => {
        if (pendingAnswerWrites.get(sessionId) === target) pendingAnswerWrites.delete(sessionId)
      },
      post: (target, solution) => postExerciseSolutions(target, solution.body, solution.catalog),
    })

    /**
     * Whether a message list is close enough to its end to follow new text.
     * @param {number} scrollHeight - the list's full content height.
     * @param {number} scrollTop - the list's scrolled offset.
     * @param {number} clientHeight - the list's visible height.
     * @returns {boolean} true when the end is within `CHAT_BOTTOM_GAP` px.
     */
    function chatAtBottom(scrollHeight, scrollTop, clientHeight) {
      const height = Number(scrollHeight)
      const top = Number(scrollTop)
      const visible = Number(clientHeight)
      if (!Number.isFinite(height) || !Number.isFinite(top) || !Number.isFinite(visible)) return false
      return height - top - visible < CHAT_BOTTOM_GAP
    }

    /**
     * The text blocks of one message content.
     * @param {*} content - a `ContentBlock[]`, a string, or garbage.
     * @returns {string} the concatenated text.
     */
    function textOfContent(content) {
      if (typeof content === 'string') return content
      if (!Array.isArray(content)) return ''
      let text = ''
      for (const block of content) {
        if (typeof block === 'string') {
          text += block
          continue
        }
        if (block === null || typeof block !== 'object') continue
        if (block.type === 'text' && typeof block.text === 'string') text += block.text
      }
      return text
    }

    /**
     * The text of a `user/message` / `assistant/message` event.
     *
     * The real DSH shape is `event.data.content` for a user message and
     * `event.data.message.content` for an assistant message; the flatter
     * `event.message.content` / `event.content` are accepted as fallbacks so a
     * minor projection change cannot blank the preview.
     * @param {object} event - a SessionEvent.
     * @returns {string} the text, or ''.
     */
    function messageTextOf(event) {
      const data = event.data !== null && typeof event.data === 'object' ? event.data : null
      const candidates = [data?.message, data, event.message, event]
      for (const candidate of candidates) {
        if (candidate === null || candidate === undefined || typeof candidate !== 'object') continue
        const text = textOfContent(candidate.content)
        if (text !== '') return text
      }
      return ''
    }

    /**
     * The text a live stream chunk adds. `text-delta` is the normal shape; a
     * `block-end` text block is only used when the run carried no delta (a
     * replayed opening), because otherwise it would duplicate the same text.
     * @param {*} chunk - the `assistant/live-chunk` chunk.
     * @param {boolean} hasDelta - whether this live row already saw a text delta.
     * @returns {string} the added text, or ''.
     */
    function liveTextOf(chunk, hasDelta) {
      if (chunk === null || typeof chunk !== 'object') return ''
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') return chunk.text
      if (hasDelta === true) return ''
      const block = chunk.type === 'block-end' ? chunk.block : null
      if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
        return block.text
      }
      return ''
    }

    /**
     * Whether a `user/message` row is one of the runtime's injected,
     * non-human-readable messages rather than something the reader typed.
     *
     * DSH injects the workspace instruction files as a user-role session
     * message whose `source.kind` is not `user` (`agent-instructions`), and the
     * Host creates its hidden base session with an id prefixed `pdfdesk-`.
     * Both used to render as a bubble full of `<system-reminder>…`. The plugin
     * cannot stop the injection; this is a display-layer filter only. A
     * missing/unknown source is kept: an older projection or a flat fixture has
     * no source at all, and those rows are real messages.
     * @param {object} data - the event's `data`.
     * @returns {boolean} true when the row must not become a bubble.
     */
    function isInjectedUserMessage(data) {
      if (data === null || typeof data !== 'object') return false
      const message = data.message !== null && typeof data.message === 'object' ? data.message : null
      for (const source of [data.source, message?.source]) {
        if (source !== null && typeof source === 'object'
          && typeof source.kind === 'string' && source.kind !== 'user') return true
      }
      const ids = [data.id, message?.id]
      for (const id of ids) {
        if (typeof id === 'string' && id.startsWith('pdfdesk-')) return true
      }
      return false
    }

    /**
     * An empty reducer result, also the initial render state.
     * @returns {{ messages: Array<object>, streaming: boolean, hasMore: boolean, lastTurnEndSeq: number, lastTurnEndKind: string }} the view.
     */
    function emptyChatView() {
      return { messages: [], streaming: false, hasMore: false, lastTurnEndSeq: 0, lastTurnEndKind: '' }
    }

    /**
     * Reduce one `SessionEventWindow` to the lines a compact chat list shows.
     *
     * Pure and stateless: the window is the authority, so `append`, `prepend`
     * and `replace` all render the entries currently in it. `settle-assistant`
     * is special because its durable entry may not be in `entries` yet: the
     * entry is added when present, and a live row for the same turn/step is
     * dropped so the final message wins. Every unrecognised shape still keeps
     * a live row (an empty body plus the elapsed note) and the durable messages.
     * @param {*} eventWindow - `SessionEventWindow` (or garbage).
     * @returns {{ messages: Array<object>, streaming: boolean, hasMore: boolean }} the view.
     */
    function chatMessages(eventWindow) {
      const view = emptyChatView()
      if (eventWindow === null || typeof eventWindow !== 'object') return view
      const change = eventWindow.change !== null && typeof eventWindow.change === 'object'
        ? eventWindow.change
        : null
      view.hasMore = eventWindow.hasMore === true
      let entries = Array.isArray(eventWindow.entries) ? eventWindow.entries : []
      if (entries.length === 0 && change !== null && Array.isArray(change.entries)) entries = change.entries
      const messages = []
      const live = new Map()
      const settled = new Set()
      const seen = new Set()
      // The hidden 「长文·细节」 follow-up is a normal user-role message whose
      // text starts with an invisible marker. It never becomes a bubble; the
      // assistant rows of that same hidden turn are tagged so the pane can
      // suppress the card / 收入笔记 rows even if the model wrote a fence.
      let longformDetail = false
      // The latest durable turn end in this window: the settled outline answer
      // of a 长文 flow is proven by a completed one after the baseline (a live
      // `running` flag can lag behind the durable events on a real session).
      let lastTurnEndSeq = 0
      let lastTurnEndKind = ''

      /** Remember one durable event exactly once (seq may repeat across a re-render). */
      const markSeen = event => {
        const seq = event === null || typeof event !== 'object' ? undefined : event.seq
        if (typeof seq === 'number' || typeof seq === 'string') {
          const key = `seq:${seq}`
          if (seen.has(key)) return false
          seen.add(key)
        }
        return true
      }

      /** Add one durable user/assistant message. */
      const pushMessage = event => {
        const type = event.type
        if (type !== 'user/message' && type !== 'assistant/message') return
        if (!markSeen(event)) return
        const data = event.data !== null && typeof event.data === 'object' ? event.data : {}
        // A hidden instruction/base-session row is not a chat line (T-20261211-02
        // A). It is dropped after `markSeen`, so the window itself is untouched
        // and the row still counts toward the window's `hasMore`/paging.
        if (type === 'user/message' && isInjectedUserMessage(data)) return
        // A tool-only assistant message has no text but still settles its live
        // row; record the turn/step before the empty-text early return.
        if (type === 'assistant/message') settled.add(`${data.turn ?? ''}|${data.step ?? ''}`)
        // The prompt carries the attachments' hidden address block; the reader
        // sees only the words they typed. The parsed list is kept on the row
        // for the expandable quote line. A row that is nothing but context is
        // not a chat line at all.
        const raw = messageTextOf(event)
        if (type === 'user/message' && isLongformDetailRequest(raw)) {
          longformDetail = true
          return
        }
        // The format reminder rides the same prompt for the same reason as the
        // attachment block: the model needs it, the reader must never see it.
        const text = type === 'user/message'
          ? stripLongformOutline(stripFenceReminder(stripAttachmentContext(raw)))
          : raw
        if (text === '') return
        if (type === 'user/message') longformDetail = false
        const role = type === 'user/message' ? 'user' : 'assistant'
        const seq = typeof event.seq === 'number' || typeof event.seq === 'string' ? event.seq : messages.length
        messages.push({
          key: `msg:${seq}`,
          role,
          text,
          streaming: false,
          attachments: role === 'user' ? parseAttachmentContext(raw) : [],
          ...(role === 'assistant' && longformDetail ? { longformDetail: true } : {}),
        })
      }

      /** A `transient assistant/live-chunk` row accumulates into one streaming line. */
      const pushLive = (event, index) => {
        const data = event.data !== null && typeof event.data === 'object' ? event.data : {}
        const attemptId = typeof data.attemptId === 'string' && data.attemptId !== '' ? data.attemptId : ''
        const turn = data.turn === undefined ? '' : data.turn
        const step = data.step === undefined ? '' : data.step
        const key = attemptId !== '' ? `live:${attemptId}` : `live:${turn}|${step}|${index}`
        const current = live.get(key) ?? { key, attemptId, turn, step, text: '', hasDelta: false }
        const added = liveTextOf(data.chunk, current.hasDelta)
        if (added !== '') {
          current.text += added
          if (data.chunk !== null && typeof data.chunk === 'object' && data.chunk.type === 'text-delta') {
            current.hasDelta = true
          }
        }
        live.set(key, current)
      }

      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index]
        if (entry === null || typeof entry !== 'object') continue
        const event = entry.event
        if (event === null || typeof event !== 'object') continue
        if (typeof event.type !== 'string') continue
        if (entry.type === 'event') {
          if (event.type === 'user/message' || event.type === 'assistant/message') pushMessage(event)
          else if (event.type === 'turn/end') {
            const endSeq = typeof event.seq === 'number' ? event.seq : (typeof event.seq === 'string' ? Number(event.seq) : 0)
            if (Number.isFinite(endSeq) && endSeq >= lastTurnEndSeq) {
              lastTurnEndSeq = endSeq
              const reason = event.data !== null && typeof event.data === 'object' ? event.data.reason : null
              lastTurnEndKind = reason !== null && typeof reason === 'object' && typeof reason.kind === 'string' ? reason.kind : ''
            }
          }
        } else if (entry.type === 'transient' && event.type === 'assistant/live-chunk') {
          pushLive(event, index)
        }
      }

      // The settlement may arrive before the window lists its durable entry; add
      // it so a fast final message is not lost, and remember the final row.
      let abandonedAttempt = ''
      if (change !== null && change.kind === 'settle-assistant') {
        const entry = change.entry !== null && typeof change.entry === 'object' ? change.entry : null
        if (entry !== null && entry.type === 'event' && entry.event !== null && typeof entry.event === 'object') {
          const settledEvent = entry.event
          if (settledEvent.type === 'assistant/attempt') {
            const data = settledEvent.data !== null && typeof settledEvent.data === 'object' ? settledEvent.data : {}
            settled.add(`${data.turn ?? ''}|${data.step ?? ''}`)
          } else {
            pushMessage(settledEvent)
          }
        } else if (typeof change.attemptId === 'string' && change.attemptId !== '') {
          // Abandoned/interrupted attempt: its transient row disappears; the
          // durable messages already in the window stay.
          abandonedAttempt = change.attemptId
        }
      }

      // One live row per attempt/turn-step, and only while no final assistant
      // message for that turn/step exists. An unparseable chunk still yields a
      // visible live row (empty body + elapsed note), never a dropped one.
      for (const item of live.values()) {
        if (abandonedAttempt !== '' && item.attemptId === abandonedAttempt) continue
        if (settled.has(`${item.turn}|${item.step}`)) continue
        messages.push({
          key: item.key,
          role: 'assistant',
          text: item.text,
          streaming: true,
        })
      }

      view.messages = messages
      view.streaming = messages.some(message => message.streaming === true)
      view.lastTurnEndSeq = lastTurnEndSeq
      view.lastTurnEndKind = lastTurnEndKind
      return view
    }

    /* ------------------------------- page act (N6b-3 follow-up) ------- */
    // A note/exercise page's action button reaches the page layer as one
    // `pdfdesk:act` message and is broadcast as one window CustomEvent. The
    // chat turns it into a request in the 习题 slot. These four helpers are the
    // pure half: the component only owns the refs and the send.

    /**
     * The actions that become this chat's turn: the bridge's chat list plus the
     * 习题 picker's submit (2026-12-14, T-111).
     *
     * `exercise-solve` is a pane action on the note page — the press opens the
     * panel and never reaches the chat — but the panel's submit parks the same
     * action for this pane to send, and the announcement is the only wake-up an
     * already-lit chat hears. So the chapter gate and the listener accept it,
     * while the bridge still keeps it off its own chat list (no page ever sends
     * it as a chat act).
     *
     * 2026-12-19 后续用户口径：`ask-ai` never auto-sends. The reader turns it
     * into an unsent generic quote chip; it is intentionally absent from this
     * auto-turn whitelist. The pure request builders below remain for the
     * existing queue-format tests only and are not reachable from a click.
     */
    const HTML_ACT_TURN_ACTIONS = new Set([...BRIDGE_ACT_ACTIONS, 'exercise-solve'])

    /** The read-only ask action value (2026-12-19, 片 F2). */
    const HTML_ACT_ASK_ACTION = 'ask-ai'

    /** The visible opener of an ask-ai request when the act named no label. */
    const HTML_ACT_ASK_LABEL = '问 AI 这道题'

    /** The fixed visible prefix every ask-ai first line starts with, so a reopened session can paint it. */
    const HTML_ACT_ASK_PREFIX = /^问\s*AI/u

    /** The most characters of visible label one ask-ai request may show. */
    const HTML_ACT_ASK_LABEL_MAX = 40

    /**
     * The read-only rule every ask-ai request carries (2026-12-19, 片 F2): answer
     * only from the exercise below, change nothing, call no write tool and make
     * no solution product; say so when the information is not enough.
     */
    const HTML_ACT_ASK_REQUIREMENT = '只读要求：只依据下面这道题回答；不修改题干/答案/任何文件，不调用写工具，不生成解答产物；信息不足请说明。'

    /**
     * The total character ceiling of one ask-ai request (hidden marker, visible
     * opener, requirement and prompt). The prompt is cut to fit, never the
     * marker or the rule, so the request can never grow with a stale message.
     */
    const HTML_ACT_ASK_REQUEST_MAX = 6000

    /** The address prefix of an exercise section: the only address a 拆解 act names. */
    const EXERCISE_ADDRESS_PREFIX = 'thm-exr'

    /** The one legacy action value a cached page may still send; it names no kind. */
    const HTML_ACT_LEGACY_ACTION = 'simple-exercise'

    /**
     * The 拆解 mode each action value names.
     *
     * The renderer draws three buttons — `scaffold-same` / `scaffold-steps` /
     * `scaffold-auto` — because the reader is never asked to know beforehand
     * which break-down suits the problem. `scaffold` is the single value the
     * previous button shipped; a cached page still sends it and the mode it
     * never named is `auto`, which is exactly "let the model pick".
     */
    const HTML_ACT_SCAFFOLD_MODES = Object.freeze({
      'scaffold-same': 'same',
      'scaffold-steps': 'steps',
      'scaffold-auto': 'auto',
      scaffold: 'auto',
    })

    /** The word each 拆解 mode is called by, in the request line and in the declared first line. */
    const HTML_ACT_MODE_NAME = Object.freeze({ same: '同逻辑', steps: '按逻辑', auto: '自动' })

    /** The one mode-specific sentence of a 拆解 request: what this mode means for taking the problem apart. */
    const HTML_ACT_MODE_ASK = Object.freeze({
      same: '本次用「同逻辑」拆法：先证更简单或更弱的命题，让原题成为它的推论、随之成立。',
      steps: '本次用「按逻辑」拆法：把解答拆成前后依赖的子目标，一个一个推过去。',
      auto: '本次用「自动」拆法：你在「同逻辑」和「按逻辑」里挑一种最适合这道题的。',
    })

    /** The first line each 拆解 request tells the model to write, so the reader sees which break-down was used. */
    const HTML_ACT_MODE_DECLARE = Object.freeze({
      same: '可见回复只写两行：第一行原样写「拆法：同逻辑」，第二行原样写「已收到你的指令，我来把这道题拆成几步更简单的小题」。不要写子题、题干或证明。',
      steps: '可见回复只写两行：第一行原样写「拆法：按逻辑」，第二行原样写「已收到你的指令，我来把这道题拆成几步更简单的小题」。不要写子题、题干或证明。',
      auto: '可见回复只写两行：第一行写明你挑的拆法：「拆法：自动（本次用同逻辑）」或「拆法：自动（本次用按逻辑）」，第二行原样写「已收到你的指令，我来把这道题拆成几步更简单的小题」。不要写子题、题干或证明。',
    })

    /**
     * The ladder rules every 拆解 mode shares: the S1 ladder without its
     * 「对应第几步」 annotation (boss 2026-12-13 B4: the page renders a
     * subsection's title and statement verbatim, so such a note would end up
     * on screen), plus the card fence the answer still has to end with.
     */
    const HTML_ACT_SCAFFOLD_LADDER = '沿原题自己的同一解题逻辑把它拆成 2–4 个更简单的命题，每个命题给出简短证明或答案；'
      + '顺序由易到难或环环相扣（做完前一个自然能做下一个），最后一步回到原题。'
      + '子题标题只写原题编号与这道小题目名：页面会把标题和题干原样显示，所以不要写「对应原题第几步」这类步骤标注。'
      + '不要在聊天里写子题、题干或证明；完整内容只写进末尾 pdfdesk-card 围栏的 scaffold 字段（围栏内只有一行 JSON）。'
      + 'scaffold.mode 必须照本次实际用的拆法写：同逻辑写 "same"，按逻辑写 "steps"；'
      + '若本次是「自动」，先选定一种再写实际选中的 "same" 或 "steps"，永远不要写 "auto"。'
      + '围栏里的 scaffold 字段必须是 Markdown：'
      + 'scaffold.steps 的 title / statement / proof 里，公式只能用 $…$（行内）或独占一行的 $$…$$，'
      + '不要用 ∑、∫、≤、≃、ₙ、ⁿ 这类 Unicode 裸数学或上下标，也不要写没包在 $…$ 里的 LaTeX 命令；'
      + 'JSON 字符串里的 LaTeX 反斜杠要双写，例如 "$\\\\sum_{n=0}^{\\\\infty}a_nw^n$"。'

    /**
     * The invisible prefix every injected page-act request carries.
     *
     * The runtime gives the message `source.kind = 'user'`, so the only durable
     * way to keep it out of the transcript — including after the pane is
     * remounted or reopened — is a marker the paint filter can recognise.
     * `U+2063` (INVISIBLE SEPARATOR) prints as nothing and cannot be typed.
     * @type {string}
     */
    const HTML_ACT_MARK = '\u2063'

    /**
     * The request kind one act asks for, and the 拆解 mode it names.
     *
     * The renderer writes the mode into the action itself, so the three 拆解
     * buttons each say what they want. Two cached-page values name no mode:
     * `scaffold` (the previous single button) and `simple-exercise` (the first
     * button of all) both read as `auto`, and the latter still reads its kind
     * off the address through the same prefix rule the renderer uses — an old
     * exercise section is still broken down, an old note card is still checked.
     *
     * 2026-12-14 (片 B): `walk` (按例子的证明) and `check` (检验理解) are no
     * longer chat acts — the pane handles those two buttons directly — so this
     * function never returns a kind for either action value.
     *
     * 2026-12-14 (片 D): `exercise-ask` is the 习题产物请求 of a note page's
     * exercise card (「去习题会话生成」). The address only names which chapter's
     * exercise row was pressed — the request itself asks for the whole chapter's
     * exercise page — so the kind is `exercise-product` and it names no mode.
     *
     * 2026-12-14 (T-111): `exercise-solve` is the same circle after the picker
     * was introduced. The press itself is a pane action (it opens the panel);
     * the panel's submit parks this action with the picked problems, and the
     * request solves exactly those. Its kind is `exercise-solution`, which keeps
     * it apart from the whole-page `exercise-product` family: this turn owes a
     * `pdfdesk-solutions` fence, not an `article_pdf` product.
     * @param {*} action - the act's action.
     * @param {string} address - the act's normalised P4 address.
     * @returns {{ kind: string, mode: string }} `kind` is `scaffold`/`check`/`exercise-product`/`exercise-solution`/`ask-ai` ('' when the act asks for none of them), `mode` is `same`/`steps`/`auto`.
     */
    function htmlActKindOf(action, address) {
      // The legacy `exercise-ask` keeps its old kind: a cached page that still
      // reaches this path (an old session's queued act) asks for the page.
      if (action === 'exercise-ask') return { kind: 'exercise-product', mode: '' }
      if (action === 'exercise-solve') return { kind: 'exercise-solution', mode: '' }
      // 2026-12-19 (片 F2): the textbook question page's read-only ask is its
      // own family — no fence, no write, no mode.
      if (action === HTML_ACT_ASK_ACTION) return { kind: 'ask-ai', mode: '' }
      const mode = typeof action === 'string'
        && Object.prototype.hasOwnProperty.call(HTML_ACT_SCAFFOLD_MODES, action)
        ? HTML_ACT_SCAFFOLD_MODES[action]
        : ''
      if (mode !== '') return { kind: 'scaffold', mode }
      if (action !== HTML_ACT_LEGACY_ACTION) return { kind: '', mode: '' }
      return address.startsWith(EXERCISE_ADDRESS_PREFIX)
        ? { kind: 'scaffold', mode: 'auto' }
        : { kind: 'check', mode: '' }
    }

    /**
     * The chat slot one page act answers in.
     *
     * Every act this path still takes — the three 拆解 modes and the two legacy
     * values — is an exercise task and lands in 习题. Since 2026-12-14 (片 B)
     * the note page's two answer buttons (`walk` / `check`) never reach here:
     * the pane handles them itself, so this is 习题 for every remaining act.
     * 2026-12-14 (片 D) adds `exercise-ask` (the 习题产物请求): it asks the model
     * for the chapter's exercise page, which is the 习题 slot's own job.
     * @param {*} action - the act's action.
     * @param {string} address - the act's normalised P4 address.
     * @returns {string} `exercise`.
     */
    function htmlActSlotOf(action, address) {
      return chatSlotOf('exercise')
    }

    /**
     * The exercise addresses a 习题 circle named, as its request lists them.
     *
     * The page already validated the list; this repeats the rule at the boundary
     * that spends money: only P4 addresses, de-duplicated in page order, at most
     * {@link EXERCISE_SCOPE_MAX}. An empty result means the message carried no
     * usable scope (a page cached before the field existed), and the caller
     * falls back to the chapter-wide request instead of quoting half a list.
     * @param {*} value - the act's `exercises` (comma-separated addresses).
     * @returns {string[]} the addresses to quote.
     */
    function exerciseScopeOf(value) {
      if (typeof value !== 'string' || value === '') return []
      const list = []
      for (const item of value.split(',')) {
        const address = item.trim()
        if (address === '' || !isBridgeAddress(address)) continue
        if (list.includes(address)) continue
        list.push(address)
        if (list.length >= EXERCISE_SCOPE_MAX) break
      }
      return list
    }

    /** The most exercise addresses one request may quote (mirrors the page's ceiling). */
    const EXERCISE_SCOPE_MAX = 60

    /**
     * The first line of a 习题 solving request (2026-12-14, T-111): the one
     * sentence the reader sees in the chat bubble and reads as their own words.
     * It is a fixed opener — {@link injectedRequestLabel} takes the whole first
     * line verbatim, so the visible bubble and the model's prompt never drift.
     */
    const EXERCISE_SOLVE_ASK = '帮我解答一下'

    /** The group name the opener falls back to when the press named none. */
    const EXERCISE_SOLVE_GROUP = '本章习题'

    /**
     * The requirement line every 习题 solving request carries: only the picked
     * problems, one `pdfdesk-solutions` fence at the end whose segments are split
     * by `<!-- 地址：… -->` comments (the Host's sidecar format), and a short
     * visible reply in the bubble.
     *
     * 2026-12-14 (T-111 follow-up): the fence holds the **solution body only** —
     * no `##` heading, no `::: prf`, no statement — because the Host adds that
     * frame itself from the group's own data. A model that repeated them would
     * get a second heading and a nested proof box on the page.
     *
     * 2026-12-14 (T-118): the bubble no longer carries the full solution. The
     * visible reply is a short declaration (先一句「…已做完：」, then one sentence
     * per problem saying only what it asks — no conclusions), and the full
     * answers live inside the fence, which the bubble strips. `done` is that
     * first line's text, built from the same group/number line the request
     * opens with.
     * @param {string} done - the declared first line (`习题一的第 1、3 题已做完：`).
     * @param {string[]} [addresses] - the whole group's addresses; when present
     *   the answer also returns one structured metadata fence for every one of
     *   them, not only the solved subset (2026-12-16). Old queued acts without
     *   a group fall back to the solved subset.
     * @returns {string} the requirement paragraph.
     */
    function exerciseSolveRequirement(done, addresses) {
      const metaAddresses = Array.isArray(addresses)
        ? addresses.filter(address => typeof address === 'string' && isBridgeAddress(address))
        : []
      const metaLine = metaAddresses.length === 0
        ? ''
        : '解答围栏之后再放一个独立的 ```pdfdesk-exercise-meta 围栏（也不会显示在对话里）：里面只写一行 JSON 数组，'
          + '为下面这组每一道题生成习题题库星图要用的固定信息——不管这一题这次做没做。'
          + '数组项只能是 {"address":"thm-exr-…","shortTitle":"短标题","stars":3,"tags":["题型","方法"]}；'
          + 'shortTitle 用不超过 20 个汉字、stars 是 1–5 的整数（1 易、5 难）、tags 是 1–3 个题型标签（每个不超过 12 字）。'
          + '不要写摘要字段，摘要由页面脚本生成；不要漏题或编造列表外的地址。'
          + `这次元数据要覆盖整组的全部地址：${metaAddresses.join('、')}。`
          + '这些地址只用于星图元数据，不是本次解题范围；只解「地址」行列出的题。\n'
      return '要求：只解上面这些题，其它题不要动。对话里只写短答：'
        + `第一行先写「${done}」；下面每题单独一段、只写一句话，只概括这一题在问什么（不写结论，不写答案要点）；不要写 ## 标题、推导或完整解答。`
        + '完整解答只放在最后一段 ```pdfdesk-solutions 围栏里（围栏不会显示在对话里）：'
        + '围栏里每题只放该题解答的 Markdown 本体，不要 ## 标题、不要 ::: prf、不要题面；每题前只写 <!-- 地址：<地址> --> 一行。'
        + metaLine
    }

    /** The visible bubble a 「收入习题页」 press sends when the fence was missing. */
    const SOLUTIONS_RETRY_TEXT = '把上面每题的解答整理成 ```pdfdesk-solutions 围栏'

    /** The 「收入习题页」 button's own label. */
    const SOLUTIONS_RETRY_LABEL = '收入习题页'

    /**
     * The number one exercise address names (`thm-exr-3` → `3`).
     *
     * The request's first line quotes the problems by their printed number, and
     * the only source this client has is the act's address list: the Host's
     * index carries `number` but the chat never sees it. The address prefix is
     * the renderer's own (`thm-exr-<n>`), and a section suffix (`-s5.5`) is not
     * part of the number. An address that names no number falls back to the
     * problem's position in the list, which is what the reader would say.
     * @param {unknown} address - one P4 exercise address.
     * @returns {string} the printed number, or '' when the address names none.
     */
    function exerciseNumberOf(address) {
      const match = /^thm-exr-(\d+)/u.exec(typeof address === 'string' ? address : '')
      return match === null ? '' : match[1]
    }

    /**
     * The first line of one 习题 solving request: `帮我解答一下习题一的第 1、3 题`.
     *
     * The group name is the note row's own label (`习题一`); without one the
     * sentence speaks about 本章习题. A list picks the printed numbers in the
     * order the act named them, exactly like the reader counted them off; no
     * list at all (a cached page) leaves the sentence naming only the group, so
     * it stays a sentence rather than ending in an empty `的 题`.
     * @param {string} label - the group's name (`习题一`), or ''.
     * @param {ReadonlyArray<string>} scope - the picked exercise addresses.
     * @returns {string} the visible first line.
     */
    function exerciseSolveAskLine(label, scope) {
      const name = typeof label === 'string' && label !== '' ? label : EXERCISE_SOLVE_GROUP
      const list = Array.isArray(scope) ? scope : []
      if (list.length === 0) return `${EXERCISE_SOLVE_ASK}${name}`
      const numbers = list.map((address, index) => {
        const number = exerciseNumberOf(address)
        return number === '' ? String(index + 1) : number
      })
      return `${EXERCISE_SOLVE_ASK}${name}的第 ${numbers.join('、')} 题`
    }

    /**
     * The request one page act injects into its own slot's conversation (习题;
     * see {@link htmlActSlotOf}).
     *
     * The address is normalised through the reader's own parser (`#addr-…` and
     * a bare id name the same entry) and re-checked against the bridge's P4
     * rule. A text longer than the bridge's ceiling is cut, never refused: the
     * page already sent it, and the model only needs the readable stem.
     *
     * The kind decides the hidden marker and the requirement line, so the
     * families never share one instruction: an exercise section is broken into
     * simpler propositions that follow the same solution logic, and a
     * theorem/definition card is checked with true-false or choice questions.
     * The three 拆解 modes share the ladder rules and differ in two places: the
     * one sentence that says how to take the problem apart, and the first line
     * the answer must write so the reader sees which break-down was used.
     *
     * 2026-12-14 (片 B): 按例子的证明 (`walk`) and 检验理解 (`check`) left this
     * path — the pane handles those two buttons itself — so the only way to the
     * 检验 request below is the legacy `simple-exercise` value a cached page
     * still sends on a theorem/definition address.
     *
     * 2026-12-14 (片 D): `exercise-ask` builds the 习题产物 request instead: one
     * `article_pdf` call (`format:"html"`, `layout:"handout"`) that writes the
     * chapter's exercises as a handout product. It quotes no 题干.
     *
     * 2026-12-14 (scope fix): the circle also carries its row's exercise addresses
     * and the row's own label, so the request asks for **that section's** problems.
     * Before this it always said 「本章习题」, and a click on 「习题五」 made the model
     * write all 38 problems of the chapter under one number (and then fill every
     * address with the same one, because none of them lined up).
     *
     * 2026-12-14 (T-111): `exercise-solve` builds the solving request instead —
     * the picked problems of one group, one `##` each and a trailing
     * `pdfdesk-solutions` fence. Its first line is a real sentence
     * (`帮我解答一下习题一的第 1、3 题`) because this request is painted, not
     * hidden; the invisible marker still rides in front of it so a reopened
     * session can recognise the turn.
     *
     * 2026-12-19 (片 F2): `ask-ai` is the textbook question page's read-only
     * 「问 AI 这道题」. The page already wrote the question in `detail.prompt`;
     * the request adds the visible first line the bubble shows, the fixed
     * read-only requirement, and the hidden marker in front. The whole request
     * is bounded at {@link HTML_ACT_ASK_REQUEST_MAX} characters — the prompt is
     * what gets cut — and a blank prompt builds nothing.
     * @param {*} detail - the window event's `detail` (`{ action, address, text, prompt?, label? }`).
     * @returns {string} the prompt, or '' when the act is unusable.
     */
    function htmlActRequest(detail) {
      if (detail === null || typeof detail !== 'object') return ''
      const address = addressIdOf(detail.address)
      if (address === '' || !isBridgeAddress(address)) return ''
      const act = htmlActKindOf(detail.action, address)
      if (act.kind === '') return ''
      if (act.kind === 'ask-ai') {
        const raw = typeof detail.prompt === 'string' ? detail.prompt.trim() : ''
        if (raw === '') return ''
        const rawLabel = typeof detail.label === 'string' ? detail.label.replace(/\s+/gu, ' ').trim() : ''
        const shortLabel = Array.from(rawLabel).slice(0, HTML_ACT_ASK_LABEL_MAX).join('')
        // The visible first line: the act's own label when it reads as an ask
        // opener, the fixed default when none was named, and the default with
        // the label appended otherwise. Every form starts with 「问 AI」 so
        // injectedRequestLabel can recover it from the first line alone.
        const opener = shortLabel === ''
          ? HTML_ACT_ASK_LABEL
          : HTML_ACT_ASK_PREFIX.test(shortLabel) ? shortLabel : `${HTML_ACT_ASK_LABEL} · ${shortLabel}`
        const head = `${HTML_ACT_MARK}${opener}\n${HTML_ACT_ASK_REQUIREMENT}\n`
        const room = HTML_ACT_ASK_REQUEST_MAX - Array.from(head).length
        if (room <= 0) return ''
        const prompt = Array.from(raw).slice(0, room).join('')
        return `${head}${prompt}`
      }
      if (act.kind === 'exercise-solution') {
        const label = typeof detail.text === 'string' ? detail.text.replace(/\s+/gu, ' ').trim() : ''
        const scope = exerciseScopeOf(detail.exercises)
        const group = exerciseScopeOf(detail.group)
        const catalogScope = group.length > 0 ? group : scope
        // A cached page from before the picker carries no scope; the request
        // still names the pressed group and its address, so it never becomes a
        // dead press, but it quotes no list it was not given.
        const listed = scope.length === 0 ? address : scope.join(', ')
        const askLine = exerciseSolveAskLine(label, scope)
        const done = `${askLine.replace(/^帮我解答一下/u, '')}已做完：`
        // T-118: the product line the browser's existing file card understands:
        // `文件：[<stem>.html](<<stem>.html>)`, resolved against this chapter's
        // product list. The stem comes from the picker's `ensure` response via
        // the act's `link`; a cached act without one keeps the old no-line shape
        // rather than inventing a filename.
        const stem = typeof detail.link === 'string' ? detail.link.replace(/\s+/gu, ' ').trim() : ''
        const productLine = stem === '' ? '' : `\n最后一行（围栏之后）原样写：文件：[${stem}.html](<${stem}.html>)`
        return `${HTML_ACT_MARK}${askLine}\n地址：${listed}\n${exerciseSolveRequirement(done, catalogScope)}${productLine}`
      }
      if (act.kind === 'exercise-product') {
        const label = typeof detail.text === 'string' ? detail.text.replace(/\s+/gu, ' ').trim() : ''
        const scope = exerciseScopeOf(detail.exercises)
        const name = label === '' || label === '习题' ? '这一组' : `「${label}」`
        // A cached page from before 2026-12-14 carries no scope list; it keeps
        // the old chapter-wide request so the button never becomes a dead one.
        if (scope.length === 0) {
          return `${HTML_ACT_MARK}【来自笔记 · 习题】\n地址：${address}\n`
            + '需求：请按习题写法把本章习题做成 HTML 产物：调用 article_pdf 一次（format:"html"，layout:"handout"），'
            + '每题 `##` 短题名、题干框最前面写五格难度星标、解答写完整证明；地址按系统段「习题地址索引」逐条传。'
            + '只要产物，不要在对话里贴全文。'
        }
        return `${HTML_ACT_MARK}【来自笔记 · 习题】\n地址：${address}\n`
          + `范围：只做${name}这一组习题，共 ${scope.length} 题，地址按书上顺序如下：\n`
          + `${scope.join('\n')}\n`
          + `需求：只做上面这些地址的题，本章其它节一题都不要做、不要猜地址；按习题写法做成 HTML 产物：`
          + '调用 article_pdf 一次（format:"html"，layout:"handout"），每题一个 `##` 短题名、题干框最前面写五格难度星标、'
          + `解答写完整证明，addresses 就按上面这个顺序逐条传；产物标题照契约，习题号用${name}。`
          + '只要产物，不要在对话里贴全文。'
      }
      const raw = typeof detail.text === 'string' ? detail.text.trim() : ''
      if (raw === '') return ''
      const chars = Array.from(raw)
      const text = chars.length > BRIDGE_ACT_TEXT_MAX ? chars.slice(0, BRIDGE_ACT_TEXT_MAX).join('') : raw
      if (act.kind === 'scaffold') {
        return `${HTML_ACT_MARK}【来自笔记 · 拆解】\n地址：${address}\n拆法：${HTML_ACT_MODE_NAME[act.mode]}\n原题：${text}\n`
          + `需求：${HTML_ACT_MODE_ASK[act.mode]}${HTML_ACT_SCAFFOLD_LADDER}${HTML_ACT_MODE_DECLARE[act.mode]}`
          + `\n请在回复末尾只放一个 pdfdesk-card 围栏；围栏里是一个 JSON 对象，且 address 字段必须原样写 "${address}"，形状：`
          + `{"address":"${address}","scaffold":{"mode":"same","steps":[{"title":"…","statement":"…","proof":"…"}]}}`
          + `（mode 按实际拆法写 same 或 steps，自动模式也一样）。不要调用任何工具，不需要查 schema，直接按这个形状作答。`
      }
      return `${HTML_ACT_MARK}【来自笔记 · 检验】\n地址：${address}\n定理/定义：${text}\n`
        + '需求：请出 1–2 道判断或选择题检验对这个定理/定义的理解，给出答案与一句理由。'
    }

    /**
     * Whether one act was sent by the chapter the chat is on.
     *
     * The address itself is chapter-local (`s-1.1`, `thm-thm-1.1`), so the
     * chapter has to come from the frame that sent it; the panes tag the act
     * with their own `bookId`/`code`. An act without a chapter is never taken:
     * guessing one could put another chapter's questions into this notebook.
     * @param {*} detail - the window event's `detail`.
     * @param {{ bookId?: unknown, code?: unknown }} chapter - the chat's chapter.
     * @returns {boolean} true when both sides name the same chapter.
     */
    function htmlActionInChapter(detail, chapter) {
      if (detail === null || typeof detail !== 'object') return false
      if (!HTML_ACT_TURN_ACTIONS.has(detail.action)) return false
      const around = chapter !== null && typeof chapter === 'object' ? chapter : {}
      const bookId = typeof detail.bookId === 'string' ? detail.bookId : ''
      const code = typeof detail.code === 'string' ? detail.code : ''
      return bookId !== '' && code !== '' && bookId === around.bookId && code === around.code
    }

    /**
     * The one-line label of an exercise request, for the visible user bubble
     * (2026-12-14, T-110).
     *
     * The runtime's user message is the whole machine request (marker line,
     * addressed list, tool instructions), so the chat paints one short line
     * instead: 「解答习题一」 / 「解答本章习题」. The label comes from the
     * request's own scope line, so a reopened session shows the same line
     * without any client memory. 拆解/检验 requests keep their old hidden
     * treatment (''), which also tells the caller to drop them.
     *
     * 2026-12-14 (T-111): a 习题 solving request is painted as its own first
     * line (`帮我解答一下习题一的第 1、3 题`) — that sentence was written for the
     * reader, so it is shown verbatim, and the rest of the prompt (addresses,
     * requirement) stays hidden. Both families are recognised behind the same
     * marker, so a reopened session paints old and new turns alike.
     * @param {unknown} text - one user message's text.
     * @returns {string} the short label, or '' for a request that stays hidden.
     */
    function injectedRequestLabel(text) {
      if (typeof text !== 'string' || !text.startsWith(HTML_ACT_MARK)) return ''
      const firstLine = text.slice(HTML_ACT_MARK.length).split('\n')[0].trim()
      if (firstLine.startsWith(EXERCISE_SOLVE_ASK)) return firstLine
      // 2026-12-19 (片 F2): the textbook question page's read-only ask paints
      // its own visible opener/label; the requirement and prompt stay hidden.
      if (HTML_ACT_ASK_PREFIX.test(firstLine)) return firstLine
      if (!text.includes('【来自笔记 · 习题】')) return ''
      const scoped = /范围：只做「([^」]+)」这一组习题/u.exec(text)
      if (scoped !== null) return `解答${scoped[1]}`
      return '解答本章习题'
    }

    /**
     * Paint the injected request rows of one reduced window.
     *
     * The request is the runtime's normal `user/message` (its `source.kind` is
     * `user`), so no source/id filter can catch it; only the marker or the exact
     * text can. A 习题 request becomes one short visible line (`解答习题一`);
     * every other injected request is dropped as before. The exact-text fallback
     * (for a request whose marker was lost) is remembered by its message key, and
     * every later paint drops that key — the window still holds the event, and a
     * text-only drop would let the bubble come back on the next paint. A later
     * message with the same text is a real one: it has its own key and stays.
     * @param {object} view - {@link chatMessages}'s result.
     * @param {{ text?: unknown, droppedKey?: string, dropped?: boolean } | null} hidden - the one request this mount hides.
     * @returns {object} the view to paint (the same one when nothing matched).
     */
    function hideInjectedUserMessage(view, hidden) {
      if (view === null || typeof view !== 'object') return emptyChatView()
      const messages = Array.isArray(view.messages) ? view.messages : []
      // A request carries the marker for the rest of its life, so a reopened
      // pane (a new mount with no `hidden` ref) still paints it the same way.
      let changed = false
      const painted = []
      for (const message of messages) {
        if (message !== null && typeof message === 'object' && message.role === 'user'
          && typeof message.text === 'string' && message.text.startsWith(HTML_ACT_MARK)) {
          changed = true
          const label = injectedRequestLabel(message.text)
          if (label !== '') painted.push({ ...message, text: label })
          continue
        }
        painted.push(message)
      }
      const visible = changed ? { ...view, messages: painted } : view
      if (hidden === null || typeof hidden !== 'object') return visible
      let index = -1
      if (typeof hidden.droppedKey === 'string' && hidden.droppedKey !== '') {
        index = painted.findIndex(message => message !== null && typeof message === 'object'
          && message.key === hidden.droppedKey)
      } else if (hidden.dropped !== true && typeof hidden.text === 'string' && hidden.text !== '') {
        index = painted.findIndex(message => message !== null && typeof message === 'object'
          && message.role === 'user' && message.streaming !== true && message.text === hidden.text)
        if (index >= 0) {
          const key = painted[index].key
          if (typeof key === 'string' && key !== '') hidden.droppedKey = key
          else hidden.dropped = true
        }
      }
      if (index < 0) return visible
      return { ...visible, messages: painted.filter((message, at) => at !== index) }
    }

    /**
     * The parsed `pdfdesk-card` of every settled assistant answer, by message key.
     *
     * The 长文·细节 answer is deliberately never a card source: the pane skips
     * it here, so a fence the model wrote by mistake can neither light the
     * 「生成卡片」 row nor the 「收入笔记」 row (both read this map). The 脉络
     * answer before it keeps its ordinary qa card.
     * @param {unknown} messages - one reduced chat view's messages.
     * @returns {Map<string, object>} message key → parsed card.
     */
    function chatAnswerCards(messages) {
      const found = new Map()
      for (const message of Array.isArray(messages) ? messages : []) {
        if (message === null || typeof message !== 'object') continue
        if (message.role !== 'assistant' || message.streaming === true) continue
        if (message.longformDetail === true) continue
        const parsed = extractCard(message.text)
        if (parsed !== null && parsed.card !== null) found.set(String(message.key), parsed.card)
      }
      return found
    }

    /**
     * The signature that keeps one automatic card write from being repeated.
     *
     * Same chapter + same address + same block is the same notebook write; a
     * later answer with a different body is a new block and is not suppressed.
     * @param {string} bookId - the chapter's book.
     * @param {string} code - the chapter code.
     * @param {string} address - the card's P4 address.
     * @param {*} block - the qa or guide-derivation block the answer carried.
     * @returns {string} the signature.
     */
    function cardWriteSignature(bookId, code, address, block) {
      let body = ''
      try {
        body = JSON.stringify(block)
      } catch {
        body = ''
      }
      return `${bookId}|${code}|${address}|${body}`
    }

    /**
     * The 拆解 write one settled page-act turn owes the exercise page, or null.
     *
     * Only a 拆解 act (`kind === 'scaffold'`) carries simpler problems onto the
     * exercise page, and only an answer whose fence has a usable `scaffold`
     * does: a 检验 / 按例子证明 turn, an answer without that key and a malformed
     * one all yield null, so nothing is posted and the chat stays as it was.
     * The product is named by the act's stem (`link`), never guessed from the
     * address: the page the act came from is the only thing that says which
     * file shows this exercise.
     * @param {{ kind?: unknown, bookId?: unknown, code?: unknown, address?: unknown, link?: unknown } | null} target - the turn's recorded act.
     * @param {unknown} card - the parsed `pdfdesk-card` envelope.
     * @param {unknown} [visibleText] - the answer without its fences; used only
     *   to read which real mode an auto response chose when the model still
     *   prints mode "auto" instead of its chosen same/steps.
     * @returns {{ book: string, code: string, name: string, address: string, mode: string, steps: Array<{ title: string, statement: string, proof: string }> } | null} the request body, or null.
     */
    function scaffoldTurnOf(target, card, visibleText) {
      if (target === null || target === undefined || typeof target !== 'object') return null
      const record = /** @type {{ kind?: unknown, bookId?: unknown, code?: unknown, address?: unknown, link?: unknown }} */ (target)
      if (record.kind !== 'scaffold') return null
      const scaffold = scaffoldOf(card)
      if (scaffold === null) return null
      let mode = scaffold.mode
      // 2026-12-16: auto is only a generation entry, never a third stored
      // analysis. The prompt asks the model to write same/steps itself; this
      // fallback reads its declared choice from the two-line visible reply
      // when an older habit still prints mode "auto". Without a declared
      // choice nothing is written, so a third mode cannot return.
      if (mode === 'auto') {
        const declared = /拆法\s*[:：]\s*自动\s*[（(]\s*本次用\s*(同逻辑|按逻辑)\s*[）)]/u.exec(String(visibleText ?? ''))
        mode = declared === null ? '' : (declared[1] === '同逻辑' ? 'same' : 'steps')
      }
      if (mode !== 'same' && mode !== 'steps') return null
      const name = artifactScaffoldName(record.link)
      const address = addressIdOf(record.address)
      if (name === '' || address === '') return null
      return artifactScaffoldBody({
        book: record.bookId,
        code: record.code,
        name,
        address,
        mode,
        steps: stepsOf(scaffold),
      })
    }

    /**
     * The current chapter's sessions, as `{ id, mode, modeText, title, running, updatedAt }`.
     *
     * P3-2b reads the page's one model (`sessionIndex.records`) directly, so
     * the title→book resolution that needed a synthetic one-chapter book has
     * already happened upstream. Only this chapter's listed chapter Records
     * are kept: a product session has `artifact !== ''` and deliberately does
     * not appear here, while a pending intent (`pending === true`) does — that
     * is how the session being created shows up while it is built. Rows keep
     * the old order — one pass per mode in `ALL_MODES`, newest first inside a
     * mode, one row per session id, then newest first overall.
     * @param {Array<object>} records - the page's `SessionRecord[]` (`sessionIndex.records`).
     * @param {string} bookId - current book id.
     * @param {string} code - current chapter code.
     * @returns {Array<{ id: string, mode: string, modeText: string, title: string, running: boolean, updatedAt: number }>} rows, newest first.
     */
    function chapterSessionOptions(records, bookId, code) {
      if (typeof bookId !== 'string' || bookId === '' || typeof code !== 'string' || code === '') return []
      if (!Array.isArray(records)) return []
      const listed = records.filter(record => record !== null && typeof record === 'object'
        && record.listed === true && record.artifact === '' && record.bookId === bookId && record.code === code)
      const rows = []
      const seen = new Set()
      for (const mode of ALL_MODES) {
        const bucket = listed.filter(record => record.mode === mode)
        bucket.sort((left, right) => right.updatedAt - left.updatedAt)
        for (const record of bucket) {
          if (typeof record.sessionId !== 'string' || record.sessionId === '') continue
          if (seen.has(record.sessionId)) continue
          seen.add(record.sessionId)
          rows.push({
            id: record.sessionId,
            mode,
            modeText: TITLE_MODE[mode] ?? mode,
            title: typeof record.displayTitle === 'string' && record.displayTitle !== ''
              ? record.displayTitle
              : (typeof record.title === 'string' ? record.title : ''),
            running: record.running === true,
            updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
          })
        }
      }
      rows.sort((left, right) => right.updatedAt - left.updatedAt)
      return rows
    }

    /**
     * A readable message from anything thrown by retain/ready.
     * @param {*} reason - the rejection.
     * @returns {string} the text.
     */
    function errorTextOf(reason) {
      if (reason === null || reason === undefined) return 'unknown error'
      if (typeof reason === 'string') return reason
      if (typeof reason.message === 'string' && reason.message !== '') return reason.message
      return String(reason)
    }

    /**
     * The message behind a session face that failed to open, or ''.
     * @param {object|null} face - `binding.session.getSnapshot()`.
     * @returns {string} the error detail, or ''.
     */
    function openErrorOf(face) {
      if (face === null || face === undefined || typeof face !== 'object') return ''
      if (face.openState !== 'error') return ''
      return errorTextOf(face.openError)
    }

    /** The conversations a chat pane switches between (their locale keys already exist). */
    const CHAT_SLOTS = CHAT_SLOT_MODES.map(mode => ({ mode, labelKey: `mode.${mode}` }))

    /**
     * C4: how many rows of the conversation's own chapter get a one-shot
     * context-usage lookup when the session panel opens.
     */
    const SESSION_CONTEXT_LIMIT = 20
    /** C4: the most context reads in flight at once. */
    const SESSION_CONTEXT_CONCURRENCY = 3

    /**
     * One empty value per slot, keyed by mode. The slot's session pick and its
     * draft share this shape, so switching to a mode never drops another one's
     * value.
     * @returns {Record<string, string>} every chat slot mapped to ''.
     */
    function emptySlotValues() {
      return Object.fromEntries(CHAT_SLOTS.map(item => [item.mode, '']))
    }

    /**
     * The shared empty slot values: one module-level object instead of a fresh
     * copy per render. It is only ever read; writes spread it into a new record.
     */
    const EMPTY_SLOT_VALUES = emptySlotValues()

    /**
     * The chapters a chat pane may switch to (P3 W3): the chapter PDFs the two
     * panes already have open, one entry per chapter.
     *
     * The workspace hands in `openChapterOptions` output, but this stays a pure
     * normaliser: invalid rows are skipped, a duplicated chapter keeps its first
     * title, a missing title falls back to the chapter code (or to `base`'s
     * title when the row is the chapter around the tabs), and the current
     * chapter is never dropped — a switch accepted before the layout lists it
     * must stay selectable. An empty list with a valid current chapter answers
     * that one chapter.
     * @param {Array<{ bookId?: string, code?: string, title?: string }>} openChapters - the pane's open chapters.
     * @param {{ bookId?: string, code?: string, title?: string } | null} current - the chapter the chat is on.
     * @param {{ bookId?: string, code?: string, title?: string } | null} base - the chapter around the tabs (title fallback only).
     * @returns {Array<{ bookId: string, code: string, title: string }>} the options, current chapter always included when valid.
     */
    function chatChapterOptions(openChapters, current, base) {
      const around = base !== null && typeof base === 'object' ? base : {}
      const baseBookId = typeof around.bookId === 'string' ? around.bookId : ''
      const baseCode = typeof around.code === 'string' ? around.code : ''
      const baseTitle = typeof around.title === 'string' ? around.title : ''
      const options = []
      const seen = new Set()
      /** Add one valid, not-yet-listed chapter. */
      const add = item => {
        if (item === null || typeof item !== 'object') return
        const bookId = typeof item.bookId === 'string' ? item.bookId : ''
        const code = typeof item.code === 'string' ? item.code : ''
        if (bookId === '' || code === '') return
        const key = `${bookId}|${code}`
        if (seen.has(key)) return
        seen.add(key)
        const ownTitle = typeof item.title === 'string' && item.title !== '' ? item.title : ''
        const sameAsBase = bookId === baseBookId && code === baseCode
        options.push({
          bookId,
          code,
          title: ownTitle !== '' ? ownTitle : (sameAsBase && baseTitle !== '' ? baseTitle : code),
        })
      }
      const listed = Array.isArray(openChapters) ? openChapters : []
      for (const item of listed) add(item)
      // The current chapter is never dropped from the select.
      add(current)
      return options
    }

    /**
     * The chapter a chat falls back to when the one it is on left the panes
     * (P3 W3): the chapter around the tabs when it is still open, otherwise the
     * first open one, otherwise null. Titles follow the same rule as
     * `chatChapterOptions`.
     * @param {Array<{ bookId?: string, code?: string, title?: string }>} openChapters - the pane's open chapters.
     * @param {{ bookId?: string, code?: string, title?: string } | null} base - the chapter around the tabs.
     * @returns {{ bookId: string, code: string, title: string } | null} the fallback chapter, or null.
     */
    function chatChapterFallback(openChapters, base) {
      const around = base !== null && typeof base === 'object' ? base : {}
      const baseBookId = typeof around.bookId === 'string' ? around.bookId : ''
      const baseCode = typeof around.code === 'string' ? around.code : ''
      const baseTitle = typeof around.title === 'string' ? around.title : ''
      const listed = Array.isArray(openChapters) ? openChapters : []
      let first = null
      let preferred = null
      for (const item of listed) {
        if (item === null || typeof item !== 'object') continue
        if (typeof item.bookId !== 'string' || item.bookId === '') continue
        if (typeof item.code !== 'string' || item.code === '') continue
        if (first === null) first = item
        if (item.bookId === baseBookId && item.code === baseCode) {
          preferred = item
          break
        }
      }
      const chosen = preferred ?? first
      if (chosen === null) return null
      const chosenBookId = chosen.bookId ?? ''
      const chosenCode = chosen.code ?? ''
      const ownTitle = typeof chosen.title === 'string' && chosen.title !== '' ? chosen.title : ''
      const sameAsBase = chosenBookId === baseBookId && chosenCode === baseCode
      return {
        bookId: chosenBookId,
        code: chosenCode,
        title: ownTitle !== '' ? ownTitle : (sameAsBase && baseTitle !== '' ? baseTitle : chosenCode),
      }
    }

    /**
     * The real chapter number for FLUX's blue index block.
     *
     * Chapter codes are the host's own stable keys (c18, c05, ...). Show the
     * digits they already carry; never invent a chapter ordinal for an
     * unnumbered key.
     * @param {unknown} code - the chapter code.
     * @returns {string} the last digit run, or an em dash for an unnumbered key.
     */
    function chatChapterNumber(code) {
      const match = /(\d+)(?!.*\d)/u.exec(typeof code === 'string' ? code : '')
      return match === null ? '—' : match[1]
    }

    /** The target that always exists: this chapter's own PDF. */
    const CHAPTER_TARGET = { kind: 'reader', name: '' }

    /**
     * This chapter's own PDF as a chat target.
     * @param {string} [bookId] - the chapter's book id.
     * @param {string} [code] - the chapter code.
     * @returns {{ bookId: string, code: string, kind: string, name: string }} the target.
     */
    function chapterTarget(bookId, code) {
      return {
        bookId: typeof bookId === 'string' ? bookId : '',
        code: typeof code === 'string' ? code : '',
        kind: CHAPTER_TARGET.kind,
        name: CHAPTER_TARGET.name,
      }
    }

    /**
     * The identity of one chat target.
     *
     * A target belongs to a chapter (P3 spec §4.1), so the owning `bookId` and
     * `code` are part of the key; switching chapters changes the target, not
     * the conversation. A produced PDF (`note`) and a produced HTML (`html`,
     * S4) are named by their file; the chapter PDF and its translation are not.
     * Missing fields read as '' so the helper stays a pure function that a unit
     * test can call with a bare shape.
     * @param {{ bookId?: string, code?: string, kind: string, name?: string }} target - the target.
     * @returns {string} `bookId|code|kind|name` ('' for garbage).
     */
    function chatTargetKey(target) {
      if (target === null || typeof target !== 'object') return ''
      const bookId = typeof target.bookId === 'string' ? target.bookId : ''
      const code = typeof target.code === 'string' ? target.code : ''
      const kind = typeof target.kind === 'string' ? target.kind : ''
      const named = kind === 'note' || kind === 'html'
      const name = named && typeof target.name === 'string' ? target.name : ''
      return `${bookId}|${code}|${kind}|${name}`
    }

    /**
     * The products a chat can refer to in one chapter, the chapter PDF first.
     *
     * The source is the chapter layout the two panes draw from: `reader` and
     * `translated` describe the chapter itself, `note` names one produced PDF
     * and `html` (S4) one produced screen page. The chapter's products are
     * added from the Host listing too, so a product can be the target without
     * first being opened as a tab; a listed HTML is an `html` target, any other
     * listed file keeps the legacy `note` kind. Dupes (the same document open in
     * both panes, or open and listed) collapse; HTML and PDF of one stem are one
     * product too, so a chapter cannot show two same-named chips — the first
     * occurrence wins, and tabs come before the listing. A tab that is not a
     * product (`blank`, `chat`) is not a target. The chapter PDF is always
     * present, even while no pane shows it, so the default never disappears;
     * choosing a target only changes what the questions refer to. Every target
     * carries the chapter it belongs to (`bookId`/`code`), so a later chapter
     * switch only swaps the target, never the conversation.
     * @param {object|null} chapter - the chapter layout.
     * @param {Array<{ name: string, kind?: string }>} [products] - the chapter's produced files.
     * @param {string} [bookId] - the chapter's book id.
     * @param {string} [code] - the chapter code.
     * @returns {Array<{ bookId: string, code: string, kind: string, name: string }>} the targets, chapter PDF first.
     */
    function chatTargetsOf(chapter, products, bookId, code) {
      const targets = [chapterTarget(bookId, code)]
      const owner = targets[0].bookId
      const chapterCode = targets[0].code
      const seen = new Set([chatTargetKey(targets[0])])
      // S4: one stem is one product, whether the pane holds its PDF tab or the
      // listing offers its HTML. The tab seen first names the target.
      const seenStems = new Set()
      const remember = target => {
        const key = chatTargetKey(target)
        if (seen.has(key)) return
        if (target.kind === 'note' || target.kind === 'html') {
          const stem = target.name.replace(/\.[^.]+$/u, '')
          // A dot-only name has no stem to fold; keep it as the pre-S4 code
          // did instead of dropping a tab the layout still draws.
          if (stem !== '') {
            if (seenStems.has(stem)) return
            seenStems.add(stem)
          }
        }
        seen.add(key)
        targets.push(target)
      }
      const panes = chapter !== null && typeof chapter === 'object' && Array.isArray(chapter.panes) ? chapter.panes : []
      for (const pane of panes) {
        if (pane === null || typeof pane !== 'object') continue
        const tabs = Array.isArray(pane.tabs) ? pane.tabs : []
        for (const tab of tabs) {
          if (tab === null || typeof tab !== 'object') continue
          if (tab.kind === 'translated') {
            remember({ bookId: owner, code: chapterCode, kind: 'translated', name: '' })
            continue
          }
          if ((tab.kind === 'note' || tab.kind === 'html') && typeof tab.name === 'string' && tab.name !== '') {
            remember({ bookId: owner, code: chapterCode, kind: tab.kind, name: tab.name })
          }
        }
      }
      // All of the chapter's products, not only the ones open in a pane.
      const produced = Array.isArray(products) ? products : []
      for (const item of produced) {
        if (item === null || typeof item !== 'object') continue
        if (typeof item.name !== 'string' || item.name === '') continue
        remember({ bookId: owner, code: chapterCode, kind: item.kind === 'html' ? 'html' : 'note', name: item.name })
      }
      return targets
    }

    /** How many chapter products the composer's menu lists. */
    const ARTIFACT_MENU_LIMIT = 20

    /**
     * The chapter products the composer's right-click menu offers, one row per
     * product stem.
     *
     * The attachment is an address, so the row only needs the stem: the same
     * stem is one bubble whatever formats the folder holds (`a.html` next to
     * `a.pdf` is one product, `.html` first), and a chapter with a long list
     * still opens a readable menu instead of a wall of rows. Names sort by file
     * name so the order does not depend on the listing.
     * @param {Array<{ name?: string }>} [products] - the chapter's produced files.
     * @returns {Array<{ stem: string, name: string }>} the rows, at most {@link ARTIFACT_MENU_LIMIT}.
     */
    function chatArtifactRows(products) {
      const list = Array.isArray(products) ? products : []
      const named = []
      for (const item of list) {
        if (item === null || typeof item !== 'object') continue
        if (typeof item.name !== 'string' || item.name === '') continue
        const stem = item.name.replace(/\.[^.]+$/u, '')
        if (stem === '') continue
        named.push({ stem, name: item.name })
      }
      named.sort((left, right) => left.name.localeCompare(right.name))
      const seen = new Set()
      const rows = []
      for (const row of named) {
        if (seen.has(row.stem)) continue
        seen.add(row.stem)
        rows.push(row)
        if (rows.length >= ARTIFACT_MENU_LIMIT) break
      }
      return rows
    }

    /**
     * The product an `artifact` attachment names: its HTML screen page first,
     * its PDF second, nothing when the chapter no longer has that product. A
     * Markdown-only listing names the screen page the Host renders from it, the
     * same way `chatProducts` and the target chip do — the file already exists,
     * only its screen copy is made on demand.
     * @param {Array<{ name?: string, kind?: string }> | null} products - the chapter's produced files.
     * @param {unknown} stem - the product's file name without its extension.
     * @returns {{ name: string, kind: string } | null} the product to open.
     */
    function artifactProductOf(products, stem) {
      const wanted = typeof stem === 'string' ? stem.trim() : ''
      if (wanted === '') return null
      const list = Array.isArray(products) ? products : []
      let markdown = null
      let pdf = null
      for (const item of list) {
        if (item === null || typeof item !== 'object') continue
        if (typeof item.name !== 'string' || item.name === '') continue
        if (item.name.replace(/\.[^.]+$/u, '') !== wanted) continue
        if (item.kind === 'html' || /\.html$/iu.test(item.name)) return { name: item.name, kind: 'html' }
        // A Markdown source is the screen page too (the Host renders it on the
        // first `artifact-html` request), and it outranks a PDF of the same
        // stem exactly as the target chip's `chatProducts` does.
        if (/\.(?:md|markdown)$/iu.test(item.name)) {
          if (markdown === null) markdown = { name: `${wanted}.html`, kind: 'html' }
          continue
        }
        if (pdf === null) pdf = { name: item.name, kind: 'note' }
      }
      return markdown ?? pdf
    }

    /**
     * What a right click on the composer belongs to.
     *
     * The host's own text menu is the only way to copy, paste and select all in
     * the box, and losing it to this menu would trade a working control for an
     * extra one. So this menu only claims the click an empty box has nothing to
     * offer for; every other case returns false and the host menu opens as
     * before: Shift is the explicit "host menu please" key at any time, a box
     * that holds text keeps it (paste, select all), and a selection keeps it
     * (copy). Claiming the click means `preventDefault` + `stopPropagation`
     * here, so the caller only has to open what it is told.
     * @param {{ shiftKey?: boolean, clientX?: number, clientY?: number, preventDefault?: Function, stopPropagation?: Function }} event - the DOM context-menu event.
     * @param {{ draft?: unknown, selectionStart?: unknown, selectionEnd?: unknown }} composer - the box's text and its selection.
     * @param {Function} [open] - called with `{ x, y }` when this menu owns the click.
     * @returns {boolean} true when this menu opened (the host menu was preempted).
     */
    function composerContextMenu(event, composer, open) {
      if (event === null || typeof event !== 'object') return false
      const state = composer !== null && typeof composer === 'object' ? composer : {}
      const text = typeof state.draft === 'string' ? state.draft : ''
      const start = Number(state.selectionStart)
      const end = Number(state.selectionEnd)
      const selected = Number.isFinite(start) && Number.isFinite(end) && start !== end
      if (event.shiftKey === true || text !== '' || selected) return false
      if (typeof event.preventDefault === 'function') event.preventDefault()
      if (typeof event.stopPropagation === 'function') event.stopPropagation()
      if (typeof open === 'function') open({ x: event.clientX, y: event.clientY })
      return true
    }

    /**
     * The chapter sessions one slot may show. The slot is `chatSlotOf`'s
     * mapping, not the raw record mode: the old 会话 (general) conversation
     * now lives in 答疑, and a legacy extract/guide record falls back to that
     * same default slot instead of vanishing from the chat.
     * @param {Array<object>} options - `chapterSessionOptions` rows.
     * @param {string} mode - the slot mode (one of {@link CHAT_SLOTS}).
     * @returns {Array<object>} the rows of that slot.
     */
    function sessionsForSlot(options, mode) {
      if (!Array.isArray(options) || typeof mode !== 'string' || mode === '') return []
      return options.filter(row => row !== null && typeof row === 'object' && chatSlotOf(row.mode) === mode)
    }

    /**
     * The label one target option shows: the chapter itself, its translation,
     * or a produced product's name without its extension (`.pdf` for a note,
     * `.html` for the screen page, S4).
     * @param {{ kind: string, name: string }} target - the target.
     * @returns {string} the visible label.
     */
    function chatTargetLabel(target) {
      if (target.kind === 'translated') return format('translatedLabel')
      if (target.kind === 'note') return target.name.replace(/\.pdf$/iu, '')
      if (target.kind === 'html') return target.name.replace(/\.html$/iu, '')
      return format('chatTargetChapter')
    }

    /**
     * The prompt text a chat target sends.
     *
     * The chapter PDF adds no line: the chapter's session already carries the
     * chapter context, and repeating it every turn is noise. A produced PDF,
     * its HTML screen page (S4) or the translation is a different document on
     * screen, so the user's text gets one leading line naming it. Empty text is
     * never sent.
     * @param {string} text - what the user typed.
     * @param {{ kind: string, name: string }} target - the selected target.
     * @returns {string} the text to send, or '' when there is nothing to send.
     */
    function chatPromptText(text, target) {
      const body = typeof text === 'string' ? text : ''
      if (body.trim() === '') return ''
      if (target === null || typeof target !== 'object') return body
      if (target.kind !== 'note' && target.kind !== 'translated' && target.kind !== 'html') return body
      return `${format('chatTargetPrompt', { target: chatTargetLabel(target) })}\n\n${body}`
    }

    /* ---------------------------------- answer-format reminder (module) -- */
    // The 「收入笔记」 row is gated on a card (`cardRow`), and that card only
    // exists when the model writes a `pdfdesk-card` fence. The instruction
    // lives in the session's **system prompt**, which is frozen the moment the
    // conversation is created: `create.js` builds the seed and
    // `questions/inject.js` pushes `qaContract` into it once. The fence
    // paragraph joined `qaContract` later, so every conversation created before
    // that change keeps the old contract forever — no fence, no card, both rows
    // hidden on every reopen, and no self-heal. The seed cannot be rewritten,
    // no history is touched, and the Host takes no part, so this turn's prompt
    // is the one channel the pane still owns. A new session already carries the
    // requirement; the extra line there is redundant but harmless, which is why
    // nothing below tries to learn a session's age.
    //
    // FENCE_REMINDER is the single switch: false sends the prompt exactly as
    // before.

    /** Whether a Q&A prompt carries the hidden card-fence reminder. */
    const FENCE_REMINDER = true

    /**
     * The reminder's delimiters: a sibling of the attachment block's markers,
     * so a sent user message is stripped by one rule per block and neither
     * block can swallow the other's JSON.
     */
    const FENCE_REMINDER_START = '〔回答格式〕'

    const FENCE_REMINDER_END = '〔/回答格式〕'

    /**
     * What the reminder says: the format an older, frozen seed lacks.
     * Prompt text, not UI copy, so it is a constant rather than a locale key —
     * the fence's JSON shape is protocol and reads the same in both
     * dictionaries.
     *
     * 2026-12-13 late: the body moved to the 「教科书式」 version — write as a
     * continuation of the book's notes, one chain of reasons, every sentence
     * self-contained, no lists/dashes/self-test — so a conversation created
     * before that change needs these rules too; its seed is frozen and this
     * prompt is still the only channel.
     */
    const FENCE_REMINDER_TEXT = '本轮起答疑按新版写法：像给这本书的笔记续写一段，除开头固定句外用「我们」，纯文字为主（开头固定句用「你」）、式子用 $…$；第一段必须只写一句「你问的是……」，这一句单独成段，段后必须真正空一行，再直接给答案；只写一条链、每句话自足，禁用「这一步 / 这样一来 / 白给的 / 本质上 / 说白了」和「你卡的是 / 念头只有一个」这类话；只答被问的点，不预告下一步（核、商域、分支都不提）；若问题覆盖全章或要求笼统概括（如贯穿全章的例子、整章主线），正文按语义分成 2–4 段，段间空一行；只问一个点的仍只写一段；答题不要列表、不要破折号，最多加粗一个术语；不留口子、不要自测。用书面动词（必然存在、包含、收集、由……唯一确定），不用「躲不掉 / 定死 / 收起来」。此前「三段 / 500 字」作废。写法不设模板：开头固定只写「你问的是……」，正文从第二段起再换起句、衔接、句长、公式排布和可选加粗，开头固定句、答案、公式、结论、结构、字数上限和围栏都不变，正例只学语感不照抄句式。不确定时先自己查书；查不到或问题有歧义（哪一步、哪个定理、哪个符号、OCR 看不清），不猜、不答，直接在正文列 2–4 个具体编号选项（每项写清指哪一步、哪页、哪个式子或哪种理解），请读者选一个或补充；这一轮只确认问题：不回答任何一项、不输出 pdfdesk-card 围栏、不调用 concept_mark、不写文件——确认轮是唯一允许编号列表的地方，而且确认轮也必须先用一句「你问的是……」复述你目前的理解。读者选定后的下一轮再按完整写法作答并输出围栏。正式作答时末尾输出三行 pdfdesk-card 围栏（单行 JSON）。'

    /**
     * The per-turn contract for “这一章在讲什么 / 为什么研究” answers.
     *
     * It is used in place of the ordinary short-answer reminder for this one
     * turn: old session seeds are frozen, and the ordinary contract's single
     * chain and short per-type budget cannot express a chapter overview. The
     * fixed lead, plain voice and final card fence still apply.
     * @type {string}
     */
    const CHAPTER_OVERVIEW_HINT = [
      '本轮按「章节问题概括」回答，优先于前面的一般答疑写法与档位限制（单链、只答被问的一点、A–H 字数、举例、快答/精读字数）：本轮不受它们约束；开头固定句、平实口吻和末尾的 pdfdesk-card 围栏照旧。',
      '读者问的是这一章（或这一节）大概在讲什么、主要问题是什么、为什么值得研究；不是要你复述某一条定理，也不是要备考长文。',
      '第一段仍只写一句「你问的是……」，复述读者实际问的这句话（如「你问的是：这一章大概在讲什么，为什么值得研究。」）；不要把本章的技术问题改写成「你问的是」。',
      '第二段另起，用一句或几句写明「这一章的主要问题是：……」。这是整章的问题，要能覆盖这一章的主要部分，不能缩成只有某一节才成立的技术问题；读者明确问某一节时按那一节回答。',
      '接着说明：前置知识已经能走到哪一步，为什么还不够；这一章在什么对象上、用什么办法把问题推进。比的是读者已会的知识和本章的新问题，不是历史上谁先做过。不要解释积分、导数这类已经学过的常识，也不要用未解释的本章术语（如「主项」）；必须用时先用白话说明。不要写成定理清单或挤成一串公式。',
      '可以点出本章习题所要求的能力，用来说明作者希望学完能做什么，但语气随文意走，不要每次都用同一句收尾。不是每章都在「更进一步」，打基础或建立语言的章也要说清它为哪类问题准备工具。',
      '先查本章目录、章首、关键定义定理和本章习题再答，不要凭章名猜，也不要通读别的章。长度适中，一口气能读完；不要压成术语串，也不要展开成复习长文。',
      '正式回答末尾仍按 qaContract 输出 pdfdesk-card 围栏（三行、单行 JSON）；address 拿不准写空字符串。',
    ].join('\n')

    /**
     * The per-turn surface-style whitelist. Every hint changes only how one
     * answer is phrased — never the answer, its formulas, structure, length or
     * fence. They are a closed list so a test can prove the random pick never
     * adds anything beyond wording to the turn prompt.
     * @type {readonly string[]}
     */
    const QA_STYLE_HINTS = Object.freeze([
      '本轮正文换个起句形式（开头固定只写「你问的是……」）：不照搬正例的连接词，可以直接陈述结论，也可以从要证的式子起句。',
      '本轮换一套句子长短和衔接词的走法：理由仍只一条链，每句话仍要自足。',
      '本轮调整行内与独立成行的公式排布：独立式子仍单独一行；没有式子就略过这一条。',
      '本轮可以不加粗术语（要加也最多一个），把重音交给句子本身。',
    ])

    /** The guard that travels with every random surface-style hint. */
    const QA_STYLE_HINT_PREFIX = '只换写法（答案、公式、结论、结构、字数上限与围栏都不变）：'

    /**
     * Pick one surface-style hint. `rng` is injectable so tests never depend on
     * a true random draw; an omitted, invalid or out-of-range rng still
     * resolves to a member of {@link QA_STYLE_HINTS}.
     * @param {unknown} [rng] - optional `() => number` in the Math.random range.
     * @returns {string} one whitelisted hint.
     */
    function qaStyleHint(rng) {
      const draw = typeof rng === 'function' ? Number(rng()) : Math.random()
      const safe = Number.isFinite(draw) ? draw : 0
      const index = Math.min(QA_STYLE_HINTS.length - 1, Math.max(0, Math.floor(safe * QA_STYLE_HINTS.length)))
      return QA_STYLE_HINTS[index]
    }

    /**
     * Put the hidden reminder ahead of one turn's prompt.
     *
     * Only the qa slot needs it (the answer card is a qa block), and it goes in
     * front of what the reader typed — the attachment block keeps its own place
     * behind it, and the reader's words stay last. At most once per turn: a
     * body that already carries the block comes back unchanged.
     * @param {unknown} text - the prompt body ({@link promptWithAttachments}'s result).
     * @param {unknown} slot - the active chat slot.
     * @param {{ rng?: Function, vary?: boolean, overview?: boolean }} [options] -
     *   `vary:false` keeps the fixed-structure longform outline turn free of
     *   the random style hint; `overview:true` swaps in the chapter-overview
     *   contract for this turn; `rng` injects the hint draw (tests only).
     * @returns {string} the prompt to send.
     */
    function promptWithFenceReminder(text, slot, options) {
      const body = typeof text === 'string' ? text : ''
      if (FENCE_REMINDER !== true || slot !== QA_SLOT || body.trim() === '') return body
      if (body.includes(FENCE_REMINDER_START)) return body
      const settings = options !== null && typeof options === 'object' ? options : {}
      if (settings.overview === true) {
        return `${FENCE_REMINDER_START}\n${CHAPTER_OVERVIEW_HINT}\n${FENCE_REMINDER_END}\n\n${body}`
      }
      const salt = settings.vary === false
        ? ''
        : `\n${QA_STYLE_HINT_PREFIX}${qaStyleHint(settings.rng)}`
      return `${FENCE_REMINDER_START}\n${FENCE_REMINDER_TEXT}${salt}\n${FENCE_REMINDER_END}\n\n${body}`
    }

    /**
     * Send a page-bearing attachment to the workspace's page jump when the
     * caller supplies one, otherwise keep the shared chapter page fallback.
     *
     * The split workspace remembers a page per tab and wakes the visible pane
     * through `openChatPage → jumpPane`; writing only the shared chapter page
     * leaves that pane where it was. `onOpenPage` is that workspace jump — it
     * receives the conversation's chapter so a foreign-chapter chat still
     * lands on its own PDF. Without it the old `setChapterPage` writer stays.
     * @param {number} page - the attachment's PDF page (1-based).
     * @param {{ onOpenPage?: unknown, bookId?: unknown, code?: unknown, title?: unknown }} target - the workspace jump and the conversation's chapter.
     * @returns {'workspace' | 'state' | ''} which route took the page, or '' for no page.
     */
    function openAttachmentPage(page, target) {
      const wanted = Math.round(Number(page))
      if (!Number.isFinite(wanted) || wanted < 1) return ''
      const record = target !== null && typeof target === 'object' ? target : {}
      const bookId = typeof record.bookId === 'string' ? record.bookId : ''
      const code = typeof record.code === 'string' ? record.code : ''
      if (typeof record.onOpenPage === 'function') {
        record.onOpenPage(wanted, bookId, code, typeof record.title === 'string' ? record.title : '')
        return 'workspace'
      }
      setChapterPage(bookId, code, 'reader', wanted)
      return 'state'
    }

    /**
     * Remove the reminder from a sent user message, leaving only the reader's
     * own words. A truncated block is cut to its opener, like the attachment
     * block. Without this the reminder would paint as a bubble, and the
     * 拆解/检验 request would no longer match the text it is hidden by.
     * @param {unknown} value - the message text.
     * @returns {string} the visible text.
     */
    function stripFenceReminder(value) {
      let text = typeof value === 'string' ? value : ''
      for (;;) {
        const start = text.indexOf(FENCE_REMINDER_START)
        if (start < 0) break
        const end = text.indexOf(FENCE_REMINDER_END, start)
        if (end < 0) {
          text = text.slice(0, start)
          break
        }
        text = `${text.slice(0, start)}${text.slice(end + FENCE_REMINDER_END.length)}`
      }
      return text.trim()
    }

    /**
     * The chat model chip's options: the follow entry first, then every model
     * of the read-only inventory as `provider|model`, labelled
     * `provider / model`. Pure, so the chip stays a plain projection of the
     * catalogue and a missing/partial inventory cannot throw.
     * @param {{ providers?: Array<object> } | null} catalog - the model inventory.
     * @returns {Array<{ value: string, label: string }>} the options (`follow` alone when there is no catalogue).
     */
    function chatModelOptions(catalog) {
      const options = [{ value: 'follow', label: format('settingsAiFollow') }]
      if (catalog === null || catalog === undefined || typeof catalog !== 'object') return options
      const providers = Array.isArray(catalog.providers) ? catalog.providers : []
      for (const provider of providers) {
        if (provider === null || typeof provider !== 'object') continue
        const providerId = typeof provider.id === 'string' ? provider.id : ''
        if (providerId === '') continue
        const providerName = typeof provider.name === 'string' && provider.name !== '' ? provider.name : providerId
        const models = Array.isArray(provider.models) ? provider.models : []
        for (const model of models) {
          if (model === null || typeof model !== 'object') continue
          const modelId = typeof model.id === 'string' ? model.id : ''
          if (modelId === '') continue
          const modelName = typeof model.name === 'string' && model.name !== '' ? model.name : modelId
          options.push({ value: `${providerId}|${modelId}`, label: `${providerName} / ${modelName}` })
        }
      }
      return options
    }

    /**
     * The model menu's rows: every chip option tagged with whether it is the
     * current one. Pure, so the "check mark on the chosen row" rule is testable
     * without opening the portal.
     * @param {Array<{ value: string, label: string }>} options - {@link chatModelOptions}.
     * @param {string} current - the chip's value (`follow` or `provider|model`).
     * @returns {Array<{ value: string, label: string, selected: boolean }>} the rows.
     */
    function chatModelMenuRows(options, current) {
      const rows = Array.isArray(options) ? options : []
      const value = typeof current === 'string' ? current : ''
      return rows.map(option => ({
        value: option.value,
        label: option.label,
        selected: option.value === value,
      }))
    }

    /** The smallest message region a drag may leave on screen. */
    const CHAT_LOG_MIN_HEIGHT = 80
    /** The room the composer/gap keeps below the message region. */
    const CHAT_LOG_MIN_COMPOSER = 140

    /**
     * Clamp one dragged message-region height (boss 2026-12-11 08:2x).
     *
     * The drag is ephemeral: it only changes a local state while the pointer is
     * down and is never stored, so a pane that shrinks later keeps its old
     * height until the next drag clamps again. A non-finite wanted height (or a
     * zero-size container during the first paint) falls back to the maximum.
     * @param {number} containerHeight - the chat pane's height.
     * @param {number} wanted - the height the pointer asked for, in px.
     * @param {number} [reserve] - bottom composer room already included in
     *   `containerHeight`; defaults to the legacy `CHAT_LOG_MIN_COMPOSER`.
     * @returns {number} the clamped, integer height in px.
     */
    function chatLogBounds(containerHeight, wanted, reserve = CHAT_LOG_MIN_COMPOSER) {
      const container = Number(containerHeight)
      const bottom = Number.isFinite(Number(reserve)) && Number(reserve) >= 0
        ? Number(reserve) : CHAT_LOG_MIN_COMPOSER
      const max = Number.isFinite(container) && container > 0
        ? Math.max(CHAT_LOG_MIN_HEIGHT, Math.round(container - bottom))
        : CHAT_LOG_MIN_HEIGHT
      const number = Number(wanted)
      const target = Number.isFinite(number) ? number : max
      return Math.max(CHAT_LOG_MIN_HEIGHT, Math.min(max, Math.round(target)))
    }

    /**
     * The height a pointer move asks for. The region's bottom hairline is the
     * handle: dragging it down grows the messages, dragging it up shrinks them.
     * Pure, so the direction is pinned by a test instead of by geometry.
     * @param {number} startHeight - the region height when the drag began.
     * @param {number} startY - the pointer's clientY when the drag began.
     * @param {number} currentY - the pointer's clientY now.
     * @returns {number} the wanted height (still to be clamped by {@link chatLogBounds}).
     */
    function chatLogDragHeight(startHeight, startY, currentY) {
      const base = Number(startHeight)
      const from = Number(startY)
      const to = Number(currentY)
      if (!Number.isFinite(base) || !Number.isFinite(from) || !Number.isFinite(to)) return base
      return base + (to - from)
    }

    /* ------------------------------------------------------------- styles -- */
    // Inline only, with the same token names the rest of the pane chrome uses:
    // no new palette, no new stylesheet rules.
    const BOX_STYLE = {
      // The session panel is `position:absolute; inset:0`, so the pane itself
      // must be the positioning context instead of the split container.
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      flex: '1 1 auto',
      width: '100%',
      height: '100%',
      minHeight: 0,
      overflow: 'hidden',
      boxSizing: 'border-box',
      gap: '8px',
      // boss 2026-12-12: the pane's top padding moved into the header band;
      // the band owns the 93px line (see CHAT_BAND_STYLE) so it must start at 0.
      padding: '0 12px 8px',
      fontSize: '13px',
      color: 'var(--pdf-text)',
      background: 'var(--pdf-surface)',
    }
    const HEAD_STYLE = { display: 'flex', flexDirection: 'column', gap: '4px', flex: '0 0 auto' }
    // boss 2026-12-12: the chat header ends on the same 93px line as the PDF
    // toolbar (4 + 40 + 4 + 40 + 4 + 1) and the white-paper rail. The pane is a
    // flex column with an 8px gap, so the negative bottom margin spends that
    // very gap: the band's bottom edge *is* the message region's top hairline.
    // minHeight (not height) keeps two wrapped rows visible in a narrow pane
    // instead of clipping them; at the normal split widths both rows fit.
    const CHAT_BAND_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      flex: '0 0 auto',
      boxSizing: 'border-box',
      minHeight: '93px',
      padding: '8px 0 4px',
      marginBottom: '-8px',
    }
    const TITLE_STYLE = { fontSize: '15px', fontWeight: 600, lineHeight: 1.4 }
    const BAR_STYLE = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minWidth: 0 }
    const LIST_STYLE = {
      listStyle: 'none',
      margin: 0,
      padding: 0,
      flex: '1 1 auto',
      minHeight: 0,
      overflowY: 'auto',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
    }
    // Chat-style rows: a role marker next to a bubble. The user row is
    // mirrored (avatar on the right) and every bubble caps at 78% of the pane,
    // so a long answer still wraps inside a narrow split pane.
    const MESSAGE_ROW_STYLE = {
      display: 'flex',
      alignItems: 'flex-start',
      gap: '8px',
      width: '100%',
    }
    const MESSAGE_ROW_USER_STYLE = { ...MESSAGE_ROW_STYLE, flexDirection: 'row-reverse' }
    // boss 2026-12-13: both roles are 39px with the same 8px corner. The user
    // marker shows the signed-in account's picture when the Host can read it;
    // without one it is a neutral tile with 「我」 (the localized user label's
    // first letter). The assistant marker is always a neutral tile with the
    // read slot's initial (答 / 习 / 问): the anime-style PNGs stay under
    // vendor/ as an opt-in skin, never the default.
    const AVATAR_STYLE = {
      width: '39px',
      height: '39px',
      borderRadius: '8px',
      flex: '0 0 auto',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxSizing: 'border-box',
      fontSize: '15px',
      fontWeight: 600,
      lineHeight: 1,
      userSelect: 'none',
    }
    // The marker must stay visible even where `.md-root`'s `--pdf-*` tokens do
    // not reach (a host modal, a portalled overlay): an unresolved token makes
    // the whole declaration invalid, which is exactly "the avatar disappeared".
    // Every token therefore carries a `--dsw-*` fallback, and the tile's own
    // wash/edge are derived from the text colour so it reads in both themes.
    const AVATAR_INK = 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))'
    const AVATAR_ASSISTANT_STYLE = {
      ...AVATAR_STYLE,
      background: `color-mix(in srgb, ${AVATAR_INK} 14%, var(--pdf-bg, var(--dsw-alias-bg-base)))`,
      border: `1px solid color-mix(in srgb, ${AVATAR_INK} 30%, transparent)`,
      color: 'var(--pdf-text, var(--dsw-alias-label-primary))',
    }
    const AVATAR_USER_STYLE = {
      ...AVATAR_STYLE,
      background: AVATAR_INK,
      color: 'var(--pdf-bg, var(--dsw-alias-bg-base))',
    }
    const AVATAR_USER_IMAGE_STYLE = {
      ...AVATAR_STYLE,
      display: 'block',
      objectFit: 'cover',
      background: AVATAR_INK,
    }
    // The assistant face is a picture again (boss 2026-12-13 supplied a per-role
    // set: 答疑 asks, 习题 writes). A picture that fails to load falls back to
    // the neutral initial tile below, so a missing vendor file never leaves a
    // hole where the avatar should be.
    const AVATAR_ASSISTANT_IMAGE_STYLE = {
      ...AVATAR_STYLE,
      display: 'block',
      objectFit: 'cover',
      background: 'var(--pdf-surface, var(--dsw-alias-bg-layer-2))',
      border: `1px solid color-mix(in srgb, ${AVATAR_INK} 30%, transparent)`,
    }
    // The neutral assistant tile names the slot being read. Plain characters,
    // so no new locale key: 答 (答疑), 习 (习题), 问 (the legacy 会话 / guide
    // slots and anything unknown). A missing mode reads as 答疑.
    const CHAT_AVATAR_INITIALS = Object.freeze({ qa: '答', exercise: '习', general: '问' })
    // boss 2026-12-11 11:3x: the per-mode vendor faces. Kept as the opt-in
    // skin table (`chatAvatarSrc`) so a future skin can switch back to a
    // picture without rebuilding the rule; the default marker above never
    // renders these paths.
    // N7b: 会话(general) merged into 答疑 — the merged slot keeps the old 会话
    // picture, so a legacy general record and a qa session share one face.
    const CHAT_AVATAR_SOURCES = {
      general: '/pdfdesk/vendor/chat/general.png',
      qa: '/pdfdesk/vendor/chat/qa.png',
      exercise: '/pdfdesk/vendor/chat/exercise.png',
    }
    // The picture every slot used before the per-mode faces; kept as the
    // fallback for the legacy guide/extract slots and any unknown mode.
    const ASSISTANT_AVATAR_SRC = '/pdfdesk/vendor/chat/assistant.png'

    /**
     * The letter on the neutral assistant tile.
     * @param {string} [mode] - one of `ALL_MODES`, or nothing.
     * @returns {string} 答 / 习 / 问.
     */
    function chatAvatarInitial(mode) {
      const key = typeof mode === 'string' && mode !== '' ? mode : CHAT_DEFAULT_SLOT
      return Object.hasOwn(CHAT_AVATAR_INITIALS, key) ? CHAT_AVATAR_INITIALS[key] : CHAT_AVATAR_INITIALS.general
    }

    /**
     * The opt-in skin's assistant picture for one chat mode.
     *
     * The default marker does not render this: it shows the neutral initial
     * from {@link chatAvatarInitial}. The table is kept intact so a later skin
     * can restore a picture per slot without rebuilding the mapping. A
     * missing/blank mode reads as the pane's default slot (答疑, `qa`); 答疑 and
     * the legacy 会话 share one picture (N7b merged the two modes), and a mode
     * without its own picture keeps the old assistant picture.
     * @param {string} [mode] - one of `ALL_MODES`, or nothing.
     * @returns {string} the vendored picture path.
     */
    function chatAvatarSrc(mode) {
      const key = typeof mode === 'string' && mode !== '' ? mode : CHAT_DEFAULT_SLOT
      if (key === 'general' || key === 'qa' || key === 'exercise') return CHAT_AVATAR_SOURCES[key]
      return ASSISTANT_AVATAR_SRC
    }

    const BUBBLE_STYLE = {
      maxWidth: '78%',
      minWidth: 0,
      boxSizing: 'border-box',
      padding: '8px',
      border: '1px solid var(--pdf-border)',
      borderRadius: '10px',
      background: 'var(--pdf-surface)',
      fontSize: '13px',
      lineHeight: 1.65,
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
    }
    const BUBBLE_USER_STYLE = {
      ...BUBBLE_STYLE,
      // The host's light theme points every layer alias at #FFFFFF, so a user
      // bubble filled with --pdf-bg-sub is invisible against the page. Carry the
      // second surface itself: 6% of the text colour over the page (≈5.5% darker
      // in light, a visible lift in dark) instead of a layer token.
      background: 'color-mix(in srgb, var(--pdf-text) 6%, transparent)',
      borderColor: 'transparent',
    }
    // A sent message with quoted attachments is a narrow column: the quote
    // line above, the reader's own bubble below. The column owns the old 78%
    // cap so the quote cannot run wider than the bubble it belongs to.
    const MESSAGE_ATTACHMENT_COLUMN_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-end',
      gap: '4px',
      maxWidth: '78%',
      minWidth: 0,
    }
    const MUTED_STYLE = { color: 'var(--pdf-text-sub)', fontSize: '12px' }
    // The chosen conversation's title in the switcher row: one line, cut with an
    // ellipsis before it can push the button out of a narrow pane.
    const SESSION_TITLE_STYLE = {
      ...MUTED_STYLE,
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    }
    const ERROR_STYLE = { color: 'var(--pdf-danger)', fontSize: '12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }
    const COMPOSER_STYLE = { display: 'flex', flexDirection: 'column', gap: '8px', flex: '0 0 auto', marginTop: 'auto' }
    const INPUT_STYLE = { minHeight: '56px', resize: 'vertical', font: 'inherit', boxSizing: 'border-box' }
    // boss 2026-12-11 08:2x: the message list is one region bounded by two
    // hairlines. Only the lower one is a handle; it stays 1px visually but the
    // invisible 8px band straddles the border so the pointer can find it.
    // boss 2026-12-11 09:2x: the two hairlines were touching the first and the
    // last bubble; the region now keeps 10px of breathing room inside both
    // borders, while the list itself still owns the scrolling.
    const LOG_STYLE = {
      position: 'relative',
      display: 'flex',
      flexDirection: 'column',
      flex: '1 1 auto',
      minHeight: 0,
      boxSizing: 'border-box',
      borderTop: '1px solid var(--pdf-border)',
      borderBottom: '1px solid var(--pdf-border)',
      padding: '10px 2px',
    }
    const LOG_RESIZE_STYLE = {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: '0px',
      height: '8px',
      zIndex: 1,
      cursor: 'row-resize',
      touchAction: 'none',
    }
    // The composer's bottom line: the status bar on the left, the create/stop
    // verbs on the right. Both halves wrap instead of overflowing a narrow pane.
    const BOTTOM_BAR_STYLE = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', minWidth: 0 }
    const BOTTOM_STATUS_STYLE = { flex: '1 1 220px', minWidth: 0 }
    const BOTTOM_ACTIONS_STYLE = { display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }

    // boss 2026-12-12 22:1x: the prefix gate is one card in the middle of the
    // message area, not another bubble. 1px border, one 12px radius and the
    // existing 4/8/12/24 spacing only; the card is the only centered element in
    // the pane, so the eye lands on the one action that opens the chapter.
    const PREFIX_CTA_ROW_STYLE = {
      display: 'flex',
      justifyContent: 'center',
      width: '100%',
      boxSizing: 'border-box',
      listStyle: 'none',
    }
    const PREFIX_CTA_CENTER_STYLE = { ...PREFIX_CTA_ROW_STYLE, margin: 'auto' }
    const PREFIX_CTA_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: '8px',
      maxWidth: '400px',
      boxSizing: 'border-box',
      padding: '24px',
      border: '1px solid var(--pdf-border)',
      borderRadius: '12px',
      background: 'var(--pdf-surface)',
      textAlign: 'center',
    }
    const PREFIX_CTA_TITLE_STYLE = { fontSize: '16px', fontWeight: 600, lineHeight: 1.4 }
    const PREFIX_CTA_HINT_STYLE = { margin: 0, fontSize: '13px', lineHeight: 1.65, color: 'var(--pdf-text)' }
    const PREFIX_CTA_COST_STYLE = { ...MUTED_STYLE, margin: 0, lineHeight: 1.5 }

    // 13px inline icons for the composer chips. `annotIcon` strokes with
    // currentColor, so the chip's token decides the colour.
    const MODEL_ICON = 'M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2M7 7h10v10H7zM10 10h4v4h-4z'
    const FOLDER_ICON = 'M3 7h6l2 2h10v10H3z'
    const PLUS_ICON = 'M12 5v14M5 12h14'

    /**
     * One role marker, 39px with an 8px corner for both roles.
     *
     * The user marker is the account picture when `avatarUrl` is set; a failed
     * load calls `onAvatarError` so the pane drops that URL and this marker
     * falls back to the neutral 「我」 tile. Without an account (or without a
     * picture) the tile is the first letter of the localized user label. The
     * assistant marker is the slot's initial from {@link chatAvatarInitial};
     * the vendored pictures are an opt-in skin and are not rendered here.
     * Both roles keep only an `aria-hidden`/`title` pair.
     * @param {{ role: string, mode?: string, avatarUrl?: string, onAvatarError?: (url: string) => void }} props - `user` or `assistant`, the assistant slot, and the user's account picture.
     * @returns {import('react').ReactElement} the tile or picture.
     */
    function ChatAvatar(props) {
      const user = props.role === 'user'
      const title = user ? format('chatRoleUser') : format('chatRoleAssistant')
      const picture = user && typeof props.avatarUrl === 'string' ? props.avatarUrl.trim() : ''
      // One broken source per marker; switching slots (or retrying the account
      // picture) starts from a clean slate because the string no longer matches.
      const [brokenSource, setBrokenSource] = useState('')
      if (picture !== '') {
        return h('img', {
          'aria-hidden': 'true',
          title,
          src: picture,
          alt: '',
          draggable: 'false',
          // Platform avatars are hotlink-protected; the account UI loads them
          // with no referrer too.
          referrerPolicy: 'no-referrer',
          onError: () => {
            if (typeof props.onAvatarError === 'function') props.onAvatarError(picture)
          },
          style: AVATAR_USER_IMAGE_STYLE,
        })
      }
      const face = user ? '' : chatAvatarSrc(props.mode)
      if (face !== '' && brokenSource !== face) {
        return h('img', {
          'aria-hidden': 'true',
          title,
          src: face,
          alt: '',
          draggable: 'false',
          onError: () => { setBrokenSource(face) },
          style: AVATAR_ASSISTANT_IMAGE_STYLE,
        })
      }
      const label = user
        ? (String(format('chatRoleUser')).trim().slice(0, 1) || '我')
        : chatAvatarInitial(props.mode)
      return h('span', {
        'aria-hidden': 'true',
        title,
        style: user ? AVATAR_USER_STYLE : AVATAR_ASSISTANT_STYLE,
      }, label)
    }

    /**
     * One bubble's text: Markdown and maths for a settled message, plain text
     * while the answer is still streaming.
     *
     * Re-parsing the whole run on every text delta would be wasted work (and
     * would flicker half-typed Markdown), so a streaming row stays pre-wrapped
     * text; the final durable message, which replaces it, is the one rendered
     * rich. The KaTeX result is memoised per message.
     *
     * N3: the `pdfdesk-card` fence is a protocol block, never visible content.
     * Both paths render the stripped text, and a live row's unclosed fence is
     * cut at its opener, so a half-written JSON never paints.
     * @param {{ text?: string, streaming?: boolean, katex?: object|null, products?: Array<{ name: string }>, onOpenFile?: Function, onOpenPage?: Function, openLabel?: string }} props - one message's body.
     * @returns {import('react').ReactElement} the body.
     */
    function ChatMessageBody(props) {
      const text = typeof props.text === 'string' ? props.text : ''
      const rich = props.streaming !== true
      const visible = useMemo(() => stripCardFence(text), [text])
      const nodes = useMemo(() => (rich
        ? chatMessageNodes(visible, {
          katex: props.katex,
          products: props.products,
          onOpenFile: props.onOpenFile,
          onOpenPage: props.onOpenPage,
          openLabel: props.openLabel,
        })
        : []), [rich, visible, props.katex, props.products, props.onOpenFile, props.onOpenPage, props.openLabel])
      if (!rich) {
        return h('div', { className: 'md-flux-copy md-flux-streaming-text' }, visible)
      }
      return h('div', {
        className: 'md-flux-copy',
      }, nodes)
    }

    /**
     * One FLUX message row. The assistant is a ledger entry, not a
     * bubble: a numbered rail plus the real message text. The user message is
     * the one filled block (brand blue, top-right cut). A streaming row keeps a
     * trailing elapsed-seconds note so the stopwatch survives the first chunk;
     * `children` is only for local cues (prefix / guard / pending), whose real
     * copy and controls still render without a rail.
     *
     * FLUX has no assistant shells and no avatars. The row is a ledger entry:
     * a numbered rail and the real message text. A user message is the one
     * filled block (brand blue, top-right cut). `code` is supplied only for
     * real history; local guard / prefix cues stay outside the numbering.
     * @param {{ role: string, mode?: string, text?: string, streaming?: boolean, seconds?: number, katex?: object|null, products?: Array<{ name: string }>, onOpenFile?: Function, onOpenPage?: Function, openLabel?: string, attachments?: Array<object>, onOpenAttachment?: Function, children?: any, code?: string, answer?: boolean, delay?: string }} props - the row; `code` is the real message ordinal, `answer` marks a settled row with a real product/card, and `delay` is its entrance offset.
     * @returns {import('react').ReactElement} the row.
     */
    function ChatBubble(props) {
      const user = props.role === 'user'
      const streaming = props.streaming === true
      // A streaming row only carries an elapsed note when its turn's start is
      // known. A remount that cannot adopt the running turn (another window
      // started it, or the page reloaded) shows no stopwatch at all: a false
      // 「0 秒」 would look like the answer just began.
      const seconds = typeof props.seconds === 'number' && Number.isFinite(props.seconds)
        ? Math.max(0, Math.floor(props.seconds))
        : null
      const elapsed = seconds === null ? '' : format('chatGeneratingElapsed', { seconds })
      // A live row that has no text yet shows only the stopwatch. Keep the
      // same bubble type as the pending row it replaces; a muted inline note
      // is for the time that follows real body text, not for this empty state.
      const emptyStreaming = streaming && (typeof props.text !== 'string' || props.text.trim() === '')
      const attachments = attachmentsOf(props.attachments)
      const quote = user && attachments.length > 0
        ? h(MessageAttachmentQuote, { attachments, onOpen: props.onOpenAttachment })
        : null
      const code = typeof props.code === 'string' ? props.code : ''
      const answer = !user && !streaming && props.answer === true
      const classes = ['md-flux-msg', user ? 'is-user' : 'is-assistant', 'is-entering']
      if (code === '') classes.push('is-cue')
      if (answer) classes.push('is-answer')
      if (streaming) classes.push('is-streaming')
      const bubble = h('div', {
        className: 'md-flux-bubble',
      },
        answer ? h('span', { className: 'md-flux-done', 'aria-hidden': 'true' }, '✓') : null,
        props.children === undefined
          ? h(ChatMessageBody, {
            text: props.text,
            streaming: props.streaming,
            katex: props.katex,
            products: props.products,
            onOpenFile: props.onOpenFile,
            onOpenPage: props.onOpenPage,
            openLabel: props.openLabel,
          })
          : props.children,
        streaming && seconds !== null
          ? h('span', { style: emptyStreaming ? undefined : MUTED_STYLE },
            `${typeof props.text === 'string' && props.text.trim() !== '' ? ' ' : ''}${elapsed}`)
          : null)
      const body = h('div', { className: 'md-flux-body' },
        quote === null
          ? bubble
          : h('div', { className: 'md-flux-user-stack' }, quote, bubble))
      const rail = code === ''
        ? null
        : h('div', { className: 'md-flux-rail' },
          h('span', { className: 'md-flux-code' }, code),
          h('span', { className: 'md-flux-rail-line', 'aria-hidden': 'true' }))
      return h('div', {
        className: classes.join(' '),
        style: { '--flux-delay': typeof props.delay === 'string' && props.delay !== '' ? props.delay : '0ms' },
      },
        user ? null : rail,
        body,
        user ? rail : null)
    }

    /**
     * The assistant state a send starts from: how many answer rows are already
     * in the window and which one is last. It is captured right before
     * `prompt()`, so only rows beyond this baseline can replace the stopwatch
     * row of the new send.
     * @param {{ messages?: Array<object>, streaming?: boolean, lastTurnEndSeq?: number, lastTurnEndKind?: string }} view - the event window before sending.
     * @returns {{ count: number, key: string, streaming: boolean, turnEndSeq: number }} the baseline.
     */
    function chatPendingBaseline(view) {
      const messages = view !== null && typeof view === 'object' && Array.isArray(view.messages) ? view.messages : []
      const assistants = messages.filter(message => message !== null && typeof message === 'object'
        && message.role === 'assistant')
      return {
        count: assistants.length,
        key: assistants.length === 0 ? '' : String(assistants[assistants.length - 1].key ?? ''),
        streaming: view !== null && typeof view === 'object' && view.streaming === true,
        turnEndSeq: view !== null && typeof view === 'object' && typeof view.lastTurnEndSeq === 'number' ? view.lastTurnEndSeq : 0,
      }
    }

    /**
     * Whether the answer to a send has started, so the temporary stopwatch row
     * gives way to the real stream. The user's own message does not count: only
     * a new assistant row or a live stream after the send baseline does.
     * @param {{ messages?: Array<object>, streaming?: boolean }} view - the current window.
     * @param {{ count?: number, key?: string, streaming?: boolean }} baseline - `chatPendingBaseline` before sending.
     * @returns {boolean} true when the first answer arrived.
     */
    function chatPendingReplaced(view, baseline) {
      const messages = view !== null && typeof view === 'object' && Array.isArray(view.messages) ? view.messages : []
      const base = baseline !== null && typeof baseline === 'object' ? baseline : {}
      const count = typeof base.count === 'number' && Number.isFinite(base.count) ? base.count : 0
      const key = typeof base.key === 'string' ? base.key : ''
      const wasStreaming = base.streaming === true
      if (view !== null && typeof view === 'object' && view.streaming === true && wasStreaming !== true) return true
      const assistants = messages.filter(message => message !== null && typeof message === 'object'
        && message.role === 'assistant')
      if (assistants.length > count) return true
      if (key === '') return false
      const last = assistants.length === 0 ? '' : assistants[assistants.length - 1].key
      return last !== key
    }

    /**
     * Whether the window already paints a streaming assistant row.
     *
     * The pending stopwatch is only the stand-in for the moment before that
     * row exists. When a send starts while a live row is already present the
     * replacement test alone says "not replaced" (the live row is older than
     * the send), so both rows painted the same copy with two different styles
     * (2026-12-16, user screenshot). One live row is already the status: hide
     * the temporary one.
     * @param {{ messages?: Array<object> } | null} view - the current window.
     * @returns {boolean} true when at least one assistant row is streaming.
     */
    function chatHasLiveAssistant(view) {
      const messages = view !== null && typeof view === 'object' && Array.isArray(view.messages) ? view.messages : []
      return messages.some(message => message !== null && typeof message === 'object'
        && message.role === 'assistant' && message.streaming === true)
    }

    /**
     * Choose the one visible assistant row for the in-flight turn.
     *
     * A turn can pass through many transient shapes: the local pending row,
     * an empty live attempt, a text live attempt, a tool-only attempt, and
     * finally a durable `msg:<seq>` answer. They are one answer to the reader,
     * so the component renders at most one fresh assistant row and lets it
     * keep a single stable key across those shapes. The final durable message
     * wins over live candidates; while no fresh row has text yet the caller
     * keeps its pending placeholder on screen. `hiddenKeys` are the fresh live
     * attempts folded into that one row, not historical messages.
     * @param {{ messages?: Array<object> } | null} view - the current message window.
     * @param {{ count?: unknown } | null} baseline - assistant count before the send.
     * @returns {{ primaryKey: string, finalReady: boolean, hiddenKeys: Set<string>, pendingIndex: number }} the turn plan.
     */
    function chatTurnRowPlan(view, baseline) {
      const messages = view !== null && typeof view === 'object' && Array.isArray(view.messages) ? view.messages : []
      const base = baseline !== null && typeof baseline === 'object' ? baseline : {}
      const count = typeof base.count === 'number' && Number.isFinite(base.count)
        ? Math.max(0, Math.trunc(base.count))
        : 0
      const assistants = []
      for (let index = 0; index < messages.length; index += 1) {
        const message = messages[index]
        if (message !== null && typeof message === 'object' && message.role === 'assistant') {
          assistants.push({ index, message })
        }
      }
      const fresh = assistants.slice(count)
      let primary = null
      for (const entry of fresh) {
        if (entry.message.streaming === true) continue
        if (typeof entry.message.text === 'string' && entry.message.text.trim() !== '') primary = entry
      }
      if (primary === null) {
        for (const entry of fresh) {
          if (entry.message.streaming !== true) continue
          if (typeof entry.message.text === 'string' && entry.message.text.trim() !== '') primary = entry
        }
      }
      const primaryKey = primary === null ? '' : String(primary.message.key)
      const hiddenKeys = new Set()
      for (const entry of fresh) {
        if (primary === null || String(entry.message.key) !== primaryKey) hiddenKeys.add(String(entry.message.key))
      }
      return {
        primaryKey,
        finalReady: primary !== null && primary.message.streaming !== true,
        hiddenKeys,
        pendingIndex: primary !== null ? primary.index : (fresh.length > 0 ? fresh[0].index : messages.length),
      }
    }

    /**
     * Whole seconds a send has been waiting for its first answer.
     * @param {number} since - `Date.now()` captured at the send.
     * @param {number} now - `Date.now()` to measure with.
     * @returns {number} a floored, never-negative count.
     */
    function chatPendingSeconds(since, now) {
      if (typeof since !== 'number' || !Number.isFinite(since)) return 0
      if (typeof now !== 'number' || !Number.isFinite(now)) return 0
      return Math.max(0, Math.floor((now - since) / 1000))
    }

    /**
     * boss 2026-12-11 11:5x: the temporary assistant row that closes the message
     * list while the first answer is on its way. It belongs to this render only
     * — never a session event, never history, never storage — and the first
     * stream/message of the send replaces it. `children` (not `text`) keeps the
     * elapsed note plain: Markdown would reflow the `{seconds} 秒` copy.
     * @param {{ seconds?: number, mode?: string }} props - elapsed whole seconds and the chat slot.
     * @returns {import('react').ReactElement} the pending row.
     */
    function ChatPendingBubble(props) {
      const seconds = typeof props.seconds === 'number' && Number.isFinite(props.seconds)
        ? Math.max(0, Math.floor(props.seconds))
        : 0
      return h('li', {
        key: typeof props.rowKey === 'string' && props.rowKey !== '' ? props.rowKey : undefined,
        className: 'md-flux-entry',
        'data-pending': 'true',
        'data-role': 'assistant',
      },
        h(ChatBubble, {
          role: 'assistant',
          mode: props.mode,
          code: typeof props.code === 'string' ? props.code : '',
          delay: '0ms',
        },
          h('span', { className: 'md-flux-typing' },
            h('span', { className: 'md-flux-typing-dot', 'aria-hidden': 'true' }),
            h('span', { className: 'md-flux-typing-dot', 'aria-hidden': 'true' }),
            h('span', { className: 'md-flux-typing-dot', 'aria-hidden': 'true' }),
            h('span', { className: 'md-flux-typing-label' }, format('chatGeneratingElapsed', { seconds })))))
    }

    /* ------------------------------------------------ concepts (B8) -- */
    // boss 2026-12-13: the「懂了吗」row moved from the host conversation into
    // this chat. It sits on the answer column — the 39px assistant marker plus
    // the row's 8px gap — so its chips line up with the bubble's left edge,
    // exactly like the card and income rows under it. The row's own styles are
    // theme.js' `.md-concept-*` set; this only places it.
    const CONCEPT_ROW_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-start',
      gap: '6px',
      maxWidth: '100%',
      boxSizing: 'border-box',
    }

    /* ------------------------------------------------ income (N3) -- */
    // The 「收入笔记」 row under one settled answer. It is the only path from the
    // chat into the chapter notebook, and every phase is local: the only durable
    // record is the notebook on disk. Hidden unless the chapter has notes and
    // the message carries a usable card (an older answer has none).
    const INCOME_ROW_STYLE = {
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'flex-start',
      gap: '6px',
      maxWidth: '100%',
      boxSizing: 'border-box',
    }
    const INCOME_ASK_STYLE = { ...MUTED_STYLE, lineHeight: 1.5, overflowWrap: 'anywhere' }
    const INCOME_ACTIONS_STYLE = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }
    // N7b: the icon is a small card sheet; the button keeps the 13px icon and
    // 4px label gap of the composer chips. No new colour or size register.
    const ANSWER_CARD_ICON = 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5'
    const ANSWER_CARD_WRAP_STYLE = { display: 'inline-flex', alignItems: 'center' }
    const ANSWER_CARD_BUTTON_STYLE = { display: 'inline-flex', alignItems: 'center', gap: '4px' }
    // The manual target picker a no-address failure opens in place. The select
    // is the composer's own `.md-settings-input`, so it keeps the hairline and
    // 6px radius of every other form control; this only caps how much of the
    // row it may take, so the prompt and the button wrap on a narrow pane.
    const TARGET_ROW_STYLE = {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: '8px',
      maxWidth: '100%',
      boxSizing: 'border-box',
    }
    const TARGET_SELECT_STYLE = {
      flex: '0 1 240px',
      width: '240px',
      minWidth: '0',
      maxWidth: '100%',
      boxSizing: 'border-box',
    }
    const TARGET_ACTIONS_STYLE = {
      display: 'inline-flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: '8px',
      maxWidth: '100%',
      boxSizing: 'border-box',
    }

    /**
     * The income row of one answer.
     *
     * The click first re-reads the notebook (the Host is the authority): an
     * existing card at the address is a direct `add-block` insert, a missing one
     * shows the paid-turn question with the coarse token estimate. 「收入」 starts
     * one absorb task and polls it at 1 s until done/failed; 「暂不」 writes
     * nothing. A done/working row is disabled, an error row may retry.
     * @param {{ bookId: string, code: string, card: object, text?: string, notebook: object, onRefresh?: Function, onNoteWritten?: Function }} props - the answer's card and text, the chapter's notebook, and the two refreshes (this chat's probe, and the chapter's open note page).
     * @returns {import('react').ReactElement | null} the row, or null when it must not show.
     */
    function ChatIncome(props) {
      const card = props.card !== null && props.card !== undefined && typeof props.card === 'object' ? props.card : null
      const cardForSave = cardWithFigure(card, props.text) ?? card
      const qa = qaCardOf(cardForSave)
      const bookId = typeof props.bookId === 'string' ? props.bookId : ''
      const code = typeof props.code === 'string' ? props.code : ''
      const notebook = props.notebook !== null && props.notebook !== undefined && typeof props.notebook === 'object'
        ? props.notebook
        : null
      const [phase, setPhase] = useState('idle')
      const [tokens, setTokens] = useState(0)
      const [taskId, setTaskId] = useState('')
      const [error, setError] = useState('')
      const alive = useRef(true)

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const refresh = payload => {
        if (typeof props.onRefresh === 'function') props.onRefresh(payload)
      }

      // One absorb task, polled at 1 s. done/failed stops the loop; the timer
      // belongs to this effect and is cleared on unmount/chapter switch.
      useEffect(() => {
        if (taskId === '') return undefined
        let stopped = false
        let timer = null
        const finish = (ok, task) => {
          stopped = true
          if (!alive.current) return
          if (ok === true) {
            setPhase(incomePhaseAfter('working', 'ok', true))
            refresh()
            if (typeof props.onNoteWritten === 'function') props.onNoteWritten(bookId, code)
            return
          }
          setError(absorbErrorText(task))
          setPhase(incomePhaseAfter('working', 'fail', false))
        }
        const poll = () => {
          readAbsorbTask(taskId).then(task => {
            if (stopped || !alive.current) return
            const delay = nextAbsorbDelay(task)
            if (delay === 0) {
              finish(absorbTaskState(task) === 'done', task)
              return
            }
            timer = setTimeout(poll, delay)
          }).catch(reason => {
            if (stopped || !alive.current) return
            stopped = true
            setError(errorTextOf(reason))
            setPhase(incomePhaseAfter('working', 'fail', false))
          })
        }
        timer = setTimeout(poll, nextAbsorbDelay(null))
        return () => {
          stopped = true
          if (timer !== null) clearTimeout(timer)
        }
      }, [taskId])

      /** Re-read the notebook, then insert directly or ask about the paid turn. */
      const begin = async () => {
        if (qa === null || phase === 'working' || phase === 'done' || bookId === '' || code === '') return
        setError('')
        let current = null
        try {
          current = await fetchNotebook(bookId, code)
        } catch (reason) {
          if (alive.current) {
            setError(errorTextOf(reason))
            setPhase(incomePhaseAfter(phase, 'fail', false))
          }
          return
        }
        if (!alive.current) return
        refresh(current)
        if (cardHasAddress(current, qa.address)) {
          setPhase(incomePhaseAfter(phase, 'click', true))
          try {
            let stored = await addNotebookBlock(bookId, code, qa.address, qa.block)
            const figures = figureBlocksOf(cardForSave)
            if (figures.length > 0) {
              const withFigures = await addNotebookBlocks(bookId, code, qa.address, figures)
              if (withFigures !== null) stored = withFigures
            }
            if (!alive.current) return
            refresh(stored)
            if (typeof props.onNoteWritten === 'function') props.onNoteWritten(bookId, code)
            setPhase(incomePhaseAfter('working', 'ok', true))
          } catch (reason) {
            if (!alive.current) return
            setError(errorTextOf(reason))
            setPhase(incomePhaseAfter('working', 'fail', false))
          }
          return
        }
        setTokens(cardTokenEstimate(cardForSave, current))
        setPhase(incomePhaseAfter(phase, 'click', false))
      }

      /** The paid turn the reader confirmed. */
      const confirmYes = async () => {
        if (qa === null || phase !== 'asking') return
        setError('')
        setPhase(incomePhaseAfter(phase, 'yes', false))
        try {
          const started = await startAbsorbTask(bookId, code, cardForSave)
          if (!alive.current) return
          setTaskId(started.taskId)
        } catch (reason) {
          if (!alive.current) return
          setError(errorTextOf(reason))
          setPhase(incomePhaseAfter('working', 'fail', false))
        }
      }

      /** 「暂不」: no request at all. */
      const confirmNo = () => {
        setError('')
        setPhase(incomePhaseAfter(phase, 'no', false))
      }

      const state = incomeState({ notebook, hasCard: qa !== null, phase })
      if (state === 'hidden') return null
      const disabled = state === 'working' || state === 'done'
      const label = format(incomeLabelKey(state))
      const problem = state === 'error' && error !== ''
        ? h('span', { style: ERROR_STYLE, role: 'status' }, format('chatIncomeFailed', { message: error }))
        : null
      if (state === 'asking') {
        return h('div', { className: 'md-chat-income', 'data-income': state, style: INCOME_ROW_STYLE },
          h('div', { style: INCOME_ASK_STYLE }, format('chatIncomeAsk', { tokens })),
          h('div', { style: INCOME_ACTIONS_STYLE },
            h('button', {
              type: 'button',
              className: 'md-btn md-btn-small',
              onClick: () => { void confirmYes() },
            }, format('chatIncomeYes')),
            h('button', {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              onClick: confirmNo,
            }, format('chatIncomeNo'))))
      }
      return h('div', { className: 'md-chat-income', 'data-income': state, style: INCOME_ROW_STYLE },
        h('div', { style: INCOME_ACTIONS_STYLE },
          h('button', {
            type: 'button',
            className: 'md-btn md-btn-small md-btn-ghost',
            title: label,
            'aria-label': label,
            disabled,
            onClick: () => { void begin() },
          }, label),
          problem))
    }

    /**
     * The compact card entry under one answer (N7b, B5).
     *
     * The address comes from the answer's card fence when it has one, and
     * otherwise from the 拆解/检验 turn that produced the answer: no page-number
     * guessing, and an answer with neither source shows nothing. A fence answer
     * stays the zero-token path (the Host validates it locally); the turn
     * address makes 「生成卡片」 the Host's one short model call. 「加载卡片」
     * inserts the generated card's writable block (a `qa` or a
     * `guide-derivation` block) through the same `add-block` route the income
     * row uses, and only when the chapter notebook already contains that
     * address. It never creates a notebook and never starts the paid absorb
     * task.
     *
     * An empty fence address is not hidden any more: when the card still has a
     * qa block the row reads 「识别条目并生成」, the Host resolves the printed
     * item from the card's own position, and the address it returns is kept in
     * `resolvedAddress` so load/loaded work from then on.
     *
     * When that call still finds no item (`no-address`), the row asks the
     * reader to pick an existing chapter notebook card from a select — the
     * same "target, then confirm" shape the illustration workbench uses. The
     * chosen address and this answer's writable block go straight to the
     * existing `add-block` route; there is no second model turn and no
     * free-text guessing. A failed insert keeps the choice and shows the
     * Host's sentence in place.
     * @param {{ conversationId?: string, messageKey?: string, text?: string, card?: object|null, turnAddress?: string, notebook?: object|null, bookId?: string, code?: string, onRefresh?: Function, onNoteWritten?: Function, onOpenCard?: Function }} props - the answer's key/text/card, the address of the turn that asked, the chapter and its notebook, the two refreshes (this chat's probe, and the chapter's open note page), and the note card jump.
     * @returns {import('react').ReactElement | null} the row, or null when there is no address.
     */
    function ChatAnswerCard(props) {
      const sourceCard = props.card !== null && props.card !== undefined && typeof props.card === 'object'
        ? props.card
        : null
      const sourceQa = qaCardOf(sourceCard) ?? qaBlockOf(sourceCard)
      const propsAddress = cardAddressOf({
        qaAddress: sourceQa === null ? '' : sourceQa.address,
        turnAddress: props.turnAddress,
      })
      const text = typeof props.text === 'string' ? props.text : ''
      const bookId = typeof props.bookId === 'string' ? props.bookId : ''
      const code = typeof props.code === 'string' ? props.code : ''
      // An address-less answer can already be stored either as a whole-answer
      // qa (an old locate write) or as the card's own qa block (a manual
      // insert). Both are durable content matches; an addressed card keeps the
      // original loaded path.
      const linked = propsAddress === ''
        ? (linkedAnswerBlock(props.notebook, text) ?? linkedAnswerCardBlock(props.notebook, sourceCard))
        : null
      const memoryKey = answerCardKey(props.conversationId, props.messageKey)
      const remembered = readAnswerCardMemory(memoryKey)
      const rememberedCard = remembered !== null && remembered.card !== null
        && typeof remembered.card === 'object' ? remembered.card : null
      const [resolvedAddress, setResolvedAddress] = useState(
        cardAddressOf({ qaAddress: rememberedCard === null ? '' : rememberedCard.address }),
      )
      const [card, setCard] = useState(remembered === null ? null : remembered.card)
      const [loaded, setLoaded] = useState(remembered !== null && remembered.loaded === true)
      const [phase, setPhase] = useState('idle')
      const [error, setError] = useState('')
      // The manual target picker: opened only by a Host `no-address` failure.
      // `targetAddress` is the reader's explicit pick, never a default.
      const [picking, setPicking] = useState(false)
      const [targetAddress, setTargetAddress] = useState('')
      const [placing, setPlacing] = useState(false)
      // Where the manual insert put the answer (shown until the notebook probe
      // answers with the stored block).
      const [placed, setPlaced] = useState(null)
      const alive = useRef(true)
      const busy = useRef(false)
      // Reinsert deletes the old block and then runs the same identify call with
      // an empty address, even before React has committed the cleared state.
      const generateAddress = useRef(null)
      const address = resolvedAddress !== '' ? resolvedAddress : propsAddress

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const notebookReady = props.notebook !== null && props.notebook !== undefined
        && typeof props.notebook === 'object'
      const targets = answerCardTargets(notebookReady ? props.notebook : null)
      const chosenTarget = targets.find(target => target.address === targetAddress) ?? null
      const notebookHasAddress = cardHasAddress(props.notebook, address)
      // A refresh may remove the selected card while the picker is still open.
      // Drop the stale choice instead of letting the button insert into it.
      useEffect(() => {
        if (targetAddress === '' || !notebookReady) return
        if (targets.some(target => target.address === targetAddress)) return
        setTargetAddress('')
      }, [notebookReady, props.notebook, targetAddress])
      // The generated card owns the row once it exists. Before that, an
      // address-less row's only card is the fence itself: it is what proves a
      // qa block is there (the state machine never loads it, only offers the
      // Host identification).
      const stateCard = card === null && address === '' ? sourceCard : card
      const button = answerCardButton({
        address,
        card: stateCard,
        phase,
        loaded,
        notebook: props.notebook,
        notebookReady,
        notebookHasAddress,
        error,
      })
      const refresh = payload => {
        if (typeof props.onRefresh === 'function') props.onRefresh(payload)
      }

      /** Insert the generated card's writable block into the notebook that already has the address. */
      const load = async () => {
        const cardForWrite = cardWithFigure(card, text) ?? card
        const writeBlock = cardWriteBlockOf(cardForWrite)
        if (busy.current || writeBlock === null || address === '' || bookId === '' || code === '' || notebookHasAddress !== true) return
        busy.current = true
        setError('')
        setPhase(answerCardPhaseAfter(phase, 'load'))
        try {
          let stored = await addNotebookBlock(bookId, code, address, writeBlock.block)
          const figures = figureBlocksOf(cardForWrite)
          if (figures.length > 0) {
            const withFigures = await addNotebookBlocks(bookId, code, address, figures)
            if (withFigures !== null) stored = withFigures
          }
          markAnswerCardLoaded(memoryKey)
          if (!alive.current) return
          setLoaded(true)
          setPhase(answerCardPhaseAfter('loading', 'ok'))
          refresh(stored)
          // T-104: the notebook changed on disk, so the chapter's open note page
          // has to read the projection again — the chat's own probe is not the
          // page. Without this the row says 已加载 while the note still shows the
          // page it rendered before the write.
          if (typeof props.onNoteWritten === 'function') props.onNoteWritten(bookId, code)
        } catch (reason) {
          if (!alive.current) return
          setError(errorTextOf(reason))
          setPhase(answerCardPhaseAfter('loading', 'fail'))
        } finally {
          busy.current = false
        }
      }

      /**
       * Ask the Host for the card at this row's address. A fenced answer still
       * carries its fence (validated locally, zero tokens); an unfenced one is
       * the Host's one short model turn.
       */
      const generate = async () => {
        const requested = generateAddress.current === null ? address : generateAddress.current
        generateAddress.current = null
        if (busy.current || bookId === '' || code === '') return
        busy.current = true
        setError('')
        setPhase(answerCardPhaseAfter(phase, 'generate'))
        try {
          const result = await fetchAnswerCard(bookId, code, requested, text)
          const cardWithImage = cardWithFigure(result.card, text) ?? result.card
          rememberAnswerCard(memoryKey, cardWithImage, result.source)
          if (!alive.current) return
          if (typeof result.address === 'string' && result.address !== '') {
            setResolvedAddress(result.address)
          }
          setCard(cardWithImage)
          setPhase(answerCardPhaseAfter('working', 'ok'))
          setPicking(false)
          setTargetAddress('')
        } catch (reason) {
          // A short card call is never the chat's problem: log it, keep the row
          // in its retryable error state and let the next question go through.
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:answer-card] no card for ${requested}: ${errorTextOf(reason)}`)
          }
          if (!alive.current) return
          const failure = answerCardFailureCode(reason)
          setError(errorTextOf(reason))
          setPhase(answerCardPhaseAfter('working', 'fail'))
          // A no-address failure opens the manual picker: every target value
          // comes from the notebook itself, so no second model judgement runs.
          if (failure === 'no-address') {
            setError('')
            setTargetAddress('')
            setPicking(true)
          }
        } finally {
          busy.current = false
        }
      }

      /**
       * One confirm in the manual target picker: the chosen notebook address
       * and this answer's own writable block go straight to the existing
       * `add-block` route. No model turn and no inferred address.
       */
      const place = async () => {
        const cardForPlace = cardWithFigure(stateCard, text) ?? stateCard
        const block = answerCardBlockOf(cardForPlace)
        if (busy.current || placing || block === null || chosenTarget === null || bookId === '' || code === '') return
        busy.current = true
        setPlacing(true)
        setError('')
        try {
          let stored = await addNotebookBlock(bookId, code, chosenTarget.address, block)
          const figures = figureBlocksOf(cardForPlace)
          if (figures.length > 0) {
            const withFigures = await addNotebookBlocks(bookId, code, chosenTarget.address, figures)
            if (withFigures !== null) stored = withFigures
          }
          if (!alive.current) return
          setPlaced({ label: chosenTarget.label, address: chosenTarget.address })
          setPicking(false)
          setTargetAddress('')
          setPhase('idle')
          refresh(stored)
          if (typeof props.onNoteWritten === 'function') props.onNoteWritten(bookId, code)
        } catch (reason) {
          if (!alive.current) return
          setError(errorTextOf(reason))
        } finally {
          busy.current = false
          if (alive.current) setPlacing(false)
        }
      }

      /** Go to the note tab and scroll its existing `addr-<address>` anchor. */
      const jumpToCard = () => {
        if (linked === null) return
        if (typeof props.onOpenCard === 'function') props.onOpenCard(linked.address)
      }

      /**
       * 「重新插入」: physically remove this answer's stored qa block, then run
       * the identify call again. The row's linked state comes from the notebook,
       * so the fresh notebook from the Host is what removes it; a delete that
       * fails keeps the block and shows the Host message in the row's existing
       * error line.
       */
      const reinsert = async () => {
        if (busy.current || linked === null || bookId === '' || code === '') return
        const target = linked
        busy.current = true
        setError('')
        setPhase(answerCardPhaseAfter(phase, 'load'))
        try {
          const stored = await deleteNotebookBlock(bookId, code, target.address, target.blockId)
          if (!alive.current) return
          forgetAnswerCard(memoryKey)
          setResolvedAddress('')
          setCard(null)
          setLoaded(false)
          setPlaced(null)
          setPicking(false)
          setTargetAddress('')
          setPhase('idle')
          refresh(stored)
          if (typeof props.onNoteWritten === 'function') props.onNoteWritten(bookId, code)
          busy.current = false
          generateAddress.current = ''
          await generate()
        } catch (reason) {
          if (!alive.current) return
          setError(errorTextOf(reason))
          setPhase(answerCardPhaseAfter('loading', 'fail'))
        } finally {
          busy.current = false
          generateAddress.current = null
        }
      }

      /** One click: generate, load, or retry whichever half failed. */
      const act = () => {
        if (button.disabled) return
        if (button.state === 'error') {
          if (answerCardRetryAction({ card, notebookHasAddress }) === 'load') void load()
          else void generate()
          return
        }
        if (button.state === 'load') {
          void load()
          return
        }
        if (button.state === 'generate') void generate()
      }

      const problem = button !== null && button.state === 'error' && error !== ''
        ? h('span', { style: ERROR_STYLE, role: 'status' }, error)
        : null

      // The picker replaces the row's button after a no-address failure. Every
      // option is a real notebook address; the reader chooses one explicitly and
      // the write below goes straight to `add-block`.
      if (picking) {
        const noTargets = notebookReady && targets.length === 0
        const hint = !notebookReady
          ? '正在读取本章笔记…'
          : noTargets
            ? '本章笔记还没有可插入的条目；请先在笔记里生成卡片。'
            : chosenTarget === null
              ? '没识别到落点，请选择要放到哪个条目：'
              : '将把这张卡放到所选条目下面。'
        return h('div', {
          className: 'md-chat-answer-card',
          'data-card': 'choose-target',
          style: INCOME_ROW_STYLE,
        },
          h('div', { className: 'md-chat-answer-card-target', style: TARGET_ROW_STYLE },
            h('span', { style: INCOME_ASK_STYLE }, hint),
            h('div', { className: 'md-chat-answer-card-target-actions', style: TARGET_ACTIONS_STYLE },
              h('select', {
                className: 'md-settings-input',
                value: targetAddress,
                'aria-label': '目标条目',
                title: chosenTarget === null ? '选择要放入的笔记条目' : chosenTarget.label,
                style: TARGET_SELECT_STYLE,
                disabled: placing || !notebookReady || targets.length === 0,
                onChange: event => setTargetAddress(event.target.value),
              },
                h('option', { value: '' },
                  targets.length === 0 ? '没有可选的目标条目' : '选择目标条目…'),
                targets.map(target => h('option', { key: target.address, value: target.address }, target.label))),
              h(KitButton, {
                type: 'button',
                className: 'md-btn md-btn-small md-btn-ghost',
                style: ANSWER_CARD_BUTTON_STYLE,
                title: '把这个回答的卡片放到所选条目下面',
                'aria-label': '放到这里',
                disabled: placing || chosenTarget === null,
                onClick: () => { void place() },
              },
                annotIcon(ANSWER_CARD_ICON, 13),
                h('span', null, placing ? '放到中…' : '放到这里')))),
          problem)
      }

      // An address-less answer already stored (a whole-answer locate write or
      // the card's own block written to a manually picked target) offers the
      // note-card jump and a destructive reinsert. This is derived from the
      // notebook on every render, so a reload keeps it without persisted state.
      if (linked !== null) {
        const linking = phase === 'loading'
        return h('div', { className: 'md-chat-answer-card', 'data-card': 'linked', style: INCOME_ROW_STYLE },
          h('div', { style: INCOME_ACTIONS_STYLE },
            h('span', { title: '在笔记里打开这张卡片', style: ANSWER_CARD_WRAP_STYLE },
              h('button', {
                type: 'button',
                className: 'md-btn md-btn-small md-btn-ghost',
                style: ANSWER_CARD_BUTTON_STYLE,
                title: '在笔记里打开这张卡片',
                'aria-label': '跳转到该卡片',
                disabled: linking,
                onClick: jumpToCard,
              },
                annotIcon(ANSWER_CARD_ICON, 13),
                h('span', null, '跳转到该卡片'))),
            h('button', {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              title: '删除这张已插入的卡片块，再重新识别条目',
              'aria-label': '重新插入',
              disabled: linking,
              onClick: () => { void reinsert() },
            }, linking ? '重新插入中…' : '重新插入'),
            problem))
      }

      // A finished manual insert whose notebook probe has not answered yet: the
      // write already succeeded, so only the chosen item is shown.
      if (placed !== null) {
        return h('div', { className: 'md-chat-answer-card', 'data-card': 'placed', style: INCOME_ROW_STYLE },
          h('span', { style: INCOME_ASK_STYLE, role: 'status' }, `已收入 · 放到「${placed.label}」下面`))
      }
      if (button === null) return null

      return h('div', { className: 'md-chat-answer-card', 'data-card': button.state, style: INCOME_ROW_STYLE },
        h('div', { style: INCOME_ACTIONS_STYLE },
          h('span', { title: button.title, style: ANSWER_CARD_WRAP_STYLE },
            h('button', {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              style: ANSWER_CARD_BUTTON_STYLE,
              title: button.title,
              'aria-label': button.label,
              disabled: button.disabled,
              onClick: act,
            },
              annotIcon(ANSWER_CARD_ICON, 13),
              h('span', null, button.label))),
          problem))
    }

    /**
     * The compact 「加载习题」 entry under an exercise-page answer (N2b/N3, 2026-12-13).
     *
     * A 拆解/检验 turn started from an exercise page carries that page's product
     * stem (`link`), and this row is the one way to write it into the notebook:
     * one `exercise` block at the answered address, through the same `add-block`
     * route the card row uses. The note page then links its card to the page the
     * turn came from. A turn without a link keeps the row hidden — a guessed page
     * would be a wrong link — and an address that already stores this page's
     * block greys the row out instead of writing it twice.
     * @param {{ conversationId?: string, messageKey?: string, address?: string, link?: string, notebook?: object|null, bookId?: string, code?: string, onRefresh?: Function }} props - the answered turn's address and page, the chapter and its notebook.
     * @returns {import('react').ReactElement | null} the row, or null when the turn names no page.
     */
    function ChatAnswerExercise(props) {
      const address = typeof props.address === 'string' ? props.address : ''
      const link = typeof props.link === 'string' ? props.link : ''
      const bookId = typeof props.bookId === 'string' ? props.bookId : ''
      const code = typeof props.code === 'string' ? props.code : ''
      const block = exerciseBlockOf(address, link)
      const hasBlock = notebookHasExerciseLink(props.notebook, address, link)
      const [phase, setPhase] = useState('idle')
      const [error, setError] = useState('')
      const alive = useRef(true)
      const busy = useRef(false)

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const button = exerciseCardButton({ address, link, phase, hasBlock, error })
      if (button === null || block === null) return null

      /** Write one `exercise` block at the answered address and re-read the notebook. */
      const load = async () => {
        if (busy.current || hasBlock === true || bookId === '' || code === '') return
        busy.current = true
        setError('')
        setPhase('working')
        try {
          const stored = await addNotebookBlock(bookId, code, address, block)
          if (!alive.current) return
          setPhase('idle')
          if (typeof props.onRefresh === 'function') props.onRefresh(stored)
        } catch (reason) {
          // A failed write is the reader's problem only when they click again:
          // log it, keep the row retryable, never start a paid turn.
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:answer-exercise] no exercise block for ${address}: ${errorTextOf(reason)}`)
          }
          if (!alive.current) return
          setError(errorTextOf(reason))
          setPhase('error')
        } finally {
          busy.current = false
        }
      }

      const act = () => {
        if (button.disabled) return
        void load()
      }

      const problem = button.state === 'error' && error !== ''
        ? h('span', { style: ERROR_STYLE, role: 'status' }, error)
        : null
      return h('div', { className: 'md-chat-answer-card', 'data-exercise': button.state, style: INCOME_ROW_STYLE },
        h('div', { style: INCOME_ACTIONS_STYLE },
          h('span', { title: button.title, style: ANSWER_CARD_WRAP_STYLE },
            h('button', {
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              style: ANSWER_CARD_BUTTON_STYLE,
              title: button.title,
              'aria-label': button.label,
              disabled: button.disabled,
              onClick: act,
            },
              annotIcon(ANSWER_CARD_ICON, 13),
              h('span', null, button.label))),
          problem))
    }

    /**
     * The model chip (C2b, rebuilt 2026-12-11 08:1x, fixed 2026-12-11 09:2x).
     * A native <select> paints its popup with the OS palette, which turned
     * white-on-light in dark mode and washed the light one out; this chip opens
     * a self-drawn menu instead. The chat only lives in a split pane, whose
     * `.md-reader-area` has no `.md-reader` ancestor, so the menu is portalled
     * to <body> and pinned with `position: fixed` just above the chip: the
     * pane's `overflow:hidden` cannot clip it, and a narrow window cannot push
     * it off the top (its height is capped at the room above the chip). The
     * value still comes from the page (`pdfdesk:ai:session`); the chip only
     * reports it and forwards a new pick through `onPick`, never touching
     * storage.
     * @param {{ options: Array<{ value: string, label: string }>, value: string, modelReady: boolean, onPick: Function }} props - the rows, current value, readiness and the page's writer.
     * @returns {import('react').ReactElement} the chip and, while open, its menu.
     */
    function ChatModelChip(props) {
      const [open, setOpen] = useState(false)
      const [menuAt, setMenuAt] = useState(null)
      const chipRef = useRef(null)
      const options = Array.isArray(props.options) ? props.options : []
      const value = typeof props.value === 'string' ? props.value : 'follow'
      const modelReady = props.modelReady === true
      // An open menu is a one-shot surface: pointerdown outside, Escape, any
      // scroll and a window resize all put it away, and every listener is
      // removed with the same effect that added it.
      useEffect(() => {
        if (!open) return undefined
        const close = () => setOpen(false)
        const onPointerDown = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function') {
            if (target.closest('.md-chat-model-menu') !== null) return
            const chip = chipRef.current
            if (chip !== null && chip !== undefined && typeof chip.contains === 'function' && chip.contains(target)) return
          }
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
            && target.closest('.md-chat-model-menu') !== null) return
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
      // The menu is portalled to <body>, so its coordinates are measured
      // against the viewport. The first click stores a position and the second
      // render paints the portal; there is no reader ancestor to look for.
      const toggleMenu = () => {
        if (!modelReady) return
        if (open) {
          setOpen(false)
          return
        }
        const node = chipRef.current
        if (node === null || node === undefined || typeof node.getBoundingClientRect !== 'function') return
        const box = node.getBoundingClientRect()
        const menuWidth = 288
        // Open upwards: the menu's bottom edge sits 4px above the chip, so its
        // height never has to be known before it renders. Keep it 8px off the
        // left edge and its right edge inside the viewport, and cap its height
        // at the room above the chip so a short window scrolls the menu instead
        // of running it off the top.
        const maxLeft = window.innerWidth - menuWidth
        setMenuAt({
          bottom: Math.round(window.innerHeight - box.top + 4),
          left: Math.round(Math.max(8, Math.min(box.left, maxLeft))),
          maxHeight: Math.round(Math.max(120, box.top - 12)),
        })
        setOpen(true)
      }
      const current = modelReady ? options.find(option => option.value === value) ?? null : null
      const label = current === null ? `${format('chatModel')}…` : current.label
      const rows = chatModelMenuRows(options, value)
      const pick = option => {
        setOpen(false)
        if (typeof props.onPick === 'function') props.onPick(option.value)
      }
      // No reader lookup and no portal target from render time: once the chip
      // has been clicked, the menu paints on <body> with fixed coordinates.
      const menu = open && menuAt !== null
        ? createPortal(h('div', {
          className: 'md-pane-menu md-chat-model-menu md-flux-model-menu',
          role: 'listbox',
          'aria-label': format('chatModel'),
          style: {
            position: 'fixed',
            top: 'auto',
            bottom: menuAt.bottom,
            left: menuAt.left,
            right: 'auto',
            maxHeight: menuAt.maxHeight,
            overflowY: 'auto',
          },
        }, rows.map(row => h('button', {
          key: row.value,
          type: 'button',
          role: 'option',
          className: 'md-chat-model-option',
          'aria-selected': row.selected ? 'true' : 'false',
          onClick: () => pick(row),
        },
          h('span', { className: 'md-chat-model-check', 'aria-hidden': 'true' }, row.selected ? '✓' : ''),
          h('span', { style: { minWidth: 0, overflow: 'hidden', overflowWrap: 'anywhere' } }, row.label)))), document.body)
        : null
      return h('div', { className: 'md-chat-model-wrap' },
        h('button', {
          ref: chipRef,
          type: 'button',
          className: 'md-chat-chip md-chat-chip-select md-flux-chip',
          title: format('chatModel'),
          'aria-label': format('chatModel'),
          'aria-haspopup': 'listbox',
          'aria-expanded': open ? 'true' : 'false',
          disabled: !modelReady,
          onClick: toggleMenu,
        },
          annotIcon(MODEL_ICON, 13),
          h('span', { className: 'md-chat-chip-value' }, label)),
        menu)
    }

    /**
     * The chat tab. A workspace chapter change remounts the body: the retained
     * session and the per-chapter slot memories never leak into the next
     * workspace chapter. Switching the conversation's chapter inside one body
     * (P3 W3) keeps each chapter's own memory.
     * @param {{ bookId: string, code: string, title: string, bookTitle: string, products?: Array<{ name: string }>, sessionRecords?: Array<object>, onCreateChatSession?: Function, onCreateChatPrefix?: Function, aiCatalog?: object|null, sessionModel?: object|null, sessionModelPinned?: boolean, onChooseSessionModel?: Function, workspaceTarget?: object|null, workspaceLabel?: string, onChooseWorkspace?: Function, bookChapters?: Array<object>, onOpenChatChapter?: Function, onArtifactWritten?: Function, onNoteWritten?: Function, paneIndex?: number, onOpenAddress?: Function, onOpenPage?: Function }} props - the chapter.
     * @returns {import('react').ReactElement} the chat pane.
     */
    function ChatPane(props) {
      return h(ChatPaneBody, { key: `${props.bookId}|${props.code}`, ...props })
    }

    /**
     * The chat tab body: one target PDF, three conversation slots, the slot's
     * messages and a composer. Each slot keeps its own session, draft and
     * scroll, so switching between `会话` / `答疑` / `习题` loses nothing;
     * retaining is per session and released on unmount, slot switch or
     * session switch. A fresh chat starts on `答疑`.
     *
     * P3 W3: the conversation may switch to any chapter PDF the panes have
     * open. A switch changes only `bookId`/`code` (sessions, targets, prefix,
     * artifacts and the three slot memories are re-read for the new chapter);
     * the layout does not move. The chosen chapter is not persisted: a remount
     * starts on the workspace chapter unless 开始聊天 handed a request.
     * @param {{ bookId: string, code: string, title: string, bookTitle: string, products?: Array<{ name: string }>, sessionRecords: Array<object>, onCreateChatSession: Function, onCreateChatPrefix?: Function, openChapters: Array<object>, productsFor?: Function, loadArtifacts?: Function, chatRequest?: object|null, onChatRequest?: Function, aiCatalog?: object|null, sessionModel?: object|null, sessionModelPinned?: boolean, onChooseSessionModel?: Function, workspaceTarget?: object|null, workspaceLabel?: string, onChooseWorkspace?: Function, bookChapters: Array<object>, onOpenChatChapter?: Function, onArtifactWritten?: Function, onNoteWritten?: Function, paneIndex?: number, onOpenAddress?: Function, onOpenPage?: Function }} props - the chapter and the workspace's chapter surfaces; `paneIndex`/`onOpenAddress` are the workspace's one address jump, which a quote row uses to go back to the passage it names.
     * @returns {import('react').ReactElement} the chat pane.
     */
    function ChatPaneBody(props) {
      useT()
      const records = Array.isArray(props.sessionRecords) ? props.sessionRecords : []
      // The chapter around the tabs: where a fresh chat starts and the title
      // fallback for the switcher. The outer key remounts the body when this
      // chapter changes, so one mount sees one base chapter.
      const baseChapter = { bookId: props.bookId, code: props.code, title: props.title }
      // 2026-12-16: the focused page's chapter drives an open chat too, not
      // only the 开始聊天 hand-over. Empty when the focused tab is the chat
      // itself or no tab has a chapter.
      const focus = props.focusChapter !== null && props.focusChapter !== undefined
        && typeof props.focusChapter === 'object'
        && typeof props.focusChapter.bookId === 'string' && props.focusChapter.bookId !== ''
        && typeof props.focusChapter.code === 'string' && props.focusChapter.code !== ''
        ? props.focusChapter
        : null
      const focusKey = focus === null ? '' : `${focus.bookId}|${focus.code}`
      const focusNonce = focus !== null && typeof focus.focusNonce === 'number' && Number.isFinite(focus.focusNonce)
        ? focus.focusNonce : 0
      // P3 W3: the chapter the conversation is on. 开始聊天 may hand in the
      // chapter PDF the focused pane is reading; that is accepted here even
      // before the layout lists it. Without a request the chat starts on the
      // workspace chapter. Nothing is persisted: a remount starts over.
      const [chatChapter, setChatChapter] = useState(() => {
        const request = props.chatRequest
        if (request !== null && request !== undefined && typeof request === 'object'
          && typeof request.bookId === 'string' && request.bookId !== ''
          && typeof request.code === 'string' && request.code !== '') {
          return {
            bookId: request.bookId,
            code: request.code,
            title: typeof request.title === 'string' && request.title !== '' ? request.title : request.code,
          }
        }
        if (focus !== null) {
          return {
            bookId: focus.bookId,
            code: focus.code,
            title: typeof focus.title === 'string' && focus.title !== '' ? focus.title : focus.code,
          }
        }
        return baseChapter
      })
      const chatKey = `${chatChapter.bookId}|${chatChapter.code}`
      const focusNonceRef = useRef(focusNonce)
      const chapter = useChapterLayout(chatChapter.bookId, chatChapter.code)
      // A chapter switched to has its own produced PDF list; the workspace's
      // own list only describes the chapter around the tabs.
      const products = useMemo(
        () => (typeof props.productsFor === 'function'
          ? props.productsFor(chatChapter.bookId, chatChapter.code)
          : (chatKey === `${props.bookId}|${props.code}` ? props.products : [])),
        [props.productsFor, chatChapter.bookId, chatChapter.code, chatKey, props.bookId, props.code, props.products],
      )
      const targets = useMemo(
        () => chatTargetsOf(chapter, products, chatChapter.bookId, chatChapter.code),
        [chapter, products, chatChapter.bookId, chatChapter.code],
      )
      // D: a matched file card opens the chapter's produced product the way the
      // artifacts panel does (a `note` tab beside the chapter, or S4's `html`
      // tab for a screen page). Only the product name resolved against this
      // chapter's listing reaches the workspace; the model-supplied path never
      // leaves message.js. The card hands over a bare `{ name }`, so the suffix
      // is the same signal as the listing's kind.
      const openChatProduct = useCallback(product => {
        if (product === null || typeof product !== 'object') return
        if (typeof product.name !== 'string' || product.name === '') return
        const key = layoutKey(chatChapter.bookId, chatChapter.code)
        if (key === '') return
        const kind = (product.kind === 'html' || /\.html$/iu.test(product.name)) ? 'html' : 'note'
        const tab = { kind, name: product.name }
        for (const action of documentOpenActions(chapterLayout(getWorkspace(), key), key, tab)) {
          dispatchWorkspace(action)
        }
      }, [chatChapter.bookId, chatChapter.code])
      // A 长文·细节 answer links a worked example to its PDF page. The page
      // belongs to the conversation's chapter (which can differ from the
      // workspace chapter after W3's switcher); the workspace's reader owns the
      // jump — this pane never keeps a page state of its own.
      const openChatPage = useCallback(page => {
        const wanted = Math.round(Number(page))
        if (!Number.isFinite(wanted) || wanted < 1) return
        if (typeof props.onOpenPage !== 'function') return
        props.onOpenPage(wanted, chatChapter.bookId, chatChapter.code, chatChapter.title)
      }, [props.onOpenPage, chatChapter.bookId, chatChapter.code, chatChapter.title])
      // 2026-12-15 (T-20261215-09): 「跳转到该卡片」 lights the chapter's own note
      // tab (in the pane it already occupies, otherwise the other half) and
      // asks its loaded frame to scroll to the card's existing `addr-<address>`
      // anchor. This is the note page bridge, not the PDF address jump.
      const openAnswerCard = useCallback(address => {
        const target = typeof address === 'string' ? address.trim() : ''
        if (target === '') return
        const key = layoutKey(chatChapter.bookId, chatChapter.code)
        if (key === '') return
        const live = getWorkspace()
        if (live === null || live === undefined || typeof live !== 'object') return
        const chapter = chapterLayout(live, key)
        const panes = Array.isArray(chapter.panes) ? chapter.panes : []
        let openAt = -1
        for (let index = 0; index < panes.length; index += 1) {
          const slot = panes[index]
          const tabs = slot !== null && slot !== undefined && typeof slot === 'object' && Array.isArray(slot.tabs)
            ? slot.tabs
            : []
          if (tabs.some(tab => tab !== null && typeof tab === 'object' && tab.kind === 'notebook')) {
            openAt = index
            break
          }
        }
        const focusedPane = live.focus === 1 ? 1 : 0
        const pane = openAt >= 0 ? openAt : (focusedPane === 0 ? 1 : 0)
        for (const step of notebookOpenActions(chapter, key, pane)) dispatchWorkspace(step)
        requestFrameFocus('note', chatChapter.bookId, chatChapter.code, target)
      }, [chatChapter.bookId, chatChapter.code])
      const sessions = useMemo(
        () => chapterSessionOptions(records, chatChapter.bookId, chatChapter.code),
        [records, chatChapter.bookId, chatChapter.code],
      )
      const slotSessions = useMemo(
        () => Object.fromEntries(CHAT_SLOTS.map(item => [item.mode, sessionsForSlot(sessions, item.mode)])),
        [sessions],
      )
      // C4: the session panel's own open flag and controlled search text.
      const [sessionPanelOpen, setSessionPanelOpen] = useState(false)
      const [sessionPanelQuery, setSessionPanelQuery] = useState('')
      // Bumped after a context read lands so the panel re-renders its per-row
      // percentage without polling or asking again on every render.
      const [contextRevision, setContextRevision] = useState(0)
      // C4: the session panel's tree — every listed conversation of this book,
      // grouped chapter → mode. The book id is the authoritative fourth
      // argument: chapter codes repeat across books. Only the chat slots are
      // listed: old 提取 / 导读 sessions stay readable elsewhere.
      const sessionGroups = useMemo(
        () => bookSessionGroups(props.sessionRecords, props.bookChapters, sessionPanelQuery, props.bookId, CHAT_SLOT_MODES),
        [props.sessionRecords, props.bookChapters, sessionPanelQuery, props.bookId],
      )
      const [slot, setSlot] = useState(CHAT_DEFAULT_SLOT)
      // P3 W3: picks and drafts are remembered per chapter and then per slot:
      // `{ [chatKey]: { [mode]: value } }`. `slot` is still one component
      // state, but entering a chapter restores the slot that chapter was last
      // on (`pdfdesk:chat-last`); a chapter with no memory keeps whatever slot
      // is current, so nothing is ever forced back to 答疑.
      const [picked, setPicked] = useState(() => ({}))
      const [drafts, setDrafts] = useState(() => ({}))
      // 片 C (2026-12-14): a chapter remembers the conversation it was last on —
      // the slot it sat in and the session it showed — so a reload, a DSH
      // restart or a return to the chapter comes back to it instead of the
      // default slot's newest session. Only the pick is seeded here; whether
      // that session still exists is `effectiveId`'s own check below, which
      // falls back to the slot's newest row. A pick this mount already made for
      // the chapter is an explicit choice and is never overwritten.
      //
      // `restoredFor` / `restoreTarget` exist because `slot` is still the
      // default on the first paint: writing the remembered slot is a state
      // update that only lands in the next commit, and the auto-create effect
      // further down runs in *this* one (effects run in declaration order).
      // Without the pair it would build a session for `qa` before the pane
      // moves to the remembered slot. `restoredFor` is the chapter whose
      // restore is applied; `restoreTarget` is the slot it has to settle on.
      const restoredFor = useRef('')
      const restoreTarget = useRef('')
      useEffect(() => {
        const key = chatKey
        const currentSlot = chatSlotOf(slot)
        const remembered = readChatLastSession(chatChapter.bookId, chatChapter.code)
        if (remembered === null) {
          // No memory: this chapter has nothing to restore, so it is already
          // settled on whatever slot is current.
          restoreTarget.current = currentSlot
          restoredFor.current = key
          return
        }
        const target = chatSlotOf(remembered.slot)
        restoreTarget.current = target
        if (target === currentSlot) {
          // Nothing to move: this chapter's restore is already applied.
          restoredFor.current = key
        } else {
          setSlot(target)
        }
        if (remembered.sessionId === '') return
        setPicked(previous => {
          const existing = previous[key]
          const pickedId = existing !== undefined && typeof existing[remembered.slot] === 'string'
            ? existing[remembered.slot]
            : ''
          if (pickedId !== '') return previous
          return { ...previous, [key]: { ...(existing ?? EMPTY_SLOT_VALUES), [remembered.slot]: remembered.sessionId } }
        })
      }, [chatKey])
      // The slot the restore asked for is now the applied one, so this
      // chapter's restore is done and the auto-create effect below may run.
      // The flag cannot be written in the effect above: that one commits one
      // render too early for the effect it has to hold back.
      useEffect(() => {
        if (restoredFor.current === chatKey) return
        if (chatSlotOf(slot) !== restoreTarget.current) return
        restoredFor.current = chatKey
      }, [chatKey, slot])
      const [targetKey, setTargetKey] = useState(() => chatTargetKey(chapterTarget(chatChapter.bookId, chatChapter.code)))
      const [view, setView] = useState(emptyChatView)
      // B: the vendored KaTeX instance once a settled message contains `$`.
      // `loadKatex` is the reader's own singleton, so the two never inject the
      // stylesheet/script twice. Until it lands (or if it fails), formulas stay
      // their source text.
      const [katex, setKatex] = useState(null)
      // N3: the chapter's notebook, as the 「收入笔记」 row needs it. `null` means
      // "the probe has not answered yet" (the row hides); a failed read is the
      // empty notebook, never an error banner. Nothing here is persisted.
      const [notebook, setNotebook] = useState(null)
      const [notebookRevision, setNotebookRevision] = useState(0)
      const [face, setFace] = useState(null)
      // The signed-in account's picture, read once per mount. `''` covers both
      // "no account / no picture" and "the picture failed to load", so the
      // marker needs no separate loading or failed state. Never persisted.
      const [avatarUrl, setAvatarUrl] = useState('')
      // One rule for the running turn, read before the stopwatch effects so
      // they can end on it. Kept identical to the later status/button checks.
      const faceReady = face !== null && face !== undefined
      const running = face !== null && face !== undefined && face.running === true
      const [openError, setOpenError] = useState('')
      const [sendError, setSendError] = useState('')
      // B7 (boss 2026-12-13): the one visible reason a queued act cannot be
      // delivered. The prefix gate explains itself on screen (the 建立前缀与 OCR
      // card owns that sentence), but an unchosen workspace holds this chapter's
      // automatic create back with nothing to look at — so that case repeats the
      // page's own sentence instead of ending as a dead click.
      const [actNotice, setActNotice] = useState('')
      const [sending, setSending] = useState(false)
      // boss 2026-12-12 22:1x: the 答疑 exercise gate. `guardText` is the draft
      // the classifier called an exercise; the bubble under the messages is
      // local UI only (no history event, no notebook, no storage) and either of
      // its buttons sends that text anyway, from 答疑 or from 习题.
      const [guardText, setGuardText] = useState('')
      // Which question the guard bubble asks: `exercise` keeps the original
      // 解题 confirmation; `longform` asks 「确认要我讲一大堆吗？」 with 是 / 否.
      const [guardKind, setGuardKind] = useState('')
      // Bumped when the 习题 preset is refused, so the bubble unmounts without
      // touching the conversation (the refusal itself lives in a ref).
      const [presetRevision, setPresetRevision] = useState(0)
      // boss 2026-12-11 11:5x: while the first answer of a send is on its way,
      // the list ends with a temporary assistant row counting the elapsed
      // seconds. It is UI state only: no session event, no history, no storage.
      const [pendingSince, setPendingSince] = useState(null)
      const [pendingElapsed, setPendingElapsed] = useState(0)
      // boss 2026-12-12: the streaming row keeps its own stopwatch after the
      // pending row yields to it: `Date.now()` at the send, `null` once the
      // turn stops running. `writingSeconds` is repainted by the one interval
      // effect below (the pending row shares it). UI state only.
      const writingStartedRef = useRef(null)
      const writingSeenRunningRef = useRef(false)
      // `null` means "no known start": a streaming row then shows no stopwatch
      // instead of a false 0 (see `ChatBubble`).
      const [writingSeconds, setWritingSeconds] = useState(null)
      const faceRef = useRef(null)
      const listRef = useRef(null)
      // 2026-12-14 (T-105): one bump per 在答疑里看 press, so a chat that is
      // already the lit tab still re-runs the focus effect below.
      const [focusRevision, setFocusRevision] = useState(0)
      // boss 2026-12-11 08:2x: the message list is one bordered region whose
      // lower hairline is a drag handle. The height is a local, unsaved value:
      // `null` means "the flex layout takes the room", a number pins the region
      // until the next drag re-clamps it. Nothing is written to storage.
      const logRef = useRef(null)
      const dragRef = useRef(null)
      const composerRef = useRef(null)
      const [logHeight, setLogHeight] = useState(null)
      const mounted = useRef(true)
      const sendingRef = useRef(false)
      // The assistant baseline and conversation key of the send the stopwatch
      // belongs to. The key makes a slot/chapter switch hide the row on the
      // same render instead of waiting for the clearing effect below.
      const pendingBaseRef = useRef({ count: 0, key: '', streaming: false })
      const pendingKeyRef = useRef('')
      // T-20261218-33: the one render key shared by the pending placeholder,
      // live attempts and the durable final answer of a send. `turnAliasesRef`
      // maps source message keys to it for this conversation only; the awaiting
      // flag survives a turn-end flag that arrives a render before its final
      // durable message.
      const pendingRowKeyRef = useRef('')
      const turnAwaitingFinalRef = useRef(false)
      const turnAliasesRef = useRef({ key: '', byMessage: new Map() })
      // The chapter a create was started from. The hook calls `onCreate` with
      // that chapter, and `onCreated` must write the new session under the same
      // key even if the pane moved on while the create was in flight.
      const createKeyRef = useRef(chatKey)
      // C4: the chapter a panel pick just named. The follow effect lets that one
      // chapter through while the split is still opening its PDF, instead of
      // bouncing the conversation back to an already-open chapter.
      const pickedChapterRef = useRef(null)
      // C4: sessionId → `{ percent, text }` for the panel's context column. A
      // ref, not state: the values are only read while the panel is open.
      const contextCache = useRef(new Map())
      // The 习题 preset's refusals, keyed `${chatKey}|exercise`. Per mount on
      // purpose: a fresh visit may ask again, and nothing is persisted.
      const exercisePresetRefusals = useRef(new Set())
      // One automatic session create per `${chatKey}|${slot}` and mount. Written
      // before the async create, so a re-render during the build cannot repeat.
      const autoSessionTried = useRef(new Set())
      // A 答疑 draft moved to 习题: sent once that slot's own conversation is
      // retained (never guessed with a timer), dropped by any other slot move.
      const pendingSendRef = useRef(null)
      // A 拆解 act from a note/exercise page (2026-12-14 片 B: the note page's
      // 按例子的证明 / 检验理解 buttons are pane actions and never queue here). It
      // waits until the act's own slot owns a retained conversation (the same
      // rule as the hand-off above), then one controlled send uses it and clears
      // it. A fresh click replaces an older waiting request: one act is one turn.
      const pendingExerciseRequest = useRef(null)
      // B7: the act this mount has already handed to that entry, with the
      // chapter it belongs to. The queue outlives the mount, so the pane must
      // know which act it armed — and spend exactly that one, never a newer
      // click that arrived while the turn was in flight.
      const armedAct = useRef(null)
      // The one injected request this mount hides: `text` is the exact prompt
      // the runtime will report as a `user/message`, `droppedKey` the message
      // it already removed, so later paints keep hiding that same row. Only
      // one request is hidden at a time (a second click replaces it).
      const hiddenRequest = useRef(null)
      // The notebook write one injected turn still owes: the address the act
      // named and the assistant message it started from, so only that turn's
      // answer can feed the notebook.
      const autoCard = useRef(null)
      /** Keep the pending write reachable after this tab unmounts. */
      const setAutoCard = next => {
        const previous = autoCard.current
        if (previous !== null && (next === null || next.session !== previous.session)) {
          if (pendingAnswerWrites.get(previous.session) === previous) pendingAnswerWrites.delete(previous.session)
        }
        autoCard.current = next
        if (next !== null) pendingAnswerWrites.set(next.session, next)
      }
      // 2026-12-14 (T-111): a 习题 solving turn whose answer carried no
      // `pdfdesk-solutions` fence. The row offers 「收入习题页」, and a press sends
      // one follow-up sentence in the same conversation; this ref is the one
      // turn that follow-up owes (`{ baselineKey, address, bookId, code,
      // session }`), so the next settled answer of that conversation is read for
      // the fence exactly once.
      const pendingSolutions = useRef(null)
      // The one-shot 长文 follow-up: `{ chatKey, slot, session, baselineKey,
      // baselineCount, baselineTurnEnd, phase, accepted }`. Armed just before a confirmed
      // outline send; after that answer settles the effect below sends ONE
      // hidden detail prompt and moves the phase to `done`. A manual send, a
      // stop, a failed turn, a session/slot/chapter switch or an unmount drops
      // it, so a stale flow can never fire later or twice.
      const longformFlow = useRef(null)
      // Keep the module-level record in step so a remount of this pane (same
      // session) adopts the pending flow instead of losing it with the ref.
      const setLongformFlow = next => {
        const previous = longformFlow.current
        if (previous !== null && previous !== undefined
          && (next === null || next === undefined || next.session !== previous.session)) {
          longformFlows.delete(previous.session)
        }
        longformFlow.current = next
        if (next !== null && next !== undefined) longformFlows.set(next.session, next)
      }
      // The revision only wakes the follow-up effect after the send was
      // accepted or its state changed; the flow itself lives in the ref.
      const [longformRevision, setLongformRevision] = useState(0)
      // The answers that still owe a solutions fence, by message key →
      // `{ address, bookId, code }`. State, not a ref: the row's button has to
      // paint when the turn settles.
      const [solutionsMiss, setSolutionsMiss] = useState(() => new Map())
      // Message keys whose exercise-solution fence already went through the
      // picker target path. The plain-chat fallback must not post it twice.
      const handledSolutionAnswers = useRef(new Set())
      // T-120: a 拆解 whose scaffold fields still carry bare Unicode maths is
      // not written to the page; this one line tells the reader why and how to
      // retry. State, so the notice appears when the turn settles.
      const [scaffoldNotice, setScaffoldNotice] = useState('')
      // Write signatures already sent in this mount: same chapter + address +
      // block is one notebook write, however often the answer is repainted.
      const writtenCards = useRef(new Set())
      // B5: the address every answered 拆解/检验 turn asked for, keyed by
      // chapter+slot+message (`turnAddressKey`). Such an answer may carry no
      // `pdfdesk-card` fence at all, and the card row still has to offer
      // 「生成卡片」 with the address that turn was started for. Client memory
      // only: a reopened chat falls back to the fence, exactly as before.
      const [turnAddresses, setTurnAddresses] = useState(() => new Map())
      // The event handler closes over the render it was registered in; the
      // listener effect is re-armed on a chapter switch, and this revision
      // wakes the queue effect when a click lands in an already-active slot
      // (a same-value `setSlot` would otherwise paint nothing).
      const [htmlActionRevision, setHtmlActionRevision] = useState(0)

      /**
       * Drop the local stopwatch but keep the module-level turn start: this
       * conversation may still be running in the Host after an unmount or a
       * slot switch, and the next mount adopts the start from the map.
       */
      const hidePending = () => {
        setPendingSince(null)
        setPendingElapsed(0)
        writingStartedRef.current = null
        writingSeenRunningRef.current = false
        setWritingSeconds(null)
        pendingBaseRef.current = { count: 0, key: '', streaming: false }
        pendingKeyRef.current = ''
        pendingRowKeyRef.current = ''
        turnAwaitingFinalRef.current = false
      }

      /**
       * Drop the stopwatch and forget this conversation's turn start: the turn
       * ended, failed or was stopped, so there is nothing left to adopt.
       */
      const clearPending = (keepTurn = false) => {
        if (pendingKeyRef.current !== '') chatTurnStarts.delete(pendingKeyRef.current)
        if (!keepTurn) {
          hidePending()
          return
        }
        // The stopwatch is done, but leave the turn identity and baseline so
        // a durable final message arriving in a later render can still reuse
        // the pending row's key. A new send/switch replaces or clears them.
        setPendingSince(null)
        setPendingElapsed(0)
        writingStartedRef.current = null
        writingSeenRunningRef.current = false
        setWritingSeconds(null)
      }

      // The chapter's shared prefix gates this pane (P3-2c): while it is
      // unknown, missing or being built the composer shows one placeholder
      // action instead of send, and the draft stays editable. The placeholder
      // never enters the conversation and never starts a model turn. P3-2f
      // splits the build in two: the prefix button only builds the base (the
      // three slots stay empty), and each slot's own button forks its branch.
      const prefix = useChatPrefix({
        bookId: chatChapter.bookId,
        code: chatChapter.code,
        onCreate: typeof props.onCreateChatSession === 'function'
          ? (bookId, code, mode, options) => {
            createKeyRef.current = `${bookId}|${code}`
            return props.onCreateChatSession(bookId, code, mode, options)
          }
          : undefined,
        onCreatePrefix: props.onCreateChatPrefix,
        onCreated: (id, mode) => {
          const key = createKeyRef.current
          setPicked(previous => ({ ...previous, [key]: { ...(previous[key] ?? EMPTY_SLOT_VALUES), [mode]: id } }))
        },
      })

      useEffect(() => {
        mounted.current = true
        return () => {
          mounted.current = false
          // boss 2026-12-11 11:5x: an unmount drops the pending row with the
          // mount; its interval is cleared by that effect too. The turn start
          // stays in the module map so a remount can adopt a running turn.
          hidePending()
        }
      }, [])

      // One read per mount: the Host's view of the signed-in account's picture.
      // A missing account, a Host without the service, or a failed request all
      // leave the URL empty, and the marker keeps its neutral tile. A late
      // answer after unmount is dropped.
      useEffect(() => {
        let alive = true
        request('GET', 'avatar')
          .then(payload => {
            if (!alive) return
            const url = payload !== null && typeof payload === 'object' && typeof payload.url === 'string'
              ? payload.url.trim()
              : ''
            if (url !== '') setAvatarUrl(url)
          })
          .catch(() => {
            // No picture is not an error the user needs to see.
          })
        return () => { alive = false }
      }, [])

      /** A broken account picture drops its URL, so every row falls back to the tile. */
      const avatarFailed = useCallback(() => { setAvatarUrl('') }, [])

      // A drag still on when the pane unmounts must not leave the whole
      // document unselectable; the saved value is restored exactly once.
      useEffect(() => () => {
        const drag = dragRef.current
        if (drag === null) return
        dragRef.current = null
        if (typeof document !== 'undefined' && document.body !== null && document.body !== undefined) {
          document.body.style.userSelect = drag.userSelect
        }
      }, [])

      // P3 W3: consume 开始聊天's chapter request once per nonce. The request
      // is accepted even when the chapter is not in `openChapters` yet; the
      // layout catches up on its own. The parent clears the request through
      // `onChatRequest` so the same nonce cannot be consumed twice.
      useEffect(() => {
        const request = props.chatRequest
        if (request === null || request === undefined || typeof request !== 'object') return
        const bookId = typeof request.bookId === 'string' ? request.bookId : ''
        const code = typeof request.code === 'string' ? request.code : ''
        if (bookId === '' || code === '') return
        // A manual chapter switch spends any pending panel-pick pass.
        pickedChapterRef.current = null
        setChatChapter({
          bookId,
          code,
          title: typeof request.title === 'string' && request.title !== '' ? request.title : code,
        })
        setTargetKey(chatTargetKey(chapterTarget(bookId, code)))
        if (typeof props.onChatRequest === 'function') props.onChatRequest()
      }, [props.chatRequest?.nonce])

      // P3 W3: the chat follows the chapter PDFs that are open. When the
      // chapter it is on leaves the panes, it moves to the workspace chapter
      // when that one is still open, otherwise to the first open chapter. An
      // empty list keeps the current chapter, and an unconsumed request is
      // waited out; only `openChapters` decides, never a local guess.
      useEffect(() => {
        if (props.chatRequest !== null && props.chatRequest !== undefined) return
        const open = Array.isArray(props.openChapters) ? props.openChapters : []
        if (open.length === 0) return
        const listed = open.some(item => item !== null && typeof item === 'object'
          && item.bookId === chatChapter.bookId && item.code === chatChapter.code)
          || (focusKey !== '' && focusKey === `${chatChapter.bookId}|${chatChapter.code}`)
        if (listed) {
          // C4: the chapter a panel pick named has reached the panes; the
          // one-shot pass is spent.
          if (pickedChapterRef.current === `${chatChapter.bookId}|${chatChapter.code}`) {
            pickedChapterRef.current = null
          }
          return
        }
        // C4: a panel pick may name a chapter the split is still opening. Let
        // that one chapter through instead of bouncing straight back to an open
        // one; a manual chapter switch clears the ref above.
        if (pickedChapterRef.current === `${chatChapter.bookId}|${chatChapter.code}`) return
        const fallback = chatChapterFallback(open, baseChapter)
        if (fallback === null) return
        setChatChapter(fallback)
        setTargetKey(chatTargetKey(chapterTarget(fallback.bookId, fallback.code)))
      }, [props.openChapters, chatChapter, props.chatRequest, baseChapter.bookId, baseChapter.code, baseChapter.title])

      // Moving focus to another chapter's page switches an already-open chat
      // with it (2026-12-16, user-chosen behavior). Only a focus-key change is
      // followed: a manual choice in this chat's own chapter picker stays until
      // focus moves again, and the chat tab itself keeps the last page chapter.
      useEffect(() => {
        const previous = focusNonceRef.current
        focusNonceRef.current = focusNonce
        if (focusNonce === previous || focusKey === '') return
        if (focusKey === `${chatChapter.bookId}|${chatChapter.code}` || focus === null) return
        const next = {
          bookId: focus.bookId,
          code: focus.code,
          title: typeof focus.title === 'string' && focus.title !== '' ? focus.title : focus.code,
        }
        setChatChapter(next)
        setTargetKey(chatTargetKey(chapterTarget(next.bookId, next.code)))
      }, [focusNonce, focusKey, focus, chatChapter.bookId, chatChapter.code])

      // P3 W3: the chapter switched to has its own produced PDFs.
      useEffect(() => {
        if (typeof props.loadArtifacts === 'function') props.loadArtifacts(chatChapter.bookId, chatChapter.code)
      }, [chatChapter.bookId, chatChapter.code, props.loadArtifacts])

      // N3: read the chapter's notebook so an answer can show 收入笔记. The probe
      // re-runs on a chapter change and on a refresh (a card was inserted or
      // absorbed, or a new answer landed). A failed read behaves as an empty
      // notebook: the row simply hides.
      const notebookKeyRef = useRef('')
      const refreshNotebook = useCallback(payload => {
        if (payload !== null && payload !== undefined && typeof payload === 'object' && Array.isArray(payload.cards)) {
          setNotebook(payload)
          return
        }
        setNotebookRevision(value => value + 1)
      }, [])
      // 2026-12-14 (T-104): every notebook write this pane makes (加载卡片 / 收入笔记
      // / locate 落点 / 自动写回) must also make the chapter's open note page read
      // again. The note stage is keyed by the reader's own `notePageRevision`, so
      // the page reports the write up through `onNoteWritten`. Only a write to the
      // chapter this pane shows can be on screen: a conversation switched to
      // another chapter must not remount this pane's note tab.
      const markNoteWritten = useCallback((writtenBook, writtenCode) => {
        if (typeof props.onNoteWritten !== 'function') return
        if (String(writtenBook ?? '') !== String(props.bookId ?? '')) return
        if (String(writtenCode ?? '') !== String(props.code ?? '')) return
        props.onNoteWritten()
      }, [props.bookId, props.code, props.onNoteWritten])
      // 2026-12-14 (T-111): post one answer's `pdfdesk-solutions` fence to the
      // exercise page. The Host writes the sidecar and rewrites the product's
      // Markdown; this pane's job afterwards is the same refresh the 习题-product
      // turn does: re-read the note page and the chapter's products, so the 习题
      // card shows the written page without a manual reload. A failure is one
      // log, never a chat error line — the model already answered, and the row
      // keeps its button so the press can be repeated.
      const writeSolutions = useCallback((target, body, catalog) => {
        if (target === null || typeof target !== 'object' || typeof body !== 'string' || body === '') return
        void postExerciseSolutions(target, body, catalog).then(written => {
          // 片 G1: either leg landing is a successful write. The old chain
          // alone keeps its old behaviour (a failure there still does not
          // refresh); canonical alone must refresh too, because the new
          // 课本习题 tab reads the canonical index, not the old product.
          if (written !== true) return
          if (!mounted.current) return
          // Only a write to the chapter these panes show can be on screen.
          if (target.bookId !== props.bookId || target.code !== props.code) return
          markNoteWritten(target.bookId, target.code)
          if (typeof props.onArtifactWritten === 'function') props.onArtifactWritten()
          if (typeof props.loadArtifacts === 'function') void props.loadArtifacts(target.bookId, target.code, true)
          setSolutionsMiss(previous => {
            if (previous.size === 0) return previous
            let changed = false
            const next = new Map(previous)
            for (const [key, entry] of previous) {
              if (entry === null || typeof entry !== 'object' || entry.address !== target.address) continue
              next.delete(key)
              changed = true
            }
            return changed ? next : previous
          })
        })
      }, [markNoteWritten, props.bookId, props.code, props.onArtifactWritten, props.loadArtifacts])
      useEffect(() => {
        const chapterKey = `${chatChapter.bookId}|${chatChapter.code}`
        const changed = notebookKeyRef.current !== chapterKey
        notebookKeyRef.current = chapterKey
        let alive = true
        if (changed) setNotebook(null)
        fetchNotebook(chatChapter.bookId, chatChapter.code).then(next => {
          if (alive) setNotebook(next)
        }).catch(() => {
          if (alive) {
            setNotebook({
              book: chatChapter.bookId,
              code: chatChapter.code,
              cards: [],
            })
          }
        })
        return () => { alive = false }
      }, [chatKey, notebookRevision, chatChapter.bookId, chatChapter.code])

      // A settled answer may be the first one after the notebook appeared, so
      // every new answer refreshes the probe once (the new row needs to know).
      const lastAnswerKey = useMemo(() => {
        for (let index = view.messages.length - 1; index >= 0; index -= 1) {
          const message = view.messages[index]
          if (message !== null && typeof message === 'object'
            && message.role === 'assistant' && message.streaming !== true) {
            return String(message.key ?? '')
          }
        }
        return ''
      }, [view.messages])
      const lastAnswerRef = useRef('')
      useEffect(() => {
        if (lastAnswerKey === '' || lastAnswerRef.current === lastAnswerKey) return
        lastAnswerRef.current = lastAnswerKey
        setNotebookRevision(value => value + 1)
      }, [lastAnswerKey])

      // N6b-3 follow-up: the notebook write an injected turn owes. Once that
      // turn has settled (no run, no send, no streaming row) and its answer is
      // a new message, the `pdfdesk-card` fence is parsed and written into the
      // chapter's notebook through the existing add-block path. Only a writable
      // block (a `qa` or a `guide-derivation`) at the act's own address is
      // taken; the same chapter + address + block is written once per mount; a
      // failure is logged, never shown in the chat.
      useEffect(() => {
        const target = autoCard.current
        if (target === null) return
        if (running === true || sending === true || view.streaming === true) return
        if (lastAnswerKey === '' || lastAnswerKey === target.baselineKey) return
        const message = view.messages.find(item => item !== null && typeof item === 'object'
          && String(item.key ?? '') === lastAnswerKey)
        if (message === undefined || message.role !== 'assistant') return
        // One turn owes one write: consume the target even when the answer has
        // no usable card, so a later unrelated answer cannot inherit it.
        setAutoCard(null)
        // 2026-12-14 (T-110): an exercise page is written by the model's
        // `article_pdf` call, not a `pdfdesk-card` fence, so the note page's
        // 习题 card never learned that its product appeared. The turn is over
        // now: re-read the note (it projects the product listing) and refresh
        // this chapter's products so the 习题 card turns from 待写 into the
        // produced one without a manual reload.
        if (target.kind === 'exercise-product') {
          markNoteWritten(target.bookId, target.code)
          if (typeof props.onArtifactWritten === 'function') props.onArtifactWritten()
          if (typeof props.loadArtifacts === 'function') {
            void props.loadArtifacts(target.bookId, target.code, true)
          }
          return
        }
        // 2026-12-14 (T-111): a 习题 solving turn owes a `pdfdesk-solutions`
        // fence, not a card. The fence is the answer's own copy of every solved
        // problem, and the Host writes it into the exercise page. No fence at
        // all is the row's 「收入习题页」 case: remember the answer and let the
        // reader press once for a follow-up sentence.
        if (target.kind === 'exercise-solution') {
          const body = extractSolutionsFence(message.text)
          if (body !== null) {
            handledSolutionAnswers.current.add(`${String(target.session ?? '')}|${String(lastAnswerKey)}`)
            writeSolutions(target, body, extractExerciseMetaFence(message.text))
            return
          }
          setSolutionsMiss(previous => {
            const key = String(lastAnswerKey)
            if (previous.has(key)) return previous
            const next = new Map(previous)
            next.set(key, { address: target.address, bookId: target.bookId, code: target.code })
            return next
          })
          return
        }
        // 2026-12-19 (片 F2): the textbook 「问 AI 这道题」 turn is read-only.
        // Its answer is plain chat text — no solutions fence, no card write, no
        // 「加载卡片」 row and no remembered turn address; nothing left to do.
        if (target.kind === 'ask-ai') return
        // B5: a 拆解/检验 answer belongs to an addressed exercise turn, so it
        // knows an address even without a fence. Remember it for this message,
        // or the row could never offer the Host's short fallback; the fence,
        // when the answer has one, still wins inside the row. A walk answer is
        // the exception: its guide-derivation block is already written back, and
        // a second 「加载卡片」 row would append it again.
        if (target.address !== '' && chatSlotOf(target.slot) === chatSlotOf('exercise')) {
          const turnKey = turnAddressKey(chatKey, chatSlotOf('exercise'), lastAnswerKey)
          setTurnAddresses(previous => {
            if (previous.has(turnKey)) return previous
            const next = new Map(previous)
            // N2b/N3: the address the turn asked for and the page it came from.
            // The page is only known from the act (the answer carries neither),
            // so a turn started without a link keeps it empty and its
            // 「加载习题」 row stays hidden.
            next.set(turnKey, {
              address: target.address,
              link: typeof target.link === 'string' ? target.link : '',
            })
            return next
          })
        }
        const parsed = extractCard(message.text)
        const warn = text => {
          if (typeof console !== 'undefined' && typeof console.warn === 'function') {
            console.warn(`[pdfdesk:html-action] ${text}`)
          }
        }
        // S4: a 拆解 answer also owes the exercise page its simpler problems.
        // The section is rendered by the page, so this write is one POST of the
        // fence's own steps; a failure is logged and the page keeps its old
        // look, never a bubble in the chat. The target is consumed above, so
        // one turn posts once, and a re-拆解 of the same exercise overwrites the
        // Host's entry by address.
        const scaffoldBody = scaffoldTurnOf(target, parsed === null ? null : parsed.card, parsed === null ? '' : parsed.textWithoutFence)
        if (scaffoldBody !== null) {
          // T-120: the step fields go through Markdown + KaTeX on the page, so
          // they must carry LaTeX with `$…$` / `$$…$$` — a Unicode `∑` or a
          // bare `^{N+1}` can only print verbatim. Check before the POST: an
          // invalid card never replaces the one the reader is looking at.
          const mathIssue = scaffoldMathIssue(scaffoldBody.steps)
          if (mathIssue !== null) {
            const fieldName = mathIssue.field === 'title' ? '小标题' : mathIssue.field === 'statement' ? '题干' : '证明'
            setScaffoldNotice(`拆解第 ${mathIssue.index + 1} 条的${fieldName}里还写着裸文本公式（${mathIssue.sample}）；公式要写成 $…$ 或 $$…$$。这张卡没有写入，请点卡片上的「重新生成」再试一次。`)
          } else {
            setScaffoldNotice('')
            void postArtifactScaffold(scaffoldBody).then(() => {
              if (!mounted.current) return
              // Only a write to the chapter these panes show can be on screen: a
              // conversation switched to another chapter has no page here to
              // re-read, so it must not remount this chapter's html tab.
              if (scaffoldBody.book !== props.bookId || scaffoldBody.code !== props.code) return
              // The page the act came from is open; this is the one signal that
              // makes the reader remount this chapter's produced page.
              if (typeof props.onArtifactWritten === 'function') props.onArtifactWritten()
            }).catch(reason => {
              warn(`the scaffold write failed: ${errorTextOf(reason)}`)
            })
          }
        }
        const writeBlock = cardWriteBlockOf(parsed === null ? null : parsed.card)
        const address = writeBlock === null ? '' : addressIdOf(writeBlock.address)
        if (writeBlock === null || address !== target.address) {
          warn(`the answer carried no card for ${target.address}`)
          return
        }
        const signature = cardWriteSignature(target.bookId, target.code, address, writeBlock.block)
        if (writtenCards.current.has(signature)) return
        writtenCards.current.add(signature)
        void addNotebookBlock(target.bookId, target.code, address, writeBlock.block).then(stored => {
          if (mounted.current) {
            refreshNotebook(stored)
            // T-104: the auto write-back is the same notebook write as 加载卡片,
            // so the chapter's open note page re-reads it too.
            markNoteWritten(target.bookId, target.code)
          }
        }).catch(reason => {
          writtenCards.current.delete(signature)
          warn(`the notebook write failed: ${errorTextOf(reason)}`)
        })
      }, [view, running, sending, lastAnswerKey, refreshNotebook, markNoteWritten, writeSolutions, chatKey, props.bookId, props.code, props.onArtifactWritten, props.loadArtifacts])

      // C4: the session panel's context column. One bounded, one-shot read of
      // the conversation chapter's rows when the panel opens; results land in a
      // ref cache so a render (or a search keystroke) never asks again. The
      // ordering is fixed: at most three reads in flight, at most twenty rows.
      // A failed read stays silent — the chooser still works without a
      // percentage, and the status line keeps its own last good value.
      useEffect(() => {
        if (sessionPanelOpen !== true) return undefined
        const bookId = typeof props.bookId === 'string' ? props.bookId : ''
        const code = typeof chatChapter.code === 'string' ? chatChapter.code : ''
        if (bookId === '' || code === '') return undefined
        // Search text is deliberately not part of this read: the lookup covers
        // the chapter's rows, not the current filter.
        const tree = bookSessionGroups(props.sessionRecords, props.bookChapters, '', bookId, /** @type {string[]} */ (CHAT_SLOT_MODES))
        const group = tree.groups.find(item => item.code === code)
        const ids = []
        if (group !== undefined) {
          for (const modeGroup of group.modes) {
            if (ids.length >= SESSION_CONTEXT_LIMIT) break
            for (const row of modeGroup.rows) {
              if (ids.length >= SESSION_CONTEXT_LIMIT) break
              if (typeof row.sessionId !== 'string' || row.sessionId === '') continue
              ids.push(row.sessionId)
            }
          }
        }
        if (ids.length === 0) return undefined
        let cancelled = false
        let painted = false
        const queue = ids.slice()
        const readOne = async () => {
          while (cancelled !== true && queue.length > 0) {
            const id = queue.shift()
            if (id === undefined) return
            try {
              const payload = await request('GET', chatContextQuery(id))
              if (cancelled) return
              const view = chatStatusData(payload)
              contextCache.current.set(id, { percent: Math.round(view.ratio * 100), text: '' })
              painted = true
            } catch {
              // Silent: a missing percentage is better than an error in a chooser.
            }
          }
        }
        const workers = []
        for (let index = 0; index < Math.min(SESSION_CONTEXT_CONCURRENCY, queue.length); index += 1) {
          workers.push(readOne())
        }
        void Promise.all(workers).then(() => {
          if (cancelled !== true && painted === true) setContextRevision(value => value + 1)
        })
        return () => { cancelled = true }
      }, [sessionPanelOpen, chatChapter.bookId, chatChapter.code, props.bookId])

      const activeSlot = chatSlotOf(slot)
      const slotSpec = CHAT_SLOTS.find(item => item.mode === activeSlot) ?? CHAT_SLOTS[0]
      const rows = slotSessions[activeSlot] ?? []
      // One placeholder action for the whole pane. It is `none` only when the
      // chapter really resolved and either a session exists or the prefix is
      // ready; every other action keeps send locked (no Enter/button bypass).
      const prefixAction = typeof chatChapter.bookId === 'string' && chatChapter.bookId !== ''
        && typeof chatChapter.code === 'string' && chatChapter.code !== ''
        ? chatPrefixAction({
          phase: chatPrefixPhase(prefix.status),
          building: prefix.building,
          failure: prefix.failure,
          hasSession: rows.length > 0,
        })
        : 'none'
      const prefixLocked = chatPrefixLocked(prefixAction)
      // C2b: an explicitly unchosen workspace (`null`) holds the automatic
      // create back, so merely opening the chat never pops the workspace
      // dialog by itself; the composer's 新建<模式>会话 still asks when clicked.
      const workspaceTarget = props.workspaceTarget
      const workspaceChosen = workspaceTarget !== null && workspaceTarget !== undefined
        && typeof workspaceTarget === 'object'
        && typeof workspaceTarget.workspaceId === 'string' && workspaceTarget.workspaceId !== ''
      const workspaceReady = workspaceTarget === undefined || workspaceChosen

      // boss 2026-12-12 22:1x: opening the chat page (or switching slot/chapter)
      // lands in a conversation instead of a create button. `session` is the
      // prefix action that means "prefix ready, this slot has no session", and
      // the attempted set is written before the async create so the build's own
      // re-renders cannot start a second one. A failed create clears its entry
      // (a later visit may try again) but the recorded failure keeps this
      // effect off the `retry` action, so a broken create cannot storm.
      useEffect(() => {
        // 片 C: wait until this chapter's restore has applied the remembered
        // slot. On the first paint `activeSlot` is still the default, so
        // creating now would build a session for the slot the user was not on.
        if (restoredFor.current !== chatKey) return
        const key = `${chatKey}|${activeSlot}`
        const wanted = chatAutoSessionWanted({
          action: prefixAction,
          building: prefix.building,
          running: face !== null && face !== undefined && face.running === true,
          sending,
          attempted: autoSessionTried.current.has(key),
          hasWorkspace: workspaceReady,
        })
        if (!wanted) return
        autoSessionTried.current.add(key)
        void prefix.create('session', activeSlot).then(id => {
          if (id === '') autoSessionTried.current.delete(key)
          else markReusableBlankSession(id)
        })
      }, [chatKey, activeSlot, prefixAction, prefix.building, face, sending, workspaceReady])

      // A 答疑 draft waiting to be sent from 习题 is spent by any other slot
      // move: the mode picker and a panel pick both land on a different slot,
      // and leaving the chapter drops it above.
      useEffect(() => {
        const pending = pendingSendRef.current
        if (pending !== null && pending.slot !== activeSlot) pendingSendRef.current = null
      }, [activeSlot])
      // A 拆解 request belongs to the act's own slot of one chapter too: another
      // slot spends it (the click can land while the user is reading the other
      // slot).
      useEffect(() => {
        const pending = pendingExerciseRequest.current
        if (pending === null) return
        if (chatSlotOf(pending.slot) === activeSlot) return
        pendingExerciseRequest.current = null
        // B7: the queue entry behind that request is spent with it. Moving the
        // pane off the act's slot is the user dropping the click; the act must
        // not fire later into whatever slot is back when the gate finally opens.
        const waiting = armedAct.current
        armedAct.current = null
        if (waiting !== null) dropChatAct(waiting.bookId, waiting.code, waiting.id)
      }, [activeSlot])
      // Which callback this one click would use decides whether the button may
      // be enabled at all: a status retry only re-reads the GET (it needs no
      // create verb), 新建前缀与 OCR needs the prefix-only verb (P3-2f) and
      // 新建<模式>会话 needs the slot verb. Checking the wrong one either
      // disables a working button or lets a click vanish into a missing
      // callback.
      const retryKind = prefix.failure !== null && prefix.failure !== undefined
        && typeof prefix.failure.kind === 'string' ? prefix.failure.kind : ''
      const prefixKind = prefixAction === 'retry'
        ? (retryKind === '' ? 'prefix' : retryKind)
        : (prefixAction === 'session' ? 'session' : 'prefix')
      const prefixCreate = prefixKind === 'session' ? props.onCreateChatSession : props.onCreateChatPrefix
      const prefixCallbackReady = prefixKind === 'status' || typeof prefixCreate === 'function'
      const pickedValues = picked[chatKey] ?? EMPTY_SLOT_VALUES
      const draftValues = drafts[chatKey] ?? EMPTY_SLOT_VALUES
      const pickedId = pickedValues[activeSlot] ?? ''
      // The newest session of the slot is the default; an explicit pick wins.
      // Nothing is created here: an empty slot says so instead.
      const effectiveId = rows.some(row => row.id === pickedId) ? pickedId : (rows.length === 0 ? '' : rows[0].id)
      // Re-adopt a pending 长文 flow after a remount in the same session; the
      // module-level map outlives this component instance (a fresh component
      // would start with an empty ref and never send the detail).
      if (longformFlow.current === null && effectiveId !== '') {
        const savedLongform = longformFlows.get(effectiveId)
        if (savedLongform !== undefined) longformFlow.current = savedLongform
      }
      // 2026-12-16: an exercise answer that settled while this pane was unmounted
      // still owes its sidecar. The target lives at module level keyed by the
      // session, so this mount sees it and the autoCard effect below writes it.
      if (effectiveId !== '') {
        const savedWrite = pendingAnswerWrites.get(effectiveId)
        autoCard.current = savedWrite === undefined ? null : savedWrite
      } else {
        autoCard.current = null
      }
      const sessionRow = rows.find(row => row.id === effectiveId) ?? null
      const target = targets.find(item => chatTargetKey(item) === targetKey) ?? targets[0]
      const draft = draftValues[activeSlot] ?? ''
      // Attachments ride in the same chapter draft map under
      // `<slot>.attachments`; they belong to the slot's unsent draft exactly
      // like its text.
      const attachmentSlotKey = attachmentDraftKey(activeSlot)
      const attachments = attachmentsOf(draftValues[attachmentSlotKey])
      const scrollKey = `${chatKey}|${activeSlot}|${effectiveId}`

      // 2026-12-14 (T-111): the follow-up a 「收入习题页」 press owed. The press
      // sent one sentence in this conversation, so the next settled answer is
      // read for the solutions fence exactly like the first pass — only in the
      // conversation the press was made in (another session must not lend its
      // answer), only for an answer newer than the press, and only once.
      useEffect(() => {
        const retry = pendingSolutions.current
        if (retry === null) return
        if (running === true || sending === true || view.streaming === true) return
        if (retry.session !== '' && effectiveId !== retry.session) return
        if (activeSlot !== chatSlotOf('exercise')) return
        if (lastAnswerKey === '' || lastAnswerKey === retry.baselineKey) return
        const message = view.messages.find(item => item !== null && typeof item === 'object'
          && String(item.key ?? '') === lastAnswerKey)
        if (message === undefined || message.role !== 'assistant') return
        pendingSolutions.current = null
        const body = extractSolutionsFence(message.text)
        if (body !== null) {
          handledSolutionAnswers.current.add(`${String(retry.session || effectiveId)}|${String(lastAnswerKey)}`)
          writeSolutions(retry, body, extractExerciseMetaFence(message.text))
          return
        }
        // Still no fence: keep the row's button on this answer too, so a second
        // press is offered rather than a silent dead end.
        setSolutionsMiss(previous => {
          const key = String(lastAnswerKey)
          if (previous.has(key)) return previous
          const next = new Map(previous)
          next.set(key, { address: retry.address, bookId: retry.bookId, code: retry.code })
          return next
        })
      }, [view, running, sending, lastAnswerKey, writeSolutions, effectiveId, activeSlot])

      // A plain exercise-chat answer has no picker target. Once its fence has
      // settled, use the address markers to write every owning canonical group
      // (the Host still validates the fence and only accepts real questions).
      // The module watermark starts at the answer visible when a chat is opened
      // (so old history is not replayed) and survives tab switches, so a fence
      // that settled while the pane was unmounted is written on return.
      useEffect(() => {
        if (activeSlot !== chatSlotOf('exercise') || effectiveId === '') return
        if (running === true || sending === true || view.streaming === true) return
        const scope = `${String(chatChapter.bookId ?? '')}|${String(chatChapter.code ?? '')}|${effectiveId}`
        const seenAnswer = manualSolutionAnswersSeen.get(scope)
        if (seenAnswer === undefined) {
          manualSolutionAnswersSeen.set(scope, lastAnswerKey)
          return
        }
        if (lastAnswerKey === '' || seenAnswer === lastAnswerKey) return
        const message = view.messages.find(item => item !== null && typeof item === 'object'
          && String(item.key ?? '') === lastAnswerKey)
        if (message === undefined || message.role !== 'assistant') return
        manualSolutionAnswersSeen.set(scope, lastAnswerKey)
        const answerKey = `${effectiveId}|${lastAnswerKey}`
        if (handledSolutionAnswers.current.has(answerKey)) return
        const body = extractSolutionsFence(message.text)
        if (body === null) return
        const bookId = String(chatChapter.bookId ?? '')
        const code = String(chatChapter.code ?? '')
        if (bookId === '' || code === '') return
        void postCanonicalSolutionsForAnswer(bookId, code, body, extractExerciseMetaFence(message.text)).then(written => {
          if (written !== true || !mounted.current) return
          if (String(chatChapter.bookId ?? '') !== bookId || String(chatChapter.code ?? '') !== code) return
          markNoteWritten(bookId, code)
          if (typeof props.onArtifactWritten === 'function') props.onArtifactWritten()
          if (typeof props.loadArtifacts === 'function') void props.loadArtifacts(bookId, code, true)
        })
      }, [view, running, sending, lastAnswerKey, activeSlot, effectiveId, chatChapter.bookId, chatChapter.code, markNoteWritten, props.onArtifactWritten, props.loadArtifacts])

      // boss 2026-12-13: the composer's own right-click menu. It holds a
      // position only; what it offers is derived from the chapter products on
      // every render, so a product written while the pane is open is listed.
      const [composerMenu, setComposerMenu] = useState(null)
      // The box itself, for the one fact the menu's policy needs and the draft
      // state cannot carry on its own: whether a selection is being copied.
      const inputRef = useRef(null)
      // The one passage the reader selected in a message and has not quoted
      // yet: `{ text, address, left, top }`. A transient position, not a third
      // copy of the draft — the chip is written only when the float's「引用」is
      // pressed, and selecting words alone never adds anything.
      const [quotePick, setQuotePick] = useState(null)

      // The quote float is a one-shot: an outside press, Escape, or a scroll of
      // the list (which moves the passage out from under it) takes it away.
      useEffect(() => {
        if (quotePick === null || typeof document === 'undefined') return undefined
        const onDown = event => {
          const target = event.target
          if (target !== null && target !== undefined && typeof target.closest === 'function'
            && target.closest('.md-chat-quote-pick') !== null) return
          setQuotePick(null)
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          setQuotePick(null)
        }
        document.addEventListener('pointerdown', onDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [quotePick])

      // boss 2026-12-11 11:5x: the stopwatch belongs to the conversation it was
      // started in. Switching slot, session or chapter (the inner chapter
      // switch keeps this body mounted) drops it and stops its timer.
      useEffect(() => {
        turnAliasesRef.current = { key: '', byMessage: new Map() }
        hidePending()
      }, [chatKey, activeSlot, effectiveId])

      // 片 C (2026-12-14): and the conversation the chapter is showing is
      // written back on every change of it — slot, session or chapter — so the
      // restore above has something to read. Nothing is written until the slot
      // really shows a conversation: an empty slot must not overwrite the
      // memory of the one the user last read.
      useEffect(() => {
        const sessionId = effectiveId
        if (activeSlot === '' || sessionId === '') return
        rememberChatLastSession(chatChapter.bookId, chatChapter.code, { slot: activeSlot, sessionId })
      }, [chatKey, activeSlot, effectiveId])

      // A tab switch unmounts the pane, so a turn that was still running comes
      // back with this body: adopt the module-level start instead of restarting
      // its stopwatch at zero. Adoption needs the Host to still say "running";
      // an idle conversation drops whatever start an older mount left behind.
      // When no start is known (another window began the turn, or the page
      // reloaded), nothing is adopted and the streaming row shows no 0 秒.
      useEffect(() => {
        if (faceReady !== true) return
        if (running === true) {
          if (pendingSince !== null) return
          const started = chatTurnStarts.get(scrollKey)
          if (typeof started !== 'number' || !Number.isFinite(started)) return
          // This mount did not send the turn, so its baseline is rebuilt from
          // the window: every assistant row before the turn's own (last) user
          // message. The live row / settled answer after it is what hides the
          // stopwatch row, exactly as `chatPendingBaseline` would have recorded
          // at the send; a turn still thinking keeps its row after a remount.
          const messages = view.messages
          let turnStart = -1
          for (let index = messages.length - 1; index >= 0; index -= 1) {
            if (messages[index] !== null && typeof messages[index] === 'object'
              && messages[index].role === 'user') {
              turnStart = index
              break
            }
          }
          const before = turnStart < 0 ? messages : messages.slice(0, turnStart)
          pendingBaseRef.current = {
            count: before.filter(item => item !== null && typeof item === 'object'
              && item.role === 'assistant').length,
            key: '',
            streaming: false,
          }
          pendingKeyRef.current = scrollKey
          pendingRowKeyRef.current = `turn:${scrollKey}|${started}`
          turnAwaitingFinalRef.current = true
          writingStartedRef.current = started
          setPendingSince(started)
          setPendingElapsed(chatPendingSeconds(started, Date.now()))
          setWritingSeconds(chatPendingSeconds(started, Date.now()))
          return
        }
        // An idle conversation cannot own a running turn: forget a stale start.
        if (pendingSince === null) chatTurnStarts.delete(scrollKey)
      }, [scrollKey, running, faceReady, pendingSince])

      // The 答疑 gate belongs to the slot and chapter its question was asked
      // in: a switch drops the bubble (the draft itself stays in the
      // chapter-keyed draft store), and a pending 习题 hand-off never crosses
      // into another chapter.
      useEffect(() => {
        setGuardText('')
        setGuardKind('')
      }, [chatKey, activeSlot])
      useEffect(() => {
        pendingSendRef.current = null
        pendingExerciseRequest.current = null
      }, [chatKey])

      // boss 2026-12-11 11:5x, extended 2026-12-12: one interval repaints both
      // stopwatches — the pending row until the first answer, the streaming
      // row's note until the turn stops. `running` restarts the effect on the
      // turn boundary so the timer is cleared with the turn, not on the first
      // chunk; clearing `pendingSince` (every clear path) stops it too.
      useEffect(() => {
        if (pendingSince === null) return undefined
        const tick = () => {
          const now = Date.now()
          setPendingElapsed(chatPendingSeconds(pendingSince, now))
          if (writingStartedRef.current !== null) {
            setWritingSeconds(chatPendingSeconds(writingStartedRef.current, now))
          }
        }
        tick()
        const timer = setInterval(tick, 1000)
        return () => clearInterval(timer)
      }, [pendingSince, running])

      // boss 2026-12-11 11:5x, reworked 2026-12-12: the first stream/message
      // only hides the pending row (see `pendingStarted`); the stopwatch runs
      // to the end of the whole turn. `writingSeenRunningRef` keeps the render
      // before `running` flips true from clearing a send that just started; a
      // settled answer also ends it, in case a fast turn was never observed
      // running. The user's own message never counts.
      useEffect(() => {
        if (pendingSince === null) return
        if (running) {
          writingSeenRunningRef.current = true
          return
        }
        const settled = view.streaming !== true && chatPendingReplaced(view, pendingBaseRef.current)
        if (settled) {
          clearPending(true)
          return
        }
        // While a live row is still present after the face says "not running",
        // keep the same row alive until its durable answer (or its end without
        // one) arrives. Only a settled stream with no replacement ends it now.
        if (writingSeenRunningRef.current && view.streaming !== true) clearPending(false)
      }, [pendingSince, running, view])

      // P3 W3: a draft belongs to the chapter it was made in, so a switch never
      // overwrites the other chapter's memory. It also outlives the mount now:
      // every edit goes to the chapter's own storage key, and the effect below
      // reads it back after a remount (another window, a DSH restart).
      const writeDraft = (mode, value) => {
        const key = chatKey
        const next = { ...(drafts[key] ?? EMPTY_SLOT_VALUES), [mode]: value }
        writeDrafts(chatChapter.bookId, chatChapter.code, next)
        setDrafts(previous => ({ ...previous, [key]: next }))
      }
      // Official speech dictation for every plugin chat composer: the same
      // microphone inserts editable text into this slot's draft and never
      // submits it. It is absent unless the official voice bundle is ready.
      const dictation = useVoiceDictation({
        inputRef,
        value: draft,
        onChange: value => writeDraft(activeSlot, value),
        scopeKey: `${chatKey}|${activeSlot}`,
      })

      // One read per chapter and mount. A chapter already typed in this mount
      // (or text typed while the read was in flight) is never replaced by what
      // storage happens to hold.
      const draftsRead = useRef(new Set())
      useEffect(() => {
        const key = chatKey
        if (draftsRead.current.has(key)) return
        draftsRead.current.add(key)
        const stored = readDrafts(chatChapter.bookId, chatChapter.code)
        if (isEmptyDrafts(stored)) return
        setDrafts(previous => (previous[key] === undefined
          ? { ...previous, [key]: { ...EMPTY_SLOT_VALUES, ...stored } }
          : previous))
      }, [chatKey, chatChapter.bookId, chatChapter.code])

      // boss 2026-12-13: a 疑问 mark announces itself as one window event. The
      // inbox listener is registered once, so the chapter, the slot and the
      // draft it decides from are read through a ref: `writeDraft` closes over
      // the render it was made in, and a stale copy would write into another
      // chapter's or another slot's draft.
      const questionInboxRef = useRef({ chapter: chatChapter, slot: activeSlot, draft: '', drafts: EMPTY_SLOT_VALUES, writeDraft })
      questionInboxRef.current = {
        chapter: chatChapter,
        slot: activeSlot,
        draft: draftValues[activeSlot] ?? '',
        drafts: draftValues,
        writeDraft,
      }

      // The question inbox: only the chapter's 答疑 draft takes a mark — no
      // session is created, opened or switched, no chat is opened and nothing
      // is sent. `attachment` puts the generic chip under `<slot>.attachments`
      // (the composer paints it); `append` remains the older text form. A mark
      // with no chat listening is dropped: `handled` stays false and the
      // announcer writes the store itself.
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onQuestionInject = event => {
          const detail = event === null || typeof event !== 'object' ? null : event.detail
          if (detail === null || typeof detail !== 'object') return
          const live = questionInboxRef.current
          if (detail.mode === 'attachment') {
            const incoming = attachmentsOf([detail.attachment])
            if (incoming.length === 0) return
            if (questionInboxTarget({
              bookId: detail.bookId,
              code: detail.code,
              chapter: live.chapter,
              // An explicit add always belongs to 答疑, even while the reader
              // is looking at 习题; the badge shows when that slot is picked.
              activeSlot: QA_SLOT,
            }) !== 'append') return
            const key = attachmentDraftKey(QA_SLOT)
            const current = attachmentsOf(live.drafts[key])
            const next = addAttachment(current, incoming[0])
            if (next.length !== current.length) live.writeDraft(key, next)
            detail.handled = true
            return
          }
          const text = typeof detail.text === 'string' ? detail.text.trim() : ''
          if (text === '') return
          if (questionInboxTarget({
            bookId: detail.bookId,
            code: detail.code,
            chapter: live.chapter,
            activeSlot: live.slot,
          }) !== 'append') return
          live.writeDraft(live.slot, appendQuestionText(live.draft, text))
          detail.handled = true
        }
        window.addEventListener(QUESTION_INJECT_EVENT, onQuestionInject)
        return () => window.removeEventListener(QUESTION_INJECT_EVENT, onQuestionInject)
      }, [])

      // boss 2026-12-11 08:2x: dragging the message region's lower hairline
      // resizes it. Pointer capture keeps the moves even when the cursor leaves
      // the 8px hot zone; the body selection is frozen only while the drag is
      // live, and the height is clamped on every move. No storage, no resize
      // observer: a shrunken pane re-clamps on the next drag.
      const restoreBodyUserSelect = drag => {
        if (drag === null || drag === undefined) return
        if (typeof document !== 'undefined' && document.body !== null && document.body !== undefined) {
          document.body.style.userSelect = drag.userSelect
        }
      }
      const startLogDrag = event => {
        if (event === null || event === undefined) return
        if (event.pointerType === 'mouse' && event.button !== 0) return
        const node = logRef.current
        const container = node === null || node === undefined ? null : node.parentElement
        if (node === null || container === null) return
        event.preventDefault()
        const box = node.getBoundingClientRect()
        const frame = container.getBoundingClientRect()
        // The index rail, thread head, notices and gaps above the region are
        // already spent. FLUX's composer contains the tool row, attachments,
        // the real textarea and telemetry, so reserve its live rendered height
        // instead of the old fixed 140px allowance.
        const above = Math.max(0, Math.round(box.top - frame.top))
        const composerNode = composerRef.current
        const composerHeight = composerNode !== null && composerNode !== undefined
          && typeof composerNode.getBoundingClientRect === 'function'
          ? Math.ceil(composerNode.getBoundingClientRect().height)
          : CHAT_LOG_MIN_COMPOSER
        const available = Math.max(CHAT_LOG_MIN_HEIGHT, Math.floor(frame.height - above - composerHeight))
        const previous = typeof document !== 'undefined' && document.body !== null && document.body !== undefined
          ? document.body.style.userSelect
          : ''
        dragRef.current = {
          pointerId: event.pointerId,
          startY: event.clientY,
          startHeight: box.height,
          containerHeight: available,
          userSelect: previous,
        }
        if (typeof document !== 'undefined' && document.body !== null && document.body !== undefined) {
          document.body.style.userSelect = 'none'
        }
        // `available` already excludes the live composer height in FLUX (the
        // measured composer includes its own bottom padding). Reserving the
        // legacy 140px a second time capped the log below its starting height,
        // so dragging up could never return the handle to its original bottom.
        setLogHeight(chatLogBounds(available, box.height, 0))
        if (typeof event.currentTarget.setPointerCapture === 'function') {
          try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* pointer already gone */ }
        }
      }
      const moveLogDrag = event => {
        const drag = dragRef.current
        if (drag === null || event === null || event === undefined) return
        if (event.pointerId !== drag.pointerId) return
        setLogHeight(chatLogBounds(drag.containerHeight,
          chatLogDragHeight(drag.startHeight, drag.startY, event.clientY), 0))
      }
      const endLogDrag = event => {
        const drag = dragRef.current
        if (drag === null) return
        if (event !== null && event !== undefined && event.pointerId !== undefined
          && event.pointerId !== drag.pointerId) return
        dragRef.current = null
        restoreBodyUserSelect(drag)
        const target = event === null || event === undefined ? null : event.currentTarget
        if (target !== null && target !== undefined && typeof target.releasePointerCapture === 'function') {
          try {
            if (typeof target.hasPointerCapture !== 'function' || target.hasPointerCapture(event.pointerId)) {
              target.releasePointerCapture(event.pointerId)
            }
          } catch { /* capture already released */ }
        }
      }
      // C4: picking a panel row switches the conversation to the row's chapter
      // first, then retains the session under that chapter's key. A chapter
      // that is not open yet is opened in the other pane (when the split offers
      // the verb), and the one-shot ref below keeps the follow effect from
      // bouncing the conversation back before the layout lists it.
      const pickSessionFromPanel = (row, chapter) => {
        if (row === null || typeof row !== 'object') return
        if (chapter === null || typeof chapter !== 'object') return
        const code = typeof chapter.code === 'string' ? chapter.code : ''
        const mode = typeof row.mode === 'string' ? row.mode : ''
        const sessionId = typeof row.sessionId === 'string' ? row.sessionId : ''
        if (code === '' || mode === '' || sessionId === '' || !CHAT_SLOT_MODES.includes(mode)) return
        if (typeof props.bookId !== 'string' || props.bookId === '') return
        const bookId = props.bookId
        const title = typeof chapter.title === 'string' && chapter.title !== '' ? chapter.title : code
        const nextKey = `${props.bookId}|${code}`
        const open = Array.isArray(props.openChapters) ? props.openChapters : []
        const alreadyOpen = open.some(item => item !== null && typeof item === 'object'
          && item.bookId === bookId && item.code === code)
        pickedChapterRef.current = nextKey
        if (alreadyOpen !== true && typeof props.onOpenChatChapter === 'function') {
          props.onOpenChatChapter({ bookId, code, title })
        }
        setPicked(previous => ({
          ...previous,
          [nextKey]: { ...(previous[nextKey] ?? EMPTY_SLOT_VALUES), [row.mode]: row.sessionId },
        }))
        setChatChapter({ bookId, code, title })
        setTargetKey(chatTargetKey(chapterTarget(bookId, code)))
        setSlot(row.mode)
        setSessionPanelOpen(false)
      }

      // The one entry into an act turn for both explicit doors: the 答疑 guard's
      // 切到习题会话并解答 (its draft moves with it, always into 习题) and a
      // note/exercise page's act (it queues a controlled send into the act's own
      // slot, always 习题: the two answer buttons that used to ask in 答疑 are
      // pane actions since 2026-12-14). Writing the slot here once keeps the
      // invariant the chapter tests pin: no effect or
      // chapter switch may move the user's slot behind their back.
      const beginExerciseTurn = (text, options) => {
        if (text === '') return
        const opts = options !== null && typeof options === 'object' ? options : {}
        const exerciseSlot = chatSlotOf('exercise')
        // A page act carries the slot it answers in; the guard hand-off always
        // moves to 习题 (an absent or unknown slot keeps that old default).
        const actSlot = opts.guard === true
          ? exerciseSlot
          : chatSlotOf(typeof opts.slot === 'string' && opts.slot !== '' ? opts.slot : 'exercise')
        if (opts.guard === true) {
          setGuardText('')
          setGuardKind('')
          pendingSendRef.current = { key: chatKey, slot: exerciseSlot, text }
          writeDraft(exerciseSlot, text)
        } else {
          pendingExerciseRequest.current = {
            key: chatKey,
            slot: actSlot,
            address: typeof opts.address === 'string' ? opts.address : '',
            // S4: the act's own family rides the turn, so its settled answer
            // knows whether it owes the exercise page a 拆解 scaffold.
            kind: typeof opts.kind === 'string' ? opts.kind : '',
            // N2b/N3: the produced page the act came from, carried through the
            // turn so its answer's 「加载习题」 row knows which page to link.
            link: typeof opts.link === 'string' ? opts.link : '',
            // 2026-12-14 (T-107): a request that created its own session waits
            // for exactly that session, never for whatever the slot still shows
            // while the new row is on its way into the session index.
            session: typeof opts.session === 'string' ? opts.session : '',
            text,
            // B7: the queued act this request came from. The send spends
            // exactly that click when it settles, never a newer one that
            // arrived while the turn was in flight.
            act: opts.act !== null && typeof opts.act === 'object' ? opts.act : null,
          }
          setHtmlActionRevision(value => value + 1)
        }
        setSlot(actSlot)
      }

      // boss 2026-12-12 22:1x: 切到习题会话并解答 moves the guarded draft into
      // the 习题 slot's own draft and asks for that slot; the send happens when
      // the slot's conversation is actually retained (the ref above), never on
      // a guessed delay. The 习题 slot may still need its automatic create, and
      // the pending text waits in its draft until then.
      const moveGuardToExercise = () => beginExerciseTurn(guardText, { guard: true })

      // N6b-3 follow-up: 拆解 from a note/exercise page. Only an act from the
      // chapter this conversation is on is taken, because an address is
      // chapter-local and a cross-chapter one would write into the wrong
      // notebook (warn, no UI). 2026-12-14 (片 B): 按例子的证明 / 检验理解 are
      // pane actions now and never reach this listener.
      //
      // B7 (boss 2026-12-13): the page layer parks the act in this chapter's
      // queue *before* it announces it, so the announcement is only a wake-up
      // call for a pane that is already mounted — the act is spent when it is
      // actually sent, never here, and a pane that mounts after the click reads
      // the same queue in the effect below.
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onHtmlAction = event => {
          const detail = event === null || typeof event !== 'object' ? null : event.detail
          if (detail === null || typeof detail !== 'object') return
          // 2026-12-14 (T-105): the 在答疑里看 nudge. The focus store is read by
          // the effect below; this only makes a chat that is already the lit tab
          // re-run it.
          if (detail.action === 'open-chat') {
            setFocusRevision(value => value + 1)
            return
          }
          // 2026-12-14 (T-111): the picker's submit is not a bridge chat act,
          // but it is this chat's turn; the turn list is the one gate for both.
          if (!HTML_ACT_TURN_ACTIONS.has(detail.action)) return
          if (!htmlActionInChapter(detail, chatChapter)) {
            if (typeof console !== 'undefined' && typeof console.warn === 'function') {
              console.warn(`[pdfdesk:html-action] ignored act from ${String(detail.bookId)}/${String(detail.code)}; this chat is on ${chatChapter.bookId}/${chatChapter.code}`)
            }
            return
          }
          if (peekChatAct(chatChapter.bookId, chatChapter.code) === null) return
          setHtmlActionRevision(value => value + 1)
        }
        window.addEventListener(HTML_ACTION_EVENT, onHtmlAction)
        return () => window.removeEventListener(HTML_ACTION_EVENT, onHtmlAction)
      }, [chatChapter.bookId, chatChapter.code])

      // B7: the queue is read here, not in the announcement above, so an act
      // parked before this pane existed is still delivered — after a chat is
      // opened for it, after the tab it belongs to is lit again, or after a
      // remount. It waits in the queue while the pane cannot send: the act's own
      // slot moves first (the click's only slot write), then the chapter's
      // prefix gate and that slot's own conversation decide when the request
      // becomes sendable, and every one of those states re-runs this effect.
      // Nothing here waits on a timer, and nothing is dropped for being early.
      useEffect(() => {
        const act = peekChatAct(chatChapter.bookId, chatChapter.code)
        if (act === null) {
          armedAct.current = null
          setActNotice('')
          return
        }
        // The workspace gate (C2b) holds this chapter's automatic create back.
        // The prefix card and the empty-slot bubble already say what is missing;
        // only a chosen workspace stands between the act's slot and its first
        // session, so that one case repeats the page's existing sentence.
        const needsWorkspace = workspaceReady !== true && prefixAction === 'session'
        setActNotice(needsWorkspace ? format('workspaceRequired') : '')
        if (armedAct.current !== null && armedAct.current.id === act.id) return
        const text = htmlActRequest(act)
        if (text === '') {
          // An act that can never become a request is spent instead of parked
          // forever: the bridge already refuses these, so this is a guard.
          takeChatAct(act.bookId, act.code)
          return
        }
        const address = addressIdOf(act.address)
        const slot = htmlActSlotOf(act.action, address)
        // S4: only the 拆解 family owes the page a scaffold write; the kind
        // travels with the turn instead of being re-derived from the answer.
        const kind = htmlActKindOf(act.action, address).kind
        // N2b/N3: the page the act came from (validated by the bridge), kept for
        // the answer's 「加载习题」 row. An act without one keeps it empty.
        const link = typeof act.link === 'string' ? act.link : ''
        const startTurn = () => {
          armedAct.current = { id: act.id, bookId: act.bookId, code: act.code }
          beginExerciseTurn(text, { address, act: armedAct.current, slot, kind, link })
        }
        // 2026-12-14 (T-107): the 习题产物 button (「去习题会话生成」) opens a **new**
        // 习题 conversation. The slot's current session may hold an attachment
        // problem or an earlier round; answering the book's exercises inside it
        // made the model re-solve the attachment instead. The dialog is created
        // first; the request is only queued once it exists, so a refused create
        // can never fall back into the old conversation. A slot with no session
        // keeps the normal auto-create path.
        //
        // 2026-12-14 (T-111): the 习题 picker's submit (`exercise-solution`) takes
        // the same door for the same reason — one press is one group of problems
        // in its own conversation, never a continuation of the attachment round.
        const exerciseSlot = chatSlotOf('exercise')
        const exerciseRows = Array.isArray(slotSessions[exerciseSlot]) ? slotSessions[exerciseSlot] : []
        // 2026-12-14 (T-121): a 拆解 is a new question about the exercise, not a
        // follow-up on what the previous solution turn said. Every scaffold
        // click opens its own 习题 conversation, like the solver and the old
        // product request did (T-107).
        const needsFreshSession = exerciseActNeedsFreshSession({
          kind,
          effectiveId,
          hasRows: exerciseRows.length > 0,
          messageCount: view.messages.length,
          knownBlank: reusableBlankSessions.has(effectiveId),
          running: face !== null && face !== undefined && face.running === true,
          sending: sending === true || sendingRef.current === true,
          pendingRequest: pendingExerciseRequest.current !== null,
          pendingTurn: pendingKeyRef.current !== ''
            && pendingKeyRef.current === `${chatKey}|${exerciseSlot}|${effectiveId}`,
        })
        if (needsFreshSession && typeof prefix.create === 'function') {
          armedAct.current = { id: act.id, bookId: act.bookId, code: act.code }
          // One solve is one dedicated fresh conversation. `wait` serializes
          // this explicit create behind a just-started automatic blank one;
          // the blank is then no longer selected because onCreated picks this
          // new id, and the prompt below waits for exactly this session.
          void prefix.create('session', exerciseSlot, { fresh: true, wait: true }).then(id => {
            if (id === '') {
              if (armedAct.current !== null && armedAct.current.id === act.id) armedAct.current = null
              return
            }
            beginExerciseTurn(text, { address, act: { id: act.id, bookId: act.bookId, code: act.code }, slot, kind, link, session: id })
          }).catch(reason => {
            if (typeof console !== 'undefined' && typeof console.warn === 'function') {
              console.warn(`[pdfdesk:exercise-ask] new session failed: ${errorTextOf(reason)}`)
            }
            if (armedAct.current !== null && armedAct.current.id === act.id) armedAct.current = null
          })
          return
        }
        startTurn()
      }, [chatChapter.bookId, chatChapter.code, htmlActionRevision, workspaceReady, prefixAction])

      /**
       * Spend the queued act the controlled send just came from.
       *
       * Called when the turn settles, whichever way it settled: a delivered act
       * is one turn, and a refused one must not fire again on the next mount.
       * The drop names the act's id, so a newer click that arrived while this
       * one was in flight stays parked for its own turn.
       * @param {{ id: number, bookId: string, code: string } | null} act - the act the request carried.
       * @returns {void}
       */
      const spendAct = act => {
        if (act === null || typeof act !== 'object') return
        const armed = armedAct.current
        if (armed !== null && armed.id === act.id) armedAct.current = null
        dropChatAct(act.bookId, act.code, act.id)
        // The next click may already be queued behind this one. Reading a
        // newer head is driven by the revision, not by a timer or a later
        // unrelated state change.
        setHtmlActionRevision(value => value + 1)
      }

      // A solve may open its own fresh conversation while the previous one is
      // still writing. The visible pane owns its session; when this pane
      // leaves a session, a small retention watcher takes over only if that
      // session still owes a solution fence. Returning stops the watcher and
      // lets the normal visible effect adopt the pending write again.
      useEffect(() => {
        const id = effectiveId
        if (id === '') return undefined
        activeChatSessionCounts.set(id, (activeChatSessionCounts.get(id) ?? 0) + 1)
        awaySolutionWrites.stop(id)
        return () => {
          const remaining = (activeChatSessionCounts.get(id) ?? 1) - 1
          if (remaining > 0) {
            activeChatSessionCounts.set(id, remaining)
            return
          }
          activeChatSessionCounts.delete(id)
          awaySolutionWrites.watch(id)
        }
      }, [effectiveId])

      useEffect(() => {
        setView(emptyChatView())
        setFace(null)
        faceRef.current = null
        setOpenError('')
        setSendError('')
        setSending(false)
        sendingRef.current = false
        const id = effectiveId
        if (id === '') return undefined
        const service = sessionService()
        if (service === null || service === undefined || typeof service.retain !== 'function') {
          setOpenError('sessions.retain is unavailable')
          return undefined
        }
        let reference = null
        try {
          reference = service.retain(id, { source: 'controllerOperation' })
        } catch (reason) {
          setOpenError(errorTextOf(reason))
          return undefined
        }
        let cancelled = false
        let released = false
        let stopEvents = null
        let stopFace = null
        // A retain is released exactly once, whether the effect unmounts or
        // `ready` rejects. `release` itself is idempotent.
        const release = () => {
          if (released) return
          released = true
          for (const stop of [stopEvents, stopFace]) {
            if (typeof stop !== 'function') continue
            try { stop() } catch { /* source already closed */ }
          }
          faceRef.current = null
          try { reference.release() } catch { /* already released */ }
        }
        reference.ready.then(binding => {
          if (cancelled) return
          if (binding === null || binding === undefined) {
            setOpenError('empty session binding')
            release()
            return
          }
          const session = binding.session
          faceRef.current = session
          const paintWindow = () => {
            try {
              // The 拆解/检验 turn's own user message is hidden here: it is a
              // normal `source.kind === 'user'` row, so only the exact text the
              // controlled entry recorded can pick it out.
              setView(hideInjectedUserMessage(chatMessages(binding.eventSource.getSnapshot()), hiddenRequest.current))
            } catch (reason) {
              setOpenError(errorTextOf(reason))
            }
          }
          const paintFace = () => {
            try {
              setFace(session.getSnapshot())
            } catch { /* a removed session stops reporting; the window still renders */ }
          }
          // Subscribe before the initial paint: an append between the paint and
          // the subscription would otherwise be invisible until the next one.
          try { stopEvents = binding.eventSource.subscribe(paintWindow) } catch { /* no source */ }
          try { stopFace = session.subscribe(paintFace) } catch { /* no face */ }
          paintWindow()
          paintFace()
        }).catch(reason => {
          if (!cancelled) setOpenError(errorTextOf(reason))
          // `ready` rejecting still owes a release; cleanup may be much later.
          release()
        })
        return () => {
          cancelled = true
          release()
        }
      }, [effectiveId])

      // The slot (and its session) keeps its reading position across switches,
      // and the position lives in the module map because a tab remount throws
      // the old ref away. Every content change re-applies it: at the bottom it
      // follows the newest line, anywhere else it holds the remembered offset
      // (which the reader's own scroll event just updated). A fresh list has no
      // entry yet, so it opens at its newest line. That is also why a delayed
      // window restore works: the first paint is empty, and the effect runs
      // again when the messages arrive.
      useEffect(() => {
        const node = listRef.current
        if (node === null || node === undefined) return
        const remembered = chatScrolls.get(scrollKey)
        if (remembered === undefined || remembered.atBottom === true) {
          node.scrollTop = node.scrollHeight
          chatScrolls.set(scrollKey, { top: node.scrollTop, atBottom: true })
          return
        }
        node.scrollTop = remembered.top
      }, [scrollKey, view.messages, view.streaming, pendingSince])

      // 2026-12-14 (T-105): a Q&A card's 「在答疑里看」 link. The page layer parked
      // the card's address and revealed this chat. 2026-12-15: a locate-inserted
      // answer only gets its `data-address` once the notebook probe returns its
      // stored qa block, so `notebook` is a dependency and a miss does not spend
      // the parked focus. Only a real matching row is taken and scrolled — never
      // a guessed last answer when the address has no row yet.
      useEffect(() => {
        const address = peekChatFocus(chatChapter.bookId, chatChapter.code)
        if (address === '') return
        if (activeSlot !== chatSlotOf('qa')) {
          setSlot(chatSlotOf('qa'))
          return
        }
        if (effectiveId === '' || view.messages.length === 0) return
        const node = listRef.current
        if (node === null || node === undefined) return
        let target = null
        const rows = node.querySelectorAll('li[data-address]')
        for (let index = 0; index < rows.length; index += 1) {
          if (rows[index].getAttribute('data-address') === address) target = rows[index]
        }
        if (target === null) return
        takeChatFocus(chatChapter.bookId, chatChapter.code, address)
        if (typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ block: 'center' })
        }
      }, [chatChapter.bookId, chatChapter.code, activeSlot, slot, effectiveId, view.messages, focusRevision, notebook, listRef])

      // B: only a settled message with a formula needs KaTeX. Streaming rows
      // stay plain text, so a live answer never asks for the loader; the final
      // durable message (which replaces it) does, once. The N3 card fence is a
      // protocol block, so its JSON never counts as a formula source.
      const wantsMath = useMemo(
        () => view.messages.some(message => message.streaming !== true
          && typeof message.text === 'string' && stripCardFence(message.text).includes('$')),
        [view.messages],
      )
      useEffect(() => {
        if (wantsMath !== true) return undefined
        let alive = true
        void loadKatex().then(loaded => {
          if (alive) setKatex(loaded ?? null)
        }).catch(() => {})
        return () => { alive = false }
      }, [wantsMath])

      /**
       * Open one attachment's address: a question jumps the chapter PDF to its
       * physical page (the workspace's onOpenPage when one is supplied, so the
       * visible split pane moves; without it the shared page writer is the
       * fallback); an artifact opens the product its stem names, the HTML
       * screen page first and the PDF second (both through the same tab the
       * artifacts panel draws); a quote goes back to where the passage sits —
       * its page when the caller knew one, otherwise the workspace's address
       * jump (the same one a clicked `#addr-…` link uses). A product the chapter
       * no longer has is a no-op, because a guessed tab would show the wrong
       * document, and a quote with no address is not a link at all (the row
       * renders as text).
       * @param {object} attachment - one `{ kind, id, label, payload }`.
       * @returns {void}
       */
      const openAttachment = attachment => {
        if (attachment === null || typeof attachment !== 'object') return
        const payload = attachment.payload !== null && typeof attachment.payload === 'object' ? attachment.payload : {}
        const page = Math.round(Number(payload.page))
        const pageTarget = {
          onOpenPage: props.onOpenPage,
          bookId: chatChapter.bookId,
          code: chatChapter.code,
          title: chatChapter.title,
        }
        if (attachment.kind === 'question' && Number.isFinite(page) && page > 0) {
          openAttachmentPage(page, pageTarget)
          return
        }
        if (attachment.kind === 'quote') {
          if (Number.isFinite(page) && page > 0) {
            openAttachmentPage(page, pageTarget)
            return
          }
          const address = typeof payload.address === 'string' ? payload.address.trim() : ''
          if (address === '') return
          if (typeof props.onOpenAddress === 'function') {
            props.onOpenAddress(props.paneIndex, address, 'note', chatChapter.bookId, chatChapter.code)
          }
          return
        }
        if (attachment.kind === 'artifact') {
          const product = artifactProductOf(products, payload.stem)
          if (product !== null) openChatProduct(product)
        }
      }

      /**
       * Send the draft into the retained face; the event stream paints it.
       *
       * boss 2026-12-12 22:1x: a 答疑 draft is classified first. `exercise` is
       * not sent — the text stays in `guardText` and the pane asks under the
       * messages instead, so a Q&A conversation is not turned into a solver.
       * `bypass` (the guard's own 是的 button, the 习题 preset) skips the call,
       * and a classifier failure is `other`, so the send goes on.
       * @param {{ text?: string, bypass?: boolean, longform?: 'outline', internal?: boolean }} [options] - the confirmed text, whether the gate already asked, the 长文·脉络 turn, and a hidden system follow-up (raw prompt, no draft/target/fence reminder).
       * @returns {Promise<boolean | undefined>} `true` when the turn was handed to the
       *   session; every other exit is falsy (the controlled 拆解/检验 entry reads it).
       */
      const sendDraft = async options => {
        // The prefix gate is also enforced here: Enter and a stray click on the
        // old send button must never bypass the placeholder.
        if (prefixLocked) return
        const opts = options !== null && typeof options === 'object' ? options : {}
        const internal = opts.internal === true
        const session = faceRef.current
        const text = (typeof opts.text === 'string' ? opts.text : (draftValues[activeSlot] ?? '')).trim()
        if (text === '' || sendingRef.current === true) return
        if (session === null || session === undefined || typeof session.prompt !== 'function') return
        // Any new reader send ends a pending 长文 follow-up: the next answer
        // after it is not the outline answer the flow was waiting for. The
        // hidden detail follow-up itself is `internal` and keeps the flow.
        if (!internal) setLongformFlow(null)
        // The chips are visible only in the composer. Their addresses ride
        // ahead of the prompt; `chatMessages` strips the block from the user
        // row and keeps the parsed list for its quote line, so the bubble body
        // still holds only the words the reader typed.
        const attached = attachments
        // The latch is taken before the await: a second Enter must neither
        // classify twice nor slip a second prompt past the guard. The composer
        // shows its 发送中… state while the classification is in flight, and
        // only a confirmed continuation reaches the send below.
        let overviewTurn = false
        if (!internal && chatGuardNeeded({ slot: activeSlot, text, bypass: opts.bypass })) {
          sendingRef.current = true
          setSending(true)
          setSendError('')
          setScaffoldNotice('')
          try {
            const kind = await classifyChatIntent(text)
            if (!mounted.current) return
            if (kind === 'exercise' || kind === 'longform') {
              setGuardText(text)
              setGuardKind(kind)
              return
            }
            overviewTurn = kind === OVERVIEW_INTENT
          } finally {
            sendingRef.current = false
            if (mounted.current) setSending(false)
          }
        }
        // The qa slot also re-states the card fence: an old conversation's
        // frozen system prompt predates it (see FENCE_REMINDER above). The
        // chapter-problem overview is its own one-turn contract instead of the
        // ordinary short-answer reminder; other qa turns keep the old shape.
        const ordinaryPrompt = promptWithFenceReminder(
          promptWithAttachments(chatPromptText(text, target), attached),
          activeSlot,
          { vary: opts.longform !== 'outline' && !overviewTurn, overview: overviewTurn },
        )
        // The confirmed 长文·脉络 turn: ordinary qa style + fence, with one
        // per-turn hint only (never in the frozen seed), so the next sends
        // return to the ordinary answer without any session state. The raw
        // hidden follow-up (`internal`) is sent as written: no fence reminder,
        // no target line and no attachments.
        const promptText = internal
          ? text
          : (opts.longform === 'outline' ? longformOutlinePrompt(ordinaryPrompt) : ordinaryPrompt)
        if (promptText === '') return
        // The answer arrives after `await`; the chapter (and slot) the text was
        // sent from must be the one whose draft is cleared, not the one the
        // user happens to be looking at when the prompt resolves.
        const writeKey = chatKey
        const writeSlot = activeSlot
        const writeSessionId = effectiveId
        const writeBookId = chatChapter.bookId
        const writeCode = chatChapter.code
        sendingRef.current = true
        setSending(true)
        setSendError('')
        setScaffoldNotice('')
        // boss 2026-12-11 11:5x: the list ends with a stopwatch from the moment
        // the prompt is accepted until this send's first stream/message arrives.
        // The baseline is captured first so an answer from an older turn can
        // never stand in for the new one. boss 2026-12-12: the same instant
        // starts the streaming row's clock, which outlives the first chunk.
        const writingStarted = Date.now()
        pendingBaseRef.current = chatPendingBaseline(view)
        const pendingBase = pendingBaseRef.current
        pendingKeyRef.current = `${writeKey}|${writeSlot}|${effectiveId}`
        pendingRowKeyRef.current = `turn:${writeKey}|${writeSlot}|${effectiveId}|${writingStarted}`
        turnAwaitingFinalRef.current = true
        // Arm the one-shot follow-up for a confirmed 长文 outline turn. It is
        // accepted only when `session.prompt` agrees (below); until then the
        // settle effect ignores it. A follow-up is only ever sent in the exact
        // conversation that armed it, in the qa slot.
        let flowStarted = null
        if (!internal && opts.longform === 'outline' && writeSlot === chatSlotOf('qa') && effectiveId !== '') {
          flowStarted = {
            chatKey: writeKey,
            slot: writeSlot,
            session: effectiveId,
            baselineKey: pendingBase.key,
            baselineCount: pendingBase.count,
            baselineTurnEnd: pendingBase.turnEndSeq,
            phase: 'outline',
            accepted: false,
          }
          setLongformFlow(flowStarted)
        }
        // The start also lives at module level: a tab switch unmounts this body,
        // and the next mount adopts this very instant for the streaming row.
        chatTurnStarts.set(pendingKeyRef.current, writingStarted)
        writingStartedRef.current = writingStarted
        writingSeenRunningRef.current = false
        setWritingSeconds(0)
        setPendingElapsed(0)
        setPendingSince(writingStarted)
        try {
          const result = await session.prompt([{ type: 'text', text: promptText }], 'queue')
          if (result === null || result === undefined || result.ok !== true) {
            if (mounted.current) {
              clearPending()
              if (flowStarted !== null && longformFlow.current === flowStarted) setLongformFlow(null)
              if (internal && longformFlow.current !== null) setLongformFlow(null)
              setSendError(errorTextOf(result === null || result === undefined ? 'no prompt result' : result.error))
            }
            return false
          }
          // The prompt was accepted, so this conversation is no longer a
          // blank the next solve may reuse (even if this pane unmounted).
          forgetReusableBlankSession(writeSessionId)
          // The prompt was accepted. If this pane unmounted meanwhile, the
          // detached-solution watcher now owns the pending write; report the
          // acceptance so its caller does not erase pendingAnswerWrites.
          if (!mounted.current) return true
          if (flowStarted !== null && longformFlow.current === flowStarted) {
            flowStarted.accepted = true
            setLongformRevision(value => value + 1)
          }
          // No optimistic row: the accepted `user/message` arrives through the
          // event source, so the list cannot show the same text twice. Only the
          // sent text is cleared; something typed while it was in flight stays.
          setDrafts(previous => {
            const values = previous[writeKey] ?? EMPTY_SLOT_VALUES
            if ((values[writeSlot] ?? '').trim() !== text) return previous
            // The sent badges are consumed with the text: a later turn starts
            // with an empty composer, not with yesterday's questions.
            const cleared = { ...values, [writeSlot]: '', [attachmentDraftKey(writeSlot)]: [] }
            // The send consumed the draft, so storage drops it with the state;
            // the same guard keeps text typed while it was in flight.
            writeDrafts(writeBookId, writeCode, cleared)
            return { ...previous, [writeKey]: cleared }
          })
          // The one success signal the controlled 拆解/检验 entry reads; every
          // other exit stays falsy, so a refused send can clear its records.
          return true
        } catch (reason) {
          clearPending()
          if (flowStarted !== null && longformFlow.current === flowStarted) setLongformFlow(null)
          if (internal && longformFlow.current !== null) setLongformFlow(null)
          if (mounted.current) setSendError(errorTextOf(reason))
        } finally {
          sendingRef.current = false
          if (mounted.current) setSending(false)
        }
      }

      // boss 2026-12-12 22:1x: the 切到习题会话并解答 hand-off fires here, once
      // the exercise slot owns a retained conversation (`face`) and no send is
      // in flight. The value is consumed before the send, so a re-render cannot
      // send it twice; a still-empty slot (its automatic create is running) or
      // another slot leaves it waiting.
      useEffect(() => {
        const pending = pendingSendRef.current
        if (pending === null) return
        if (pending.key !== chatKey || pending.slot !== activeSlot) return
        if (effectiveId === '' || faceRef.current === null || face === null) return
        if (sendingRef.current === true) return
        pendingSendRef.current = null
        void sendDraft({ bypass: true, text: pending.text })
      }, [chatKey, activeSlot, effectiveId, face, sending])

      // 长文·细节 automatic follow-up: one hidden instruction after the
      // confirmed 脉络 answer has settled. The flow was armed by the accepted
      // outline send; it is one-shot (phase moves `outline` → `sending` →
      // `done` or is dropped) and only fires for the exact conversation, slot,
      // chapter and idle state it was armed in. A manual send, a stop, a
      // failed turn or a switch clears it (see `sendDraft`, `stopRun` and the
      // session/slot effect). The follow-up is raw (`internal`), so it carries
      // neither the qa fence reminder nor the reader's attachments/target.
      useEffect(() => {
        const flow = longformFlow.current
        if (flow === null || face === null || face === undefined) return
        const matches = flow.chatKey === chatKey && flow.slot === activeSlot && flow.session === effectiveId
        const failed = typeof face.lastAgentError === 'string' && face.lastAgentError !== ''
        const decision = longformFollowupDecision(flow, {
          matches,
          busy: sendingRef.current === true || sending === true,
          running,
          sending,
          prefixLocked,
          failed,
          view,
        })
        if (decision.flow !== flow) setLongformFlow(decision.flow)
        if (decision.send !== true) return
        const sendingFlow = decision.flow
        void sendDraft({ bypass: true, internal: true, text: longformDetailPrompt() }).then(ok => {
          if (longformFlow.current !== sendingFlow) return
          setLongformFlow(ok === true ? { ...sendingFlow, phase: 'done' } : null)
        })
      }, [longformRevision, chatKey, activeSlot, effectiveId, face, running, sending, view, prefixLocked])

      // A missed render must not strand the flow: while one is pending (and
      // for one tick after the `done` record), bump the revision on a timer so
      // the decision above re-runs against fresh live state. The decision is
      // one-shot (`phase` moves to `sending`/`done`), so re-checking cannot
      // send the detail twice. This is the belt to the effect's braces: the
      // first real session ended at turn/end completed but only ever produced
      // the outline answer.
      useEffect(() => {
        const flow = longformFlow.current
        if (flow === null || flow === undefined) return undefined
        if (flow.phase === 'done') return undefined
        const timer = setInterval(() => setLongformRevision(value => value + 1), 700)
        return () => clearInterval(timer)
      }, [longformRevision])

      // A flow belongs to one conversation: switching chapter, slot or
      // session retires it instead of letting it fire into a different one.
      useEffect(() => {
        const flow = longformFlow.current
        if (flow !== null && (flow.chatKey !== chatKey || flow.slot !== activeSlot || flow.session !== effectiveId)) {
          setLongformFlow(null)
        }
      }, [chatKey, activeSlot, effectiveId])

      // N6b-3 follow-up: the queued 拆解 request fires here, once the act's own
      // slot owns a retained conversation and the prefix gate is open. The
      // request is consumed before the send, and the exact prompt text
      // is recorded first so the runtime's own `user/message` can be hidden by
      // text. A refused prompt clears both records: nothing may hide a later
      // real message, and no failed turn may write a card.
      useEffect(() => {
        const pending = pendingExerciseRequest.current
        if (pending === null) return
        if (pending.key !== chatKey || activeSlot !== chatSlotOf(pending.slot)) return
        // T-107: a request that created its own session is sent only in that
        // session — the slot may still paint the previous one for a frame while
        // the new session row travels into the index.
        if (typeof pending.session === 'string' && pending.session !== '' && effectiveId !== pending.session) return
        if (effectiveId === '' || faceRef.current === null || face === null) return
        if (sendingRef.current === true || prefixLocked) return
        pendingExerciseRequest.current = null
        const hiddenText = chatPromptText(pending.text, target)
        if (hiddenText === '') return
        const hidden = { text: hiddenText, droppedKey: '', dropped: false }
        hiddenRequest.current = hidden
        const baselineKey = lastAnswerKey
        setAutoCard({
          address: pending.address,
          kind: pending.kind,
          link: pending.link,
          slot: pending.slot,
          bookId: chatChapter.bookId,
          code: chatChapter.code,
          baselineKey,
          session: effectiveId,
        })
        void sendDraft({ bypass: true, text: pending.text }).then(ok => {
          // B7: this turn's queued act is spent whichever way it settled.
          spendAct(pending.act)
          if (ok === true) return
          if (hiddenRequest.current === hidden) hiddenRequest.current = null
          if (autoCard.current !== null && autoCard.current.baselineKey === baselineKey
            && autoCard.current.address === pending.address) setAutoCard(null)
        })
      }, [chatKey, activeSlot, effectiveId, face, sending, prefixLocked, target, lastAnswerKey, htmlActionRevision])

      /** Stop the retained session's running turn. */
      const stopRun = async () => {
        const session = faceRef.current
        if (session === null || session === undefined || typeof session.cancel !== 'function') return
        // A stopped 脉络 answer must not be followed by the automatic detail
        // turn: the reader interrupted this flow.
        setLongformFlow(null)
        setSendError('')
        clearPending()
        try {
          const result = await session.cancel()
          if (!mounted.current) return
          if (result !== null && result !== undefined && result.ok !== true) {
            setSendError(errorTextOf(result.error))
          }
        } catch (reason) {
          if (mounted.current) setSendError(errorTextOf(reason))
        }
      }

      // C3: the status line's numbers. The hook is unconditional (empty ids are
      // handled inside it) and polls only while this turn is running. The last
      // row's key is the hook's extra trigger: the turn's settled events can
      // land after the read taken the instant `running` flipped false, and that
      // missing second read is what left the step count one behind.
      const lastMessageKey = view.messages.length === 0
        ? ''
        : String(view.messages[view.messages.length - 1].key ?? '')
      const chatStatus = useChatContext(effectiveId, running, lastMessageKey)
      // C4: the panel's per-row context lookup reads the ref cache only; the
      // revision makes a landed read repaint the open panel once.
      const contextOf = useMemo(() => sessionId => {
        if (typeof sessionId !== 'string' || sessionId === '') return null
        return contextCache.current.get(sessionId) ?? null
      }, [contextRevision])
      // C4: the conversation shown in the switcher row; the full title is in its
      // `title` attribute, the visible one is ellipsised by the pane width.
      const currentSessionTitle = sessionRow === null ? '' : (sessionRow.title === '' ? sessionRow.id : sessionRow.title)
      const statusError = openErrorOf(face)
      const promptFailure = face !== null && face !== undefined && face.promptError !== null
        && typeof face.promptError === 'object' && face.promptError.op === 'send'
        ? errorTextOf(face.promptError.error)
        : ''
      const shownOpenError = openError !== '' ? openError : statusError
      const shownSendError = sendError !== '' ? sendError : promptFailure
      const agentError = face !== null && face !== undefined && typeof face.lastAgentError === 'string'
        ? face.lastAgentError
        : ''

      // FLUX's index rail is fed only by real workspace data: the chapter code
      // supplies the blue number, the chapter title is the heading, and the
      // chapter / target / session controls keep their existing verbs.
      const chapterOptions = chatChapterOptions(props.openChapters, chatChapter, baseChapter)
      const chapterTitle = typeof chatChapter.title === 'string' && chatChapter.title !== ''
        ? chatChapter.title
        : (typeof chatChapter.code === 'string' && chatChapter.code !== '' ? chatChapter.code : format('chatTabLabel'))
      const chapterNum = chatChapterNumber(chatChapter.code)
      const knownBookTitle = chatKey === `${props.bookId}|${props.code}` && typeof props.bookTitle === 'string'
        ? props.bookTitle.trim()
        : ''
      const chapterPicker = chapterOptions.length === 0
        ? h('span', { className: 'md-flux-select-wrap' },
          h('span', { className: 'md-flux-static-value', title: chapterTitle }, chapterTitle))
        : h('span', { className: 'md-flux-select-wrap' },
          h('select', {
            className: 'md-flux-select',
            'aria-label': format('chatChapter'),
            title: format('chatChapter'),
            value: `${chatChapter.bookId}|${chatChapter.code}`,
            onChange: event => {
              const chosen = chapterOptions.find(item => `${item.bookId}|${item.code}` === event.target.value)
              if (chosen === undefined) return
              // A manual switch spends any pending panel-pick pass.
              pickedChapterRef.current = null
              setChatChapter({ ...chosen })
              setTargetKey(chatTargetKey(chapterTarget(chosen.bookId, chosen.code)))
            },
          }, chapterOptions.map(item => h('option', {
            key: `${item.bookId}|${item.code}`,
            value: `${item.bookId}|${item.code}`,
          }, item.title))),
          h('span', { className: 'md-flux-caret', 'aria-hidden': 'true' }, '▾'))
      const chapterField = h('label', { className: 'md-flux-field md-flux-chapter-field' },
        h('span', { className: 'md-flux-field-label' },
          format('chatChapter'),
          h('b', { 'aria-hidden': 'true' }, 'CHAPTER')),
        chapterPicker)
      const referenceField = h('label', { className: 'md-flux-field md-flux-reference-field' },
        h('span', { className: 'md-flux-field-label' },
          format('chatTarget'),
          h('b', { 'aria-hidden': 'true' }, 'REFERENCE')),
        h('span', { className: 'md-flux-select-wrap' },
          h('select', {
            className: 'md-flux-select',
            'aria-label': format('chatTarget'),
            title: format('chatTarget'),
            value: chatTargetKey(target),
            onChange: event => setTargetKey(event.target.value),
          }, targets.map(item => h('option', {
            key: chatTargetKey(item),
            value: chatTargetKey(item),
          }, chatTargetLabel(item)))),
          h('span', { className: 'md-flux-caret', 'aria-hidden': 'true' }, '▾')))
      const sessionShown = currentSessionTitle !== ''
        ? currentSessionTitle
        : (rows.length === 0
          ? format('chatNoSessions', { mode: format(slotSpec.labelKey) })
          : format('chatSelectSession'))
      const sessionControlLabel = currentSessionTitle === ''
        ? format('chatSelectSession')
        : `${format('chatSelectSession')}: ${currentSessionTitle}`
      const sessionField = h('button', {
        type: 'button',
        className: 'md-flux-session-field',
        title: sessionControlLabel,
        'aria-label': sessionControlLabel,
        'aria-expanded': sessionPanelOpen ? 'true' : 'false',
        onClick: () => setSessionPanelOpen(true),
      },
        h('span', { className: 'md-flux-field-label' },
          format('chatSelectSession'),
          h('b', { 'aria-hidden': 'true' }, 'SESSION')),
        h('span', { className: 'md-flux-session-line' },
          h('span', { className: 'md-flux-session-name', title: sessionShown }, sessionShown),
          h('span', { className: 'md-flux-session-caret', 'aria-hidden': 'true' }, '▾')))
      const contextBar = h('div', { className: 'md-flux-context' },
        h('div', { className: 'md-flux-index', 'aria-hidden': 'true' },
          h('strong', null, chapterNum),
          h('small', null, 'CHAPTER')),
        h('div', { className: 'md-flux-fields' }, chapterField, referenceField),
        sessionField)
      const threadHead = h('div', { className: 'md-flux-thread' },
        h('div', { className: 'md-flux-thread-copy' },
          h('p', { className: 'md-flux-kicker', title: knownBookTitle === '' ? undefined : knownBookTitle },
            knownBookTitle === '' ? format('chatTabLabel') : knownBookTitle),
          h('h1', { className: 'md-flux-title', title: chapterTitle }, chapterTitle)),
        h('span', { className: 'md-flux-mode-tag' }, format(slotSpec.labelKey)))

      // C3: one status line: this turn's steps and rate, the session's token
      // total and cache share, and the context ring. The old title/运行中 row is
      // gone on purpose — the title lives in the switcher row above.
      const status = h(ChatStatusBar, {
        data: chatStatus,
        running,
        labels: {
          steps: format('chatStatusSteps'),
          counts: format('chatStatusCounts'),
          tokens: format('chatStatusTokens'),
          cache: format('chatStatusCache'),
          context: format('chatStatusContext'),
        },
      })

      // While the prefix gate is on, the send/stop slot becomes one build action:
      // 新建前缀与 OCR (shared base only) / 新建<模式>会话 (this slot's branch) /
      // 重试 / 正在建立…. The textarea stays editable, so a draft typed during
      // the build is kept. The centered CTA below renders this exact button —
      // same label, disabled flag and click — so the gate never grows a second
      // verb, and a status-retry still re-reads instead of spending tokens.
      const prefixButtonProps = {
        type: 'button',
        disabled: prefix.building === true || !prefixCallbackReady,
        onClick: () => {
          // A failed *status read* retries the read; only a failed build goes
          // back through the charged create path.
          if (prefixKind === 'status') {
            void prefix.reload()
            return
          }
          void prefix.create(prefixKind, activeSlot).then(id => {
            if (prefixKind === 'session') markReusableBlankSession(id)
          })
        },
      }
      const prefixButtonLabel = prefixAction === 'building'
        ? format('chatPrefixBuilding')
        : prefixAction === 'retry'
          ? format('chatPrefixRetry')
          : prefixAction === 'session'
            ? format('chatPrefixSession', { mode: format(slotSpec.labelKey) })
            : format('chatPrefixCreate')
      const prefixButton = h('button', { ...prefixButtonProps, className: 'md-btn md-btn-small' }, prefixButtonLabel)

      // boss 2026-12-12 22:1x: the gate before any conversation is one centered
      // card instead of a bubble, so the message area shows the one action that
      // opens this chapter for chatting and nothing else. It is UI only: never a
      // message, never history, never a model turn.
      const prefixCtaShown = chatPrefixCtaVisible(prefixAction, {
        ready: prefix.status !== null && prefix.status !== undefined && prefix.status.prefix === 'ready',
        failureKind: retryKind,
      })
      const prefixCta = prefixCtaShown
        ? h('li', {
          'data-prefix': prefixAction,
          'data-role': 'assistant',
          className: view.messages.length === 0
            ? 'md-flux-entry md-flux-prefix is-center'
            : 'md-flux-entry md-flux-prefix',
        },
          h('div', { className: 'md-flux-prefix-card' },
            h('strong', null, format('chatPrefixCtaTitle')),
            h('p', null, format('chatPrefixMissing')),
            h('p', null, format('prefixWaitHint')),
            prefixAction === 'building' && prefix.status !== null && prefix.status !== undefined && prefix.status.scan === true
              ? h(OcrProgressLine, { target: { book: chatChapter.bookId, code: chatChapter.code } })
              : null,
            prefixAction === 'retry'
              ? h('div', { role: 'status', className: 'md-flux-notice is-error' }, format('chatPrefixFailed', {
                message: prefix.failure !== null && prefix.failure !== undefined && prefix.failure.message !== undefined
                  ? String(prefix.failure.message)
                  : '',
              }))
              : null,
            h('button', { ...prefixButtonProps, className: 'md-btn md-btn-small md-btn-primary md-flux-prefix-submit' }, prefixButtonLabel)))
        : null

      // The prefix gate's other half: a ready chapter whose slot still has no
      // conversation (an automatic create is on its way), a build in progress on
      // a ready chapter, or a *session* failure to retry. Those keep the old
      // assistant bubble; the CTA above owns the prefix itself.
      const placeholderText = prefixCtaShown
        ? ''
        : prefixAction === 'session'
          ? format('chatPrefixReadyNoSession')
          : prefixAction === 'building'
            ? format('chatPrefixBuilding')
            : prefixAction === 'retry'
              ? format('chatPrefixFailed', {
                message: prefix.failure !== null && prefix.failure !== undefined && prefix.failure.message !== undefined
                  ? String(prefix.failure.message)
                  : '',
              })
              : ''
      const prefixMessage = prefixAction === 'none' || placeholderText === ''
        ? null
        : h('li', { 'data-prefix': prefixAction, 'data-role': 'assistant' },
          h(ChatBubble, { role: 'assistant', mode: activeSlot },
            h('span', null, placeholderText)))

      // boss 2026-12-12 22:1x: the 答疑 gate's own answer, at the end of the
      // messages. 是的 re-sends the same text without asking again; 切到习题会话
      // moves it into the exercise slot (see `moveGuardToExercise`). Local UI
      // only: no history event, no storage, no notebook write.
      const guardLongform = guardKind === 'longform'
      const guardMessage = chatGuardVisible({ slot: activeSlot, text: guardText })
        ? h('li', { 'data-guard': 'true', 'data-guard-kind': guardLongform ? 'longform' : 'exercise', 'data-role': 'assistant' },
          h(ChatBubble, { role: 'assistant', mode: activeSlot },
            h('span', null, guardLongform ? format('chatLongformAsk') : format('chatGuardAsk')),
            guardLongform
              // 是 sends the same words with the one-turn 长文·脉络 hint; 否
              // still sends them, as an ordinary qa short answer. Both bypass
              // the gate because the reader has just answered it.
              ? h('div', { style: INCOME_ACTIONS_STYLE },
                h('button', {
                  type: 'button',
                  className: 'md-btn md-btn-small md-btn-primary',
                  onClick: () => {
                    const text = guardText
                    setGuardText('')
                    setGuardKind('')
                    void sendDraft(longformConfirmSend('yes', text))
                  },
                }, format('chatLongformYes')),
                h('button', {
                  type: 'button',
                  className: 'md-btn md-btn-small md-btn-ghost',
                  onClick: () => {
                    const text = guardText
                    setGuardText('')
                    setGuardKind('')
                    void sendDraft(longformConfirmSend('no', text))
                  },
                }, format('chatLongformNo')))
              : h('div', { style: INCOME_ACTIONS_STYLE },
                h('button', {
                  type: 'button',
                  className: 'md-btn md-btn-small md-btn-primary',
                  onClick: () => {
                    const text = guardText
                    setGuardText('')
                    setGuardKind('')
                    void sendDraft({ bypass: true, text })
                  },
                }, format('chatGuardConfirm')),
                h('button', {
                  type: 'button',
                  className: 'md-btn md-btn-small md-btn-ghost',
                  onClick: moveGuardToExercise,
                }, format('chatGuardSwitch')))))
        : null

      // boss 2026-12-12 22:1x: one 习题 preset for a chapter this mount has not
      // answered or refused. 是 sends the fixed instruction through the normal
      // send path (the gate is bypassed: 习题 is exactly where solving belongs);
      // 否 only records the refusal in memory and drops the bubble.
      const exercisePresetShown = useMemo(() => exercisePresetVisible({
        slot: activeSlot,
        ready: effectiveId !== '' && face !== null,
        running: face !== null && face !== undefined && face.running === true,
        busy: sending,
        messageCount: view.messages.length,
        // A queued 拆解/检验 request is about to send into this slot, so the
        // preset must not ask the same question while it waits.
        refused: exercisePresetRefusals.current.has(exercisePresetKey(chatKey))
          || pendingExerciseRequest.current !== null,
      }), [activeSlot, effectiveId, face, sending, view.messages.length, chatKey, presetRevision, htmlActionRevision])
      const exercisePreset = exercisePresetShown
        ? h('li', { 'data-exercise': 'preset', 'data-role': 'assistant' },
          h(ChatBubble, { role: 'assistant', mode: activeSlot },
            h('span', null, format('chatExerciseAsk')),
            h('div', { style: INCOME_ACTIONS_STYLE },
              h('button', {
                type: 'button',
                className: 'md-btn md-btn-small md-btn-primary',
                onClick: () => { void sendDraft({ bypass: true, text: format('chatExercisePrompt') }) },
              }, format('chatExerciseYes')),
              h('button', {
                type: 'button',
                className: 'md-btn md-btn-small md-btn-ghost',
                onClick: () => {
                  const key = exercisePresetKey(chatKey)
                  if (key !== '') exercisePresetRefusals.current.add(key)
                  setPresetRevision(value => value + 1)
                },
              }, format('chatExerciseNo')))))
        : null
      const localCues = prefixCta !== null || guardMessage !== null || exercisePreset !== null

      // T-20261218-33: waiting, empty live, tool-step and final answer states
      // are one row for the reader. Alias every source key of this turn to the
      // pending row key so React updates the same <li> and never replays the
      // entrance animation when only the turn's state changes.
      if (turnAliasesRef.current.key !== scrollKey) {
        turnAliasesRef.current = { key: scrollKey, byMessage: new Map() }
      }
      const turnAliases = turnAliasesRef.current.byMessage
      const pendingConversation = `${chatKey}|${activeSlot}|${effectiveId}`
      const pendingTurnKey = pendingRowKeyRef.current
      const pendingTurnActive = pendingTurnKey !== ''
        && pendingKeyRef.current === pendingConversation
        && (pendingSince !== null || turnAwaitingFinalRef.current === true)
      const turnPlan = pendingTurnActive ? chatTurnRowPlan(view, pendingBaseRef.current) : null
      let pendingMessage = null
      if (turnPlan !== null) {
        if (turnPlan.primaryKey !== '') turnAliases.set(turnPlan.primaryKey, pendingTurnKey)
        if (turnPlan.primaryKey === '') {
          // The synthetic placeholder is a plain host <li> with the same key
          // as the real message that will replace it, never a wrapper
          // component (which would remount the DOM node).
          pendingMessage = ChatPendingBubble({
            seconds: pendingElapsed,
            mode: activeSlot,
            code: `F / ${String(turnPlan.pendingIndex + 1).padStart(2, '0')}`,
            rowKey: pendingTurnKey,
          })
        }
      }
      const hiddenTurnKeys = turnPlan === null ? null : turnPlan.hiddenKeys
      useEffect(() => {
        if (turnAwaitingFinalRef.current !== true || pendingRowKeyRef.current === '') return
        if (pendingKeyRef.current !== `${chatKey}|${activeSlot}|${effectiveId}`) return
        if (chatTurnRowPlan(view, pendingBaseRef.current).finalReady) turnAwaitingFinalRef.current = false
      }, [view, chatKey, activeSlot, effectiveId])

      // N3: the parsed card of every settled assistant answer, by message key.
      // Memoised so typing a draft does not re-parse every answer's fence.
      const answerCards = useMemo(() => chatAnswerCards(view.messages), [view.messages])

      /**
       * The 「收入习题页」 press (2026-12-14, T-111).
       *
       * The answer owed a `pdfdesk-solutions` fence and did not write one, so
       * this sends one follow-up sentence in the same conversation and records
       * that the next settled answer is the one to read. Nothing is posted
       * here: the fence the model then writes travels the same
       * `exercise-page` route as a first-pass answer.
       * @param {string} messageKey - the answer whose button was pressed.
       * @returns {void}
       */
      const askForSolutions = messageKey => {
        const entry = solutionsMiss.get(messageKey)
        if (entry === undefined || entry === null) return
        // One follow-up at a time: a second press while the first answer is
        // still streaming would ask twice for the same fence.
        if (sending === true || pendingSolutions.current !== null) return
        pendingSolutions.current = {
          baselineKey: lastAnswerKey,
          address: entry.address,
          bookId: entry.bookId,
          code: entry.code,
          // The conversation the press was made in: a later switch must not
          // lend the retry another session's answer.
          session: effectiveId,
        }
        void sendDraft({ bypass: true, text: SOLUTIONS_RETRY_TEXT })
      }

      /**
       * The reader selected words in one message: offer the「引用」float, add
       * nothing. The message row carries the address of the turn it belongs to
       * (`data-address`), so a quote from an answer keeps the place it was
       * written about; a row without one still quotes, with `address: ''`, and
       * its row in the sent message is plain text.
       * @param {object} event - the message list's `mouseup`.
       * @returns {void}
       */
      const pickQuoteFromMessage = event => {
        if (typeof window === 'undefined' || typeof window.getSelection !== 'function') return
        const list = event === null || event === undefined ? null : event.currentTarget
        const selection = window.getSelection()
        if (selection === null || selection === undefined || selection.rangeCount < 1) return
        const text = String(selection).replace(/\s+/gu, ' ').trim()
        if (text === '') {
          setQuotePick(null)
          return
        }
        const range = selection.getRangeAt(0)
        const container = range === null || range === undefined ? null : range.commonAncestorContainer
        if (container === null || container === undefined) return
        /** @type {Element | null} */
        const element = container.nodeType === 1 ? /** @type {Element} */ (container) : container.parentElement
        const item = element === null || typeof element.closest !== 'function'
          ? null
          : element.closest('li[data-role]')
        if (item === null || list === null || typeof list.contains !== 'function' || !list.contains(item)) return
        const box = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null
        const address = item.getAttribute('data-address')
        setQuotePick({
          text,
          address: typeof address === 'string' ? address : '',
          left: box === null ? 0 : Math.max(8, Math.min(box.left + box.width / 2, window.innerWidth - 64)),
          top: box === null ? 0 : Math.max(8, box.top - 34),
        })
      }

      /**
       * The float's one action: turn the pending selection into a chip on the
       * slot being read. Nothing is sent and no conversation is switched; the
       * chip rides the composer exactly as a 疑问 does. A quote whose text was
       * somehow lost is dropped instead of writing an empty chip.
       * @returns {void}
       */
      const addQuoteFromPick = () => {
        const pick = quotePick
        if (pick !== null) {
          const attachment = quoteAttachmentOf({ text: pick.text, address: pick.address })
          if (attachment !== null) {
            const next = addAttachment(attachments, attachment)
            if (next.length !== attachments.length) writeDraft(attachmentSlotKey, next)
          }
        }
        setQuotePick(null)
        if (typeof window !== 'undefined' && typeof window.getSelection === 'function') {
          const selection = window.getSelection()
          if (selection !== null && typeof selection.removeAllRanges === 'function') selection.removeAllRanges()
        }
      }

      // FLUX staggers only the batch already present when this conversation
      // first paints. A freshly sent question or a reply that lands later
      // enters immediately, however long the history is.
      const fluxBootRef = useRef({ key: '', keys: null })
      if (fluxBootRef.current.key !== scrollKey) fluxBootRef.current = { key: scrollKey, keys: null }
      if (fluxBootRef.current.keys === null && view.messages.length > 0) {
        fluxBootRef.current.keys = new Set(view.messages.map(item => String(item.key)))
      }
      const fluxBootKeys = fluxBootRef.current.keys
      const renderedMessages = view.messages.map((message, messageIndex) => {
            const sourceKey = String(message.key)
            if (hiddenTurnKeys !== null && hiddenTurnKeys.has(sourceKey)) return null
            const renderKey = turnAliases.get(sourceKey) ?? message.key
            const card = answerCards.get(String(message.key)) ?? null
            // N7b/B5: the compact generate/load entry. It sits before the
            // existing income row. Two ways in, no page-number guessing: a
            // 答疑 answer with its own card fence (as before), or any slot's
            // answer whose 拆解/检验 turn carried the address. A 习题 answer
            // with only a fence keeps hiding: its card was written back by that
            // turn already, so the row would be a second way to insert it.
            // N2b/N3: the answered turn's address and the produced page its act
            // came from. Both are client memory only, keyed by chapter, slot and
            // message, so a reopened chat falls back to the answer's own fence.
            const turn = turnAddresses.get(turnAddressKey(chatKey, activeSlot, message.key)) ?? null
            const turnAddress = turn === null ? '' : turn.address
            const turnLink = turn === null ? '' : turn.link
            // The address a locate-inserted answer only learns in the notebook:
            // exact stored-answer match, one hit only (no guessing).
            const linkedAnswer = linkedAnswerBlock(notebook, message.text)
            const hasCardRow = (activeSlot === 'qa' && card !== null) || turnAddress !== ''
            const hasExerciseRow = turnLink !== '' && activeSlot === chatSlotOf('exercise')
            const answer = message.role === 'assistant' && message.streaming !== true
              && (hasCardRow || hasExerciseRow || chatHasFileCard(message.text, products))
            const cardRow = hasCardRow
              ? h(ChatAnswerCard, {
                key: `answer-card:${answerCardKey(effectiveId, message.key)}`,
                conversationId: effectiveId,
                messageKey: String(message.key),
                text: message.text,
                card,
                turnAddress,
                notebook,
                bookId: chatChapter.bookId,
                code: chatChapter.code,
                onRefresh: refreshNotebook,
                onNoteWritten: markNoteWritten,
                onOpenCard: openAnswerCard,
              })
              : null
            // The exercise page entry rides the same answer, on the same row
            // style, but only in the 习题 slot and only when the turn's act named
            // a page (宁缺勿错: a guessed stem would link the card to the wrong
            // document, and a 答疑 按例子证明 turn is not an exercise task).
            const exerciseRow = !hasExerciseRow
              ? null
              : h(ChatAnswerExercise, {
                key: `answer-exercise:${answerCardKey(effectiveId, message.key)}`,
                conversationId: effectiveId,
                messageKey: String(message.key),
                address: turnAddress,
                link: turnLink,
                notebook,
                bookId: chatChapter.bookId,
                code: chatChapter.code,
                onRefresh: refreshNotebook,
              })
            // 2026-12-14 (T-111): a 习题 solving answer that carried no
            // `pdfdesk-solutions` fence. One press sends the fix-up sentence in
            // this same conversation; the next settled answer is read for the
            // fence. Only the 习题 slot paints it, and only for an answer that
            // really owes it.
            const solutionsEntry = message.role === 'assistant' && message.streaming !== true
              && activeSlot === chatSlotOf('exercise')
              ? solutionsMiss.get(String(message.key)) ?? null
              : null
            const solutionsRow = solutionsEntry === null
              ? null
              : h('div', {
                key: `answer-solutions:${answerCardKey(effectiveId, message.key)}`,
                className: 'md-chat-answer-solutions',
                style: INCOME_ACTIONS_STYLE,
              },
                h(KitButton, {
                  type: 'button',
                  className: 'md-btn md-btn-small md-btn-ghost',
                  title: SOLUTIONS_RETRY_LABEL,
                  'aria-label': SOLUTIONS_RETRY_LABEL,
                  disabled: sending === true,
                  onClick: () => askForSolutions(String(message.key)),
                }, SOLUTIONS_RETRY_LABEL))
            // B8: the「懂了吗」row rides the finished answer, in this chat. Only
            // a settled assistant message with a durable key gets one: a
            // streaming row would flash its chips mid-answer, and the row is
            // keyed by the message so a remount keeps its own snapshot. ×
            // appends the question to this slot's unsent draft through the
            // writer the 疑问 inbox already uses; nothing is sent. It closes
            // the row (boss: 「底部这个『懂了吗』」), under the card and income
            // actions.
            const conceptRow = message.role === 'assistant' && message.streaming !== true
              && effectiveId !== '' && String(message.key ?? '') !== ''
              ? h('div', { key: `concept:${effectiveId}|${String(message.key)}`, style: CONCEPT_ROW_STYLE },
                h(ConceptAction, {
                  sessionId: effectiveId,
                  messageId: String(message.key),
                  // Only the newest settled answer offers the manual add row
                  // when it has no marks; every older answer would otherwise
                  // paint the same empty「＋」line under itself.
                  last: lastAnswerKey === String(message.key),
                  onAsk: text => { writeDraft(activeSlot, appendQuestionText(draft, text)) },
                }))
              : null
            // The address a selection inside this row quotes: the turn's own
            // (a 拆解/检验 answer) or its card fence's. A row with neither still
            // offers the quote; its chip then carries `address: ''`.
            const messageAddress = turnAddress !== ''
              ? turnAddress
              : (() => {
                const cardAddress = card !== null && typeof card.address === 'string' ? card.address.trim() : ''
                return cardAddress !== '' ? cardAddress : (linkedAnswer === null ? '' : linkedAnswer.address)
              })()
            const incomeRow = card === null || notebook === null
              ? null
              : h(ChatIncome, {
                key: `income:${scrollKey}`,
                bookId: chatChapter.bookId,
                code: chatChapter.code,
                card,
                text: message.text,
                notebook,
                onRefresh: refreshNotebook,
                onNoteWritten: markNoteWritten,
              })
            const messageCode = `${message.role === 'user' ? 'YOU' : 'F'} / ${String(messageIndex + 1).padStart(2, '0')}`
            const messageDelay = fluxBootKeys !== null && fluxBootKeys.has(String(message.key))
              ? (['60ms', '210ms', '380ms', '600ms'][messageIndex] ?? '0ms')
              : '0ms'
            const hasExtras = exerciseRow !== null || solutionsRow !== null || cardRow !== null
              || incomeRow !== null || conceptRow !== null
            const extras = hasExtras
              ? h('div', { className: 'md-flux-extras' },
                exerciseRow,
                solutionsRow,
                cardRow,
                incomeRow,
                conceptRow)
              : null
            const bubbleProps = {
              role: message.role,
              mode: activeSlot,
              streaming: message.streaming,
              seconds: writingSeconds,
              katex,
              products,
              onOpenFile: openChatProduct,
              onOpenPage: openChatPage,
              openLabel: format('artifactOpen'),
              attachments: message.attachments,
              onOpenAttachment: openAttachment,
              code: messageCode,
              delay: messageDelay,
            }
            const rowStyle = { '--flux-delay': messageDelay }
            const qaPieces = message.role === 'assistant' && message.streaming !== true && activeSlot === QA_SLOT
              ? splitQaLead(message.text)
              : [message.text]
            if (qaPieces.length === 2) {
              // T-20261218-34: a settled QA lead becomes its own bubble. The
              // stored message key continues to own cards/actions in the body
              // row; only the two visible bubbles get derived keys.
              return [
                h('li', {
                  key: `${renderKey}:lead`,
                  className: 'md-flux-entry',
                  'data-role': message.role,
                  'data-address': messageAddress,
                  'data-qa-segment': 'lead',
                  style: rowStyle,
                }, h(ChatBubble, { ...bubbleProps, text: qaPieces[0], streaming: false, answer: false })),
                h('li', {
                  key: `${renderKey}:body`,
                  className: 'md-flux-entry',
                  'data-role': message.role,
                  'data-address': messageAddress,
                  'data-qa-segment': 'body',
                  style: rowStyle,
                }, h(ChatBubble, { ...bubbleProps, text: qaPieces[1], answer }), extras),
              ]
            }
            return h('li', {
              key: renderKey,
              className: 'md-flux-entry',
              'data-role': message.role,
              'data-address': messageAddress,
              style: rowStyle,
            },
              h(ChatBubble, { ...bubbleProps, text: qaPieces[0], answer }),
              extras)
          })
      const messageRows = []
      if (view.messages.length === 0 && pendingMessage === null && localCues !== true) {
        messageRows.push(h('li', { key: 'flux-empty', className: 'md-flux-entry md-flux-empty' }, format('sideSessionsEmpty')))
      } else {
        for (const row of renderedMessages) {
          if (row === null) continue
          if (Array.isArray(row)) messageRows.push(...row)
          else messageRows.push(row)
        }
        if (pendingMessage !== null) messageRows.push(pendingMessage)
      }
      const messageList = h('ul', {
        className: 'md-flux-stream',
        ref: listRef,
        onScroll: event => {
          const node = event.currentTarget
          // A fixed float over a scrolled-away passage would point at nothing.
          setQuotePick(null)
          chatScrolls.set(scrollKey, {
            top: node.scrollTop,
            atBottom: chatAtBottom(node.scrollHeight, node.scrollTop, node.clientHeight),
          })
        },
        onMouseUp: pickQuoteFromMessage,
      }, prefixMessage, prefixCta, messageRows, guardMessage, exercisePreset)

      // boss 2026-12-11 08:2x: the messages are one bordered region above the
      // composer. Its top hairline separates it from the header rows; the
      // bottom one is the drag handle that trades height with the composer.
      const chatLog = h('div', {
        className: 'md-chat-log md-flux-log',
        ref: logRef,
        'data-resized': logHeight === null ? 'false' : 'true',
        style: logHeight === null ? undefined : { flex: '0 0 auto', height: `${logHeight}px` },
      },
        messageList,
        h('div', {
          className: 'md-chat-log-resize md-flux-log-resize',
          role: 'separator',
          'aria-orientation': 'horizontal',
          tabIndex: -1,
          style: LOG_RESIZE_STYLE,
          onPointerDown: startLogDrag,
          onPointerMove: moveLogDrag,
          onPointerUp: endLogDrag,
          onPointerCancel: endLogDrag,
          onLostPointerCapture: endLogDrag,
        }))

      // C2b: the composer's tool row also carries the session model chip and
      // the workspace chip. The model choice is the page's
      // (`pdfdesk:ai:session`); this chip only reports it and writes a new one,
      // and only the next base/branch is created with it — an open
      // conversation keeps the model it was created with.
      const modelCatalog = props.aiCatalog !== null && props.aiCatalog !== undefined
        && typeof props.aiCatalog === 'object' ? props.aiCatalog : null
      const modelOptions = chatModelOptions(modelCatalog)
      const pinnedModel = props.sessionModelPinned === true
        && props.sessionModel !== null && props.sessionModel !== undefined
        && typeof props.sessionModel === 'object' ? props.sessionModel : null
      const modelValue = pinnedModel === null ? 'follow' : `${pinnedModel.provider}|${pinnedModel.model}`
      const modelKnown = modelOptions.some(option => option.value === modelValue)
      // A pin the current inventory no longer lists still shows its own name
      // instead of a blank chip; the value stays what prefs will send.
      const shownModelOptions = modelKnown || pinnedModel === null
        ? modelOptions
        : [...modelOptions, { value: modelValue, label: `${pinnedModel.provider} / ${pinnedModel.model}` }]
      const modelReady = modelOptions.length > 1
      // boss 2026-12-11 08:1x: the pick still lands on the page's callback
      // (which writes `pdfdesk:ai:session`); the chip only reports it.
      const chooseModel = value => {
        if (typeof props.onChooseSessionModel !== 'function') return
        if (value === 'follow') {
          props.onChooseSessionModel({ mode: 'follow' })
          return
        }
        const parts = value.split('|')
        if (parts.length !== 2 || parts[0] === '' || parts[1] === '') return
        props.onChooseSessionModel({ mode: 'pinned', provider: parts[0], model: parts[1] })
      }
      const modelChip = h(ChatModelChip, {
        options: shownModelOptions,
        value: modelValue,
        modelReady,
        onPick: chooseModel,
      })
      // C2b: a workspace is needed per session, not per conversation. The chip
      // exists only while none is chosen (the first create asks as well and
      // blocks until one is picked), so the toolbar loses it once chosen.
      const workspaceChip = workspaceTarget === undefined || workspaceChosen
        ? null
        : h('button', {
          type: 'button',
          className: 'md-chat-chip md-flux-chip',
          title: format('chatChooseWorkspace'),
          'aria-label': format('chatChooseWorkspace'),
          onClick: () => {
            if (typeof props.onChooseWorkspace === 'function') props.onChooseWorkspace()
          },
        }, annotIcon(FOLDER_ICON, 13), h('span', null, format('chatChooseWorkspace')))
      // C2b: 另起 keeps the old conversation and starts the next continuation
      // of the active slot. Only a slot that already has one offers it
      // (`prefixAction === 'none'`); before that the placeholder's
      // 新建<模式>会话 is the create entry. `fresh` asks the page for the next
      // continuation number instead of a second unnumbered session.
      const newSessionReady = typeof props.onCreateChatSession === 'function'
      // It is a chip like the model and workspace picks beside it, not a ghost
      // button: a ghost button wrapped its label under the icon in a narrow
      // pane and read as a different control family from the same row.
      const newSessionButton = prefixAction === 'none'
        ? h('button', {
          type: 'button',
          className: 'md-chat-chip md-flux-chip',
          title: format('chatNewSession'),
          'aria-label': format('chatNewSession'),
          disabled: prefix.building === true || sending === true || running || newSessionReady !== true,
          onClick: () => {
            void prefix.create('session', activeSlot, { fresh: true }).then(id => {
              markReusableBlankSession(id)
            })
          },
        }, annotIcon(PLUS_ICON, 13), h('span', { className: 'md-chat-chip-value' }, format('chatNewSession')))
        : null

      // boss 2026-12-13: 另起 sits beside the mode picker again — the create
      // verb is the next choice after which mode the conversation belongs to,
      // while the model/workspace chips follow as the two optional picks. It
      // still asks for `fresh` and still needs an existing conversation of the
      // active slot (`prefixAction === 'none'`). The mode picker lives in that
      // tool row (rendered below, above the textarea), not between the header
      // and the messages. One KitSelect replaces the old four-button switch;
      // `data-slot` on the root still names the active conversation.
      const slotSwitch = h('div', { className: 'md-flux-tools' },
        h('span', { className: 'md-flux-tools-label' }, format('chatChooseMode')),
        h(KitSelect, {
          value: activeSlot,
          label: format('chatChooseMode'),
          options: CHAT_SLOTS.map(item => ({ value: item.mode, label: format(item.labelKey) })),
          className: 'md-chat-mode-select md-flux-mode-select',
          onChange: value => setSlot(chatSlotOf(value)),
        }),
        newSessionButton,
        modelChip,
        workspaceChip)

      // boss 2026-12-11 08:2x: the status line moved off the header and onto the
      // composer's bottom line. The send/stop slot is unchanged; it now shares
      // that line with the status bar.
      const sendAction = prefixLocked && prefixAction !== 'loading'
        ? prefixButton
        : sending === true
          ? h('button', {
            type: 'button',
            className: 'md-btn md-btn-small md-flux-send',
            disabled: true,
          }, format('chatSending'))
          : running
            ? h('button', {
              type: 'button',
              className: 'md-btn md-btn-small md-flux-send md-flux-stop',
              onClick: () => { void stopRun() },
            }, format('chatStop'))
            : h('button', {
              type: 'button',
              className: 'md-btn md-btn-small md-chat-send md-flux-send',
              disabled: face === null || draft.trim() === '',
              onClick: () => { void sendDraft() },
            }, format('chatSend'))

      // The reusable attachment strip: one line of chips, expandable read-only
      // detail, arrow affordances only on overflow. Removing one is a normal
      // draft edit, written beside the text in the same chapter draft map.
      const attachmentRow = h(ComposerAttachments, {
        attachments,
        onRemove: attachment => writeDraft(attachmentSlotKey, removeAttachment(attachments, attachmentKey(attachment))),
      })

      // boss 2026-12-13: a produced file joins the draft from the composer's
      // right-click menu, as an address. It is the same generic chip the 疑问
      // mark writes — the text in the box is untouched, and the same stem is
      // one chip (a second pick is a no-op, not a duplicate).
      const addArtifact = row => {
        const stem = typeof row.stem === 'string' ? row.stem : ''
        if (stem === '') return
        const next = addAttachment(attachments, { kind: 'artifact', id: `artifact:${stem}`, label: stem, payload: { stem } })
        if (next.length === attachments.length) return
        writeDraft(attachmentSlotKey, next)
      }
      // The menu lists the chapter's products (the screen page before the PDF)
      // and nothing else: no session, no question, no page. With no product yet
      // the row is disabled and one line says why, instead of an empty submenu.
      const artifactRows = chatArtifactRows(products)
      const composerMenuRows = artifactRows.length === 0
        ? [
          { id: 'artifact', label: format('questionAddToChat'), disabled: true },
          { id: 'artifact-empty', label: format('artifactsEmpty'), disabled: true },
        ]
        : [{
          id: 'artifact',
          label: format('questionAddToChat'),
          children: artifactRows.map(row => ({
            id: `artifact:${row.stem}`,
            label: row.stem,
            run: () => addArtifact(row),
          })),
        }]
      // The reader's fallback menu is the shared floating primitive: grouped
      // rows, Escape and an outside click both close it. Its portal keeps it out
      // of the split pane's clipping, exactly like the model chip's menu.
      const composerMenuView = composerMenu === null || typeof document === 'undefined'
        ? null
        : createPortal(h(FallbackMenu, {
          x: composerMenu.x,
          y: composerMenu.y,
          rows: composerMenuRows,
          onClose: () => setComposerMenu(null),
        }), document.body)

      // The selection's「引用」float: fixed to the passage's own rectangle (the
      // list scrolls under it, so any scroll puts it away), one click, one chip.
      // It never writes anything until pressed.
      const quotePickView = quotePick === null || typeof document === 'undefined'
        ? null
        : createPortal(h(QuotePickButton, {
          style: {
            position: 'fixed',
            left: `${quotePick.left}px`,
            top: `${quotePick.top}px`,
            zIndex: 4,
          },
          onPick: addQuoteFromPick,
        }), document.body)

      const composer = h('div', {
        className: 'md-flux-composer',
        ref: composerRef,
        // The whole composer answers the right click, but only when the box is
        // empty and nothing is selected: with text or a selection the host's
        // own copy/paste menu must open instead (see `composerContextMenu`).
        onContextMenu: event => {
          const input = inputRef.current
          composerContextMenu(event, {
            draft,
            selectionStart: input === null || input === undefined ? 0 : input.selectionStart,
            selectionEnd: input === null || input === undefined ? 0 : input.selectionEnd,
          }, at => setComposerMenu(at))
        },
      },
        h('div', { className: 'md-flux-composer-inner' },
          slotSwitch,
          dictation.row,
          attachmentRow,
          h('div', { className: 'md-flux-box' },
            h('textarea', {
              className: 'md-settings-input md-flux-input',
              ref: inputRef,
              value: draft,
              rows: 2,
              // boss 2026-12-13: the hint sentence was noise in a narrow pane;
              // the box shows the caret alone. The full instruction stays in
              // the tooltip and the accessible name (no locale change).
              placeholder: '',
              title: format('chatInputHint'),
              'aria-label': format('chatInputHint'),
              onChange: event => {
                const value = event.target.value
                writeDraft(activeSlot, value)
              },
              onKeyDown: event => {
                if (event.key !== 'Enter' || event.shiftKey === true) return
                const native = event.nativeEvent
                if (native !== null && native !== undefined && native.isComposing === true) return
                event.preventDefault()
                void sendDraft()
              },
            }),
            dictation.trigger,
            sendAction),
          status),
        composerMenuView)

      // C4: the overlay is the pane's last child, so it paints over the
      // conversation without a portal. `open !== true` renders nothing; the
      // search is controlled here so every keystroke re-groups `sessionGroups`.
      const sessionPanel = h(ChatSessionPanel, {
        open: sessionPanelOpen,
        groups: sessionGroups,
        query: sessionPanelQuery,
        current: effectiveId,
        labels: {
          title: format('chatSelectSession'),
          search: format('chatSessionSearch'),
          close: format('close'),
          empty: format('chatSessionEmpty'),
          running: format('running'),
          modes: {
            general: format('mode.general'),
            qa: format('mode.qa'),
            exercise: format('mode.exercise'),
          },
        },
        contextOf,
        onQuery: value => setSessionPanelQuery(value),
        onPick: pickSessionFromPanel,
        onClose: () => setSessionPanelOpen(false),
      })

      return h('div', { className: 'md-chat-pane md-flux', 'data-slot': activeSlot },
        contextBar,
        threadHead,
        // B7: why a queued 拆解/检验 act has not been answered yet, when nothing
        // else on screen says it (an unchosen workspace).
        actNotice === '' ? null : h('div', { className: 'md-flux-notice', role: 'status', 'data-act-notice': 'true' }, actNotice),
        shownOpenError === '' ? null : h('div', { className: 'md-flux-notice is-error', role: 'status' }, format('chatOpenFailed', { message: shownOpenError })),
        shownSendError === '' ? null : h('div', { className: 'md-flux-notice is-error', role: 'status' }, format('chatSendFailed', { message: shownSendError })),
        scaffoldNotice === '' ? null : h('div', { className: 'md-flux-notice is-error', role: 'status', 'data-scaffold-notice': 'true' }, scaffoldNotice),
        agentError === '' ? null : h('div', { className: 'md-flux-notice is-error', role: 'status' }, agentError),
        view.hasMore ? h('div', { className: 'md-flux-more' }, format('chatLoadOlder')) : null,
        chatLog,
        composer,
        quotePickView,
        sessionPanel)
    }

export {
  textOfContent,
  messageTextOf,
  liveTextOf,
  emptyChatView,
  chatMessages,
  chatAnswerCards,
  htmlActRequest,
  htmlActSlotOf,
  htmlActKindOf,
  exerciseNumberOf,
  exerciseSolveAskLine,
  htmlActionInChapter,
  hideInjectedUserMessage,
  injectedRequestLabel,
  cardWriteSignature,
  scaffoldTurnOf,
  chapterSessionOptions,
  CHAT_SLOTS,
  CHAT_DEFAULT_SLOT,
  ARTIFACT_MENU_LIMIT,
  chatChapterOptions,
  chatChapterFallback,
  chatChapterNumber,
  chatTargetKey,
  chatTargetsOf,
  chatArtifactRows,
  artifactProductOf,
  composerContextMenu,
  chatTargetLabel,
  chatPromptText,
  FENCE_REMINDER,
  FENCE_REMINDER_END,
  FENCE_REMINDER_START,
  FENCE_REMINDER_TEXT,
  CHAPTER_OVERVIEW_HINT,
  QA_STYLE_HINT_PREFIX,
  QA_STYLE_HINTS,
  qaStyleHint,
  SOLUTIONS_RETRY_LABEL,
  SOLUTIONS_RETRY_TEXT,
  openAttachmentPage,
  promptWithFenceReminder,
  stripFenceReminder,
  chatModelOptions,
  chatModelMenuRows,
  chatLogBounds,
  chatLogDragHeight,
  sessionsForSlot,
  CHAT_AVATAR_SOURCES,
  CHAT_AVATAR_INITIALS,
  chatAvatarSrc,
  chatAvatarInitial,
  CHAT_BOTTOM_GAP,
  chatAtBottom,
  chatPendingBaseline,
  chatPendingReplaced,
  chatHasLiveAssistant,
  chatTurnRowPlan,
  chatPendingSeconds,
  exerciseActNeedsFreshSession,
  markReusableBlankSession,
  forgetReusableBlankSession,
  isReusableBlankSession,
  createAwaySolutionWriteController,
  ChatAvatar,
  ChatBubble,
  ChatMessageBody,
  ChatPendingBubble,
  ChatIncome,
  ChatAnswerCard,
  ChatAnswerExercise,
  ChatPane,
}
