/**
 * Translated reading PDF heading hierarchy.
 *
 *   node test/translation-headings.test.mjs
 *
 * The box-view overlay bolds headings from the cached block rows (size, kind,
 * explicit marks). The translated reading PDF is built from `page-NNN.md`,
 * which is plain joined block text — so bilingual/cover used to print every
 * heading as body text. `tools/translation_headings.py` derives the same
 * `#` marks from the block rows for the reading markdown.
 *
 * Execution checks need Python (skipped or static-only without it). Child
 * processes use file stdio, not pipes, because a confined DSH sandbox rejects
 * pipe handles (the pattern of test/latex-to-typst.test.mjs).
 */
import { spawnSync } from 'node:child_process'
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const modular = readFileSync(join(root, 'tools', 'translation_headings.py'), 'utf8')
const overlay = readFileSync(join(root, 'tools', 'md2overlay_typst.py'), 'utf8')
const md2typst = readFileSync(join(root, 'tools', 'md2typst.py'), 'utf8')
const route = readFileSync(join(root, 'src', 'host', 'routes', 'translation.js'), 'utf8')
const job = readFileSync(join(root, 'src', 'host', 'translate-job.js'), 'utf8')

let checks = 0
let failures = 0
let skipped = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}
function skip(name, why) { skipped += 1; console.log(`SKIP  ${name}  (${why})`) }

ok('one shared heading heuristic module exists', modular.includes('def heading_of(block, md):') && modular.includes('def mark_translated_blocks(blocks):'))
ok('the overlay renderer imports the shared heading heuristic', overlay.includes('from translation_headings import (') && overlay.includes('heading_of,'))
ok('the overlay no longer defines its own heading_of', !overlay.includes('def heading_of(block, md):'))
ok('the rebuild helper renders heading marks from cached blocks', route.includes("'translation_headings.py'") && route.includes('draftText = marked'))
ok('the translation job renders heading marks from cached blocks', job.includes("'translation_headings.py'") && job.includes('markdown = marked'))
ok('the render revision was bumped so old reading PDFs re-render once', /const TRANSLATED_RENDER_REVISION = 'r[2-9]'/.test(route))
ok('the reading PDF opts into compact heading sizes and distinct heading levels',
  route.includes("MATH_DESK_TRANSLATED_READING: '1'") && job.includes("MATH_DESK_TRANSLATED_READING: '1'")
  && md2typst.includes('MATH_DESK_TRANSLATED_READING') && md2typst.includes('size * 1.40')
  && md2typst.includes('size * 1.20') && md2typst.includes('size * 1.08')
  && md2typst.includes('level = min(max(marks, 1), 3)'))
ok('a block that is no heading keeps its markdown unchanged', modular.includes('return md') && modular.includes('return "#" * max(1, min(3, found[0])) + " " + md.lstrip()'))

