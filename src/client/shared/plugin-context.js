/**
 * The client root context the plugin's `apply` receives.
 *
 * Components cannot reach `apply` directly, so the context is parked here once
 * and read through `ctx.get('<service>')` (never `ctx.<service>` — only declared
 * injects exist). `apply` hands it over with `setClientContext`.
 * @module dsh-pdf-workbench/client/shared/plugin-context
 */

    /**
     * The parts of the client root context this tree reads: a service lookup
     * and the event subscription `theme.js` uses.
     * @typedef {{ get: (name: string) => any, on: Function }} ClientContext
     */

    /**
     * The client root context captured by `apply`, for late service lookups.
     * @type {ClientContext | null}
     */
    let clientContext = null

    /**
     * Park the client root context for the components that need a service.
     * @param {ClientContext} ctx - the client root context.
     * @returns {void}
     */
    function setClientContext(ctx) {
      clientContext = ctx
    }

export {
  clientContext,
  setClientContext,
}
