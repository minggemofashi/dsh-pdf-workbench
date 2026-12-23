/**
 * The stylesheet declares one --pdf-* token map, and the host sidebar renders
 * the right-column preview (.md-side) *beside* .md-root, not inside it. A token
 * declared only on .md-root reads as invalid there, so `border-color:
 * var(--pdf-hairline)` fell back to currentColor and the 1px page frame painted
 * as a solid near-black (near-white in dark) square.
 *
 *   node test/theme-scope.test.mjs
 *
 * Static on purpose: no browser needed, and it fails at the source line that
 * reintroduces either half of the bug (scope or missing fallback).
 *
 * Section 7 pins a second tie in the same sheet: the blank viewport's pressed
 * pan hand and a tool's own cursor had equal specificity, so the rubber only
 * lost the tie by being written earlier. Cursor rules are checked by tool there,
 * not by source order.
 */
import { CSS } from '../src/client/app/theme.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

// Flat rule scan: the sheet only nests inside @media/@supports/@container, and
// those inner rules still match a selector-then-declarations pair. Comments are
// stripped first so a note above a rule cannot become part of its selector.
const SHEET = CSS.replace(/\/\*[\s\S]*?\*\//g, '')
const rules = []
for (const match of SHEET.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  rules.push({
    selectors: match[1].split(',').map(part => part.trim()).filter(Boolean),
    body: match[2],
  })
}

/** Tokens declared by every rule whose selector list contains `sel`. */
function tokensFor(sel) {
  const declared = new Map()
  for (const rule of rules) {
    if (!rule.selectors.some(selector => selector === sel || selector.endsWith(' ' + sel))) continue
    for (const decl of rule.body.matchAll(/(--pdf-[a-z0-9-]+)\s*:/g)) {
      if (!declared.has(decl[1])) declared.set(decl[1], rule.selectors.join(', '))
    }
  }
  return declared
}

const rootTokens = tokensFor('.md-root')
const sideTokens = tokensFor('.md-side')

// ── 1. Token scope: both roots carry the same map ──────────────────────────
const required = [
  '--pdf-bg', '--pdf-bg-sub', '--pdf-surface', '--pdf-border', '--pdf-border-strong',
  '--pdf-text', '--pdf-text-sub', '--pdf-accent', '--pdf-danger', '--pdf-shadow',
  '--pdf-radius', '--pdf-hairline', '--pdf-paper', '--pdf-shadow-ink', '--pdf-paper-shadow',
]
const missingOnSide = required.filter(token => !sideTokens.has(token))
ok('the right column root declares every base token', missingOnSide.length === 0, missingOnSide)

const drift = [...rootTokens.keys()].filter(token => !sideTokens.has(token))
ok('no token is declared on .md-root only', drift.length === 0, drift)

// ── 2. No bare var(--pdf-*): a missing token must not become currentColor ──
const bare = []
for (const match of SHEET.matchAll(/var\(--pdf-([a-z0-9-]+)/g)) {
  if (!SHEET.slice(match.index + match[0].length).startsWith(',')) bare.push(`--pdf-${match[1]}`)
}
ok('every var(--pdf-*) use carries a fallback', bare.length === 0, bare.slice(0, 12))

// ── 2b. The right-column toolbar must not shrink under the preview body ────
// `.md-side` is a height-constrained column flex box. Its bar sat there with the
// default `flex-shrink: 1`, so a tall preview page squeezed the bar shorter than
// its two rows; the 标注 capsule painted below the bar's bottom border. Every
// other toolbar in the sheet already pins `flex: none`.
const sideBarRule = rules.find(rule => rule.selectors.includes('.md-side-bar'))
ok('the right-column toolbar keeps its own height (flex: none)',
  sideBarRule !== undefined && /(?:^|;)\s*flex:\s*none\s*(?:;|$)/u.test(sideBarRule.body),
  sideBarRule?.body.slice(0, 160))

// ── 3. Colour fallbacks point at a real host token, not a literal ──────────
const colorTokens = new Set([
  'bg', 'bg-sub', 'surface', 'border', 'border-strong', 'text', 'text-sub',
  'accent', 'danger', 'hairline', 'paper', 'shadow-ink', 'paper-shadow', 'shadow',
])
const badFallback = []
for (const match of SHEET.matchAll(/var\(--pdf-([a-z0-9-]+),\s*([^)]*(?:\([^)]*\))?[^)]*)\)/g)) {
  if (!colorTokens.has(match[1])) continue
  const fallback = match[2].trim()
  if (!['none', 'transparent'].includes(fallback) && !fallback.includes('var(--dsw-')) {
    badFallback.push(`--pdf-${match[1]}: ${fallback}`)
  }
}
ok('colour tokens fall back to a --dsw-* value', badFallback.length === 0, badFallback.slice(0, 6))

