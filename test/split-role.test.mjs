/**
 * The split role card must not leak into chapter conversations.
 *
 *   node test/split-role.test.mjs
 *
 * Chapter base/branch sessions also run with `cwd = <library>`, so the cwd
 * check alone used to inject the splitter identity into e.g. a Serre c08
 * 导读 branch. The provider now also requires the session's first user message
 * to be the split prompt.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createSplitRoleSection } from '../src/host/split-role.js'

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

const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-split-role-'))
try {
  const library = join(dir, 'library')
  const elsewhere = join(dir, 'elsewhere')
  const tools = join(dir, 'tools')
  await mkdir(library)
  await mkdir(elsewhere)
  await mkdir(tools)
  await writeFile(join(tools, 'split-role.md'), 'SPLIT CARD', 'utf8')
  await writeFile(join(dir, 'libraries.json'), JSON.stringify({ items: [{ libraryDir: library }] }), 'utf8')
  const section = createSplitRoleSection({ toolsDir: tools, librariesPath: join(dir, 'libraries.json') })

  const session = (cwd, events) => ({ header: { cwd }, snapshotEvents: () => events })
  const user = text => ({ type: 'user/message', data: { content: [{ type: 'text', text }] } })
  const inbox = text => ({
    type: 'agent/inbox/spliced',
    data: { inserted: [{ content: [{ type: 'text', text }] }] },
  })

  const splitPrompt = '你是本库的拆书员。先跑 & "工具\\py.cmd" "工具\\book_intake.py" --pending --library "库"'
  ok('a split prompt in a library gets the card',
    section({ session: session(library, [user(splitPrompt)]) }) === 'SPLIT CARD')
  ok('the English split prompt gets the card',
    section({ session: session(library, [user('You are the splitter of this library.')]) }) === 'SPLIT CARD')
  ok('an inbox-only split prompt gets the card',
    section({ session: session(library, [inbox(splitPrompt)]) }) === 'SPLIT CARD')

  const chapterPrompt = '请先读《Serre表示论 · 第八章》的章节全文文件：D:\\库\\.pdfdesk\\cache\\Serre表示论\\c08\\text.md'
  ok('a chapter prompt does not get the card',
    section({ session: session(library, [user(chapterPrompt)]) }) === '')
  ok('a seeded branch whose first message is the base prompt does not get the card',
    section({ session: session(library, [user(chapterPrompt), user('这一章讲什么？')]) }) === '')
  ok('a later mention of the splitter does not retroactively add the card',
    section({ session: session(library, [user(chapterPrompt), user('拆书员怎么用？')]) }) === '')

  ok('a session outside the library does not get the card',
    section({ session: session(elsewhere, [user(splitPrompt)]) }) === '')
  ok('no session gets no card', section({}) === '')
  ok('a session without a header gets no card',
    section({ session: { snapshotEvents: () => [user(splitPrompt)] } }) === '')
} finally {
  await rm(dir, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
