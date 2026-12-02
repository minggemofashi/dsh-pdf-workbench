/**
 * The blank-sheet editor must fit the host modal, whatever the window height.
 *
 * Runs with plain Node, reading only `src/client/app/theme.js`:
 *
 *   node test/blank-modal-fit.test.mjs
 *
 * Why this file exists: the editor is a 660x933 A4 sheet inside the host's
 * modal card. The host centres an over-tall card on the viewport, so a card
 * that grew past the padding box put its header and the whole tool rail above
 * the top edge — the user saw a bare sheet with no tools and reported that the
 * blank paper "only has a pen". The fix is the host's documented one: cap the
 * card with `max-height: 100%` and let every flex parent between the card and
 * the stage shrink (`min-height: 0`), so the stage scrolls instead of the card.
 * These assertions fail if the chain is broken again.
 */
import { readFileSync } from 'node:fs'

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

const theme = readFileSync(new URL('../src/client/app/theme.js', import.meta.url), 'utf8')

/** One CSS rule body, with the selector matched literally at a rule start. */
function rule(selector) {
  const at = theme.indexOf(`\n${selector} `)
  if (at < 0) return ''
  const open = theme.indexOf('{', at)
  const close = theme.indexOf('}', open)
  if (open < 0 || close < 0) return ''
  return theme.slice(open + 1, close)
}

const modal = rule('.md-blank-modal')
const content = rule('.md-blank-content')
const body = rule('.md-blank-body')
const rail = rule('.md-blank-rail')
const stage = rule('.md-blank-stage')

ok('the card is capped to the host modal padding box', /max-height\s*:\s*100%/u.test(modal), modal)
ok('the host content column can shrink', /min-height\s*:\s*0/u.test(content) && /flex\s*:/u.test(content), content)
ok('the blank body grows and shrinks', /flex\s*:\s*1\s+1\s+auto/u.test(body) && /min-height\s*:\s*0/u.test(body), body)
ok('the tool rail never shrinks away', /flex\s*:\s*none/u.test(rail), rail)
ok('the stage never grows the card', /min-height\s*:\s*0/u.test(stage) && /overflow\s*:\s*hidden/u.test(stage), stage)
// The fallback dialog (host primitives missing) has its own body wrapper; it
// needs the same shrink treatment or the rail goes off screen there too.
ok('the fallback body wrapper can shrink', theme.includes('.md-blank-modal .md-modal-body')
  && /flex\s*:\s*1\s+1\s+auto/u.test(rule('.md-blank-modal .md-modal-body')), rule('.md-blank-modal .md-modal-body'))
ok('the host modal body slot can shrink', theme.includes('.md-blank-content > div:last-child'))

console.log(`\n${checks - failures}/${checks} checks passed`)
if (failures > 0) process.exitCode = 1
