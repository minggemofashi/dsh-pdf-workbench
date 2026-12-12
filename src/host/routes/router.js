/**
 * The route table.
 *
 * One entry per `/pdfdesk/*` path: `{ path, handler }`. A handler answers the
 * request completely and returns; it never falls through to another route.
 *
 * Method guards stay inside the handler for now, so a moved route behaves
 * exactly like it did inside the old `if (path === …)` chain — a pure move.
 * Hoisting `method` into the entry is Phase 4 work, guarded by the route
 * snapshot and the end-to-end tests.
 *
 * @module dsh-pdf-workbench/routes/router
 */

/**
 * @typedef {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse, url: URL) => Promise<void> | void} RouteHandler
 * @typedef {{ path: string, handler: RouteHandler }} RouteEntry
 * @typedef {{ path: string, handler: Function }} RouteInput
 */

/**
 * Build an empty table.
 *
 * `add` and `addPrefix` take {@link RouteInput}: the 31 `create<Domain>Routes`
 * factories declare their rows as `{ path: string, handler: Function }`, and the
 * runtime already rejects anything that is not a function. Only the inputs are
 * widened — `match`/`matchPrefix` still return {@link RouteHandler}, so the two
 * dispatch calls in `routes.js` stay type-checked.
 * @returns {{ add: (routes: RouteInput[]) => void, addPrefix: (prefix: string, handler: Function) => void, match: (path: string) => RouteHandler | undefined, matchPrefix: (path: string) => RouteHandler | undefined, paths: () => string[], prefixPaths: () => string[], readonly size: number }} the table.
 */
export function createRouteTable() {
  const table = new Map()
  const prefixes = []
  return {
    /**
     * Register one group of routes.
     * @param {RouteInput[]} routes - the group.
     * @returns {void}
     */
    add(routes) {
      for (const route of routes) {
        if (route === null || typeof route !== 'object' || typeof route.path !== 'string' || typeof route.handler !== 'function') {
          throw new TypeError(`bad route entry: ${JSON.stringify(route)}`)
        }
        if (table.has(route.path)) throw new Error(`duplicate route: ${route.path}`)
        table.set(route.path, route.handler)
      }
    },
    /**
     * Register one prefix route (the vendor files are the only one so far).
     * @param {string} prefix - the path prefix this handler owns.
     * @param {Function} handler - the handler; validated as a function here and
     *   called as a {@link RouteHandler} by `matchPrefix`.
     * @returns {void}
     */
    addPrefix(prefix, handler) {
      if (typeof prefix !== 'string' || !prefix.endsWith('/')) throw new TypeError(`a prefix must end with "/": ${prefix}`)
      if (typeof handler !== 'function') throw new TypeError(`no handler for prefix ${prefix}`)
      if (prefixes.some(entry => entry.prefix === prefix)) throw new Error(`duplicate prefix: ${prefix}`)
      prefixes.push({ prefix, handler })
    },
    /**
     * The handler for one path.
     * @param {string} path - request pathname.
     * @returns {RouteHandler | undefined} the handler.
     */
    match(path) {
      return table.get(path)
    },
    /**
     * The handler owning one path by prefix.
     * @param {string} path - request pathname.
     * @returns {RouteHandler | undefined} the handler.
     */
    matchPrefix(path) {
      for (const entry of prefixes) {
        if (path.startsWith(entry.prefix)) return entry.handler
      }
      return undefined
    },
    /** Every registered path, in registration order. */
    paths() {
      return [...table.keys()]
    },
    /** Every registered prefix. */
    prefixPaths() {
      return prefixes.map(entry => entry.prefix)
    },
    /** How many paths are registered. */
    get size() {
      return table.size
    },
  }
}
