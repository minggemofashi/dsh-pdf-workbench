/**
 * Render one self-contained HTML page to PDF with the Chromium browser the
 * Windows machine already has (Edge ships with Windows; Chrome is also found).
 *
 * DSH runs Host plugins in a separate Node process and exposes no
 * `webContents.printToPDF` to them, while Electron's `window.print()` only
 * opens the system print dialog (whose "Microsoft Print to PDF" writes glyphs
 * as vector paths). Headless Edge/Chrome's `--print-to-pdf` is Chromium's own
 * PDF path: it embeds font subsets and keeps a selectable text layer.
 *
 * @module dsh-pdf-workbench/chromium-pdf
 */
import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** How long one local headless print may take before it is killed. */
export const CHROMIUM_PDF_TIMEOUT_MS = 90_000

/** One user-facing failure with a stable machine code. */
export class ChromiumPdfError extends Error {
  /**
   * @param {string} code - `no-browser` | `timeout` | `print-failed`.
   * @param {string} message - Chinese text safe to show in the document view.
   */
  constructor(code, message) {
    super(message)
    this.name = 'ChromiumPdfError'
    this.code = code
  }
}

/** Environment value read case-insensitively (Windows keys are not stable in tests). */
function envValue(env, name) {
  const key = Object.keys(env).find(item => item.toLowerCase() === name.toLowerCase())
  return key === undefined ? '' : String(env[key] ?? '')
}

/**
 * Candidate Chromium executables, in preference order.
 * @param {Record<string, string | undefined>} [env] - environment to inspect.
 * @returns {string[]} absolute executable candidates.
 */
export function chromiumCandidates(env = process.env) {
  const programFiles = envValue(env, 'ProgramFiles') || 'C:\\Program Files'
  const programFilesX86 = envValue(env, 'ProgramFiles(x86)') || 'C:\\Program Files (x86)'
  const localAppData = envValue(env, 'LOCALAPPDATA') || ''
  const candidates = [
    envValue(env, 'PDFDESK_CHROMIUM_PATH'),
    join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    localAppData === '' ? '' : join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    localAppData === '' ? '' : join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    localAppData === '' ? '' : join(localAppData, 'Chromium', 'Application', 'chrome.exe'),
  ]
  return [...new Set(candidates.filter(item => item !== ''))]
}

/**
 * Locate one installed Chromium executable.
 * @param {Record<string, string | undefined>} [env] - environment to inspect.
 * @returns {string} absolute path, or '' when none is installed.
 */
export function findChromium(env = process.env) {
  for (const candidate of chromiumCandidates(env)) {
    try {
      if (statSync(candidate).isFile()) return candidate
    } catch {
      // Try the next installed location.
    }
  }
  return ''
}

/**
 * Render one HTML string to a PDF buffer using local headless Chromium.
 * @param {string} html - self-contained HTML (inline CSS/fonts, no navigation needed).
 * @param {{ executable?: string, timeoutMs?: number, env?: Record<string, string | undefined> }} [options] - overrides for tests/deployments.
 * @returns {Promise<Buffer>} the PDF bytes.
 */
export async function htmlToPdf(html, options = {}) {
  const executable = typeof options.executable === 'string' && options.executable !== ''
    ? options.executable
    : findChromium(options.env ?? process.env)
  if (executable === '' || !existsSync(executable)) {
    throw new ChromiumPdfError('no-browser', '没有找到可用于导出 PDF 的 Microsoft Edge 或 Google Chrome')
  }
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? Number(options.timeoutMs)
    : CHROMIUM_PDF_TIMEOUT_MS
  const workDir = await mkdtemp(join(tmpdir(), 'pdfdesk-html-pdf-'))
  const htmlPath = join(workDir, 'document.html')
  const pdfPath = join(workDir, 'document.pdf')
  const profile = join(workDir, 'profile')
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--metrics-recording-only',
    '--mute-audio',
    '--hide-scrollbars',
    '--no-pdf-header-footer',
    `--user-data-dir=${profile}`,
    `--print-to-pdf=${pdfPath}`,
    pathToFileURL(htmlPath).href,
  ]
  try {
    await mkdir(profile, { recursive: true })
    await writeFile(htmlPath, html, 'utf8')
    await new Promise((resolve, reject) => {
      let stderr = ''
      let settled = false
      let timedOut = false
      const child = spawn(executable, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      })
      child.stderr?.setEncoding?.('utf8')
      child.stderr?.on?.('data', chunk => { stderr = (stderr + String(chunk)).slice(-8192) })
      const timer = setTimeout(() => {
        timedOut = true
        try { child.kill() } catch { /* already gone */ }
      }, timeoutMs)
      const finish = (error, output) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (error !== null) reject(error)
        else resolve(output)
      }
      child.once('error', error => finish(new ChromiumPdfError('print-failed', `启动 PDF 导出失败：${String(error && error.message ? error.message : error)}`)))
      child.once('close', code => {
        if (timedOut) {
          finish(new ChromiumPdfError('timeout', '生成 PDF 超时，请稍后重试'))
          return
        }
        if (code !== 0) {
          const detail = stderr.trim().split(/\r?\n/u).filter(Boolean).pop() ?? ''
          finish(new ChromiumPdfError('print-failed', `生成 PDF 失败${detail === '' ? '' : `：${detail}`}`))
          return
        }
        finish(null, true)
      })
    })
    const pdf = await readFile(pdfPath).catch(() => null)
    if (pdf === null || pdf.length === 0) throw new ChromiumPdfError('print-failed', '浏览器没有生成 PDF 文件')
    return pdf
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {})
  }
}
