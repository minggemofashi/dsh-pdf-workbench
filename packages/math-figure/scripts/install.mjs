#!/usr/bin/env node
/**
 * Optional drawing toolkit for math-figure.
 *
 *   node scripts/install.mjs [--typst <path>] [--uninstall]
 *
 * Nothing here is required: figures already render with any Typst found on the
 * machine. Installing picks one verified binary, records it in
 * `~/.dsh/math-figure/toolkit.json`, and that lets `figure_render` rasterize at a
 * higher density and know the exact version it draws with. Later slices add the
 * function-plot runtime (matplotlib in its own venv) to this same marker.
 *
 * Exit codes: 0 installed, 1 nothing to install (no Typst found; instructions
 * printed), 2 usage error.
 */
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { figuresRoot, findTypst } from '../src/rasterize.js'
import { RUNTIME_MARKER } from '../src/runtime.js'

/**
 * Read one flag's value.
 * @param {string[]} argv - arguments.
 * @param {string} name - flag name.
 * @returns {string} the value or ''.
 */
function flagValue(argv, name) {
  const index = argv.indexOf(name)
  if (index < 0 || index + 1 >= argv.length) return ''
  return argv[index + 1]
}

/**
 * Run `typst --version` writing output to files (no pipes under a sandbox).
 * @param {string} binary - Typst path.
 * @returns {{ ok: boolean, version: string, detail: string }} the probe.
 */
function probe(binary) {
  const work = join(figuresRoot(), 'install-probe')
  mkdirSync(work, { recursive: true })
  const outLog = join(work, 'stdout.log')
  const errLog = join(work, 'stderr.log')
  const outFd = openSync(outLog, 'w')
  const errFd = openSync(errLog, 'w')
  let result
  try {
    result = spawnSync(binary, ['--version'], {
      stdio: ['ignore', outFd, errFd],
      timeout: 30000,
      windowsHide: true,
    })
  } finally {
    closeSync(outFd)
    closeSync(errFd)
  }
  const stdout = existsSync(outLog) ? readFileSync(outLog, 'utf8') : ''
  const stderr = existsSync(errLog) ? readFileSync(errLog, 'utf8') : ''
  rmSync(work, { recursive: true, force: true })
  if (result.error !== undefined && result.error !== null) {
    return { ok: false, version: '', detail: String(result.error.message ?? result.error) }
  }
  if (result.status !== 0) {
    return { ok: false, version: '', detail: (stderr || stdout).trim().slice(-300) || `退出码 ${result.status}` }
  }
  const match = /(\d+\.\d+\.\d+)/u.exec(stdout)
  return { ok: true, version: match === null ? stdout.trim() : match[1], detail: '' }
}

const argv = process.argv.slice(2)
if (argv.includes('--help') || argv.includes('-h')) {
  console.log('用法：node scripts/install.mjs [--typst <typst.exe>] [--uninstall]')
  process.exit(0)
}

const root = figuresRoot()
const marker = join(root, RUNTIME_MARKER)

if (argv.includes('--uninstall')) {
  rmSync(marker, { force: true })
  console.log(`已移除可选绘图工具包标记：${marker}`)
  console.log('画图本身不受影响；只是回到“用本机找到的 Typst、192 dpi”。')
  process.exit(0)
}

const explicit = flagValue(argv, '--typst')
const typst = findTypst(explicit === '' ? undefined : explicit)
if (typst === '') {
  console.error('没有找到 Typst，可选工具包未安装（画图仍可用，只是不内联出图）。')
  console.error('任选一种方式后再运行本脚本：')
  console.error('  1) winget install --id Typst.Typst')
  console.error('  2) 把 typst.exe 放到 %LOCALAPPDATA%\\dsh-pdf-workbench\\typst\\ 或 ~/.dsh/math-figure/typst/')
  console.error('  3) node scripts/install.mjs --typst "D:\\path\\to\\typst.exe"')
  process.exit(1)
}

const probed = probe(typst)
if (!probed.ok) {
  console.error(`Typst 无法运行（${typst}）：${probed.detail}`)
  process.exit(1)
}

mkdirSync(root, { recursive: true })
writeFileSync(
  marker,
  `${JSON.stringify({
    format: 1,
    ready: true,
    quality: 'high',
    typst,
    version: probed.version,
    installedAt: Date.now(),
  }, null, 2)}\n`,
  'utf8',
)
console.log(`可选绘图工具包已就绪：Typst ${probed.version}`)
console.log(`  二进制：${typst}`)
console.log(`  标记：${marker}`)
console.log('效果：出图分辨率提高到 288 dpi；之后函数图象也会用这个标记里的运行时。')
