/**
 * Exercise note projection: one group summary, never automatic per-problem cards.
 *
 *   node test/exercise-note-cards.test.mjs
 *
 * A produced exercise product renders one summary card derived from its plan,
 * whether or not old `exercise` blocks or HTML files exist. Legacy per-problem
 * blocks stay in the notebook untouched but are not projected in a different
 * shape. Reader Q&A/gap blocks at covered addresses still print. The cover and
 * TOC count the group once. Production note/artifact routes no longer call the
 * retired automatic exercise-card sync.
 */
import { readFile } from 'node:fs/promises'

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

function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

const stem = '书 第一章 线性方程 习题二 解答'
const product = {
  stem,
  label: '习题二',
  addresses: ['thm-exr-1', 'thm-exr-2'],
}

function baseSource() {
  return {
    format: 1,
    version: 1,
    book: '书',
    code: 'c01',
    provider: 'text',
    updatedAt: 1,
    parserVersion: 1,
    sections: [{ id: 's-1', number: '1', title: '线性方程', page: 1, order: 0 }],
    theorems: [
      {
        id: 'thm-thm-1', kind: 'thm', number: '1', title: '一条性质',
        page: 1, pageEnd: 1, statement: '若 $A$ 则 $B$。', proofId: '',
      },
      { id: 'thm-exr-1', kind: 'exr', number: '1', title: '', page: 16, pageEnd: 16, statement: '第一题。', proofId: '' },
      { id: 'thm-exr-2', kind: 'exr', number: '2', title: '', page: 16, pageEnd: 16, statement: '第二题。', proofId: '' },
    ],
    proofs: [],
    figures: [],
    tables: [],
  }
}

function card(address, kind, blocks, title = '') {
  return {
    id: `card-${address}`,
    address,
    kind,
    ...(title === '' ? {} : { title }),
    page: kind === 'exercise' ? 16 : 1,
    blocks,
    hidden: false,
    deletedAt: null,
  }
}

/** Legacy automatic shape: one linked `exercise` block per problem. */
function oldNotebook() {
  return {
    format: 1,
    version: 1,
    book: '书',
    code: 'c01',
    updatedAt: 1,
    cards: [
      card('thm-thm-1', 'theorem', [{
        id: 'blk-guide', type: 'guide-card', fields: { name: '一条性质' },
        text: '若 $A$ 则 $B$。', createdAt: 1,
      }], '定理 1 一条性质'),
      card('thm-exr-1', 'exercise', [
        {
          id: 'blk-ex-1', type: 'exercise', title: '习题二 · 第 1 题',
          text: '打开《习题二 解答》第 1 题', link: stem, createdAt: 1,
        },
        {
          id: 'blk-qa-1', type: 'qa', fields: { question: '第一题疑问', answer: '第一题回答' }, createdAt: 1,
        },
      ], '习题二 · 第 1 题'),
      card('thm-exr-2', 'exercise', [
        {
          id: 'blk-ex-2', type: 'exercise', title: '习题二 · 第 2 题',
          text: '打开《习题二 解答》第 2 题', link: stem, createdAt: 1,
        },
        { id: 'blk-gap-2', type: 'guide-gap', text: '第二题自己的卡点', createdAt: 1 },
      ], '习题二 · 第 2 题'),
    ],
    prune: [],
  }
}

