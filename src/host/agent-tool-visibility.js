/**
 * Per-Agent visibility for the workbench's tools.
 *
 * DSH's `tools.register(tool)` takes only the definition; a registration is
 * visible to every Agent under that root. Tools whose availability depends on
 * the Agent therefore belong in an `AgentToolRegistry` included with
 * `ctx.tools.include()` and granted with `set(agent, names)`.
 *
 * The workbench already expresses its availability as `tool.applies(agentId)`.
 * This helper keeps those predicates authoritative, evaluates them whenever an
 * Agent or its state changes, and updates the official registry. A failed or
 * superseded check never grants a tool: predicates fail closed, and only the
 * newest check for one Agent may publish its set.
 *
 * @module dsh-pdf-workbench/agent-tool-visibility
 */

/**
 * A structurally compatible `AgentToolRegistry` as accepted by
 * `ctx.tools.include({ get, getAll })`. DSH resolves its own packages only for
 * plugins that declare them as dependencies; this linked bundle has none, so it
 * owns the same small registry implementation instead of importing a private
 * path. The behavior mirrors `@deepseek-ai/dsh-tools/pipeline@0.3.0-rc.4`:
 * unscoped reads list all registered definitions, while scoped reads only see
 * names explicitly granted to that exact Agent object.
 */
export class AgentGrantRegistry {
  constructor() {
    this.entries = new Map()
    this.grants = new WeakMap()
  }

  /** @param {{ name: string }} tool - a complete DSH ToolDefinition. @returns {() => void} disposer. */
  register(tool) {
    if (tool === null || typeof tool !== 'object' || typeof tool.name !== 'string' || tool.name === '') {
      throw new TypeError('an Agent tool needs a name')
    }
    if (this.entries.has(tool.name)) throw new Error(`duplicate tool ${tool.name}`)
    this.entries.set(tool.name, tool)
    return () => { this.entries.delete(tool.name) }
  }

  /** @param {string} name - tool name. @param {object} [scope] - the viewing Agent. */
  get(name, scope) {
    if (scope !== undefined && this.grants.get(scope)?.has(name) !== true) return undefined
    return this.entries.get(name)
  }

  /** @param {object} [scope] - the viewing Agent; omitted lists the registered definitions. */
  getAll(scope) {
    const all = [...this.entries.values()]
    if (scope === undefined) return all
    const granted = this.grants.get(scope)
    return granted === undefined ? [] : all.filter(tool => granted.has(tool.name))
  }

  /** @param {object} agent - exact live Agent used as scope key. @param {readonly string[]} names - registered names to grant. */
  set(agent, names) {
    const unknown = names.filter(name => !this.entries.has(name))
    if (unknown.length > 0) throw new Error(`cannot grant unregistered tool ${unknown.join(', ')}`)
    this.grants.set(agent, new Set(names))
  }
}

/**
 * @param {{
 *   ctx: object,
 *   agents: { list: () => object[], get: (id: string) => object | undefined },
 *   registry: { set: (agent: object, names: readonly string[]) => void },
 *   tools: ReadonlyArray<{ name: string, applies?: (sessionId: string) => boolean | Promise<boolean> }>,
 * }} deps - the official per-Agent registry and the tools it owns.
 * @returns {{ refresh: (agent: object) => Promise<void>, refreshAll: () => Promise<void> }} visibility controls.
 */
export function createAgentToolVisibility({ ctx, agents, registry, tools }) {
  const versions = new WeakMap()
  let active = true

  const report = (tool, agent, error) => {
    try {
      ctx.logger?.warn?.('pdfdesk: cannot update %s for %s: %s', tool.name, String(agent?.id ?? ''), String(error))
    } catch {
      // Diagnostics must never disturb a model step.
    }
  }

  /**
   * Re-evaluate one Agent. Reading state is asynchronous, while registry.set()
   * is synchronous; compare the version across every await so an older check
   * cannot overwrite a newer grant or reveal a tool after unload.
   * @param {object} agent - exact live Agent, used as the scope key.
   * @returns {Promise<void>} settles after this check has published or yielded.
   */
  async function refresh(agent) {
    if (!active || agent === null || agent === undefined || typeof agent !== 'object') return
    const version = (versions.get(agent) ?? 0) + 1
    versions.set(agent, version)
    const names = []
    for (const tool of tools) {
      let applies = false
      try {
        applies = typeof tool.applies === 'function' && (await tool.applies(agent.id)) === true
      } catch (error) {
        report(tool, agent, error)
      }
      if (!active || versions.get(agent) !== version) return
      if (applies) names.push(tool.name)
    }
    try {
      registry.set(agent, names)
    } catch (error) {
      report({ name: 'tools' }, agent, error)
    }
  }

  /**
   * Re-evaluate every live Agent. Most predicates are cached or cheap; this is
   * used after an external state write (general-session registration/trash or
   * note-task transitions) so the next model step sees the new grant.
   * @returns {Promise<void>} settles after all checks.
   */
  function refreshAll() {
    if (!active) return Promise.resolve()
    try {
      return Promise.all(agents.list().map(agent => refresh(agent))).then(() => undefined)
    } catch (error) {
      try { ctx.logger?.warn?.('pdfdesk: cannot list Agents for tool visibility: %s', String(error)) } catch {}
      return Promise.resolve()
    }
  }

  function forget(agent) {
    if (agent === null || agent === undefined || typeof agent !== 'object') return
    versions.set(agent, (versions.get(agent) ?? 0) + 1)
  }

  ctx.effect(() => () => { active = false }, 'pdfdesk: agent-tool visibility lifetime')
  ctx.on('agent/created', async ({ agent }) => { await refresh(agent) })
  ctx.on('agent/disposed', ({ agent }) => { forget(agent) })
  ctx.on('session/event', session => {
    if (!active) return
    try {
      const agent = agents.get(session?.id)
      if (agent !== undefined) void refresh(agent)
    } catch (error) {
      try { ctx.logger?.warn?.('pdfdesk: cannot refresh tool visibility: %s', String(error)) } catch {}
    }
  })

  return { refresh, refreshAll }
}
