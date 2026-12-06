/**
 * The reader's failure log: the file the settings list copies from.
 *
 *   node test/notices.test.mjs
 *
 * The log sits under 「清理不重要缓存」, so it has to be both cheap and safe: a
 * torn file must never throw into the reader, two failures in one second must
 * not lose one, and the list must stay capped and newest-first.
 */
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { MAX_NOTICES, NOTICES_FORMAT, appendNotice, clearNotices, noticesFile, readNotices } from '../src/host/notices.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const dataDir = await mkdtemp(join(tmpdir(), 'pdfdesk-notices-'))

try {
  const empty = await readNotices(dataDir)
  ok('an absent log reads as empty', empty.format === NOTICES_FORMAT && empty.notices.length === 0)

  await appendNotice(dataDir, {
    book: '卓里奇奇数分二',
    code: 'c18',
    page: 410,
    text: '导入标注失败：没有找到标注 sidecar，请先「导出整章」',
  })
  const first = await readNotices(dataDir)
  ok('one failure is stored', first.notices.length === 1)
  ok('the row keeps where it happened', first.notices[0].book === '卓里奇奇数分二'
    && first.notices[0].code === 'c18' && first.notices[0].page === 410)
  ok('the Host stamps the time', Number.isFinite(Date.parse(first.notices[0].at)))
  ok('the file is the documented shape', (await readFile(noticesFile(dataDir), 'utf8')).includes('"format": 1'))

  // Same-second appends must queue, not overwrite each other.
  await Promise.all(Array.from({ length: 5 }, (_, index) => appendNotice(dataDir, {
    book: 'b',
    code: 'c01',
    page: index + 1,
    text: `失败 ${index}`,
  })))
  const queued = await readNotices(dataDir)
  ok('concurrent failures are all kept', queued.notices.length === 6, queued.notices.length)
  ok('the newest failure is first', queued.notices[0].text === '失败 4', queued.notices[0])

  const junk = await appendNotice(dataDir, { text: '   ' })
  ok('an empty text is refused', junk.notices.length === 6)
  const tooLong = await appendNotice(dataDir, { text: 'x'.repeat(900) })
  ok('long text is cut', tooLong.notices[0].text.length === 500)

  for (let index = 0; index < MAX_NOTICES + 10; index += 1) {
    await appendNotice(dataDir, { book: 'b', code: 'c02', page: 1, text: `批量 ${index}` })
  }
  const capped = await readNotices(dataDir)
  ok('the list is capped', capped.notices.length === MAX_NOTICES, capped.notices.length)
  ok('the cap keeps the newest', capped.notices[0].text === `批量 ${MAX_NOTICES + 9}`)

  const leftovers = (await readdir(dataDir)).filter(name => name.includes('.tmp'))
  ok('no temp file survives a write', leftovers.length === 0, leftovers)

  // A torn file is what a crash would leave behind; it must read as empty.
  await writeFile(noticesFile(dataDir), '{"format":1,"notices":[{"text":', 'utf8')
  const damaged = await readNotices(dataDir)
  ok('a damaged log reads as empty', damaged.notices.length === 0)

  await appendNotice(dataDir, { text: '再次失败' })
  const removed = await clearNotices(dataDir)
  ok('clearing reports how many rows went away', removed === 1, removed)
  ok('clearing removes the file', existsSync(noticesFile(dataDir)) === false)
  ok('clearing an empty log is harmless', (await clearNotices(dataDir)) === 0)
} finally {
  await rm(dataDir, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
