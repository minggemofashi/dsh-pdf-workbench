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

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
