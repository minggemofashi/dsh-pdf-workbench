/**
 * The auto-OCR fee confirmation used when opening a scanned chapter or
 * starting a session/note preparation: the same read-only plan and fee/benefit
 * rules as the whole-book dialog, reduced to one chapter and one decision.
 *
 * Kept separate from `sessions/create.js` so the real dialog and the decision
 * can be exercised together in a browser fixture without driving the whole
 * session factory. `create.js` calls `resolveAutoOcr` after `bookOcrPlan`.
 * @module dsh-pdf-workbench/client/features/ocr/auto-confirm
 */
import { errorText } from '../../shared/api.js'
import { format } from '../../shared/locale.js'
import { ocrStart } from './client.js'

/**
 * Chapters already confirmed for OCR in this page session. A confirmed
 * chapter is not asked again; a failed/cancelled attempt drops the key so the
 * next visit asks for the fee again.
 * @type {Set<string>}
 */
const confirmedOcrChapters = new Set()

/** Stable key for one chapter's in-page OCR confirmation. */
function ocrConfirmKey(bookId, code) {
  return `${bookId}\u0000${code}`
}

/** Display cost for the confirmation (four decimals at most). */
function ocrCnyText(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return '0'
  return String(Number(number.toFixed(4)))
}

/**
 * Drop one chapter's confirmation after a failed/cancelled attempt.
 * @param {string} key - from `resolveAutoOcr`'s result.
 * @returns {void}
 */
export function forgetOcrConfirmation(key) {
  if (typeof key === 'string' && key !== '') confirmedOcrChapters.delete(key)
}

/**
 * Turn a read-only chapter plan into the user's confirm/skip decision and,
 * only when confirmed, start OCR for exactly the planned pages.
 *
 * `setPrefixWait` is the workbench's existing dialog state setter; the OCR
 * confirmation rides in the same `PrefixWaitDialog` modal as the prefix wait.
 * Declining is not a failure: no `startOcr` call is made and the caller keeps
 * building the prefix from page images.
 * @param {{
 *   bookId: string,
 *   code: string,
 *   title?: string,
 *   plan: object | null,
 *   planFailed?: boolean,
 *   globalBlocker?: { code?: string, message?: string } | null,
 *   setPrefixWait: Function,
 *   showNotice: Function,
 *   startOcr?: Function,
 *   confirmed?: Set<string>,
 * }} input - the plan and the page's existing dialog/notice verbs.
 * @returns {Promise<{ target: { book: string, code: string }, key: string } | null>} the OCR target, or null when no OCR is started.
 */
export async function resolveAutoOcr(input) {
  const bookId = typeof input.bookId === 'string' ? input.bookId : ''
  const code = typeof input.code === 'string' ? input.code : ''
  const plan = input.plan !== null && typeof input.plan === 'object' ? input.plan : null
  const failed = input.planFailed === true
  const showNotice = typeof input.showNotice === 'function' ? input.showNotice : () => {}
  const setPrefixWait = typeof input.setPrefixWait === 'function' ? input.setPrefixWait : () => {}
  const startOcr = typeof input.startOcr === 'function' ? input.startOcr : ocrStart
  const confirmed = input.confirmed instanceof Set ? input.confirmed : confirmedOcrChapters
  if (failed || plan === null) {
    // A failed plan fetch already showed its specific notice in the caller.
    if (!failed) showNotice(format('ocrConfirmPlanFailed', { message: format('bookOcrUnknownError') }))
    return null
  }
  const globalBlocker = input.globalBlocker !== null && typeof input.globalBlocker === 'object'
    ? input.globalBlocker
    : null
  if (globalBlocker !== null) {
    showNotice(format('ocrConfirmBlocked', { message: String(globalBlocker.message ?? '') }))
    return null
  }
  const planned = Array.isArray(plan.chapters) && plan.chapters.length > 0 ? plan.chapters[0] : null
  if (planned === null || typeof planned !== 'object') {
    showNotice(format('ocrConfirmPlanFailed', { message: format('bookOcrUnknownError') }))
    return null
  }
  if (Array.isArray(planned.blockers) && planned.blockers.length > 0) {
    showNotice(format('ocrConfirmBlocked', { message: String(planned.blockers[0].message ?? '') }))
    return null
  }
  if (planned.ocr?.running === true) return { target: { book: bookId, code }, key: '' }
  if (planned.ocr?.needs !== true) return null

  const key = ocrConfirmKey(bookId, code)
  let accepted = confirmed.has(key)
  if (!accepted) {
    accepted = await new Promise(resolve => {
      let settled = false
      const finish = value => {
        if (settled) return
        settled = true
        setPrefixWait(null)
        resolve(value)
      }
      setPrefixWait({
        ocrConfirm: {
          code,
          title: typeof input.title === 'string' ? input.title : '',
          pages: Number(planned.ocr.plannedPages) || 0,
          cny: ocrCnyText(planned.ocr.estimatedCny),
        },
        onOcrConfirm: () => finish(true),
        onOcrCancel: () => finish(false),
      })
    })
    if (accepted) confirmed.add(key)
    else showNotice(format('ocrConfirmSkipNotice'))
  }
  if (!accepted) return null
  try {
    await startOcr(bookId, code, {
      onlyPages: Array.isArray(planned.ocr.onlyPages) && planned.ocr.onlyPages.length > 0
        ? planned.ocr.onlyPages
        : undefined,
    })
    return { target: { book: bookId, code }, key }
  } catch (reason) {
    confirmed.delete(key)
    showNotice(`${format('ocrStartFailed')}${errorText(reason)}`)
    return null
  }
}

export { confirmedOcrChapters, ocrConfirmKey, ocrCnyText }
