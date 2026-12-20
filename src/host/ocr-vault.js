/**
 * The durable half of OCR: a versioned package stored inside the PDF itself.
 *
 * The cache under `.pdfdesk/cache/` remains a fast derived copy. The embedded
 * package is what survives clearing that cache, changing the book/chapter id,
 * moving the library or re-importing the same file. It is bound to the exact
 * bytes of the original PDF prefix; later writes only append revisions, so
 * that prefix stays stable.
 *
 * @module dsh-pdf-workbench/ocr-vault
 */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

/** Attachment name inside every PDF. */
export const OCR_PACKAGE_NAME = 'pdfdesk-ocr.json'
/** Format understood by this build. */
export const OCR_PACKAGE_FORMAT = 1
/** Package discriminator; unrelated JSON attachments are ignored. */
export const OCR_PACKAGE_KIND = 'pdfdesk-ocr'

/** One failure with a stable code and a readable Chinese message. */
export class OcrVaultError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'OcrVaultError'
    this.code = code
  }
}

/** SHA-256 of a byte range. */
export function sha256Bytes(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

/** The prefix anchor of a PDF whose bytes have not been appended to yet. */
export function anchorOf(buffer) {
  return { bytes: buffer.length, sha256: sha256Bytes(buffer) }
}

/**
 * Strip the stat-derived identity before it enters the PDF. Size and mtime
 * change when this package itself is appended; page count is the durable bit.
 */
export function durableSidecar(sidecar) {
  const value = sidecar !== null && typeof sidecar === 'object' ? sidecar : {}
  return { ...value, pdf: { pages: Number(value.pdf?.pages ?? (Array.isArray(value.pages) ? value.pages.length : 0)) } }
}

/** Wrap one OCR sidecar with the anchor it belongs to. */
export function makeOcrPackage(sidecar, anchor) {
  return {
    format: OCR_PACKAGE_FORMAT,
    kind: OCR_PACKAGE_KIND,
    anchor: { bytes: anchor.bytes, sha256: anchor.sha256 },
    data: durableSidecar(sidecar),
  }
}

/** Validate a parsed or serialized package and return its clean pieces. */
export function parseOcrPackage(value) {
  let parsed = value
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value)
    } catch {
      throw new OcrVaultError('invalid', 'PDF 内的 OCR 存档不是有效 JSON')
    }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new OcrVaultError('invalid', 'PDF 内的 OCR 存档结构不正确')
  }
  if (parsed.format !== OCR_PACKAGE_FORMAT || parsed.kind !== OCR_PACKAGE_KIND) {
    throw new OcrVaultError('unsupported', 'PDF 内的 OCR 存档版本不受支持')
  }
  const anchor = parsed.anchor
  const bytes = Number(anchor?.bytes)
  const sha256 = typeof anchor?.sha256 === 'string' ? anchor.sha256 : ''
  if (!Number.isInteger(bytes) || bytes <= 0 || !/^[a-f0-9]{64}$/u.test(sha256)) {
    throw new OcrVaultError('invalid', 'PDF 内的 OCR 存档来源凭据不完整')
  }
  const data = parsed.data
  if (data === null || typeof data !== 'object' || data.version !== 1 || !Array.isArray(data.pages) || data.pages.length === 0) {
    throw new OcrVaultError('invalid', 'PDF 内的 OCR 存档没有可用页面')
  }
  return { anchor: { bytes, sha256 }, data }
}

/**
 * Build the Python bridge. `run(script,args)` resolves to the script's stdout.
 * The runner is injected so the package core stays unit-testable without a
 * Python process, and so all spawns still use the Host's existing toolkit
 * environment and error handling.
 */
