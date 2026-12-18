/**
 * Shared root directory for every general conversation's attachment library.
 *
 * The default stays `config.generalAttachmentsDir`; a user-selected directory is
 * only a plugin-local setting here. Switching it never moves or deletes files
 * from the previous directory. Paths are validated as absolute directories and
 * missing directories are created on save.
 *
 * On disk: `general/attachment-settings.json`, schema v1:
 * `{ version: 1, root: string | null }` (`null` means the default).
 *
 * @module dsh-pdf-workbench/stores/general-attachment-settings
 */
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, resolve } from 'node:path'

const VERSION = 1
const MAX_ROOT_LENGTH = 2048

/** @param {string} message - why the proposed root is not usable. */
function invalidRoot(message) {
  return Object.assign(new Error(message), { code: 'invalid-root' })
}

/**
 * Validate and normalize a user-supplied root spelling without touching disk.
 * @param {unknown} value - proposed absolute directory path.
 * @returns {string} normalized absolute path.
 */
export function normalizeGeneralAttachmentRoot(value) {
  if (typeof value !== 'string') throw invalidRoot('附件根目录必须是磁盘绝对路径')
  const raw = value.trim()
  if (raw === '' || raw.length > MAX_ROOT_LENGTH || raw.includes('\u0000')) throw invalidRoot('附件根目录不能为空且必须是有效的绝对路径')
  if (!isAbsolute(raw)) throw invalidRoot('附件根目录必须是磁盘绝对路径')
  const normalized = resolve(raw)
  if (normalized.length > MAX_ROOT_LENGTH) throw invalidRoot('附件根目录路径过长')
  return normalized
}

/**
 * Validate an absolute path as a directory, creating it when it does not exist.
 * @param {unknown} value - proposed absolute directory path.
 * @returns {Promise<string>} normalized absolute directory path.
 */
export async function ensureGeneralAttachmentRoot(value) {
  const root = normalizeGeneralAttachmentRoot(value)
  let info = null
  try {
    info = await stat(root)
  } catch (error) {
    if (error === null || error === undefined || error.code !== 'ENOENT') throw invalidRoot('附件根目录无法访问')
  }
  if (info !== null && !info.isDirectory()) throw invalidRoot('附件根目录不是文件夹')
  if (info === null) {
    try {
      await mkdir(root, { recursive: true })
    } catch {
      throw invalidRoot('无法创建附件根目录')
    }
    info = await stat(root).catch(() => null)
    if (info === null || !info.isDirectory()) throw invalidRoot('附件根目录不可用')
  }
  return root
}

export class GeneralAttachmentSettingsStore {
  /**
   * @param {string} file - absolute path of `general/attachment-settings.json`.
   * @param {string} defaultRoot - `config.generalAttachmentsDir`.
   */
  constructor(file, defaultRoot) {
    this.file = file
    this.defaultRoot = defaultRoot
    /** @type {string | null} */
    this.root = null
    this.queue = Promise.resolve()
    this.ready = this.load()
  }

  async load() {
    let parsed
    try {
      parsed = JSON.parse(await readFile(this.file, 'utf8'))
    } catch {
      this.root = null
      return
    }
    if (parsed === null || typeof parsed !== 'object' || typeof parsed.root !== 'string') {
      this.root = null
      return
    }
    try {
      this.root = normalizeGeneralAttachmentRoot(parsed.root)
    } catch {
      this.root = null
    }
  }

  async persist(root) {
    const write = this.queue.then(async () => {
      await mkdir(dirname(this.file), { recursive: true })
      const temporary = `${this.file}.${process.pid}.tmp`
      try {
        await writeFile(temporary, `${JSON.stringify({ version: VERSION, root }, null, 2)}\n`, 'utf8')
        await rename(temporary, this.file)
      } catch (error) {
        await unlink(temporary).catch(() => {})
        throw error
      }
    })
    this.queue = write.catch(() => {})
    await write
    this.root = root
  }

  /** @returns {Promise<{ root: string, defaultRoot: string, custom: boolean }>} the active and default roots. */
  async describe() {
    await this.ready
    return {
      root: this.root === null ? this.defaultRoot : this.root,
      defaultRoot: this.defaultRoot,
      custom: this.root !== null,
    }
  }

  /** @returns {Promise<string>} the root every current attachment route/tool must use. */
  async currentRoot() {
    await this.ready
    return this.root === null ? this.defaultRoot : this.root
  }

  /**
   * Persist a new absolute directory for future attachment reads and writes.
   * @param {unknown} value - absolute directory path.
   * @returns {Promise<{ root: string, defaultRoot: string, custom: boolean }>} the active setting.
   */
  async setRoot(value) {
    await this.ready
    const root = await ensureGeneralAttachmentRoot(value)
    await this.persist(root)
    return this.describe()
  }

  /** @returns {Promise<{ root: string, defaultRoot: string, custom: boolean }>} the default setting. */
  async resetRoot() {
    await this.ready
    await this.persist(null)
    return this.describe()
  }
}
