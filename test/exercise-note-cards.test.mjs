/**
 * Auto-created per-problem exercise cards (2026-12-17).
 *
 *   node test/exercise-note-cards.test.mjs
 *
 * Once an exercise HTML page exists, each covered problem gets one linked
 * `exercise` card in the chapter notebook. The sync is pure, idempotent and
 * additive: reader blocks, titles, kinds and prune state stay untouched. Once
 * every problem of a group has its card, the projection prints one 习题 callout
 * per problem (linking to its position in the product) instead of the legacy
 * one-row group card.
 */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  exerciseCardBlock,
  syncExerciseCardsInNotebook,
  syncExerciseNoteCards,
} from '../src/host/exercise-note-cards.js'
import { projectNoteDocument } from '../src/host/note-projection.js'
import { renderNoteCover } from '../src/host/note-cover.js'
import { renderMarkdownHtml } from '../src/host/html-render.js'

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

function baseNotebook() {
  return { format: 1, version: 1, book: '书', code: 'c01', updatedAt: 0, cards: [], prune: [] }
}

function baseSource() {
  return {
    format: 1, version: 1, book: '书', code: 'c01', provider: 'text', updatedAt: 1, parserVersion: 1,
    sections: [{ id: 's-1', number: '1', title: '线性方程', page: 1, order: 0 }],
    theorems: [
      { id: 'thm-exr-1', kind: 'exr', number: '1', title: '', page: 16, pageEnd: 16, statement: '第一题。', proofId: '' },
      { id: 'thm-exr-2', kind: 'exr', number: '2', title: '', page: 16, pageEnd: 16, statement: '第二题。', proofId: '' },
    ],
    proofs: [], figures: [], tables: [],
  }
}

const stem = '书 第一章 线性方程 习题二 解答'
const product = {
  stem,
  label: '习题二',
  addresses: ['thm-exr-1', 'thm-exr-2'],
  problems: [
    { address: 'thm-exr-1', number: '1', page: 16, title: '', statement: '第一题。' },
    { address: 'thm-exr-2', number: '2', page: 16, title: '', statement: '第二题。' },
  ],
}

/* ------------------------------------------------------------- sync -- */
{
  const firstBlock = exerciseCardBlock(product, product.problems[0], 0)
  ok('the generated block is the existing exercise link shape',
    firstBlock.type === 'exercise' && firstBlock.title === '习题二 · 第 1 题'
    && firstBlock.text === '打开《习题二 解答》第 1 题' && firstBlock.link === stem, firstBlock)
  const first = syncExerciseCardsInNotebook(baseNotebook(), [product], 1000)
  ok('each problem gets its own linked exercise card at its own address',
    first.changed === true && first.notebook.cards.length === 2
    && first.notebook.cards[0].address === 'thm-exr-1' && first.notebook.cards[0].kind === 'exercise'
    && first.notebook.cards[0].title === '习题二 · 第 1 题'
    && first.notebook.cards[0].blocks[0].type === 'exercise'
    && first.notebook.cards[0].blocks[0].link === stem
    && first.notebook.cards[1].address === 'thm-exr-2'
    && first.notebook.cards[1].blocks[0].title === '习题二 · 第 2 题', first.notebook)
  ok('the card keeps the printed page and block createdAt',
    first.notebook.cards[0].page === 16 && first.notebook.cards[0].blocks[0].createdAt === 1000)
  const second = syncExerciseCardsInNotebook(first.notebook, [product], 2000)
  ok('a second sync is byte-stable and does not add duplicate blocks',
    second.changed === false && second.notebook.updatedAt === 1000
    && second.notebook.cards[0].blocks.length === 1
    && second.notebook.cards[0].blocks[0].id === first.notebook.cards[0].blocks[0].id)
}

{
  const readerCard = {
    id: 'card-thm-exr-1', address: 'thm-exr-1', kind: 'qa', title: '读者的问题', page: 14, hidden: false, deletedAt: null,
    blocks: [{ id: 'blk-1', type: 'qa', text: '我自己的答疑', fields: { question: '为什么？' }, createdAt: 5 }],
  }
  const oldExercise = {
    id: 'blk-2', type: 'exercise', title: '旧标题', text: '旧正文', link: stem, createdAt: 6,
  }
  const notebook = { ...baseNotebook(), updatedAt: 10, cards: [{ ...readerCard, blocks: [...readerCard.blocks, oldExercise] }] }
  const result = syncExerciseCardsInNotebook(notebook, [product], 3000)
  const card = result.notebook.cards[0]
  ok('existing card kind/title/other blocks and prune fields survive',
    result.changed === true && card.kind === 'qa' && card.title === '读者的问题' && card.page === 14
    && card.blocks.length === 2 && card.blocks[0].type === 'qa' && card.blocks[0].text === '我自己的答疑'
    && card.deletedAt === null && card.hidden === false)
  ok('a matching old exercise block is refreshed in place, keeping its id and createdAt',
    card.blocks[1].id === 'blk-2' && card.blocks[1].title === '习题二 · 第 1 题'
    && card.blocks[1].text === '打开《习题二 解答》第 1 题' && card.blocks[1].createdAt === 6)
}

