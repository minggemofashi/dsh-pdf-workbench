/**
 * The host tool registry (Phase 4 of docs/REFACTOR-PLAN-2026-12.md).
 *
 * Runs with plain Node, no Host:
 *
 *   node test/tools.test.mjs
 *
 * `TOOLS` is the one list of tools this package registers. The names are what
 * the model sees, so they are frozen here: renaming one is a breaking change
 * for every prompt that mentions it, and `host-test` prints the same order.
 */
import { readFileSync } from 'node:fs'

import { ARTICLE_TOOL_NAME } from '../src/host/article-tool.js'
import { CONCEPT_TOOL_NAME } from '../src/host/concept-tool.js'
import { GENERAL_ATTACHMENT_TOOL_NAME } from '../src/host/general-attachment-tool.js'
import { GENERAL_LIBRARY_TOOL_NAME } from '../src/host/general-library-tool.js'
import { EXERCISE_BATCH_TOOL_NAME } from '../src/host/exercise-batch-tool.js'
import { NOTE_CARD_TOOL_NAME } from '../src/host/note-card-tool.js'
import { PAGE_TOOL_NAME } from '../src/host/page-tool.js'
import { SPLIT_TOOL_NAME } from '../src/host/split-tool.js'
import { createTextTools, FIND_TOOL_NAME, INDEX_TOOL_NAME, TEXT_TOOL_NAME } from '../src/host/text-tool.js'
import { TOOLS, TOOL_NAMES } from '../src/host/tools.js'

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

/** The names and order `host-test` prints, frozen as the model-facing contract. */
const EXPECTED = ['pdf_page', 'pdf_text', 'pdf_find', 'chapter_index', 'article_pdf', 'concept_mark', 'note_cards_put', 'general_library_read', 'general_attachment_read', 'pdfdesk_split', 'pdfdesk_exercise_batch']

ok('the registry is a frozen, non-empty list',
  Array.isArray(TOOLS) && TOOLS.length > 0 && Object.isFrozen(TOOLS) && TOOLS.every(Object.isFrozen))
ok('every name is unique', new Set(TOOL_NAMES).size === TOOL_NAMES.length, TOOL_NAMES)
ok('the names and order are the documented contract', TOOL_NAMES.join(',') === EXPECTED.join(','), TOOL_NAMES)
ok('every row has a registration label',
  TOOLS.every(item => typeof item.effect === 'string' && item.effect.startsWith('pdfdesk: ')), TOOLS.map(item => item.effect))
ok('registration labels are unique', new Set(TOOLS.map(item => item.effect)).size === TOOLS.length)
ok('the table uses each module\'s own name constant',
  TOOL_NAMES[0] === PAGE_TOOL_NAME
  && TOOL_NAMES[1] === TEXT_TOOL_NAME
  && TOOL_NAMES[2] === FIND_TOOL_NAME
  && TOOL_NAMES[3] === INDEX_TOOL_NAME
  && TOOL_NAMES[4] === ARTICLE_TOOL_NAME
  && TOOL_NAMES[5] === CONCEPT_TOOL_NAME
  && TOOL_NAMES[6] === NOTE_CARD_TOOL_NAME
  && TOOL_NAMES[7] === GENERAL_LIBRARY_TOOL_NAME
  && TOOL_NAMES[8] === GENERAL_ATTACHMENT_TOOL_NAME
  && TOOL_NAMES[9] === SPLIT_TOOL_NAME
  && TOOL_NAMES[10] === EXERCISE_BATCH_TOOL_NAME)

// Each definition still carries its own `applies` predicate. The official
// AgentToolRegistry adapter reads it per Agent; DSH 0.3's single-argument
// register(tool) does not interpret an applies/when property at all.
const textTools = createTextTools({
  config: { toolsDir: '' },
  // `applies` asks the locator for the chapter and compares against null, so the
  // stub must return a chapter object or null — never a bare boolean.
  chapters: { chapterCached: async sessionId => (sessionId === 's-chapter' ? { book: 'b', code: 'c' } : null) },
  run: async () => '',
})
ok('pdf_text carries its own applies predicate', typeof textTools.text.applies === 'function', typeof textTools.text.applies)
ok('pdf_find carries its own applies predicate', typeof textTools.find.applies === 'function', typeof textTools.find.applies)
ok('the predicate answers per session, like the other tools',
  (await textTools.text.applies('s-chapter')) === true
  && (await textTools.find.applies('s-chapter')) === true
  && (await textTools.text.applies('s-other')) === false)

// The wiring must go through the table: a hand-registered tool would drift from
// it silently (that is exactly what the pre-registry code did, five times).
const index = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
ok('index.js registers by iterating the registry', index.includes('for (const entry of TOOLS)'))
ok('index.js no longer spells a per-tool effect string',
  !index.includes("'pdfdesk: pdf_page tool'") && !index.includes("'pdfdesk: concept_mark tool'"))
ok('the registry is imported by index.js', index.includes("from './src/host/tools.js'"))
ok('index.js uses the per-Agent registry shape accepted by ctx.tools.include()',
  index.includes('new AgentGrantRegistry()') && !index.includes("@deepseek-ai/dsh-tools/pipeline"))
ok('index.js registers definitions in the scoped registry and includes it',
  index.includes('scoped.register(tool)') && index.includes('toolRegistry.include(scoped)'))
ok('index.js passes no ignored visibility object to register()',
  !index.includes('register(tool, {') && !index.includes('when: async context'))

// Negative control: dropping a row from a copy of the table must fail the
// frozen-contract check, which is what makes the list a guard.
const shrunk = TOOL_NAMES.filter(name => name !== 'pdf_page')
ok('negative control: a missing tool is caught', shrunk.join(',') !== EXPECTED.join(','))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`TOOLS FAILED (${failures})`)
  process.exit(1)
}
console.log('tools ok')
