/**
 * Path equality for the workspace picker and the session target.
 *
 * The catalog, the Host's workspace registry and the user's typed path can spell
 * the same folder with different separators, case or a trailing slash; comparing
 * the raw strings is what let an existing workspace be offered as "new" again.
 * @module dsh-pdf-workbench/client/shared/paths
 */

    /**
     * Whether two paths name the same folder, independently of `\`/`/`, case and
     * a trailing separator. Empty paths never match anything.
     * @param {unknown} first - one path.
     * @param {unknown} second - the other path.
     * @returns {boolean} true when they are the same folder.
     */
    function samePath(first, second) {
      const clean = value => String(value ?? '').trim().replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase()
      const left = clean(first)
      return left !== '' && left === clean(second)
    }

export {
  samePath,
}
