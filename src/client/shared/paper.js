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

    // Paper inversion is display-only state. Ink components read it from this
    // context, so every mark (reader, bilingual column, right preview) resolves
    // the same mono ink without threading a prop through every layer. The
    // repository's static test harnesses run the factory with a tiny React
    // stand-in that has no createContext, so the context is created only when
    // the host really provides one; those harnesses then simply render the
    // non-inverted tree.
    const PaperInvertContext = typeof React.createContext === 'function'
      ? React.createContext(false)
      : null

    function usePaperInvert() {
      return PaperInvertContext !== null && typeof React.useContext === 'function'
        ? React.useContext(PaperInvertContext)
        : false
    }

    function PaperInvertProvider(props) {
      if (PaperInvertContext === null) return h(React.Fragment, null, props.children)
      return h(PaperInvertContext.Provider, { value: props.value }, props.children)
    }

export {
  PaperInvertContext,
  usePaperInvert,
  PaperInvertProvider,
}
