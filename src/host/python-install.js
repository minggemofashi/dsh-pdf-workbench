/**
 * On-demand install of the reading toolkit: a portable CPython plus PyMuPDF
 * and Pillow.
 *
 * Reading, asking and annotating never need it; only splitting thumbnails fall
 * back to pdf.js, while translation and export wait for it. So instead of
 * making every new machine pass an environment check, the settings page offers
 * one button that downloads a pinned CPython build into
 * `%LOCALAPPDATA%\dsh-pdf-workbench\python\`, then runs pip for the two
 * packages.
 *
 * AGPL boundary: PyMuPDF is AGPL-3.0. It is never bundled with the plugin — pip
 * installs it on the user's own machine, so redistributing this plugin does not
 * redistribute PyMuPDF. If that ever changes, this module is the one place to
 * revisit.
 *
 * @module dsh-pdf-workbench/python-install
 */
import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { get } from 'node:https'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * Pinned interpreter: python-build-standalone's install-only CPython 3.12.
 * The archive name carries a `+`, and GitHub's HTTP/1.1 front end resets the
 * connection when it arrives raw (`read ECONNRESET`), so it is encoded here;
 * `%2B` works on both the fetch and the https path.
 */
export const PYTHON_VERSION = '3.12.16'
export const PYTHON_BUILD = '20261124'
export const PYTHON_ARCHIVE = 'cpython-3.12.16+20261124-x86_64-pc-windows-msvc-install_only.tar.gz'
export const PYTHON_URL = `https://github.com/astral-sh/python-build-standalone/releases/download/${PYTHON_BUILD}/${encodeURIComponent(PYTHON_ARCHIVE)}`
export const PYTHON_SHA256 = '8152ff5b6c6c044ddbbaa3531dda59cb9ce5bd6cb670d4c9ac2e3ab91afa8778'
/** The pinned asset's byte size, so the panel can say what it will download. */
export const PYTHON_BYTES = 47497711

/**
 * The two packages every bundled tool imports, pinned to exact wheels. They are
 * fetched here and handed to pip with `--no-index`: pip's own index access hangs
 * behind some TLS-inspecting proxies, and pinning the files keeps the install
 * repeatable. PyMuPDF is AGPL-3.0 and is never shipped with the plugin — pip
 * installs it into the user's own runtime.
 */
export const TOOLKIT_WHEELS = [
  {
    name: 'PyMuPDF',
    file: 'PyMuPDF-1.24.14-cp39-abi3-win_amd64.whl',
    sha256: '3d1f1ec2fe0249484afde7a0fc02589f19aaeb47c42939d23ae1d012aa1bc59b',
    url: 'https://files.pythonhosted.org/packages/25/b2/82d70d9f5aea5a33e770f37e6db43ed08b5dc71b3526c5d7051689d1031e/PyMuPDF-1.24.14-cp39-abi3-win_amd64.whl',
    bytes: 16257645,
  },
  {
    name: 'Pillow',
    file: 'pillow-10.4.0-cp312-cp312-win_amd64.whl',
    sha256: '1d846aea995ad352d4bdcc847535bd56e0fd88d36829d2c90be880ef1ee4668a',
    url: 'https://files.pythonhosted.org/packages/74/0a/d4ce3c44bca8635bd29a2eab5aa181b654a734a29b263ca8efe013beea98/pillow-10.4.0-cp312-cp312-win_amd64.whl',
    bytes: 2554951,
  },
]

/** What pip installs from the verified wheels. */
export const TOOLKIT_PACKAGES = ['pymupdf', 'pillow']

/** Marker written only after pip and the import probe both succeeded. */
const READY_FILE = 'toolkit.json'

/**
 * Where installs live on this machine: `<LOCALAPPDATA>\dsh-pdf-workbench`.
 * @returns {string} the desktop data root.
 */
export function desktopRoot() {
  const base = String(process.env.LOCALAPPDATA ?? '').trim()
  return base === ''
    ? join(homedir(), 'AppData', 'Local', 'dsh-pdf-workbench')
    : join(base, 'dsh-pdf-workbench')
}

/**
 * The interpreter directory: `<root>\python`.
 * @param {string} [root] - desktop data root, defaulting to this machine's.
 * @returns {string} the directory the runtime unpacks into.
 */
