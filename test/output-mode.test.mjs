/**
 * The reader's default output: chat / html / both (T-20261213-15).
 *
 *   node test/output-mode.test.mjs
 *
 * Before this slice every session seed was one size: the exercise and guide
 * contracts told the model to deliver an `article_pdf` product, and a reader who
 * only wanted an explanation had no way to say so. The setting is three-valued
 * with `both` as the fallback, because that is what every existing profile
 * already got; `chat` has to override the contracts, so the seed line is pushed
 * **after** them.
 *
 * Plain Node: one fake `window.localStorage`, no DOM. The locale is bound to the
 * shipped `zh` table so `sessionSeedText` builds the real contracts (`format()`
 * returns the bare key until `bindLocale` runs).
 * Exit: 0 = all checks pass, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/output-mode
 */
import { readFileSync } from 'node:fs'

import { OUTPUT_MODES, readOutputMode, writeOutputMode } from '../src/client/features/settings/prefs.js'
import { bindLocale, en, zh } from '../src/client/shared/locale.js'
import { sessionSeedText } from '../src/client/features/questions/inject.js'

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

/* ---------------------------------------------------------- fake surface -- */

const KEY = 'pdfdesk:output'
const stored = new Map()
const realWindow = globalThis.window

/** Install a `window` the preference half can read and write. */
function installWindow(throwOnUse) {
  globalThis.window = {
    localStorage: {
      getItem: key => {
        if (throwOnUse) throw new Error('storage disabled')
        return stored.has(key) ? stored.get(key) : null
      },
      setItem: (key, value) => {
        if (throwOnUse) throw new Error('storage disabled')
        stored.set(String(key), String(value))
      },
      removeItem: key => {
        stored.delete(key)
      },
    },
    setTimeout: () => 0,
    clearTimeout() {},
  }
}

installWindow(false)

/* ----------------------------------------------------------- three modes -- */

ok('the three modes are chat, html and both in that order',
  Array.isArray(OUTPUT_MODES) && OUTPUT_MODES.join(',') === 'chat,html,both', OUTPUT_MODES)

/* ------------------------------------------------------------- read side -- */

ok('a profile with no stored value reads both', readOutputMode() === 'both')

for (const mode of ['chat', 'html', 'both']) {
  stored.set(KEY, mode)
  ok(`a stored ${mode} reads ${mode}`, readOutputMode() === mode, { stored: stored.get(KEY), read: readOutputMode() })
}

// Anything a hand-edited or half-migrated profile could hold must not win: the
// value ends up in a seed, so garbage has to mean "the old behaviour".
const invalid = ['', 'PDF', 'HTML', 'both ', 'chat,html', 'null', 'undefined', '0', '1']
ok('every invalid stored value reads both',
  invalid.every(mode => {
    stored.set(KEY, mode)
    return readOutputMode() === 'both'
  }), invalid.map(mode => { stored.set(KEY, mode); return [mode, readOutputMode()] }))

stored.delete(KEY)

/* ------------------------------------------------------------ write side -- */

const wroteHtml = writeOutputMode('html')
ok('writeOutputMode stores a known mode verbatim',
  wroteHtml === 'html' && stored.get(KEY) === 'html', { wroteHtml, saved: stored.get(KEY) })
ok('writeOutputMode uses the registered pdfdesk:output key', stored.has('pdfdesk:output'), [...stored.keys()])
ok('writeOutputMode returns what it stored', readOutputMode() === 'html')

const wroteChat = writeOutputMode('chat')
ok('writeOutputMode stores chat too', wroteChat === 'chat' && stored.get(KEY) === 'chat' && readOutputMode() === 'chat',
  { wroteChat, saved: stored.get(KEY) })

// A caller that hands back an unknown value (a stale <option>, a translated
// label) must not write it; it falls back to the mode every profile had.
for (const value of ['nope', '', null, undefined, 0, {}, ['html'], 'BOTH']) {
  stored.set(KEY, 'chat')
  const written = writeOutputMode(value)
  ok(`writeOutputMode normalizes ${JSON.stringify(value)} to both`,
    written === 'both' && stored.get(KEY) === 'both', { value, written, saved: stored.get(KEY) })
}

