/**
 * B8: the「懂了吗」row moves into this plugin's chat, and the host's action slot
 * that used to carry it goes away (2026-12-13).
 *
 *   node test/chat-concepts.test.mjs
 *
 * Boss: 「现在底部这个『懂了吗』概念画像也要迁移到我们的聊天里去，把外面的取消掉。」
 * The row itself is unchanged — it still reads `GET concepts/session`, writes
 * `POST concepts/mark` and de-duplicates through `conceptSeenAt`; what changed is
 * where it is mounted and where × puts its question:
 *
 *   1. the plugin's chat pane renders one row under every settled assistant
 *      message, with the conversation id and the message key;
 *   2. × hands the question to an optional `onAsk` — the pane appends it to that
 *      slot's unsent draft (no send) — and falls back to the host's
 *      `beginPrefill` only when there is none;
 *   3. `app/plugin.js` no longer registers `conversation.chat.assistant-actions`
 *      and no longer imports the component, so the host conversation is clean.
 *
 * No browser here: the rule that picks the composer is a pure function, the
 * draft append is the one `chat/questions-inbox.js` already exports, and the
 * rest is pinned by scanning the sources.
 *
 * Exit: 0 = every check passes, 1 = at least one failed.
 * @module dsh-pdf-workbench/test/chat-concepts
 */
import { readFileSync } from 'node:fs'

import { appendQuestionText } from '../src/client/features/chat/questions-inbox.js'
import { shouldAskViaComposer } from '../src/client/features/concepts/concepts.js'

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

/** One browser-half source, as text. */
function source(rel) {
  return readFileSync(new URL(`../src/client/${rel}`, import.meta.url), 'utf8')
}

const conceptsText = source('features/concepts/concepts.js')
const paneText = source('features/chat/pane.js')
const pluginText = source('app/plugin.js')
const localeText = source('shared/locale.js')

/* ------------------------------------------- pure: which composer takes it -- */
// `true` = the host's `beginPrefill`, i.e. the row has no composer of its own.
ok('a row without onAsk keeps the host composer', shouldAskViaComposer({}) === true
  && shouldAskViaComposer({ sessionId: 's-1', messageId: 'm-1' }) === true)
ok('a missing or non-object props object keeps the host composer',
  shouldAskViaComposer(undefined) === true && shouldAskViaComposer(null) === true
  && shouldAskViaComposer('s-1|m-1') === true && shouldAskViaComposer(7) === true)
ok('an onAsk function takes the question instead', shouldAskViaComposer({ onAsk: () => {} }) === false
  && shouldAskViaComposer({ onAsk: function ask() {} }) === false)
ok('a non-function onAsk is not a composer',
  shouldAskViaComposer({ onAsk: 'draft' }) === true && shouldAskViaComposer({ onAsk: null }) === true)

/* ------------------------------------------ concepts.js: the ask branch is -- */
// The component decides once per render, from the same rule the test just ran.
ok('the row derives its composer decision from the one rule',
  conceptsText.includes('const askViaComposer = shouldAskViaComposer({ onAsk })'))
ok('the row keeps a usable onAsk only',
  conceptsText.includes("const onAsk = typeof props.onAsk === 'function' ? props.onAsk : null"))
const askAt = conceptsText.indexOf('const ask = async item => {')
const askEnd = conceptsText.indexOf('      return h(\'div\', { className: \'md-concept-action\' }', askAt)
const askBody = askAt >= 0 && askEnd > askAt ? conceptsText.slice(askAt, askEnd) : ''
ok('the ask body is found', askBody !== '', askAt)
ok('the verdict is recorded before anything takes the question',
  askBody.includes("state: 'unknown'") && askBody.indexOf("state: 'unknown'") < askBody.indexOf('question'),
  askBody.slice(0, 200))
