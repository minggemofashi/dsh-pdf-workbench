/**
 * A branch can receive its first model prompt before /base-session's HTTP
 * response reaches the browser. Bind its pending chapter BEFORE agents.create
 * emits agent/created, so the first tool table already includes the PDF tools
 * instead of waiting for the negative locator cache to expire.
 *
 *   node test/branch-pending-binding.test.mjs
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ensureBranchSession } from '../src/host/base-session.js'
import { createChapterLocator } from '../src/host/page-tool.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) console.log(`PASS  ${name}`)
  else {
    failures += 1
    console.log(`FAIL  ${name}  ${JSON.stringify(detail)}`)
  }
}

function fakePending() {
  const records = new Map()
  const events = []
  return {
    records,
    events,
    async put(id, record) { events.push(`put:${id}`); records.set(id, record) },
    async remove(id) { events.push(`remove:${id}`); records.delete(id) },
    async get(id) { return records.get(id) ?? null },
  }
}
const manifest = { format: 3, base: { id: 'session-base', atSeq: 1 }, pdf: { size: 1, mtimeMs: 1 }, branches: {} }
const work = await mkdtemp(join(tmpdir(), 'pdfdesk-branch-pending-'))
try {
  // Fresh section branch used by exercise solving (including scans).
  {
    const pending = fakePending()
    const locator = createChapterLocator({
      libraries: { active: async () => ({ id: 'lib', libraryDir: work }) }, pending, titleOf: async () => '',
    })
    let seenAtCreate = undefined
    const events = []
    const agents = {
      get: () => undefined,
      async create(options) {
        events.push('create')
        // This is the moment agent/created asks whether this is a chapter
        // session. It must already see the positive binding, not cache null.
        seenAtCreate = await locator.chapterCached(options.sessionId)
        return { agent: {} }
      },
    }
    const result = await ensureBranchSession({
      agents,
      sessionQuery: { readSession: async () => { throw new Error('section branch must not read the base log') } },
      libraryDir: work, book: '概率论习题集', code: 'c07', cwd: work, manifest, mode: 'exercise',
      brief: '本章规则', section: true, chapterText: '第七章正文',
      agentOptions: { provider: 'p', model: 'm' }, pending,
      pendingTitle: '[概率论习题集 c07] 习题', newId: () => 'session-section-new',
    })
    ok('pending chapter is written before the branch agent is created',
      pending.events.join(',') === 'put:session-section-new' && events.join(',') === 'create'
      && seenAtCreate?.book === '概率论习题集' && seenAtCreate?.code === 'c07', { pending: pending.events, events, seenAtCreate })
    ok('the early pending record carries the validated chapter/mode/title',
      pending.records.get('session-section-new')?.title === '[概率论习题集 c07] 习题'
      && pending.records.get('session-section-new')?.mode === 'exercise', pending.records.get('session-section-new'))
    ok('the branch is still created and recorded normally', result.created === true && result.sessionId === 'session-section-new', result)
  }

  // Seeded branch path (plain conversations) has the same pre-create binding.
  {
    const pending = fakePending()
    const locator = createChapterLocator({
      libraries: { active: async () => ({ id: 'lib', libraryDir: work }) }, pending, titleOf: async () => '',
    })
    let seenAtCreate = undefined
    const agents = {
      get: () => undefined,
      async create(options) {
        seenAtCreate = await locator.chapterCached(options.sessionId)
        return { agent: {} }
      },
    }
    await ensureBranchSession({
      agents,
      sessionQuery: { readSession: async () => ({ events: [{ type: 'turn/end', seq: 1 }] }) },
      libraryDir: work, book: 'book1', code: 'c02', cwd: work, manifest, mode: 'qa',
      brief: '本章规则', section: false, chapterText: '正文',
      agentOptions: { provider: 'p', model: 'm' }, pending,
      newId: () => 'session-seeded-new',
    })
    ok('the seeded branch path also binds pending before agent creation',
      pending.events.join(',') === 'put:session-seeded-new' && seenAtCreate?.code === 'c02', { events: pending.events, seenAtCreate })
  }

  // A failed agent create must not leave the temporary binding behind.
  {
    const pending = fakePending()
    let message = ''
    try {
      await ensureBranchSession({
        agents: { async create() { throw new Error('create refused') } },
        sessionQuery: { readSession: async () => { throw new Error('unreachable') } },
        libraryDir: work, book: 'book1', code: 'c02', cwd: work, manifest, mode: 'exercise',
        brief: '规则', section: true, chapterText: '正文',
        agentOptions: { provider: 'p', model: 'm' }, pending, newId: () => 'session-failed-new',
      })
    } catch (error) { message = String(error?.message ?? error) }
    ok('a refused agent create removes the optimistic pending record and rethrows',
      message === 'create refused' && pending.events.join(',') === 'put:session-failed-new,remove:session-failed-new'
      && pending.records.size === 0, { message, events: pending.events })
  }

  const routeSource = await readFile(new URL('../src/host/routes/chapter.js', import.meta.url), 'utf8')
  ok('the /base-session route passes the pending store and title into branch creation',
    /ensureBranchSession\(\{[\s\S]{0,3000}?pendingTitle: `\[\$\{book\} \$\{code\}\] \$\{mode\}`/u.test(routeSource))
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
console.log('branch pending binding ok')
