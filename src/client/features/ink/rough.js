/**
 * The lazy rough.js import: the sketchy pen engine loads once, off the critical
 * path, and hands itself to `marks.js` through its setter.
 * @module dsh-pdf-workbench/client/features/ink/rough
 */

import { setRoughLib } from './marks.js'

    const roughReady = import('/pdfdesk/vendor/rough/rough.mjs').then(module => {
      setRoughLib(module.default ?? module)
    }).catch(() => {})

export {
  roughReady,
}
