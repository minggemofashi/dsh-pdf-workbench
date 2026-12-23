/**
 * Read a Workspace's main directory across DSH workspace models.
 *
 * DSH 0.4 moved the directory out of the Workspace record and into the
 * workspace's default environment: `Workspace.path` is gone, and the same
 * value comes from `workspaceRegistry.environments.mainDirectory`. Older
 * releases still expose `Workspace.path`, which the plugin's `engines.dsh`
 * range continues to accept.
 * @module dsh-pdf-workbench/workspace-directory
 */

/**
 * Read one Workspace's main directory.
 * @param {object | undefined} registry - `ctx.get('workspaceRegistry')`.
 * @param {object | null | undefined} workspace - a Workspace or a client WorkspaceView.
 * @returns {string} the directory, or '' when neither shape exposes one.
 */
export function workspaceDirectory(registry, workspace) {
  if (workspace === null || workspace === undefined || typeof workspace !== 'object') return ''
  const environmentId = workspace.defaultEnvironmentId
  if (typeof environmentId === 'string' && environmentId !== ''
    && registry !== undefined && registry !== null
    && registry.environments !== undefined && registry.environments !== null
    && typeof registry.environments.mainDirectory === 'function') {
    try {
      const directory = registry.environments.mainDirectory(environmentId)
      if (typeof directory === 'string' && directory !== '') return directory
    } catch {
      // A stale Workspace can name an environment that no longer exists; fall back to the older shape.
    }
  }
  return typeof workspace.path === 'string' ? workspace.path : ''
}