export function toolkitDir(root = desktopRoot()) {
  return join(root, 'python')
}

/**
 * An error carrying the stable machine code the routes branch on.
 * @typedef {Error & { code?: string }} CodedError
 */

function fail(code, message) {
  const error = /** @type {CodedError} */ (new Error(message))
  error.code = code
  return error
}

/** Read the ready marker; null when absent or unreadable. */
function readReady(dir) {
  try {
    const parsed = JSON.parse(readFileSync(join(dir, READY_FILE), 'utf8'))
    return parsed !== null && typeof parsed === 'object' && parsed.ready === true ? parsed : null
  } catch {
    return null
  }
}

/**
 * True when a portable CPython sits in the toolkit directory.
 * @param {string} [root] - desktop data root.
 * @returns {boolean} whether `python.exe` exists.
 */
export function installed(root = desktopRoot()) {
  return existsSync(join(toolkitDir(root), 'python.exe'))
}

/**
 * True only when the interpreter and both packages are known to work.
 * @param {string} [root] - desktop data root.
 * @returns {boolean} whether the toolkit is complete.
 */
export function toolkitReady(root = desktopRoot()) {
  const dir = toolkitDir(root)
  return existsSync(join(dir, 'python.exe')) && readReady(dir) !== null
}

/**
 * The interpreters every bundled tool may try, most specific first.
 * `MATH_DESK_PYTHON` still wins, then the ready toolkit, then the machine's own
 * `python`/`py`. A half-installed toolkit (no marker) is skipped: pip failed
 * there, so the machine's Python is a better guess.
 * @param {string} [root] - desktop data root.
 * @returns {string[]} candidate commands.
 */
export function pythonCandidates(root = desktopRoot()) {
  const list = []
  const forced = String(process.env.MATH_DESK_PYTHON ?? '').trim()
  if (forced !== '') list.push(forced)
  if (toolkitReady(root)) list.push(join(toolkitDir(root), 'python.exe'))
  list.push('python', 'py')
  return [...new Set(list)]
}

/**
 * The environment every bundled Python tool runs with.
 *
 * The scripts print JSON with `ensure_ascii=False` and the Host reads stdout as
 * UTF-8, but a child Python's stdout defaults to the Windows ANSI code page
 * when it is a pipe. A chapter whose text holds a `•` (any character outside
 * GBK does it) then killed `pdf_text.py` with `UnicodeEncodeError` — and the
 * caller retried the other interpreters and finally said "没有可用的 Python",
 * which hid the real cause. Pin the streams to UTF-8 once, for every tool.
 *
 * @param {Record<string, string>} [extra] - per-call variables (engine paths).
 * @returns {NodeJS.ProcessEnv} the child environment.
 */
export function pythonEnv(extra = {}) {
  return { ...process.env, PYTHONIOENCODING: 'utf-8', ...extra }
}

/**
 * Everything the settings row needs: one snapshot, no guessing.
 * @param {string} [root] - desktop data root.
 * @returns {{ installed: boolean, ready: boolean, dir: string, python: string, pymupdf: string, pillow: string }} the state.
 */
export function toolkitState(root = desktopRoot()) {
  const dir = toolkitDir(root)
  const marker = readReady(dir)
  return {
    installed: existsSync(join(dir, 'python.exe')),
    ready: marker !== null,
    dir,
    python: marker === null ? '' : String(marker.python ?? ''),
    pymupdf: marker === null ? '' : String(marker.pymupdf ?? ''),
    pillow: marker === null ? '' : String(marker.pillow ?? ''),
  }
}

/** Live progress of the one install this Host process runs. */
const progress = {
  installing: false,
  phase: 'idle',
  done: 0,
  total: 0,
  error: '',
  code: '',
}

/**
 * The running install, or the last outcome.
 * @returns {{ installing: boolean, phase: string, done: number, total: number, error: string, code: string }} a copy.
 */
export function installProgress() {
  return { ...progress }
}

function step(phase, done = 0, total = 0) {
  progress.phase = phase
  progress.done = done
  progress.total = total
}

/** Raise a Low integrity label to Medium; best effort on non-Windows hosts. */
function relabel(path) {
  if (process.platform !== 'win32') return
  spawnSync('icacls', [path, '/setintegritylevel', 'Medium'], { windowsHide: true, timeout: 20000 })
}

