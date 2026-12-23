/**
 * N3: the answer card a Q&A turn appends, and the two notebook verbs it feeds.
 *
 * Every 答疑 answer now ends with one fenced block:
 *
 *   ```pdfdesk-card
 *   {"address":"s-1.1","blocks":[{"type":"qa","fields":{…}}]}
 *   ```
 *
 * The fence is a protocol, not content: the bubble strips it before rendering,
 * `extractCard` parses the first one, and the 「收入笔记」 button under the answer
 * reads it. A missing or broken fence is never an error — an older answer has no
 * card at all, and a transport failure only hides/says what the button tried.
 *
 * 2026-12-14 (T-111): a 习题 answer ends with a second protocol fence,
 * `pdfdesk-solutions`, carrying the solved problems. It shares this scanner
 * (`scanFences`, which takes the tags it should remove) so one rule strips
 * every protocol block from a bubble; `solutions.js` reads that fence.
 *
 * The pure half here is testable without React or a network: the fence scan (a
 * streaming row can have an unclosed fence, whose half-written JSON must never
 * paint), the qa card projection, the token estimate the confirm question
 * shows, and the small button state machine. The transport half is the only
 * place the browser knows the notebook/absorb shapes:
 *
 *   GET  notebook?book&code        → { ok, notebook }
 *   POST notebook                  → { ok, notebook }   (action add-block)
 *   POST note-task { kind: absorb }→ { ok, taskId }
 *   POST note-task { kind: locate }→ { ok, taskId }
 *   GET  note-task?task            → { ok, task }
 *
 * No storage key: the notebook on disk is the durable record, and the button's
 * own phase lives in the component.
 * @module dsh-pdf-workbench/client/features/chat/card
 */
