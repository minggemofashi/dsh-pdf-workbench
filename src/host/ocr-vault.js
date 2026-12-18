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
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
  async function embed(source, sidecar) {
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
      const result = await command(['write', source, file])
      if (result.ok !== true) {
        const error = result.error ?? {}
        throw new OcrVaultError(String(error.code ?? 'write-failed'), String(error.message ?? '写入 PDF 内的 OCR 存档失败'))
      }
      let written = pkg
      if (result.package !== undefined) {
        const parsed = parseOcrPackage(result.package)
        written = { format: OCR_PACKAGE_FORMAT, kind: OCR_PACKAGE_KIND, anchor: parsed.anchor, data: parsed.data }
      }
      return { anchor, package: written }
    } finally {
      await rm(work, { recursive: true, force: true }).catch(() => {})
    }
  }

  /** Find already-recognised pages by rendered-content fingerprint. */
  async function match(source, candidates = []) {
    const files = Array.isArray(candidates) ? candidates.filter(path => typeof path === 'string' && path !== '') : []
    const result = await command(['match', source, ...files])
    if (result.ok !== true) {
      const error = result.error ?? {}
      throw new OcrVaultError(String(error.code ?? 'match-failed'), String(error.message ?? '无法比对 PDF 页内容'))
    }
    const matches = (Array.isArray(result.matches) ? result.matches : [])
      .filter(item => Number.isInteger(Number(item?.n)) && item.page !== null && typeof item.page === 'object')
      .map(item => ({ n: Number(item.n), from: String(item.from ?? ''), page: item.page }))
    return { targetPages: Number(result.targetPages) || 0, matches }
  }

  /**
   * The rendered-content fingerprint of every page, in PDF page order.
   * It is computed locally from 72 dpi grayscale pixels, so an invisible OCR
   * text layer does not change it. Used by translation and page-identity
   * caches without requiring the PDF to have been OCR-recognised first.
   */
  async function fingerprints(source) {
    const result = await command(['fingerprints', source])
    if (result.ok !== true) {
      const error = result.error ?? {}
      throw new OcrVaultError(String(error.code ?? 'fingerprint-failed'), String(error.message ?? '无法计算 PDF 页面的内容指纹'))
    }
    if (!Array.isArray(result.pages) || result.pages.some(value => typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value))) {
      throw new OcrVaultError('invalid', '页面指纹工具返回了无效结果')
    }
    return [...result.pages]
  }

  return { read, readVerified, embed, match, fingerprints }
}
