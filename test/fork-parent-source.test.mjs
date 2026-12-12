/**
 * A 答疑/导读 branch is a fork of the chapter's base session.
 *
 * DSH 0.2.2-rc.3+ (and therefore 0.3.x) requires a fork to name the shared
 * parent prefix beside `seed`: `parentSource: { sessionId, endSeq }`, where
 * `endSeq` is the number of stored parent events the child inherits. Without
 * it the persistence back ends cannot tell a fork from a fresh session that
 * merely replays events.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ensureBranchSession } from '../src/host/base-session.js'

let passed = 0
let failed = 0
function ok(name, condition, detail) {
  if (condition) passed += 1
  else {
    failed += 1
    console.error('FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 400))
  }
}

const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-fork-source-'))
try {
  const created = []
  const agents = {
    create: async options => {
      created.push(options)
      if (typeof options.setup === 'function') await options.setup({ get: () => undefined })
      return { agent: {} }
    },
    get: () => null,
  }
  const sessionQuery = {
    readSession: async () => ({
      events: [
        { type: 'turn/end', seq: 7, data: { reason: { kind: 'completed' } } },
        { type: 'assistant/message', seq: 6, data: { message: { content: [{ type: 'text', text: '本章地图' }] } } },
        { type: 'tool/result', seq: 5, data: {} },
      ],
    }),
  }
  const manifest = {
    format: 3,
    base: { id: 'session-base', atSeq: 7 },
    pdf: { size: 1, mtimeMs: 1 },
    branches: {},
    sections: {},
    scan: false,
  }
  const result = await ensureBranchSession({
    agents,
    sessionQuery,
    libraryDir: dir,
    book: 'book',
    code: 'c01',
    cwd: dir,
    manifest,
    mode: 'qa',
    brief: '本章规则',
    scan: false,
    agentOptions: { provider: 'provider', model: 'model' },
    newId: () => 'session-branch',
  })

  const options = created[0]
  ok('a branch is created', created.length === 1 && result.sessionId === 'session-branch', result.sessionId)
  ok('the fork names the base session',
    options !== undefined && options.parentSource !== undefined
      && options.parentSource.sessionId === 'session-base', options === undefined ? null : options.parentSource)
  ok('the fork endSeq is the inherited prefix length',
    options !== undefined && options.parentSource !== undefined && options.parentSource.endSeq === 3,
    options === undefined ? null : options.parentSource)
  ok('the seed still carries the three stored events',
    options !== undefined && Array.isArray(options.seed) && options.seed.length === 3,
    options === undefined ? null : options.seed)
  ok('inheritedEventCount matches endSeq',
    options !== undefined && options.inheritedEventCount === options.parentSource.endSeq, options)
  ok('the branch is recorded in the manifest',
    result.manifest.branches.qa === 'session-branch', result.manifest.branches)

  // A fresh branch (no seed) is not a fork and must not claim a parent.
  const freshCreated = []
  const freshAgents = {
    create: async options => {
      freshCreated.push(options)
      if (typeof options.setup === 'function') await options.setup({ get: () => undefined })
      return { agent: {} }
    },
    get: () => null,
  }
  await ensureBranchSession({
    agents: freshAgents,
    sessionQuery: { readSession: async () => ({ events: [] }) },
    libraryDir: dir,
    book: 'book',
    code: 'c01',
    cwd: dir,
    manifest: { ...manifest, branches: {}, sections: {} },
    mode: 'qa',
    brief: '',
    scan: true,
    scanMap: '## 8.1 p1-8\n关键定理 24',
    agentOptions: { provider: 'provider', model: 'model' },
    newId: () => 'session-fresh',
  })
  ok('a fresh branch carries no parentSource',
    freshCreated.length === 1 && freshCreated[0].parentSource === undefined, freshCreated.length)
} finally {
  await rm(dir, { recursive: true, force: true })
}

console.log(`${passed}/${passed + failed} checks passed`)
if (failed > 0) process.exit(1)
