/**
 * `pdfdesk_split`: a split-session tool whose writes run in the Host.
 *
 *   node test/split-tool.test.mjs
 *
 * It must reject arbitrary libraries, paths outside this library, and direct
 * `--library` overrides; it must pass the role's normal CLI arguments to the
 * installed book_intake.py and preserve a nonzero doctor/plan exit status.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createPdfdeskSplitTool, SPLIT_TOOL_NAME, validateSplitArgs } from '../src/host/split-tool.js'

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
function fails(fn, part) {
  try { fn(); return false } catch (error) { return String(error.message).includes(part) }
}

const root = await mkdtemp(join(tmpdir(), 'pdfdesk-split-tool-'))
try {
  const lib = join(root, 'lib')
  const fragment = join(lib, '分片')
  const book = join(fragment, '书A')
  const whole = join(lib, '整本', '书A.pdf')
  const map = join(lib, '缓存', '_heads', '书A-map.json')
  const second = join(root, 'libB')
  const secondBook = join(second, '分片', '书B')
  const nestedLibrary = join(lib, 'nested-lib')
  const nestedBook = join(nestedLibrary, '分片', '书N')
  const outside = join(root, 'outside.pdf')
  await mkdir(book, { recursive: true })
  await mkdir(join(lib, '整本'), { recursive: true })
  await mkdir(join(lib, '缓存', '_heads'), { recursive: true })
  await mkdir(secondBook, { recursive: true })
  await mkdir(nestedBook, { recursive: true })
  await writeFile(whole, 'fixture', 'utf8')
  await writeFile(map, '{}', 'utf8')
  await writeFile(outside, 'fixture', 'utf8')

  const library = { libraryDir: lib, fragmentDir: fragment, id: 'lib-test', name: '测试书库' }
  const otherLibrary = { libraryDir: second, fragmentDir: join(second, '分片'), id: 'lib-other', name: '另一书库' }
  const session = { header: { cwd: lib } }

  ok('forces the current library instead of trusting the model',
    validateSplitArgs(['--pending'], library, lib).join('|') === ['--pending', '--library', lib].join('|'))
  ok('resolves a relative book directory to the verified absolute path before Python sees it',
    validateSplitArgs([join('分片', '书A'), '--json'], library, lib)[0] === book)
  ok('accepts the whole PDF and a map inside this library',
    validateSplitArgs([whole, '--split-chapters', '--map', map, '--apply'], library, lib)[0] === whole)
  ok('resolves relative --whole and --map arguments before handing them to the Host child',
    validateSplitArgs([join('整本', '书A.pdf'), '--whole', join('缓存', '_heads', '书A-map.json')], library, lib)[0] === whole
    && validateSplitArgs([join('整本', '书A.pdf'), '--whole', join('缓存', '_heads', '书A-map.json')], library, lib)[2] === map)
  ok('rejects an explicit --library override',
    fails(() => validateSplitArgs(['--library', outside], library, lib), '不能传 --library'))
  ok('rejects an input path outside the library',
    fails(() => validateSplitArgs([outside, '--json'], library, lib), '只能指向当前书库目录'))
  ok('rejects a map outside the library',
    fails(() => validateSplitArgs([book, '--map', outside, '--apply'], library, lib), '只能指向当前书库目录'))
  ok('rejects another library’s book even when its path is accessible',
    fails(() => validateSplitArgs([secondBook, '--json'], library, lib), '只能指向当前书库目录')
    && fails(() => validateSplitArgs([join('..', 'libB', '分片', '书B'), '--json'], library, lib), '只能指向当前书库目录'))
  const nestedOther = { libraryDir: nestedLibrary, fragmentDir: join(nestedLibrary, '分片'), id: 'lib-nested', name: '嵌套书库' }
  ok('rejects a foreign library nested inside the current root instead of treating it as ordinary current-library data',
    fails(() => validateSplitArgs([nestedBook, '--json'], library, lib, [otherLibrary, nestedOther]), '只能指向当前书库目录'))
  ok('fails closed when two registrations share the same writable directory',
    fails(() => validateSplitArgs([book, '--json'], library, lib, [{ ...library, id: 'duplicate' }]), '只能指向当前书库目录'))
  ok('rejects unknown flags and missing values',
    fails(() => validateSplitArgs(['--write-anywhere'], library, lib), '不支持的参数')
    && fails(() => validateSplitArgs(['--map'], library, lib), '需要一个值'))
  ok('rejects more than one positional path',
    fails(() => validateSplitArgs([book, whole], library, lib), '一次只能给一个'))

  let calls = []
  let lastCwd = ''
  const tool = createPdfdeskSplitTool({
    config: { toolsDir: join(root, 'tools') },
    libraries: { list: async () => ({ items: [library] }) },
    applies: async sessionId => sessionId === 'split-session',
    sessionOf: sessionId => sessionId === 'split-session' ? session : null,
    run: async (args, cwd) => {
      calls.push(args)
      lastCwd = cwd
      return { exitCode: 2, stdout: 'MISS PyMuPDF\n', stderr: '' }
    },
  })
  ok('registers under the pdfdesk_split model-facing name and exposes args only',
    tool.name === SPLIT_TOOL_NAME && tool.parameters.required.join(',') === 'args'
    && Object.keys(tool.parameters.properties).join(',') === 'args')
  const result = await tool.execute({ args: ['--doctor'] }, { agent: { id: 'split-session' } })
  ok('executes in the Host with the library forced and keeps the CLI stdout on exit 2',
    calls.length === 1 && calls[0].join('|') === ['--doctor', '--library', lib].join('|')
    && lastCwd === lib && result.ok === false && result.exitCode === 2 && result.stdout.includes('MISS PyMuPDF'),
    { calls, result })
  const denied = await tool.execute({ args: ['--pending'] }, { agent: { id: 'other-session' } }).then(() => '', error => error.message)
  ok('refuses to execute for a non-split session', denied.includes('只在拆书会话里可用'), denied)
  const noLibrary = createPdfdeskSplitTool({
    config: { toolsDir: join(root, 'tools') },
    libraries: { list: async () => ({ items: [] }) },
    applies: async () => true,
    sessionOf: () => session,
    run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
  })
  const orphan = await noLibrary.execute({ args: ['--pending'] }, { agent: { id: 'split-session' } }).then(() => '', error => error.message)
  ok('does not fall back to a globally active library when the session cwd is not registered',
    orphan.includes('不属于一个已登记的书库'), orphan)
  const duplicateRegistration = createPdfdeskSplitTool({
    config: { toolsDir: join(root, 'tools') },
    libraries: { list: async () => ({ items: [library, { ...library, id: 'lib-duplicate' }] }) },
    applies: async () => true,
    sessionOf: () => session,
    run: async () => ({ exitCode: 0, stdout: '', stderr: '' }),
  })
  const ambiguous = await duplicateRegistration.execute({ args: ['--pending'] }, { agent: { id: 'split-session' } }).then(() => '', error => error.message)
  ok('refuses a session whose cwd is claimed by two library registrations',
    ambiguous.includes('匹配到多个登记书库'), ambiguous)

  const sessionA = { header: { cwd: lib } }
  const sessionB = { header: { cwd: second } }
  const callsA = []
  const callsB = []
  const both = createPdfdeskSplitTool({
    config: { toolsDir: join(root, 'tools') },
    libraries: { list: async () => ({ items: [library, otherLibrary] }) },
    applies: async () => true,
    sessionOf: id => id === 'session-a' ? sessionA : sessionB,
    run: async args => {
      await new Promise(done => setTimeout(done, 5))
      const target = args[args.indexOf('--library') + 1]
      if (target === lib) callsA.push(args)
      else if (target === second) callsB.push(args)
      return { exitCode: 0, stdout: target, stderr: '' }
    },
  })
  const [fromA, fromB] = await Promise.all([
    both.execute({ args: ['--pending'] }, { agent: { id: 'session-a' } }),
    both.execute({ args: ['--pending'] }, { agent: { id: 'session-b' } }),
  ])
  ok('two concurrent split sessions stay on their own libraries',
    fromA.stdout === lib && fromB.stdout === second && callsA.length === 1 && callsB.length === 1
    && callsA[0].includes(lib) && !callsA[0].includes(second)
    && callsB[0].includes(second) && !callsB[0].includes(lib),
    { fromA, fromB, callsA, callsB })

  const real = createPdfdeskSplitTool({
    config: { toolsDir: fileURLToPath(new URL('../tools/', import.meta.url)) },
    libraries: { list: async () => ({ items: [library] }) },
    applies: async () => true,
    sessionOf: () => session,
  })
  const realResult = await real.execute({ args: ['--pending', '--json'] }, { agent: { id: 'split-session' } })
  let pending = null
  try { pending = JSON.parse(realResult.stdout) } catch { /* asserted below */ }
  ok('the default Host runner executes the real book_intake.py and returns its JSON stdout',
    realResult.exitCode === 0 && pending !== null && pending.library === lib && Array.isArray(pending.pending),
    realResult)
} finally {
  await rm(root, { recursive: true, force: true })
}

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exit(1)
console.log('split tool ok')
