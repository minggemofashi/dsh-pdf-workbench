/**
 * The reader's page in a guide seed (T-20261208-02).
 *
 *   node test/seed-guide-page.test.mjs
 *
 * `sessionSeedText` deliberately kept the reader's page out of every seed: a
 * chapter-scoped session would otherwise answer about one screenful and go
 * stale on the next page turn. A guide is the exception — the page is the range
 * the note was asked for at creation time, not a live cursor. The regression
 * this pins: the guide contract says "default to the section the reader is in"
 * while the seed said nothing about where that is, so a first "＋导读" click had
 * nothing to resolve the default against.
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

const { sessionSeedText } = await import(new URL('../src/client/features/questions/inject.js', import.meta.url).href)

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

const book = { title: '线性代数', id: 'book-1' }
const chapter = { code: 'c01', title: '第一章', file: 'book-1_c01' }
const paths = { libraryDir: 'C:\\书库', bookDir: '', pdfPath: '', artifactDir: '' }
const seed = (mode, position) => sessionSeedText(book, chapter, position, paths, false, '', [], [], mode)

const onPage = { pdf: 'book-1_c01.pdf', page: 87, mode: 'single' }
const guide = seed('guide', onPage)
ok('a guide seed states the page once', (guide.match(/读者此刻在第 87 页/gu) ?? []).length === 1, guide.slice(-240))
ok('the guide line says the page is a creation-time position, not a cursor', guide.includes('本次会话创建时的位置'), guide.slice(-240))
ok('the guide line forbids asking the reader where they are', guide.includes('不要反问读者在哪一页'), guide.slice(-240))
ok('the page is a physical PDF page', guide.includes('PDF 物理页'), guide.slice(-240))

const qa = seed('qa', onPage)
ok('a Q&A seed still never carries the page', !qa.includes('读者此刻在第 87 页') && !qa.includes('物理页；这是本次会话'), qa.slice(-200))
ok('an exercise seed carries no page either', !seed('exercise', onPage).includes('读者此刻在第'))
ok('a general seed carries no page either', !seed('', onPage).includes('读者此刻在第'))

ok('no page (reader not on this chapter) adds no line', !seed('guide', null).includes('读者此刻在第'))
ok('a broken page adds no line', !seed('guide', { pdf: 'x.pdf', page: NaN, mode: 'single' }).includes('读者此刻在第'))
ok('a zero page adds no line', !seed('guide', { pdf: 'x.pdf', page: 0, mode: 'single' }).includes('读者此刻在第'))

// The contract has to hold up when the line is missing: it must ask, not guess.
const zh = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')
ok('the contract points at the seed line', zh.includes('开头若有「读者此刻在第 N 页」，就据此定位是哪一节'), '')
ok('the contract has a fallback for a missing page', zh.includes('没有这句时先问一句是哪一节'), '')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SEED GUIDE PAGE FAILED (${failures})`)
  process.exit(1)
}
console.log('seed guide page ok')
