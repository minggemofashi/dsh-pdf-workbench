/**
 * The general-conversation registry.
 *
 * Every session created by the plugin's 「通用会话」 entry is a real Host
 * Session with the native `chat` preset. This durable registry is the plugin's
 * own tag: it remembers which Workspace the session belongs to (the native list
 * summary only carries a cwd), when the entry was created, and when its first
 * message was accepted. The native Session list remains the authority for
 * title, running state and last activity.
 *
 * Schema: `{ version: 2, entries: { <sessionId>: { workspaceId, cwd, createdAt,
 * startedAt, trashedAt } } }`. `startedAt` is null for a just-created blank; a
 * non-null value keeps a sent session visible even while the native list is
 * catching up. `trashedAt` is the plugin recycle-bin timestamp: a trashed
 * Session stays in the registry until restored or cleared, while the native
 * archive set hides it from the normal sidebar. Version-1 rows without
 * `trashedAt` read as not trashed.
 * A damaged file reads as empty, and every write is atomic.
 *
 * @module dsh-pdf-workbench/stores/general
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** File format version. */
const VERSION = 2

/** A session id: the only shape this store accepts. */
const SESSION_ID = /^[\w-]{1,80}$/

/** Upper bounds mirroring the other plugin registries. */
const MAX_WORKSPACE = 200
const MAX_CWD = 1000

/**
 * A stored entry before validation.
 * @typedef {object} StoredGeneralEntry
 * @property {unknown} [workspaceId] - the owning Workspace.
 * @property {unknown} [cwd] - the Workspace directory at creation.
 * @property {unknown} [createdAt] - first registration time, epoch ms.
 * @property {unknown} [startedAt] - first accepted human prompt, epoch ms or null.
 * @property {unknown} [trashedAt] - plugin recycle-bin time, epoch ms or null.
 */

/**
 * @typedef {object} GeneralEntry
 * @property {string} workspaceId - the owning Workspace.
 * @property {string} cwd - the Workspace directory at creation.
 * @property {number} createdAt - first registration time, epoch ms.
 * @property {number | null} startedAt - first accepted human prompt, epoch ms.
 * @property {number | null} trashedAt - plugin recycle-bin time, epoch ms or null.
 */

/**
 * Validate one stored complete entry.
 * @param {*} value - raw stored value.
 * @returns {GeneralEntry | null} the entry, or null when incomplete.
 */
function sanitizeEntry(value) {
  if (value === null || typeof value !== 'object') return null
  const workspaceId = typeof value.workspaceId === 'string' ? value.workspaceId.trim() : ''
  if (workspaceId === '' || workspaceId.length > MAX_WORKSPACE) return null
  const cwd = typeof value.cwd === 'string' && value.cwd.length <= MAX_CWD ? value.cwd : ''
  const createdAt = typeof value.createdAt === 'number' && Number.isFinite(value.createdAt) ? value.createdAt : 0
  if (createdAt <= 0) return null
  const startedAt = value.startedAt === null || value.startedAt === undefined
    ? null
    : typeof value.startedAt === 'number' && Number.isFinite(value.startedAt) && value.startedAt > 0
      ? value.startedAt
      : null
  const trashedAt = value.trashedAt === null || value.trashedAt === undefined
    ? null
    : typeof value.trashedAt === 'number' && Number.isFinite(value.trashedAt) && value.trashedAt > 0
      ? value.trashedAt
      : null
  return { workspaceId, cwd, createdAt, startedAt, trashedAt }
}

/**
 * Read the registry; a damaged file reads as empty.
 * @param {string} file - absolute path of `sessions.json`.
 * @returns {Promise<Record<string, GeneralEntry>>} entries by session id.
 */
async function readFileEntries(file) {
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch {
    return {}
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    return {}
  }
  const raw = parsed !== null && typeof parsed === 'object' && parsed.entries !== null && typeof parsed.entries === 'object'
    ? parsed.entries
    : {}
  /** @type {Record<string, GeneralEntry>} */
  const entries = {}
  for (const [sessionId, value] of Object.entries(raw)) {
    if (!SESSION_ID.test(sessionId)) continue
    const entry = sanitizeEntry(value)
    if (entry !== null) entries[sessionId] = entry
  }
  return entries
}

/**
 * Durable registry of the plugin's native-chat conversations.
 */
export class GeneralStore {
  /**
   * @param {string} file - absolute path of the registry JSON.
   */
  constructor(file) {
    this.file = file
    this.entries = {}
    this.ready = this.load()
    this.queue = Promise.resolve()
  }

  /** Load once; later failures read as empty. */
  async load() {
    this.entries = await readFileEntries(this.file)
  }

