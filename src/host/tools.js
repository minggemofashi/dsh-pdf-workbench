/**
 * The reader's tools, in registration order.
 *
 * This is the registry Phase 4 asks for (`TOOLS`): adding a tool means one row
 * here, one factory in its module, and one entry in the map `index.js` builds —
 * the loop below then registers every row with the same `applies` predicate
 * rule. The names are the model-facing contract, so `test/tools.test.mjs`
 * freezes them: renaming one without meaning to is a breaking change for every
 * conversation prompt that mentions it.
 *
 * Each tool module exports its own `*_TOOL_NAME`, so this table and the tool
 * definition cannot spell the name differently.
 *
 * @module dsh-pdf-workbench/host/tools
 */
import { ARTICLE_TOOL_NAME } from './article-tool.js'
import { CONCEPT_TOOL_NAME } from './concept-tool.js'
import { GENERAL_ATTACHMENT_TOOL_NAME } from './general-attachment-tool.js'
import { GENERAL_LIBRARY_TOOL_NAME } from './general-library-tool.js'
import { EXERCISE_BATCH_TOOL_NAME } from './exercise-batch-tool.js'
import { NOTE_CARD_TOOL_NAME } from './note-card-tool.js'
import { PAGE_TOOL_NAME } from './page-tool.js'
import { SPLIT_TOOL_NAME } from './split-tool.js'
import { FIND_TOOL_NAME, INDEX_TOOL_NAME, TEXT_TOOL_NAME } from './text-tool.js'

/**
 * Every tool this package registers, in the order it registers them.
 * @type {ReadonlyArray<{ name: string, effect: string }>}
 */
export const TOOLS = Object.freeze([
  Object.freeze({ name: PAGE_TOOL_NAME, effect: 'pdfdesk: pdf_page tool' }),
  Object.freeze({ name: TEXT_TOOL_NAME, effect: 'pdfdesk: pdf_text tool' }),
  Object.freeze({ name: FIND_TOOL_NAME, effect: 'pdfdesk: pdf_find tool' }),
  Object.freeze({ name: INDEX_TOOL_NAME, effect: 'pdfdesk: chapter_index tool' }),
  Object.freeze({ name: ARTICLE_TOOL_NAME, effect: 'pdfdesk: article_pdf tool' }),
  Object.freeze({ name: CONCEPT_TOOL_NAME, effect: 'pdfdesk: concept_mark tool' }),
  Object.freeze({ name: NOTE_CARD_TOOL_NAME, effect: 'pdfdesk: note_cards_put tool' }),
  Object.freeze({ name: GENERAL_LIBRARY_TOOL_NAME, effect: 'pdfdesk: general_library_read tool' }),
  Object.freeze({ name: GENERAL_ATTACHMENT_TOOL_NAME, effect: 'pdfdesk: general_attachment_read tool' }),
  Object.freeze({ name: SPLIT_TOOL_NAME, effect: 'pdfdesk: pdfdesk_split tool' }),
  Object.freeze({ name: EXERCISE_BATCH_TOOL_NAME, effect: 'pdfdesk: pdfdesk_exercise_batch tool' }),
])

/** The names alone, for tests and docs. */
export const TOOL_NAMES = Object.freeze(TOOLS.map(item => item.name))
