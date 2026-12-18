/**
 * Per-Agent tool visibility over the official AgentToolRegistry contract.
 *
 *   node test/agent-tool-visibility.test.mjs
 */
import { AgentGrantRegistry, createAgentToolVisibility } from '../src/host/agent-tool-visibility.js'

/** Observe grant writes while exercising the production scoped registry. */
class ObservedRegistry extends AgentGrantRegistry {
  constructor() {
    super()
    this.setCalls = []
  }

  set(agent, names) {
    super.set(agent, names)
    this.setCalls.push({ agent, names: [...names] })
  }
}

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

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

function harness(tools) {
  const registry = new ObservedRegistry()
  for (const tool of tools) registry.register(tool)
  const live = new Map()
  const listeners = new Map()
  const cleanups = []
  const warnings = []
  const ctx = {
    logger: { warn(...args) { warnings.push(args.join(' ')) } },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') cleanups.push(dispose)
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, [])
      listeners.get(event).push(fn)
      return () => {}
    },
  }
  const agents = {
    list: () => [...live.values()],
    get: id => live.get(id),
  }
  const visibility = createAgentToolVisibility({ ctx, agents, registry, tools })
  const add = id => {
    const agent = { id }
    live.set(id, agent)
    return agent
  }
  const emit = async (event, payload) => {
    for (const fn of listeners.get(event) ?? []) await fn(payload)
  }
  return { registry, live, add, emit, visibility, warnings, cleanups }
}

/* -------------------------------------------------- roles stay separated -- */
{
  const generalIds = new Set(['general'])
  const pdfIds = new Set(['reader'])
  const general = { name: 'general_library_read', applies: async id => generalIds.has(id) }
  const pdf = { name: 'pdf_text', applies: async id => pdfIds.has(id) }
  const h = harness([pdf, general])
  const standard = h.add('standard')
  const reader = h.add('reader')
  const generalAgent = h.add('general')
  await h.visibility.refreshAll()

  ok('the registry owns tools without granting them unscoped', h.registry.getAll().map(t => t.name).join(',') === 'pdf_text,general_library_read')
  ok('a standard/coding Agent receives neither role-specific tool', h.registry.getAll(standard).length === 0)
  ok('a chapter reader receives only the PDF tool', h.registry.getAll(reader).map(t => t.name).join(',') === 'pdf_text')
  ok('a general conversation receives only the general tool', h.registry.getAll(generalAgent).map(t => t.name).join(',') === 'general_library_read')

  const late = h.add('late-general')
  generalIds.add('late-general')
  await h.emit('agent/created', { agent: late })
  ok('agent/created is awaited and grants before the first step', h.registry.getAll(late).map(t => t.name).join(',') === 'general_library_read')

  generalIds.delete('late-general')
  await h.emit('session/event', { id: 'late-general' })
  await tick()
  ok('a Session event re-evaluates and removes the revoked grant', h.registry.getAll(late).length === 0)

  pdfIds.add('late-general')
  await h.visibility.refreshAll()
  ok('an explicit refresh publishes a newly allowed role', h.registry.getAll(late).map(t => t.name).join(',') === 'pdf_text')
}

/* --------------------------------------------------------- fail closed -- */
{
  const broken = { name: 'broken', applies: async () => { throw new Error('state unavailable') } }
  const allowed = { name: 'allowed', applies: async () => true }
  const noPredicate = { name: 'no_predicate' }
  const h = harness([broken, allowed, noPredicate])
  const agent = h.add('one')
  await h.visibility.refresh(agent)
  ok('a throwing predicate hides only that tool instead of failing the step',
    h.registry.getAll(agent).map(t => t.name).join(',') === 'allowed', h.registry.getAll(agent).map(t => t.name))
  ok('the failed check is logged once per attempt', h.warnings.some(line => line.includes('broken') && line.includes('state unavailable')), h.warnings)
  ok('a tool without a predicate is never granted', h.registry.get('no_predicate', agent) === undefined)
}

/* ------------------------------------------------------- latest wins race -- */
{
  const gates = new Map()
  const switching = {
    name: 'note_cards_put',
    applies: async id => {
      const gate = gates.get(id)
      if (gate === undefined) return false
      await gate.promise
      return gate.allowed
    },
  }
  const h = harness([switching])
  const agent = h.add('note')
  const first = deferred()
  gates.set('note', { promise: first.promise, allowed: true })
  const older = h.visibility.refresh(agent)
  gates.set('note', { promise: Promise.resolve(), allowed: false })
  await h.visibility.refresh(agent)
  const afterNewer = h.registry.getAll(agent).length
  first.resolve()
  await older
  ok('an older allow result cannot overwrite the newer deny', afterNewer === 0 && h.registry.getAll(agent).length === 0, h.registry.getAll(agent).map(t => t.name))
}

/* ----------------------------------------------------- disposal/unload -- */
{
  const gate = deferred()
  const slow = { name: 'general_attachment_read', applies: async () => { await gate.promise; return true } }
  const h = harness([slow])
  const agent = h.add('doomed')
  const pending = h.visibility.refresh(agent)
  await h.emit('agent/disposed', { agent })
  gate.resolve()
  await pending
  ok('an in-flight check cannot grant a disposed Agent', h.registry.getAll(agent).length === 0 && h.registry.setCalls.length === 0, h.registry.setCalls)

  const open = deferred()
  const late = { name: 'figure_render', applies: async () => { await open.promise; return true } }
  const u = harness([late])
  const live = u.add('live')
  const inflight = u.visibility.refresh(live)
  for (const dispose of u.cleanups) dispose()
  open.resolve()
  await inflight
  ok('an in-flight check cannot publish after plugin unload', u.registry.getAll(live).length === 0 && u.registry.setCalls.length === 0, u.registry.setCalls)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`AGENT TOOL VISIBILITY FAILED (${failures})`)
  process.exit(1)
}
console.log('agent tool visibility ok')
