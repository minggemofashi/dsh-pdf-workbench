/**
 * A branch's pending chapter binding arrives after agent/created. The chapter
 * locator cached that initial "not a chapter session" answer for 60 s, so the
 * model saw only the generic tools and spent dozens of steps guessing at
 * cua_run_code before pdf_text/article_pdf appeared. The pending routes must
 * forget that negative answer and refresh the per-Agent grants before replying.
 *
 *   node test/session-pending-tools.test.mjs
 */
import { createSessionRoutes } from '../src/host/routes/sessions.js'
import { createChapterLocator } from '../src/host/page-tool.js'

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

const records = new Map()
const events = []
const pending = {
  async put(id, record) { events.push('put:' + id); records.set(id, record) },
  async remove(id) { events.push('remove:' + id); records.delete(id) },
  async get(id) { return records.get(id) ?? null },
  async list() { return Object.fromEntries(records) },
}
const locator = createChapterLocator({
  libraries: { active: async () => ({ id: 'library', libraryDir: 'library' }) },
  pending,
  titleOf: async () => '',
})
const refreshed = []
const options = {
  forgetChapter: id => { events.push('forget:' + id); locator.forgetChapter(id) },
  toolVisibilityChanged: async id => { events.push('refresh:' + id); refreshed.push(await locator.chapterCached(id)) },
}
let replied = null
const routes = createSessionRoutes({
  options,
  pending,
  mutationBody: async () => ({ sessionId: 'session-new', bookId: 'book', code: 'c06', mode: 'exercise', title: 'title' }),
  sendJson: (_response, status, payload) => { replied = { status, payload } },
  fail: (_response, status, code, message) => { replied = { status, code, message } },
})
const pendingRoute = routes.find(route => route.path === '/pdfdesk/pending')
const removeRoute = routes.find(route => route.path === '/pdfdesk/pending/remove')

const before = await locator.chapterCached('session-new')
ok('agent/created caches a negative chapter lookup before the client posts pending', before === null, before)
await pendingRoute.handler({ method: 'POST' }, {}, new URL('http://localhost/pdfdesk/pending'))
ok('posting pending forgets the negative cache and refreshes before replying',
  events.join(',') === 'put:session-new,forget:session-new,refresh:session-new'
  && replied?.status === 200 && replied?.payload?.ok === true, events)
ok('the refreshed tool-visibility predicate immediately sees the pending chapter',
  refreshed.length === 1 && refreshed[0]?.book === 'book' && refreshed[0]?.code === 'c06', refreshed)

events.length = 0
await removeRoute.handler({ method: 'POST' }, {}, new URL('http://localhost/pdfdesk/pending/remove'))
ok('removing pending also forgets the chapter cache and refreshes',
  events.join(',') === 'remove:session-new,forget:session-new,refresh:session-new', events)

const bare = createSessionRoutes({
  options: {},
  pending: { async put() {}, async list() { return {} } },
  mutationBody: async () => ({ sessionId: 'session-bare' }),
  sendJson: () => {},
  fail: () => { throw new Error('unexpected failure') },
}).find(route => route.path === '/pdfdesk/pending')
let bareFailed = false
try { await bare.handler({ method: 'POST' }, {}, new URL('http://localhost/pdfdesk/pending')) } catch { bareFailed = true }
ok('a host without the optional tool-visibility hooks still accepts pending', bareFailed === false)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`SESSION PENDING TOOLS FAILED (${failures})`)
  process.exit(1)
}
console.log('session pending tools ok')
