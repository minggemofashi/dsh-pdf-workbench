/**
 * Parent-side memory for an exercise-bank HTML iframe's inner view.
 *
 * The bank now has several pages inside one generated document (home galaxy,
 * a question, one of its subpages, and possibly a pending generation state).
 * A writing round replaces the iframe because its `artifactRevision` key
 * changes; without this small memory the reader would be sent back to the
 * star-map home and lose the question/subpage they were reading. The iframe is
 * sandboxed without same-origin, so the page reports its view through
 * `postMessage`, this module keeps only that whitelisted shape in memory for
 * the tab key, and the pane hands it back on the next `load`.
 *
 * Nothing here is persisted to localStorage or to the Host. The shape is
 * validated field by field; malformed values drop back to null (the page then
 * opens its own default home view). Address jumps still use the existing
 * `requestFrameFocus` contract and win because they arrive after restoration.
 *
 * @module dsh-pdf-workbench/client/features/workspace/html-view
 */

/** Message the bank page sends with `{ view }`. */
const BANK_VIEW_TYPE = 'pdfdesk:bank-view'

/** Message the parent sends back to restore the remembered view. */
const BANK_RESTORE_TYPE = 'pdfdesk:restore-bank-view'

const VIEWS = new Map()

/** The tab-scoped memory key; empty when any component is missing. */
function bankViewKey(bookId, code, name) {
  const book = typeof bookId === 'string' ? bookId : ''
  const chapter = typeof code === 'string' ? code : ''
  const tab = typeof name === 'string' ? name : ''
  if (book === '' || chapter === '' || tab === '') return ''
  return `${book}|${chapter}|${tab}`
}

/** One bounded hex signature from the bank's scaffold panel (or ''). */
function signatureOf(value) {
  return typeof value === 'string' && /^[0-9a-f]{1,32}$/iu.test(value) ? value.toLowerCase() : ''
}

/**
 * One bounded chapter-local id (a P4 address such as `thm-exr-1-s2.3`, or a
 * section id such as `s-2.2`). The shape is deliberately a little wider than
 * the old bank's numeric `question.index`: the new chapter page remembers a
 * question by its address and a section by its section id, so a page rebuild
 * still lands on the same place when the question order changes. Anything with
 * whitespace, markup or a path separator is dropped.
 * @param {unknown} value - `address` or `sectionId`.
 * @returns {string} the id, or ''.
 */
function bankIdOf(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_][A-Za-z0-9._:-]{0,199}$/u.test(value) ? value : ''
}

/**
 * Validate one reported view. A malformed value becomes null so the frame
 * falls back to its home view instead of trusting an arbitrary object.
 * @param {unknown} raw - `message.view`.
 * @returns {{ view: 'home', galaxy: number } | { view: 'section', sectionId: string } | { view: 'question', index: number, tab: string, waiting: boolean, beforeSame: string, beforeSteps: string, address?: string, sectionId?: string } | null} clean view.
 */
function normalizeBankView(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = /** @type {Record<string, unknown>} */ (raw)
  if (value.view === 'home') {
    const galaxy = Number(value.galaxy)
    return { view: 'home', galaxy: Number.isInteger(galaxy) && galaxy >= 0 && galaxy <= 100000 ? galaxy : 0 }
  }
  // 2026-12-19 (片 B): the chapter textbook-exercise page has one level the
  // old question bank did not: a section star map. It reports/restores that
  // level by sectionId; the old question view keeps its exact key set.
  if (value.view === 'section') {
    const bankSectionId = bankIdOf(value.sectionId)
    if (bankSectionId === '') return null
    const galaxy = Number(value.galaxy)
    const clean = { view: 'section', sectionId: bankSectionId }
    // The generated old-bank section page has its own planet pages too. Keep
    // its bounded galaxy slot only when one was reported; the original B
    // section message (no galaxy) keeps its exact old shape.
    if (Number.isInteger(galaxy) && galaxy >= 0 && galaxy <= 100000) clean.galaxy = galaxy
    return clean
  }
  if (value.view !== 'question') return null
  const index = Number(value.index)
  const indexOk = Number.isInteger(index) && index >= 0 && index <= 5000
  const address = bankIdOf(value.address)
  if (!indexOk && address === '') return null
  const tab = value.tab === 'answer' || value.tab === 'same' || value.tab === 'steps' || value.tab === 'auto'
    ? value.tab : ''
  const clean = {
    view: 'question',
    index: indexOk ? index : 0,
    tab,
    waiting: value.waiting === true,
    beforeSame: signatureOf(value.beforeSame),
    beforeSteps: signatureOf(value.beforeSteps),
  }
  // Additive fields: an old bank report (or an old test) has neither, so its
  // serialised shape is byte-identical to before. The chapter page always
  // adds the address; D3 may restore by address alone.
  if (address !== '') clean.address = address
  const sectionId = bankIdOf(value.sectionId)
  if (sectionId !== '') clean.sectionId = sectionId
  return clean
}

/**
 * Read one bank-view report. The source must be this pane's own html iframe.
 * @param {{ source?: *, data?: * } | null} event - DOM message event.
 * @param {*} win - the iframe's contentWindow.
 * @returns {object | null} clean view, or null when the message is not one.
 */
function readBankViewMessage(event, win) {
  if (event === null || typeof event !== 'object') return null
  if (win === null || win === undefined || event.source !== win) return null
  const data = event.data
  if (data === null || typeof data !== 'object' || data.type !== BANK_VIEW_TYPE) return null
  return normalizeBankView(data.view)
}

/**
 * Remember one tab's view (clone; callers cannot mutate the stored copy).
 * @param {unknown} key - {@link bankViewKey} value.
 * @param {unknown} view - reported view.
 * @returns {boolean} whether a valid view was stored.
 */
function rememberBankView(key, view) {
  if (typeof key !== 'string' || key === '') return false
  const clean = normalizeBankView(view)
  if (clean === null) return false
  VIEWS.set(key, clean)
  return true
}

/** The remembered view for a tab key, or null. */
function bankViewOf(key) {
  if (typeof key !== 'string' || key === '') return null
  const view = VIEWS.get(key)
  return view === undefined ? null : { ...view }
}

/**
 * Send the remembered view into a freshly loaded iframe. An absent/invalid
 * view is not sent; the bank then stays on its own default home view.
 * @param {*} win - iframe contentWindow.
 * @param {unknown} view - remembered view.
 * @returns {boolean} true when a message was posted.
 */
function restoreBankView(win, view) {
  if (win === null || win === undefined || typeof win.postMessage !== 'function') return false
  const clean = normalizeBankView(view)
  if (clean === null) return false
  win.postMessage({ type: BANK_RESTORE_TYPE, view: clean }, '*')
  return true
}

/** Tests only: forget every remembered view. */
function clearBankViews() {
  VIEWS.clear()
}

export {
  BANK_RESTORE_TYPE,
  BANK_VIEW_TYPE,
  bankViewKey,
  bankViewOf,
  clearBankViews,
  normalizeBankView,
  readBankViewMessage,
  rememberBankView,
  restoreBankView,
}
