/**
 * `pdfdesk_split`: run the book-intake CLI in the Host for a split session.
 *
 * The split conversation belongs to the library workspace, while a library's
 * real `分片` directory may live behind a junction outside that workspace. DSH
 * confines model-initiated processes to the session's workspace root on
 * Windows, so a Python child spawned by the conversation cannot rename a book
 * there even though it is a book of this library. This tool runs the same
 * `book_intake.py` in the trusted Host process, where ordinary library access
 * applies. The model gets no general filesystem capability: the tool forces
 * `--library` to the session's own library and accepts only paths inside that
 * library's root or the real `分片` directory.
 *
 * @module dsh-pdf-workbench/split-tool
 */
import { execFile } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

import { pythonCandidates, pythonEnv } from './python-install.js'

/** The registered model-facing tool name. */
export const SPLIT_TOOL_NAME = 'pdfdesk_split'

const MAX_ARGS = 64
const MAX_ARG_CHARS = 2000
const MAX_OUTPUT_CHARS = 500000
const RUN_TIMEOUT_MS = 15 * 60 * 1000

/** Flags that take no separate value. */
const BOOLEAN_FLAGS = new Set([
  '--pending', '--plan', '--run', '--json', '--strict', '--heads', '--apply',
  '--rename', '--yes', '--rename-dir', '--with-author', '--force',
  '--split-volumes', '--mark-split', '--split-chapters', '--from-outline',
  '--allow-omnibus', '--decline-whole', '--doctor', '--probe-sheet', '--trash-whole',
])

/** Flags that consume the next argument. */
const VALUE_FLAGS = new Set([
  '--whole', '--heads-window', '--heads-per-sheet', '--id', '--parts', '--author',
  '--map', '--probe-pages', '--breaks', '--probe-dpi', '--book-id', '--books',
])

const NUMERIC_FLAGS = new Set(['--heads-window', '--heads-per-sheet', '--probe-dpi'])
const PAGE_LIST_FLAGS = new Set(['--probe-pages', '--breaks'])
const PATH_FLAGS = new Set(['--whole', '--map'])

