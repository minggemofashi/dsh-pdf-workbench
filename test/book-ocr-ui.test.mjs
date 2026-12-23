/**
 * Whole-book OCR entry and the auto-OCR fee confirmation: entry markup,
 * dialog copy/controls and source ordering.
 *
 *   node test/book-ocr-ui.test.mjs
 *
 * Server-rendered markup + source assertions; no browser and no paid call.
 */
import { readFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { BookOcrControl } from '../src/client/features/ocr/book.js'
import { CSS } from '../src/client/app/theme.js'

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
const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

const bookText = await read('src/client/features/ocr/book.js')
const autoConfirm = await read('src/client/features/ocr/auto-confirm.js')
const diagnostics = await read('src/client/features/env/diagnostics.js')
const create = await read('src/client/features/sessions/create.js')
const dialogs = await read('src/client/app/panes/dialogs.js')
const locale = await read('src/client/shared/locale.js')
const clientOcr = await read('src/client/features/ocr/client.js')

const book = {
  id: 'book1',
  title: '概率论',
  author: '',
  chapters: [{ code: 'c01', title: '第一章', file: 'book1_c01', pages: '1-12', kind: 'chapter' }],
}
const html = renderToStaticMarkup(createElement(BookOcrControl, { book }))
ok('the book page renders one inline-SVG whole-book OCR button',
  (html.match(/class="md-book-ocr"/gu) ?? []).length === 1
  && /<button[^>]*class="md-book-ocr"[^>]*title="bookOcrButtonHint"[^>]*aria-label="bookOcrButtonAria"/u.test(html)
  && html.includes('viewBox="0 0 24 24"') && html.includes('stroke="currentColor"'), html.slice(0, 600))
ok('the button is placed beside the existing locate control in the book heading',
  /annotIcon\(LOCATE_LAST_READ_ICON, 16\)\),\s*h\(BookOcrControl, \{ book \}\)\)/u.test(diagnostics))
ok('the button source carries running/failed/done title, aria and badge states',
  bookText.includes("format('bookOcrButtonRunning'") && bookText.includes("format('bookOcrButtonFailed'")
  && bookText.includes("format('bookOcrButtonDone'") && bookText.includes("format('bookOcrButtonAria'")
  && bookText.includes('md-book-ocr-badge') && bookText.includes("'data-state': runState"))

// Plan dialog: the confirmed copy, per-chapter selectable rows and the
// default-off prefix option.
ok('the plan dialog explains fee, benefit, rules, per-chapter status and skips',
  bookText.includes("format('bookOcrPlanPriceNote')") && bookText.includes("format('bookOcrPlanBenefit')")
  && bookText.includes("format('bookOcrPlanRules')") && bookText.includes("format('bookOcrPlanIntro')")
  && bookText.includes("format('bookOcrPlanChapterNative')") && bookText.includes("format('bookOcrPlanChapterReady')")
  && bookText.includes("format('bookOcrPlanChapterReview'") && bookText.includes("format('bookOcrPlanChapterMissing'")
  && bookText.includes("format('bookOcrPlanChapterBlocked'"))
ok('the prefix option defaults off and is a separate checkbox',
  /useState\(false\)/u.test(bookText) && bookText.includes("format('bookOcrPlanPrefix')")
  && bookText.includes("format('bookOcrPlanPrefixHint')") && bookText.includes('togglePrefix'))
ok('the plan can select/exclude chapters and confirm only a non-empty selection',
  bookText.includes('selectableOf') && bookText.includes('toggleChapter')
  && bookText.includes("format('bookOcrPlanSelectAll')") && bookText.includes("format('bookOcrPlanClear')")
  && bookText.includes('canConfirm = chosenChapters.length > 0'))
ok('progress exposes current chapter, cancel, continue, replan and actual cost',
  bookText.includes("format('bookOcrProgressCurrent'") && bookText.includes("format('bookOcrProgressCancel'")
  && bookText.includes("format('bookOcrProgressContinue'") && bookText.includes("format('bookOcrProgressReplan'")
  && bookText.includes("format('bookOcrProgressActual'") && bookText.includes("format('bookOcrProgressSummary'")
  && bookText.includes("format('bookOcrProgressPrefixTokens'"))
