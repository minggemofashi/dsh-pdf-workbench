/**
 * Packing must follow a symlinked library folder instead of recreating the link.
 *
 *   node test/symlink-pack.test.mjs
 *
 * Windows refuses `symlink()` without SeCreateSymbolicLinkPrivilege, and
 * `fs.cp` defaults to *preserving* links. A library whose `分片/` is a
 * directory symlink therefore failed to pack with
 *   EPERM: operation not permitted, symlink 'D:\…' -> '…\pdf-pack-…\分片'
 * even though the caller can read every PDF. `copyIfExists` now passes
 * `dereference: true`, so the real files go into the package.
 *
 * The normal-folder case always runs; the symlinked case runs wherever the
 * machine allows creating a directory symlink (a normal Windows profile or CI)
 * and is skipped in this development sandbox.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { exportPdfPack } from '../src/host/library-export.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

/** A temp library with the two PDF zones. */
async function makeLibrary(root, name) {
  const libraryDir = join(root, name)
  await mkdir(join(libraryDir, '分片'), { recursive: true })
  await mkdir(join(libraryDir, '整本'), { recursive: true })
  await writeFile(join(libraryDir, '分片', '书甲_c01_第一章_p001-010.pdf'), '%PDF-1.7 placeholder')
  await writeFile(join(libraryDir, '整本', '书甲.pdf'), '%PDF-1.7 placeholder')
  return libraryDir
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-pack-'))
try {
  /* ------------------------------------------------------- a normal library -- */
  const plain = await makeLibrary(root, 'plain')
  const plainPack = await exportPdfPack({ library: { id: 'lib-plain', name: '普通库', libraryDir: plain }, dataDir: join(root, 'data'), scope: 'both' })
  ok('packing a normal library succeeds', plainPack.bytes > 0, plainPack)
  ok('the package includes both zones', plainPack.included.fragments === true && plainPack.included.whole === true, plainPack.included)
  ok('the package holds the files', plainPack.files >= 2, plainPack.files)
  ok('the package file exists', existsSync(join(root, 'data', 'backup', plainPack.name)), await readdir(join(root, 'data', 'backup')).catch(() => []))

  /* -------------------------------------------------------- a symlinked zone -- */
  const real = join(root, '真实分片')
  await mkdir(real, { recursive: true })
  await writeFile(join(real, '书乙_c01_第一章_p001-010.pdf'), '%PDF-1.7 placeholder')
  const linked = join(root, 'linked')
  await mkdir(linked, { recursive: true })
  let canLink = true
  try {
    await symlink(real, join(linked, '分片'), 'dir')
  } catch (error) {
    canLink = false
    console.log(`SKIP  symlinked-folder packing (this machine cannot create a symlink: ${error?.code ?? error})`)
  }
  if (canLink) {
    const linkedPack = await exportPdfPack({ library: { id: 'lib-linked', name: '链接库', libraryDir: linked }, dataDir: join(root, 'data'), scope: 'fragments' })
    ok('packing a symlinked library succeeds', linkedPack.bytes > 0, linkedPack)
    ok('the package follows the link and holds the real file', linkedPack.files >= 1 && linkedPack.included.fragments === true, linkedPack)
  }
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`SYMLINK PACK FAILED (${failures})`)
  process.exit(1)
}
console.log('symlink pack ok')