export function createOcrVault(options) {
  const run = typeof options?.run === 'function' ? options.run : null
  const script = typeof options?.script === 'string' ? options.script : ''
  if (run === null || script === '') throw new Error('createOcrVault needs run and script')

  async function command(args) {
    let stdout
    try {
      stdout = await run(script, args)
    } catch (error) {
      throw new OcrVaultError('tool-failed', `PDF OCR 存档工具不可用：${String(error && error.message ? error.message : error)}`)
    }
    let result
    try {
      result = JSON.parse(stdout)
    } catch {
      throw new OcrVaultError('invalid', 'PDF OCR 存档工具返回了无法解析的结果')
    }
    if (result === null || typeof result !== 'object') {
      throw new OcrVaultError('invalid', 'PDF OCR 存档工具返回了空结果')
    }
    return result
  }

  const indexFile = typeof options?.indexFile === 'string' ? options.indexFile : ''
  let index = null
  let indexWrite = Promise.resolve()
  const keyOfPath = path => resolve(path).replace(/\\/gu, '/').toLowerCase()

  /** Lazy in-memory view of the optional derived fingerprint index. */
  async function loadIndex() {
    if (index !== null) return index
    index = new Map()
    if (indexFile === '') return index
    try {
      const parsed = JSON.parse(await readFile(indexFile, 'utf8'))
      if (parsed !== null && typeof parsed === 'object' && parsed.format === 1 && parsed.files !== null && typeof parsed.files === 'object') {
        for (const [path, entry] of Object.entries(parsed.files)) {
          if (entry !== null && typeof entry === 'object' && Array.isArray(entry.pages)) index.set(path, entry)
        }
      }
    } catch {
      // A missing or damaged derived index is just a cold cache.
    }
    return index
  }

  /** Persist after the current mutation; cache IO must never fail an OCR call. */
  function queueIndexWrite() {
    if (indexFile === '' || index === null) return indexWrite
    const snapshot = JSON.stringify({ format: 1, files: Object.fromEntries(index) })
    indexWrite = indexWrite.then(async () => {
      const temporary = `${indexFile}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
      try {
        await mkdir(dirname(indexFile), { recursive: true })
        await writeFile(temporary, snapshot, 'utf8')
        await rename(temporary, indexFile)
      } catch {
        await rm(temporary, { force: true }).catch(() => {})
      }
    }).catch(() => {})
    return indexWrite
  }

  /** Record a file's page fingerprints for its current stat identity. */
  async function rememberFingerprints(source, info, pages) {
    const store = await loadIndex()
    store.set(keyOfPath(source), { size: info.size, mtimeMs: Math.round(info.mtimeMs), pages: [...pages] })
    await queueIndexWrite()
  }

  /**
   * Read the package from one PDF. A missing attachment is null; a damaged
   * one throws so a caller can decide whether to ignore it or report it.
   */
  async function read(source) {
    const result = await command(['read', source])
    if (result.ok !== true) {
      if (result.reason === 'missing') return null
      const error = result.error ?? {}
      throw new OcrVaultError(String(error.code ?? 'read-failed'), String(error.message ?? '读取 PDF 内的 OCR 存档失败'))
    }
    return parseOcrPackage(result.package)
  }

  /** Read the package only when its anchor still matches this PDF prefix. */
  async function readVerified(source, identity) {
    const pkg = await read(source)
    if (pkg === null) return null
    const bytes = await readFile(source)
    if (pkg.anchor.bytes > bytes.length || sha256Bytes(bytes.subarray(0, pkg.anchor.bytes)) !== pkg.anchor.sha256) {
      throw new OcrVaultError('anchor-mismatch', 'PDF 已不是生成 OCR 存档时的那份内容，未使用旧存档')
    }
    const sidecar = {
      ...pkg.data,
      pdf: {
        size: Number(identity?.size ?? bytes.length),
        mtimeMs: Number(identity?.mtimeMs ?? 0),
        pages: Number(identity?.pages ?? pkg.data.pdf?.pages ?? pkg.data.pages.length),
      },
      embedded: { format: 1, anchor: { bytes: pkg.anchor.bytes, sha256: pkg.anchor.sha256 } },
    }
    return { sidecar, anchor: pkg.anchor }
  }

  /**
   * Append one package to the PDF. If a package already exists its original
   * prefix anchor is kept, so the file stays bound to the same source bytes.
   * Returns the written package and anchor after the tool verified the write.
   */
  async function embed(source, sidecar, options = {}) {
    const bytes = await readFile(source)
    let prior = null
    try {
      prior = await read(source)
    } catch {
      // A damaged earlier attachment must not make an explicitly requested
      // write impossible; the new revision replaces it at the same name.
    }
    let anchor = prior?.anchor ?? anchorOf(bytes)
    if (anchor.bytes > bytes.length || sha256Bytes(bytes.subarray(0, anchor.bytes)) !== anchor.sha256) {
      throw new OcrVaultError('anchor-mismatch', 'PDF 已变化，不能把旧 OCR 存档写给另一份文件')
    }
    const pkg = makeOcrPackage(sidecar, anchor)
    const work = await mkdtemp(join(tmpdir(), 'pdfdesk-ocr-pkg-'))
    const file = join(work, 'package.json')
    try {
      await writeFile(file, `${JSON.stringify(pkg)}\n`, 'utf8')
      // Optional matched-peer paths let the Python writer detach hidden-layer
      // streams that an external split physically copied without its package.
      const stripFrom = Array.isArray(options?.stripFrom)
        ? options.stripFrom.filter(value => typeof value === 'string' && value !== '')
        : []
      const result = await command(['write', source, file, ...stripFrom])
      if (result.ok !== true) {
        const error = result.error ?? {}
        throw new OcrVaultError(String(error.code ?? 'write-failed'), String(error.message ?? '写入 PDF 内的 OCR 存档失败'))
      }
      let written = pkg
      if (result.package !== undefined) {
        const parsed = parseOcrPackage(result.package)
        written = { format: OCR_PACKAGE_FORMAT, kind: OCR_PACKAGE_KIND, anchor: parsed.anchor, data: parsed.data }
      }
      // Appending our own package/layer never changes the rendered pixels.
      // Refresh the fingerprint index for the new stat instead of paying to
      // re-render a file we just wrote; page records may also be more complete.
      try {
        const info = await stat(source)
        const store = await loadIndex()
        const previous = store.get(keyOfPath(source))
        const total = Number(written.data.pdf?.pages) || 0
        const pages = Array.isArray(previous?.pages) && (total <= 0 || previous.pages.length === total)
          ? [...previous.pages]
          : []
        for (const page of Array.isArray(written.data.pages) ? written.data.pages : []) {
          const number = Number(page?.n)
          if (Number.isInteger(number) && number >= 1 && typeof page.fingerprint === 'string' && /^[a-f0-9]{64}$/u.test(page.fingerprint)) {
            pages[number - 1] = page.fingerprint
          }
        }
        if (pages.length > 0 && pages.every(value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value))) {
          await rememberFingerprints(source, info, pages)
        }
      } catch {
        // Index maintenance is derived and must not turn a successful embed into a failure.
      }
      return { anchor, package: written }
    } finally {
      await rm(work, { recursive: true, force: true }).catch(() => {})
    }
  }

  /**
   * The rendered-content fingerprint of every page, in PDF page order.
   * It is computed locally from 72 dpi grayscale pixels, so an invisible OCR
   * text layer does not change it. Used by translation and page-identity
   * caches without requiring the PDF to have been OCR-recognised first.
   */
  async function fingerprints(source) {
    const info = await stat(source)
    const store = await loadIndex()
    const cached = store.get(keyOfPath(source))
    if (cached !== undefined && cached.size === info.size && Number(cached.mtimeMs) === Math.round(info.mtimeMs)
      && Array.isArray(cached.pages) && cached.pages.every(value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value))) {
      return [...cached.pages]
    }
    const result = await command(['fingerprints', source])
    if (result.ok !== true) {
      const error = result.error ?? {}
      throw new OcrVaultError(String(error.code ?? 'fingerprint-failed'), String(error.message ?? '无法计算 PDF 页面的内容指纹'))
    }
    if (!Array.isArray(result.pages) || result.pages.some(value => typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value))) {
      throw new OcrVaultError('invalid', '页面指纹工具返回了无效结果')
    }
    const pages = [...result.pages]
    await rememberFingerprints(source, info, pages)
    return pages
  }

  /**
   * Which of `pages` have visible ink but came back with empty OCR text.
   * This is a low-resolution visual check done by PyMuPDF: it never reads or
   * writes the OCR package, it only measures the page image. A failure is the
   * caller's to ignore (the normal gate still applies).
   * @param {string} source - chapter PDF path.
   * @param {number[]} pages - 1-based page numbers to measure.
   * @returns {Promise<number[]>} the page numbers that have visible content.
   */
  async function pageInk(source, pages) {
    const wanted = Array.isArray(pages)
      ? [...new Set(pages.map(Number).filter(number => Number.isInteger(number) && number > 0))]
      : []
    if (wanted.length === 0) return []
    const result = await command(['ink', source, wanted.join(',')])
    if (result.ok !== true) {
      const error = result.error ?? {}
      throw new OcrVaultError(String(error.code ?? 'ink-failed'), String(error.message ?? '无法检查 OCR 空白页'))
    }
    if (!Array.isArray(result.pages)) throw new OcrVaultError('invalid', '页面墨迹工具返回了无效结果')
    return result.pages
      .filter(entry => entry !== null && typeof entry === 'object' && entry.ink === true)
      .map(entry => Number(entry.n))
      .filter(number => wanted.includes(number))
  }

  /**
   * Find already-recognised pages by rendered-content fingerprint. The target
   * and fingerprint-less old peers go through the cached `fingerprints()` path,
   * so a book is not re-rendered on every OCR start. Matching still reads only
   * candidate packages explicitly provided by the same-book caller.
   */
  async function match(source, candidates = []) {
    const files = Array.isArray(candidates) ? candidates.filter(path => typeof path === 'string' && path !== '') : []
    const own = keyOfPath(source)
    const targetFps = await fingerprints(source)
    /** @type {Map<string, { page: object, from: string }>} */
    const byFingerprint = new Map()
    for (const path of files) {
      if (keyOfPath(path) === own) continue
      let pkg
      try {
        pkg = await read(path)
      } catch {
        continue
      }
      if (pkg === null) continue
      const pages = Array.isArray(pkg.data?.pages) ? pkg.data.pages : []
      let candidateFps = null
      try {
        for (const page of pages) {
          if (page === null || typeof page !== 'object') continue
          const number = Number(page.n)
          if (!Number.isInteger(number) || number < 1) continue
          let fingerprint = typeof page.fingerprint === 'string' && /^[a-f0-9]{64}$/u.test(page.fingerprint)
            ? page.fingerprint
            : ''
          if (fingerprint === '') {
            if (candidateFps === null) candidateFps = await fingerprints(path)
            if (number > candidateFps.length) continue
            fingerprint = candidateFps[number - 1]
          }
          if (!byFingerprint.has(fingerprint)) {
            byFingerprint.set(fingerprint, { page: { ...page }, from: path })
          }
        }
      } catch {
        // An unreadable candidate is skipped, as the Python matcher did.
      }
    }
    const matches = []
    for (let index = 0; index < targetFps.length; index += 1) {
      const found = byFingerprint.get(targetFps[index])
      if (found === undefined) continue
      const n = index + 1
      matches.push({ n, page: { ...found.page, n, fingerprint: targetFps[index] }, from: found.from })
    }
    return { targetPages: targetFps.length, matches }
  }

  return { read, readVerified, embed, match, fingerprints, pageInk }
}
