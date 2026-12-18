/**
 * General-chat data in migration backups (2026-12-18):
 *
 *   node test/general-backup.test.mjs
 *
 * `general/documents.json` + `general/sessions.json` + the active attachment
 * root travel with the migration package. The absolute attachment root setting
 * itself is not restored; archived files come back under the default root.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { collectBackup, createBackup, destinationOf, importBackup, readBackup } from '../src/host/backup.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}${detail === undefined ? '' : '  ' + JSON.stringify(detail)}`)
}
async function put(file, content = 'fixture') {
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(file, content)
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-general-backup-'))
try {
  const dataDir = join(root, 'pdfdesk')
  const dshHome = join(root, 'dsh')
  await mkdir(dataDir, { recursive: true })
  await mkdir(dshHome, { recursive: true })

  await put(join(dataDir, 'general', 'documents.json'), '{"version":1,"sessions":{"session-a":{"documents":[{"id":"d1"}]}}}')
  await put(join(dataDir, 'general', 'sessions.json'), '[{"id":"session-a"}]')
  await put(join(dataDir, 'general', 'attachments', 'session-a', 'questions.html'), '<html>questions</html>')
  await put(join(dataDir, 'general', 'attachments', 'session-a', '.pdfdesk-question-html.json'), '{"version":1}')

  const include = { sessions: false, workspace: false, libraryData: false, pluginState: true }
  const first = await collectBackup({ dataDir, dshHome, libraries: [], include, root: join(root, 'staging-1') })
  const staged = join(root, 'staging-1', 'plugin-state', 'general')
  ok('general documents are in the migration package', existsSync(join(staged, 'documents.json')))
  ok('the general session registry is in the migration package', existsSync(join(staged, 'sessions.json')))
  ok('general attachments are in the migration package', existsSync(join(staged, 'attachments', 'session-a', 'questions.html')))
  ok('the generated-HTML manifest is in the migration package', existsSync(join(staged, 'attachments', 'session-a', '.pdfdesk-question-html.json')))
  ok('the absolute attachment-root setting is deliberately not archived', !existsSync(join(staged, 'attachment-settings.json')))
  ok('collectBackup reports plugin state', first.included.pluginState === true)

  // The attachment root was moved: the active root is what must be archived.
  const customRoot = join(root, 'custom-attachments')
  await put(join(customRoot, 'session-b', 'upload.pdf'), 'custom-root-pdf')
  await put(join(dataDir, 'general', 'attachment-settings.json'), JSON.stringify({ version: 1, root: customRoot }))
  await collectBackup({ dataDir, dshHome, libraries: [], include, root: join(root, 'staging-2') })
  const moved = join(root, 'staging-2', 'plugin-state', 'general', 'attachments')
  ok('a moved attachment root is archived under the canonical folder', existsSync(join(moved, 'session-b', 'upload.pdf')))
  ok('the moved-root setting is not archived', !existsSync(join(root, 'staging-2', 'plugin-state', 'general', 'attachment-settings.json')))

  const made = await createBackup({
    dataDir, dshHome, libraries: [], include, outDir: join(root, 'packs'), pluginVersion: '0.0.0-test',
  })
  const read = await readBackup(made.outPath)
  ok('the archive carries general documents', read.entries.has('plugin-state/general/documents.json'))
  ok('the archive carries attachments', read.entries.has('plugin-state/general/attachments/session-b/upload.pdf'))

  const restoredDir = join(root, 'restored-pdfdesk')
  await mkdir(restoredDir, { recursive: true })
  await importBackup({ archivePath: made.outPath, dataDir: restoredDir, dshHome, libraryRoots: {}, strategy: 'merge' })
  ok('import restores general documents to the default data dir', existsSync(join(restoredDir, 'general', 'documents.json')))
  ok('import restores general sessions', existsSync(join(restoredDir, 'general', 'sessions.json')))
  ok('import restores moved-root files under general/attachments', existsSync(join(restoredDir, 'general', 'attachments', 'session-b', 'upload.pdf')))
  ok('import leaves the old machine absolute root behind', !existsSync(join(restoredDir, 'general', 'attachment-settings.json')))
  ok(
    'destinationOf maps general state back to dataDir',
    destinationOf('plugin-state/general/attachments/session-b/upload.pdf', { dataDir: restoredDir, dshHome, libraryRoots: {} })
      === join(restoredDir, 'general', 'attachments', 'session-b', 'upload.pdf'),
  )

  console.log(`\n${checks - failures}/${checks} checks passed`)
  if (failures > 0) process.exitCode = 1
} finally {
  await rm(root, { recursive: true, force: true })
}
