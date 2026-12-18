/**
 * General-conversation registry store.
 *
 *   node test/general-store.test.mjs
 *
 * The registry only tags real native Sessions: schema persistence, sanitizing,
 * preserving creation metadata on a later first-message update, atomic writes
 * and a damaged file reading as the safe default.
 */
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { GeneralStore } from '../src/host/stores/general.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-general-store-'))
try {
  const file = join(work, 'general', 'sessions.json')
  const store = new GeneralStore(file)
  ok('a missing registry starts empty', JSON.stringify(await store.list()) === '{}')

  let refused = false
  try { await store.put('bad id!', { workspaceId: 'ws-1', cwd: 'C:\\work' }) } catch { refused = true }
  ok('an invalid session id is refused', refused)
  refused = false
  try { await store.put('session-1', { cwd: 'C:\\work' }) } catch { refused = true }
  ok('a new entry needs a Workspace', refused)

  const created = await store.put('session-1', { workspaceId: 'ws-1', cwd: 'C:\\work', createdAt: 1000 })
  ok('registration stores the Workspace tag', created.workspaceId === 'ws-1' && created.cwd === 'C:\\work')
  ok('a new registration is still blank (no startedAt)', created.startedAt === null)
  ok('a new registration is not in the plugin recycle bin', created.trashedAt === null)

  const started = await store.put('session-1', { startedAt: 1700000000000 })
  ok('the first-message update records startedAt', started.startedAt === 1700000000000)
  ok('a later update preserves Workspace, cwd and createdAt',
    started.workspaceId === 'ws-1' && started.cwd === 'C:\\work' && started.createdAt === 1000)
  const touched = await store.put('session-1', { startedAt: 1700000001000 })
  ok('another send cannot overwrite the first startedAt with a different value', touched.startedAt === 1700000000000)

  const json = JSON.parse(await readFile(file, 'utf8'))
  ok('the file is version 2 with entries keyed by Session', json.version === 2 && json.entries['session-1'].workspaceId === 'ws-1')
  const names = await readdir(dirname(file))
  ok('no temp file is left after the atomic write', names.every(name => !name.endsWith('.tmp')), names)

  const reread = new GeneralStore(file)
  const restored = await reread.get('session-1')
  ok('a new store instance reads the same entry', restored !== null && restored.startedAt === 1700000000000)

  const trashed = await store.put('session-1', { trashedAt: 1700000002000 })
  ok('a delete records the plugin-only trashedAt marker', trashed.trashedAt === 1700000002000 && trashed.startedAt === 1700000000000)
  const untrashed = await store.put('session-1', { trashedAt: null })
  ok('restoring clears only the trash marker', untrashed.trashedAt === null && untrashed.workspaceId === 'ws-1')
  await store.put('session-1', { trashedAt: 1700000003000 })
  await store.put('session-2', { workspaceId: 'ws-2', cwd: 'D:\\book', startedAt: 50, trashedAt: 60 })
  await store.put('session-3', { workspaceId: 'ws-2', cwd: 'D:\\book', startedAt: 70 })
  ok('clearTrash only removes trashed rows in the named Workspace', await store.clearTrash('ws-2') === 1
    && await store.get('session-2') === null && (await store.get('session-3')) !== null && (await store.get('session-1')) !== null)
  ok('clearTrash for ws-1 removes its trashed row', await store.clearTrash('ws-1') === 1 && await store.get('session-1') === null)
  ok('clearTrash is idempotent', await store.clearTrash('ws-1') === 0)

  await writeFile(file, JSON.stringify({
    version: 1,
    entries: {
      good: { workspaceId: 'ws-2', cwd: 'D:\\books', createdAt: 5, startedAt: null },
      bad: { workspaceId: '', cwd: 'x', createdAt: 5, startedAt: null },
      nope: { workspaceId: 'ws-2', cwd: 'x', createdAt: 0, startedAt: null },
    },
  }), 'utf8')
  const sanitized = await new GeneralStore(file).list()
  ok('bad stored entries are dropped and the valid one survives',
    Object.keys(sanitized).length === 1 && sanitized.good.workspaceId === 'ws-2')
  ok('a version-1-style row without trashedAt reads as not trashed', sanitized.good.trashedAt === null)

  await writeFile(file, '{ not json', 'utf8')
  ok('a damaged registry reads as empty', JSON.stringify(await new GeneralStore(file).list()) === '{}')

  await mkdir(work, { recursive: true })
} finally {
  await rm(work, { recursive: true, force: true })
}

if (failures > 0) {
  console.log(`GENERAL STORE FAILED (${failures}/${checks})`)
  process.exit(1)
}
console.log(`general store ok (${checks} checks)`)