// ── 4. The page frame itself: hairline, and the paper shadow survived ───────
const canvasRules = rules.filter(rule => rule.selectors.includes('.md-reader-canvas'))
const canvas = canvasRules[canvasRules.length - 1]
const canvasBody = canvas?.body ?? ''
ok('the page frame border is the hairline token',
  /border-color:\s*var\(--pdf-hairline,\s*var\(--dsw-alias-border-l2\)\)/.test(canvasBody),
  canvasBody.slice(0, 200))
ok('the page frame still carries the paper shadow',
  /box-shadow:\s*var\(--pdf-paper-shadow,\s*none\)/.test(canvasBody),
  canvasBody.slice(0, 200))

// ── 5. Dark mode keeps the blue accent on both roots ───────────────────────
const darkAccent = rules.filter(rule => rule.body.includes('--pdf-accent: var(--dsw-static-blue-400)'))
ok('dark mode overrides the accent for both roots',
  darkAccent.some(rule => rule.selectors.some(s => s.endsWith('.md-root')) &&
    rule.selectors.some(s => s.endsWith('.md-side'))),
  darkAccent.map(rule => rule.selectors.join(', ')))

// ── 6. The note frames: dark stage around them, white paper for print ──────
// The note pages are Host documents in sandboxed iframes and carry their own
// `data-theme`; the frame's own box sits on the stage. In dark it must not
// paint the `#fff` of the print paper around the page. The print dialog's
// frame is not a note frame and keeps that white paper.
const noteFrameRules = rules.filter(rule => rule.selectors.some(selector =>
  selector.endsWith('.md-note-view-frame') || selector.endsWith('.md-note-task-preview')))
ok('both note frames take the dark stage background',
  noteFrameRules.some(rule =>
    rule.selectors.includes('body[data-ds-dark-theme] .md-note-view-frame')
    && rule.selectors.includes('body[data-ds-dark-theme] .md-note-task-preview')
    && /background:\s*var\(--pdf-bg,\s*var\(--dsw-alias-bg-base\)\)/.test(rule.body)),
  noteFrameRules.map(rule => rule.selectors))
