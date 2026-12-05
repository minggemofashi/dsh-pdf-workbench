/**
 * The split role as a system-prompt section.
 *
 * The role card ships inside this package (`tools/split-role.md`), so every
 * machine that installs the plugin gets the same identity. A session started in
 * a library folder — which is what the split button creates — receives the card
 * as a system section, so the composer prompt can stay one line.
 *
 * The library list is re-read at most once every few seconds: libraries are
 * added and removed while the Host runs, and a stale list would silently stop
 * injecting the role.
 * @module dsh-pdf-workbench/split-role
 */
import { readFileSync } from 'node:fs'
import { join, sep } from 'node:path'

/** How long the role text and library list stay cached, in milliseconds. */
const CACHE_MS = 5000

/** One path segment or a whole path, normalized for comparison. */
function normalize(path) {
  return String(path === undefined || path === null ? '' : path).replace(/[\\/]+/gu, sep).replace(/[\\/]+$/u, '').toLowerCase()
}

/**
 * Build the section text provider.
 * @param {{ toolsDir: string, librariesPath: string }} paths - where the card and the library list live.
 * @returns {(context: { session?: { header?: { cwd?: string } } }) => string} the provider.
 */
export function createSplitRoleSection(paths) {
  let text = ''
  let roots = []
  let loadedAt = 0
  const load = () => {
    const now = Date.now()
    if (now - loadedAt < CACHE_MS) return
    loadedAt = now
    try {
      text = readFileSync(join(paths.toolsDir, 'split-role.md'), 'utf8')
    } catch {
      text = ''
    }
    try {
      const parsed = JSON.parse(readFileSync(paths.librariesPath, 'utf8').replace(/^\uFEFF/u, ''))
      const items = parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.items) ? parsed.items : []
      roots = items
        .map(item => normalize(item === null || typeof item !== 'object' ? '' : item.libraryDir))
        .filter(root => root !== '')
    } catch {
      roots = []
    }
  }
  return context => {
    const cwd = context !== null && context !== undefined && context.session !== null && context.session !== undefined
      ? context.session.header.cwd
      : undefined
    if (typeof cwd !== 'string' || cwd === '') return ''
    load()
    if (text === '') return ''
    const here = normalize(cwd)
    const inside = roots.some(root => here === root || here.startsWith(`${root}${sep}`))
    return inside ? text : ''
  }
}
