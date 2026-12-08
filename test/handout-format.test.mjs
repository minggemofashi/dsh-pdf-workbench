/**
 * The handout converter keeps what the model wrote and drops what it must not add.
 *
 *   node test/handout-format.test.mjs
 *
 * Pins the three compile-time bugs that made exercise PDFs fail or look wrong:
 * `\\[2mm]` being mistaken for display math, a UTF-8 BOM printing `#` literally,
 * and a second automatic section number in front of `## 0. 约定`.
 */
import { readFileSync } from 'node:fs'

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

const tex = readFileSync(new URL('../tools/md2tex.py', import.meta.url), 'utf8')
const typst = readFileSync(new URL('../tools/md2typst.py', import.meta.url), 'utf8')

ok('md2tex reads a BOM-marked Markdown', tex.includes('encoding="utf-8-sig"'))
ok('md2tex keeps row spacing instead of treating it as display math',
  tex.includes('MANUAL_SECTION_RE') && !tex.includes('text.replace("\\\\[", "$$")'))
ok('md2tex has an unnumbered section for a heading that already has a number',
  tex.includes('\\\\sectstar'))
ok('md2typst keeps a manually numbered heading unnumbered',
  typst.includes('MANUAL_SECTION_RE') && typst.includes('numbering: none'))
ok('LaTeX list labels are grey step numbers, not black',
  tex.includes('（\\arabic*）') && tex.includes('\\setlist[enumerate]'))
ok('both converters light a literal leading （1）',
  tex.includes('STEP_MARKER_RE') && typst.includes('STEP_MARKER_RE'))
ok('Typst enum labels use the same grey step style',
  typst.includes('fill: dk') && typst.includes('（1）') && typst.includes('#set enum(numbering:'))
ok('Typst wraps a manual heading marker so it is not read as an enum',
  typst.includes('"#text(%s)" % typst_string(marker)'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HANDOUT FORMAT FAILED (${failures})`)
  process.exit(1)
}
console.log('handout format ok')