/* ---------------------------------------------------- HTML-ready gate -- */
{
  const root = await mkdtemp(join(tmpdir(), 'pdfdesk-exr-cards-'))
  try {
    const library = { libraryDir: root, artifactDir: join(root, 'out') }
    const nbPath = join(root, '.pdfdesk', 'notebook', '书', 'c01.json')
    await mkdir(join(root, '.pdfdesk', 'notebook', '书'), { recursive: true })
    await writeFile(nbPath, JSON.stringify(baseNotebook()), 'utf8')
    const noHtml = await syncExerciseNoteCards({
      library, book: '书', code: 'c01', source: baseSource(), products: [product],
    })
    ok('markdown-only discovery does not create cards before HTML exists',
      noHtml.changed === false && JSON.parse(await readFile(nbPath, 'utf8')).cards.length === 0)
    const dir = join(root, 'out', '书', 'c01')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, `${stem}.html`), '<!doctype html>', 'utf8')
    const ready = await syncExerciseNoteCards({
      library, book: '书', code: 'c01', source: baseSource(), products: [product], now: 4000,
    })
    const saved = JSON.parse(await readFile(nbPath, 'utf8'))
    ok('once the exercise HTML exists, the chapter notebook gains one card per problem',
      ready.changed === true && saved.cards.length === 2
      && saved.cards[0].blocks[0].link === stem && saved.cards[1].address === 'thm-exr-2')
    const again = await syncExerciseNoteCards({
      library, book: '书', code: 'c01', source: baseSource(), products: [product], now: 5000,
    })
    ok('a repeat discovery read is idempotent', again.changed === false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

/* ------------------------------------------- projection: per problem -- */
{
  const notebook = syncExerciseCardsInNotebook(baseNotebook(), [product], 1000).notebook
  const source = baseSource()
  const projected = projectNoteDocument(notebook, source, {
    view: 'full', skeleton: true,
    exercises: [{ stem, label: '习题二', addresses: product.addresses }],
  })
  ok('the legacy group-row-only body is replaced by one 习题 callout per problem',
    projected.markdown.includes('> [!习题] 习题二 · 第 1 题\n> 打开《习题二 解答》第 1 题')
    && projected.markdown.includes('> [!习题] 习题二 · 第 2 题\n> 打开《习题二 解答》第 2 题')
    && !/^> \[!习题\] 习题二 · 第 16 页$/mu.test(projected.markdown), projected.markdown)
  const links = projected.callouts.filter(item => item.link === stem)
  ok('each rendered problem is its own linked card at its own address',
    links.length === 2 && links[0].address === 'thm-exr-1' && links[1].address === 'thm-exr-2'
    && links[0].anchorId === true && links[1].anchorId === true, links)
  ok('the explicit TOC lists one anchored entry per problem',
    projected.toc.filter(item => item.label === '习题二 · 第 1 题').length === 1
    && projected.toc.filter(item => item.label === '习题二 · 第 2 题').length === 1
    && projected.toc.find(item => item.label === '习题二 · 第 1 题').anchor === 'addr-thm-exr-1')
  ok('without the linked blocks the older one-row group fallback still renders',
    projectNoteDocument(baseNotebook(), source, {
      view: 'full', skeleton: true,
      exercises: [{ stem, label: '习题二', addresses: product.addresses }],
    }).markdown.includes('> [!习题] 习题二 · 第 16 页\n> 打开《习题二 解答》'))
  const cover = await renderNoteCover({ book: '书', code: 'c01', chapterTitle: '第一章 线性方程', cover: projected.cover })
  const html = await renderMarkdownHtml(projected.markdown, {
    title: '笔记', callouts: projected.callouts, tocEntries: projected.toc, sectionActions: projected.sections,
    note: true, bridge: true, tocOpen: false, coverHtml: cover.html, coverCss: cover.css,
    noteReader: { cover: projected.cover, toc: projected.toc, sections: projected.sections },
  })
  const cardStart = html.indexOf('id="addr-thm-exr-1"')
  const cardEnd = html.indexOf('</div>', cardStart)
  const cardHtml = cardStart < 0 ? '' : html.slice(cardStart, cardEnd)
  ok('rendered per-problem cards link to their own product question without a solve circle or extra entry buttons',
    cardHtml.includes('data-pdfdesk-action="open-exercise"') && cardHtml.includes(`data-pdfdesk-link="${stem}"`)
    && cardHtml.includes('习题二 · 第 1 题') && !cardHtml.includes('exercise-solve')
    && !cardHtml.includes('按例子的证明') && !cardHtml.includes('生成习题') && !cardHtml.includes('pdfdesk-act-block'),
  cardHtml.slice(0, 900))
  ok('the reading shell injects the explicit 跳转原文 button for every exercise card',
    html.includes('data-reader-jump-card') && html.includes('跳转原文')
    && html.includes("jump.setAttribute('title', '在左侧打开原文 PDF')"))
}

if (failures > 0) {
  console.error(`${failures} of ${checks} checks failed`)
  process.exitCode = 1
} else {
  console.log(`${checks} checks passed\nexercise note cards ok`)
}
