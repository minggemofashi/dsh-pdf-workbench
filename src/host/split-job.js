/**
 * The split job: one Python process, its progress file and its cancellation.
 *
 * The old `/pdfdesk/split` route waited up to four minutes inside one request,
 * had no progress, and could not be stopped. A split is now a small in-memory
 * job (a Host restart forgets it, which is fine: the files are either written
 * or not) with three verbs: start, status, cancel.
 *
 * Progress crosses the process boundary through a JSON file the Python tool
 * rewrites after every part — not through stdout, because the confined Host
 * sandbox cannot capture a child's piped output. Cancellation kills the child
 * and then removes the files this job wrote, so a half-finished split never
 * leaves a chapter file the catalog would list.
 * @module dsh-pdf-workbench/split-job
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'

import { pythonCandidates } from './python-install.js'

/** How long a finished job stays queryable, in milliseconds. */
const JOB_TTL_MS = 30 * 60 * 1000

/** id -> job. The only state this module owns. */
const jobs = new Map()

/**
 * Exit codes that mean "this interpreter is not really installed". Windows
 * returns 9009 when a program it cannot find was started through a stub — the
 * Store `python.exe` alias and a `py` launcher with no Python behind it both do
 * this — and 127 is the POSIX equivalent. Neither is a split failure: the next
 * candidate gets a turn instead of the user seeing a bare number.
 */
const ENV_EXIT_CODES = new Set([9009, 127])

/**
 * One job, as the routes may show it: no child process handle, no file bodies.
 * @param {object} job - the internal job.
 * @returns {object} the public view.
 */
function publicJob(job) {
  return {
    id: job.id,
    bookId: job.bookId,
    libraryId: job.libraryId,
    outDir: job.outDir,
    total: job.total,
    done: job.done,
    state: job.state,
    error: job.error,
    code: job.code,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    cancelled: job.cancelled,
    names: job.files.slice(0, 8).map(file => basename(String(file))),
  }
}

/**
 * Read the progress file the Python tool rewrites after each part.
 * @param {string} path - absolute progress file path.
 * @returns {Promise<object | null>} parsed progress, or null when it is missing/broken.
 */