/* ------------------------------------------- projection: one summary -- */
{
  const source = baseSource()
  const notebook = oldNotebook()
  const before = JSON.stringify(notebook)
  const exercises = [product]
  const projected = projectNoteDocument(notebook, source, {
    view: 'full', skeleton: true, exercises,
  })

  ok('two old per-problem linked cards project as exactly one group summary',
    projected.markdown.split('> [!习题]').length - 1 === 1
    && projected.markdown.includes('> [!习题] 习题二 · 第 16 页\n> 本节有 2 道习题 · 打开《习题二 解答》'),
    projected.markdown)
  ok('old per-problem exercise cards are not printed in the summary projection',
    !projected.markdown.includes('习题二 · 第 1 题')
    && !projected.markdown.includes('习题二 · 第 2 题')
    && !projected.markdown.includes('第 1 题\n') && !projected.markdown.includes('第 2 题\n'),
    projected.markdown)
  ok('reader Q&A and gap blocks at covered addresses still print',
    projected.markdown.includes('第一题疑问') && projected.markdown.includes('第一题回答')
    && projected.markdown.includes('第二题自己的卡点'), projected.markdown)
  same('projection does not delete or rewrite the old exercise blocks',
    JSON.stringify(notebook), before)
  same('old exercise blocks remain in storage while their cards are ignored',
    notebook.cards.filter(item => item.kind === 'exercise').map(item => item.blocks[0].type),
    ['exercise', 'exercise'])

  const links = projected.callouts.filter(item => item.link === stem)
  same('one descriptor carries the group link and all problems',
    links.map(item => [item.address, item.anchorId, item.label, item.exercises]),
    [['thm-exr-1', false, '习题二', ['thm-exr-1', 'thm-exr-2']]])
  ok('the table of contents has one exercise entry and no per-problem entries',
    projected.toc.filter(entry => entry.label === '习题二' && entry.link === stem).length === 1
    && !projected.toc.some(entry => typeof entry.anchor === 'string'
      && (entry.anchor.includes('thm-exr-1') || entry.anchor.includes('thm-exr-2'))),
    projected.toc)

  same('the cover counts the guide card plus this one exercise summary',
    [projected.cover.totalCards, projected.cover.sections.map(section => [section.number, section.count])],
    [2, [['1', 2]]])

  const emptyDerived = projectNoteDocument({ format: 1, cards: [] }, source, {
    view: 'full', skeleton: true, exercises,
  })
  ok('the summary and its count are derived from group data even without stored exercise cards',
    emptyDerived.markdown.includes('> [!习题] 习题二 · 第 16 页\n> 本节有 2 道习题 · 打开《习题二 解答》')
    && emptyDerived.cover.totalCards === 1
    && emptyDerived.cover.sections[0]?.count === 1,
    emptyDerived.markdown)

  const cover = await renderNoteCover({
    book: '书', code: 'c01', chapterTitle: '第一章 线性方程', cover: projected.cover,
  })
  const html = await renderMarkdownHtml(projected.markdown, {
    title: '笔记', callouts: projected.callouts, tocEntries: projected.toc, sectionActions: projected.sections,
    note: true, bridge: true, tocOpen: false, coverHtml: cover.html, coverCss: cover.css,
    noteReader: { cover: projected.cover, toc: projected.toc, sections: projected.sections },
  })
  const articleAt = html.indexOf('<article')
  const articleEnd = html.indexOf('</article>', articleAt)
  const article = articleAt < 0 || articleEnd < 0 ? '' : html.slice(articleAt, articleEnd)
  ok('the rendered note page (also what print uses) has one exercise summary card with the count',
    (article.match(/class="pdfdesk-co pdfdesk-co--exercise"/gu) ?? []).length === 1
    && article.includes('本节有 2 道习题') && article.includes('打开《习题二 解答》')
    && article.includes(`data-pdfdesk-link="${stem}"`)
    && !article.includes('习题二 · 第 1 题') && !article.includes('习题二 · 第 2 题'),
    article.slice(0, 1200))
  ok('the summary carries the open-exercise action and no per-problem solve buttons',
    (article.match(/data-pdfdesk-action="open-exercise"/gu) ?? []).length === 2
    && !article.includes('data-pdfdesk-action="exercise-solve"'),
    article.slice(0, 1200))
}

/* ------------------------------------------- routes must not auto-write -- */
{
  const notesRoute = await readFile(new URL('../src/host/routes/notes.js', import.meta.url), 'utf8')
  const artifactsRoute = await readFile(new URL('../src/host/routes/artifacts.js', import.meta.url), 'utf8')
  ok('note/artifact routes no longer import or call the retired auto exercise-card sync',
    !notesRoute.includes('syncExerciseNoteCards') && !notesRoute.includes('exercise-note-cards')
    && !artifactsRoute.includes('syncExerciseNoteCards') && !artifactsRoute.includes('exercise-note-cards'))
}

if (failures > 0) {
  console.error(`${failures} of ${checks} checks failed`)
  process.exitCode = 1
} else {
  console.log(`${checks} checks passed\nexercise note cards ok`)
}