ok('a failed run makes 继续剩余 the primary action and keeps 重新计划 secondary',
  /runState === 'failed'\s*\?\s*h\(KitButton, \{\s*type: 'button', className: 'md-btn md-btn-small md-btn-primary',[\s\S]{0,240}bookOcrProgressContinue/u.test(bookText)
  && /className: runState === 'failed' \? 'md-btn md-btn-small' : 'md-btn md-btn-small md-btn-primary'[\s\S]{0,240}bookOcrProgressReplan/u.test(bookText))
ok('closing the progress dialog does not call cancel',
  /const closeProgress = useCallback\(\(\) => \{\s*setView\(''\)\s*setError\(''\)\s*\}, \[\]\)/u.test(bookText))
ok('leaving/reopening the book page reads the run and polls a running one',
  bookText.includes('bookOcrStatus(bookId)') && bookText.includes('RUN_POLL_MS')
  && bookText.includes("status?.run?.state !== 'running'"))

// Theme: 32px token-bound action, no hard-coded colour in the new block.
const cssBlock = CSS.slice(CSS.indexOf('.md-book-ocr {'), CSS.indexOf('.md-book-ocr-actions'))
ok('the whole-book OCR button reuses the existing 32px hairline/token pattern',
  /\.md-book-ocr \{[^}]*width: 32px; height: 32px;[^}]*color: var\(--dsw-alias-label-secondary\)[^}]*background: var\(--dsw-alias-bg-layer-2\)[^}]*border: 1px solid var\(--pdf-hairline/u.test(CSS)
  && cssBlock.includes('var(--pdf-accent') && cssBlock.includes('var(--pdf-danger'))
ok('the new CSS block adds no literal colour', !/#[0-9a-fA-F]{3,8}\b/u.test(cssBlock) && !/rgba?\(/u.test(cssBlock))

// Auto OCR on opening a scanned chapter: plan first, then the same modal.
const planAt = create.indexOf('bookOcrPlan(book.id, { code: chapter.code })')
const helperAt = create.indexOf('await resolveAutoOcr({')
const startAt = autoConfirm.indexOf('await startOcr(bookId, code, {')
ok('auto OCR reads the plan before starting anything',
  planAt >= 0 && helperAt > planAt && startAt >= 0
  && create.includes("from '../ocr/auto-confirm.js'")
  && clientOcr.includes('function bookOcrPlan(') && clientOcr.includes('function bookOcrStatus('))
ok('auto OCR shows the fee confirmation and only starts on confirm',
  autoConfirm.includes('ocrConfirm: {') && autoConfirm.includes('onOcrConfirm: () => finish(true)')
  && autoConfirm.includes('onOcrCancel: () => finish(false)')
  && autoConfirm.includes("format('ocrConfirmSkipNotice')") && autoConfirm.includes('confirmedOcrChapters')
  && autoConfirm.includes('onlyPages: Array.isArray(planned.ocr.onlyPages)')
  && create.includes('resolveAutoOcr(') && create.includes('forgetOcrConfirmation(ocrConfirm)'))
ok('the auto confirmation does not start when the plan is refused or blocked',
  create.includes("format('ocrConfirmPlanFailed'") && autoConfirm.includes("format('ocrConfirmPlanFailed'")
  && autoConfirm.includes("format('ocrConfirmBlocked'") && autoConfirm.includes('globalBlocker')
  && autoConfirm.includes('planned.blockers') && autoConfirm.includes('planFailed'))
ok('the shared prefix dialog renders the compact OCR confirmation',
  dialogs.includes('export function PrefixWaitDialog') && dialogs.includes('wait.ocrConfirm')
  && dialogs.includes('onOcrConfirm') && dialogs.includes('onOcrCancel')
  && dialogs.includes("format('ocrConfirmTitle')") && dialogs.includes("format('bookOcrPlanPriceNote')")
  && dialogs.includes("format('bookOcrPlanBenefit')") && dialogs.includes("format('bookOcrPlanRules')"))
ok('both locales carry the entry, plan, progress and auto-confirm copy',
  ['bookOcrButton:', 'bookOcrPlanPriceNote:', 'bookOcrPlanBenefit:', 'bookOcrPlanRules:', 'bookOcrProgressActual:',
    'bookOcrProgressStatePending:', 'bookOcrPlanPrefixHint:', 'ocrConfirmTitle:', 'ocrConfirmStart:'].every(key => {
    const count = (locale.match(new RegExp(`\\n\\s*${key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'gu')) ?? []).length
    return count === 2
  }))

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
