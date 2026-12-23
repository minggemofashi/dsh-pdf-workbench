/**
 * Note-card images: copy a generated figure into the library and serve the
 * chat's attachment through the local-image route.
 *
 *   node test/note-figures.test.mjs
 *
 * Plain Node, a temp library and a fake response; no network, no real model.
 * Exit: 0 = all checks pass, 1 = at least one failed.
 *
 * @module dsh-pdf-workbench/test/note-figures
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createPdfRoutes } from '../src/host/routes/pdf.js'
import { persistNoteFigureImages } from '../src/host/note-figures.js'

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

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-note-figures-'))
try {
  const dshHome = join(work, '.dsh')
  const dataDir = join(dshHome, 'pdfdesk')
  const libraryDir = join(work, 'library')
  const attachmentHash = 'a'.repeat(64)
  const attachmentDir = join(dshHome, 'attachments', 'v1', 'objects', 'aa')
  const attachmentPath = join(attachmentDir, attachmentHash)
  await mkdir(attachmentDir, { recursive: true })
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  await writeFile(attachmentPath, png)

  const config = { dataDir, toolsDir: join(work, 'tools') }
  const block = {
    type: 'figure',
    title: '函数序列 f_n(x)=x^n 在 [0,1] 上的图像',
    text: `![图](<${attachmentPath}>)`,
  }
  const persisted = await persistNoteFigureImages(block, { config, libraryDir, book: 'b', code: 'c01' })
  const relative = persisted.text.slice(persisted.text.indexOf('(') + 1, -1)
  const copied = join(libraryDir, '.pdfdesk', 'illustrations', 'b', 'c01', relative)
  const copiedBytes = await readFile(copied).catch(() => null)
  ok('a generated attachment image is copied into the library as a relative figure reference',
    persisted.text !== block.text
    && relative.startsWith('fig-')
    && copiedBytes !== null
    && copiedBytes.equals(png), { relative, persisted })
  const again = await persistNoteFigureImages(persisted, { config, libraryDir, book: 'b', code: 'c01' })
  ok('the rewritten figure block is idempotent', again === persisted, again)

  const outside = join(work, 'outside.png')
  await writeFile(outside, png)
  const outsideBlock = { type: 'figure', title: '图', text: `![图](${outside})` }
  const kept = await persistNoteFigureImages(outsideBlock, { config, libraryDir, book: 'b', code: 'c01' })
  ok('an image outside the generated roots keeps its original text', kept === outsideBlock, kept)

  const route = createPdfRoutes({ config }).find(item => item.path === '/pdfdesk/local-image')
  ok('the local-image route is registered', route !== undefined)

  const responseOf = () => {
    const state = { status: 0, headers: {}, body: null, writableEnded: false, destroyed: false }
    return {
      state,
      writeHead(status, headers) {
        state.status = status
        state.headers = headers
      },
      end(body) {
        state.body = body ?? null
        state.writableEnded = true
      },
    }
  }
  const get = async (path, method = 'GET') => {
    const response = responseOf()
    await route.handler(
      { method, headers: {}, url: `/pdfdesk/local-image?path=${encodeURIComponent(path)}` },
      response,
      new URL(`http://localhost/pdfdesk/local-image?path=${encodeURIComponent(path)}`),
    )
    return response.state
  }

  const served = await get(attachmentPath)
  ok('the route serves a DSH attachment with its sniffed media type',
    served.status === 200 && served.headers['content-type'] === 'image/png'
    && Buffer.isBuffer(served.body) && served.body.equals(png), served)
  const forbidden = await get(outside)
  ok('the route refuses an image outside the generated roots', forbidden.status === 403, forbidden)
  const notImage = join(attachmentDir, `${'b'.repeat(64)}.txt`)
  await writeFile(notImage, 'not an image')
  const refused = await get(notImage)
  ok('the route refuses a non-image file', refused.status === 415, refused)
  const missing = await get(join(attachmentDir, 'c'.repeat(64)))
  ok('the route answers 404 for a missing image', missing.status === 404, missing)
  const head = await get(attachmentPath, 'HEAD')
  ok('a HEAD request returns the headers without a body',
    head.status === 200 && head.body === null && head.headers['content-length'] === png.length, head)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`NOTE FIGURES FAILED (${failures})`)
  process.exit(1)
}
console.log('note figures ok')