async function readProgressFile(path) {
  try {
    const text = await readFile(path, 'utf8')
    const parsed = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

/**
 * Fold the Python progress into the job. Never moves a finished job backwards.
 * @param {object} job - the internal job.
 * @returns {Promise<object>} the same job.
 */
async function refreshJob(job) {
  if (job.state !== 'running') return job
  const progress = await readProgressFile(job.progressPath)
  if (progress === null) return job
  const files = Array.isArray(progress.files) ? progress.files : []
  if (files.length > job.files.length) job.files = files.map(file => String(file.path ?? file))
  const total = Number(progress.total)
  if (Number.isInteger(total) && total > 0) job.total = total
  const done = Number(progress.done)
  if (Number.isInteger(done) && done >= job.done) job.done = done
  return job
}

/**
 * Mark a job finished and drop its progress file.
 * @param {object} job - the internal job.
 * @param {string} state - `done`, `failed` or `cancelled`.
 * @param {string} error - display text for a failure.
 * @returns {Promise<void>}
 */
async function finishJob(job, state, error) {
  if (job.state !== 'running') return
  const progress = await readProgressFile(job.progressPath)
  if (state === 'done') {
    if (progress !== null) {
      const files = Array.isArray(progress.files) ? progress.files : []
      if (files.length > 0) job.files = files.map(file => String(file.path ?? file))
      const total = Number(progress.total)
      if (Number.isInteger(total) && total > 0) job.total = total
      job.done = job.files.length
    } else {
      job.done = job.total
    }
  }
  job.state = state
  job.error = state === 'failed' ? String(error === '' ? 'split-failed' : error).slice(0, 2000) : ''
  job.finishedAt = Date.now()
  try {
    await unlink(job.progressPath)
  } catch {
    // already gone
  }
}

/**
 * Delete what a cancelled job wrote, leaving every file that was there before.
 * Only names that look like this tool's parts are removed, so an interrupted
 * split can never eat an unrelated PDF that happened to be in the folder.
 * @param {object} job - the cancelled job.
 * @returns {Promise<void>}
 */
async function cleanupCancelled(job) {
  let names = []
  try {
    names = await readdir(job.outDir)
  } catch {
    try {
      await unlink(job.progressPath)
    } catch {
      // already gone
    }
    return
  }
  const pattern = new RegExp(`^${job.prefix.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}_c\\d+_`, 'u')
  for (const name of names) {
    if (job.existing.has(name)) continue
    if (!pattern.test(name) && name !== '拆分清单.json') continue
    try {
      await unlink(join(job.outDir, name))
    } catch {
      // a locked file stays; it is listed as a chapter, which is the old behaviour
    }
  }
  try {
    await unlink(job.progressPath)
  } catch {
    // already gone
  }
}

/**
 * Start one split job. The first Python candidate that can spawn takes it; an
 * ENOENT error moves to the next candidate, like `runTool` does.
 * @param {{ bookId: string, libraryId: string, outDir: string, prefix: string,
 *   script: string, args: string[], progressDir: string, total: number,
 *   existing: Set<string> }} options - everything the job needs.
 * @returns {object} the job, already running or already failed.
 */
export function startSplitJob(options) {
  const id = `split-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const progressPath = join(options.progressDir, `${id}.json`)
  const job = {
    id,
    bookId: options.bookId,
    libraryId: options.libraryId,
    outDir: options.outDir,
    prefix: options.prefix,
    progressPath,
    existing: options.existing instanceof Set ? options.existing : new Set(),
    total: Math.max(0, Number(options.total) || 0),
    done: 0,
    state: 'running',
    error: '',
    // '' normally; 'env' when no interpreter could even start the tool, so the
    // browser can say "缺少运行环境" instead of printing an exit code.
    code: '',
    startedAt: Date.now(),
    finishedAt: 0,
    cancelled: false,
    files: [],
    child: null,
  }
  jobs.set(id, job)
  const candidates = pythonCandidates()
  if (candidates.length === 0) {
    job.state = 'failed'
    job.error = '没有可用的 Python'
    job.code = 'env'
    job.finishedAt = Date.now()
    return job
  }
  const trySpawn = index => {
    if (index >= candidates.length) {
      job.state = 'failed'
      job.error = '没有可用的 Python'
      job.code = 'env'
      job.finishedAt = Date.now()
      return
    }
    let child
    try {
      child = spawn(candidates[index], [options.script, ...options.args, '--progress', progressPath], {
        windowsHide: true,
        stdio: 'ignore',
      })
    } catch (error) {
      if (error !== null && error !== undefined && error.code === 'ENOENT') {
        trySpawn(index + 1)
        return
      }
      job.state = 'failed'
      job.error = String(error !== null && error !== undefined && error.message ? error.message : error)
      job.finishedAt = Date.now()
      return
    }
    job.child = child
    child.on('error', error => {
      if (error !== null && error !== undefined && error.code === 'ENOENT') {
        trySpawn(index + 1)
        return
      }
      void finishJob(job, 'failed', String(error !== null && error !== undefined && error.message ? error.message : error))
    })
    child.on('exit', code => {
      if (job.cancelled) {
        job.state = 'cancelled'
        job.error = ''
        job.finishedAt = Date.now()
        void cleanupCancelled(job)
        return
      }
      if (code === 0) {
        void finishJob(job, 'done', '')
        return
      }
      // A stub interpreter exits without ever running our script: try the next
      // candidate, and let the last one report "no usable Python".
      if (ENV_EXIT_CODES.has(Number(code))) {
        trySpawn(index + 1)
        return
      }
      void finishJob(job, 'failed', `退出码 ${code}`)
    })
  }
  trySpawn(0)
  return job
}

/**
 * The live status of one job.
 * @param {string} id - job id.
 * @returns {Promise<object | null>} the public job, or null when unknown.
 */
export async function splitJobStatus(id) {
  const job = jobs.get(String(id))
  if (job === undefined) return null
  await refreshJob(job)
  return publicJob(job)
}

/**
 * The job worth showing for one book: a running one, else the latest finished
 * one inside the TTL. Reopening the split panel after a close attaches here.
 * @param {string} bookId - the whole book's id.
 * @param {string} libraryId - the library the split was started in.
 * @returns {Promise<object | null>} the public job, or null.
 */
export async function latestSplitJob(bookId, libraryId) {
  pruneJobs()
  let best = null
  for (const job of jobs.values()) {
    if (job.bookId !== bookId) continue
    if (libraryId !== '' && job.libraryId !== libraryId) continue
    if (best === null) {
      best = job
      continue
    }
    if (job.state === 'running' && best.state !== 'running') best = job
    else if (best.state !== 'running' && job.startedAt > best.startedAt) best = job
  }
  if (best === null) return null
  await refreshJob(best)
  return publicJob(best)
}

/**
 * Cancel one running job. The kill is asked for here; the file cleanup waits
 * for the exit event so a half-written part is removed after it is closed.
 * @param {string} id - job id.
 * @returns {Promise<object | null>} the public job after the request.
 */
export async function cancelSplitJob(id) {
  const job = jobs.get(String(id))
  if (job === undefined) return null
  if (job.state === 'running') {
    job.cancelled = true
    job.state = 'cancelled'
    job.error = ''
    job.finishedAt = Date.now()
    if (job.child !== null) {
      try {
        job.child.kill()
      } catch {
        // already dead
      }
    } else {
      await cleanupCancelled(job)
    }
  }
  return publicJob(job)
}

/**
 * Drop jobs nobody has asked about for a while.
 * @returns {void}
 */
export function pruneJobs() {
  const now = Date.now()
  for (const [id, job] of jobs) {
    if (job.state !== 'running' && job.finishedAt > 0 && now - job.finishedAt > JOB_TTL_MS) jobs.delete(id)
  }
}

/**
 * The running job for one output folder, so a second click cannot start a
 * rival process over the same files.
 * @param {string} bookId - the whole book's id.
 * @param {string} outDir - the resolved output folder.
 * @returns {object | null} the public job, or null.
 */
export function runningSplitJob(bookId, outDir) {
  for (const job of jobs.values()) {
    if (job.state !== 'running') continue
    if (job.bookId !== bookId) continue
    if (outDir !== '' && job.outDir !== outDir) continue
    return publicJob(job)
  }
  return null
}

/**
 * The tests need a clean registry; no route calls this.
 * @returns {void}
 */
export function resetSplitJobs() {
  for (const job of jobs.values()) {
    if (job.state === 'running' && job.child !== null) {
      try {
        job.child.kill()
      } catch {
        // already dead
      }
    }
  }
  jobs.clear()
}

/** Whether a file exists; small helper so the routes do not import `node:fs`. */
export function fileExists(path) {
  return existsSync(path)
}
