/**
 * Split toolkit deployment and preflight scope.
 *
 *   node test/split-toolkit.test.mjs
 *
 * - wrappers are generated for this machine (portable toolkit first), not
 *   shipped with one developer's absolute DSH runtime paths;
 * - --doctor checks only writable locations owned by this library: 分片/整本/
 *   缓存. The legacy 书库 shelf is a read-only source lookup, so it must not
 *   require adding its whole parent directory to the workspace;
 * - a junction's real path is clean copyable text (the link marker stays a
 *   separate JSON field), never a filename with “（链接）” glued onto it.
 */
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { installToolkit, TOOLKIT_FILES, TOOLKIT_WRAPPERS } from '../src/host/toolkit.js'

const repo = fileURLToPath(new URL('../', import.meta.url))
let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) console.log(`PASS  ${name}`)
  else {
    failures += 1
    console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
  }
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-split-toolkit-'))
try {
  /* ------------------------------------------------ portable wrappers -- */
  const sourceTools = join(root, 'source-tools')
  const library = join(root, 'library')
  await mkdir(sourceTools)
  await writeFile(join(sourceTools, 'split-role.md'), 'ROLE', 'utf8')
  await writeFile(join(sourceTools, 'book_intake.py'), '# fixture\n', 'utf8')
  const result = await installToolkit(sourceTools, library)
  const pyCmd = await readFile(join(result.dir, 'py.cmd'), 'utf8')
  const nodeCmd = await readFile(join(result.dir, 'node.cmd'), 'utf8')
  ok('the installer still counts copied sources plus the two generated launchers',
    result.copied === 4, result)
  ok('py.cmd is self-contained for this user, prefers the persistent plugin toolkit, and has no developer absolute path',
    pyCmd === TOOLKIT_WRAPPERS['py.cmd'] && pyCmd.includes('%LOCALAPPDATA%\\dsh-pdf-workbench\\python\\python.exe')
    && pyCmd.includes('MATH_DESK_PYTHON') && pyCmd.includes('dsh-runtimes') && !pyCmd.includes('18346'),
    pyCmd)
  ok('node.cmd is generated too and has no developer absolute path',
    nodeCmd === TOOLKIT_WRAPPERS['node.cmd'] && nodeCmd.includes('dsh-runtimes') && !nodeCmd.includes('18346'), nodeCmd)
  ok('machine-specific wrappers are not treated as release files to copy',
    !TOOLKIT_FILES.includes('py.cmd') && !TOOLKIT_FILES.includes('node.cmd'), TOOLKIT_FILES)

  /* -------------------------------------------------------- doctor scope -- */
  const fragmentTarget = join(root, 'fragment-target')
  const doctorLib = join(root, 'doctor-library')
  await mkdir(fragmentTarget)
  await mkdir(doctorLib)
  await mkdir(join(doctorLib, '整本'))
  await mkdir(join(doctorLib, '缓存'))
  await mkdir(join(doctorLib, '书库'))
  await symlink(fragmentTarget, join(doctorLib, '分片'), 'junction')

  const candidates = [
    process.env.MATH_DESK_PYTHON,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'dsh-pdf-workbench', 'python', 'python.exe') : '',
    process.env.USERPROFILE ? join(process.env.USERPROFILE, '.dsh', 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'python.exe') : '',
    'python',
  ].filter(Boolean)
  let python = ''
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8', timeout: 10000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
    if (probe.status === 0) { python = candidate; break }
  }
  ok('a Python runtime is available to execute the read-only doctor fixture', python !== '', candidates)
  if (python !== '') {
    const ast = spawnSync(python, ['-c', 'import ast, collections, json, sys; tree = ast.parse(open(sys.argv[1], encoding="utf-8").read()); names = [node.name for node in tree.body if isinstance(node, ast.FunctionDef)]; print(json.dumps([name for name, count in collections.Counter(names).items() if count > 1]))', join(repo, 'tools', 'book_intake.py')], {
      encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    })
    ok('no top-level function silently shadows another implementation',
      ast.status === 0 && ast.stdout.trim() === '[]', { status: ast.status, stdout: ast.stdout, stderr: ast.stderr })

    const run = spawnSync(python, [join(repo, 'tools', 'book_intake.py'), '--doctor', '--library', doctorLib, '--json'], {
      encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    })
    let report = null
    try { report = JSON.parse(run.stdout) } catch { /* reported below */ }
    ok('doctor emits parseable JSON from the fixture library', run.status === 0 && report !== null, { status: run.status, stderr: run.stderr, stdout: run.stdout })
    const rows = Array.isArray(report?.rows) ? report.rows : []
    const writable = rows.filter(row => String(row.item).startsWith('write '))
    ok('doctor checks only the current library’s writable folders: 分片/整本/缓存',
      writable.map(row => row.item).sort().join('|') === ['write 分片', 'write 整本', 'write 缓存'].sort().join('|'), writable)
    ok('the read-only legacy 书库 source shelf is never a write requirement',
      rows.every(row => row.item !== 'write 书库') && !run.stdout.includes('write 书库'), rows)
    const linked = rows.find(row => row.item === 'write 分片')
    ok('a junction row gives the clean real path as copyable detail, with link metadata separate',
      linked?.detail === fragmentTarget && linked?.linked === true && linked?.via === join(doctorLib, '分片')
      && !linked.detail.includes('（链接）'), linked)
    ok('human-facing rows do not glue the link suffix onto any path', !run.stdout.includes('（链接）'), run.stdout)

    const planLib = join(root, 'plan-library')
    const bookDir = join(planLib, '分片', '测试书')
    await mkdir(bookDir, { recursive: true })
    await mkdir(join(planLib, '整本'))
    await mkdir(join(planLib, '缓存'))
    await writeFile(join(bookDir, 'test_p001-002.pdf'), 'not a real pdf: plan must not reach PDF parsing here', 'utf8')
    await writeFile(join(bookDir, 'test_p003-004.pdf'), 'not a real pdf either', 'utf8')
    await writeFile(join(bookDir, 'test_p005-006.pdf'), 'not a real pdf for a map-only fixture', 'utf8')
    const plan = spawnSync(python, [join(repo, 'tools', 'book_intake.py'), '--plan', '--library', planLib, '--json'], {
      encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    })
    let planReport = null
    try { planReport = JSON.parse(plan.stdout) } catch { /* reported below */ }
    ok('--plan reaches the three-argument whole-source finder and does not report the old TypeError',
      plan.status === 0 && planReport !== null && Array.isArray(planReport.books) && planReport.books.length === 1
      && !plan.stdout.includes('whole_candidates() takes 1 positional argument'),
      { status: plan.status, stderr: plan.stderr, stdout: plan.stdout })

    const single = spawnSync(python, [join(repo, 'tools', 'book_intake.py'), bookDir, '--json'], {
      encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    })
    let singleReport = null
    try { singleReport = JSON.parse(single.stdout) } catch { /* reported below */ }
    ok('single-book --json reaches the same finder and returns a report instead of a TypeError',
      singleReport !== null && typeof singleReport.book === 'string' && singleReport.book !== ''
      && !single.stdout.includes('whole_candidates() takes 1 positional argument'),
      { status: single.status, stderr: single.stderr, stdout: single.stdout })

    const chapterMap = join(planLib, 'chapter-map.json')
    await writeFile(chapterMap, JSON.stringify({
      book: '测试书',
      chapters: [
        { from: 1, to: 2, code: 'c01', label: '第一章 模型与现实' },
        { from: 3, to: 4, code: 'c02', label: '第二章_数论' },
        { from: 5, to: 6, code: 'c99', label: '后记' },
      ],
    }), 'utf8')
    const mapped = spawnSync(python, [join(repo, 'tools', 'book_intake.py'), bookDir, '--map', chapterMap, '--library', planLib, '--json'], {
      encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    })
    let mappedReport = null
    try { mappedReport = JSON.parse(mapped.stdout) } catch { /* reported below */ }
    ok('map labels keep the source’s chapter ordinal and normalize it consistently',
      mappedReport !== null
      && mappedReport.chapters?.[0]?.label === '第一章_模型与现实'
      && mappedReport.chapters?.[1]?.label === '第二章_数论'
      && mappedReport.chapters?.[2]?.label === '后记',
      { status: mapped.status, stderr: mapped.stderr, stdout: mapped.stdout, report: mappedReport })
  }
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
console.log('split toolkit ok')