/** Find a file by name under `dir`; the CPython archive nests it one level deep. */
function findFile(dir, name, depth) {
  if (depth > 3) return ''
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return ''
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.toLowerCase() === name) return join(dir, entry.name)
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const nested = findFile(join(dir, entry.name), name, depth + 1)
    if (nested !== '') return nested
  }
  return ''
}

/** One readable line from an error. */
function messageOf(error) {
  return String(error !== null && error !== undefined && error.message !== undefined ? error.message : error)
}

/** Check length and digest of a finished download. */
function verify(bytes, total, sha256) {
  if (total > 0 && bytes.length !== total) {
    throw fail('download-failed', `下载不完整：收到 ${bytes.length} / ${total} 字节`)
  }
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== sha256) throw fail('checksum-failed', '下载内容校验失败，已放弃安装')
  return bytes
}

/**
 * One streaming attempt over `fetch` (undici). Fast, but some networks answer
 * with an HTTP/2 stream whose length does not match `content-length`; that
 * rejects mid-stream and is retried below.
 * @param {string} url - download URL.
 * @param {string} sha256 - expected lowercase digest.
 * @param {object} options - seams: `fetchImpl`.
 * @param {string} phase - progress phase to report.
 * @returns {Promise<Buffer>} the verified bytes.
 */
async function fetchOnce(url, sha256, options, phase) {
  const fetchImpl = options.fetchImpl ?? fetch
  let response
  try {
    response = await fetchImpl(url, { redirect: 'follow' })
  } catch (error) {
    throw fail('download-failed', `下载失败：${messageOf(error)}`)
  }
  if (response === undefined || response === null || response.ok !== true) {
    throw fail('download-failed', `下载失败：HTTP ${response === undefined || response === null ? '?' : response.status}`)
  }
  const total = Number(response.headers.get('content-length')) || 0
  const chunks = []
  let done = 0
  try {
    if (response.body !== null && response.body !== undefined && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader()
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done === true) break
        chunks.push(Buffer.from(chunk.value))
        done += chunk.value.byteLength
        step(phase, done, total)
      }
    } else {
      chunks.push(Buffer.from(await response.arrayBuffer()))
      done = chunks[0].length
      step(phase, done, total)
    }
  } catch (error) {
    // A dropped connection mid-stream surfaces here, not at fetch().
    throw fail('download-failed', `下载中断：${messageOf(error)}`)
  }
  return verify(Buffer.concat(chunks), total, sha256)
}

/**
 * One attempt over `https` (HTTP/1.1, no undici framing): the fallback when the
 * fetch path keeps failing with a truncated body. Follows up to five redirects
 * (GitHub sends the release asset to another host).
 * @param {string} url - download URL.
 * @param {string} sha256 - expected lowercase digest.
 * @param {string} phase - progress phase to report.
 * @param {number} depth - redirect depth.
 * @returns {Promise<Buffer>} the verified bytes.
 */
function httpOnce(url, sha256, phase, depth = 0) {
  return new Promise((resolve, reject) => {
    const request = get(url, { headers: { 'user-agent': 'dsh-pdf-workbench' } }, response => {
      const status = response.statusCode ?? 0
      const location = response.headers.location
      if (status >= 300 && status < 400 && typeof location === 'string' && depth < 5) {
        response.resume()
        resolve(httpOnce(new URL(location, url).href, sha256, phase, depth + 1))
        return
      }
      if (status !== 200) {
        response.resume()
        reject(fail('download-failed', `下载失败：HTTP ${status}`))
        return
      }
      const total = Number(response.headers['content-length']) || 0
      const chunks = []
      let done = 0
      response.on('data', chunk => {
        chunks.push(chunk)
        done += chunk.length
        step(phase, done, total)
      })
      response.on('error', error => reject(fail('download-failed', `下载中断：${messageOf(error)}`)))
      response.on('end', () => {
        try {
          resolve(verify(Buffer.concat(chunks), total, sha256))
        } catch (error) {
          reject(error)
        }
      })
    })
    request.on('error', error => reject(fail('download-failed', `下载失败：${messageOf(error)}`)))
    request.setTimeout(120000, () => request.destroy(fail('download-failed', '下载超时')))
  })
}