function samePath(left, right) {
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

function isInside(root, target) {
  const rel = relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

function canonicalExisting(path) {
  try {
    return realpathSync.native(path)
  } catch {
    return null
  }
}

function boundedText(value, flag) {
  const text = String(value)
  if (text === '' || text.length > MAX_ARG_CHARS || text.includes('\u0000')) {
    throw new Error(`${flag} 的值不合法`)
  }
  return text
}

/**
 * Turn model-supplied CLI arguments into a constrained invocation of this
 * library's book_intake.py. No model path may point outside the library's own
 * root or the real target of its `分片` directory.
 * @param {unknown} input - the model's args array.
 * @param {{libraryDir: string, fragmentDir: string}} library - the session's library.
 * @param {string} sessionCwd - the split session's cwd for relative paths.
 * @param {Array<{libraryDir: string, fragmentDir: string}>} [otherLibraries] - other registered libraries
 * @returns {string[]} the validated arguments for book_intake.py.
 */
export function validateSplitArgs(input, library, sessionCwd, otherLibraries = []) {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_ARGS) {
    throw new Error(`args 必须是非空数组（最多 ${MAX_ARGS} 项）。`)
  }
  const roots = [canonicalExisting(library.libraryDir), canonicalExisting(library.fragmentDir)]
    .filter(path => path !== null)
  if (roots.length === 0) throw new Error('当前书库目录不存在。')
  const owners = [
    ...roots.map(root => ({ root, current: true })),
    ...otherLibraries.flatMap(entry => [
      canonicalExisting(entry.libraryDir),
      canonicalExisting(entry.fragmentDir),
    ]).filter(path => path !== null).map(root => ({ root, current: false })),
  ]
  const belongsHere = real => {
    const matching = owners.filter(owner => isInside(owner.root, real))
    if (matching.length === 0) return false
    const longest = Math.max(...matching.map(owner => owner.root.length))
    const ownersAtLongest = matching.filter(owner => owner.root.length === longest)
    // Nested libraries, shared targets, or duplicate registrations are
    // ambiguous. Fail closed instead of silently operating on the other one.
    return ownersAtLongest.every(owner => owner.current)
  }
  const canonicalArg = (value, flag) => {
    const text = boundedText(value, flag)
    const absolute = isAbsolute(text) ? text : resolve(sessionCwd, text)
    const real = canonicalExisting(absolute)
    if (real === null) throw new Error(`${flag} 指向不存在的路径：${text}`)
    if (!belongsHere(real)) {
      throw new Error(`${flag} 只能指向当前书库目录或它的分片目录：${text}`)
    }
    // The Python process runs with the Host's cwd, not this session's cwd.
    // Passing the original relative spelling would make the validated path
    // and the path Python opens differ. Always hand Python the canonical
    // absolute path that was actually checked.
    return real
  }

  const args = []
  let positional = 0
  for (let index = 0; index < input.length; index += 1) {
    const token = boundedText(input[index], 'args')
    if (token === '--library' || token.startsWith('--library=')) {
      throw new Error('pdfdesk_split 自动使用当前会话的书库，不能传 --library。')
    }
    if (BOOLEAN_FLAGS.has(token)) {
      args.push(token)
      continue
    }
    if (VALUE_FLAGS.has(token)) {
      if (index + 1 >= input.length) throw new Error(`${token} 需要一个值。`)
      const value = boundedText(input[index + 1], token)
      index += 1
      if (PATH_FLAGS.has(token)) {
        args.push(token, canonicalArg(value, token))
        continue
      }
      if (NUMERIC_FLAGS.has(token)) {
        if (!/^\d+$/u.test(value)) throw new Error(`${token} 需要一个非负整数。`)
      } else if (PAGE_LIST_FLAGS.has(token)) {
        if (!/^\d+(?:[\s,，]+\d+)*$/u.test(value)) throw new Error(`${token} 需要逗号分隔的页码。`)
      } else if (token === '--parts' && value !== 'renumber' && value !== 'keep') {
        throw new Error('--parts 只能是 renumber 或 keep。')
      }
      args.push(token, value)
      continue
    }
    if (token.startsWith('-')) throw new Error(`不支持的参数：${token}`)
    const target = canonicalArg(token, '书目录/整本 PDF')
    positional += 1
    if (positional > 1) throw new Error('一次只能给一个书目录或整本 PDF。')
    args.push(target)
  }
  return [...args, '--library', library.libraryDir]
}

/**
 * Run book_intake.py in the Host process and preserve stdout/exit status for
 * the model. A nonzero exit (for example doctor=2 or needs-attention=2) is a
 * result, not a transport failure: its stdout is the information the role
 * needs to report.
 * @param {string} script - absolute path to book_intake.py.
 * @param {string[]} args - validated CLI arguments.
 * @param {number} [timeoutMs] - maximum run time.
 * @param {string} [cwd] - child working directory; defaults to the Host cwd.
 * @returns {Promise<{exitCode: number, stdout: string, stderr: string, timedOut: boolean}>} the result.
 */
export function runBookIntake(script, args, timeoutMs = RUN_TIMEOUT_MS, cwd = undefined) {
  const pythons = pythonCandidates()
  return new Promise((resolvePromise, reject) => {
    let lastFailure = null
    const next = index => {
      if (index >= pythons.length) {
        reject(lastFailure ?? new Error('没有可用的 Python。'))
        return
      }
      execFile(
        pythons[index],
        [script, ...args],
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: pythonEnv(), ...(cwd === undefined ? {} : { cwd }) },
        (error, stdout, stderr) => {
          if (error !== null && error.code === 'ENOENT') {
            next(index + 1)
            return
          }
          resolvePromise({
            exitCode: error === null ? 0 : (typeof error.code === 'number' ? error.code : 1),
            stdout: String(stdout ?? ''),
            stderr: String(stderr ?? ''),
            timedOut: error !== null && (error.killed === true || error.code === 'ETIMEDOUT'),
          })
        },
      )
    }
    next(0)
  })
}

/**
 * Build the library-scoped split tool.
 * @param {{
 *   config: {toolsDir: string},
 *   libraries: {list: () => Promise<{items: Array<{libraryDir: string, fragmentDir: string, id?: string, name?: string}>}>},
 *   applies: (sessionId: string) => boolean | Promise<boolean>,
 *   sessionOf: (sessionId: string) => {header?: {cwd?: string}} | null,
 *   run?: (args: string[], cwd: string) => Promise<{exitCode: number, stdout: string, stderr: string, timedOut?: boolean}>,
 * }} deps - Host services and test seam.
 * @returns {object} the DSH tool definition.
 */
