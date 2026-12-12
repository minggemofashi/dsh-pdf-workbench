/**
 * The page's error boundary. React's boundaries need a class component; this
 * is the only one in the plugin. It keeps a render crash inside the panel
 * instead of blanking the whole workbench.
 * @module dsh-pdf-workbench/client/app/boundary
 */

import React from 'react'
import { CSS } from './theme.js'
import { KitButton } from '../shared/kit.js'
import { format } from '../shared/locale.js'
import { h } from '../shared/react.js'

    /**
     * The React class surface these methods use. The offline checker has no
     * `@types/react`, so the base class contributes no members; the two the
     * boundary touches are declared here.
     * @typedef {{
     *   props: { children?: import('react').ReactNode },
     *   setState: (state: { error: Error | null }) => void,
     * }} PageBoundarySurface
     */

    /**
     * Last-resort error panel: a render bug in this page must not blank the
     * whole workbench (a blank panel looks like broken data). React's error
     * boundaries need a class component; this is the only one in the plugin.
     */
    class PageBoundary extends React.Component {
      constructor(props) {
        super(props)
        /** @type {{ error: Error | null }} */
        const initial = { error: null }
        this.state = initial
        this.retry = this.retry.bind(this)
      }

      /**
       * @param {Error} error - what the render threw.
       * @returns {{ error: Error }} the fallback state.
       */
      static getDerivedStateFromError(error) {
        return { error }
      }

      /**
       * @param {Error} error - what the render threw.
       * @param {{ componentStack?: string }} info - React's component trace.
       * @returns {void}
       */
      componentDidCatch(error, info) {
        console.error('pdfdesk: page crashed', error, info)
      }

      /**
       * Let the user try the same page again after a transient failure.
       * @this {PageBoundary & PageBoundarySurface}
       * @returns {void}
       */
      retry() {
        this.setState({ error: null })
      }

      /**
       * @this {PageBoundary & PageBoundarySurface}
       * @returns {import('react').ReactElement} the page, or the fallback.
       */
      render() {
        const error = this.state.error
        if (error === null || error === undefined) return this.props.children
        // A thrown non-Error may carry no `message`; the fallback keeps the old
        // String(error) rendering for it.
        const detail = /** @type {{ message?: unknown }} */ (error)
        const message = detail.message !== undefined ? String(detail.message) : String(error)
        return h('div', { className: 'md-root' },
          h('style', null, CSS),
          h('div', { className: 'md-inner' },
            h('div', { className: 'md-state md-state-error', role: 'alert' },
              h('div', { className: 'md-empty-title' }, format('pageCrashed')),
              h('p', { className: 'md-state-detail' }, format('pageCrashHint')),
              h('pre', { className: 'md-state-detail' }, message),
              h('div', { className: 'md-state-actions' },
                h(KitButton, { type: 'button', className: 'md-btn', onClick: this.retry }, format('retry'))
              )
            )
          )
        )
      }
    }

export {
  PageBoundary,
}