/**
 * Download one pinned file: three fetch attempts, then one HTTP/1.1 attempt.
 * A checksum mismatch never retries — the file is the wrong one.
 * @param {string} url - download URL.
 * @param {string} sha256 - expected lowercase digest.
 * @param {object} options - seams: `fetchImpl`, `http1Only`.
 * @param {string} phase - progress phase to report.
 * @returns {Promise<Buffer>} the verified bytes.
 */
async function downloadBytes(url, sha256, options, phase) {
  // Test seam: force the HTTP/1.1 path so the fallback is proven, not assumed.
  if (options.http1Only === true) return httpOnce(url, sha256, phase)
  let last = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await fetchOnce(url, sha256, options, phase)
    } catch (error) {
      last = error
      if (error !== null && error !== undefined && error.code === 'checksum-failed') throw error
      step(phase, 0, 0)
      await new Promise(resolve => setTimeout(resolve, 800 * (attempt + 1)))
    }
  }
  // Tests inject `fetchImpl`; never reach for the network behind their back.
  if (options.fetchImpl === undefined) {
    try {
      return await httpOnce(url, sha256, phase)
    } catch (error) {
      last = error
    }
  }
  throw fail('download-failed', `下载失败（已重试 3 次）：${messageOf(last)}`)
}

/**
 * Run one child with its output written to a file instead of a pipe. A DSH
 * workspace sandbox denies piped stdio, so tar/pip/probe must never depend on
 * it; the log also gives pip failures a readable tail.
 * @param {string} exe - program to run.
 * @param {string[]} args - its arguments.
 * @param {string} logPath - file that receives stdout and stderr.
 * @param {number} timeout - milliseconds before the child is killed.
 * @returns {Omit<import('node:child_process').SpawnSyncReturns<Buffer>, 'error'> & { error?: CodedError }} the exit.
 */
function runLogged(exe, args, logPath, timeout) {
  const fd = openSync(logPath, 'w')
  try {
    return spawnSync(exe, args, { stdio: ['ignore', fd, fd], windowsHide: true, timeout })
  } finally {
    closeSync(fd)
  }
}

/** The tail of a run log, for one error line. */
function logTail(logPath, lines = 3) {
  try {
    const text = readFileSync(logPath, 'utf8').trim()
    if (text === '') return ''
    return text.split(/\r?\n/).slice(-lines).join('；').slice(0, 600)
  } catch {
    return ''
  }
}

/**
 * Unpack the archive so `<dir>\python.exe` is the final layout.
 * @param {string} archive - absolute archive path.
 * @param {string} dir - final interpreter directory.
 * @returns {void}
 */
function extract(archive, dir) {
  const staging = `${dir}.extract`
  rmSync(staging, { recursive: true, force: true })
  mkdirSync(staging, { recursive: true })
  step('extract')
  const log = join(staging, 'extract.log')
  const result = runLogged('tar', ['-xzf', archive, '-C', staging], log, 300000)
  if (result.error !== undefined && result.error !== null) {
    if (result.error.code === 'ENOENT') {
      throw fail('extract-failed', '系统缺少 tar.exe（Windows 10 1803 起自带）；请手动安装 Python 并放到 PATH。')
    }
    throw fail('extract-failed', `解压失败：${String(result.error.message ?? result.error)}`)
  }
  if (result.status !== 0) {
    const tail = logTail(log)
    throw fail('extract-failed', `解压失败：tar 退出码 ${result.status}${tail === '' ? '' : `（${tail}）`}`)
  }
  const found = findFile(staging, 'python.exe', 0)
  if (found === '') {
    rmSync(staging, { recursive: true, force: true })
    throw fail('extract-failed', '压缩包解压后没有找到 python.exe')
  }
  const tree = dirname(found)
  rmSync(dir, { recursive: true, force: true })
  renameSync(tree, dir)
  rmSync(staging, { recursive: true, force: true })
  if (!existsSync(join(dir, 'python.exe'))) throw fail('extract-failed', '解压后目录结构异常（没有 python.exe）')
}

/**
 * Fetch the pinned wheels and verify each digest. They are installed from disk
 * below, so pip never talks to an index.
 * @param {string} wheelsDir - where the files land.
 * @param {object} options - seams: `fetchImpl`.
 * @returns {Promise<void>} when every wheel is on disk.
 */