// Storage can be off (private mode, a host without localStorage). Reading must
// still answer, writing must not throw, and the dialog must show a valid value.
stored.clear()
installWindow(true)
ok('a throwing storage still reads both', readOutputMode() === 'both')
const threw = writeOutputMode('html')
ok('writeOutputMode survives a throwing storage', threw === 'html', threw)
installWindow(false)
stored.clear()

/* ---------------------------------------------------------- the seed line -- */

// `format()` returns the bare key until a locale is bound; bind the shipped
// table so the seed carries the real contracts the line has to override.
bindLocale({ bind: () => key => (zh[key] === undefined ? key : zh[key]) }, 'pdfdesk')

const book = { title: '线性代数', id: 'book-1' }
const chapter = { code: 'c01', title: '第一章', file: 'book-1_c01' }
/** A seed for one session mode at the stored output mode. */
function seed(mode, output) {
  stored.delete(KEY)
  if (output !== undefined) stored.set(KEY, output)
  return sessionSeedText(book, chapter, null, null, false, '', [], [], mode)
}

ok('the bound locale really resolves the exercise contract',
  seed('exercise').includes('习题写法'), seed('exercise').slice(0, 160))
const qaSeed = seed('qa')
ok('the bound locale really resolves the Q&A contract', qaSeed.includes('答疑写法'), qaSeed.slice(0, 160))

const MARK = '默认输出（读者设置）：'

const chatSeed = seed('exercise', 'chat')
ok('the chat mode states its line', chatSeed.includes(`${MARK}只在对话里回答`), chatSeed.slice(-260))
ok('the chat line says no file and no HTML/PDF product',
  chatSeed.includes('不写文件') && chatSeed.includes('不生成 HTML/PDF 产物'))
ok('the chat line points at the two places that do produce products',
  chatSeed.includes('「习题」会话') && chatSeed.includes('「生成本章笔记」'))
ok('the chat line claims precedence over the contract above it',
  chatSeed.includes('以本档为准'), chatSeed.slice(-260))

const htmlSeed = seed('exercise', 'html')
ok('the html mode states its line', htmlSeed.includes(`${MARK}能交付时优先交付 HTML 产物`), htmlSeed.slice(-260))
ok('the html line says only Markdown is written', htmlSeed.includes('只写 Markdown'))
ok('the html line keeps the chat short', htmlSeed.includes('只留产物名与一句结构'))

const bothSeed = seed('exercise', 'both')
ok('the both mode states its line', bothSeed.includes(`${MARK}既在对话里讲清`), bothSeed.slice(-260))
ok('the both line refuses to repeat the product in chat', bothSeed.includes('不重复产物全文'))

// No stored value at all is the upgrade path for every existing profile.
stored.delete(KEY)
ok('an empty profile seeds the both line', sessionSeedText(book, chapter, null, null, false, '', [], [], 'exercise')
  .includes(`${MARK}既在对话里讲清`))

/* ------------------------------------------------------- which modes get it -- */

for (const output of ['chat', 'html', 'both']) {
  for (const mode of ['exercise', 'guide', '']) {
    const text = seed(mode, output)
    ok(`the ${output} line reaches a ${mode === '' ? 'general' : mode} seed`,
      text.includes(MARK) && (text.match(new RegExp(MARK, 'gu')) ?? []).length === 1,
      (text.match(/默认输出[^\n]*/gu) ?? []).slice(0, 2))
  }
}

// The Q&A contract already says "answer in chat only"; a second instruction
// about output would contradict its tier shape instead of reinforcing it.
for (const output of ['chat', 'html', 'both']) {
  const text = seed('qa', output)
  ok(`a qa seed never carries the ${output} line`, !text.includes(MARK) && !text.includes('默认输出'),
    (text.match(/默认输出[^\n]*/gu) ?? []).slice(0, 2))
}

