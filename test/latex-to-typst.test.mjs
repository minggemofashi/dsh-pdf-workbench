/**
 * LaTeX -> Typst converter: a script must hang on the atom right before it.
 *
 *   node test/latex-to-typst.test.mjs
 *
 * Serre c09 has `{}^sH` inside parentheses (`R({}^sH)`). The old guard asked
 * "has the formula emitted any non-empty piece yet?", which was true because of
 * the leading `R(`, so the empty group vanished and `R(^(s) H)` reached Typst:
 * `error: unexpected hat`, the whole chapter fell back to raw LaTeX and the
 * translated PDF grew from 6 to 9 pages. The guard must look at the piece
 * immediately before the script instead.
 *
 * The execution checks need Python (the converter is Python); the compile
 * check also needs the Typst binary `tools/typst_runtime.py` finds. Machines
 * without either still pass the static checks — the repo's test VM has no
 * Python, which is why this is a skip rather than a failure.
 *
 * Child processes get no pipes on purpose: a confined DSH sandbox lets a
 * process start with stdio inherited/ignored but rejects pipe handles. The
 * probe writes its result into a temp file and the test reads that.
 */
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const converterPath = join(root, 'tools', 'latex_to_typst.py')
const translationRoutePath = join(root, 'src', 'host', 'routes', 'translation.js')
const translateJobPath = join(root, 'src', 'host', 'translate-job.js')

let checks = 0
let failures = 0
let skipped = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}
function skip(name, why) {
  skipped += 1
  console.log(`SKIP  ${name}  (${why})`)
}

// ---------------------------------------------------------------- static
const converter = readFileSync(converterPath, 'utf8')
ok('the script guard looks at the immediately preceding piece',
  converter.includes('if not out or not out[-1].strip():'))
ok('the old any-earlier-piece guard is gone',
  !converter.includes('if not any(piece.strip() for piece in out):'))
ok('the empty atom is still the double-quoted empty string',
  /if not out or not out\[-1\]\.strip\(\):\s*\n\s*out\.append\('""'\)/.test(converter))

const route = readFileSync(translationRoutePath, 'utf8')
const job = readFileSync(translateJobPath, 'utf8')
ok('fontClassOf is exported from the job module', /export function fontClassOf\(fontPt\)/.test(job))
ok('the rebuild route imports the same font class helper', route.includes("import { fontClassOf, startChapterJob } from '../translate-job.js'"))
ok('the rebuild route reads the source body font size', route.includes("'pdf_fontsize.py'"))
ok('the rebuild route passes MATH_DESK_FONTSIZE', route.includes('MATH_DESK_FONTSIZE: fontClass'))
ok('the render tag carries a revision so old caches re-render once',
  route.includes('TRANSLATED_RENDER_REVISION') && /const TRANSLATED_RENDER_REVISION = 'r[2-9]'/.test(route))

const { fontClassOf } = await import('../src/host/translate-job.js')
ok('fontClassOf keeps the job mapping', fontClassOf(12.5) === '12pt' && fontClassOf(11.2) === '11pt'
  && fontClassOf(10) === '10pt' && fontClassOf(9.78573989868164) === '9pt' && fontClassOf(0) === '9pt')

// ----------------------------------------------------------- child helpers
const scratch = mkdtempSync(join(tmpdir(), 'latex-to-typst-'))
let seq = 0

/** Run a command with file/inherit stdio only; return status and captured stderr. */
function run(command, args, { env = process.env, timeout = 60000 } = {}) {
  seq += 1
  const errPath = join(scratch, `stderr-${seq}.txt`)
  const fd = openSync(errPath, 'w')
  try {
    const result = spawnSync(command, args, {
      stdio: ['ignore', 'ignore', fd], timeout, windowsHide: true, env,
    })
    let stderr = ''
    try { stderr = readFileSync(errPath, 'utf8') } catch { stderr = '' }
    return { status: result.status, error: result.error, stderr }
  } finally {
    closeSync(fd)
  }
}
/** Run a Python snippet with argv = [toolsDir, inPath, outPath]; errors go to outPath. */
function runPythonScript(python, pyArgs, script, name, input) {
  const inPath = join(scratch, `${name}.in.json`)
  const outPath = join(scratch, `${name}.out.json`)
  writeFileSync(inPath, JSON.stringify(input ?? null), 'utf8')
  const wrapped = [
    'import json, sys, traceback',
    'tools_dir, in_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]',
    'try:',
    '    sys.path.insert(0, tools_dir)',
    '    data = json.load(open(in_path, encoding="utf-8"))',
    '    env = {"tools_dir": tools_dir, "data": data}',
    '    exec(' + JSON.stringify(script) + ', env)',
    '    reply = json.dumps(env.get("result"), ensure_ascii=False)',
    'except Exception:',
    '    reply = json.dumps({"fatal": traceback.format_exc()}, ensure_ascii=False)',
    'open(out_path, "w", encoding="utf-8").write(reply)',
  ].join('\n')
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }
  const result = run(python, [...pyArgs, '-c', wrapped, join(root, 'tools'), inPath, outPath], { env })
  let parsed = null
  try { parsed = JSON.parse(readFileSync(outPath, 'utf8')) } catch { parsed = null }
  return { status: result.status, error: result.error, stderr: result.stderr, parsed }
}

