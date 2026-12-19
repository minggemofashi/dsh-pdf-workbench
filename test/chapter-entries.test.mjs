/**
 * The chapter page's three entries (2026-12-16, user-chosen shape):
 *
 *   node test/chapter-entries.test.mjs
 *
 * 笔记 (generate / view / review), 习题 (existing exercise banks or the exercise
 * conversation when none exists) and 过往产物 (the complete historical file
 * list). The PDF row, attachments and last read stay above; 白纸 stays below.
 * This test pins the markup the user sees, the absence of the retired
 * 会话 / 疑问 groups and the two copy keys the three sections need.
 */
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { ChapterEntries } from '../src/client/features/artifacts/artifacts.js'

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

const noop = () => {}
const chapter = { code: 'c01', title: '第一章', file: 'c01', pdfPath: '' }
const baseProps = () => ({
  bookId: 'b',
  bookTitle: '书',
  code: 'c01',
  chapter,
  sessionIndex: { loaded: true, knownIds: new Set(), byChapter: new Map(), byArtifact: new Map(), records: [] },
  state: {
    phase: 'ready',
    items: [
      { name: '书 第一章 习题一 解答.html', kind: 'html', size: 10, mtime: 1 },
      { name: '书 第一章 习题一 解答.md', kind: 'text', size: 10, mtime: 1 },
      { name: '书 第一章 笔记.md', kind: 'text', size: 10, mtime: 1 },
      { name: '书 第一章 笔记.pdf', kind: 'pdf', size: 10, mtime: 1 },
      { name: '书 第一章 导读.pdf', kind: 'pdf', size: 10, mtime: 1 },
    ],
    products: {},
    dir: '/x',
    missing: false,
    truncated: false,
  },
  onOpenNotebook: noop,
  onTraceProducts: noop,
  onOpen: noop,
  onRetry: noop,
  onReload: noop,
  onRender: noop,
  onPrint: noop,
  onTrashArtifact: noop,
  onReveal: noop,
  onCopyPath: noop,
  registerRef: noop,
  onNewSession: noop,
})

const html = renderToStaticMarkup(createElement(ChapterEntries, baseProps()))
ok('the chapter page renders the three sections in order',
  html.includes('data-chapter-entry="notes"')
  && html.includes('data-chapter-entry="exercises"')
  && html.indexOf('data-chapter-entry="notes"') < html.indexOf('data-chapter-entry="exercises"')
  && html.indexOf('data-chapter-entry="exercises"') < html.indexOf('md-artifacts-title'), html.slice(0, 500))
ok('the chapter notes entry only offers safe create / open states',
  !html.includes('md-note-task-open') && !html.includes('md-note-review-open')
  && /noteCards === null[\s\S]{0,900}noteCards \? 'open' : 'create'[\s\S]{0,600}format\(noteCards \? 'noteView' : 'noteCreate'\)/u
    .test(readFileSync(new URL('../src/client/features/artifacts/artifacts.js', import.meta.url), 'utf8'))
  && html.includes('noteGroup'), html.slice(0, 700))
ok('the exercise entry is the one 章节习题 button, not per-section quick-open rows',
  html.includes('md-chapter-exercise-textbook') && html.includes('>章节习题</button>')
  && !html.includes('md-chapter-exercise-open') && !html.includes('md-chapter-exercise-start'), html.slice(0, 700))
ok('the past-artifacts section stays as the complete file list',
  html.includes('md-artifacts') && html.includes('pastArtifacts') && html.includes('artifactsExpand')
  && html.includes('md-artifacts-title'), html.slice(0, 1000))
ok('the 白纸 group stays on the chapter page', html.includes('md-chapter-blanks') && html.includes('md-blank-group'), html.slice(-500))
ok('the retired conversation and question groups do not render',
  !html.includes('md-sessions') && !html.includes('questionsTitle') && !html.includes('sessionsTitle')
  && !html.includes('md-session-new'), html.slice(0, 700))

