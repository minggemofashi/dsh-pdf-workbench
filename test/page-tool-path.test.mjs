/**
 * `pdf_page --path` may only open a PDF inside the active library.
 *
 *   node test/page-tool-path.test.mjs
 *
 * The tool gained a path argument so a chapter conversation can look at the
 * product PDF it just wrote. That argument is model-supplied, and the model is
 * reading the user's disk: the library root is the fence, and both sides of the
 * comparison go through `realpath`, so `..`, a symlink or a junction cannot
 * climb out. These cases pin that fence.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveLibraryPdf } from '../src/host/page-tool.js'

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

/** The reason a call rejected, as text. */
async function rejection(promise) {
  try {
    await promise
    return ''
  } catch (error) {
    return String(error && error.message ? error.message : error)
  }
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-path-'))
try {
  const library = join(root, 'library')
  await mkdir(join(library, '产物', '某书', 'c05'), { recursive: true })
  await mkdir(join(root, 'outside'), { recursive: true })
  await writeFile(join(library, '产物', '某书', 'c05', '习题一 解答.pdf'), '%PDF-1.4\n')
  await writeFile(join(library, '产物', '某书', 'c05', '说明.txt'), 'not a pdf')
  await writeFile(join(root, 'outside', 'secret.pdf'), '%PDF-1.4\n')

  const inside = await resolveLibraryPdf(library, join('产物', '某书', 'c05', '习题一 解答.pdf'))
  ok('a product PDF inside the library resolves', inside.endsWith('习题一 解答.pdf'), inside)

  const absoluteInside = await resolveLibraryPdf(library, join(library, '产物', '某书', 'c05', '习题一 解答.pdf'))
  ok('an absolute path inside the library resolves', absoluteInside === inside, absoluteInside)

  const climb = await rejection(resolveLibraryPdf(library, join('..', 'outside', 'secret.pdf')))
  ok('a relative path climbing out is refused', climb.includes('只能看当前书库目录里的 PDF'), climb)

  const outside = await rejection(resolveLibraryPdf(library, join(root, 'outside', 'secret.pdf')))
  ok('an absolute path outside the library is refused', outside.includes('只能看当前书库目录里的 PDF'), outside)

  const notPdf = await rejection(resolveLibraryPdf(library, join('产物', '某书', 'c05', '说明.txt')))
  ok('a non-PDF file is refused', notPdf.includes('这不是 PDF'), notPdf)

  const missing = await rejection(resolveLibraryPdf(library, join('产物', '没有这个.pdf')))
  ok('a missing file is refused by name', missing.includes('找不到这个 PDF'), missing)

  const empty = await rejection(resolveLibraryPdf(library, '   '))
  ok('an empty path is refused', empty.includes('path 是空的'), empty)

  const noLibrary = await rejection(resolveLibraryPdf('', 'x.pdf'))
  ok('an unusable library root is refused', noLibrary.includes('书库目录不可用'), noLibrary)
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`PAGE TOOL PATH FAILED (${failures})`)
  process.exit(1)
}
console.log('page tool path ok')
