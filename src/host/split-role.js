/**
 * The split role as a system-prompt section.
 *
 * The role card ships inside this package (`tools/split-role.md`), so every
 * machine that installs the plugin gets the same identity. A session started in
 * a library folder — which is what the split button creates — receives the card
 * as a system section, so the composer prompt can stay one line.
 *
 * The library folder alone is not enough: chapter base/branch sessions also run
 * with `cwd = <library>` and would otherwise receive the splitter identity. The
 * provider additionally requires the session's first user message to be the
 * split prompt, which the client still writes for the one split conversation.
 *
 * The library list is re-read at most once every few seconds: libraries are
 * added and removed while the Host runs, and a stale list would silently stop
 * injecting the role.
 * @module dsh-pdf-workbench/split-role
 */
import { readFileSync } from 'node:fs'
import { join, sep } from 'node:path'

/** How long the role text and library list stay cached, in milliseconds. */
const CACHE_MS = 5000

/**
 * The split conversation's first composer line. The role card used to be
 * injected into every session whose cwd sat inside a library — which also
 * matched every chapter conversation (base, branch and plain fallback), so a
 * 导读 session opened with the splitter identity (T-20261206-35). The first
 * user message is the stable, host-visible marker of the one session that
 * actually asked for the splitter: the client still writes this line.
 */
const SPLIT_PROMPT = /你是本库的拆书员|You are the splitter of this library/u

/**
 * The text of a message's first text block, or ''.
 * @param {unknown} content - a message content array.
 * @returns {string} the text.
 */
function firstText(content) {
  if (!Array.isArray(content)) return ''
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string' && block.text !== '') {
      return block.text
    }
  }
  return ''
}

/**
 * The first user text a session ever received, from the committed message or
 * the inbox event that precedes it. Only the first candidate is inspected, so
 * a large seeded branch does not rescan its whole log on every step.
 * @param {object} session - the Session.
 * @returns {string} the first user text, or '' when none has been logged yet.
 */
function firstUserText(session) {
  if (session === null || typeof session !== 'object' || typeof session.snapshotEvents !== 'function') return ''
  let events
  try {
    events = session.snapshotEvents()
  } catch {
    return ''
  }
  if (!Array.isArray(events)) return ''
  for (const event of events) {
    if (event === null || typeof event !== 'object') continue
    if (event.type === 'user/message') {
      const text = firstText(event.data !== null && typeof event.data === 'object' ? event.data.content : undefined)
      if (text !== '') return text
      continue
    }
    if (event.type === 'agent/inbox/spliced') {
      const inserted = Array.isArray(event.data?.inserted) ? event.data.inserted : []
      for (const message of inserted) {
        const text = firstText(message !== null && typeof message === 'object' ? message.content : undefined)
        if (text !== '') return text
      }
    }
  }
  return ''
}

/** One path segment or a whole path, normalized for comparison. */
function normalize(path) {
  return String(path === undefined || path === null ? '' : path).replace(/[\\/]+/gu, sep).replace(/[\\/]+$/u, '').toLowerCase()
}

/**
 * Build the section text provider.
 * @param {{ toolsDir: string, librariesPath: string }} paths - where the card and the library list live.
 * @returns {(context: { session?: { header?: { cwd?: string } } }) => string} the provider.
 */
export function createSplitRoleSection(paths) {
  let text = ''
  let roots = []
  let loadedAt = 0
  const load = () => {
    const now = Date.now()
    if (now - loadedAt < CACHE_MS) return
    loadedAt = now
    try {
      text = readFileSync(join(paths.toolsDir, 'split-role.md'), 'utf8')
    } catch {
      text = ''
    }
    try {
      const parsed = JSON.parse(readFileSync(paths.librariesPath, 'utf8').replace(/^\uFEFF/u, ''))
      const items = parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.items) ? parsed.items : []
      roots = items
        .map(item => normalize(item === null || typeof item !== 'object' ? '' : item.libraryDir))
        .filter(root => root !== '')
    } catch {
      roots = []
    }
  }
  const splitSessions = new WeakMap()
  return context => {
    const session = context !== null && context !== undefined ? context.session : undefined
    const header = session !== null && session !== undefined && typeof session === 'object' ? session.header : undefined
    const cwd = header !== null && header !== undefined && typeof header === 'object' ? header.cwd : undefined
    if (typeof cwd !== 'string' || cwd === '') return ''
    load()
    if (text === '') return ''
    const here = normalize(cwd)
    const inside = roots.some(root => here === root || here.startsWith(`${root}${sep}`))
    if (!inside) return ''
    if (session === null || session === undefined || typeof session !== 'object') return ''
    let verdict = splitSessions.get(session)
    if (verdict === undefined) {
      const first = firstUserText(session)
      // No message yet: do not cache, the split prompt may arrive with the
      // first turn (the base/branch seeds already start with a non-split one).
      if (first === '') return ''
      verdict = SPLIT_PROMPT.test(first)
      splitSessions.set(session, verdict)
    }
    return verdict ? text : ''
  }
}
