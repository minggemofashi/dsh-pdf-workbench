/**
 * The host primitive bridge.
 *
 * DSH builds a subset of its own UI (button, input, modal, select…) into
 * `/pdfdesk/vendor/host-ui.cjs`. Loading it with this instance's `require`
 * keeps React and React DOM on the host's copies, never a duplicate; until it
 * arrives (or when it is missing) every kit component falls back to its plain
 * markup. The stylesheet is injected once, alongside the code.
 * @module dsh-pdf-workbench/client/shared/host-ui
 */
import React from 'react'

import { useEffect, useState } from './react.js'

    // Official host primitives are build-time source in DSH. The build script
    // compiles the subset we use into one CJS file; load it with this instance's
    // require so React and React DOM are the host's copies, never a duplicate.
    let hostUi = null
    let hostUiPromise = null
    const hostUiWaiters = new Set()

    /**
     * Look up one host primitive by name.
     *
     * The value is a component function, a memo/forwardRef component object
     * (it carries `$$typeof`) or absent; absent means the caller keeps its
     * plain-markup fallback.
     * @param {string} name - the primitive's export name in the host-ui bundle.
     * @returns {any} the component, or null while the bundle is missing.
     */
    function hostComponent(name) {
      if (hostUi === null) return null
      const value = hostUi[name]
      if (typeof value === 'function') return value
      if (value !== null && value !== undefined && typeof value === 'object' && value.$$typeof) return value
      return null
    }

    /**
     * Wake every component waiting for the host primitives.
     * @returns {void}
     */
    function notifyHostUi() {
      for (const waiter of hostUiWaiters) {
        try { waiter() } catch { /* a stale component */ }
      }
    }

    /**
     * Load the host-primitives bundle and its stylesheet, once per page.
     * @returns {Promise<any>} the loaded primitives, or null when unavailable.
     */
    async function loadHostUi() {
      if (hostUi !== null) return hostUi
      if (hostUiPromise !== null) return await hostUiPromise
      hostUiPromise = (async () => {
        try {
          const [codeResponse, cssResponse] = await Promise.all([
            window.fetch('/pdfdesk/vendor/host-ui.cjs', { credentials: 'same-origin' }),
            window.fetch('/pdfdesk/vendor/host-ui.css', { credentials: 'same-origin' }),
          ])
          if (!codeResponse.ok) return null
          const code = await codeResponse.text()
          const module = { exports: {} }
          // esbuild emitted a CJS bundle. React and React DOM stay external and
          // resolve through the host module table.
          const execute = new Function('require', 'module', 'exports', 'process', code)
          execute(require, module, module.exports, { env: {} })
          if (cssResponse.ok) {
            const css = await cssResponse.text()
            if (css !== '') {
              const style = document.createElement('style')
              style.id = 'pdfdesk-host-ui'
              style.textContent = css
              document.head.appendChild(style)
            }
          }
          hostUi = module.exports
          notifyHostUi()
          return hostUi
        } catch {
          hostUi = null
          return null
        }
      })()
      return await hostUiPromise
    }

    /**
     * Subscribe a component to the host-primitives load.
     * @returns {object | null} the loaded primitives, or null while falling back.
     */
    function useHostUi() {
      const [, setTick] = React.useState(0)
      React.useEffect(() => {
        let alive = true
        const bump = () => {
          if (alive) setTick(value => value + 1)
        }
        hostUiWaiters.add(bump)
        void loadHostUi().then(bump)
        return () => {
          alive = false
          hostUiWaiters.delete(bump)
        }
      }, [])
      return hostUi
    }

export { hostComponent, notifyHostUi, loadHostUi, useHostUi }
