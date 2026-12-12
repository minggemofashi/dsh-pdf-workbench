/**
 * The pomodoro reminder quotes: the localStorage key shared with the
 * dsh-study-clock bundle, the built-in defaults, and the import/export forms
 * the 「消息编辑」 tab offers.
 *
 * The key, the `{ text, on }` shape and the defaults are a contract with
 * `packages/study-clock/client.js`; that bundle cannot import from here, so the
 * two copies move together.
 * @module dsh-pdf-workbench/client/features/insights/messages
 */

import { format } from '../../shared/locale.js'
import { STUDY_CLOCK_MESSAGES_EVENT } from '../../shared/events.js'
import { CLOCK_MESSAGES_KEY } from '../../shared/storage-keys.js'

    /** Longest one message may be, and the most one list may hold. */
    const MESSAGE_MAX_CHARS = 300
    const MESSAGE_MAX_ITEMS = 80

    /** The two lists the editor tabs swap between. */
    const MESSAGE_CATEGORIES = ['rest', 'long']

    /**
     * The factory quotes the capsule also carries. A missing storage key means
     * "never edited", so these are what the reader hears on a fresh install.
     */
    const CLOCK_MESSAGE_DEFAULTS = Object.freeze({
      long: Object.freeze([
        { text: '已长考 {分钟} 分钟了，注意时间分配', on: true },
        { text: '思考 {分钟} 分钟也很棒了，我们看看下一页吧', on: true },
        { text: '不愧是你，居然已经长考 {分钟} 分钟了吗？', on: true },
        { text: '我的天哪机器人大人，启动了 {分钟} 分钟', on: true },
      ]),
      rest: Object.freeze([
        { text: '休息结束，回到书里吧', on: true },
        { text: '眼睛放松好了吗？下一页在等你', on: true },
        { text: '休息完了，继续刚才的思路', on: true },
        { text: '机器人大人，休息好了，开工吧', on: true },
      ]),
    })

    /**
     * One list into `{ text, on }` entries. Strings are accepted as enabled
     * entries so a hand-written or older value still loads.
     * @param {unknown} input - one stored list.
     * @returns {{ text: string, on: boolean }[]} normalized entries.
     */
    function normalizeEntries(input) {
      return (Array.isArray(input) ? input : [])
        .map(item => {
          if (typeof item === 'string') {
            const text = item.trim().slice(0, MESSAGE_MAX_CHARS)
            return text === '' ? null : { text, on: true }
          }
          if (item !== null && typeof item === 'object') {
            const text = String(item.text ?? '').trim().slice(0, MESSAGE_MAX_CHARS)
            return text === '' ? null : { text, on: item.on !== false }
          }
          return null
        })
        .filter(item => item !== null)
        .slice(0, MESSAGE_MAX_ITEMS)
    }

    /**
     * Both lists from a stored value.
     * @param {unknown} value - stored or partial messages.
     * @returns {{ long: object[], rest: object[] }} normalized messages.
     */
    function normalizeClockMessages(value) {
      // Stored JSON is untyped; both lists stay `unknown` until a normalizer runs.
      const source = value !== null && typeof value === 'object'
        ? /** @type {{ long?: unknown, rest?: unknown }} */ (value)
        : {}
      return {
        long: normalizeEntries(source.long),
        rest: normalizeEntries(source.rest),
      }
    }

    /**
     * @returns {{ long: object[], rest: object[] }} the effective messages.
     */
    function readClockMessages() {
      try {
        const raw = window.localStorage.getItem(CLOCK_MESSAGES_KEY)
        // A missing key is "never edited" and gets the built-in quotes; an
        // empty stored list is deliberate and stays empty.
        if (raw === null || raw === '') return normalizeClockMessages(CLOCK_MESSAGE_DEFAULTS)
        return normalizeClockMessages(JSON.parse(raw))
      } catch {
        return normalizeClockMessages(CLOCK_MESSAGE_DEFAULTS)
      }
    }

    /**
     * Store both lists and tell the capsule, which keeps its own copy in memory.
     * @param {{ long: object[], rest: object[] }} messages - the next value.
     * @returns {{ long: object[], rest: object[] }} what was stored.
     */
    function writeClockMessages(messages) {
      const next = normalizeClockMessages(messages)
      try {
        window.localStorage.setItem(CLOCK_MESSAGES_KEY, JSON.stringify(next))
      } catch {
        // A full or blocked storage leaves the capsule on its last copy.
      }
      window.dispatchEvent(new CustomEvent(STUDY_CLOCK_MESSAGES_EVENT, { detail: next }))
      return next
    }

    /**
     * Parse one imported file. `.json` may hold one array (the active list) or
     * an object with `long` / `rest`; anything else is one message per line,
     * with `#` lines treated as comments.
     * @param {string} body - the file text.
     * @param {string} name - the file name (picks the format).
     * @returns {{ list?: object[], long?: object[], rest?: object[] }} entries to merge.
     */
    function parseMessageFile(body, name) {
      const text = String(body ?? '')
      const fileName = String(name ?? '').toLowerCase()
      const looksJson = fileName.endsWith('.json') || /^\s*[[{]/u.test(text)
      if (looksJson) {
        let parsed
        try {
          parsed = JSON.parse(text)
        } catch {
          throw new Error(format('insightsImportBadFile'))
        }
        if (Array.isArray(parsed)) {
          const list = normalizeEntries(parsed)
          if (list.length === 0) throw new Error(format('insightsImportNone'))
          return { list }
        }
        if (parsed !== null && typeof parsed === 'object') {
          const long = normalizeEntries(parsed.long)
          const rest = normalizeEntries(parsed.rest)
          if (long.length === 0 && rest.length === 0) throw new Error(format('insightsImportNone'))
          return { long, rest }
        }
        throw new Error(format('insightsImportBadFile'))
      }
      const list = normalizeEntries(text.split(/\r?\n/u)
        .map(line => line.trim())
        .filter(line => line !== '' && !line.startsWith('#')))
      if (list.length === 0) throw new Error(format('insightsImportNone'))
      return { list }
    }

    /**
     * Append parsed entries to one list, skipping duplicate texts and keeping
     * both lists inside their caps.
     * @param {{ long: object[], rest: object[] }} current - the editor's value.
     * @param {{ list?: object[], long?: object[], rest?: object[] }} incoming - parsed file.
     * @param {'long' | 'rest'} category - where a bare list goes.
     * @returns {{ messages: object, added: number }} the next value and how many entries landed.
     */
    function mergeClockMessages(current, incoming, category) {
      const messages = normalizeClockMessages(current)
      const next = { long: [...messages.long], rest: [...messages.rest] }
      const list = Array.isArray(incoming.list) ? normalizeEntries(incoming.list) : []
      const longIn = Array.isArray(incoming.long) ? normalizeEntries(incoming.long) : []
      const restIn = Array.isArray(incoming.rest) ? normalizeEntries(incoming.rest) : []
      const groups = {
        long: [...longIn, ...(category === 'long' ? list : [])],
        rest: [...restIn, ...(category === 'rest' ? list : [])],
      }
      let added = 0
      for (const key of ['long', 'rest']) {
        const seen = new Set(next[key].map(item => item.text))
        for (const item of groups[key]) {
          if (next[key].length >= MESSAGE_MAX_ITEMS) break
          if (item.text === '' || seen.has(item.text)) continue
          next[key].push({ text: item.text, on: item.on !== false })
          seen.add(item.text)
          added += 1
        }
      }
      return { messages: next, added }
    }

    /**
     * @param {{ long: object[], rest: object[] }} messages - the editor's value.
     * @returns {string} a JSON document that `parseMessageFile` accepts back.
     */
    function clockMessagesJson(messages) {
      const value = normalizeClockMessages(messages)
      return `${JSON.stringify({ version: 1, long: value.long, rest: value.rest }, null, 2)}\n`
    }

    /**
     * Download one text file through a temporary object URL.
     * @param {string} name - suggested file name.
     * @param {string} body - file text.
     * @param {string} type - MIME type.
     * @returns {void}
     */
    function downloadText(name, body, type) {
      const url = URL.createObjectURL(new Blob([body], { type }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 2000)
    }

export {
  CLOCK_MESSAGE_DEFAULTS,
  MESSAGE_CATEGORIES,
  MESSAGE_MAX_CHARS,
  MESSAGE_MAX_ITEMS,
  clockMessagesJson,
  downloadText,
  mergeClockMessages,
  normalizeClockMessages,
  parseMessageFile,
  readClockMessages,
  writeClockMessages,
}