// ----------------------------------------------------------- python probe
const scratch = mkdtempSync(join(tmpdir(), 'translation-headings-'))
let seq = 0
function run(command, args, { env = process.env, timeout = 30000 } = {}) {
  seq += 1
  const errPath = join(scratch, `stderr-${seq}.txt`)
  const fd = openSync(errPath, 'w')
  try {
    const result = spawnSync(command, args, { stdio: ['ignore', 'ignore', fd], timeout, windowsHide: true, env })
    let stderr = ''
    try { stderr = readFileSync(errPath, 'utf8') } catch {}
    return { status: result.status, error: result.error, stderr }
  } finally {
    closeSync(fd)
  }
}
let python = null
for (const [command, args] of [['python', []], ['python3', []], ['py', ['-3']]]) {
  if (run(command, [...args, '-c', 'import sys; sys.exit(0 if sys.version_info[0] == 3 else 1)'], { timeout: 15000 }).status === 0) { python = [command, args]; break }
}
if (python === null) {
  skip('heading-mark execution', 'no Python 3 found')
} else {
  const blocks = [
    { id: 'h1', md: '第9章', size: 1.6, bbox: [0.1, 0.1, 0.8, 0.05] },
    { id: 'h2', md: '9.1 环 $R(G)$', size: 1.22, bbox: [0.1, 0.16, 0.8, 0.05] },
    { id: 'p', md: '这是正文，不是标题。', size: 1.0, bbox: [0.1, 0.22, 0.8, 0.05] },
    { id: 'size', md: '对 $(i)\\Rightarrow(ii)$ 证明的应用', size: 1.13, bbox: [0.1, 0.28, 0.8, 0.05] },
    { id: 'body', md: '运行中的文字', size: 1.0, bbox: [0.1, 0.34, 0.8, 0.05] },
    { id: 'explicit', md: '## 已经标记的标题', size: 1.0, bbox: [0.1, 0.4, 0.8, 0.05] },
    { id: 'punct', md: '习题。', size: 1.2, bbox: [0.1, 0.46, 0.8, 0.05] },
    { id: 'empty', md: '', size: 1.0, bbox: [0.1, 0.52, 0.8, 0.05] },
  ]
  writeFileSync(join(scratch, 'blocks.json'), JSON.stringify(blocks), 'utf8')
  const scriptPath = join(scratch, 'probe.py')
  writeFileSync(scriptPath, [
    'import json, os, sys, traceback',
    'sys.stdout.reconfigure(encoding="utf-8")',
    'out = {}',
    'try:',
    '    sys.path.insert(0, sys.argv[1])',
    '    from translation_headings import mark_translated_blocks, heading_of, cache_markdown',
    '    blocks = json.load(open(sys.argv[2], encoding="utf-8"))',
    '    out["marked"] = mark_translated_blocks(blocks)',
    '    out["levels"] = [None if heading_of(b, b["md"]) is None else heading_of(b, b["md"])[0] for b in blocks]',
    '    out["cache"] = cache_markdown(sys.argv[3])',
    'except Exception:',
    '    out["fatal"] = traceback.format_exc()',
    'open(sys.argv[4], "w", encoding="utf-8").write(json.dumps(out, ensure_ascii=False))',
  ].join('\n'), 'utf8')
  const cache = join(scratch, 'cache')
  mkdirSync(cache)
  writeFileSync(join(cache, 'page-001.md'), blocks.map(b => b.md).filter(md => md !== '').join('\n\n'), 'utf8')
  writeFileSync(join(cache, 'page-001.blocks.json'), JSON.stringify(blocks), 'utf8')
  writeFileSync(join(cache, 'page-002.md'), '第二页只有整页译文，没有块缓存。', 'utf8')
  writeFileSync(join(cache, 'page-003.md'), '第三页。', 'utf8')
  const outJson = join(scratch, 'out.json')
  const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' }
  const probeRun = run(python[0], [...python[1], scriptPath, join(root, 'tools'), join(scratch, 'blocks.json'), cache, outJson], { env })
  let out = null
  try { out = JSON.parse(readFileSync(outJson, 'utf8')) } catch { out = null }
  if (out === null || out.fatal) {
    ok('heading helper executes', false, out?.fatal ?? probeRun.stderr.slice(0, 300))
  } else {
    const expected = [
      '# 第9章',
      '## 9.1 环 $R(G)$',
      '这是正文，不是标题。',
      '### 对 $(i)\\Rightarrow(ii)$ 证明的应用',
      '运行中的文字',
      '## 已经标记的标题',
      '习题。',
    ].join('\n\n')
    ok('marks: chapter line -> #, section number -> ##, larger short line -> ###', out.marked === expected, { expected, got: out.marked })
    ok('levels: chapter=1, section=2, size-larger short=3, explicit mark=2; body/none untouched', JSON.stringify(out.levels) === JSON.stringify([1, 2, null, 3, null, 2, null, null]), out.levels)
    ok('already-marked block keeps its explicit heading', out.marked.includes('\n\n## 已经标记的标题\n\n'))
    ok('sentence punctuation keeps a short line as body text', out.marked.endsWith('\n\n习题。'), out.marked.slice(-20))
    ok('empty block adds no stray separators', !out.marked.includes('\n\n\n\n') && !out.marked.startsWith('\n'))
    ok('cache markdown joins pages with \\newpage and marks block-backed pages only',
      out.cache.includes('# 第9章\n\n## 9.1') && out.cache.includes('\n\n\\newpage\n\n第二页只有整页译文，没有块缓存。\n\n\\newpage\n\n第三页。'), out.cache.slice(0, 260))
  }
  // CLI prints the same cache markdown and exits 0.
  const cliOut = join(scratch, 'cli-out.md')
  const fd = openSync(cliOut, 'w')
  let cliStatus = -1
  try {
    const r = spawnSync(python[0], [...python[1], join(root, 'tools', 'translation_headings.py'), cache], { stdio: ['ignore', fd, 'ignore'], timeout: 30000, windowsHide: true, env })
    cliStatus = r.status
  } finally { closeSync(fd) }
  let cliText = ''
  try { cliText = readFileSync(cliOut, 'utf8') } catch {}
  ok('CLI prints marked pages for the Host, exit 0', cliStatus === 0 && cliText.includes('# 第9章') && cliText.includes('第三页。'), { cliStatus, head: cliText.slice(0, 60) })

  // md2typst must translate the marks to distinct Typst levels with absolute
  // compact sizes only on the translated-reading path.
  const typProbe = join(scratch, 'typ_probe.py')
  writeFileSync(typProbe, [
    'import json, sys, traceback',
    'out = {}',
    'try:',
    '    sys.path.insert(0, sys.argv[1])',
    '    import md2typst',
    '    pre = md2typst.preamble()',
    '    doc = md2typst.build_document("# H1\\n\\n## H2\\n\\n### H3\\n\\n正文", "", plain=False)',
    '    out = {"pre": pre, "doc": doc}',
    'except Exception:',
    '    out = {"fatal": traceback.format_exc()}',
    'open(sys.argv[2], "w", encoding="utf-8").write(json.dumps(out, ensure_ascii=False))',
  ].join('\n'), 'utf8')
  const typOut = join(scratch, 'typ-out.json')
  const typRun = run(python[0], [...python[1], typProbe, join(root, 'tools'), typOut], {
    env: { ...env, MATH_DESK_TRANSLATED_READING: '1', MATH_DESK_FONTSIZE: '9pt' },
  })
  let typ = null
  try { typ = JSON.parse(readFileSync(typOut, 'utf8')) } catch {}
  if (typ === null || typ.fatal) {
    ok('md2typst translated-reading heading preamble executes', false, typ?.fatal ?? typRun.stderr.slice(0, 300))
  } else {
    ok('translated headings get absolute 12.60/10.80/9.72pt sizes at 9pt body (not 16.13pt)',
      typ.pre.includes('12.60pt') && typ.pre.includes('10.80pt') && typ.pre.includes('9.72pt')
      && !typ.pre.includes('size: 1.28em'), typ.pre.match(/text\(size: [0-9.]+pt, weight: "bold"[^\n]*/g))
    ok('markdown # / ## / ### become distinct Typst heading levels 1 / 2 / 3 for translated readings',
      /^= H1$/m.test(typ.doc) && /^== H2$/m.test(typ.doc) && /^=== H3$/m.test(typ.doc), typ.doc.split('\n').filter(l => l.startsWith('=')))
  }
}

try { rmSync(scratch, { recursive: true, force: true }) } catch {}
console.log(`\n${checks} checks${skipped > 0 ? `, ${skipped} skipped` : ''}`)
if (failures > 0) { console.log(`TRANSLATION HEADINGS FAILED (${failures})`); process.exit(1) }
console.log('translation headings ok')