const noExerciseProps = baseProps()
noExerciseProps.state = {
  ...noExerciseProps.state,
  items: [
    { name: '书 第一章 笔记.md', kind: 'text', size: 10, mtime: 1 },
    { name: '书 第一章 笔记.pdf', kind: 'pdf', size: 10, mtime: 1 },
  ],
}
const noExerciseHtml = renderToStaticMarkup(createElement(ChapterEntries, noExerciseProps))
ok('a chapter with no old exercise product still shows the same unified 章节习题 entry',
  noExerciseHtml.includes('md-chapter-exercise-textbook') && noExerciseHtml.includes('>章节习题</button>')
  && !noExerciseHtml.includes('md-chapter-exercise-start') && !noExerciseHtml.includes('md-chapter-exercise-open'), noExerciseHtml.slice(0, 700))

const loadingProps = baseProps()
loadingProps.state = { ...loadingProps.state, phase: 'loading', items: [] }
const loadingHtml = renderToStaticMarkup(createElement(ChapterEntries, loadingProps))
ok('the unified 章节习题 entry is available immediately even while the artifact listing loads',
  loadingHtml.includes('md-chapter-exercise-textbook') && loadingHtml.includes('>章节习题</button>')
  && !loadingHtml.includes('chapterExerciseGenerate'), loadingHtml.slice(0, 700))

// 2026-12-19: 章节习题 is core UI, independent of the optional math-figure
// add-on. Past products (including custom copied/attached problems) stay.
const addonHtml = renderToStaticMarkup(createElement(ChapterEntries, { ...baseProps(), figureAddon: true }))
ok('with the add-on on, the same unified entry is shown and past products are not hidden',
  addonHtml.includes('md-chapter-exercise-textbook') && addonHtml.includes('>章节习题</button>')
  && !addonHtml.includes('md-chapter-exercise-open') && !addonHtml.includes('md-chapter-exercise-start')
  && addonHtml.includes('md-artifacts') && addonHtml.includes('pastArtifacts'), addonHtml.slice(0, 900))
const addonNoExerciseHtml = renderToStaticMarkup(createElement(ChapterEntries, { ...noExerciseProps, figureAddon: true }))
ok('with no old product the unified entry is unchanged and no per-section generate action returns',
  addonNoExerciseHtml.includes('md-chapter-exercise-textbook') && addonNoExerciseHtml.includes('>章节习题</button>')
  && !addonNoExerciseHtml.includes('md-chapter-exercise-start') && !addonNoExerciseHtml.includes('md-chapter-exercise-open'), addonNoExerciseHtml.slice(0, 700))

const artifactsText = readFileSync(new URL('../src/client/features/artifacts/artifacts.js', import.meta.url), 'utf8')
const diagnosticsText = readFileSync(new URL('../src/client/features/env/diagnostics.js', import.meta.url), 'utf8')
const localeText = readFileSync(new URL('../src/client/shared/locale.js', import.meta.url), 'utf8')
const themeText = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')

ok('the chapter row uses ChapterEntries instead of the old sessions + files pair',
  /h\(ChapterEntries, \{/u.test(diagnosticsText)
  && !diagnosticsText.includes('ChapterSessions') && !diagnosticsText.includes('h(ChapterFiles, {'), true)
ok('the old chapter row still forwards the trace and notebook props twice in diagnostics.js',
  (diagnosticsText.match(/onTraceProducts:\s*props\.onTraceProducts/gu) ?? []).length === 2
  && (diagnosticsText.match(/onOpenNotebook:\s*props\.onOpenNotebook/gu) ?? []).length === 2)
ok('the unified 章节习题 button opens the reserved chapter tab through the existing onOpen seam',
  /props\.onOpen\(\{ kind: 'html', name: TEXTBOOK_EXERCISES_TAB \}\)/u.test(artifactsText))
ok('the entry styles use the existing PDF tokens and 8px spacing steps',
  themeText.includes('.md-chapter-entries') && themeText.includes('gap: 8px')
  && themeText.includes('var(--pdf-hairline, var(--dsw-alias-border-l2))'), true)
ok('both locale tables carry the two new chapter copy keys',
  (localeText.match(/^\s{6}pastArtifacts:/gmu) ?? []).length === 2
  && (localeText.match(/^\s{6}chapterExerciseGenerate:/gmu) ?? []).length === 2, true)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAPTER ENTRIES FAILED (${failures})`)
  process.exit(1)
}
console.log('chapter entries ok')
