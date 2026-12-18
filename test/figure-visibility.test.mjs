/**
 * `figure_render` visibility through the official per-Agent tool registry.
 *
 *   node test/figure-visibility.test.mjs
 *
 * The tool is granted only to a reader conversation (a session the workbench
 * opened on one chapter, titled `[<book> cNN] <mode>`). The production package
 * owns the small registry shape accepted by `ctx.tools.include()`.
 */
import { apply } from '../packages/math-figure/index.js'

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

const tick = async (count = 12) => {
  for (let i = 0; i < count; i += 1) await Promise.resolve()
}

/**
 * Build an offline Host context with the Agent-facing tool-registry methods.
 * @param {{ titles?: Record<string, string>, existing?: string[], throws?: boolean, query?: boolean }} [options] - fake services.
 */
async function harness(options = {}) {
  const titles = { ...(options.titles ?? {}) }
  const calls = []
  const live = new Map()
  const listeners = new Map()
  const registryBox = {}
  const root = { registered: [], includes: [] }
  const cleanups = []
  for (const id of options.existing ?? []) live.set(id, { id })
  const ctx = {
    get(name) {
      if (name === 'agents') return { list: () => [...live.values()], get: id => live.get(id) }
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
    tools: {
      register(...args) { root.registered.push(args); return () => {} },
      include(registry) { registryBox.registry = registry; root.includes.push(registry); return () => {} },
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, [])
      listeners.get(event).push(fn)
      return () => {}
    },
    logger: { warn() {} },
  }
  await apply(ctx)
  const emit = async (event, payload) => {
    for (const fn of listeners.get(event) ?? []) await fn(payload)
  }
  return {
    titles,
    calls,
    live,
    registry: registryBox.registry,
    root,
    cleanups,
    async addAgent(id) {
      const agent = { id }
      live.set(id, agent)
      await emit('agent/created', { agent })
      return agent
    },
    async title(id, value) {
      titles[id] = value
      await emit('session/event', { id }, { type: 'session/title', data: { title: value } })
    },
    async event(id, type = 'user/message') {
      await emit('session/event', { id }, { type })
    },
    names(id) {
      return registryBox.registry.getAll(live.get(id)).map(tool => tool.name)
    },
  }
}

/* ---------------------------------------------------------- real shape -- */
const main = await harness({ titles: { 'session-1': '[数学分析 c03] 答疑' }, existing: ['session-1'] })
ok('the tool is figure_render in the scoped registry', main.registry.getAll().map(t => t.name).join(',') === 'figure_render')
ok('the plugin does not register figure_render as a root/global tool', main.root.registered.length === 0, main.root.registered.length)
ok('the plugin includes its AgentToolRegistry once', main.root.includes.length === 1 && main.root.includes[0] === main.registry)
ok('a Q&A chapter session sees the tool', main.names('session-1').join(',') === 'figure_render', main.names('session-1'))
const callCount = main.calls.length
await main.event('session-1')
await tick()
ok('a positive reader is cached and does not re-read the title', main.names('session-1').join(',') === 'figure_render' && main.calls.length === callCount, { before: callCount, after: main.calls.length })

/* ------------------------------------------------------------ every mode -- */
for (const mode of ['会话', '提取', '答疑', '习题']) {
  const gate = await harness({ titles: { s: `[线性代数 c12] ${mode}` } })
  const agent = await gate.addAgent('s')
  ok(`the “${mode}” chapter session sees the tool`, gate.registry.get('figure_render', agent) !== undefined)
}

/* ------------------------------------------------------- fail-closed cases -- */
for (const [label, options] of [
  ['an ordinary conversation', { titles: { s: '帮我改一个插件的 openBook 报错' } }],
  ['a session without a title', { titles: {} }],
  ['a title without the chapter code', { titles: { s: '[数学分析] 答疑' } }],
  ['a throwing title store', { titles: { s: '[数学分析 c03] 答疑' }, throws: true }],
  ['a missing sessionQuery service', { titles: {}, query: false }],
]) {
  const gate = await harness(options)
  const agent = await gate.addAgent('s')
  ok(`${label} does not see the tool`, gate.registry.get('figure_render', agent) === undefined)
}

/* --------------------------------------------------------- dynamic title -- */
{
  const late = await harness()
  const agent = await late.addAgent('s')
  ok('a new titleless Agent starts without the tool', late.registry.get('figure_render', agent) === undefined)
  await late.title('s', '[数学分析 c03] 答疑')
  ok('session/title grants a reader synchronously without a second async read',
    late.registry.get('figure_render', agent) !== undefined, late.names('s'))
}

/* --------------------------------------------------------- no stale “no” -- */
{
  const renamed = await harness({ titles: { s: '新会话' } })
  const agent = await renamed.addAgent('s')
  const before = renamed.registry.get('figure_render', agent) !== undefined
  renamed.titles.s = '[数学分析 c03] 答疑'
  await renamed.event('s', 'user/message')
  await tick()
  ok('a negative answer is not cached forever', before === false && renamed.registry.get('figure_render', agent) !== undefined,
    { before, after: renamed.names('s') })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`FIGURE VISIBILITY FAILED (${failures})`)
  process.exit(1)
}
console.log('figure visibility ok')
