/**
 * Workspace directory compatibility across DSH workspace models.
 *
 *   node test/workspace-directory.test.mjs
 *
 * DSH 0.4 removed `Workspace.path` and moved the directory into the default
 * environment. Older releases still expose the flat `path`; the plugin's
 * `engines.dsh` range accepts both, so both shapes must resolve.
 */
import { workspaceDirectory } from '../src/host/workspace-directory.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const newRegistry = {
  environments: {
    mainDirectory: id => id === 'env-1' ? 'D:\\数学书库' : undefined,
  },
}
const newWorkspace = { id: 'ws-1', defaultEnvironmentId: 'env-1' }
ok('DSH 0.4 reads the default environment main directory',
  workspaceDirectory(newRegistry, newWorkspace) === 'D:\\数学书库')
ok('DSH 0.4 does not need the removed flat path',
  newWorkspace.path === undefined)

const oldWorkspace = { id: 'ws-2', path: 'E:\\旧书库' }
ok('older DSH still reads Workspace.path', workspaceDirectory(undefined, oldWorkspace) === 'E:\\旧书库')
ok('an environment without the new API falls back to path',
  workspaceDirectory({ environments: {} }, oldWorkspace) === 'E:\\旧书库')
ok('a missing environment falls back instead of throwing',
  workspaceDirectory(newRegistry, { id: 'ws-3', defaultEnvironmentId: 'gone', path: 'F:\\回退' }) === 'F:\\回退')
ok('a workspace without either shape reads as empty', workspaceDirectory(newRegistry, { id: 'ws-4' }) === '')
ok('a missing workspace reads as empty', workspaceDirectory(newRegistry, undefined) === '')

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`WORKSPACE DIRECTORY FAILED (${failures})`)
  process.exit(1)
}
console.log('workspace directory ok')
