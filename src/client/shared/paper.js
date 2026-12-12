/**
 * Paper inversion as display-only state.
 *
 * The workbench sets the mode; every ink layer (the reader, the bilingual
 * column, the right preview) reads the same context to resolve one mono ink
 * instead of threading a prop through every component. The repository's static
 * harnesses run the plugin with a tiny React stand-in that has no
 * `createContext`, so the context is created only when the host provides one;
 * those harnesses then render the non-inverted tree.
 * @module dsh-pdf-workbench/client/shared/paper
 */

import React from 'react'
import { h } from './react.js'

    /**
     * Display-only paper inversion: every ink layer reads this context, so one
     * mono ink wins without threading a prop through every component. It is null
     * when the host has no `createContext` (the static test harnesses' tiny React
     * stand-in), and those harnesses then render the non-inverted tree. Typed
     * `any` because React has no declarations in this repository, so
     * `React.createContext` and the context value both resolve to `any`.
     * @type {any}
     */
    const PaperInvertContext = typeof React.createContext === 'function'
      ? React.createContext(false)
      : null

    /**
     * Whether ink currently renders as inverted paper.
     * @returns {boolean} the shared mode, false when the host has no context.
     */
    function usePaperInvert() {
      return PaperInvertContext !== null && typeof React.useContext === 'function'
        ? React.useContext(PaperInvertContext)
        : false
    }

    /**
     * Publish the inversion mode to every ink layer below.
     * @param {{ value?: boolean, children?: any }} props - the mode and subtree.
     * @returns {any} the provider element, or a fragment without a host context.
     */
    function PaperInvertProvider(props) {
      if (PaperInvertContext === null) return h(React.Fragment, null, props.children)
      return h(PaperInvertContext.Provider, { value: props.value }, props.children)
    }

export {
  PaperInvertContext,
  usePaperInvert,
  PaperInvertProvider,
}
