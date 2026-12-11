/**
 * Migration-package boundaries (P2.4, 2026-12-10):
 *
 *   node test/migration-backup.test.mjs
 *
 * A package carries sessions/plugin state plus each library's `.pdfdesk`
 * (translation and cache excluded), covers, produced notes and PDFs under
 * `<artifactDir>/<book>/<cNN>/`, and the library's `索引.json`. It never carries
 * book PDFs (`分片/`, `整本/`), Typst work dirs, book-level `_PDF附件/`, images
 * or office files. `destinationOf` must put the notes and index back under the
 * restored library root, where `rewriteLibraryRoots` moved those fields.
 *
 * Everything runs in a temp folder and talks to no real library.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'

import { collectBackup, createBackup, destinationOf, importBackup, readBackup } from '../src/host/backup.js'
import { mutationBody } from '../src/host/routes/context.js'
import { createStorageRoutes } from '../src/host/routes/storage.js'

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

/** Write one fixture file, creating its folders. */
async function put(file, content = 'fixture') {
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(file, content)
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-migration-backup-'))
try {
  const dataDir = join(root, 'pdfdesk')
  const dshHome = join(root, 'dsh')
  await mkdir(dataDir, { recursive: true })
  await mkdir(dshHome, { recursive: true })

  /* ---------------------------------------------------------------- library -- */
  const libraryA = join(root, 'library-a')
  await put(join(libraryA, '.pdfdesk', 'annotations', 'a.json'))
  await put(join(libraryA, '.pdfdesk', 'translation', 't.json'))
  await put(join(libraryA, '.pdfdesk', 'cache', 'c.json'))
  await put(join(libraryA, '产物', 'Book', 'c01', 'a.md'), '# note')
  await put(join(libraryA, '产物', 'Book', 'c01', 'a.pdf'), '%PDF-1.7 produced')
  await put(join(libraryA, '产物', 'Book', 'c01', 'a.html'), '<!doctype html><p>note</p>')
  await put(join(libraryA, '产物', 'Book', 'c01', 'a.html.meta.json'), '{"format":1}')
  await put(join(libraryA, '产物', 'Book', 'c01', 'a.addresses.json'), '{"format":1}')
  await put(join(libraryA, '产物', 'Book', 'c01', 'A2.Addresses.JSON'), '{"format":1}')
  // Any other `.json` beside a product stays out: the allowlist is the exact
  // `.addresses.json` suffix, not "json files are fine".
  await put(join(libraryA, '产物', 'Book', 'c01', 'a.data.json'), '{"not":"a sidecar"}')
  await put(join(libraryA, '产物', 'Book', 'c01', 'a.png'))
  await put(join(libraryA, '产物', 'Book', 'c01', 'a.tex'))
  await put(join(libraryA, '产物', 'Book', 'c01', 'a.pdf.work', 'doc.pdf'))
  await put(join(libraryA, '产物', 'Book', 'c01', '子目录', 'nested.md'))
  await put(join(libraryA, '产物', 'Book', '_PDF附件', 'z.pdf'))
  await put(join(libraryA, '索引.json'), '{"a":1}')
  await put(join(libraryA, '分片', 'Book_c01_第一章.pdf'), '%PDF book')
  await put(join(libraryA, '整本', 'Book.pdf'), '%PDF book')

  // A library whose paths are stored differently; the source must follow them.
  const libraryB = join(root, 'library-b')
  await put(join(libraryB, '生成区', 'BookB', 'c02', 'b.md'), '# b')
  await put(join(libraryB, '自定义索引.json'), '{"b":1}')

  const libraries = [
    { id: 'lib-a', name: '数学库', libraryDir: libraryA },
    {
      id: 'lib-b',
      name: '物理库',
      libraryDir: libraryB,
      artifactDir: join(libraryB, '生成区'),
      indexPath: join(libraryB, '自定义索引.json'),
    },
  ]
  const staging = join(root, 'staging')
  const collected = await collectBackup({
    dataDir,
    dshHome,
    libraries,
    include: { sessions: false, workspace: false, pluginState: false, libraryData: true },
    root: staging,
  })
  const stagedA = join(staging, 'libraries', 'lib-a')
  const stagedB = join(staging, 'libraries', 'lib-b')

  ok('annotations are in the package', existsSync(join(stagedA, '.pdfdesk', 'annotations', 'a.json')))
  ok('translation is not in the package', !existsSync(join(stagedA, '.pdfdesk', 'translation')))
  ok('cache is not in the package', !existsSync(join(stagedA, '.pdfdesk', 'cache')))
  ok('produced markdown is in the package', existsSync(join(stagedA, '产物', 'Book', 'c01', 'a.md')))
  ok('produced PDF is in the package', existsSync(join(stagedA, '产物', 'Book', 'c01', 'a.pdf')))
  ok('generated HTML is in the package', existsSync(join(stagedA, '产物', 'Book', 'c01', 'a.html')))
  ok('the generated HTML sidecar is in the package', existsSync(join(stagedA, '产物', 'Book', 'c01', 'a.html.meta.json')))
  ok('the exercise address sidecar is in the package', existsSync(join(stagedA, '产物', 'Book', 'c01', 'a.addresses.json')))
  ok('the address-sidecar allowlist is case-insensitive', existsSync(join(stagedA, '产物', 'Book', 'c01', 'A2.Addresses.JSON')))
  ok('another product-side json is not in the package', !existsSync(join(stagedA, '产物', 'Book', 'c01', 'a.data.json')))
  ok('a product without an address sidecar gains none', !existsSync(join(stagedB, '产物', 'BookB', 'c02', 'b.addresses.json')))
  ok('produced image is not in the package', !existsSync(join(stagedA, '产物', 'Book', 'c01', 'a.png')))
  ok('produced tex is not in the package', !existsSync(join(stagedA, '产物', 'Book', 'c01', 'a.tex')))
  ok('Typst work dir is not in the package', !existsSync(join(stagedA, '产物', 'Book', 'c01', 'a.pdf.work')))
  ok('nested artifact folder is not in the package', !existsSync(join(stagedA, '产物', 'Book', 'c01', '子目录')))
  ok('book-level _PDF附件 is not in the package', !existsSync(join(stagedA, '产物', 'Book', '_PDF附件')))
  ok('library index is in the package', existsSync(join(stagedA, '索引.json')))
  ok(
    'book PDF zones never enter the package',
    !existsSync(join(stagedA, '分片')) && !existsSync(join(stagedA, '整本')) && !existsSync(join(staging, '分片')),
  )
  ok('a stored artifactDir is followed', existsSync(join(stagedB, '产物', 'BookB', 'c02', 'b.md')))
  ok('the default 产物 folder is not guessed for that library', !existsSync(join(stagedB, '生成区')))
  ok('a stored indexPath is followed', existsSync(join(stagedB, '索引.json')))

  same('included.libraryData lists the library with .pdfdesk data', collected.included.libraryData, ['lib-a'])
  same('included.artifacts lists libraries with produced files', collected.included.artifacts, ['lib-a', 'lib-b'])
  ok('copied records .pdfdesk', collected.copied.includes('libraries/lib-a/.pdfdesk'))
  ok('copied records produced files', collected.copied.includes('libraries/lib-a/产物'))
  ok('copied records the library index', collected.copied.includes('libraries/lib-a/索引.json'))

  /* ---------------------------------------------------------- restore paths -- */
  const newRoot = join(root, 'new-library')
  const roots = {
    dataDir,
    dshHome,
    libraryRoots: { 'lib-a': newRoot, 'lib-b': join(root, 'new-library-b') },
  }
  same(
    'destination of a produced note',
    destinationOf('libraries/lib-a/产物/Book/c01/a.md', roots),
    join(newRoot, '产物', 'Book', 'c01', 'a.md'),
  )
  same(
    'destination of a produced PDF',
    destinationOf('libraries/lib-a/产物/Book/c01/a.pdf', roots),
    join(newRoot, '产物', 'Book', 'c01', 'a.pdf'),
  )
  same(
    'destination of a generated HTML document',
    destinationOf('libraries/lib-a/产物/Book/c01/a.html', roots),
    join(newRoot, '产物', 'Book', 'c01', 'a.html'),
  )
  same(
    'destination of the generated HTML sidecar',
    destinationOf('libraries/lib-a/产物/Book/c01/a.html.meta.json', roots),
    join(newRoot, '产物', 'Book', 'c01', 'a.html.meta.json'),
  )
  same(
    'destination of the exercise address sidecar',
    destinationOf('libraries/lib-a/产物/Book/c01/a.addresses.json', roots),
    join(newRoot, '产物', 'Book', 'c01', 'a.addresses.json'),
  )
  same('destination of the library index', destinationOf('libraries/lib-a/索引.json', roots), join(newRoot, '索引.json'))
  same('an unknown library entry maps nowhere', destinationOf('libraries/lib-x/产物/a.md', roots), null)
  same('an unknown library entry kind maps nowhere', destinationOf('libraries/lib-a/notes.txt', roots), null)

  /* ------------------------------------------------------------ round trip -- */
  const made = await createBackup({
    dataDir,
    dshHome,
    libraries: [libraries[0]],
    include: { sessions: false, workspace: false, pluginState: false, libraryData: true },
    outDir: join(root, 'packs'),
    pluginVersion: '0.0.0-test',
  })
  ok('the archive is written', existsSync(made.outPath))
  same('the manifest lists produced artifacts', made.manifest.included.artifacts, ['lib-a'])
  const read = await readBackup(made.outPath)
  ok('the zip holds the produced markdown', read.entries.has('libraries/lib-a/产物/Book/c01/a.md'))
  ok('the zip holds the produced PDF', read.entries.has('libraries/lib-a/产物/Book/c01/a.pdf'))
  ok('the zip holds the generated HTML', read.entries.has('libraries/lib-a/产物/Book/c01/a.html'))
  ok('the zip holds the generated HTML sidecar', read.entries.has('libraries/lib-a/产物/Book/c01/a.html.meta.json'))
  ok('the zip holds the exercise address sidecar', read.entries.has('libraries/lib-a/产物/Book/c01/a.addresses.json'))
  ok('the zip holds no product-side json other than the address sidecar',
    !read.entries.has('libraries/lib-a/产物/Book/c01/a.data.json'))
  ok('the zip holds the library index', read.entries.has('libraries/lib-a/索引.json'))
  ok('the zip holds no book PDF', !read.entries.has('libraries/lib-a/分片/Book_c01_第一章.pdf'))

  // The archive must also restore to the new root, not only describe itself.
  const importRoot = join(root, 'imported-library')
  const imported = await importBackup({
    archivePath: made.outPath,
    dataDir,
    dshHome,
    libraryRoots: { 'lib-a': importRoot },
    strategy: 'merge',
  })
  ok('importBackup restores the produced markdown', existsSync(join(importRoot, '产物', 'Book', 'c01', 'a.md')))
  ok('importBackup restores the produced PDF', existsSync(join(importRoot, '产物', 'Book', 'c01', 'a.pdf')))
  ok('importBackup restores the generated HTML', existsSync(join(importRoot, '产物', 'Book', 'c01', 'a.html')))
  ok('importBackup restores the generated HTML sidecar', existsSync(join(importRoot, '产物', 'Book', 'c01', 'a.html.meta.json')))
  ok('importBackup restores the exercise address sidecar', existsSync(join(importRoot, '产物', 'Book', 'c01', 'a.addresses.json')))
  ok('importBackup restores the library index', existsSync(join(importRoot, '索引.json')))
  ok(
    'importBackup never creates book PDF zones',
    !existsSync(join(importRoot, '分片')) && !existsSync(join(importRoot, '整本')),
  )
  ok(
    'importBackup reports the restored entries',
    ['产物/Book/c01/a.md', '产物/Book/c01/a.pdf', '产物/Book/c01/a.html', '产物/Book/c01/a.html.meta.json', '产物/Book/c01/a.addresses.json', '索引.json']
      .every(rest => imported.imported.includes(`libraries/lib-a/${rest}`)),
    imported,
  )

  /* ------------------------------------------------------- route wiring ----- */
  // Regression for the shape bug this task started from: `libraries.list()`
  // returns `{ items, activeId }`, and reading it as an array produced a package
  // with no library at all. Drive the real route handler with a fake store.
  const routeData = join(root, 'route-data')
  await mkdir(routeData, { recursive: true })
  const routeLibrary = join(root, 'route-library')
  await put(join(routeLibrary, '.pdfdesk', 'annotations', 'r.json'))
  await put(join(routeLibrary, '产物', 'Book', 'c01', 'r.md'), '# r')
  await put(join(routeLibrary, '产物', 'Book', 'c01', 'r.pdf'), '%PDF-1.7 produced')
  await put(join(routeLibrary, '索引.json'), '{"r":1}')
  let listCalls = 0
  const routeLibraries = {
    async list() {
      listCalls += 1
      return {
        items: [{
          id: 'lib-r',
          name: '路由库',
          libraryDir: routeLibrary,
          artifactDir: join(routeLibrary, '产物'),
          coverDir: join(routeLibrary, '封面'),
          indexPath: join(routeLibrary, '索引.json'),
        }],
        activeId: 'lib-r',
      }
    },
  }
  const routes = createStorageRoutes({
    config: { dataDir: routeData },
    options: {},
    libraries: routeLibraries,
    activeLibrary: async () => { throw new Error('libraries.list() must be used when it exists') },
    requireLibrary: async () => null,
    mutationBody,
    invalidateCatalog() {},
  })
  const backupRoute = routes.find(route => route.path === '/pdfdesk/backup')
  const request = Readable.from([Buffer.from(JSON.stringify({
    action: 'create',
    include: { sessions: false, workspace: false, pluginState: false },
  }))])
  request.method = 'POST'
  request.headers = {}
  const chunks = []
  const response = {
    writableEnded: false,
    destroyed: false,
    writeHead() {},
    end(body) {
      this.writableEnded = true
      if (body !== undefined) chunks.push(String(body))
    },
  }
  await backupRoute.handler(request, response, new URL('http://127.0.0.1/pdfdesk/backup'))
  const answered = chunks.length > 0 ? JSON.parse(chunks.join('')) : null
  ok('the route asks libraries.list() once', listCalls === 1, listCalls)
  ok(
    'the route package reports the library data',
    answered !== null && answered.ok === true && Array.isArray(answered.included?.libraryData) && answered.included.libraryData.includes('lib-r'),
    answered,
  )
  ok(
    'the route package reports the produced notes',
    answered !== null && Array.isArray(answered.included?.artifacts) && answered.included.artifacts.includes('lib-r'),
    answered === null ? null : answered.included,
  )
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`MIGRATION BACKUP FAILED (${failures})`)
  process.exit(1)
}
console.log('migration backup ok')