  /**
   * Snapshot of every registered general conversation.
   * @returns {Promise<Record<string, GeneralEntry>>} entries by session id.
   */
  async list() {
    await this.ready
    return { ...this.entries }
  }

  /**
   * Read one entry.
   * @param {string} sessionId - the session.
   * @returns {Promise<GeneralEntry | null>} the entry.
   */
  async get(sessionId) {
    await this.ready
    return this.entries[sessionId] ?? null
  }

  /**
   * Register a session or extend its existing entry.
   *
   * Creation supplies `workspaceId`/`cwd`; later calls may supply only the
   * session id and `startedAt`. Existing fields are preserved, so a retried
   * first-message write cannot reset creation metadata.
   *
   * @param {string} sessionId - the session.
   * @param {StoredGeneralEntry} value - entry fields to set.
   * @returns {Promise<GeneralEntry>} the durable entry.
   */
  async put(sessionId, value) {
    if (!SESSION_ID.test(sessionId)) throw new Error('sessionId 不合法')
    const input = value !== null && typeof value === 'object' ? value : {}
    await this.ready
    const previous = this.entries[sessionId] ?? null
    let workspaceId = previous === null ? '' : previous.workspaceId
    if (input.workspaceId !== undefined) {
      workspaceId = typeof input.workspaceId === 'string' ? input.workspaceId.trim() : ''
      if (workspaceId === '' || workspaceId.length > MAX_WORKSPACE) throw new Error('workspaceId 不合法')
    }
    if (workspaceId === '') throw new Error('workspaceId 缺失')
    let cwd = previous === null ? '' : previous.cwd
    if (input.cwd !== undefined) {
      if (typeof input.cwd !== 'string' || input.cwd.length > MAX_CWD) throw new Error('cwd 不合法')
      cwd = input.cwd
    }
    let createdAt = previous === null ? Date.now() : previous.createdAt
    if (input.createdAt !== undefined) {
      const requested = Number(input.createdAt)
      if (!Number.isFinite(requested) || requested <= 0) throw new Error('createdAt 不合法')
      if (previous === null) createdAt = Math.floor(requested)
    }
    let startedAt = previous === null ? null : previous.startedAt
    if (input.startedAt !== undefined) {
      if (input.startedAt === null) startedAt = null
      else {
        const requested = Number(input.startedAt)
        if (!Number.isFinite(requested) || requested <= 0) throw new Error('startedAt 不合法')
        // The field is the FIRST accepted prompt. Later sends carry a newer
        // clock value, but rewriting it would rewrite history.
        if (startedAt === null) startedAt = Math.floor(requested)
      }
    }
    let trashedAt = previous === null ? null : previous.trashedAt
    if (input.trashedAt !== undefined) {
      if (input.trashedAt === null) trashedAt = null
      else {
        const requested = Number(input.trashedAt)
        if (!Number.isFinite(requested) || requested <= 0) throw new Error('trashedAt 不合法')
        trashedAt = Math.floor(requested)
      }
    }
    const entry = { workspaceId, cwd, createdAt, startedAt, trashedAt }
    this.entries = { ...this.entries, [sessionId]: entry }
    const write = this.queue.then(() => this.flush())
    this.queue = write.catch(() => {})
    await write
    return { ...entry }
  }

  /**
   * Permanently forget the plugin's recycle-bin tags for one Workspace.
   *
   * This only removes plugin registry rows; the Host has no public session-log
   * deletion API here, so the native archived Sessions and their files stay
   * untouched. Non-trashed entries and other Workspaces are preserved.
   *
   * @param {string} workspaceId - Workspace whose trash is cleared.
   * @returns {Promise<number>} number of plugin entries removed.
   */
  async clearTrash(workspaceId) {
    const wanted = typeof workspaceId === 'string' ? workspaceId.trim() : ''
    if (wanted === '' || wanted.length > MAX_WORKSPACE) throw new Error('workspaceId 不合法')
    await this.ready
    const next = { ...this.entries }
    let removed = 0
    for (const [sessionId, entry] of Object.entries(next)) {
      if (entry.workspaceId === wanted && entry.trashedAt !== null && entry.trashedAt !== undefined) {
        delete next[sessionId]
        removed += 1
      }
    }
    if (removed === 0) return 0
    this.entries = next
    const write = this.queue.then(() => this.flush())
    this.queue = write.catch(() => {})
    await write
    return removed
  }

  /** Persist atomically. */
  async flush() {
    await mkdir(dirname(this.file), { recursive: true })
    const temporary = `${this.file}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify({ version: VERSION, entries: this.entries }, null, 2)}\n`, 'utf8')
    await rename(temporary, this.file)
  }
}
