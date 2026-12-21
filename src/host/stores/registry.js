/**
 * The store registry: the one list that says which durable stores exist, where
 * they live, and what their on-disk format is.
 *
 * Phase 1.3 moved every store under `src/host/stores/`; this table is the
 * Phase 4 registration the plan asks for, seeded early so nothing can be added
 * to the folder without appearing here (and vice versa — `test/stores.test.mjs`
 * fails on either side of that mismatch).
 *
 * `scope`:
 *   - `plugin`  — one file per profile under `~/.dsh/pdfdesk/`;
 *   - `library` — inside the library, so it travels with the books
 *                 (`<库>/.pdfdesk/<域>/…`).
 *
 * @module dsh-pdf-workbench/stores/registry
 */

/** @typedef {{ id: string, module: string, scope: 'plugin' | 'library', format: string, note?: string }} StoreEntry */

/** Every durable store, in directory order. */
export const STORES = /** @type {StoreEntry[]} */ ([
  { id: 'shelves', module: './shelves.js', scope: 'plugin', format: 'version 1: { libraries: { <id>: { hidden, shelves, main } } }' },
  { id: 'state', module: './state.js', scope: 'plugin', format: 'version 4: { view, bookId, activeChapter, expandedByBook, lastReadByBook, reader, updatedAt }' },
  { id: 'pending', module: './pending.js', scope: 'plugin', format: 'version 1: { entries: { <sessionId>: { title, bookId, code, mode, createdAt } } }' },
  { id: 'general', module: './general.js', scope: 'plugin', format: 'version 2: { entries: { <sessionId>: { workspaceId, cwd, createdAt, startedAt, trashedAt } } }' },
  { id: 'generalAttachments', module: './general-attachments.js', scope: 'plugin', format: 'files under the chosen root/<sessionId>/ (default general/attachments/) plus hidden .pdfdesk-question-html.json generated-HTML ownership manifest' },
  { id: 'generalAttachmentSettings', module: './general-attachment-settings.js', scope: 'plugin', format: 'version 1: { root: string | null } (user-selected shared attachment directory; null = config default)' },
  { id: 'generalDocuments', module: './general-documents.js', scope: 'plugin', format: 'version 1: { sessions: { <sessionId>: { mode, modeChosen, documents: [ { id, title, map?, questions: [ { id, prompt, answerHtml, createdAt, updatedAt } ], createdAt, updatedAt } ] } } }' },
  { id: 'links', module: './links.js', scope: 'plugin', format: 'version 1: { links: { <sessionId>: [ { bookId, code, mode, createdAt } ] } }' },
  { id: 'bookmarks', module: './bookmarks.js', scope: 'library', format: 'format 1: { book, code, bookmarks: [ { id, title, page, createdAt } ] }' },
  { id: 'questions', module: './questions.js', scope: 'library', format: 'format 1: { book, code, next, questions: [ { id, name, page, rect, createdAt } ] }' },
  { id: 'blanks', module: './blanks.js', scope: 'library', format: 'format 1: { book, code, blanks: [ { id, title, size, elements, … } ] }' },
  { id: 'journal', module: './journal.js', scope: 'library', format: 'one Markdown file per day: .pdfdesk/journal/<YYYY-MM-DD>.md' },
  { id: 'concepts', module: './concepts.js', scope: 'library', format: 'format 1: { book, concepts: [ { name, state, seenAt, … } ] }' },
  { id: 'attachments', module: './attachments.js', scope: 'library', format: 'files under .pdfdesk/attachments/<书>/<章>/ (name + size rules, no version field)' },
  { id: 'annotations', module: './annotations.js', scope: 'library', format: 'format 1: { book, code, pages: { <page>: { marks, masks } }, updatedAt }' },
  { id: 'products', module: './products.js', scope: 'library', format: 'format 2: { book, code, products: { <stem>: { id, stem, book, code, files: [{ name, kind }], source: { sessionId, mode }, createdAt, updatedAt, title } } } }; format 1 rows are adapted on read' },
  { id: 'source', module: './source.js', scope: 'library', format: 'format 1: { book, code, provider, pdf, quality, sections: [ { id, number, title, page, order } ], theorems: [ { id, kind, number, title, page, pageEnd, statement, proofId } ], proofs: [ { id, theoremId, steps: [ { n, page, text } ] } ], figures, tables, updatedAt }' },
  { id: 'notebook', module: './notebook.js', scope: 'library', format: 'format 1: { book, code, updatedAt, cards: [ { id, address, kind, title?, page?, blocks: [ { id, type, title?, text?, fields?, source?, createdAt } ], hidden, deletedAt, review } ], prune: [ { cardId, blockId?, at, action } ] }' },
])

/** The store ids, for a quick membership check. */
export const STORE_IDS = STORES.map(entry => entry.id)
