/**
 * The optional companion-bundle service (T-20261201-T14).
 *
 *   node test/addons.test.mjs
 *
 * The settings buttons install one of the bundles shipped beside this plugin;
 * the browser sends a table key, never a path. This pins the whitelist, the
 * "directory must exist" checks and the list the page renders, plus the
 * packaging guard: an npm install only carries what package.json's `files`
 * lists, so the companion packages must stay in it.
 */
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ADDONS, createAddonService } from '../src/host/addons.js'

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

/** Rejection with a stable code. */
async function rejected(promise, code) {
  try {
    await promise
    return false
  } catch (error) {
    return error.code === code
  }
}

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-addons-'))
try {
  const packages = join(work, 'packages')
  await mkdir(join(packages, 'study-clock'), { recursive: true })
  await writeFile(join(packages, 'study-clock', 'package.json'), '{"name":"dsh-study-clock"}\n')

  const calls = []
  const manager = {
    async listBundles() {
      return [{ name: 'dsh-study-clock', version: '0.2.0', enabled: true }]
    },
    async installBundle(dir) {
      calls.push(dir)
      return { application: 'applied', name: 'dsh-study-clock' }
    },
  }
  const service = createAddonService({ packagesDir: packages, pluginManager: () => manager })

  ok('the table has both companion bundles', ADDONS.length === 2 && ADDONS.every(item => typeof item.key === 'string' && typeof item.package === 'string'), ADDONS)

  const rows = await service.list()
  const clock = rows.find(item => item.key === 'study-clock')
  const figure = rows.find(item => item.key === 'math-figure')
  ok('a shipped bundle is marked present', clock.present === true && typeof clock.dir === 'string', clock)
  ok('an installed bundle is marked installed and enabled', clock.installed === true && clock.enabled === true, clock)
  ok('a missing bundle is not present and not installed', figure.present === false && figure.installed === false, figure)

  const result = await service.install('study-clock')
  ok('install resolves the shipped directory and calls the manager', calls.length === 1 && calls[0] === join(packages, 'study-clock'), calls)
  ok('install returns the manager result', result.key === 'study-clock' && result.result.application === 'applied', result)

  ok('an unknown key is rejected', await rejected(service.install('something-else'), 'unknown-addon'))
  ok('a missing directory is rejected', await rejected(service.install('math-figure'), 'addon-missing'))
  await mkdir(join(packages, 'math-figure'), { recursive: true })
  ok('a directory without a manifest is rejected', await rejected(service.install('math-figure'), 'addon-missing'))

  const withoutManager = createAddonService({ packagesDir: packages, pluginManager: () => undefined })
  ok('a missing plugin manager is reported', await rejected(withoutManager.install('study-clock'), 'installer-unavailable'))
  const unreadable = await withoutManager.list()
  ok('a missing plugin manager leaves install state unknown', unreadable.every(item => item.installed === null), unreadable)

  const throwing = createAddonService({
    packagesDir: packages,
    pluginManager: () => ({ async listBundles() { throw new Error('offline') } }),
  })
  ok('a failing bundle list degrades to unknown', (await throwing.list()).every(item => item.installed === null))
} finally {
  await rm(work, { recursive: true, force: true })
}

// Packaging guard: the npm tarball is built from package.json's `files`, and an
// installed copy is the only place the add-on service can resolve `packages/`.
const root = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
ok('the published manifest ships packages/', Array.isArray(manifest.files) && manifest.files.includes('packages'), manifest.files)
for (const row of ADDONS) {
  const dir = join(root, 'packages', row.key)
  const shipped = existsSync(join(dir, 'package.json'))
  ok(`packages/${row.key} ships its manifest`, shipped)
  if (!shipped) continue
  const addon = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  ok(`packages/${row.key} is ${row.package}`, addon.name === row.package, addon.name)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`ADDONS FAILED (${failures})`)
  process.exit(1)
}
console.log('addons ok')