import { request, requestRaw } from '../../shared/api.js'
import { noteTaskNextDelay } from '../notes/task.js'
import { chatFirstImageOf } from './message.js'

    /** The fence info string the answer card uses. */
    const CARD_FENCE_TAG = 'pdfdesk-card'

    /**
     * The fence info string an exercise answer's solutions use (2026-12-14,
     * T-111). One 习题 turn ends with the solved problems in this fence, one
     * segment per address; the client posts the body to the Host's
     * `exercise-page` route and the bubble never paints it. It is a protocol
     * block exactly like the card fence, so both share one scanner.
     */
    const SOLUTIONS_FENCE_TAG = 'pdfdesk-solutions'

    /**
     * Structured exercise-bank metadata (2026-12-16). It rides in the same
     * solving answer as the solutions fence, but is one JSON array for the
     * whole group so the Host can build the star map for every question, not
     * only the picked ones. It is a protocol block too and is never painted.
     */
    const EXERCISE_META_FENCE_TAG = 'pdfdesk-exercise-meta'

    /**
     * The opening line of any protocol fence: ```tag / ~~~tag.
     * `\x60` is the backtick; spelling it out keeps the character out of the
     * source, where the repo's naive comment/string scanner would read it as an
     * unclosed template literal.
     */
    const FENCE_OPEN = /^\s{0,3}(\x60{3,}|~{3,})\s*([A-Za-z][A-Za-z0-9-]*)\s*$/iu

    /**
     * The fence tags a chat bubble never paints: the answer card and the
     * exercise solutions. `scanFences` takes the subset one caller wants, so
     * the card parser keeps ignoring a solutions fence and vice versa.
     */
    const PROTOCOL_FENCE_TAGS = Object.freeze([CARD_FENCE_TAG, SOLUTIONS_FENCE_TAG, EXERCISE_META_FENCE_TAG])

    /** The button phases; `hidden` is the no-notes/no-card state, not a phase. */
    const INCOME_PHASES = Object.freeze(['idle', 'asking', 'working', 'done', 'error'])

    /** Poll cadence of one absorb task. */
    const INCOME_POLL_MS = 1000

    /**
     * The budget of one `answer-card` call. The Host caps its model fallback at
     * 45 s, so the client must outlast that cap instead of the generic 12 s.
     */
    const ANSWER_CARD_TIMEOUT_MS = 60 * 1000

    /**
     * The per-message answer-card memory. A generated card is UI state only:
     * the notebook stays the durable record, and this map is what keeps
     * 「加载卡片」 visible after the chat list re-renders or the pane unmounts.
     * Keys are `sessionId|messageKey`; nothing is persisted.
     */
    const ANSWER_CARD_MEMORY = new Map()

    /** A trimmed string, or '' for anything else. */
    function textOf(value) {
      return typeof value === 'string' ? value.trim() : ''
    }

    /** Characters of one stored `qa.fields.answer` (the Host's `NOTE_FIELD_LIMIT`). */
    const ANSWER_MATCH_ANSWER_CHARS = 8000

    /** Whether a value is a plain object. */
    function isRecord(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    }

    /** The cards of anything notebook-shaped. */
    function cardsOf(notebook) {
      if (Array.isArray(notebook)) return notebook
      return isRecord(notebook) && Array.isArray(notebook.cards) ? notebook.cards : []
    }

    /**
     * Whether one line closes a fence opened with `marker`.
     * @param {string} line - one source line.
     * @param {string} marker - the opening run (``` or ~~~).
     * @returns {boolean} true for a closing fence.
     */
    function isClosingFence(line, marker) {
      const text = String(line ?? '').trim()
      if (text === '') return false
      const char = marker[0]
      let run = 0
      while (run < text.length && text[run] === char) run += 1
      return run >= marker.length && text.slice(run).trim() === ''
    }

    /**
     * Remove every protocol fence of the named tags from a message and collect
     * their bodies.
     *
     * An unclosed fence (a live stream) removes everything from its opener to
     * the end: the half-written JSON must never be visible, and its `closed`
     * flag keeps `extractCard` from parsing a body the model has not finished.
     * Each block keeps the `tag` it was opened with, so a caller can tell the
     * answer card from the exercise solutions in the same message, and its
     * `raw` text (the fence lines included) for a caller that has to forward the
     * block verbatim.
     * @param {unknown} source - the message text.
     * @param {ReadonlyArray<string>} tags - the info strings to take out.
     * @returns {{ blocks: Array<{ tag: string, body: string, raw: string, closed: boolean }>, text: string }} the fence bodies and the remaining text.
     */
    function scanFences(source, tags) {
      const text = String(source === null || source === undefined ? '' : source).replace(/\r\n?/gu, '\n')
      const wanted = Array.isArray(tags) ? new Set(tags.map(tag => String(tag).toLowerCase())) : new Set()
      const lines = text.split('\n')
      const kept = []
      const blocks = []
      let index = 0
      while (index < lines.length) {
        const open = FENCE_OPEN.exec(lines[index])
        if (open === null) {
          kept.push(lines[index])
          index += 1
          continue
        }
        const tag = String(open[2]).toLowerCase()
        if (!wanted.has(tag)) {
          // Another language's fence (` ```js `): code, not a protocol block.
          kept.push(lines[index])
          index += 1
          continue
        }
        const start = index
        const marker = open[1]
        const body = []
        let cursor = index + 1
        let closed = false
        while (cursor < lines.length) {
          if (isClosingFence(lines[cursor], marker)) {
            closed = true
            break
          }
          body.push(lines[cursor])
          cursor += 1
        }
        const end = closed ? cursor + 1 : cursor
        blocks.push({ tag, body: body.join('\n').trim(), raw: lines.slice(start, end).join('\n'), closed })
        index = closed ? cursor + 1 : cursor
        // The fence leaves one blank line where it stood, so the words before
        // and after it stay separate paragraphs instead of merging.
        kept.push('')
      }
      // A message without the fence is returned untouched (no trim, no line
      // collapsing), so this helper cannot restyle an old answer.
      if (blocks.length === 0) return { blocks, text }
      return { blocks, text: kept.join('\n').replace(/\n{3,}/gu, '\n\n').trim() }
    }

    /**
     * Remove every answer-card fence from a message and collect its bodies.
     * @param {unknown} source - the message text.
     * @returns {{ blocks: Array<{ tag: string, body: string, closed: boolean }>, text: string }} the fence bodies and the remaining text.
     */
    function scanCardFences(source) {
      return scanFences(source, [CARD_FENCE_TAG])
    }

    /**
     * The visible text of a message: the same words without the protocol
     * fences (the answer card and the exercise solutions).
     * Safe for a streaming row whose fence is not closed yet.
     * @param {unknown} text - the message text.
     * @returns {string} the text a person should read.
     */
    function stripCardFence(text) {
      if (typeof text !== 'string') return ''
      return scanFences(text, PROTOCOL_FENCE_TAGS).text
    }

    /**
     * Read the first answer card out of a message.
     *
     * The returned `card` is null whenever the fence is missing, unclosed or its
     * JSON is not a `{ address, blocks }` envelope — the caller hides the button
     * and never reports an error. `textWithoutFence` is still the stripped text
     * in that case, so a broken card cannot leak its JSON into the bubble.
     *
     * An empty `address` is still a card (2026-12-13 late): the model writes one
     * when nothing in the turn named the printed item, and the Host resolves it
     * from the card's own position. Only a missing address (not a string) is not
     * an envelope.
     * @param {unknown} text - the message text.
     * @returns {{ card: object | null, textWithoutFence: string } | null} the card, or null for a non-string input.
     */
    function extractCard(text) {
      if (typeof text !== 'string') return null
      const scan = scanCardFences(text)
      const first = scan.blocks.find(block => block.closed === true)
      let card = null
      if (first !== undefined) {
        let parsed = null
        try {
          parsed = JSON.parse(first.body)
        } catch {
          parsed = null
        }
        if (isRecord(parsed)
          && typeof parsed.address === 'string'
          && Array.isArray(parsed.blocks) && parsed.blocks.length > 0) {
          card = parsed
        }
      }
      return { card, textWithoutFence: scan.text }
    }

    /**
     * The first qa block of one card, whatever its address.
     *
     * The address-less card is the reason this is separate from
     * {@link qaCardOf}: the row still needs to know a qa block is there (it
     * offers the Host's identification path) while loading still needs a real
     * address.
     * @param {unknown} card - the parsed card.
     * @returns {{ address: string, block: object, fields: Record<string, string> } | null} the qa block, or null.
     */
    function qaBlockOf(card) {
      if (!isRecord(card)) return null
      // The envelope is validated field by field above; the cast only names the
      // two keys this reader touches.
      const record = /** @type {{ address?: unknown, blocks?: unknown }} */ (card)
      if (!Array.isArray(record.blocks)) return null
      for (const block of record.blocks) {
        if (!isRecord(block) || block.type !== 'qa') continue
        return { address: textOf(record.address), block, fields: isRecord(block.fields) ? block.fields : {} }
      }
      return null
    }

    /**
     * The qa block of one answer card, if it has one.
     *
     * Only a card with a usable address and at least one qa block can be
     * absorbed; a fence carrying another block type is a plain chat message and
     * keeps no button.
     * @param {unknown} card - the parsed card.
     * @returns {{ address: string, block: object, fields: Record<string, string> } | null} the qa block, or null.
     */
    function qaCardOf(card) {
      const qa = qaBlockOf(card)
      return qa === null || qa.address === '' ? null : qa
    }

    /**
     * Add the answer's generated image to a card as one `figure` block, unless
     * the card already carries one. The image path stays absolute here; the
     * Host copies it into the chapter's illustration folder on write.
     * @param {unknown} card - the parsed answer card.
     * @param {unknown} text - the answer text.
     * @returns {object | null} the card with its figure block.
     */
    function cardWithFigure(card, text) {
      if (!isRecord(card)) return null
      const blocks = Array.isArray(card.blocks) ? card.blocks : []
      if (blocks.some(block => isRecord(block) && block.type === 'figure')) return card
      const image = chatFirstImageOf(text)
      if (image === null) return card
      const caption = image.alt.trim() || '图'
      return { ...card, blocks: [...blocks, { type: 'figure', title: caption, text: `![图](${image.src})` }] }
    }

    /**
     * The figure blocks of one card.
     * @param {unknown} card - the parsed answer card.
     * @returns {object[]} the figure blocks.
     */
    function figureBlocksOf(card) {
      if (!isRecord(card) || !Array.isArray(card.blocks)) return []
      return card.blocks.filter(block => isRecord(block) && block.type === 'figure')
    }

    /** The block types one answer card may write into a notebook. */
    const CARD_WRITE_TYPES = Object.freeze(['qa', 'guide-derivation'])

    /* --------------------------------------- the 拆解 scaffold (S4) -- */
    // A 拆解 answer carries its simpler problems in the same `pdfdesk-card`
    // fence, under a `scaffold` key; the exercise page (not the chat) renders
    // them. The browser's only job is one write of that structure to the Host,
    // so everything here is a pure shape check plus one transport call.

    /** The three ways one 拆解 turn may take a problem apart; a fence names one. */
    const SCAFFOLD_MODES = Object.freeze(['same', 'steps', 'auto'])

    /** The most steps one fence may carry (the Host caps at six; the contract asks 2–4). */
    const SCAFFOLD_STEPS_MAX = 6

    /**
     * The `scaffold` of one answer card, validated, or null.
     *
     * A 拆解 answer's fence adds this one key beside `address` and `blocks`; a
     * 检验 answer and a plain Q&A have none. A malformed value (an unknown
     * mode, no steps, too many, a step without a statement, a non-string
     * title/proof) reads as absent, so the caller writes nothing and never
     * reports an error: the answer itself stays readable either way.
     * @param {unknown} card - the parsed `pdfdesk-card` envelope.
     * @returns {{ mode: string, steps: Array<{ title: string, statement: string, proof: string }> } | null} the scaffold, or null.
     */
    function scaffoldOf(card) {
      if (!isRecord(card)) return null
      const record = /** @type {{ scaffold?: unknown }} */ (card)
      if (!isRecord(record.scaffold)) return null
      const scaffold = /** @type {{ mode?: unknown, steps?: unknown }} */ (record.scaffold)
      const mode = textOf(scaffold.mode)
      if (!SCAFFOLD_MODES.includes(mode)) return null
      if (!Array.isArray(scaffold.steps)) return null
      const raw = scaffold.steps
      if (raw.length === 0 || raw.length > SCAFFOLD_STEPS_MAX) return null
      const steps = /** @type {Array<{ title: string, statement: string, proof: string }>} */ ([])
      for (const item of raw) {
        if (!isRecord(item)) return null
        const step = /** @type {{ title?: unknown, statement?: unknown, proof?: unknown }} */ (item)
        const statement = textOf(step.statement)
        if (statement === '') return null
        if (step.title !== undefined && typeof step.title !== 'string') return null
        if (step.proof !== undefined && typeof step.proof !== 'string') return null
        steps.push({ title: textOf(step.title), statement, proof: textOf(step.proof) })
      }
      return { mode, steps }
    }

    /**
     * One scaffold's steps cut to the three keys the Host stores.
     *
     * The fence is model output, so an extra field on one step must never reach
     * the request: the page stores `title` / `statement` / `proof` and nothing
     * else. A step that is not an object is skipped; the text fields read as ''
     * when absent, which the Host accepts.
     * @param {unknown} scaffold - a {@link scaffoldOf} result (or anything `{ steps }`-shaped).
     * @returns {Array<{ title: string, statement: string, proof: string }>} the clean steps.
     */
    function stepsOf(scaffold) {
      const record = isRecord(scaffold) ? scaffold : {}
      const raw = /** @type {{ steps?: unknown }} */ (record).steps
      if (!Array.isArray(raw)) return []
      const steps = /** @type {Array<{ title: string, statement: string, proof: string }>} */ ([])
      for (const item of raw) {
        if (!isRecord(item)) continue
        const step = /** @type {{ title?: unknown, statement?: unknown, proof?: unknown }} */ (item)
        steps.push({ title: textOf(step.title), statement: textOf(step.statement), proof: textOf(step.proof) })
      }
      return steps
    }

    /**
     * The first piece of bare Unicode maths in a Markdown field, or ''.
     *
     * A scaffold step's `title` / `statement` / `proof` go through the same
     * Markdown + KaTeX pipeline as the page, so a formula has to be delimited
     * as maths. After the legal spans (`$…$`, `$$…$$`, `\(…\)`, `\[…\]`) and
     * inline code are removed, a `∑`, a Unicode superscript/subscript, `≤/≃`,
     * `^`, `_` or a bare `\command` left in the prose is a field the page can
     * only print verbatim. That is what a model writes when it formats the
     * JSON field as a plain-text summary instead of Markdown.
     * @param {unknown} text - one step field.
     * @returns {string} the offending snippet, or '' when the field is clean.
     */
    function bareMathOf(text) {
      const stripped = String(text ?? '')
        .replace(/\$\$[\s\S]*?\$\$/gu, ' ')
        .replace(/\$[^$\n]*?\$/gu, ' ')
        .replace(/\\\[[\s\S]*?\\\]/gu, ' ')
        .replace(/\\\([\s\S]*?\\\)/gu, ' ')
        .replace(/\x60[^\x60\n]*\x60/gu, ' ')
      const match = /[\u2070-\u209F\u00B2\u00B3\u00B9\u00BC-\u00BE]|[∑∏∐∫∮√∞≤≥≠≈≃≅∼≡∈∉∋⊂⊆⊃⊇∪∩∀∃⇒⇔→←↦±×÷∂∇∝∴∵∠⊥∥⊙⊗⊕]|\^|_|\\[A-Za-z]+/u.exec(stripped)
      return match === null ? '' : match[0]
    }

    /**
     * The first scaffold field that still contains bare Unicode maths.
     *
     * The caller checks this before posting `/pdfdesk/artifact-scaffold`: a
     * card whose prose formulas are not LaTeX must not replace the card on the
     * page (the old card stays read until the model answers properly).
     * @param {unknown} steps - `scaffold.steps` (or anything step-shaped).
     * @returns {{ index: number, field: 'title' | 'statement' | 'proof', sample: string } | null} the first offending field, or null.
     */
    function scaffoldMathIssue(steps) {
      const list = Array.isArray(steps) ? steps : []
      for (let index = 0; index < list.length; index += 1) {
        const item = list[index]
        if (!isRecord(item)) continue
        const step = /** @type {{ title?: unknown, statement?: unknown, proof?: unknown }} */ (item)
        const fields = /** @type {Array<'title' | 'statement' | 'proof'>} */ (['title', 'statement', 'proof'])
        for (const field of fields) {
          const sample = bareMathOf(step[field])
          if (sample !== '') return { index, field, sample }
        }
      }
      return null
    }

    /**
     * The `.md` name one 拆解 write names its product by.
     *
     * The act carries the product's bare stem, so the name is usually the stem
     * plus `.md`. A link that already carries an extension is never doubled:
     * `.md` / `.markdown` pass through, and an `.html` screen product is named
     * by its Markdown source, which is the file the Host reads.
     * @param {unknown} link - the act's product stem.
     * @returns {string} the name, or '' when there is no stem.
     */
    function artifactScaffoldName(link) {
      const stem = textOf(link)
      if (stem === '') return ''
      if (/^\.(?:md|markdown)$/iu.test(stem)) return ''
      if (/\.(?:md|markdown)$/iu.test(stem)) return stem
      const head = stem.replace(/\.html?$/iu, '')
      return head === '' ? '' : `${head}.md`
    }

    /**
     * The body of one `POST /pdfdesk/artifact-scaffold` call.
     * @param {{ book?: unknown, code?: unknown, name?: unknown, address?: unknown, mode?: unknown, steps?: unknown }} input - the chapter, the product and the steps.
     * @returns {{ book: string, code: string, name: string, address: string, mode: string, steps: Array<{ title: string, statement: string, proof: string }> }} the request body.
     */
    function artifactScaffoldBody(input) {
      const record = isRecord(input) ? input : {}
      return {
        book: textOf(record.book),
        code: textOf(record.code),
        name: textOf(record.name),
        address: textOf(record.address),
        mode: textOf(record.mode),
        steps: stepsOf(record),
      }
    }

    /**
     * The first writable block of one answer card: a `qa` block (the income
     * row's shape) or a `guide-derivation` block (the 按例子证明 answer's shape).
     *
     * The envelope is the same `{ address, blocks }` card every fenced answer
     * uses; only the block type says which route the block takes into the
     * notebook. An unknown block type (an `exercise` / `guide-card` / … block)
     * is not writable here and yields null, exactly as a qa-less card did
     * before.
     * @param {unknown} card - the parsed card.
     * @returns {{ address: string, block: object, fields: Record<string, string> } | null} the block, or null.
     */
    function cardWriteBlockOf(card) {
      if (!isRecord(card)) return null
      const record = /** @type {{ address?: unknown, blocks?: unknown }} */ (card)
      const address = textOf(record.address)
      const block = answerCardBlockOf(card)
      if (address === '' || block === null) return null
      return { address, block, fields: isRecord(block.fields) ? block.fields : {} }
    }

    /** JSON length of a value, 0 when it cannot be serialised. */
    function jsonSize(value) {
      try {
        const text = JSON.stringify(value)
        return typeof text === 'string' ? text.length : 0
      } catch {
        return 0
      }
    }

    /**
     * What the confirm question's 「约 {tokens} tokens」 says.
     *
     * The estimate is deliberately coarse (the card plus the notebook projection,
     * 20 characters per token, rounded to 10, never below 10) because it is a
     * warning about a paid turn, not a bill. The copy always shows 约.
     * @param {unknown} card - the parsed card.
     * @param {unknown} notebook - the current notebook.
     * @returns {number} a positive multiple of 10.
     */
    function cardTokenEstimate(card, notebook) {
      const chars = jsonSize(card) + jsonSize(notebook)
      return Math.max(10, Math.round(chars / 20) * 10)
    }

    /**
     * Whether the notebook already has a card at an address.
     * @param {unknown} notebook - the current notebook.
     * @param {unknown} address - a P4 address.
     * @returns {boolean} true when the address is already stored.
     */
    function cardHasAddress(notebook, address) {
      const wanted = textOf(address)
      if (wanted === '') return false
      return cardsOf(notebook).some(card => isRecord(card) && textOf(card.address) === wanted)
    }

    /**
     * The cards an unresolved answer can be filed under: existing notebook
     * cards first (their order), then the chapter's skeleton entries whose
     * address is not already a card. A source-only entry is a create target:
     * the write path upserts its card before adding the block. Deleted cards
     * stay out and suppress a source entry with the same address (upsert keeps
     * a tombstone, so offering it would be a dead target). Colliding labels get
     * their address appended so the reader can tell them apart.
     * @param {unknown} notebook - the chapter's notebook.
     * @param {unknown[]} [sourceTargets] - entries from `GET /notebook?targets=1`.
     * @returns {Array<{ address: string, title: string, page: number, label: string }>} the choices.
     */
    function answerCardTargets(notebook, sourceTargets = []) {
      const targets = []
      const seen = new Set()
      const occupied = new Set()
      for (const card of cardsOf(notebook)) {
        if (!isRecord(card)) continue
        const address = textOf(card.address)
        if (address !== '') occupied.add(address)
        if (card.deletedAt !== null && card.deletedAt !== undefined) continue
        if (address === '' || seen.has(address)) continue
        seen.add(address)
        const page = Number(card.page)
        targets.push({
          address,
          title: textOf(card.title),
          page: Number.isFinite(page) && page > 0 ? Math.round(page) : 0,
          label: '',
        })
      }
      for (const target of Array.isArray(sourceTargets) ? sourceTargets : []) {
        if (!isRecord(target)) continue
        const address = textOf(target.address)
        if (address === '' || occupied.has(address) || seen.has(address)) continue
        seen.add(address)
        const page = Number(target.page)
        targets.push({
          address,
          title: textOf(target.title),
          page: Number.isFinite(page) && page > 0 ? Math.round(page) : 0,
          label: textOf(target.label),
        })
      }
      const labels = targets.map(target => {
        if (target.label !== '') return target.label
        const name = target.title !== '' ? target.title : target.address
        return target.page > 0 ? `${name} · 第 ${target.page} 页` : name
      })
      const counts = new Map()
      for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1)
      return targets.map((target, index) => ({
        ...target,
        label: counts.get(labels[index]) > 1 ? `${labels[index]}（${target.address}）` : labels[index],
      }))
    }

    /**
     * The first writable block of one card, regardless of its address. A
     * manual target chosen in the chat row supplies the address, so an
     * address-less fence still has its `qa` or `guide-derivation` block to
     * write.
     * @param {unknown} card - the parsed card.
     * @returns {object | null} the writable block, or null.
     */
    function answerCardBlockOf(card) {
      if (!isRecord(card) || !Array.isArray(card.blocks)) return null
      for (const block of card.blocks) {
        if (isRecord(block) && CARD_WRITE_TYPES.includes(block.type)) return block
      }
      return null
    }

    /**
     * A string exactly as stored, or '' for anything else.
     *
     * Deliberately not {@link textOf}: the Host's block signature compares the
     * raw stored values, so trimming one side here would make two identical
     * blocks look different.
     * @param {unknown} value - candidate.
     * @returns {string} the string.
     */
    function rawTextOf(value) {
      return typeof value === 'string' ? value : ''
    }

    /**
     * The content signature 「加载卡片」 compares with.
     *
     * Mirrors the Host's `blockSignature`: `type` + `text` + `link` + the named
     * fields, ignoring the Host-owned `id`, `title`, `createdAt` and `source`.
     * The field keys are sorted, because the browser keeps the fence's key
     * order while the stored block is in schema order and the two must still be
     * one block.
     * @param {unknown} block - a stored or incoming block.
     * @returns {string} the signature ('' for garbage).
     */
    function answerBlockSignature(block) {
      if (!isRecord(block)) return ''
      const record = /** @type {{ type?: unknown, text?: unknown, link?: unknown, fields?: unknown }} */ (block)
      const fields = isRecord(record.fields)
        ? /** @type {Record<string, unknown>} */ (record.fields)
        : {}
      return JSON.stringify({
        type: rawTextOf(record.type),
        text: rawTextOf(record.text),
        link: rawTextOf(record.link),
        // The Host drops named fields whose value is blank, so a model's
        // `check: ""` cannot make the same stored block look different.
        fields: Object.keys(fields).sort()
          .map(key => [key, rawTextOf(fields[key])])
          .filter(pair => pair[1].trim() !== ''),
      })
    }

    /**
     * Whether the notebook already stores this block at one address.
     *
     * The whole-content signature test: an answer whose block is already on the
     * card (the walk turn wrote it back) greys 「加载卡片」 out instead of posting
     * it a second time. A field the Host would drop can only delay the grey out;
     * the Host's own `cardHasBlock` still refuses the second write.
     * @param {unknown} notebook - the chapter's notebook.
     * @param {unknown} address - the answered P4 address.
     * @param {unknown} block - the block the row would write.
     * @returns {boolean} true when an equivalent block is already stored.
     */
    function notebookHasBlock(notebook, address, block) {
      const target = textOf(address)
      const wanted = answerBlockSignature(block)
      if (target === '' || wanted === '') return false
      for (const card of cardsOf(notebook)) {
        if (!isRecord(card) || textOf(card.address) !== target) continue
        const blocks = Array.isArray(card.blocks) ? card.blocks : []
        return blocks.some(item => isRecord(item) && answerBlockSignature(item) === wanted)
      }
      return false
    }

    /**
     * The one stored qa block an answer is already filed as (2026-12-15).
     *
     * A locate write may give an address-less answer a printed item without
     * changing its chat message, so the durable link is the stored block:
     * `qa.fields.answer` must equal the visible, trimmed answer text the Host
     * kept (`stripCardFence(text).trim().slice(0, 8000)`, the same trim and cap
     * as `runLocateTask`). Only a single exact hit is a link: zero or several
     * matching blocks return null and nothing is guessed. Deleted cards
     * (`deletedAt`) and blocks hidden by a block-level `hide` prune are not
     * links; an ordinary `restore` after a hide makes the block matchable again.
     * @param {unknown} notebook - the chapter's notebook.
     * @param {unknown} text - the chat message text (its protocol fence included).
     * @returns {{ address: string, blockId: string, question: string } | null} the unique stored qa block, or null.
     */
    function linkedAnswerBlock(notebook, text) {
      const visible = stripCardFence(typeof text === 'string' ? text : '').trim().slice(0, ANSWER_MATCH_ANSWER_CHARS)
      if (visible === '') return null
      const prune = isRecord(notebook) && Array.isArray(notebook.prune) ? notebook.prune : []
      const hits = []
      for (const card of cardsOf(notebook)) {
        if (!isRecord(card)) continue
        if (card.deletedAt !== null && card.deletedAt !== undefined) continue
        const address = textOf(card.address)
        if (address === '') continue
        const cardId = rawTextOf(card.id)
        /** @type {Map<string, string>} */
        const lastAction = new Map()
        for (const entry of prune) {
          if (!isRecord(entry) || rawTextOf(entry.cardId) !== cardId) continue
          const prunedId = textOf(entry.blockId)
          if (prunedId === '') continue
          lastAction.set(prunedId, textOf(entry.action))
        }
        const blocks = Array.isArray(card.blocks) ? card.blocks : []
        for (const block of blocks) {
          if (!isRecord(block) || textOf(block.type) !== 'qa') continue
          const blockId = textOf(block.id)
          if (blockId === '' || lastAction.get(blockId) === 'hide') continue
          const fields = isRecord(block.fields) ? block.fields : {}
          if (rawTextOf(fields.answer) !== visible) continue
          hits.push({ address, blockId, question: textOf(fields.question) })
        }
      }
      return hits.length === 1 ? hits[0] : null
    }

    /**
     * The one stored block matching an address-less card's writable block.
     *
     * A manual target writes the answer card's own qa block (a short summary),
     * not the whole answer `linkedAnswerBlock` matches. The block content is
     * the durable link then: exactly one stored, non-hidden block with the same
     * signature proves this answer is already filed. Zero, several or an
     * unusable block returns null instead of guessing.
     * @param {unknown} notebook - the chapter's notebook.
     * @param {unknown} card - the address-less answer card.
     * @returns {{ address: string, blockId: string, question: string } | null} the unique stored block, or null.
     */
    function linkedAnswerCardBlock(notebook, card) {
      const wanted = answerBlockSignature(answerCardBlockOf(card))
      if (wanted === '') return null
      const prune = isRecord(notebook) && Array.isArray(notebook.prune) ? notebook.prune : []
      const hits = []
      for (const target of cardsOf(notebook)) {
        if (!isRecord(target)) continue
        if (target.deletedAt !== null && target.deletedAt !== undefined) continue
        const address = textOf(target.address)
        if (address === '') continue
        const cardId = rawTextOf(target.id)
        /** @type {Map<string, string>} */
        const lastAction = new Map()
        for (const entry of prune) {
          if (!isRecord(entry) || rawTextOf(entry.cardId) !== cardId) continue
          const prunedId = textOf(entry.blockId)
          if (prunedId === '') continue
          lastAction.set(prunedId, textOf(entry.action))
        }
        const blocks = Array.isArray(target.blocks) ? target.blocks : []
        for (const block of blocks) {
          if (!isRecord(block)) continue
          const blockId = textOf(block.id)
          if (blockId === '' || lastAction.get(blockId) === 'hide') continue
          if (answerBlockSignature(block) !== wanted) continue
          const fields = isRecord(block.fields) ? block.fields : {}
          hits.push({ address, blockId, question: textOf(fields.question) })
        }
      }
      return hits.length === 1 ? hits[0] : null
    }

    /**
     * The button state one message shows.
     *
     * Hidden unless the chapter has notes **and** the message carries a usable
     * card: an old answer without a fence has nothing to insert, and a chapter
     * without notes has nothing to insert into. Otherwise the phase decides
     * (idle / asking / working / done / error).
     * @param {{ cards?: object[], notebook?: object, hasCard?: boolean, phase?: string }} input - the notebook cards, whether this message has a card, and the phase.
     * @returns {'hidden' | 'idle' | 'asking' | 'working' | 'done' | 'error'} the state.
     */
    function incomeState(input) {
      const record = isRecord(input) ? input : {}
      const cards = record.notebook !== undefined ? cardsOf(record.notebook) : (Array.isArray(record.cards) ? record.cards : [])
      if (cards.length === 0) return 'hidden'
      if (record.hasCard !== true) return 'hidden'
      const phase = textOf(record.phase)
      // `INCOME_PHASES` holds exactly these five ids; the annotation only states
      // what `includes` has already proved, so the state stays a closed union.
      return INCOME_PHASES.includes(phase)
        ? /** @type {'idle' | 'asking' | 'working' | 'done' | 'error'} */ (phase)
        : 'idle'
    }

    /**
     * The next phase for one button event. Pure so the click/yes/no/ok/fail
     * transitions are pinned without a component.
     * @param {string} phase - the current phase.
     * @param {string} event - `click`, `yes`, `no`, `ok`, `fail` or `retry`.
     * @param {boolean} hasCard - whether the notebook already has this address.
     * @returns {string} the next phase.
     */
    function incomePhaseAfter(phase, event, hasCard) {
      const current = INCOME_PHASES.includes(textOf(phase)) ? textOf(phase) : 'idle'
      const action = textOf(event)
      if (action === 'click') {
        if (current === 'working') return 'working'
        return hasCard === true ? 'working' : 'asking'
      }
      if (action === 'yes') return 'working'
      if (action === 'no') return 'idle'
      if (action === 'ok') return 'done'
      if (action === 'fail') return 'error'
      if (action === 'retry') return 'idle'
      return current
    }

    /**
     * The locale key of the button's visible label for one state.
     * @param {string} state - {@link incomeState}.
     * @returns {string} the key (`chatIncomeNote` when the state has no own label).
     */
    function incomeLabelKey(state) {
      if (state === 'working') return 'chatIncomeWorking'
      if (state === 'done') return 'chatIncomeDone'
      return 'chatIncomeNote'
    }

    /* --------------------------------------- answer card button (N7b) -- */
    // The compact 「生成卡片」 / 「加载卡片」 entry under a 答疑 answer. Its card is
    // generated on demand by the Host and lives in `ANSWER_CARD_MEMORY` only;
    // loading is the existing `add-block` insert and never creates a notebook,
    // starts an absorb task or spends a token by itself.

    /**
     * The client-memory key of one message's generated card.
     *
     * `sessionId|messageKey` is the stable pair the chat list already has:
     * `messageKey` is `msg:seq` for a durable row, and the session id keeps two
     * conversations from ever sharing an entry. A missing session falls back to
     * the message key so a unit render still finds its own card.
     * @param {unknown} sessionId - the active conversation id.
     * @param {unknown} messageKey - the stable message key.
     * @returns {string} the key, or '' when both halves are missing.
     */
    function answerCardKey(sessionId, messageKey) {
      const session = textOf(sessionId)
      const message = textOf(messageKey)
      if (message === '') return session === '' ? '' : session
      return session === '' ? message : `${session}|${message}`
    }

    /**
     * The address one answer row works on.
     *
     * The fence wins whenever it has an address: the Host validates a fence
     * locally (`source: 'fence'`, zero tokens), so an answer that already
     * carries a card must never be re-generated through the model. Only an
     * answer without a fence falls back to the address of the 给简单题 turn it
     * came from — the one way this plugin knows an address without a card — and
     * an answer with neither source keeps its row hidden.
     * @param {{ qaAddress?: unknown, turnAddress?: unknown }} input - the fence address and the turn address.
     * @returns {string} the address, or '' when neither source has one.
     */
    function cardAddressOf(input) {
      const record = isRecord(input) ? input : {}
      const fence = textOf(record.qaAddress)
      return fence !== '' ? fence : textOf(record.turnAddress)
    }

    /**
     * The map key of one answered turn's address.
     *
     * `chatKey|slot|messageKey`: the chapter and the slot keep two
     * conversations' `msg:5` apart, and the message key keeps a second answered
     * turn in the same conversation from inheriting the first one's address.
     * @param {unknown} chatKey - the pane's chapter key.
     * @param {unknown} slot - the chat slot (`qa` / `exercise`).
     * @param {unknown} messageKey - the stable message key.
     * @returns {string} the map key.
     */
    function turnAddressKey(chatKey, slot, messageKey) {
      return [textOf(chatKey), textOf(slot), textOf(messageKey)].join('|')
    }

    /**
     * The next phase of the generate/load button.
     * @param {string} phase - `idle`, `working`, `loading` or `error`.
     * @param {string} event - `generate`, `load`, `ok`, `fail` or `retry`.
     * @returns {'idle' | 'working' | 'loading' | 'error'} the next phase.
     */
    function answerCardPhaseAfter(phase, event) {
      const current = textOf(phase)
      const base = current === 'working' || current === 'loading' || current === 'error' ? current : 'idle'
      const action = textOf(event)
      if (action === 'generate') return 'working'
      if (action === 'load') return 'loading'
      if (action === 'ok' || action === 'retry') return 'idle'
      if (action === 'fail') return 'error'
      return base
    }

    /**
     * Which button one answer shows. Pure so the visibility rules are pinned
     * without a component:
     *
     *   - no address and no qa block → hidden (there is nothing to ask the Host
     *     about); the address may come from the card fence or from the answered
     *     turn (see {@link cardAddressOf});
     *   - no address but a qa block → generate: the Host resolves the printed
     *     item from the card's own position and returns the address;
     *   - no generated card → generate / generating / retry;
     *   - generated, notebook still probing → disabled 加载卡片;
     *   - generated, address absent from the notebook → 建卡并插入: the click
     *     upserts the card at this source address and writes the block;
     *   - generated, the address already carries the same block → 已加载 (the
     *     walk turn's write-back, or a click that already landed);
     *   - generated, address present → 加载卡片, then 已加载.
     * @param {{ address?: unknown, card?: unknown, phase?: unknown, loaded?: unknown, notebook?: unknown, notebookReady?: unknown, notebookHasAddress?: unknown, error?: unknown }} input - one message's state.
     * @returns {'hidden' | 'generate' | 'generating' | 'load' | 'loading' | 'loaded' | 'create' | 'pending' | 'error'} the state.
     */
    function answerCardState(input) {
      const record = isRecord(input) ? input : {}
      const phase = textOf(record.phase)
      const card = isRecord(record.card) ? record.card : null
      if (textOf(record.address) === '') {
        // The model wrote `"address":""` because it could not tell where the
        // card belongs. The qa block is still worth keeping: the row offers
        // 「识别条目并生成」 and the Host fills the address in.
        if (card === null || qaBlockOf(card) === null) return 'hidden'
        if (phase === 'working') return 'generating'
        if (phase === 'error') return 'error'
        return 'generate'
      }
      if (phase === 'working') return 'generating'
      if (phase === 'loading') return 'loading'
      if (phase === 'error') return 'error'
      if (record.loaded === true && card !== null) return 'loaded'
      if (card === null) return 'generate'
      if (record.notebookReady !== true) return 'pending'
      const write = cardWriteBlockOf(card)
      if (write !== null && notebookHasBlock(record.notebook, record.address, write.block)) return 'loaded'
      return record.notebookHasAddress === true ? 'load' : 'create'
    }

    /**
     * The visible label, disabled flag and hover reason of one state.
     *
     * No locale key is added for this row: the labels are the task's short
     * literal copy. A state that must explain itself does so in `title`
     * (including the Host's error), never in a dialog.
     * @param {{ address?: unknown, card?: unknown, phase?: unknown, loaded?: unknown, notebook?: unknown, notebookReady?: unknown, notebookHasAddress?: unknown, error?: unknown }} input - one message's state.
     * @returns {{ state: string, label: string, disabled: boolean, title: string } | null} the button, or null when hidden.
     */
    function answerCardButton(input) {
      const record = isRecord(input) ? input : {}
      const state = answerCardState(record)
      if (state === 'hidden') return null
      const problem = textOf(record.error)
      const base = { state, label: '', disabled: false, title: '' }
      if (state === 'generate') {
        if (textOf(record.address) === '') {
          return { ...base, label: '识别条目并生成', title: '先识别这条回答对应本章的哪一条，再生成卡片' }
        }
        return { ...base, label: '生成卡片', title: '从这条回答生成卡片' }
      }
      if (state === 'generating') {
        return { ...base, label: '生成中…', disabled: true, title: '正在生成卡片' }
      }
      if (state === 'load') {
        return { ...base, label: '加载卡片', title: '把卡片加载到本章笔记' }
      }
      if (state === 'loading') {
        return { ...base, label: '加载中…', disabled: true, title: '正在加载卡片' }
      }
      if (state === 'loaded') {
        return { ...base, label: '已加载', disabled: true, title: '已加载到本章笔记' }
      }
      if (state === 'pending') {
        return { ...base, label: '加载卡片', disabled: true, title: '正在读取本章笔记' }
      }
      if (state === 'create') {
        return {
          ...base,
          label: '建卡并插入',
          title: '本章笔记还没有这个地址；点击按该地址新建卡片并插入这张卡',
        }
      }
      return {
        ...base,
        label: '重试',
        title: problem === '' ? '生成失败，点击重试' : problem,
      }
    }

    /**
     * What a retry click does after a failure. A ready card with an address
     * retries the insert (add-block, or the create/upsert path when the card is
     * not in the notebook); a missing or address-less card asks the Host for
     * the card again.
     * @param {{ card?: unknown, address?: unknown, notebookHasAddress?: unknown }} input - the current state.
     * @returns {'load' | 'generate'} the retry verb.
     */
    function answerCardRetryAction(input) {
      const record = isRecord(input) ? input : {}
      return isRecord(record.card) && textOf(record.address) !== '' ? 'load' : 'generate'
    }

    /**
     * The Host code behind one failed answer-card call.
     *
     * `request()` copies the envelope's `error.code` onto the thrown Error, so
     * `reason.code` is the usual read. A plain message that still names
     * `no-address` is accepted too — the row's behaviour must not change because
     * an error was re-wrapped — but nothing is ever guessed beyond the one code
     * this row acts on.
     * @param {unknown} reason - whatever the call threw.
     * @returns {string} the code, or '' when the failure names none.
     */
    function answerCardFailureCode(reason) {
      const record = isRecord(reason)
        ? /** @type {{ code?: unknown, message?: unknown }} */ (reason)
        : {}
      const code = textOf(record.code)
      if (code !== '') return code
      const message = typeof record.message === 'string'
        ? record.message
        : typeof reason === 'string' ? reason : ''
      // The only code this row acts on is the one that opens the locate form.
      return message.includes('no-address') ? 'no-address' : ''
    }

    /**
     * The body of one `POST /pdfdesk/answer-card` call.
     * @param {{ book?: unknown, code?: unknown, address?: unknown, text?: unknown }} input - the answer and its address.
     * @returns {{ book: string, code: string, address: string, text: string }} the request body.
     */
    function answerCardBody(input) {
      const record = isRecord(input) ? input : {}
      return {
        book: textOf(record.book),
        code: textOf(record.code),
        address: textOf(record.address),
        text: typeof record.text === 'string' ? record.text : '',
      }
    }

    /**
     * Ask the Host for one answer's card. A fence answer is validated locally
     * by the Host (zero tokens); an answer without one is the Host's single
     * short model turn. The returned card is client-memory state until
     * 「加载卡片」 writes its qa block through the notebook route.
     *
     * An empty address is allowed: the Host resolves it from the card's own
     * words and returns the address it used, which is what the row then loads
     * by.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - the answer's P4 address ({@link cardAddressOf}), or '' for the Host to resolve.
     * @param {string} text - the answer text (the Host reads the fence itself).
     * @returns {Promise<{ card: object, source: string, address: string }>} the card, its source and the address it belongs to.
     */
    async function fetchAnswerCard(bookId, code, address, text) {
      const body = answerCardBody({ book: bookId, code, address, text })
      if (body.book === '' || body.code === '' || body.text.trim() === '') {
        throw new Error('missing book, code or answer text')
      }
      const payload = await request('POST', 'answer-card', body, ANSWER_CARD_TIMEOUT_MS)
      const card = isRecord(payload) && isRecord(payload.card) ? payload.card : null
      if (card === null) throw new Error('answer-card returned no card')
      const resolved = textOf(isRecord(payload) ? payload.address : '')
      return {
        card,
        source: textOf(isRecord(payload) ? payload.source : ''),
        address: resolved === '' ? body.address : resolved,
      }
    }

    /** Read one generated card from client memory (null when absent). */
    function readAnswerCardMemory(key) {
      const id = textOf(key)
      if (id === '') return null
      const entry = ANSWER_CARD_MEMORY.get(id)
      return isRecord(entry) ? entry : null
    }

    /**
     * Remember one generated card under its message key.
     * @param {string} key - {@link answerCardKey}.
     * @param {object} card - the Host-returned card.
     * @param {string} [source] - `fence` or `model`.
     * @returns {object | null} the stored entry, or null for bad input.
     */
    function rememberAnswerCard(key, card, source) {
      const id = textOf(key)
      if (id === '' || !isRecord(card)) return null
      const entry = { card, source: textOf(source), loaded: false }
      ANSWER_CARD_MEMORY.set(id, entry)
      return entry
    }

    /**
     * Mark one remembered card as inserted into the chapter notebook.
     * @param {string} key - {@link answerCardKey}.
     * @returns {boolean} true when an entry existed.
     */
    function markAnswerCardLoaded(key) {
      const id = textOf(key)
      const entry = id === '' ? null : readAnswerCardMemory(id)
      if (entry === null) return false
      ANSWER_CARD_MEMORY.set(id, { ...entry, loaded: true })
      return true
    }

    /**
     * Drop one remembered card (after its stored block was physically removed
     * for 「重新插入」, so a remount does not pretend the old insertion is loaded).
     * @param {string} key - {@link answerCardKey}.
     * @returns {boolean} true when an entry existed.
     */
    function forgetAnswerCard(key) {
      const id = textOf(key)
      return id === '' ? false : ANSWER_CARD_MEMORY.delete(id)
    }

    /** The query string of one chapter's notebook read. */
    function notebookQuery(bookId, code) {
      return `book=${encodeURIComponent(textOf(bookId))}&code=${encodeURIComponent(textOf(code))}`
    }

    /**
     * The body of one direct insert (the card already exists in the notebook).
     * @param {{ book?: unknown, code?: unknown, address?: unknown, block?: unknown }} input - the insert.
     * @returns {{ action: string, book: string, code: string, address: string, block: object }} the request body.
     */
    function addBlockBody(input) {
      const record = isRecord(input) ? input : {}
      return {
        action: 'add-block',
        book: textOf(record.book),
        code: textOf(record.code),
        address: textOf(record.address),
        block: isRecord(record.block) ? record.block : {},
      }
    }

    /**
     * The body of one create/merge insert (a card that does not exist yet is
     * created from its source address, then the block is appended).
     * @param {{ book?: unknown, code?: unknown, address?: unknown, block?: unknown }} input - the insert.
     * @returns {{ action: string, book: string, code: string, address: string, block: object }} the request body.
     */
    function upsertBlockBody(input) {
      const record = isRecord(input) ? input : {}
      return {
        action: 'upsert',
        book: textOf(record.book),
        code: textOf(record.code),
        address: textOf(record.address),
        block: isRecord(record.block) ? record.block : {},
      }
    }

    /**
     * The body of one physical block removal (2026-12-15). Address plus block
     * id is the precise identity: the Host never removes a block by content or
     * by merely hiding it, and a card left empty disappears rather than
     * leaving a tombstone that would block 「重新插入」.
     * @param {{ book?: unknown, code?: unknown, address?: unknown, blockId?: unknown }} input - the target block.
     * @returns {{ action: string, book: string, code: string, address: string, blockId: string }} the request body.
     */
    function deleteBlockBody(input) {
      const record = isRecord(input) ? input : {}
      return {
        action: 'delete-block',
        book: textOf(record.book),
        code: textOf(record.code),
        address: textOf(record.address),
        blockId: textOf(record.blockId),
      }
    }

    /**
     * The body of one absorb start.
     * @param {{ book?: unknown, code?: unknown, card?: unknown }} input - the answered card.
     * @returns {{ kind: string, book: string, code: string, card: object }} the request body.
     */
    function absorbBody(input) {
      const record = isRecord(input) ? input : {}
      return {
        kind: 'absorb',
        book: textOf(record.book),
        code: textOf(record.code),
        card: isRecord(record.card) ? record.card : { address: '', blocks: [] },
      }
    }

    /** Parse a raw response body that may not be JSON. */
    function parseRaw(result) {
      if (!isRecord(result) || typeof result.text !== 'string' || result.text === '') return null
      try {
        return JSON.parse(result.text)
      } catch {
        return null
      }
    }

    /**
     * The Error behind a failed raw response (flat `{ code, message }` or the
     * generic `{ error: { code, message } }`, like the notes task adapter).
     * @param {object | null} result - `{ status, ok, text }`.
     * @param {object | null} payload - the parsed body.
     * @param {string} [fallback] - code when the body carries none.
     * @returns {Error} the failure.
     */
    function rawFailure(result, payload, fallback) {
      const status = isRecord(result) && Number.isFinite(result.status) ? result.status : 0
      const body = isRecord(payload) ? payload : {}
      const nested = isRecord(body.error) ? body.error : {}
      const code = textOf(body.code) || textOf(nested.code) || fallback || (status > 0 ? `http-${status}` : 'request-failed')
      const message = textOf(body.message) || textOf(nested.message) || (status > 0 ? `HTTP ${status}` : 'request failed')
      const failure = /** @type {Error & { code?: string, status?: number }} */ (new Error(message))
      failure.code = code
      if (status > 0) failure.status = status
      return failure
    }

    /**
     * Read one chapter's notebook. A missing file is the Host's empty notebook,
     * not an error; an unreadable body reads as an empty one too, so the button
     * simply hides instead of blocking the chat.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<object>} `{ cards: [], … }` when the chapter has no notebook.
     */
    async function fetchNotebook(bookId, code) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      if (book === '' || chapter === '') throw new Error('missing chapter')
      const payload = await request('GET', `notebook?${notebookQuery(book, chapter)}`)
      const notebook = isRecord(payload) && isRecord(payload.notebook) ? payload.notebook : null
      if (notebook === null || !Array.isArray(notebook.cards)) {
        // The browser only reads `cards`; a malformed body must hide the row,
        // not fail the chat.
        return { book, code: chapter, cards: [] }
      }
      return notebook
    }

    /**
     * Read the chapter's skeleton entries for the manual target picker.
     *
     * This is a separate read on purpose: the ordinary notebook probe stays
     * cheap, and a source failure only means the picker falls back to the
     * notebook cards it already has. No source/target is written.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<object[]>} `{ address, label, page }[]`, or [] when unavailable.
     */
    async function fetchNotebookTargets(bookId, code) {
      const book = textOf(bookId)
      const chapter = textOf(code)
      if (book === '' || chapter === '') return []
      try {
        const payload = await request('GET', `notebook?${notebookQuery(book, chapter)}&targets=1`)
        return isRecord(payload) && Array.isArray(payload.targets) ? payload.targets : []
      } catch {
        return []
      }
    }

    /**
     * Insert one block into a card the notebook already has (the direct path:
     * no model turn, no absorb task).
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - the card's P4 address.
     * @param {object} block - one qa block.
     * @returns {Promise<object>} the stored notebook.
     */
    async function addNotebookBlock(bookId, code, address, block) {
      const body = addBlockBody({ book: bookId, code, address, block })
      if (body.book === '' || body.code === '' || body.address === '') throw new Error('missing chapter or address')
      const payload = await request('POST', 'notebook', body)
      return isRecord(payload) && isRecord(payload.notebook)
        ? payload.notebook
        : { book: body.book, code: body.code, cards: [] }
    }

    /**
     * Create (or merge) the card at a source address and append one block.
     * The Host validates the address against the chapter source; a missing
     * source address is refused, so an address-less/local target is never
     * forced into the notebook. Repeating the same request is idempotent by
     * the Host's block-signature guard.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - a source P4 address.
     * @param {object} block - one qa/guide block.
     * @returns {Promise<object>} the stored notebook.
     */
    async function upsertNotebookBlock(bookId, code, address, block) {
      const body = upsertBlockBody({ book: bookId, code, address, block })
      if (body.book === '' || body.code === '' || body.address === '') throw new Error('missing chapter or address')
      const payload = await request('POST', 'notebook', body)
      return isRecord(payload) && isRecord(payload.notebook)
        ? payload.notebook
        : { book: body.book, code: body.code, cards: [] }
    }

    /**
     * Insert one block into the card at an address, creating the card when it
     * is a source-only skeleton entry. Existing cards keep the established
     * `add-block` path; a stale "card absent" guess falls back to `upsert` when
     * the Host answers `no-card`, so a concurrent create still lands.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - the target P4 address.
     * @param {object} block - one qa/guide block.
     * @param {{ cardExists?: boolean }} [options] - whether the client already sees a card at the address.
     * @returns {Promise<object>} the stored notebook.
     */
    async function insertNotebookBlock(bookId, code, address, block, options = {}) {
      if (isRecord(options) && options.cardExists === true) {
        try {
          return await addNotebookBlock(bookId, code, address, block)
        } catch (reason) {
          if (!isRecord(reason) || reason.code !== 'no-card') throw reason
        }
      }
      return upsertNotebookBlock(bookId, code, address, block)
    }

    /**
     * Insert several blocks into one existing card, one request per block. The
     * Host dedupes a block the card already carries, so re-saving is safe.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - the card's P4 address.
     * @param {object[]} blocks - the blocks to insert.
     * @returns {Promise<object | null>} the last stored notebook.
     */
    async function addNotebookBlocks(bookId, code, address, blocks) {
      let notebook = null
      for (const block of Array.isArray(blocks) ? blocks : []) {
        notebook = await addNotebookBlock(bookId, code, address, block)
      }
      return notebook
    }

    /**
     * Physically remove one block from a card the notebook already has
     * (2026-12-15). The server returns the stored notebook; the caller replaces
     * its probe state with it exactly like {@link addNotebookBlock}.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} address - the card's P4 address.
     * @param {string} blockId - the exact stored block id (`blk-…`).
     * @returns {Promise<object>} the stored notebook.
     */
    async function deleteNotebookBlock(bookId, code, address, blockId) {
      const body = deleteBlockBody({ book: bookId, code, address, blockId })
      if (body.book === '' || body.code === '' || body.address === '' || body.blockId === '') {
        throw new Error('missing chapter, address or block id')
      }
      const payload = await request('POST', 'notebook', body)
      return isRecord(payload) && isRecord(payload.notebook)
        ? payload.notebook
        : { book: body.book, code: body.code, cards: [] }
    }

    /**
     * Write one 拆解 answer's steps into its product's scaffold sidecar.
     *
     * The page (not the chat) renders the section, so a failure is the caller's
     * to log and nobody's to show: the answer stays readable in the
     * conversation. The Host keys the entry by address, so re-拆解 the same
     * exercise overwrites it instead of appending a second copy.
     * @param {object} input - {@link artifactScaffoldBody}'s input.
     * @returns {Promise<object>} the Host's answer (`{ ok, headingIndex, address, mode }`).
     */
    async function postArtifactScaffold(input) {
      const body = artifactScaffoldBody(input)
      if (body.book === '' || body.code === '' || body.name === '' || body.address === '') {
        throw new Error('missing book, code, name or address')
      }
      if (body.mode === '' || body.steps.length === 0) throw new Error('missing scaffold')
      const payload = await request('POST', 'artifact-scaffold', body)
      return isRecord(payload) ? payload : {}
    }

    /**
     * Start the one paid note turn that absorbs a card.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {object} card - the parsed answer card.
     * @returns {Promise<{ taskId: string }>} the Host task id.
     */
    async function startAbsorbTask(bookId, code, card) {
      const body = absorbBody({ book: bookId, code, card })
      if (body.book === '' || body.code === '') throw new Error('missing chapter')
      const result = await requestRaw('POST', 'note-task', body)
      const payload = parseRaw(result)
      if (!isRecord(result) || result.ok !== true || !isRecord(payload) || payload.ok !== true) {
        throw rawFailure(result, payload)
      }
      const taskId = textOf(payload.taskId)
      if (taskId === '') throw rawFailure(result, payload, 'missing-task-id')
      return { taskId }
    }

    /**
     * Read one absorb task. A lost task (a Host restart) throws `unknown-task`,
     * which the button shows as a failure instead of polling forever.
     * @param {string} taskId - the id `startAbsorbTask` returned.
     * @returns {Promise<object>} the task record.
     */
    async function readAbsorbTask(taskId) {
      const id = textOf(taskId)
      if (id === '') {
        const failure = /** @type {Error & { code?: string }} */ (new Error('missing task id'))
        failure.code = 'missing-task-id'
        throw failure
      }
      const result = await requestRaw('GET', `note-task?task=${encodeURIComponent(id)}`)
      const payload = parseRaw(result)
      if (!isRecord(result) || result.ok !== true || !isRecord(payload) || payload.ok !== true) {
        throw rawFailure(result, payload)
      }
      if (!isRecord(payload.task)) throw rawFailure(result, payload, 'missing-task')
      return payload.task
    }

    /**
     * The task state the button polls on. An unknown non-empty state keeps the
     * loop alive (a Host addition must not stop the poll silently).
     * @param {object | null} task - one task record.
     * @returns {'waiting' | 'running' | 'done' | 'failed'} the state.
     */
    function absorbTaskState(task) {
      if (!isRecord(task)) return 'waiting'
      const state = textOf(task.state)
      if (state === 'waiting' || state === 'running' || state === 'done' || state === 'failed') return state
      return state === '' ? 'waiting' : 'running'
    }

    /**
     * Milliseconds until the next poll; 0 stops the loop after done/failed.
     * @param {object | null} task - one task record.
     * @returns {number} the delay.
     */
    function nextAbsorbDelay(task) {
      const state = absorbTaskState(task)
      return state === 'done' || state === 'failed' ? 0 : INCOME_POLL_MS
    }

    /** The failure message a task records, or ''. */
    function absorbErrorText(task) {
      if (!isRecord(task) || !isRecord(task.error)) return ''
      return textOf(task.error.message)
    }

    /* ------------------------------ the locate task (2026-12-14) -- */
    // The answer-card call can fail because the answer named no printed item.
    // The reader then types where it belongs in their own words (`放在五个例子
    // 后面`), which only a model can turn into an address — so the guess is one
    // note task on the route that already owns chapter jobs, not a second
    // answer-card call. The row owns the form; the job is the Host's.

    /** How long one locate task may run before the row stops waiting. */
    const LOCATE_TASK_DEADLINE_MS = 15 * 60 * 1000

    /**
     * The body of one `POST /pdfdesk/note-task` locate job.
     * @param {{ book?: unknown, code?: unknown, text?: unknown, hint?: unknown }} input - the chapter, the answer and the reader's words.
     * @returns {{ kind: string, book: string, code: string, text: string, hint: string }} the request body.
     */
    function locateTaskBody(input) {
      const record = isRecord(input) ? input : {}
      return {
        kind: 'locate',
        book: textOf(record.book),
        code: textOf(record.code),
        // The whole answer travels: the Host reads the reader's `hint` first
        // and the answer's own words after it, the same order the failed
        // answer-card call would have used.
        text: typeof record.text === 'string' ? record.text : '',
        hint: textOf(record.hint),
      }
    }

    /**
     * Ask the Host to place one answer under the item the reader named. The
     * Host answers `202 { ok, taskId }`; the row then polls the same route.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {string} text - the answer's own text.
     * @param {string} hint - what the reader typed (`例 1`, `放在五个例子后面`).
     * @returns {Promise<{ taskId: string }>} the Host task id.
     */
    async function startLocateTask(bookId, code, text, hint) {
      const body = locateTaskBody({ book: bookId, code, text, hint })
      if (body.book === '' || body.code === '' || body.text.trim() === '' || body.hint === '') {
        throw new Error('missing book, code, answer text or hint')
      }
      const result = await requestRaw('POST', 'note-task', body)
      const payload = parseRaw(result)
      if (!isRecord(result) || result.ok !== true || !isRecord(payload) || payload.ok !== true) {
        throw rawFailure(result, payload)
      }
      const taskId = textOf(payload.taskId)
      if (taskId === '') throw rawFailure(result, payload, 'missing-task-id')
      return { taskId }
    }

    /**
     * Milliseconds until the next locate poll; 0 stops the loop.
     *
     * The cadence is the notes page's own note-task poll — `noteTaskNextDelay`
     * is the one place in the client that knows it — capped so a job the Host
     * forgot cannot keep a row waiting forever. A cancelled job ends the wait
     * too: it will not write anything any more.
     * @param {object | null} task - one task record.
     * @param {number} [elapsedMs] - how long the row has been waiting, in milliseconds.
     * @returns {number} the delay, 0 to stop.
     */
    function nextLocateDelay(task, elapsedMs) {
      const state = textOf(isRecord(task) ? task.state : '')
      if (state === 'cancelled') return 0
      const elapsed = typeof elapsedMs === 'number' && Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0
      if (elapsed >= LOCATE_TASK_DEADLINE_MS) return 0
      return noteTaskNextDelay(task)
    }

    /**
     * The item a finished locate task names, for the row's settled line.
     * @param {object | null} task - the done task record.
     * @returns {string} the printed item's title, else its address, else ''.
     */
    function locateTaskTitle(task) {
      if (!isRecord(task)) return ''
      return textOf(task.title) || textOf(task.address)
    }

    /**
     * The message a failed locate task carries, or ''.
     *
     * The Host stores a failure the way every note task does,
     * `task.error = { code, message }`; a hand-written or logged task may carry
     * a plain string. Both read here so the row can show the Host's sentence.
     * @param {object | null} task - the failed task record.
     * @returns {string} the message, '' when the task names none.
     */
    function locateTaskError(task) {
      if (!isRecord(task)) return ''
      if (typeof task.error === 'string') return task.error.trim()
      return isRecord(task.error) ? textOf(task.error.message) : ''
    }