ok('the composer branch is the beginPrefill path',
  askBody.indexOf('if (askViaComposer === true)') >= 0
  && askBody.indexOf('if (askViaComposer === true)') < askBody.indexOf('beginPrefill(')
  && /if \(askViaComposer === true\) \{\n\s+const prefill = await beginPrefill\(sessionId, question, 'append'\)/u.test(askBody),
  askBody.slice(0, 400))
ok('the onAsk branch is the other side and never reaches beginPrefill',
  askBody.indexOf('} else if (onAsk !== null) {') > askBody.indexOf('beginPrefill(')
  && askBody.indexOf('onAsk(question)') > askBody.indexOf('} else if (onAsk !== null) {'),
  askBody.slice(-400))
ok('both branches are handed the same composed question',
  askBody.includes("const question = format('conceptQuestionLead', { name: item.name })")
  && (askBody.match(/format\('conceptQuestionLead'/gu) ?? []).length === 1
  && askBody.includes("beginPrefill(sessionId, question, 'append')")
  && askBody.includes('onAsk(question)'), askBody.match(/question/gu)?.length)
ok('a failing onAsk reports the ask, not the mark',
  /catch \(reason\) \{\n\s+setNotice\(`\$\{format\('conceptAskFailed'\)\}\$\{errorText\(reason\)\}`\)/u.test(askBody),
  askBody.slice(-300))
ok('the row takes the pane callback as a prop',
  // 2026-12-13: the signature gained `last?: boolean` (the manual add row is
  // one per conversation); the rest of the contract is unchanged.
  /@param \{\{ sessionId\?: string, messageId\?: string, last\?: boolean, onAsk\?: \(text: string\) => void \}\} props/u.test(conceptsText))
ok('the rule is exported for this pin', /^ {2}shouldAskViaComposer,$/mu.test(conceptsText))

/* ------------------------------------------ concepts.js: the ledger is not -- */
// The rest of the row is this slice's "do not touch" list: the read, the mark
// route, the manual picker and the global de-duplication stay exactly as they
// were, so only the composer decision above may differ.
ok('the session read is untouched',
  conceptsText.includes('request(\'GET\', `concepts/session?session=${encodeURIComponent(sessionId)}`)'))
ok('the mark route is untouched',
  conceptsText.includes("await request('POST', 'concepts/mark', { book, code, session: sessionId, names: [item.name], state })"))
ok('the seen-marker de-duplication is untouched',
  /const conceptSeenAt = new Map\(\)/u.test(conceptsText)
  && /conceptSeenAt\.get\(sessionId\) \?\? 0/u.test(conceptsText)
  && /conceptSeenAt\.set\(sessionId, newest\)/u.test(conceptsText)
  && /conceptSnapshots\.set\(snapshotKey, fresh\)/u.test(conceptsText))
ok('the manual picker is untouched',
  conceptsText.includes('md-concept-empty') && conceptsText.includes('toggleManual'))

/* -------------------------------------------------- pane.js: where the row -- */
ok('the pane imports the row',
  /import \{ ConceptAction \} from '\.\.\/concepts\/concepts\.js'/u.test(paneText))
ok('the row sits on the answer column',
  /const CONCEPT_ROW_STYLE = \{[\s\S]{0,220}maxWidth: '100%'/u.test(paneText)
  && /className: 'md-flux-extras'[\s\S]{0,260}conceptRow\)/u.test(paneText))

const conceptAt = paneText.indexOf('const conceptRow =')
const conceptEnd = paneText.indexOf(': null', conceptAt)
const conceptBlock = conceptAt >= 0 && conceptEnd > conceptAt ? paneText.slice(conceptAt, conceptEnd) : ''
ok('the row is built in the message map', conceptBlock !== '', conceptAt)
ok('only a settled assistant message gets one',
  conceptBlock.includes("message.role === 'assistant'")
  && conceptBlock.includes('message.streaming !== true'), conceptBlock.slice(0, 200))
ok('only a real conversation and a durable key get one',
  conceptBlock.includes("effectiveId !== ''")
  && conceptBlock.includes("String(message.key ?? '') !== ''"), conceptBlock.slice(0, 200))
ok('it is rendered with the session, the message and the composer',
  conceptBlock.includes('h(ConceptAction, {')
  && conceptBlock.includes('sessionId: effectiveId')
  && conceptBlock.includes('messageId: String(message.key)')
  && conceptBlock.includes('onAsk: text => { writeDraft(activeSlot, appendQuestionText(draft, text)) }'),
  conceptBlock.slice(-400))
ok('the × question lands in the draft writer, not in a send',
  !/\bsendDraft\b|createChatSession|setSlot\(|setChatChapter\(|beginPrefill/u.test(conceptBlock), conceptBlock.slice(-400))
ok('the row is placed with the concept style',
  conceptBlock.includes('style: CONCEPT_ROW_STYLE'))

/* -------------------------- the empty add row is one per conversation -- */
// boss 2026-12-13: every answer used to mount the row, so a conversation whose
// marks an older answer had already consumed painted one empty
// 「＋ 添加概念」line under each later answer. The row is now told which answer
// is the newest settled one, and only that one keeps the manual entry (still
// gated by `noMarks` and a resolvable chapter).
ok('the row reads whether it is the newest settled answer',
  /const last = props\.last === true/u.test(conceptsText))
ok('only the newest answer keeps the manual add row',
  /if \(items\.length === 0\) \{\s*if \(!last \|\| !noMarks \|\| chapter === null\) return null/u.test(conceptsText))
ok('the pane marks exactly its newest settled answer',
  conceptBlock.includes('last: lastAnswerKey === String(message.key)'),
  conceptBlock.slice(-400))

const extrasVarAt = paneText.indexOf('const extras = hasExtras', conceptAt)
const extrasAt = paneText.indexOf("className: 'md-flux-extras'", conceptAt)
const childCardAt = paneText.indexOf('cardRow,', extrasAt)
const childIncomeAt = paneText.indexOf('incomeRow,', extrasAt)
const childConceptAt = paneText.indexOf('conceptRow)', extrasAt)
ok('the row closes the answer action strip, under the card and income actions',
  extrasVarAt > conceptAt && extrasAt > extrasVarAt && childCardAt > extrasAt
  && childIncomeAt > childCardAt && childConceptAt > childIncomeAt,
  { conceptAt, extrasVarAt, extrasAt, childCardAt, childIncomeAt, childConceptAt })
ok('the pane still renders one row per message, not one per block',
  (paneText.match(/h\(ConceptAction, \{/gu) ?? []).length === 1,
  (paneText.match(/h\(ConceptAction, \{/gu) ?? []).length)

/* ------------------------------------ plugin.js: the host slot is gone -- */
ok('the host action slot is no longer registered',
  !pluginText.includes('conversation.chat.assistant-actions') && !pluginText.includes('conversation.chat'))
ok('the component is no longer imported there',
  !pluginText.includes('ConceptAction') && !/features\/concepts\//u.test(pluginText))
ok('the retired slot id left no trace',
  !pluginText.includes('pdfdesk-concepts') && !pluginText.includes("format('conceptUnderstood')"))
ok('the plugin body keeps its other registrations',
  pluginText.includes("ctx.slots.inject('sidebar.panellist'")
  && pluginText.includes("ctx.slots.inject('main'")
  && pluginText.includes("ctx.slots.inject('shell.overlay'")
  && pluginText.includes("ctx.effect(() => startReadingPresence(), 'pdfdesk: reading presence')")
  && pluginText.includes('registerSidePreview(ctx)'))
ok('the host composer path is still imported by the row itself',
  /import \{ beginPrefill, parseSessionTitle, sessionService \} from '\.\.\/sessions\/state\.js'/u.test(conceptsText))

/* -------------------------------- the copy: one question, one draft append -- */
// The question text is the existing locale key, both dictionaries, with the
// concept name filled in; the test reads the template instead of copying it.
const leads = [...localeText.matchAll(/^ {6}conceptQuestionLead: '([^']+)',$/gmu)].map(match => match[1])
ok('the question key exists in zh and en', leads.length === 2, leads)
ok('both templates name the concept', leads.length === 2 && leads.every(text => text.includes('{name}')), leads)

const lead = (leads[0] ?? '').replace('{name}', '半直积')
let draft = '为什么这里要取半直积？\n'
// Exactly what the pane's onAsk does: one append into the slot's own draft.
const paneOnAsk = text => { draft = appendQuestionText(draft, text) }
paneOnAsk(lead)
ok('the question joins the unsent draft as its own paragraph',
  draft === `为什么这里要取半直积？\n\n${lead}`, draft)
ok('a second press on another concept keeps stacking',
  (() => {
    paneOnAsk((leads[0] ?? '').replace('{name}', '单项表示'))
    return draft.endsWith(`\n\n${(leads[0] ?? '').replace('{name}', '单项表示')}`)
  })(), draft)
ok('nothing else is written into the draft', draft.split('\n\n').length === 3, draft.split('\n\n'))

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`CHAT CONCEPTS FAILED (${failures})`)
  process.exit(1)
}
console.log('chat concepts ok')
