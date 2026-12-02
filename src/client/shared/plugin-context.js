/**
 * The client root context the plugin's `apply` receives.
 *
 * Components cannot reach `apply` directly, so the context is parked here once
 * and read through `ctx.get('<service>')` (never `ctx.<service>` — only declared
 * injects exist). `apply` hands it over with `setClientContext`.
 * @module dsh-pdf-workbench/client/shared/plugin-context
 */

    /** The client root context captured by `apply`, for late service lookups. */
    let clientContext = null

    /**
     * Park the client root context for the components that need a service.
     * @param {object} ctx - the client root context.
     * @returns {void}
     */
    function setClientContext(ctx) {
      clientContext = ctx
    }

export {
  clientContext,
  setClientContext,
}