let python = null
for (const [command, args] of [['python', []], ['python3', []], ['py', ['-3']]]) {
  const probe = run(command, [...args, '-c', 'import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)'], { timeout: 15000 })
  if (probe.status === 0) { python = [command, args]; break }
}

if (python === null) {
  skip('converter execution', 'no Python 3 found (python/python3/py)')
} else {
  const cases = [
    ['empty group + superscript at the start', String.raw`{}^{s}H=sHs^{-1}`, '""^(s) H = s H s^(- 1)'],
    ['empty group + superscript before a letter', String.raw`{}^{s}\chi`, '""^(s)χ'],
    ['empty group inside parentheses', String.raw`R({}^sH)`, 'R(""^(s) H)'],
    ['empty group after a binary operator', String.raw`\chi-{}^s\chi`, 'χ - ""^(s)χ'],
    ['empty group as the base of a subscript', String.raw`{}_x A`, '""_(x) A'],
    ['nested empty group as the base', String.raw`{{}}^{2}x`, '""^(2) x'],
    ['empty group inside a subscript group', String.raw`A_{{}^s H}`, 'A_(""^(s) H)'],
    ['empty group inside a fraction argument', String.raw`\frac{{}^2 a}{b}`, 'frac(""^(2) a, b)'],
    ['empty group inside \\left( \\right)', String.raw`\left({}^s H\right)`, 'lr((""^(s) H))'],
    ['empty group after a plus sign', String.raw`a + {}^2 b`, 'a + ""^(2) b'],
  ]
  const convertScript = [
    'from latex_to_typst import convert_latex',
    'result = []',
    'for latex in data:',
    '    converted = convert_latex(latex)',
    '    result.append({"typst": converted.typst, "error": converted.error})',
  ].join('\n')
  const convertedRun = runPythonScript(python[0], python[1], convertScript, 'convert', cases.map(item => item[1]))
  const converted = Array.isArray(convertedRun.parsed) ? convertedRun.parsed : null
  if (converted === null) {
    ok('converter execution succeeds', false,
      convertedRun.parsed?.fatal ?? convertedRun.stderr.slice(0, 400) ?? String(convertedRun.error?.code ?? convertedRun.status))
  } else {
    for (let index = 0; index < cases.length; index += 1) {
      const [label, latex, expected] = cases[index]
      const got = converted[index]
      ok(`${label}: ${latex}`, got.error === null && got.typst === expected, { expected, got })
    }
    // Explicitly assert the shapes that used to break Typst.
    ok('no result leaves a script hanging on an opening parenthesis or binary sign',
      converted.every(item => !/[(-]\^\(/.test(item.typst ?? '')), converted.map(item => item.typst))
  }

  // --------------------------------------------------------- typst compile
  const findScript = [
    'from typst_runtime import typst_path',
    'result = typst_path()',
  ].join('\n')
  const typstFound = runPythonScript(python[0], python[1], findScript, 'typst')
  const typst = typeof typstFound.parsed === 'string' ? typstFound.parsed.trim() : ''
  if (typst === '' || !existsSync(typst)) {
    skip('typst compile of converted formulas', 'Typst binary not found')
  } else if (converted === null) {
    skip('typst compile of converted formulas', 'converter execution failed')
  } else {
    const head = ['#set page(width: 14cm, height: auto)', '#set text(size: 11pt)', ''].join('\n')
    const goodFile = join(scratch, 'good.typ')
    writeFileSync(goodFile, head + converted.map(item => `$${item.typst}$`).join('\n\n') + '\n', 'utf8')
    const good = run(typst, ['compile', goodFile, join(scratch, 'good.pdf')])
    ok('Typst compiles every converted formula (incl. R({}^sH))',
      good.status === 0 && existsSync(join(scratch, 'good.pdf')), good.stderr.slice(0, 400))
    // Negative control: the text the old guard produced really did fail, so
    // the compile assertion above is not vacuous.
    const badFile = join(scratch, 'bad.typ')
    writeFileSync(badFile, head + '$R(^(s) H)$\n', 'utf8')
    const bad = run(typst, ['compile', badFile, join(scratch, 'bad.pdf')])
    ok('negative control: the old R(^(s) H) output is rejected by Typst',
      bad.status !== 0 && /unexpected hat/i.test(bad.stderr), bad.stderr.slice(0, 200))
  }
}

try { rmSync(scratch, { recursive: true, force: true }) } catch {}
console.log(`\n${checks} checks${skipped > 0 ? `, ${skipped} skipped` : ''}`)
if (failures > 0) {
  console.log(`LATEX TO TYPST FAILED (${failures})`)
  process.exit(1)
}
console.log('latex to typst ok')
