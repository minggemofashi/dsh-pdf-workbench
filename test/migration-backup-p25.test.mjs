/**
 * Migration-package boundaries, P2.5 (2026-12-11):
 *
 *   node test/migration-backup-p25.test.mjs
 *
 * P2.4 made each chapter's top-level `.md` / `.pdf` under
 * `<artifactDir>/<book>/<cNN>/` travel with the package, and S2a added `.html`
 * plus its `.html.meta.json` sidecar. This file pins the older artifact kinds
 * around that boundary (produced image, office file, Typst work dir, nested
 * folders, book-level `_PDF附件/`), checks that a generated HTML document travels
 * whole instead of being truncated like a preview, and restores the package
 * byte-for-byte into a fresh library root. Products and sessions must survive;
 * caches and book PDFs must not appear anywhere.
 *
 * Everything runs in a temp folder and talks to no real library.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { collectBackup, createBackup, importBackup, readBackup } from '../src/host/backup.js'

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

/** Two JSON values are equal. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/** One archive entry is byte-identical to the fixture. */
function sameBytes(name, actual, expected) {
  ok(name, Buffer.isBuffer(actual) && actual.equals(expected), {
    actual: Buffer.isBuffer(actual) ? actual.length : typeof actual,
    expected: expected.length,
  })
}

