/**
 * The optional companion bundles this plugin can install for the user.
 *
 * The settings page offers one button per add-on; the browser never passes a
 * path or an npm spec — it passes this table's `key`, and the Host resolves the
 * directory that ships beside this plugin (`packages/<key>`). That keeps the
 * route from becoming a general-purpose installer, which only the DSH Plugin
 * Manager may be.
 *
 * @module dsh-pdf-workbench/addons
 */
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Every add-on the workbench knows how to install, in settings order.
 * @type {ReadonlyArray<{ key: string, package: string }>}
 */
export const ADDONS = Object.freeze([
  Object.freeze({ key: 'study-clock', package: 'dsh-study-clock' }),
  Object.freeze({ key: 'math-figure', package: 'dsh-math-figure' }),
])

/**
 * One failure the route can map to a status and a code.
 * @param {string} code - stable machine code.
 * @param {string} message - text shown to the user.
 * @returns {Error & { code: string }} the error with a `code`.
 */
function addonError(code, message) {
  const error = /** @type {Error & { code: string }} */ (new Error(message))
  error.code = code
  return error
}

/**
 * Whether a path is a directory (a broken link counts as missing).
 * @param {string} path - candidate.
 * @returns {boolean} true for an existing directory.
 */
function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * The bundle rows from the Plugin Manager, or null when it is unavailable.
 * @param {() => object | undefined} pluginManager - lazy service getter.
 * @returns {Promise<object[] | null>} the bundles.
 */
async function readBundles(pluginManager) {
  const manager = pluginManager()
  if (manager === undefined || manager === null || typeof manager.listBundles !== 'function') return null
  try {
    const rows = await manager.listBundles()
    return Array.isArray(rows) ? rows.filter(row => row !== null && typeof row === 'object') : null
  } catch {
    return null
  }
}

/**
 * Build the route-facing add-on service.
 * @param {{ packagesDir: string, pluginManager: () => object | undefined }} input
 *   where the companion packages live, and a lazy getter for the manager service
 *   (services may finish loading after this plugin's `apply`).
 * @returns {{ list: () => Promise<object[]>, install: (key: string) => Promise<object> }} the service.
 */
export function createAddonService({ packagesDir, pluginManager }) {
  /**
   * Every known add-on with its directory, presence and install state.
   * @returns {Promise<object[]>} rows for the settings page.
   */
  async function list() {
    const bundles = await readBundles(pluginManager)
    return ADDONS.map(row => {
      const dir = join(packagesDir, row.key)
      const match = bundles === null ? null : bundles.find(item => item.name === row.package) ?? null
      return {
        key: row.key,
        package: row.package,
        dir,
        present: isDirectory(dir),
        installed: bundles === null ? null : match !== null,
        enabled: match === null ? null : match.enabled !== false,
      }
    })
  }

  /**
   * Install one whitelisted add-on from the directory shipped beside this plugin.
   * @param {string} key - `ADDONS` key.
   * @returns {Promise<{ key: string, dir: string, result: object }>} the install result.
   */
  async function install(key) {
    const row = ADDONS.find(item => item.key === key)
    if (row === undefined) throw addonError('unknown-addon', `未知的附属功能：${String(key)}`)
    const manager = pluginManager()
    if (manager === undefined || manager === null || typeof manager.installBundle !== 'function') {
      throw addonError('installer-unavailable', '插件管理器不可用，无法自动安装；请到「插件」页手动安装本地目录')
    }
    const dir = join(packagesDir, row.key)
    if (!isDirectory(dir)) throw addonError('addon-missing', `没有找到附属功能目录：${dir}`)
    if (existsSync(join(dir, 'package.json')) === false) {
      throw addonError('addon-missing', `附属功能目录里没有 package.json：${dir}`)
    }
    const result = await manager.installBundle(dir)
    return { key: row.key, dir, result: result !== null && typeof result === 'object' ? result : {} }
  }

  return { list, install }
}
