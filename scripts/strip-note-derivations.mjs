/**
 * One-off cleanup: take the retired 推导 / 习题 blocks out of a library's notebooks.
 *
 * 2026-12-14, at the user's request: a note generation used to write a
 * `guide-derivation` under every theorem ("按例子的证明") and an `exercise` card
 * under every exercise address, so a chapter's notes read as a wall of 推导/解
 * callouts. Both types are retired — the task no longer asks for them, no longer
 * stores them, and the note page no longer prints them — and this script removes
 * the ones already on disk.
 *
 *   node scripts/strip-note-derivations.mjs                 # dry run (default)
 *   node scripts/strip-note-derivations.mjs --write         # apply, with a backup
 *   node scripts/strip-note-derivations.mjs --library D:\...\数学文件拆分稿 --write
 *
 * The library defaults to the active one in `~/.dsh/pdfdesk/libraries.json`.
 * A changed file is copied to `<code>.json.bak-<stamp>` beside it before it is
 * written through the store (atomic replace, same normalisation the Host uses),
 * so the `.bak-` copies are never picked up by a later run.
 * @module dsh-pdf-workbench/scripts/strip-note-derivations
 */
import { copyFile, readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { notebookFile, stripRetiredBlocks, writeNotebook } from '../src/host/stores/notebook.js'

/** The active library's root, or '' when the config cannot be read. */
async function activeLibraryDir() {
  const file = join(homedir(), '.dsh', 'pdfdesk', 'libraries.json')
  let config
  try {
    config = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return ''
  }
  const items = Array.isArray(config?.items) ? config.items : []
  const active = items.find(item => item?.id === config?.activeId) ?? items[0]
  return typeof active?.libraryDir === 'string' ? active.libraryDir : ''
}

/**
 * Every notebook file under one library.
 * @param {string} libraryDir - the library root.
 * @returns {Promise<Array<{ book: string, code: string, file: string }>>} the files.
 */
async function notebookFiles(libraryDir) {
  const root = join(libraryDir, '.pdfdesk', 'notebook')
  const found = []
  let books
  try {
    books = await readdir(root, { withFileTypes: true })
  } catch {
    return found
  }
  for (const book of books) {
    if (!book.isDirectory()) continue
    let entries
    try {
      entries = await readdir(join(root, book.name), { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const file = notebookFile({ libraryDir }, book.name, entry.name.slice(0, -5))
      if (file !== '') found.push({ book: book.name, code: entry.name.slice(0, -5), file })
    }
  }
  return found
}

/**
 * Clean one notebook file.
 * @param {{ book: string, code: string, file: string }} target - the file.
 * @param {string} libraryDir - the library root.
 * @param {boolean} write - whether to apply.
 * @param {string} stamp - the backup suffix.
 * @returns {Promise<{ blocks: number, cards: number, written: boolean }>} what happened.
 */
async function cleanFile(target, libraryDir, write, stamp) {
  const info = await stat(target.file).catch(() => null)
  if (info === null || info.size === 0) return { blocks: 0, cards: 0, written: false }
  let raw
  try {
    raw = JSON.parse(await readFile(target.file, 'utf8'))
  } catch {
    console.log(`  跳过（读不成 JSON）：${target.book}/${target.code}`)
    return { blocks: 0, cards: 0, written: false }
  }
  if (raw?.format !== 1) return { blocks: 0, cards: 0, written: false }
  // The same decision retired the cards written *at* an exercise address: 习题
  // belong on their 「习题一」 product page, so a note card there is a leftover.
  const cleaned = stripRetiredBlocks(raw, {
    dropAddress: card => /^thm-exr-/u.test(typeof card?.address === 'string' ? card.address : ''),
  })
  if (cleaned.blocks === 0 && cleaned.cards === 0) return { blocks: 0, cards: 0, written: false }
  const summary = `${target.book}/${target.code}：删 ${cleaned.blocks} 块${cleaned.cards > 0 ? `、${cleaned.cards} 张空卡` : ''}`
  if (!write) {
    console.log(`  会改 ${summary}`)
    return { blocks: cleaned.blocks, cards: cleaned.cards, written: false }
  }
  await copyFile(target.file, `${target.file}.bak-${stamp}`)
  await writeNotebook({ libraryDir }, target.book, target.code, cleaned.notebook)
  console.log(`  已改 ${summary}`)
  return { blocks: cleaned.blocks, cards: cleaned.cards, written: true }
}

/** Read `--library <dir>` / `--write` and run. */
async function main() {
  const argv = process.argv.slice(2)
  const write = argv.includes('--write')
  const libraryFlag = argv.indexOf('--library')
  const libraryDir = libraryFlag >= 0 ? String(argv[libraryFlag + 1] ?? '') : await activeLibraryDir()
  if (libraryDir === '') {
    console.error('找不到书库：用 --library <目录> 指定')
    process.exitCode = 1
    return
  }
  const files = await notebookFiles(libraryDir)
  console.log(`${libraryDir}：${files.length} 个笔记本文件${write ? '（写入）' : '（试跑，加 --write 才写）'}`)
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  let blocks = 0
  let cards = 0
  let written = 0
  for (const target of files) {
    const result = await cleanFile(target, libraryDir, write, stamp)
    blocks += result.blocks
    cards += result.cards
    if (result.written) written += 1
  }
  console.log(`合计：${blocks} 块、${cards} 张空卡；${write ? `写入 ${written} 个文件（备份 *.bak-${stamp}）` : '未写入任何文件'}`)
}

void main().catch(error => {
  console.error(String(error !== null && typeof error === 'object' && error.message !== undefined ? error.message : error))
  process.exitCode = 1
})