export function createPdfdeskSplitTool(deps) {
  const { config, libraries, applies, sessionOf } = deps
  const run = deps.run ?? ((args, cwd) => runBookIntake(join(config.toolsDir, 'book_intake.py'), args, RUN_TIMEOUT_MS, cwd))

  async function sessionLibrary(sessionId) {
    if (typeof sessionId !== 'string' || sessionId === '') throw new Error('没有可用的会话身份。')
    if (!(await applies(sessionId))) throw new Error('pdfdesk_split 只在拆书会话里可用。')
    const session = sessionOf(sessionId)
    const cwd = session !== null && session !== undefined && typeof session.header?.cwd === 'string'
      ? session.header.cwd : ''
    if (cwd === '') throw new Error('当前拆书会话没有工作区目录。')
    const listed = await libraries.list()
    const entries = Array.isArray(listed?.items) ? listed.items : []
    const cwdReal = canonicalExisting(cwd)
    const matching = entries.filter(entry => {
      const entryReal = canonicalExisting(entry.libraryDir)
      return cwdReal !== null && entryReal !== null && samePath(entryReal, cwdReal)
    })
    if (matching.length === 0) throw new Error('当前拆书会话不属于一个已登记的书库。')
    if (matching.length > 1) throw new Error('当前拆书会话匹配到多个登记书库，已拒绝以避免串库。')
    const library = matching[0]
    const otherLibraries = entries.filter(entry => entry !== library)
    return { library, cwd: cwdReal, otherLibraries }
  }

  async function execute(input, exec) {
    const record = input !== null && typeof input === 'object' && !Array.isArray(input) ? input : {}
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined && typeof exec.agent.id === 'string'
      ? exec.agent.id : ''
    const { library, cwd, otherLibraries } = await sessionLibrary(sessionId)
    const args = validateSplitArgs(record.args, library, cwd, otherLibraries)
    const raw = await run(args, cwd)
    const stdout = String(raw?.stdout ?? '')
    const stderr = String(raw?.stderr ?? '')
    const truncated = stdout.length > MAX_OUTPUT_CHARS || stderr.length > MAX_OUTPUT_CHARS
    const exitCode = Number.isInteger(raw?.exitCode) ? raw.exitCode : 1
    const timedOut = raw?.timedOut === true
    return {
      ok: exitCode === 0 && !timedOut,
      exitCode,
      stdout: stdout.slice(0, MAX_OUTPUT_CHARS),
      stderr: stderr.slice(0, MAX_OUTPUT_CHARS),
      timedOut,
      truncated,
    }
  }

  return {
    name: SPLIT_TOOL_NAME,
    description: '在当前书库的拆书会话里运行 book_intake.py（宿主进程执行，所以能写这个库自己的分片/整本/缓存，不需要新建工作区或改会话权限）。只接受当前库目录或分片目录内的路径；自动传 --library，不要自己传。参数放在 args 字符串数组里，参数名与原 book_intake.py 一致。',
    parameters: {
      type: 'object',
      properties: {
        args: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_ARGS,
          items: { type: 'string', minLength: 1, maxLength: MAX_ARG_CHARS },
          description: 'book_intake.py 的参数数组（不含 --library），例如 ["--pending"]、["--plan","--json"]、["<整本书目录>","--json"]。',
        },
      },
      required: ['args'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          exitCode: { type: 'integer' },
          stdout: { type: 'string' },
          stderr: { type: 'string' },
          timedOut: { type: 'boolean' },
          truncated: { type: 'boolean' },
        },
        required: ['ok', 'exitCode', 'stdout', 'stderr', 'timedOut', 'truncated'],
        additionalProperties: false,
      },
      render: (args, value) => {
        const lines = [`exit=${value.exitCode}${value.timedOut ? '（超时）' : ''}`]
        if (value.stdout !== '') lines.push(value.stdout)
        if (value.stderr !== '') lines.push(`[stderr]\n${value.stderr}`)
        if (value.truncated) lines.push('（输出过长，已截断）')
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    execute,
    applies,
  }
}
