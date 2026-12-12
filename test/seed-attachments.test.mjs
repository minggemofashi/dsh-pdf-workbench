/**
 * Chapter attachments in the conversation seed (T-20261201-T9).
 *
 *   node test/seed-attachments.test.mjs
 *
 * `attachmentsSeed` is the one block that lists a chapter's files; every session
 * type seeds it, including the general "会话". The regression: T-20261130-I
 * deliberately left the general session "bare", so a file the reader attached to
 * the chapter never reached the composer there. This test pins the block shape
 * and the wiring of both draft builders (`createSession` and
 * `seedExistingSession`).
 */
import { readFileSync } from 'node:fs'

const React = {
  createElement: () => null,
  useState: value => [value, () => {}],
  useEffect() {},
  useCallback: fn => fn,
  useMemo: fn => fn(),
  useRef: value => ({ current: value }),
  useLayoutEffect() {},
  useContext: () => false,
  createContext: () => ({ Provider: null, Consumer: null }),
  forwardRef: render => render,
  memo: component => component,
  Fragment: null,
  version: '18.0.0',
}
globalThis.require = name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
}
globalThis.window = {
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  setTimeout: () => 0,
  clearTimeout() {},
}

const { attachmentsSeed, sessionSeedText } = await import(new URL('../src/client/features/questions/inject.js', import.meta.url).href)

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

const files = [
  { name: '讲义.pdf', path: 'C:\\书库\\附件\\讲义.pdf' },
  { name: '题面.png', path: 'C:\\书库\\附件\\题面.png' },
]

ok('no attachments means no block', attachmentsSeed([]) === '' && attachmentsSeed(undefined) === '' && attachmentsSeed('nope') === '')
const block = attachmentsSeed(files)
ok('the block leads with the "open directly" line', block.startsWith('附件（本章已有，直接打开；图片用 read_image，其它文件用 read）：'))
ok('every file is listed by name and absolute path', files.every(file => block.includes(`- ${file.name}：${file.path}`)), block)
const many = attachmentsSeed(Array.from({ length: 20 }, (_, index) => ({ name: `f${index}.pdf`, path: `C:\\a\\f${index}.pdf` })))
ok('the list is capped at twelve', (many.match(/^- /gmu) ?? []).length === 12, (many.match(/^- /gmu) ?? []).length)

const seed = sessionSeedText(
  { title: '线性代数', id: 'book-1' },
  { code: 'c01', title: '第一章', file: 'book-1_c01', pdfPath: '' },
  null,
  { libraryDir: 'C:\\书库', bookDir: '', pdfPath: '', artifactDir: '' },
  false,
  '',
  files,
  [],
  '',
)
ok('a purpose seed carries the attachment block', seed.includes('附件（本章已有，直接打开'), seed.slice(-200))

// Wiring: both draft paths (resume seeding and create) build the seed through
// `seedFor`, which hands the attachment list to `sessionSeedText`. N7b deleted
// the old "general stays bare" branch together with the general seed text, so
// the `attachmentsSeed` call it needed is gone too.
const create = readFileSync(new URL('../src/client/features/sessions/create.js', import.meta.url), 'utf8')
ok('both draft paths seed attachments through seedFor',
  (create.match(/seedFor\(book, chapter, paths, tier, attachments, concepts, mode\)/gu) ?? []).length === 2
  && !create.includes('attachmentsSeed')
  && !create.includes('GENERAL_MODE'), (create.match(/seedFor\(/gu) ?? []).length)
ok('the general session branch and its bare seed are gone',
  !create.includes('generalSeedBook') && !create.includes('mode === GENERAL_MODE'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SEED ATTACHMENTS FAILED (${failures})`)
  process.exit(1)
}
console.log('seed attachments ok')