/** Write one fixture file, creating its folders. */
async function put(file, content = 'fixture') {
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(file, content)
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-migration-backup-p25-'))
try {
  const dataDir = join(root, 'pdfdesk')
  const dshHome = join(root, 'dsh')
  await mkdir(dataDir, { recursive: true })
  await mkdir(dshHome, { recursive: true })

  /* ---------------------------------------------------------------- library -- */
  const library = join(root, 'library')
  const chapter = join(library, '产物', 'Book', 'c01')

  const markdown = Buffer.from('# 标准笔记\n\nP2.5 迁移备份边界。\n')
  const notePdf = Buffer.from('%PDF-1.7\n% produced note\n%%EOF\n')
  const pdfOnly = Buffer.from('%PDF-1.7\n% PDF-only artifact, no markdown\n%%EOF\n')
  const html = Buffer.from(
    '<!doctype html>\n<html><head><meta charset="utf-8"><title>P2.5</title></head>\n<body>\n'
    + `<p>head marker</p>\n${'x'.repeat(600 * 1024)}\n<p>tail marker</p>\n`
    + '</body></html>\n',
  )
  const sidecarObject = {
    format: 1,
    source: { size: markdown.length, mtimeMs: 1765440000000 },
    renderer: 2,
    generatedAt: 1765440000000,
  }
  const sidecar = Buffer.from(`${JSON.stringify(sidecarObject)}\n`)

  await put(join(library, '.pdfdesk', 'annotations', 'Book', 'c01.json'), '{"pages":{}}')
  await put(join(library, '.pdfdesk', 'products', 'Book', 'c01.json'), '{"schema":2,"products":{}}')
  await put(join(library, '.pdfdesk', 'translation', 't.json'), '{"page":1}')
  await put(join(library, '.pdfdesk', 'cache', 'c.json'), '{"page":1}')

  await put(join(chapter, 'a.md'), markdown)
  await put(join(chapter, 'a.pdf'), notePdf)
  await put(join(chapter, 'b.pdf'), pdfOnly)
  await put(join(chapter, 'c.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  await put(join(chapter, 'd.docx'), Buffer.from('PK\u0003\u0004office fixture'))
  await put(join(chapter, 'e.tex'), '\\documentclass{article}')
  await put(join(chapter, 'f.pdf.work', 'doc.pdf'), '%PDF-1.7 typst intermediate')
  await put(join(chapter, 'sub', 'h.md'), '# nested note')
  await put(join(chapter, 'g.md'), '# HTML 源笔记\n')
  await put(join(chapter, 'g.html'), html)
  await put(join(chapter, 'g.html.meta.json'), sidecar)
  await put(join(library, '产物', 'Book', '_PDF附件', 'z.pdf'), '%PDF-1.7 derived attachment')
  await put(join(library, '索引.json'), '{"schema":1,"books":{}}')
  await put(join(library, '分片', 'Book_c01_第一章.pdf'), '%PDF-1.7 book fragment')
  await put(join(library, '整本', 'Book.pdf'), '%PDF-1.7 whole book')
  await put(join(dshHome, 'sessions', 's1', 'session.jsonl'), '{"type":"message"}\n')

  const libraryEntry = { id: 'lib-a', name: '数学库', libraryDir: library }
  const include = { sessions: true, workspace: false, pluginState: false, libraryData: true }
  const staging = join(root, 'staging')
  const collected = await collectBackup({
    dataDir,
    dshHome,
    libraries: [libraryEntry],
    include,
    root: staging,
  })
  const staged = join(staging, 'libraries', 'lib-a')

  /* --------------------------------------------------------------- staging -- */
  ok('produced markdown is staged', existsSync(join(staged, '产物', 'Book', 'c01', 'a.md')))
  ok('produced PDF is staged', existsSync(join(staged, '产物', 'Book', 'c01', 'a.pdf')))
  ok('PDF-only artifact is staged', existsSync(join(staged, '产物', 'Book', 'c01', 'b.pdf')))
  ok('generated HTML is staged', existsSync(join(staged, '产物', 'Book', 'c01', 'g.html')))
  ok('generated HTML sidecar is staged', existsSync(join(staged, '产物', 'Book', 'c01', 'g.html.meta.json')))
  ok('HTML markdown source is staged', existsSync(join(staged, '产物', 'Book', 'c01', 'g.md')))
  ok('produced image is not staged', !existsSync(join(staged, '产物', 'Book', 'c01', 'c.png')))
  ok('office document is not staged', !existsSync(join(staged, '产物', 'Book', 'c01', 'd.docx')))
  ok('tex source is not staged', !existsSync(join(staged, '产物', 'Book', 'c01', 'e.tex')))
  ok('Typst work dir is not staged', !existsSync(join(staged, '产物', 'Book', 'c01', 'f.pdf.work')))
  ok('nested artifact folder is not staged', !existsSync(join(staged, '产物', 'Book', 'c01', 'sub')))
  ok('book-level _PDF附件 is not staged', !existsSync(join(staged, '产物', 'Book', '_PDF附件')))
  ok(
    'book PDF zones are not staged',
    !existsSync(join(staged, '分片')) && !existsSync(join(staged, '整本'))
      && !existsSync(join(staging, '分片')) && !existsSync(join(staging, '整本')),
  )

  ok('library index is staged', existsSync(join(staged, '索引.json')))
  ok('.pdfdesk annotations are staged', existsSync(join(staged, '.pdfdesk', 'annotations', 'Book', 'c01.json')))
  ok('.pdfdesk products store is staged', existsSync(join(staged, '.pdfdesk', 'products', 'Book', 'c01.json')))
  ok('.pdfdesk translation is not staged', !existsSync(join(staged, '.pdfdesk', 'translation')))
  ok('.pdfdesk cache is not staged', !existsSync(join(staged, '.pdfdesk', 'cache')))
  ok('sessions are staged', existsSync(join(staging, 'sessions', 's1', 'session.jsonl')))

  same('included.libraryData lists the library', collected.included.libraryData, ['lib-a'])
  same('included.artifacts lists the library', collected.included.artifacts, ['lib-a'])
  ok('copied records the .pdfdesk data', collected.copied.includes('libraries/lib-a/.pdfdesk'))
  ok('copied records the produced files', collected.copied.includes('libraries/lib-a/产物'))
  ok('copied records the library index', collected.copied.includes('libraries/lib-a/索引.json'))
  ok('copied records sessions', collected.copied.includes('sessions'))

  /* --------------------------------------------------------------- archive -- */
  const made = await createBackup({
    dataDir,
    dshHome,
    libraries: [libraryEntry],
    include,
    outDir: join(root, 'packs'),
    pluginVersion: '0.0.0-test',
  })
  ok('the archive is written', existsSync(made.outPath))
  same('the manifest lists the produced artifacts', made.manifest.included.artifacts, ['lib-a'])
  same('the manifest lists the library data', made.manifest.included.libraryData, ['lib-a'])
  ok('the manifest lists sessions', made.manifest.included.sessions === true)

  const read = await readBackup(made.outPath)
  const entryNames = [...read.entries.keys()].filter(name => name !== 'manifest.json')
  const artifactRel = [
    '产物/Book/c01/a.md',
    '产物/Book/c01/a.pdf',
    '产物/Book/c01/b.pdf',
    '产物/Book/c01/g.md',
    '产物/Book/c01/g.html',
    '产物/Book/c01/g.html.meta.json',
  ]
  const artifactEntries = artifactRel.map(rel => `libraries/lib-a/${rel}`).sort()
  const actualArtifactEntries = entryNames
    .filter(name => name.startsWith('libraries/lib-a/产物/'))
    .sort()
  same('the archive carries exactly the six artifact files', actualArtifactEntries, artifactEntries)
  same(
    'included.artifacts matches the archive entries',
    [...new Set(actualArtifactEntries.map(name => name.split('/')[1]))],
    made.manifest.included.artifacts,
  )
  ok('the archive carries the library index', read.entries.has('libraries/lib-a/索引.json'))
  ok(
    'the archive carries the products store',
    read.entries.has('libraries/lib-a/.pdfdesk/products/Book/c01.json'),
  )
  ok(
    'the archive carries annotations',
    read.entries.has('libraries/lib-a/.pdfdesk/annotations/Book/c01.json'),
  )
  ok('the archive carries sessions', read.entries.has('sessions/s1/session.jsonl'))

  const forbidden = [
    'c.png', 'd.docx', 'e.tex', '.pdf.work', '/sub/',
    '_PDF附件', '/分片/', '/整本/', '/.pdfdesk/translation/', '/.pdfdesk/cache/',
  ]
  same(
    'the archive carries no excluded old-artifact kinds, caches or book PDFs',
    entryNames.filter(name => forbidden.some(part => name.includes(part))),
    [],
  )
  same('the manifest describes every archive file', made.manifest.files.length, read.entries.size - 1)

  const zip = name => read.entries.get(`libraries/lib-a/${name}`)
  sameBytes('the archive keeps the note markdown byte for byte', zip('产物/Book/c01/a.md'), markdown)
  sameBytes('the archive keeps the note PDF byte for byte', zip('产物/Book/c01/a.pdf'), notePdf)
  sameBytes('the archive keeps the PDF-only artifact byte for byte', zip('产物/Book/c01/b.pdf'), pdfOnly)
  sameBytes('the archive keeps the generated HTML byte for byte', zip('产物/Book/c01/g.html'), html)
  sameBytes('the archive keeps the generated HTML sidecar byte for byte', zip('产物/Book/c01/g.html.meta.json'), sidecar)
  sameBytes('the archive keeps the library index byte for byte', read.entries.get('libraries/lib-a/索引.json'), Buffer.from('{"schema":1,"books":{}}'))
  const archivedHtml = zip('产物/Book/c01/g.html')
  const archivedSidecar = zip('产物/Book/c01/g.html.meta.json')
  ok(
    'the generated HTML is not truncated to the preview size',
    Buffer.isBuffer(archivedHtml) && archivedHtml.length === html.length && html.length > 600 * 1024,
    { archived: Buffer.isBuffer(archivedHtml) ? archivedHtml.length : typeof archivedHtml, source: html.length },
  )
  let parsedSidecar = null
  try {
    parsedSidecar = JSON.parse(archivedSidecar.toString('utf8'))
  } catch {
    parsedSidecar = null
  }
  same('the generated HTML sidecar survives as JSON', parsedSidecar, sidecarObject)

  /* ---------------------------------------------------------------- import -- */
  const newRoot = join(root, 'restored-library')
  const newDsh = join(root, 'restored-dsh')
  const importOptions = {
    archivePath: made.outPath,
    dataDir,
    dshHome: newDsh,
    libraryRoots: { 'lib-a': newRoot },
    strategy: 'merge',
  }
  const imported = await importBackup(importOptions)

  same('import reports no warnings', imported.warnings, [])
  same('import renames nothing into a fresh root', imported.renamed, [])
  same('import skips nothing into a fresh root', imported.skipped, [])
  ok(
    'import reports every restored artifact entry',
    artifactEntries.every(name => imported.imported.includes(name))
      && imported.imported.includes('libraries/lib-a/索引.json')
      && imported.imported.includes('libraries/lib-a/.pdfdesk/products/Book/c01.json')
      && imported.imported.includes('sessions/s1/session.jsonl'),
    imported.imported,
  )

  const restoredChapter = join(newRoot, '产物', 'Book', 'c01')
  ok(
    'all six artifacts are restored under the new library root',
    artifactRel.every(rel => existsSync(join(newRoot, ...rel.split('/')))),
  )
  sameBytes('restored note markdown is byte-identical', await readFile(join(restoredChapter, 'a.md')), markdown)
  sameBytes('restored note PDF is byte-identical', await readFile(join(restoredChapter, 'a.pdf')), notePdf)
  sameBytes('restored PDF-only artifact is byte-identical', await readFile(join(restoredChapter, 'b.pdf')), pdfOnly)
  sameBytes('restored generated HTML is byte-identical', await readFile(join(restoredChapter, 'g.html')), html)
  sameBytes(
    'restored generated HTML sidecar is byte-identical',
    await readFile(join(restoredChapter, 'g.html.meta.json')),
    sidecar,
  )
  ok(
    'restored generated HTML is complete',
    (await readFile(join(restoredChapter, 'g.html'))).equals(html)
      && html.includes('tail marker'),
  )
  sameBytes('restored library index is byte-identical', await readFile(join(newRoot, '索引.json')), Buffer.from('{"schema":1,"books":{}}'))
  sameBytes(
    'restored products store is byte-identical',
    await readFile(join(newRoot, '.pdfdesk', 'products', 'Book', 'c01.json')),
    Buffer.from('{"schema":2,"products":{}}'),
  )
  sameBytes(
    'restored annotations are byte-identical',
    await readFile(join(newRoot, '.pdfdesk', 'annotations', 'Book', 'c01.json')),
    Buffer.from('{"pages":{}}'),
  )
  sameBytes(
    'restored sessions are byte-identical',
    await readFile(join(newDsh, 'sessions', 's1', 'session.jsonl')),
    Buffer.from('{"type":"message"}\n'),
  )
  ok(
    'products and sessions survive the round trip',
    existsSync(join(newRoot, '.pdfdesk', 'products', 'Book', 'c01.json'))
      && existsSync(join(newDsh, 'sessions', 's1', 'session.jsonl')),
  )
  ok('translation and cache are never restored', !existsSync(join(newRoot, '.pdfdesk', 'translation')) && !existsSync(join(newRoot, '.pdfdesk', 'cache')))
  ok(
    'book PDF zones and excluded artifact kinds are never restored',
    !existsSync(join(newRoot, '分片'))
      && !existsSync(join(newRoot, '整本'))
      && !existsSync(join(newRoot, '产物', 'Book', '_PDF附件'))
      && !existsSync(join(restoredChapter, 'sub'))
      && !existsSync(join(restoredChapter, 'f.pdf.work'))
      && !existsSync(join(restoredChapter, 'c.png'))
      && !existsSync(join(restoredChapter, 'd.docx'))
      && !existsSync(join(restoredChapter, 'e.tex')),
  )

  /* ------------------------------------------------------------ idempotency -- */
  const madeAgain = await createBackup({
    dataDir,
    dshHome,
    libraries: [libraryEntry],
    include,
    outDir: join(root, 'packs-again'),
    pluginVersion: '0.0.0-test',
  })
  const descriptors = backup => backup.manifest.files.map(file => ({
    path: file.path,
    bytes: file.bytes,
    sha256: file.sha256,
  }))
  same('a second package describes the same files', descriptors(madeAgain), descriptors(made))
  const readAgain = await readBackup(madeAgain.outPath)
  const sameEntry = name => {
    const left = readAgain.entries.get(name)
    const right = read.entries.get(name)
    return Buffer.isBuffer(left) && Buffer.isBuffer(right) && left.equals(right)
  }
  ok(
    'a second package carries identical artifact bytes',
    artifactEntries.every(sameEntry) && sameEntry('libraries/lib-a/索引.json'),
  )

  const skippedImport = await importBackup({ ...importOptions, strategy: 'skip' })
  same('re-import writes nothing', skippedImport.imported, [])
  same('re-import renames nothing', skippedImport.renamed, [])
  same('re-import reports every existing entry as skipped', skippedImport.skipped.length, read.entries.size - 1)
  same('re-import produces no warnings', skippedImport.warnings, [])
  sameBytes('re-import leaves the generated HTML untouched', await readFile(join(restoredChapter, 'g.html')), html)

  const secondRoot = join(root, 'restored-library-2')
  const secondDsh = join(root, 'restored-dsh-2')
  const importedAgain = await importBackup({
    ...importOptions,
    dshHome: secondDsh,
    libraryRoots: { 'lib-a': secondRoot },
  })
  same('a second fresh-root import reports the same entries', [...importedAgain.imported].sort(), [...imported.imported].sort())
  same('a second fresh-root import produces no warnings', importedAgain.warnings, [])
  ok(
    'a second fresh-root import restores the same bytes',
    (await readFile(join(secondRoot, '产物', 'Book', 'c01', 'g.html'))).equals(html)
      && (await readFile(join(secondRoot, '索引.json'))).equals(Buffer.from('{"schema":1,"books":{}}'))
      && (await readFile(join(secondDsh, 'sessions', 's1', 'session.jsonl'))).equals(Buffer.from('{"type":"message"}\n')),
  )
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`MIGRATION BACKUP P2.5 FAILED (${failures})`)
  process.exit(1)
}
console.log('migration backup p2.5 ok')