export {
  CARD_FENCE_TAG,
  INCOME_PHASES,
  INCOME_POLL_MS,
  ANSWER_CARD_TIMEOUT_MS,
  LOCATE_TASK_DEADLINE_MS,
  SCAFFOLD_MODES,
  SCAFFOLD_STEPS_MAX,
  absorbBody,
  absorbErrorText,
  absorbTaskState,
  addBlockBody,
  addNotebookBlock,
  addNotebookBlocks,
  ANSWER_MATCH_ANSWER_CHARS,
  answerCardBlockOf,
  answerCardBody,
  answerCardButton,
  answerCardFailureCode,
  answerCardKey,
  answerCardPhaseAfter,
  answerCardRetryAction,
  answerCardState,
  answerCardTargets,
  artifactScaffoldBody,
  artifactScaffoldName,
  cardAddressOf,
  cardHasAddress,
  cardTokenEstimate,
  cardWithFigure,
  cardWriteBlockOf,
  deleteBlockBody,
  deleteNotebookBlock,
  extractCard,
  fetchAnswerCard,
  fetchNotebook,
  fetchNotebookTargets,
  figureBlocksOf,
  forgetAnswerCard,
  incomeLabelKey,
  incomePhaseAfter,
  incomeState,
  insertNotebookBlock,
  locateTaskBody,
  locateTaskError,
  locateTaskTitle,
  linkedAnswerBlock,
  linkedAnswerCardBlock,
  markAnswerCardLoaded,
  nextAbsorbDelay,
  nextLocateDelay,
  notebookQuery,
  notebookHasBlock,
  postArtifactScaffold,
  readAnswerCardMemory,
  rememberAnswerCard,
  qaBlockOf,
  qaCardOf,
  readAbsorbTask,
  scaffoldOf,
  scaffoldMathIssue,
  startAbsorbTask,
  startLocateTask,
  stepsOf,
  stripCardFence,
  turnAddressKey,
  upsertBlockBody,
  upsertNotebookBlock,
  // 2026-12-14 (T-111): the solutions fence is a second protocol block; its
  // reader lives in `solutions.js` and scans through this one helper.
  PROTOCOL_FENCE_TAGS,
  SOLUTIONS_FENCE_TAG,
  EXERCISE_META_FENCE_TAG,
  scanFences,
}
