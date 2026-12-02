/**
 * `figure_render` visibility (DEC-0020 / T-20261201-T6).
 *
 *   node test/figure-visibility.test.mjs
 *
 * The tool must appear in a reader conversation (a session the workbench opened
 * on one chapter, renamed `[<book> cNN] <mode>`) and nowhere else. The workflow
 * toggle itself is client-only, so the title is the signal; this test pins the
 * predicate, its caches and its fail-closed behaviour (a rejected `when` fails
 * a whole model step — see T-20261201-T1).
 */
import { apply } from '../packages/math-figure/index.js'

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

/**
 * Build a plugin context whose `sessionQuery` serves the given titles.
 * @param {{ titles?: Record<string, string>, throws?: boolean, query?: boolean }} [options] - fake service.
 * @returns {{ when: Function, definition: object, calls: string[] }} the registered pieces.
 */
function harness(options = {}) {
  const titles = options.titles ?? {}
  const calls = []
  let captured = null
  const ctx = {
    tools: {
      register(definition, registration) {
        captured = { definition, registration }
        return () => {}
      },
    },
    effect: run => run(),
    get(name) {
      if (name !== 'sessionQuery' || options.query === false) return undefined
      return {
        async readTitle(id) {
          calls.push(id)
          if (options.throws === true) throw new Error('title store unavailable')
          const title = titles[id]
          return typeof title === 'string' ? { title } : undefined
        },
      }
    },
  }
  apply(ctx)
  return { when: captured?.registration?.when, definition: captured?.definition, calls }
}

const session = id => ({ agent: { id } })

/* ------------------------------------------------------------- real shape -- */
const main = harness({ titles: { 'session-1': '[数学分析 c03] 答疑' } })
ok('the tool is figure_render', main.definition?.name === 'figure_render', main.definition?.name)
ok('registration carries a step-time condition', typeof main.when === 'function', typeof main.when)
ok('a Q&A chapter session sees the tool', (await main.when(session('session-1'))) === true)
ok('a chapter session is cached after the first hit', main.calls.length === 1, main.calls)
ok('the cached session does not read the title again', (await main.when(session('session-1'))) === true && main.calls.length === 1, main.calls)

/* ------------------------------------------------------------ every mode -- */
for (const mode of ['会话', '提取', '答疑', '习题']) {
  const gate = harness({ titles: { s: `[线性代数 c12] ${mode}` } })
  ok(`the “${mode}” chapter session sees the tool`, (await gate.when(session('s'))) === true)
}

/* ------------------------------------------------------- fail-closed cases -- */
const plain = harness({ titles: { s: '帮我改一个插件的 openBook 报错' } })
ok('an ordinary conversation does not see the tool', (await plain.when(session('s'))) === false)

const untitled = harness({ titles: {} })
ok('a session without a title does not see the tool', (await untitled.when(session('s'))) === false)

const partial = harness({ titles: { s: '[数学分析] 答疑' } })
ok('a title without the chapter code does not see the tool', (await partial.when(session('s'))) === false)

const throwing = harness({ throws: true })
ok('a throwing title store yields false instead of rejecting', (await throwing.when(session('s'))) === false)

const noService = harness({ query: false })
ok('a missing sessionQuery service yields false', (await noService.when(session('s'))) === false)

const anonymous = harness({ titles: { s: '[数学分析 c03] 答疑' } })
ok('a context without an agent id yields false', (await anonymous.when({})) === false && (await anonymous.when(undefined)) === false)

/* --------------------------------------------------------- no stale “no” -- */
const renamedTitles = { s: '新会话' }
const renamed = harness({ titles: renamedTitles })
const before = await renamed.when(session('s'))
renamedTitles.s = '[数学分析 c03] 答疑'
const after = await renamed.when(session('s'))
ok('a negative answer is not cached forever', before === false && after === true, { before, after, calls: renamed.calls })

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`FIGURE VISIBILITY FAILED (${failures})`)
  process.exit(1)
}
console.log('figure visibility ok')
