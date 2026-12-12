/**
 * The right column's address space: the tab type id, the resource address a
 * chapter claims, the menu target family the side preview contributes to, and
 * the live action provider of each mounted preview.
 * @module dsh-pdf-workbench/client/shared/side-panel
 */

    /** The right column's tab type id: its body and its title register under this key. @type {string} */
    const SIDE_TAB_ID = 'dsh-pdf-workbench/pdf'

    /** The tab kind that type opens under; one chapter is one tab. @type {string} */
    const SIDE_TAB_KIND = 'pdfdesk-pdf'

    /** Every side-preview address starts here: `dsh-resource://pdfdesk/chapter/<book>/<code>`. @type {string} */
    const SIDE_ADDRESS = 'dsh-resource://pdfdesk/chapter/'

    /** A blank sheet's tab type id: no PDF is loaded for it. @type {string} */
    const SIDE_BLANK_TAB_ID = 'dsh-pdf-workbench/blank'

    /** A blank sheet's tab kind: its body registers under this key. @type {string} */
    const SIDE_BLANK_TAB_KIND = 'pdfdesk-blank'

    /** Every blank-preview address starts here: `dsh-resource://pdfdesk/blank/`. @type {string} */
    const SIDE_BLANK_ADDRESS = 'dsh-resource://pdfdesk/blank/'

    /** Whether this build has the right column and our tab type is registered in it. @type {boolean} */
    let sideTabsReady = false

    /** The menu target family the side preview contributes to. @type {string} */
    const SIDE_MENU_KIND = 'pdfdeskSide'

    /** Whether the shared context menu already holds our contribution. @type {boolean} */
    let sideMenuReady = false

    /**
     * The live action provider of each mounted side preview, by menu key:
     * `book:code` for the right column's preview, `<book>:<code>:pane:<index>`
     * for a split pane (the workspace names it, so two panes on one chapter
     * never overwrite each other). The menu contribution is registered once for
     * the whole kind and forwards here, so opening the menu needs no per-tab
     * wiring.
     * @type {Map<string, Function>}
     */
    const sideMenuProviders = new Map()

    /**
     * The provider a shared menu target belongs to. A split pane's target names
     * itself with `key`; a target without one is the right column's, resolved by
     * chapter. A key that is no longer mounted falls back to the chapter, which
     * is the right column's old behaviour.
     * @param {*} target - the target value the menu was opened with.
     * @returns {Function | null} the provider, or null when nothing is mounted.
     */
    function sideMenuProviderOf(target) {
      if (target === null || typeof target !== 'object') return null
      const key = typeof target.key === 'string' ? target.key : ''
      if (key !== '') {
        const keyed = sideMenuProviders.get(key)
        if (keyed !== undefined) return keyed
      }
      const fallback = sideMenuProviders.get(`${target.bookId}:${target.code}`)
      return fallback === undefined ? null : fallback
    }

    /**
     * The side preview's address for one chapter.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {string} the resource address the right column claims.
     */
    function sideAddress(bookId, code) {
      return `${SIDE_ADDRESS}${encodeURIComponent(bookId)}/${encodeURIComponent(code)}`
    }

    /**
     * Read a side-preview address back into the chapter it names.
     * @param {string} address - a tab's content id.
     * @returns {{ bookId: string, code: string } | null} the chapter, or null for an address this type does not own.
     */
    function sideTarget(address) {
      if (typeof address !== 'string' || !address.startsWith(SIDE_ADDRESS)) return null
      const rest = address.slice(SIDE_ADDRESS.length).split('?')[0].split('/')
      if (rest.length < 2 || rest[0] === '' || rest[1] === '') return null
      try {
        return { bookId: decodeURIComponent(rest[0]), code: decodeURIComponent(rest[1]) }
      } catch {
        return null
      }
    }

    /**
     * The side preview's address for one blank sheet.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} id - blank id.
     * @returns {string} the resource address.
     */
    function blankSideAddress(bookId, code, id) {
      return `${SIDE_BLANK_ADDRESS}${encodeURIComponent(bookId)}/${encodeURIComponent(code)}/${encodeURIComponent(id)}`
    }

    /**
     * Read a blank-preview address back.
     * @param {string} address - a tab's content id.
     * @returns {{ bookId: string, code: string, id: string } | null} the blank, or null.
     */
    function blankSideTarget(address) {
      if (typeof address !== 'string' || !address.startsWith(SIDE_BLANK_ADDRESS)) return null
      const rest = address.slice(SIDE_BLANK_ADDRESS.length).split('?')[0].split('/')
      if (rest.length < 3 || rest[0] === '' || rest[1] === '' || rest[2] === '') return null
      try {
        return {
          bookId: decodeURIComponent(rest[0]),
          code: decodeURIComponent(rest[1]),
          id: decodeURIComponent(rest[2]),
        }
      } catch {
        return null
      }
    }

    /**
     * Mark the tab type as registered. The flag lives here, so the registration
     * code in the entry has to go through this setter (imports are immutable).
     * @param {boolean} value - whether the right column holds our tab type.
     * @returns {void}
     */
    function setSideTabsReady(value) {
      sideTabsReady = value
    }

    /**
     * Mark the shared context menu as holding our contribution.
     * @param {boolean} value - whether the menu contribution was registered.
     * @returns {void}
     */
    function setSideMenuReady(value) {
      sideMenuReady = value
    }

export {
  SIDE_TAB_ID,
  SIDE_TAB_KIND,
  SIDE_ADDRESS,
  SIDE_BLANK_TAB_ID,
  SIDE_BLANK_TAB_KIND,
  SIDE_BLANK_ADDRESS,
  sideTabsReady,
  SIDE_MENU_KIND,
  sideMenuReady,
  sideMenuProviders,
  sideMenuProviderOf,
  sideAddress,
  sideTarget,
  blankSideAddress,
  blankSideTarget,
  setSideTabsReady,
  setSideMenuReady,
}
