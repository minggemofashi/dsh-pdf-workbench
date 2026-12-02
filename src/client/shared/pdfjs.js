/**
 * The vendored pdf.js build, loaded once per page.
 *
 * The Host serves `/pdfdesk/vendor/pdf.min.mjs` (and the worker, CMaps and wasm)
 * from the same origin, so this is a plain dynamic `import()` of a URL, not a
 * bundler dependency: the reader and the cover renderer share the one module
 * instance and one worker configuration.
 * @module dsh-pdf-workbench/client/shared/pdfjs
 */

    /** The reader's pdf.js module; imported on first use and kept for the session. */
    let pdfjsModule = null

    /**
     * Import the vendored pdf.js build and point its worker at the Host route.
     * The page serves it under the same origin, so no bundler or module table is
     * involved; a failure clears the cache so Retry can try again.
     * @returns {Promise<object>} the pdf.js namespace.
     */
    function loadPdfjs() {
      if (pdfjsModule === null) {
        const base = typeof document === 'undefined' ? window.location.href : document.baseURI
        const url = new URL('pdfdesk/vendor/pdf.min.mjs', base).href
        const worker = new URL('pdfdesk/vendor/pdf.worker.min.mjs', base).href
        pdfjsModule = import(url).then(module => {
          const lib = module.GlobalWorkerOptions === undefined ? (module.default ?? module) : module
          lib.GlobalWorkerOptions.workerSrc = worker
          return lib
        }).catch(error => {
          pdfjsModule = null
          throw error
        })
      }
      return pdfjsModule
    }

    /** pdf.js optional assets (CMaps for CJK fonts, wasm for JBIG2/JPEG2000). */
    let pdfAssets = null

    /**
     * Absolute URLs of the reader's PDF asset folders, built once per page.
     * @returns {{ cMapUrl: string, wasmUrl: string }} trailing-slash URLs.
     */
    function pdfAssetUrls() {
      if (pdfAssets === null) {
        pdfAssets = {
          cMapUrl: new URL('pdfdesk/vendor/cmaps/', document.baseURI).href,
          wasmUrl: new URL('pdfdesk/vendor/wasm/', document.baseURI).href,
        }
      }
      return pdfAssets
    }

export {
  loadPdfjs,
  pdfAssetUrls,
}
