/**
 * SVG → PNG through Typst, and the figure cache root.
 *
 * Typst is the only rasterizer this machine already has (the reading toolkit
 * ships it), it renders the plain SVG subset the renderers emit — shapes, paths
 * and serif text — and it costs nothing new to install. When it is absent the
 * caller still gets the SVG file; only the inline preview is lost.
 *
 * The child's output goes to log files, never to pipes: a Host started inside a
 * restricted sandbox cannot open the named pipes that `stdio: 'pipe'` needs
 * (`spawn EPERM`), while a plain file redirect works everywhere.
 *
 * @module math-figure/rasterize
 */

import { spawnSync } from 'node:child_process'
import { closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * The harness data directory (`%USERPROFILE%\.dsh` unless relocated).
 * @returns {string} absolute path.
 */
export function dshHome() {
  const explicit = String(process.env.DSH_HOME ?? '').trim()
  return explicit === '' ? join(homedir(), '.dsh') : explicit
}

/**
 * Where figures are cached. `MATH_FIGURE_HOME` overrides for tests and for a
 * profile that keeps its data elsewhere.
 * @returns {string} absolute directory.
 */
export function figuresRoot() {
  const explicit = String(process.env.MATH_FIGURE_HOME ?? '').trim()
  return explicit === '' ? join(dshHome(), 'math-figure') : explicit
}

/**
 * Locate a Typst binary: explicit path, environment, the reading toolkit's
 * copy, the figure package's own copy, then PATH.
 * @param {string} [explicit] - configured path.
 * @returns {string} absolute path or ''.
 */
export function findTypst(explicit) {
  const candidates = []
  if (typeof explicit === 'string' && explicit.trim() !== '') candidates.push(explicit.trim())
  for (const variable of ['MATH_FIGURE_TYPST', 'MATH_DESK_TYPST']) {
    const value = String(process.env[variable] ?? '').trim()
    if (value !== '') candidates.push(value)
  }
  const localAppData = String(process.env.LOCALAPPDATA ?? '').trim()
  if (localAppData !== '') candidates.push(join(localAppData, 'dsh-pdf-workbench', 'typst', 'typst.exe'))
  candidates.push(join(figuresRoot(), 'typst', 'typst.exe'))
  candidates.push(join(figuresRoot(), 'typst', 'typst'))
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  for (const name of ['typst.exe', 'typst']) {
    const found = tryWhich(name)
    if (found !== '') return found
  }
  return ''
}

/**
 * Resolve one executable from PATH without a hard dependency on `which`.
 * @param {string} name - executable name.
 * @returns {string} absolute path or ''.
 */
function tryWhich(name) {
  const dirs = String(process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':')
  for (const dir of dirs) {
    if (dir === '') continue
    const candidate = join(dir, name)
    if (existsSync(candidate)) return candidate
  }
  return ''
}

/**
 * Rasterize one SVG file into `pngPath`.
 * @param {{ svgPath: string, pngPath: string, width: number, height: number, typst: string, ppi?: number }} options - inputs.
 * @returns {void}
 */
export function rasterize(options) {
  const ppi = options.ppi ?? 192
  // A unique work dir per call: two sessions may render at the same time.
  const work = mkdtempSync(join(dirname(options.pngPath), 'render-'))
  try {
    copyFileSync(options.svgPath, join(work, 'figure.svg'))
    const scriptPath = join(work, 'render.typ')
    writeFileSync(
      scriptPath,
      `#set page(width: ${options.width}pt, height: ${options.height}pt, margin: 0pt)\n` +
        '#image("figure.svg", width: 100%)\n',
      'utf8',
    )
    const outLog = join(work, 'stdout.log')
    const errLog = join(work, 'stderr.log')
    const outFd = openSync(outLog, 'w')
    const errFd = openSync(errLog, 'w')
    let result
    try {
      result = spawnSync(
        options.typst,
        ['compile', scriptPath, options.pngPath, '--format', 'png', '--ppi', String(ppi)],
        {
          cwd: work,
          stdio: ['ignore', outFd, errFd],
          timeout: 60000,
          windowsHide: true,
        },
      )
    } finally {
      closeSync(outFd)
      closeSync(errFd)
    }
    const failed = result.error !== undefined && result.error !== null
      ? String(result.error.message ?? result.error)
      : result.status !== 0
        ? `退出码 ${result.status ?? 'null'}${result.signal === null || result.signal === undefined ? '' : `（${result.signal}）`}`
        : ''
    if (failed !== '') {
      const detail = [existsSync(errLog) ? readFileSync(errLog, 'utf8') : '', existsSync(outLog) ? readFileSync(outLog, 'utf8') : '']
        .join('\n')
        .trim()
      throw new Error(`Typst 栅格化失败：${detail === '' ? failed : `${failed}；${detail.slice(-400)}`}`)
    }
    if (!existsSync(options.pngPath)) throw new Error('Typst 没有生成 PNG')
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}