async function downloadWheels(wheelsDir, options) {
  mkdirSync(wheelsDir, { recursive: true })
  for (const wheel of TOOLKIT_WHEELS) {
    const target = join(wheelsDir, wheel.file)
    if (existsSync(target)) continue
    step('wheels', 0, wheel.bytes)
    let bytes
    try {
      bytes = await downloadBytes(wheel.url, wheel.sha256, options, 'wheels')
    } catch (error) {
      throw fail(error !== null && error !== undefined && error.code ? error.code : 'download-failed',
        `下载 ${wheel.name} 失败：${messageOf(error)}`)
    }
    try {
      writeFileSync(target, bytes)
    } catch (error) {
      const code = error !== null && error !== undefined && error.code === 'ENOSPC' ? 'disk-full' : 'write-failed'
      throw fail(code, code === 'disk-full' ? '磁盘空间不足，无法安装软件包' : `保存 ${wheel.name} 失败：${messageOf(error)}`)
    }
    step('wheels', wheel.bytes, wheel.bytes)
  }
}

/** Run pip against the local wheels only; `--no-input` keeps it non-interactive. */
function installPackages(exe, wheelsDir) {
  step('pip')
  const log = join(dirname(exe), 'pip.log')
  let result
  try {
    result = runLogged(exe, ['-m', 'pip', 'install', '--no-index', '--no-deps', '--find-links', wheelsDir,
      '--disable-pip-version-check', '--no-input', '--no-warn-script-location', ...TOOLKIT_PACKAGES], log, 900000)
  } catch (error) {
    const code = error !== null && error !== undefined && error.code === 'ENOSPC' ? 'disk-full' : 'pip-failed'
    throw fail(code, `软件包安装失败：${String(error && error.message ? error.message : error)}`)
  }
  if (result.error !== undefined && result.error !== null) {
    const code = result.error.code === 'ENOSPC' ? 'disk-full' : 'pip-failed'
    throw fail(code, code === 'disk-full'
      ? '磁盘空间不足，无法安装阅读工具包'
      : `软件包安装失败：${String(result.error.message ?? result.error)}`)
  }
  if (result.status !== 0) {
    const tail = logTail(log)
    throw fail('pip-failed', `软件包安装失败${tail === '' ? '' : `：${tail}`}`)
  }
  rmSync(log, { force: true })
}

/**
 * Prove both packages import before declaring the toolkit ready. The versions
 * are written to a JSON file for the same no-pipes reason as above.
 * @param {string} exe - the portable interpreter.
 * @returns {{ python: string, pymupdf: string, pillow: string }} versions.
 */
function probe(exe) {
  step('probe')
  const dir = dirname(exe)
  const log = join(dir, 'probe.log')
  const out = join(dir, 'probe.json')
  const code = 'import json,sys,fitz,PIL\n'
    + 'json.dump({"python": sys.version.split()[0], "pymupdf": fitz.VersionBind, "pillow": PIL.__version__}, open(sys.argv[1], "w"))'
  const result = runLogged(exe, ['-c', code, out], log, 120000)
  let versions = null
  try {
    versions = JSON.parse(readFileSync(out, 'utf8'))
  } catch {
    versions = null
  }
  rmSync(log, { force: true })
  rmSync(out, { force: true })
  if (result.status !== 0 || versions === null) {
    const tail = logTail(log, 1)
    throw fail('probe-failed', `工具包自检失败：${tail === '' ? '导入 PyMuPDF / Pillow 失败' : tail.slice(0, 300)}`)
  }
  return {
    python: String(versions.python ?? ''),
    pymupdf: String(versions.pymupdf ?? ''),
    pillow: String(versions.pillow ?? ''),
  }
}

/**
 * Install the reading toolkit once. Reentrant: a finished install returns
 * immediately, an unpacked interpreter skips the 47 MB download, and a failed
 * pip run can be retried without downloading again.
 *
 * @param {object} [options] - seams for tests: `root`, `fetchImpl`, `writeArchive`, `packages`, `url`, `sha256`.
 * @returns {Promise<{ version: string, path: string, reused: boolean, ready: boolean, pymupdf: string, pillow: string }>} the install.
 */