// The chat override only works if it reads after the contract it overrides.
for (const mode of ['exercise', 'guide']) {
  const text = seed(mode, 'chat')
  const contractAt = text.indexOf(mode === 'exercise' ? '习题写法' : '导读：节笔记')
  const lineAt = text.indexOf(MARK)
  ok(`the chat line comes after the ${mode} contract`,
    contractAt >= 0 && lineAt > contractAt, { contractAt, lineAt })
}

ok('every seed still ends with the concept-mark rule', seed('exercise', 'both').includes('concept_mark'))

/* ------------------------------------------------------------- the wiring -- */

const read = relative => readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8')
const dialog = read('src/client/features/settings/dialog.js')
const prefs = read('src/client/features/settings/prefs.js')
const keys = read('src/client/shared/storage-keys.js')
const inject = read('src/client/features/questions/inject.js')
const locale = read('src/client/shared/locale.js')

ok('the key is registered and exported with a pdfdesk: prefix',
  keys.includes("const OUTPUT_MODE_KEY = 'pdfdesk:output'") && keys.includes('\n  OUTPUT_MODE_KEY,\n'))
ok('the preference half reads and writes through that key',
  prefs.includes('window.localStorage.getItem(OUTPUT_MODE_KEY)')
  && prefs.includes('window.localStorage.setItem(OUTPUT_MODE_KEY, next)'))
ok('the settings row reads once and writes through the helper',
  dialog.includes('useState(() => readOutputMode())') && dialog.includes('writeOutputMode(event.target.value)'))
ok('the settings row offers exactly the three modes',
  ["'chat'", "'html'", "'both'"].every(mode => dialog.includes(`value: ${mode}`))
  && ['outputChat', 'outputHtml', 'outputBoth'].every(key => dialog.includes(`format('${key}')`)))
ok('the settings row is labelled and explained with the new keys',
  dialog.includes("format('settingsOutput')") && dialog.includes("format('settingsOutputHint')"))

// The seed is the only reader: a second reader would be a second source of truth.
ok('nothing but the seed reads the stored mode',
  (inject.match(/readOutputMode\(/gu) ?? []).length === 1
  && !dialog.includes('sessionSeedText') && !prefs.includes('OUTPUT_SEED_LINES'),
  (inject.match(/readOutputMode\(/gu) ?? []).length)

ok('the five new keys exist in zh', ['settingsOutput', 'outputChat', 'outputHtml', 'outputBoth', 'settingsOutputHint']
  .every(key => zh[key] !== undefined && zh[key] !== ''))
ok('the five new keys exist in en', ['settingsOutput', 'outputChat', 'outputHtml', 'outputBoth', 'settingsOutputHint']
  .every(key => en[key] !== undefined && en[key] !== ''))
ok('en mirrors zh key for key',
  Object.keys(zh).sort().join('|') === Object.keys(en).sort().join('|'),
  { zh: Object.keys(zh).length, en: Object.keys(en).length })
ok('the three option labels are distinct in both tables',
  new Set([zh.outputChat, zh.outputHtml, zh.outputBoth]).size === 3
  && new Set([en.outputChat, en.outputHtml, en.outputBoth]).size === 3)

// The hint has to describe what the modes do, because the select cannot.
ok('the zh hint names all three outcomes',
  zh.settingsOutputHint.includes('不出 HTML/PDF 产物')
  && zh.settingsOutputHint.includes('由阅读器渲染') && zh.settingsOutputHint.includes('也交付产物'))
ok('the en hint names all three outcomes',
  en.settingsOutputHint.includes('writes no file') && en.settingsOutputHint.includes('renders it')
  && en.settingsOutputHint.includes('delivers the product'))
ok('the hint says Q&A ignores the setting', zh.settingsOutputHint.includes('答疑会话恒为对话回答'))
ok('the locale file keeps the six-space dictionary shape',
  /\n {6}settingsOutput: '/u.test(locale) && (locale.match(/^ {6}settingsOutputHint: '/gmu) ?? []).length === 2)

globalThis.window = realWindow

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`OUTPUT MODE FAILED (${failures})`)
  process.exit(1)
}
console.log('output mode ok')