const printFrameRule = rules.filter(rule => rule.selectors.includes('.md-print-frame')).at(-1)
ok('the print dialog frame keeps the white paper',
  printFrameRule !== undefined && /background:\s*#fff/.test(printFrameRule.body), printFrameRule?.body)
ok('no dark rule repaints the print dialog frame',
  !rules.some(rule => rule.selectors.some(selector =>
    selector.includes('data-ds-dark-theme') && selector.endsWith('.md-print-frame'))))

// ── 7. Blank sheet: a tool cursor has to survive the press ─────────────────
// `.md-blank-viewport:active { cursor: grabbing }` (0,2,0) tied on specificity
// with `.md-blank-viewport[data-tool="erase"]` (0,2,0) and only lost because it
// was written first, so pressing the rubber showed a grabbing hand. The press
// cursor is now gated to the hand tool — an empty data-tool is the only one
// that pans — and the tools repeat their own cursor in the pressed state, so
// neither half depends on source order again.
const viewportRules = rules.filter(rule =>
  rule.selectors.some(selector => selector.startsWith('.md-blank-viewport')))
const pressedRules = viewportRules.filter(rule =>
  rule.selectors.some(selector => selector.includes(':active')))

const ungated = pressedRules.filter(rule => rule.selectors.some(selector =>
  selector.includes(':active') && !/\[data-tool="[^"]*"\]/u.test(selector)))
ok('no pressed cursor on the sheet is left ungated by a tool',
  ungated.length === 0, ungated.map(rule => rule.selectors.join(', ')))

/** The cursor a selector paints, or null when no rule sets one. */
function cursorOf(selector) {
  const rule = viewportRules.find(entry => entry.selectors.includes(selector))
  if (rule === undefined) return null
  const found = /cursor:\s*([^;]+)/u.exec(rule.body)
  return found === null ? null : found[1].trim()
}

ok('the idle sheet still shows the open hand',
  cursorOf('.md-blank-viewport') === 'grab', cursorOf('.md-blank-viewport'))
ok('the hand tool still grabs while the sheet is dragged',
  cursorOf('.md-blank-viewport[data-tool=""]:active') === 'grabbing',
  cursorOf('.md-blank-viewport[data-tool=""]:active'))

for (const tool of ['pen', 'erase']) {
  const idle = cursorOf(`.md-blank-viewport[data-tool="${tool}"]`)
  const pressed = cursorOf(`.md-blank-viewport[data-tool="${tool}"]:active`)
  ok(`the ${tool} keeps its own cursor while pressed`,
    typeof pressed === 'string' && pressed.startsWith('url(') && pressed === idle,
    { idle, pressed })
}

// `.md-blank-page` was the shell before the endless canvas; its markup went
// away, but two cursor rules still listed it beside live selectors. A dead
// selector in a shared rule is invisible until someone deletes its neighbour.
const retired = rules.filter(rule =>
  rule.selectors.some(selector => selector.startsWith('.md-blank-page')))
const shared = retired.filter(rule =>
  rule.selectors.some(selector => !selector.startsWith('.md-blank-page')))
ok('no rule mixes the retired .md-blank-page selector with a live one',
  shared.length === 0, shared.map(rule => rule.selectors.join(', ')))
ok('no cursor rule names .md-blank-page',
  !rules.some(rule => /cursor:\s*url\(/u.test(rule.body)
    && rule.selectors.some(selector => selector.startsWith('.md-blank-page'))))

// 8. Blank sheet: the same paper mode as the reader, on screen only.
// The handbook's paper-mode promise is auto/on/off, and the blank sheet is a
// third surface for it: its stage turns into the inverted paper, its annotation
// chrome/caret/handles flip, and its selection frame takes the pointer while the
// box under it still starts the hand drag. Export stays white (export.js).
const bodyOf = selector => {
  const rule = rules.find(entry => entry.selectors.includes(selector))
  return rule === undefined ? '' : rule.body
}
ok('the blank body declares the annotation chrome tokens it draws with',
  /--annot-ui-ink:\s*var\(--pdf-accent, var\(--dsw-static-blue-600\)\)/u.test(bodyOf('.md-blank-body'))
  && /--annot-ui-bg:/u.test(bodyOf('.md-blank-body'))
  && /--annot-ui-halo:/u.test(bodyOf('.md-blank-body')),
  bodyOf('.md-blank-body'))
ok('an inverted blank body flips its annotation chrome to white on black',
  /--annot-ui-ink:\s*#fff/u.test(bodyOf('.md-blank-body[data-paper="invert"]'))
  && /--annot-ui-bg:\s*#000/u.test(bodyOf('.md-blank-body[data-paper="invert"]'))
  && /--annot-ui-halo:\s*rgba\(0, 0, 0, \.55\)/u.test(bodyOf('.md-blank-body[data-paper="invert"]')),
  bodyOf('.md-blank-body[data-paper="invert"]'))
ok('the inverted blank stage is the dark paper the reader shows',
  /background:\s*#000/u.test(bodyOf('.md-blank-body[data-paper="invert"] .md-blank-stage'))
  && /background:\s*var\(--pdf-bg, var\(--dsw-alias-bg-base\)\)/u.test(bodyOf('body[data-ds-dark-theme] .md-blank-body[data-paper="invert"] .md-blank-stage')),
  { light: bodyOf('.md-blank-body[data-paper="invert"] .md-blank-stage'), dark: bodyOf('body[data-ds-dark-theme] .md-blank-body[data-paper="invert"] .md-blank-stage') })
ok('the inverted blank note editor keeps a white caret and placeholder',
  /caret-color:\s*#fff/u.test(bodyOf('.md-blank-body[data-paper="invert"] .md-note-input'))
  && /color:\s*#fff/u.test(bodyOf('.md-blank-body[data-paper="invert"] .md-note-input::placeholder')),
  { input: bodyOf('.md-blank-body[data-paper="invert"] .md-note-input'), placeholder: bodyOf('.md-blank-body[data-paper="invert"] .md-note-input::placeholder') })
ok('the inverted blank scrollbar thumb is light on dark paper',
  /background:\s*color-mix\(in srgb, #fff 70%, transparent\)/u.test(bodyOf('.md-blank-body[data-paper="invert"] .md-blank-scroll-thumb')),
  bodyOf('.md-blank-body[data-paper="invert"] .md-blank-scroll-thumb'))
ok('the hand drags blank text boxes without selecting their text',
  /cursor:\s*move/u.test(bodyOf('.md-blank-viewport[data-tool=""] .md-annot-text'))
  && /user-select:\s*none/u.test(bodyOf('.md-blank-viewport[data-tool=""] .md-annot-text')),
  bodyOf('.md-blank-viewport[data-tool=""] .md-annot-text'))
ok('the text selection frame lets the pointer through, its handles and delete take it',
  /pointer-events:\s*none/u.test(bodyOf('.md-blank-select'))
  && /pointer-events:\s*none/u.test(bodyOf('.md-blank-text-box'))
  && /pointer-events:\s*auto/u.test(bodyOf('.md-blank-text-handle'))
  && /pointer-events:\s*auto/u.test(bodyOf('.md-blank-text-delete'))
  && /--annot-ui-ink/u.test(bodyOf('.md-blank-text-handle')),
  { select: bodyOf('.md-blank-select'), handle: bodyOf('.md-blank-text-handle') })
ok('the text selection frame has a corner cursor for both diagonals',
  rules.some(rule => rule.selectors.includes('.md-blank-text-handle[data-corner="ne"]')
    && /cursor:\s*nesw-resize/u.test(rule.body)),
  rules.filter(rule => rule.selectors.some(selector => selector.startsWith('.md-blank-text-handle'))).map(rule => rule.selectors))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