export async function installToolkit(options = {}) {
  const root = options.root ?? desktopRoot()
  const dir = toolkitDir(root)
  const exe = join(dir, 'python.exe')
  const markerPath = join(dir, READY_FILE)
  const writeArchive = options.writeArchive ?? writeFileSync
  const existing = readReady(dir)
  if (existing !== null) {
    return {
      version: PYTHON_VERSION,
      path: exe,
      reused: true,
      ready: true,
      pymupdf: String(existing.pymupdf ?? ''),
      pillow: String(existing.pillow ?? ''),
    }
  }
  if (process.platform !== 'win32') {
    throw fail('unsupported', '一键安装目前只支持 Windows：请手动安装 Python 并放到 PATH。')
  }
  if (progress.installing) throw fail('busy', '阅读工具包正在安装，请等待完成')
  progress.installing = true
  progress.error = ''
  progress.code = ''
  try {
    if (!existsSync(exe)) {
      mkdirSync(dir, { recursive: true })
      const archive = join(dir, PYTHON_ARCHIVE)
      const partial = `${archive}.part`
      try {
        const bytes = await downloadBytes(options.url ?? PYTHON_URL, options.sha256 ?? PYTHON_SHA256, options, 'download')
        try {
          writeArchive(partial, bytes)
          renameSync(partial, archive)
        } catch (error) {
          const code = error !== null && error !== undefined && error.code === 'ENOSPC' ? 'disk-full' : 'write-failed'
          throw fail(code, code === 'disk-full'
            ? '磁盘空间不足，无法保存运行时（约 50 MB）'
            : `保存运行时失败：${messageOf(error)}`)
        }
        extract(archive, dir)
      } finally {
        rmSync(partial, { force: true })
        rmSync(archive, { force: true })
      }
    }
    // The wheels land next to the interpreter and pip installs from disk, so a
    // machine behind a proxy that breaks pip's own HTTPS still works.
    await downloadWheels(join(dir, '.wheels'), options)
    installPackages(exe, join(dir, '.wheels'))
    relabel(exe)
    const versions = probe(exe)
    rmSync(join(dir, '.wheels'), { recursive: true, force: true })
    writeFileSync(markerPath, JSON.stringify({
      ready: true,
      python: versions.python,
      pymupdf: versions.pymupdf,
      pillow: versions.pillow,
      archive: PYTHON_ARCHIVE,
      wheels: TOOLKIT_WHEELS.map(wheel => wheel.file),
      at: Date.now(),
    }, null, 1))
    step('done')
    return { version: PYTHON_VERSION, path: exe, reused: false, ready: true, pymupdf: versions.pymupdf, pillow: versions.pillow }
  } catch (error) {
    progress.error = messageOf(error)
    progress.code = String(error && error.code ? error.code : 'install-failed')
    step('error')
    // One line on disk: the browser shows the message once, but a failed
    // install on someone else's machine needs a reason that survives a restart.
    try {
      mkdirSync(root, { recursive: true })
      appendFileSync(join(root, 'python-install.log'), `${new Date().toISOString()}\t${progress.code}\t${progress.phase}\t${progress.error}\n`)
    } catch {
      // Diagnostics only.
    }
    throw error
  } finally {
    progress.installing = false
  }
}

/**
 * What the install downloads in total (runtime archive plus wheels).
 * @returns {string} the download size, e.g. "63 MB".
 */
export function downloadSizeLabel() {
  const total = PYTHON_BYTES + TOOLKIT_WHEELS.reduce((sum, wheel) => sum + wheel.bytes, 0)
  return `${Math.round(total / (1024 * 1024))} MB`
}

/**
 * Live progress of the one pip run this Host process may be doing.
 *
 * Separate from `progress` (the toolkit download) so a package install can never
 * overwrite a 63 MB download's percentage or the other way round.
 */
const pipProgress = {
  installing: false,
  phase: 'idle',
  error: '',
  code: '',
  tail: '',
  python: '',
}

/**
 * The running package install, or the last outcome.
 * @returns {{ installing: boolean, phase: string, error: string, code: string, tail: string, python: string }} a copy.
 */
export function pipPackagesProgress() {
  return { ...pipProgress }
}

/** Exit codes that mean the interpreter is a stub, not a missing package. */
const STUB_EXIT_CODES = new Set([9009, 127])

