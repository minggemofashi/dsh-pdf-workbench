/**
 * Markdown → PDF worker: the media work directory must sit next to the output.
 *
 *   node test/md2tex-workdir.test.mjs
 *
 * A confined DSH Host may create a system temp directory but not write a new
 * file inside it. `article_pdf` with an image used to hit that and silently
 * degrade the image to its caption, which made the model fall back to a manual
 * xelatex loop. The work dir is now `<output>.work`, inside the library.
 */
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../tools/md2tex.py', import.meta.url), 'utf8')
const typstRuntime = readFileSync(new URL('../tools/typst_runtime.py', import.meta.url), 'utf8')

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

ok('the media work dir is anchored to the output file', source.includes('work = os.path.abspath(out) + ".work"'))
ok('the system temp dir is no longer used for media', !source.includes('tempfile.mkdtemp(prefix="md2tex-")'))
ok('the work dir is created before the copy', source.includes('os.makedirs(work, exist_ok=True)'))
ok('MEDIA_DIR still points at the work dir', source.includes('MEDIA_DIR = work'))
ok('the output is still copied from the work dir', source.includes('shutil.copyfile(os.path.splitext(tex_path)[0] + ".pdf", pdf_path)'))
ok('the Typst runtime searches the per-user install too', typstRuntime.includes('LOCALAPPDATA')
  && typstRuntime.includes('dsh-pdf-workbench') && typstRuntime.includes('typst.exe'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`MD2TEX WORKDIR FAILED (${failures})`)
  process.exit(1)
}
console.log('md2tex workdir ok')
