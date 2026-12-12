/**
 * The settings' stored preferences: shortcuts, AI choices, page cache, the
 * import-split question, the handwriting face, paper mode and the workflow.
 *
 * Each pair is "read one key, write one key, broadcast if another surface
 * listens"; the SettingsDialog and the reader both go through these so a change
 * made in one place is the same value the other reads.
 * @module dsh-pdf-workbench/client/features/settings/prefs
 */

import React from 'react'
import { request } from '../../shared/api.js'
import { PAPER_MODE_EVENT, WORKFLOW_EVENT } from '../../shared/events.js'
import { format, translate } from '../../shared/locale.js'
import { useCallback, useEffect, useState } from '../../shared/react.js'
import { DEFAULT_STYLE } from '../../shared/note-style.js'
import { AI_MODE_KEY, IMPORT_SPLIT_KEY, OUTPUT_MODE_KEY, PAGE_CACHE_LIMIT_KEY, PAPER_MODE_KEY, SHORTCUTS_KEY, WORKFLOW_STORAGE, WORKSPACE_LAYOUT_KEY } from '../../shared/storage-keys.js'

    /** The optional handwriting face is installed on demand, not shipped. */
    const XIAOLAI_STYLE_ID = 'pdfdesk-xiaolai-face'

    let xiaolaiInstalled = false

    /**
     * Reflect the Host's font state in the document: inject the @font-face only
     * when the file exists, so the browser never requests a missing 22 MB asset.
     * @param {boolean} installed - whether the Host has the font.
     * @returns {void}
     */
    function applyXiaolaiFace(installed) {
      xiaolaiInstalled = installed
      if (typeof document === 'undefined') return
      const style = document.getElementById(XIAOLAI_STYLE_ID)
      if (!installed) {
        if (style !== null) style.remove()
        return
      }
      if (style !== null) return
      const node = document.createElement('style')
      node.id = XIAOLAI_STYLE_ID
      node.textContent = "@font-face { font-family: 'Xiaolai'; src: url('/pdfdesk/font/file') format(\"truetype\"); font-weight: 400; font-style: normal; font-display: swap; }"
      document.head.appendChild(node)
    }

    /**
     * Ask the Host whether the handwriting font is installed and apply it.
     * @returns {Promise<boolean>} installed state.
     */
    async function refreshXiaolaiFont() {
      try {
        const payload = await request('GET', 'font')
        const installed = payload !== null && payload !== undefined && payload.installed === true
        applyXiaolaiFace(installed)
        return installed
      } catch {
        applyXiaolaiFace(false)
        return false
      }
    }

    /** Optional workflows; general is the always-on base and has no entry here. */
    const WORKFLOWS = Object.freeze([
      { id: 'math', labelKey: 'workflowMath', descKey: 'workflowMathDesc' },
    ])

    /** The stored model choice of one AI feature, keyed by feature. */
    const AI_CHOICE_KEYS = { translate: 'pdfdesk:ai:translate', session: 'pdfdesk:ai:session', other: 'pdfdesk:ai:other' }

    /**
     * The model choice one AI feature remembers.
     * @param {string} kind - translate | session | other.
     * @returns {{ mode: 'follow' } | { mode: 'pinned', provider: string, model: string }} the choice.
     */
    function readAiChoice(kind) {
      const key = AI_CHOICE_KEYS[kind]
      if (key === undefined) return { mode: 'follow' }
      try {
        const raw = window.localStorage.getItem(key)
        if (raw === null || raw === '') return { mode: 'follow' }
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object' || parsed.mode !== 'pinned') return { mode: 'follow' }
        const provider = typeof parsed.provider === 'string' ? parsed.provider : ''
        const model = typeof parsed.model === 'string' ? parsed.model : ''
        return provider === '' || model === '' ? { mode: 'follow' } : { mode: 'pinned', provider, model }
      } catch {
        return { mode: 'follow' }
      }
    }

    /**
     * Remember the model choice of one AI feature.
     * @param {string} kind - translate | session | other.
     * @param {object} choice - the choice to store.
     * @returns {void}
     */
    function writeAiChoice(kind, choice) {
      const key = AI_CHOICE_KEYS[kind]
      if (key === undefined) return
      try {
        window.localStorage.setItem(key, JSON.stringify(choice !== null && choice !== undefined && choice.mode === 'pinned'
          ? { mode: 'pinned', provider: choice.provider, model: choice.model }
          : { mode: 'follow' }))
      } catch {
        // Storage unavailable: the in-memory choice still applies this visit.
      }
    }

    /** One shared read of the model inventory, so the settings tab and the reader agree. */
    let aiCatalogPromise = null

    /**
     * The model inventory DSH exposes. Read-only: the route never selects or
     * writes a model, so calling it cannot change what any session uses.
     * @param {boolean} [refresh] - drop the cached copy first.
     * @returns {Promise<{ providers: object[], default: object | null, failures: object[] }>} the catalogue.
     */
    function loadAiCatalog(refresh) {
      if (aiCatalogPromise === null || refresh === true) {
        aiCatalogPromise = request('GET', 'ai-catalog')
          .then(payload => (payload !== null && typeof payload === 'object'
            ? {
              providers: Array.isArray(payload.providers) ? payload.providers : [],
              default: payload.default !== null && typeof payload.default === 'object' ? payload.default : null,
              failures: Array.isArray(payload.failures) ? payload.failures : [],
            }
            : { providers: [], default: null, failures: [] }))
          .catch(error => {
            aiCatalogPromise = null
            throw error
          })
      }
      return aiCatalogPromise
    }

    /**
     * Whether one provider/model pair can read page images.
     * @param {object | null} catalog - the model inventory.
     * @param {string} provider - provider id.
     * @param {string} model - model id.
     * @returns {boolean} true when the model accepts images.
     */
    function modelReadsImages(catalog, provider, model) {
      if (catalog === null || catalog === undefined) return false
      const row = (catalog.providers ?? []).find(item => item !== null && item.id === provider)
      if (row === undefined) return false
      const entry = (row.models ?? []).find(item => item !== null && item.id === model)
      return entry !== undefined && Array.isArray(entry.modalities) && entry.modalities.includes('image')
    }

    /**
     * The exact model one AI feature resolves to right now: the live default for
     * `follow`, or the stored pin. Null when the inventory has no answer.
     * @param {object | null} catalog - the model inventory.
     * @param {string} kind - translate | session | other.
     * @returns {{ provider: string, model: string, images: boolean } | null} the resolved model.
     */
    function resolvedAiModel(catalog, kind) {
      if (catalog === null || catalog === undefined) return null
      const choice = readAiChoice(kind)
      const selection = choice.mode === 'pinned' ? { provider: choice.provider, model: choice.model } : catalog.default
      if (selection === null || selection === undefined) return null
      const provider = String(selection.provider ?? '')
      const model = String(selection.model ?? '')
      if (provider === '' || model === '') return null
      return { provider, model, images: modelReadsImages(catalog, provider, model) }
    }

    /**
     * The one optional workflow that is enabled, or '' for general mode.
     * @returns {string} a workflow id or ''.
     */
    function readWorkflowMode() {
      try {
        const value = window.localStorage.getItem(WORKFLOW_STORAGE) ?? ''
        return WORKFLOWS.some(item => item.id === value) ? value : ''
      } catch {
        return ''
      }
    }

    /**
     * Persist one workflow id and notify the other mounted halves.
     * @param {string} value - workflow id, or '' for general.
     * @returns {void}
     */
    function writeWorkflowMode(value) {
      const next = WORKFLOWS.some(item => item.id === value) ? value : ''
      try {
        if (next === '') window.localStorage.removeItem(WORKFLOW_STORAGE)
        else window.localStorage.setItem(WORKFLOW_STORAGE, next)
      } catch {
        // storage unavailable: keep the in-memory switch
      }
      if (typeof window.dispatchEvent === 'function') window.dispatchEvent(new Event(WORKFLOW_EVENT))
    }

    /**
     * Follow the active workflow across the page and the side preview.
     * @returns {string} the active workflow id, or '' for general.
     */
    function useWorkflowMode() {
      const [value, setValue] = React.useState(readWorkflowMode)
      React.useEffect(() => {
        const sync = () => setValue(readWorkflowMode())
        if (typeof window.addEventListener !== 'function') return undefined
        window.addEventListener(WORKFLOW_EVENT, sync)
        window.addEventListener('storage', sync)
        return () => {
          window.removeEventListener(WORKFLOW_EVENT, sync)
          window.removeEventListener('storage', sync)
        }
      }, [])
      return value
    }

    /**
     * Every reader action that can take keys, with the shortcuts it has always
     * had. An action may hold several keys (`PageUp` and `←` both turn back);
     * `fallback: null` means the action ships unbound.
     *
     * The page actions are handled by the workbench (it owns the page, zoom and
     * mode); the tool actions are handled by the reader itself, because only it
     * owns the picked tool. `READER_ACTIONS` below is the split.
     */
    const SHORTCUT_ACTIONS = [
      { id: 'prevPage', labelKey: 'readerPrev', fallback: [{ key: 'ArrowLeft' }, { key: 'PageUp' }] },
      { id: 'nextPage', labelKey: 'readerNext', fallback: [{ key: 'ArrowRight' }, { key: 'PageDown' }] },
      { id: 'firstPage', labelKey: 'readerFirst', fallback: [{ key: 'Home' }] },
      { id: 'lastPage', labelKey: 'readerLast', fallback: [{ key: 'End' }] },
      { id: 'scrollUp', labelKey: 'shortcutScrollUp', fallback: [{ key: 'ArrowUp' }] },
      { id: 'scrollDown', labelKey: 'shortcutScrollDown', fallback: [{ key: 'ArrowDown' }] },
      { id: 'zoomIn', labelKey: 'readerZoomIn', fallback: [{ key: '=', ctrl: true }, { key: '+', ctrl: true }] },
      { id: 'zoomOut', labelKey: 'readerZoomOut', fallback: [{ key: '-', ctrl: true }] },
      { id: 'fitWidth', labelKey: 'readerFit', fallback: [{ key: 'f' }] },
      { id: 'toggleMode', labelKey: 'readerMode', fallback: [{ key: 't' }] },
      { id: 'jumpPage', labelKey: 'readerJumpPage', fallback: [{ key: 'g' }] },
      { id: 'handTool', labelKey: 'annotHand', fallback: [{ key: 'h' }] },
      { id: 'penTool', labelKey: 'annotPen', fallback: [{ key: 'p' }] },
      { id: 'eraseTool', labelKey: 'annotErase', fallback: [{ key: 'e' }] },
      { id: 'textTool', labelKey: 'annotText', fallback: [{ key: 'x' }] },
      { id: 'questionTool', labelKey: 'questionTool', fallback: [{ key: 'q' }] },
      { id: 'questionJump', labelKey: 'questionJump', fallback: [{ key: 'Q', shift: true }] },
      { id: 'closeReader', labelKey: 'shortcutClose', fallback: [{ key: 'Escape' }] },
    ]

    /**
     * Normalize one captured keyboard event into a binding.
     * @param {KeyboardEvent} event - the captured event.
     * @returns {{ key: string, ctrl?: boolean, alt?: boolean, shift?: boolean, meta?: boolean }} the binding.
     */
    function bindingOf(event) {
      const binding = { key: event.key }
      if (event.ctrlKey) binding.ctrl = true
      if (event.altKey) binding.alt = true
      if (event.shiftKey) binding.shift = true
      if (event.metaKey) binding.meta = true
      return binding
    }

    /**
     * Normalize one stored value into a list of bindings.
     * @param {unknown} value - array, single binding, or null.
     * @returns {object[]} bindings (possibly empty).
     */
    function bindingList(value) {
      const list = Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]
      return list.filter(item => item !== null && typeof item === 'object' && typeof item.key === 'string' && item.key !== '')
    }

    /**
     * The reader's current bindings: shipped defaults, then whatever the user
     * stored (an explicit `null` keeps an action unbound).
     * @returns {Record<string, object[]>} bindings by action id.
     */
    function readShortcutBindings() {
      /** @type {Record<string, object[]>} */
      const bindings = {}
      for (const action of SHORTCUT_ACTIONS) bindings[action.id] = bindingList(action.fallback).map(item => ({ ...item }))
      try {
        const raw = window.localStorage.getItem(SHORTCUTS_KEY)
        if (raw !== null) {
          const parsed = JSON.parse(raw)
          const stored = parsed !== null && typeof parsed === 'object' && parsed.bindings !== null && typeof parsed.bindings === 'object'
            ? parsed.bindings
            : {}
          for (const action of SHORTCUT_ACTIONS) {
            if (!Object.prototype.hasOwnProperty.call(stored, action.id)) continue
            bindings[action.id] = bindingList(stored[action.id])
          }
        }
      } catch {
        // unreadable storage falls back to the shipped defaults
      }
      return bindings
    }

    /**
     * @param {Record<string, object[]>} bindings - bindings by action id.
     * @returns {void}
     */
    function writeShortcutBindings(bindings) {
      try {
        window.localStorage.setItem(SHORTCUTS_KEY, JSON.stringify({ version: 1, bindings }))
      } catch {
        // storage unavailable: the choice lasts for this page only
      }
    }

    /** Printable names for the keys a reader binding usually uses. */
    const KEY_LABELS = {
      ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
      PageUp: 'PgUp', PageDown: 'PgDn', Home: 'Home', End: 'End',
      Escape: 'Esc', Enter: 'Enter', Backspace: 'Backspace', Delete: 'Del',
      ' ': 'Space', Tab: 'Tab',
    }

    /**
     * @param {object} binding - one binding.
     * @returns {string} a compact label such as `Ctrl+←`.
     */
    function oneBindingLabel(binding) {
      if (binding === null || binding === undefined || typeof binding.key !== 'string') return format('shortcutsUnbound')
      const parts = []
      if (binding.ctrl) parts.push('Ctrl')
      if (binding.alt) parts.push('Alt')
      if (binding.meta) parts.push('Meta')
      if (binding.shift && binding.key.length > 1) parts.push('Shift')
      const named = KEY_LABELS[binding.key]
      parts.push(named !== undefined ? named : (binding.key.length === 1 ? binding.key.toUpperCase() : binding.key))
      return parts.join('+')
    }

    /**
     * @param {object[]} bindings - every binding of one action.
     * @returns {string} their labels, or 未绑定.
     */
    function bindingLabel(bindings) {
      const list = bindingList(bindings)
      return list.length === 0 ? format('shortcutsUnbound') : list.map(oneBindingLabel).join(' / ')
    }

    /**
     * The style instruction a session seed uses: the user's own text when set,
     * otherwise the built-in one. Users may want "简短" to mean something else,
     * or add their own house rules.
     * @param {'daily' | 'quality'} mode - which mode's prompt.
     * @returns {string} the instruction line.
     */
    function readStylePrompt(mode) {
      const key = `pdfdesk:ai-style:${mode === 'quality' ? 'quality' : 'daily'}`
      try {
        const custom = window.localStorage.getItem(key)
        if (custom !== null && custom.trim() !== '') return custom.trim()
      } catch {
        // storage unavailable: use the default
      }
      return DEFAULT_STYLE[mode === 'quality' ? 'quality' : 'daily']
    }

    /**
     * @param {'daily' | 'quality'} mode - which mode.
     * @param {string} value - replacement text; blank clears the override.
     * @returns {void}
     */
    function writeStylePrompt(mode, value) {
      const key = `pdfdesk:ai-style:${mode === 'quality' ? 'quality' : 'daily'}`
      try {
        const text = String(value ?? '').trim()
        if (text === '') window.localStorage.removeItem(key)
        else window.localStorage.setItem(key, text)
      } catch {
        // storage unavailable
      }
    }

    /**
     * A boolean preference stored on this machine. Each chapter used to ask the
     * same two questions (cost, overwrite); remembering the answers is what
     * removes the repeated clicks.
     * @param {string} key - localStorage key.
     * @param {boolean} fallback - value when nothing is stored.
     * @returns {boolean} the preference.
     */
    function readPrefBool(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key)
        return raw === null ? fallback : raw === '1'
      } catch {
        return fallback
      }
    }

    function writePrefBool(key, value) {
      try {
        window.localStorage.setItem(key, value ? '1' : '0')
      } catch {
        // storage unavailable
      }
    }

    /** Where "invert paper" lives: `auto` follows the DSH colour scheme. */
    const PAPER_MODES = ['auto', 'on', 'off']

    /**
     * The remembered paper mode.
     * @returns {'auto'|'on'|'off'} the stored mode (`auto` when nothing is stored).
     */
    function readPaperMode() {
      try {
        const raw = window.localStorage.getItem(PAPER_MODE_KEY) ?? ''
        return PAPER_MODES.includes(raw) ? /** @type {'auto'|'on'|'off'} */ (raw) : 'auto'
      } catch {
        return 'auto'
      }
    }

    /**
     * Remember the paper mode and tell every mounted surface, so the reader,
     * the right preview and the settings row never disagree.
     * @param {string} mode - `auto`, `on` or `off`; anything else means `auto`.
     * @returns {string} the stored mode.
     */
    function writePaperMode(mode) {
      const next = PAPER_MODES.includes(mode) ? mode : 'auto'
      try {
        window.localStorage.setItem(PAPER_MODE_KEY, next)
      } catch {
        // storage unavailable: the choice lasts for this visit
      }
      try {
        window.dispatchEvent(new CustomEvent(PAPER_MODE_EVENT, { detail: next }))
      } catch {
        // a host without CustomEvent: the next mount reads the stored value
      }
      return next
    }

    /**
     * The next stop on the quick switch's three-state cycle. The switch used to
     * read the resolved colour and pin `on`/`off`, which quietly turned the
     * remembered `auto` into a fixed choice; cycling keeps all three reachable.
     * @param {string} mode - `auto`, `on` or `off`, or anything stored before.
     * @returns {'auto'|'on'|'off'} the next mode (an unknown value reads `auto`).
     */
    function nextPaperMode(mode) {
      if (mode === 'on') return 'off'
      if (mode === 'off') return 'auto'
      return mode === 'auto' ? 'on' : 'auto'
    }

    /**
     * Whether DSH is showing its dark palette. The shell publishes this as the
     * presence of `data-ds-dark-theme` on body (the value is empty); older
     * shells publish only `data-ds-theme-source`, so the OS preference is the
     * fallback only when that marker is missing.
     * @returns {boolean} true when the shell is dark.
     */
    function readThemeDark() {
      if (typeof document === 'undefined' || document.body === null) return false
      const body = document.body
      if (typeof body.hasAttribute === 'function' && body.hasAttribute('data-ds-dark-theme')) return true
      const root = document.documentElement
      const sourced = root !== null && root !== undefined && typeof root.hasAttribute === 'function'
        && root.hasAttribute('data-ds-theme-source')
      if (!sourced
        && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        return window.matchMedia('(prefers-color-scheme: dark)').matches
      }
      return false
    }

    /**
     * The paper mode plus the resolved inversion for this surface. Every pane
     * calls this hook; changes are broadcast, so the reader and the right
     * preview flip together and survive a reload.
     * @returns {{mode: string, inverted: boolean, setMode: Function}} the state.
     */
    function usePaperMode() {
      const [mode, setModeState] = useState(readPaperMode)
      const [dark, setDark] = useState(readThemeDark)
      useEffect(() => {
        const reread = () => setModeState(readPaperMode())
        const onStorage = event => {
          if (event !== null && event.key !== null && event.key !== PAPER_MODE_KEY) return
          reread()
        }
        window.addEventListener(PAPER_MODE_EVENT, reread)
        window.addEventListener('storage', onStorage)
        const media = typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-color-scheme: dark)')
          : null
        const onMedia = () => setDark(readThemeDark())
        if (media !== null && typeof media.addEventListener === 'function') {
          media.addEventListener('change', onMedia)
        }
        const body = typeof document === 'undefined' ? null : document.body
        let observer = null
        if (body !== null && typeof MutationObserver === 'function') {
          observer = new MutationObserver(() => setDark(readThemeDark()))
          observer.observe(body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
          const root = document.documentElement
          if (root !== null && root !== undefined) {
            observer.observe(root, { attributes: true, attributeFilter: ['data-ds-theme-source'] })
          }
        }
        // Another surface may have flipped the theme between the first render
        // and the observer being attached.
        setDark(readThemeDark())
        return () => {
          window.removeEventListener(PAPER_MODE_EVENT, reread)
          window.removeEventListener('storage', onStorage)
          if (media !== null && typeof media.removeEventListener === 'function') {
            media.removeEventListener('change', onMedia)
          }
          if (observer !== null) observer.disconnect()
        }
      }, [])
      const setMode = useCallback(next => writePaperMode(next), [])
      const inverted = mode === 'on' || (mode === 'auto' && dark)
      return { mode, inverted, setMode }
    }

    /** What a new session delivers: answer in the conversation, ship an HTML product, or both. */
    const OUTPUT_MODES = ['chat', 'html', 'both']

    /**
     * The remembered default output. Profiles written before this setting
     * existed have no value, and every one of their sessions got both, so that
     * is the fallback; an unreadable value is treated the same way.
     * @returns {'chat'|'html'|'both'} the stored mode.
     */
    function readOutputMode() {
      try {
        const raw = window.localStorage.getItem(OUTPUT_MODE_KEY) ?? ''
        return OUTPUT_MODES.includes(raw) ? /** @type {'chat'|'html'|'both'} */ (raw) : 'both'
      } catch {
        return 'both'
      }
    }

    /**
     * Remember the default output for the next session seed. An unknown value
     * stores `both`; a storage failure only loses the preference, never a
     * conversation.
     * @param {string} value - `chat`, `html` or `both`; anything else means `both`.
     * @returns {'chat'|'html'|'both'} the stored mode.
     */
    function writeOutputMode(value) {
      const next = OUTPUT_MODES.includes(value) ? /** @type {'chat'|'html'|'both'} */ (value) : 'both'
      try {
        window.localStorage.setItem(OUTPUT_MODE_KEY, next)
      } catch {
        // storage unavailable: the choice lasts for this visit
      }
      return next
    }

    /** The three answers: ask every time, split by itself, never ask. */
    const IMPORT_SPLIT_CHOICES = ['ask', 'split', 'later']

    /**
     * The remembered answer to "split it now?" after an import.
     * @returns {'ask'|'split'|'later'} the stored choice (`ask` when nothing is stored).
     */
    function readImportSplitChoice() {
      try {
        const raw = window.localStorage.getItem(IMPORT_SPLIT_KEY) ?? ''
        return IMPORT_SPLIT_CHOICES.includes(raw) ? /** @type {'ask'|'split'|'later'} */ (raw) : 'ask'
      } catch {
        return 'ask'
      }
    }

    /**
     * Remember the answer; `ask` is what the settings row writes to restore the
     * question.
     * @param {string} value - `ask`, `split` or `later`.
     * @returns {'ask'|'split'|'later'} the stored choice.
     */
    function writeImportSplitChoice(value) {
      const next = IMPORT_SPLIT_CHOICES.includes(value) ? /** @type {'ask'|'split'|'later'} */ (value) : 'ask'
      try {
        window.localStorage.setItem(IMPORT_SPLIT_KEY, next)
      } catch {
        // storage unavailable
      }
      return next
    }

    /**
     * @returns {'daily' | 'quality'} the stored reading mode; `daily` by default
     * because a chapter-sized prefix costs 11k–40k tokens per session.
     */
    function readAiMode() {
      try {
        return window.localStorage.getItem(AI_MODE_KEY) === 'quality' ? 'quality' : 'daily'
      } catch {
        return 'daily'
      }
    }

    /**
     * @param {'daily' | 'quality'} value - mode to store.
     * @returns {'daily' | 'quality'} the value that was stored.
     */
    function writeAiMode(value) {
      const next = value === 'quality' ? 'quality' : 'daily'
      try {
        window.localStorage.setItem(AI_MODE_KEY, next)
      } catch {
        // storage unavailable: the mode applies for this page load only
      }
      return next
    }

    /**
     * The reader's warm-bitmap budget. Read at the moment a page is released, so
     * a change in Settings applies without reopening the book.
     * @returns {number} 2–8, default 5.
     */
    function readPageCacheLimit() {
      try {
        const raw = Number(window.localStorage.getItem(PAGE_CACHE_LIMIT_KEY))
        if (!Number.isFinite(raw) || raw === 0) return 5
        return Math.min(8, Math.max(2, Math.round(raw)))
      } catch {
        return 5
      }
    }

    /**
     * @param {unknown} value - requested limit.
     * @returns {number} the clamped value that was stored.
     */
    function writePageCacheLimit(value) {
      const next = Math.min(8, Math.max(2, Math.round(Number(value) || 5)))
      try {
        window.localStorage.setItem(PAGE_CACHE_LIMIT_KEY, String(next))
      } catch {
        // storage unavailable
      }
      return next
    }

    /**
     * Preferences worth carrying between machines. Per-page annotation, mask and
     * position caches are large and rebuildable, so they never enter a settings
     * blob: a profile full of them used to blow past the request cap.
     * @param {string} key - localStorage key.
     * @returns {boolean} whether the key is a portable preference.
     */
    function isPortableSetting(key) {
      if (typeof key !== 'string' || !key.startsWith('pdfdesk:')) return false
      // The workspace layout names this device's open documents (and the
      // produced PDFs on this disk); the plan keeps it out of backups and
      // migration packs, so it must not ride along with the settings blob.
      if (key === WORKSPACE_LAYOUT_KEY) return false
      return !/^pdfdesk:(masks|annots|page|partial|translate-job|shared-branch|diag|debug|dev-mode)\b/.test(key)
    }

export {
  readShortcutBindings,
  writeShortcutBindings,
  bindingOf,
  bindingLabel,
  bindingList,
  oneBindingLabel,
  SHORTCUT_ACTIONS,
  KEY_LABELS,
  readPageCacheLimit,
  writePageCacheLimit,
  readImportSplitChoice,
  writeImportSplitChoice,
  readAiMode,
  writeAiMode,
  readStylePrompt,
  writeStylePrompt,
  readPrefBool,
  writePrefBool,
  isPortableSetting,
  refreshXiaolaiFont,
  applyXiaolaiFace,
  XIAOLAI_STYLE_ID,
  AI_CHOICE_KEYS,
  readAiChoice,
  writeAiChoice,
  loadAiCatalog,
  resolvedAiModel,
  modelReadsImages,
  usePaperMode,
  readPaperMode,
  writePaperMode,
  nextPaperMode,
  readThemeDark,
  PAPER_MODES,
  WORKFLOWS,
  readWorkflowMode,
  writeWorkflowMode,
  useWorkflowMode,
  IMPORT_SPLIT_CHOICES,
  OUTPUT_MODES,
  readOutputMode,
  writeOutputMode,
}