/**
 * Run one interpreter's pip. Resolves with the outcome instead of throwing so
 * the caller can walk the candidate list.
 * @param {string} exe - interpreter command.
 * @param {string[]} args - pip arguments.
 * @returns {Promise<{ ok: boolean, missing: boolean, tail: string }>} the outcome.
 */
function runPip(exe, args) {
  return new Promise(resolve => {
    let tail = ''
    const remember = chunk => {
      tail = `${tail}${String(chunk)}`.slice(-4000)
      const lines = tail.split(/\r?\n/).filter(line => line.trim() !== '')
      pipProgress.tail = lines.length === 0 ? '' : lines[lines.length - 1].slice(0, 300)
    }
    let child
    try {
      child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: pythonEnv() })
    } catch (error) {
      resolve({ ok: false, missing: true, tail: messageOf(error) })
      return
    }
    child.stdout.on('data', remember)
    child.stderr.on('data', remember)
    child.on('error', error => {
      resolve({ ok: false, missing: true, tail: messageOf(error) })
    })
    child.on('exit', code => {
      if (code === 0) {
        resolve({ ok: true, missing: false, tail })
        return
      }
      resolve({ ok: false, missing: STUB_EXIT_CODES.has(Number(code)), tail })
    })
  })
}

/**
 * pip-install PyMuPDF and Pillow into a Python this machine already has.
 *
 * This is the small alternative to the 63 MB toolkit: an interpreter that is
 * already on PATH only needs the two packages. The candidate list is the same
 * one the tools use, and a stub interpreter (the Store alias, a `py` launcher
 * with no Python behind it) exits 9009 without running pip — that moves on to
 * the next candidate instead of becoming a failure.
 *
 * @param {{ root?: string }} [options] - the desktop data root (tests).
 * @returns {Promise<{ installing: boolean, phase: string, error: string, code: string, python: string }>} the final progress.
 */
export async function installPipPackages(options = {}) {
  if (pipProgress.installing) return pipPackagesProgress()
  const candidates = pythonCandidates(options.root ?? desktopRoot())
  pipProgress.installing = true
  pipProgress.phase = 'resolve'
  pipProgress.error = ''
  pipProgress.code = ''
  pipProgress.tail = ''
  pipProgress.python = ''
  try {
    if (candidates.length === 0) throw fail('no-python', '没有找到可用的 Python')
    let last = ''
    // Whether any candidate got far enough to run pip at all. A machine whose
    // only `python`/`py` are Store aliases must be told "没有可用的 Python", not
    // shown the launcher's English error text.
    let ran = false
    for (const exe of candidates) {
      pipProgress.python = exe
      pipProgress.phase = 'pip'
      let result = await runPip(exe, ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', 'pymupdf', 'pillow'])
      // A machine that refuses a global install still allows a per-user one.
      if (!result.ok && !result.missing && /permission|externally-managed|access is denied/iu.test(result.tail)) {
        result = await runPip(exe, ['-m', 'pip', 'install', '--user', '--disable-pip-version-check', '--no-input', 'pymupdf', 'pillow'])
      }
      if (result.missing) {
        last = `${exe}：${pipProgress.tail}`
        continue
      }
      ran = true
      if (result.ok) {
        pipProgress.phase = 'verify'
        const probe = spawnSync(exe, ['-c', 'import fitz, PIL'], { windowsHide: true, timeout: 60000, env: pythonEnv() })
        if (probe.status !== 0) throw fail('probe-failed', '装完了但导入 PyMuPDF 失败，请检查 pip 输出')
        pipProgress.phase = 'done'
        return pipPackagesProgress()
      }
      // A real pip failure (network, wheel, disk) is the same on every
      // interpreter, so report it instead of retrying the next one.
      last = pipProgress.tail === '' ? 'pip 安装失败' : pipProgress.tail
      break
    }
    if (!ran) throw fail('no-python', '这台机器上没有能用的 Python（找到的 python / py 都打不开）')
    throw fail('pip-failed', last === '' ? 'pip 安装失败' : last)
  } catch (error) {
    pipProgress.error = messageOf(error)
    pipProgress.code = String(error && error.code ? error.code : 'pip-failed')
    pipProgress.phase = 'error'
    return pipPackagesProgress()
  } finally {
    pipProgress.installing = false
  }
}
