/**
 * Creating a shelf from the books a reader has selected in the workbench.
 * @module dsh-pdf-workbench/client/features/shelf/selection
 */

    /**
     * Make a shelf out of the current selection. At the root the books simply
     * disappear from the main shelf (they are shelved now); inside another
     * shelf the new shelf is nested one level down and the selected books move
     * into it, so the parent stops listing them and the same gesture can nest
     * again. Other shelves that hold the same books are never touched.
     * @param {{ hidden?: string[], shelves?: object[] }} groups - stored groups.
     * @param {string | null} parent - the shelf the new one is made in, or null at the root.
     * @param {string} name - the new shelf's name.
     * @param {string[]} ids - the selected book ids.
     * @returns {{ groups: object, shelf: object, nested: boolean, moved: number }} the next groups and what happened.
     */
    function shelfCreateFromSelection(groups, parent, name, ids) {
      const current = groups === null || groups === undefined ? {} : groups
      const shelves = Array.isArray(current.shelves) ? current.shelves : []
      const picked = [...new Set(Array.isArray(ids) ? ids : [])]
      const nested = typeof parent === 'string' && parent !== '' && parent !== 'hidden'
      const shelf = {
        id: `g-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`,
        name,
        books: picked,
        ...(parent === null || parent === undefined || parent === '' ? {} : { parent }),
      }
      const next = nested
        ? shelves.map(item => (item.id === parent
          ? { ...item, books: (Array.isArray(item.books) ? item.books : []).filter(id => !picked.includes(id)) }
          : item))
        : shelves
      return {
        groups: { hidden: Array.isArray(current.hidden) ? current.hidden : [], shelves: [...next, shelf] },
        shelf,
        nested,
        moved: nested ? picked.length : 0,
      }
    }

export {
  shelfCreateFromSelection,
}
