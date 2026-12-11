/**
 * The on-disk log of one note-generation task.
 *
 * A task's log is support material, not chapter data: it holds the task's
 * identity, the model that ran it, the raw prompt and the raw answer, and the
 * failure when there was one. It lives under the plugin data directory
 * (`~/.dsh/pdfdesk/note-tasks/`) so it never enters a library, a backup or a
 * migration package; deleting it only costs the debugging trail. One file per
 * task, written once atomically when the task ends.
 *
 * No clock is read and no size is capped here: the task runner owns what goes
 * into the record, and the file is deliberately dumb JSON.
 *
 * @module dsh-pdf-workbench/note-log
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Directory under `config.dataDir` that holds the task logs. */
export const NOTE_LOG_DIR = 'note-tasks'

/** A task id: the runner's `note-<uuid>`, and nothing path-like. */
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/u

/**
 * Whether a value can be one task id (and therefore one file name).
 * @param {unknown} value - candidate.
 * @returns {boolean} true when safe.
 */
export function isNoteTaskId(value) {
  return typeof value === 'string' && TASK_ID.test(value)
}

/**
 * The log file of one task.
 * @param {string} dataDir - the plugin data directory (`config.dataDir`).
 * @param {string} taskId - the task id.
 * @returns {string} the absolute path, or '' when the caller or the id are unusable.
 */
export function noteLogFile(dataDir, taskId) {
  if (typeof dataDir !== 'string' || dataDir === '') return ''
  if (!isNoteTaskId(taskId)) return ''
  return join(dataDir, NOTE_LOG_DIR, `${taskId}.json`)
}

/**
 * Write one task's log atomically (a sibling temporary file, then a rename).
 * @param {string} dataDir - the plugin data directory.
 * @param {string} taskId - the task id.
 * @param {object} entry - the JSON-serializable log record.
 * @returns {Promise<string>} the path written.
 * @throws {Error} when the data directory or the task id is unusable, or the write fails.
 */
export async function writeNoteLog(dataDir, taskId, entry) {
  const file = noteLogFile(dataDir, taskId)
  if (file === '') throw new Error('任务日志路径不合法')
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new Error('任务日志内容不合法')
  }
  await mkdir(join(dataDir, NOTE_LOG_DIR), { recursive: true })
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(entry, null, 2)}\n`, 'utf8')
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
  return file
}

/**
 * Read one task's log. A missing, damaged or foreign file reads as null.
 * @param {string} dataDir - the plugin data directory.
 * @param {string} taskId - the task id.
 * @returns {Promise<object | null>} the log record, or null.
 */
export async function readNoteLog(dataDir, taskId) {
  const file = noteLogFile(dataDir, taskId)
  if (file === '') return null
  let parsed
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
}
