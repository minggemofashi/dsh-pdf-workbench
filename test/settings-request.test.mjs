/**
 * The pomodoro capsule's settings bridge (2.7).
 *
 *   node test/settings-request.test.mjs
 *
 * The capsule is a separate bundle. On a conversation page the PDF workbench is
 * unmounted, so the request has to be queued until the page registers its
 * handler; on the workbench page it must be delivered immediately. The bridge
 * must also survive a workbench unmount without keeping a stale handler.
 */
import { requestDeskSettings, resetSettingsRequest, setSettingsHandler } from '../src/client/app/settings-request.js'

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

resetSettingsRequest()
let received = ''
ok('no handler: the request is queued', requestDeskSettings('clock') === false)
setSettingsHandler(tab => { received = tab })
ok('mounting consumes the queued tab', received === 'clock', received)

received = ''
ok('a mounted workbench gets the request immediately', requestDeskSettings('reading') === true)
ok('the requested tab is forwarded', received === 'reading', received)

received = ''
setSettingsHandler(null)
ok('after unmount the request is queued again', requestDeskSettings('clock') === false && received === '')
setSettingsHandler(tab => { received = tab })
ok('remount consumes the new request', received === 'clock', received)

setSettingsHandler(null)
resetSettingsRequest()

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SETTINGS REQUEST FAILED (${failures})`)
  process.exit(1)
}
console.log('settings request ok')
