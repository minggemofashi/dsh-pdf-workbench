/**
 * Small, drawing-agnostic extension registration for optional companion bundles.
 *
 * The workbench owns the note page, so a companion that wants a button there
 * cannot render it itself. It registers action descriptors through the
 * `pdfdesk` Host service; the note renderer asks this registry for the current
 * list. The actions only carry an id and labels — the companion owns what the
 * press means. IDs use an `ext-` prefix so they can never collide with the
 * workbench's own bridge actions.
 *
 * @module dsh-pdf-workbench/extensions
 */

const EXTENSION_ID = /^[a-z][a-z0-9-]{1,40}$/u
const EXTENSION_ACTION = /^ext-[a-z0-9]+(?:-[a-z0-9]+)*$/u
const LABEL_LIMIT = 80

/** One trimmed, bounded label, or ''. */
function textOf(value) {
  return typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim().slice(0, LABEL_LIMIT) : ''
}

/**
 * Validate one action list and return only complete entries.
 * @param {unknown} list - candidate descriptors.
 * @param {boolean} withIcon - whether note actions accept an icon name.
 * @returns {object[]} cleaned descriptors.
 */
function actionsOf(list, withIcon) {
  const out = []
  for (const item of Array.isArray(list) ? list : []) {
    if (item === null || typeof item !== 'object') continue
    const action = typeof item.action === 'string' ? item.action.trim() : ''
    const label = textOf(item.label)
    if (!EXTENSION_ACTION.test(action) || label === '') continue
    const title = textOf(item.title) || label
    const descriptor = { action, label, title }
    if (withIcon) descriptor.icon = typeof item.icon === 'string' && /^[a-z][a-z0-9-]{0,30}$/u.test(item.icon) ? item.icon : 'logic'
    out.push(descriptor)
  }
  return out
}

/**
 * Build the in-memory registry. Registration returns its own disposer; a later
 * registration with the same id replaces the earlier one without disturbing
 * unrelated companions.
 *
 * `has(id)` is the liveness check for a companion whose registration happens
 * only while its bundle is enabled (`math-figure` registers in its `apply`): the
 * Host asks it before warming the exercise index for the new bank, so a
 * disabled add-on leaves no new data behind.
 * @returns {{ register: Function, has: Function, noteActions: Function, pageActions: Function }} the registry.
 */
export function createExtensionRegistry() {
  /** @type {Map<string, { id: string, noteActions: object[], pageActions: object[] }>} */
  const rows = new Map()

  function register(extension) {
    if (extension === null || typeof extension !== 'object') throw new Error('extension must be an object')
    const id = typeof extension.id === 'string' ? extension.id : ''
    if (!EXTENSION_ID.test(id)) throw new Error('extension id must be a short lowercase identifier')
    const row = {
      id,
      noteActions: actionsOf(extension.noteActions, true),
      pageActions: actionsOf(extension.pageActions, false),
    }
    rows.set(id, row)
    return () => {
      if (rows.get(id) === row) rows.delete(id)
    }
  }

  function flatten(key) {
    const seen = new Set()
    const out = []
    for (const row of rows.values()) {
      for (const action of row[key]) {
        if (seen.has(action.action)) continue
        seen.add(action.action)
        out.push(action)
      }
    }
    return out
  }

  /**
   * Whether a companion with this id is registered right now.
   * @param {unknown} id - extension id (`math-figure`).
   * @returns {boolean} true when a live registration carries the id.
   */
  function has(id) {
    return typeof id === 'string' && rows.has(id)
  }

  return {
    register,
    has,
    noteActions: () => flatten('noteActions'),
    pageActions: () => flatten('pageActions'),
  }
}
