/**
 * General-conversation client contract.
 *
 *   node test/general-chat.test.mjs
 *
 * Pure list grouping/joining, the registry tag normalization, locale parity,
 * and the wiring that makes the feature use native `chat` Sessions instead of
 * inventing another backend or faking a native list.
 */
import { readFileSync } from 'node:fs'

import {
  generalDayParts,
  generalLibraryContextText,
  generalReasoningByKey,
  generalSearchHits,
  groupGeneralSessions,
  normalizeGeneralEntry,
  selectGeneralSessions,
  splitAssistantSegments,
  splitGeneralHighlight,
  splitPinnedGeneralSessions,
  workspaceOptionLabel,
} from '../src/client/features/general/model.js'
import { en, zh } from '../src/client/shared/locale.js'
import { GENERAL_CHAT_CSS } from '../src/client/features/general/style.js'
import { generalAttachmentContextText, isGeneralTextAttachment, isGeneralTextAttachmentName } from '../src/client/features/general/attachments.js'
import { stripAttachmentContext } from '../src/client/features/chat/attachment-model.js'
import { promoteNewGeneralSession } from '../src/client/features/general/actions.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const root = new URL('../', import.meta.url)
const read = name => readFileSync(new URL(name, root), 'utf8')
const pane = read('src/client/features/general/pane.js')
const actions = read('src/client/features/general/actions.js')
const attachmentsClient = read('src/client/features/general/attachments.js')
const workbench = read('src/client/app/workbench.js')
const shelf = read('src/client/features/shelf/shelf.js')
const usePage = read('src/client/app/use-workbench.js')
const packageJson = JSON.parse(read('package.json'))

const day = generalDayParts(new Date(2026, 11, 17, 23, 59, 59).getTime())
ok('a local timestamp maps to its local concrete date', day.key === '2026-12-17' && day.year === 2026 && day.month === 12 && day.day === 17, day)
const dayGroups = groupGeneralSessions([
  { sessionId: 'older-day', updatedAt: new Date(2026, 11, 17, 8).getTime() },
  { sessionId: 'late', updatedAt: new Date(2026, 11, 17, 23, 50).getTime() },
  { sessionId: 'previous', updatedAt: new Date(2026, 11, 16, 23, 55).getTime() },
])
ok('rows group by last-activity day, newest day first', dayGroups.length === 2
  && dayGroups[0].key === '2026-12-17' && dayGroups[1].key === '2026-12-16', dayGroups.map(group => group.key))
ok('same-day rows stay newest-first', dayGroups[0].rows.map(row => row.sessionId).join(',') === 'late,older-day')

ok('same-named Workspaces are told apart by their path',
  workspaceOptionLabel({ id: '1', title: 'Project', path: 'C:\\one' }) === 'Project · C:\\one'
  && workspaceOptionLabel({ id: '2', title: '', path: 'D:\\two' }) === 'D:\\two')

const list = {
  byId: {
    blank: { id: 'blank', blank: true, updatedAt: 100, displayTitle: 'New Session' },
    justSent: { id: 'justSent', blank: true, running: true, updatedAt: 150, displayTitle: 'New Session' },
    nativeStarted: { id: 'nativeStarted', blank: false, title: 'Native started', updatedAt: 500 },
    autoTitle: { id: 'autoTitle', blank: false, displayTitle: 'Auto title', updatedAt: 400 },
    archived: { id: 'archived', blank: false, title: 'Archived', updatedAt: 300 },
    otherWorkspace: { id: 'otherWorkspace', blank: false, title: 'Other', updatedAt: 900 },
    subagent: { id: 'subagent', blank: false, origin: 'subagent', title: 'Child', updatedAt: 450 },
    trashed: { id: 'trashed', blank: false, title: 'Trashed', updatedAt: 250 },
  },
}
const entries = [
  { sessionId: 'blank', workspaceId: 'w1', createdAt: 1, startedAt: null },
  { sessionId: 'justSent', workspaceId: 'w1', createdAt: 2, startedAt: 200 },
  { sessionId: 'nativeStarted', workspaceId: 'w1', createdAt: 3, startedAt: null },
  { sessionId: 'autoTitle', workspaceId: 'w1', createdAt: 4, startedAt: null },
  { sessionId: 'archived', workspaceId: 'w1', createdAt: 5, startedAt: 6 },
  { sessionId: 'otherWorkspace', workspaceId: 'w2', createdAt: 7, startedAt: 8 },
  { sessionId: 'subagent', workspaceId: 'w1', createdAt: 9, startedAt: 10 },
  { sessionId: 'trashed', workspaceId: 'w1', createdAt: 13, startedAt: 14, trashedAt: 15 },
  { sessionId: 'missingSummary', workspaceId: 'w1', createdAt: 11, startedAt: 12 },
]
const rows = selectGeneralSessions({ entries, sessionList: list, workspaceId: 'w1', archivedIds: new Set(['archived']) })
ok('the list shows only the selected Workspace, current started general Sessions', rows.map(row => row.sessionId).join(',') === 'nativeStarted,autoTitle,justSent', rows.map(row => row.sessionId))
ok('a just-sent blank stays visible through startedAt while the native list catches up', rows.some(row => row.sessionId === 'justSent' && row.running === true))
ok('there is no ghost row when the native Session is missing', rows.every(row => row.sessionId !== 'missingSummary'))
ok('a session started from the native sidebar appears once it is non-blank', rows.some(row => row.sessionId === 'nativeStarted' && row.title === 'Native started'))
ok('a fallback display title is retained for a started session without a custom title', rows.some(row => row.sessionId === 'autoTitle' && row.title === 'Auto title'))
ok('archived and subagent Sessions do not appear in the active general list', rows.every(row => row.sessionId !== 'archived' && row.sessionId !== 'subagent'))
ok('a trashed Session does not appear in the active list', rows.every(row => row.sessionId !== 'trashed'))
const archivedRows = selectGeneralSessions({ entries, sessionList: list, workspaceId: 'w1', archivedIds: new Set(['archived']), status: 'archived' })
ok('the archived bucket contains only native-archived, non-trashed, started rows', archivedRows.length === 1
  && archivedRows[0].sessionId === 'archived', archivedRows.map(row => row.sessionId))
const trashRows = selectGeneralSessions({ entries, sessionList: list, workspaceId: 'w1', archivedIds: new Set(['archived']), status: 'trash' })
ok('the plugin trash bucket contains only rows with trashedAt and records the marker', trashRows.length === 1
  && trashRows[0].sessionId === 'trashed' && trashRows[0].trashedAt === 15, trashRows)

const normalized = normalizeGeneralEntry({ sessionId: 's', workspaceId: 'w', cwd: 'C:\\w', createdAt: 12, startedAt: 0 })
ok('registry rows normalize missing startedAt/trashedAt to null', normalized !== null && normalized.startedAt === null
  && normalized.trashedAt === null && normalized.createdAt === 12)
ok('a registry row keeps a positive trashedAt marker', normalizeGeneralEntry({ sessionId: 's', workspaceId: 'w', createdAt: 1, trashedAt: 22 })?.trashedAt === 22)
ok('malformed registry rows are dropped', normalizeGeneralEntry({ sessionId: '', workspaceId: 'w' }) === null
  && normalizeGeneralEntry({ sessionId: 's', workspaceId: '' }) === null)

const pinned = splitPinnedGeneralSessions([
  { sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' },
], new Set(['c']))
ok('pinned rows are split out for the top strip while ordinary rows keep activity order', pinned.pinned.map(row => row.sessionId).join(',') === 'c'
  && pinned.ordinary.map(row => row.sessionId).join(',') === 'a,b')
const searchRows = [{ sessionId: 'a', title: '线性代数笔记' }, { sessionId: 'b', title: '其他' }]
const hits = generalSearchHits(searchRows, '线性', [
  { sessionId: 'b', snippet: '一段关于线性的回答' },
  { sessionId: 'b', snippet: '一段关于线性的回答' },
  { sessionId: 'a', snippet: '正文也提到线性' },
  { sessionId: 'gone', snippet: '线性但不在当前工作区' },
])
ok('search merges local title hits and native message hits, drops foreign/trashed rows and duplicates',
  hits.length === 3 && hits[0].source === 'title' && hits[0].title === '线性代数笔记'
  && hits.filter(hit => hit.sessionId === 'b' && hit.source === 'body').length === 1
  && hits.every(hit => hit.sessionId === 'a' || hit.sessionId === 'b'), hits)
const attachmentHits = generalSearchHits(searchRows, '报告', [], [
  { sessionId: 'a', name: '报告.pdf' }, { sessionId: 'gone', name: '报告' },
])
ok('attachment filename hits merge by name only, only for active rows', attachmentHits.length === 1
  && attachmentHits[0].source === 'attachment' && attachmentHits[0].snippet === '报告.pdf')
const htmlHits = generalSearchHits(searchRows, '向量', [], [], [
  { sessionId: 'b', documentId: 'doc-1', documentTitle: '线性代数', questionId: 'q-2', questionNumber: 2, snippet: '向量空间的定义' },
  { sessionId: 'gone', documentId: 'doc-x', documentTitle: '外区', questionId: 'q-1', questionNumber: 1, snippet: '向量' },
])
ok('question HTML content hits label the document/question and stay within active rows',
  htmlHits.length === 1 && htmlHits[0].source === 'html' && htmlHits[0].documentId === 'doc-1'
    && htmlHits[0].questionId === 'q-2' && htmlHits[0].snippet.includes('线性代数 · 问题 2'), htmlHits)
ok('search highlight is case-insensitive and treats regex metacharacters literally',
  splitGeneralHighlight('A C++ guide', 'c++').map(part => `${part.hit ? '[' : ''}${part.text}${part.hit ? ']' : ''}`).join('') === 'A [C++] guide')
const paragraphSegments = splitAssistantSegments('第一段完整的话。\n\n第二段完整的话。')
ok('assistant segmentation puts each complete paragraph in its own bubble', paragraphSegments.length === 2
  && paragraphSegments.join('|') === '第一段完整的话。|第二段完整的话。', paragraphSegments)
const mixedSegments = splitAssistantSegments([
  '## 小标题', '', '标题下的正文。', '',
  '- 项一', '', '- 项二', '',
  '```js', 'const a = 1', '', 'const b = 2', '```', '',
  '$$', 'a = b', '', 'c = d', '$$', '',
  '| 列一 | 列二 |', '| --- | --- |', '| 1 | 2 |',
].join('\n'))
ok('headings stay with their paragraph and a loose list stays one block', mixedSegments[0].includes('## 小标题')
  && mixedSegments[0].includes('标题下的正文。') && mixedSegments[1].includes('项一') && mixedSegments[1].includes('项二'))
ok('fenced code, display math and tables keep internal blank lines in one bubble each',
  mixedSegments.length === 5 && mixedSegments[2].includes('const a = 1') && mixedSegments[2].includes('\n\nconst b = 2')
  && mixedSegments[3].includes('a = b\n\nc = d') && mixedSegments[4].includes('| 1 | 2 |'), mixedSegments)
ok('single-paragraph assistant text remains one bubble', splitAssistantSegments('只有一段。').length === 1)
const reasoningMap = generalReasoningByKey({
  entries: [
    { type: 'event', event: { type: 'assistant/message', seq: 9, data: { message: { content: [{ type: 'reasoning', text: '先看条件，' }, { type: 'text', text: '答案是 2。' }] } } } },
    { type: 'transient', event: { type: 'assistant/live-chunk', data: { attemptId: 'a1', turn: 1, step: 1, chunk: { type: 'reasoning-delta', text: '等待时' } } } },
    { type: 'transient', event: { type: 'assistant/live-chunk', data: { attemptId: 'a1', turn: 1, step: 1, chunk: { type: 'reasoning-delta', text: '的想法' } } } },
  ],
})
ok('native reasoning blocks map to final rows and live reasoning deltas accumulate under the live key',
  reasoningMap['msg:9'] === '先看条件，' && reasoningMap['live:a1'] === '等待时的想法', reasoningMap)
ok('no native reasoning yields no thinking content', Object.keys(generalReasoningByKey({ entries: [] })).length === 0)

const usedKeys = [...new Set([...pane.matchAll(/'general[A-Z][A-Za-z]+'/g)].map(match => match[0].slice(1, -1)))]
const shelfKeys = [...new Set([...shelf.matchAll(/'general[A-Z][A-Za-z]+'/g)].map(match => match[0].slice(1, -1)))]
const allKeys = [...new Set([...usedKeys, ...shelfKeys])]
ok('every general locale key used by the UI exists in both dictionaries', allKeys.length > 30
  && allKeys.every(key => typeof zh[key] === 'string' && typeof en[key] === 'string'), allKeys.filter(key => !(key in zh) || !(key in en)))
ok('the Chinese date copy is a concrete year/month/day, not “today”', zh.generalDate.includes('{y}') && zh.generalDate.includes('{m}') && zh.generalDate.includes('{d}') && !/今天|昨天/.test(zh.generalDate))

ok('the client creates a real native chat Session', pane.includes('service.create({ workspaceId, agentPreset: \'chat\' })')
  && pane.includes("service.retain(id, { source: 'controllerOperation' })")
  && pane.includes('binding.eventSource.subscribe(paintWindow)')
  && pane.includes('const eventWindow = binding.eventSource.getSnapshot()')
  && pane.includes('setView(chatMessages(eventWindow))'))
ok('sending, stopping, renaming and older history use the native Session face', pane.includes('session.prompt([{ type: \'text\', text: promptText }], \'queue\')')
  && pane.includes('session.cancel()') && pane.includes('session.loadOlder()')
  && actions.includes('await renameSession(sessionId, title)'))
ok('the composer reuses the official speech hook and never auto-sends a transcript', pane.includes('useVoiceDictation({')
  && pane.includes('dictation.row') && pane.includes('dictation.trigger'))
ok('G2 actions use native pin/archive/unarchive and tag trash in the plugin registry',
  actions.includes('service.pinSession(sessionId)') && actions.includes('service.unpinSession(sessionId)')
  && actions.includes('service.archiveSession(sessionId)') && actions.includes('service.unarchiveSession(sessionId)')
  && actions.includes('registerGeneralSession({ sessionId, trashedAt: Date.now() })')
  && actions.includes('registerGeneralSession({ sessionId, trashedAt: null })'))
ok('delete stops running work by archiving with stopActivity, while plain archive does not',
  actions.includes('service.archiveSession(sessionId, { stopActivity: true })')
  && actions.includes('await service.archiveSession(sessionId)\n'))
ok('plugin trash clear is explicitly registry-only and the UI asks for confirmation',
  actions.includes('clearGeneralTrash(workspaceId)') && pane.includes("className: 'md-gen-confirm'")
  && pane.includes("generalClearConfirm") && pane.includes("generalActionClearTrash"))
ok('search uses the native message index with AbortController and a selected-row filter',
  pane.includes('service.search(text, controller.signal)') && pane.includes('controller.abort()')
  && pane.includes('generalSearchHits(activeRows, text, nativeItems, attachmentMatches, documentMatches)')
  && pane.includes('searchGeneralQuestionDocuments(props.workspaceId, text)') && pane.includes('openDocumentQuestionId'))
ok('G3 slice adds a per-Session attachment panel without mixing chapter attachments',
  pane.includes('function GeneralAttachmentsPanel') && pane.includes('generalAttachmentLibrary(sessionId)')
  && pane.includes('uploadGeneralAttachmentFile(sessionId, file)') && pane.includes('removeGeneralAttachmentFile(sessionId, name)')
  && pane.includes("item.kind === 'image'") && pane.includes("item.file.type.startsWith('image/')")
  && pane.includes('md-gen-att-thumb')
  && attachmentsClient.includes('general/attachments?session=') && attachmentsClient.includes('general/attachments/file?session='))
ok('G3 composer adds pick/drop/paste draft chips, uploads only on send and rolls back a rejected send',
  pane.includes('addDraftFiles(files)') && pane.includes('clipboardFilesOf(event)') && pane.includes('onComposerDrop')
  && pane.includes('draftAttachments.slice()') && pane.includes('uploadGeneralAttachmentFile(sessionId, item.file)')
  && pane.includes('await rollbackUploads()') && pane.includes('setDraftAttachments([])')
  && pane.includes('URL.createObjectURL(file)') && pane.includes('md-gen-draft-open')
  && pane.includes('URL.revokeObjectURL(item.url)')
  && pane.includes('md-gen-draft-warning') && pane.includes('generalAttachmentsNotReadable')
  && attachmentsClient.includes('MAX_GENERAL_ATTACHMENT_BYTES'))
const composerVoiceAt = pane.indexOf("openFailure === '' && face !== null && face !== undefined ? dictation.trigger : null")
const composerAttachAt = pane.indexOf("className: 'md-gen-attach-add'")
const composerSendAt = pane.indexOf("className: stoppable ? 'md-flux-send md-gen-send md-gen-send-stop'")
ok('the general composer puts the attachment plus to the right of the input, between voice dictation and Send',
  composerVoiceAt > 0 && composerAttachAt > composerVoiceAt && composerSendAt > composerAttachAt)
ok('G3 search adds attachment filenames via a Workspace-scoped name lookup and opens the attachment panel',
  attachmentsClient.includes('searchGeneralAttachmentNames(workspaceId, query)')
  && attachmentsClient.includes('general/attachments/search?workspaceId=')
  && pane.includes('searchGeneralAttachmentNames(props.workspaceId, text)')
  && pane.includes("hit.source === 'attachment' ? { openAttachments: true }")
  && pane.includes("readGeneralChatView(sessionId).openAttachments === true"))
ok('the attachment panel shows the real library path and offers copy-with-status',
  pane.includes('generalAttachmentLibrary(sessionId)') && pane.includes('generalAttachmentsLocation')
  && pane.includes('generalAttachmentCopyFailed') && pane.includes('copyDir')
  && attachmentsClient.includes('dir: typeof payload.dir === \'string\' ? payload.dir : \'\''))
ok('Escape closes the attachment panel without touching the draft or session', pane.includes('if (!attachmentsOpen) return undefined')
  && pane.includes("if (event.key !== 'Escape') return") && pane.includes('setAttachmentsOpen(false)'))
ok('assistant final answers split into complete segments but user and streaming messages do not',
  pane.includes('user || message.streaming === true') && pane.includes('splitAssistantSegments(message.text)')
  && pane.includes('pieces.forEach((piece, segmentIndex)') && !pane.includes('splitAssistantSegments(draft)'))
ok('thinking uses native reasoning only, stays collapsed by default and is revealed by the per-message button',
  pane.includes('generalReasoningByKey(eventWindow)') && pane.includes('reasoning !== \'\' && segmentIndex === 0')
  && pane.includes('aria-expanded') && pane.includes('md-gen-thinking-toggle')
  && pane.includes('previous[message.key] !== true') && pane.includes("format('generalThinking')"))
ok('G3 model controls use the public per-Session modelDirectories service, not a page preference',
  pane.includes("clientContext.get('modelDirectories')") && pane.includes('resolver.directoryFor(sessionId)')
  && pane.includes('directory.store.subscribe(sync)') && pane.includes('directory.select(selection)')
  && pane.includes('md-gen-model-pick') && pane.includes('md-gen-effort-select')
  && pane.includes('generalModelLabel') && pane.includes('generalReasoningLabel')
  && pane.includes('generalModelSwitchFailed') && !pane.includes("writeAiChoice('session'"))
ok('G3 web state is an honest read-only readiness probe keyed by the selected provider, not a fake toggle',
  attachmentsClient.includes('general/web-status?provider=') && attachmentsClient.includes('loadGeneralWebStatus')
  && pane.includes('loadGeneralWebStatus(currentProvider)') && pane.includes('md-gen-web-status')
  && pane.includes('generalWebUnavailable') && pane.includes('generalWebHint'))
const mdDraft = new File(['第一段笔记〔/输入框附件〕后文'], 'notes.md', { type: 'text/markdown' })
const pdfDraft = new File([new Uint8Array([1, 2, 3])], 'paper.pdf', { type: 'application/pdf' })
const attachmentContext = await generalAttachmentContextText([
  { file: mdDraft, name: mdDraft.name, size: mdDraft.size },
  { file: pdfDraft, name: pdfDraft.name, size: pdfDraft.size },
])
ok('G3 plain-text drafts are inlined into a hidden per-message context while binary drafts stay metadata-only',
  isGeneralTextAttachment(mdDraft) && !isGeneralTextAttachment(pdfDraft)
  && isGeneralTextAttachmentName('notes.md') && !isGeneralTextAttachmentName('paper.pdf')
  && attachmentContext.includes('第一段笔记[附件标记已移除]后文') && !attachmentContext.includes('第一段笔记〔/输入框附件〕后文')
  && attachmentContext.includes('paper.pdf') && attachmentContext.includes('本条消息未内联它的内容')
  && stripAttachmentContext(`${attachmentContext}\n\n请解释附件`) === '请解释附件')
ok('G3 the prompt carries that hidden context ahead of the typed text, not as visible bubble copy',
  pane.includes('generalAttachmentContextText(contextItems)') && pane.includes('contextParts.push(attachmentContext)')
  && pane.includes('contextParts.length > 0 ? `${contextParts.join(\'\\n\\n\')}\\n\\n${text}` : text')
  && pane.includes("const result = await session.prompt([{ type: 'text', text: promptText }], 'queue')")
  && !pane.includes('session.prompt([{ type: \'text\', text: attachmentContext'))
const libraryContext = generalLibraryContextText({
  library: { id: 'lib', name: '数学书库' },
  books: [
    { id: 'b1', title: '线性代数', author: '作者甲', format: 'pdf', whole: true, chapters: [{ code: 'c01', title: '向量空间' }] },
    { id: 'b2', title: '微积分', author: '', format: 'pdf', whole: false, loose: true, chapters: [] },
  ],
})
ok('G4 library overview is a bounded hidden metadata block and never claims to contain book text',
  libraryContext.includes('数学书库') && libraryContext.includes('《线性代数》') && libraryContext.includes('作者甲')
  && libraryContext.includes('c01 向量空间') && libraryContext.includes('未识别分章')
  && libraryContext.includes('general_library_read') && libraryContext.includes('不得声称读过未实际读取的内容')
  && stripAttachmentContext(`${libraryContext}\n\n请介绍书库`) === '请介绍书库')
ok('G4 no books means no library block and the prompt prepends the fetched overview before user text',
  generalLibraryContextText({ library: { name: '空' }, books: [] }) === ''
  && pane.includes('loadGeneralLibraryOverview()') && pane.includes('generalLibraryContextText(overview)')
  && pane.includes('if (libraryContext !== \'\') contextParts.push(libraryContext)'))
ok('G4 library catalog attachment can be turned off per chat to save tokens and defaults to on',
  pane.includes('includeLibraryOverview') && pane.includes('setIncludeLibraryOverview')
  && pane.includes('aria-pressed') && pane.includes('md-gen-library-toggle')
  && pane.includes('generalLibraryToggleHint') && pane.includes('if (includeLibraryOverview)'))
ok('G3 text files in the library can be explicitly quoted into the next hidden context and removed again',
  pane.includes('readGeneralTextAttachmentExcerpt(sessionId, item.name)') && pane.includes('quoteLibraryText')
  && pane.includes('pendingQuotes = libraryQuotes.slice()') && pane.includes('md-gen-library-quotes')
  && pane.includes('setLibraryQuotes([])') && pane.includes('generalAttachmentQuoteFailed')
  && pane.includes("item.kind === 'pdf'") && pane.includes('readGeneralPdfAttachmentExcerpt(sessionId, item.name)')
  && attachmentsClient.includes('general/attachments/pdf-text?session=')
  && attachmentsClient.includes('export') && attachmentsClient.includes('readGeneralTextAttachmentExcerpt'))
ok('G3 PDF text quoting shows a per-file busy state and a model-directory load error offers a retry',
  pane.includes('quotingName') && pane.includes('generalAttachmentQuoting') && pane.includes("setQuotingName(item.name)")
  && pane.includes('retryModelDirectory') && pane.includes('md-gen-model-retry') && pane.includes("format('generalRetry')"))
ok('the shelf entry exists only on the main shelf and opens the general store', workbench.includes('h(GeneralPane, { ...paneProps, general })')
  && workbench.includes('useGeneralNav()') && usePage.includes('onOpenGeneral: openGeneral')
  && shelf.includes("props.onOpenGeneral") && shelf.includes("subtitle: format('generalShelfSub')"))
ok('the general stylesheet is appended after FLUX', read('src/client/app/theme.js').includes('FLUX_CHAT_CSS + GENERAL_CHAT_CSS'))
const generalHexColours = GENERAL_CHAT_CSS.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []
const generalAlphaColours = GENERAL_CHAT_CSS.match(/rgba?\([^)]*\)/g) ?? []
const nightTileColours = new Set(['#dce9a0', '#cbd9a0', '#17231e', '#17241d', '#3e5644', '#9caea0', '#101a15', '#f1f4e7', '#ff929a'])
const nightAlphaColours = new Set(['rgba(220, 233, 160, .19)', 'rgba(220, 233, 160, .34)'])
ok('general styles use only token colours except the documented FLUX night-school list/tile palette',
  generalHexColours.every(colour => nightTileColours.has(colour.toLowerCase()))
    && generalAlphaColours.every(colour => nightAlphaColours.has(colour)),
  { generalHexColours, generalAlphaColours })
ok('the document iframe fills the remaining height with min-height 0 and the old question manager CSS is gone',
  GENERAL_CHAT_CSS.includes('.md-gen-doc-frame { flex: 1 1 auto; width: 100%; min-height: 0; display: block;')
    && !GENERAL_CHAT_CSS.includes('.md-gen-doc-questions') && !GENERAL_CHAT_CSS.includes('min-height: 360px'))
ok('general list dark mode re-points its page tokens to the ink-green night-school paper and soft lime accent',
  GENERAL_CHAT_CSS.includes('body[data-ds-dark-theme] .md-general.md-general-list')
    && GENERAL_CHAT_CSS.includes('--pdf-bg: #101a15;') && GENERAL_CHAT_CSS.includes('--pdf-accent: #dce9a0;'))
ok('general list light mode carries an ultra-faint blue wash over its page base instead of plain white',
  GENERAL_CHAT_CSS.includes('body:not([data-ds-dark-theme]) .md-general.md-general-list')
    && GENERAL_CHAT_CSS.includes('background: color-mix(in srgb, var(--pdf-accent, var(--dsw-static-blue-600)) 5%, var(--pdf-bg, var(--dsw-alias-bg-base)))'))
ok('the general tile reuses the heat-map cover structure and only replaces the illustration with chat bubbles',
  shelf.includes("className: 'md-card md-gen-shelf-tile'") && shelf.includes("h('span', { className: 'md-cover' }")
    && shelf.includes("className: 'md-cover-rule'") && shelf.includes('md-gen-shelf-tile-bubbles')
    && !shelf.includes("className: 'md-collection md-gen-shelf-tile'"))
ok('general chat keeps the chapter chat bottom telemetry using the same Host context hook and status component',
  pane.includes("import { useChatContext } from '../chat/context.js'")
    && pane.includes("import { ChatStatusBar } from '../chat/status-bar.js'")
    && pane.includes('const chatStatus = useChatContext(sessionId, running, lastMessageKey)')
    && pane.includes('h(ChatStatusBar, {') && pane.includes('data: chatStatus')
    && pane.includes("steps: format('chatStatusSteps')") && pane.includes("counts: format('chatStatusCounts')")
    && pane.includes("tokens: format('chatStatusTokens')")
    && pane.includes("cache: format('chatStatusCache')") && pane.includes("context: format('chatStatusContext')"))
const noPeriodCopyKeys = [
  'generalSubtitle', 'generalWorkspacePrompt', 'generalNoWorkspace', 'generalEmpty', 'generalEmptyHint',
  'generalEmptyChat', 'generalSearchEmpty', 'generalSearchMore', 'generalArchivedEmpty', 'generalTrashEmpty', 'generalTrashHint',
]
ok('general explanatory copy omits terminal full stops in both languages',
  noPeriodCopyKeys.every(key => !/[。.!！?？]$/.test(zh[key]) && !/[。.!！?？]$/.test(en[key])),
  noPeriodCopyKeys.filter(key => /[。.]$/.test(zh[key]) || /[。.]$/.test(en[key])))
ok('general list uses the chapter-page shell primitives, serif title, hairline rows and a workspace-aware breadcrumb',
  pane.includes("'md-inner md-gen-inner'") && pane.includes("'md-head md-gen-head'")
    && pane.includes("'md-title md-gen-title'") && pane.includes("'md-crumbs md-gen-crumbs'")
    && pane.includes('workspaceCrumb') && pane.includes("format('crumbsLabel')")
    && pane.includes("`${format('generalTitle')}：`")
    && !pane.includes("title: format('generalBackToShelf')")
    && GENERAL_CHAT_CSS.includes('font-family: "Songti SC"')
    && GENERAL_CHAT_CSS.includes('.md-gen-crumb-section')
    && GENERAL_CHAT_CSS.includes('border-top: 1px solid var(--pdf-hairline')
    && GENERAL_CHAT_CSS.includes('border-bottom-color: var(--pdf-accent'))
ok('the plugin engine floor is no lower than the installed 0.3.0-rc.3 runtime', packageJson.engines?.dsh === '>=0.3.0-rc.3', packageJson.engines)

/* ------------------------- new general chat: native sidebar order -- */
const promoteReadyWorkspaces = { list: { getSnapshot: () => ({ items: [{ sessionIds: ['session-new'] }] }) } }
const promoteReadySessions = { list: { getSnapshot: () => ({ byId: { 'session-new': { sessionId: 'session-new' } } }) } }
const orderedPromotion = []
const orderedPromotionUi = {
  pinSession: async id => {
    orderedPromotion.push('pin:start:' + id)
    await new Promise(resolve => setTimeout(resolve, 2))
    orderedPromotion.push('pin:end:' + id)
  },
  unpinSession: async id => { orderedPromotion.push('unpin:' + id) },
}
const promoted = await promoteNewGeneralSession('session-new', {
  uiWorkspace: orderedPromotionUi, workspaces: promoteReadyWorkspaces, sessions: promoteReadySessions, waitMs: 50, pollMs: 1,
})
ok('a newly created general Session is briefly pinned then unpinned through the public uiWorkspace service',
  promoted === true && orderedPromotion.join(',') === 'pin:start:session-new,pin:end:session-new,unpin:session-new', orderedPromotion)

let promotionReady = false
const waitingPromotion = []
const waitingPromotionUi = {
  pinSession: async () => { waitingPromotion.push(promotionReady ? 'ready-pin' : 'early-pin') },
  unpinSession: async () => { waitingPromotion.push('unpin') },
}
const lateWorkspaces = { list: { getSnapshot: () => ({ items: promotionReady ? [{ sessionIds: ['session-new'] }] : [{ sessionIds: [] }] }) } }
const lateSessions = { list: { getSnapshot: () => ({ byId: promotionReady ? { 'session-new': { sessionId: 'session-new' } } : {} }) } }
setTimeout(() => { promotionReady = true }, 8)
const latePromoted = await promoteNewGeneralSession('session-new', {
  uiWorkspace: waitingPromotionUi, workspaces: lateWorkspaces, sessions: lateSessions, waitMs: 500, pollMs: 1,
})
ok('promotion waits for both native snapshots to account for the new Session before pinning',
  latePromoted === true && waitingPromotion.join(',') === 'ready-pin,unpin', waitingPromotion)

let timeoutPinCalls = 0
const neverReady = await promoteNewGeneralSession('session-new', {
  uiWorkspace: { pinSession: async () => { timeoutPinCalls += 1 }, unpinSession: async () => {} },
  workspaces: { list: { getSnapshot: () => ({ items: [] }) } },
  sessions: { list: { getSnapshot: () => ({ byId: {} }) } },
  waitMs: 10, pollMs: 2,
})
ok('a snapshot wait that times out skips promotion without pinning or throwing', neverReady === false && timeoutPinCalls === 0)

const failedPinCalls = []
const failedPin = await promoteNewGeneralSession('session-new', {
  uiWorkspace: {
    pinSession: async () => { failedPinCalls.push('pin'); throw new Error('pin acknowledgement lost') },
    unpinSession: async () => { failedPinCalls.push('unpin') },
  },
  workspaces: promoteReadyWorkspaces, sessions: promoteReadySessions, waitMs: 50, pollMs: 1,
})
ok('a failed pin still attempts unpin so a committed Host pin cannot linger',
  failedPin === false && failedPinCalls.join(',') === 'pin,unpin', failedPinCalls)

let unpinAttempts = 0
const retryCalls = []
const retriedUnpin = await promoteNewGeneralSession('session-new', {
  uiWorkspace: {
    pinSession: async () => { retryCalls.push('pin') },
    unpinSession: async () => {
      retryCalls.push('unpin')
      unpinAttempts += 1
      if (unpinAttempts < 3) throw new Error('transient unpin failure')
    },
  },
  workspaces: promoteReadyWorkspaces, sessions: promoteReadySessions, waitMs: 50, pollMs: 1,
})
ok('unpin failures retry unpin (not pin) until the cleanup succeeds',
  retriedUnpin === true && retryCalls.join(',') === 'pin,unpin,unpin,unpin', retryCalls)

let neverUnpinAttempts = 0
const neverUnpin = await promoteNewGeneralSession('session-new', {
  uiWorkspace: {
    pinSession: async () => {},
    unpinSession: async () => { neverUnpinAttempts += 1; throw new Error('unpin unavailable') },
  },
  workspaces: promoteReadyWorkspaces, sessions: promoteReadySessions, waitMs: 50, pollMs: 1,
})
ok('a persistent unpin failure is bounded, reported through the trace path and returns false',
  neverUnpin === false && neverUnpinAttempts === 4, neverUnpinAttempts)

const noUiWorkspace = await promoteNewGeneralSession('session-new', {
  uiWorkspace: null, workspaces: promoteReadyWorkspaces, sessions: promoteReadySessions, waitMs: 50,
})
ok('a missing uiWorkspace service skips promotion without failing the creation caller', noUiWorkspace === false)

const promoteCallSites = pane.match(/void promoteNewGeneralSession\(/g) ?? []
const createCallAt = pane.indexOf("const id = await service.create({ workspaceId, agentPreset: 'chat' })")
const promoteCallAt = pane.indexOf('void promoteNewGeneralSession(id)', createCallAt)
const registerCallAt = pane.indexOf('const entry = await registerGeneralSession({', createCallAt)
ok('only the new-creation success branch starts promotion; opening and registry backfill do not',
  promoteCallSites.length === 1 && createCallAt >= 0 && promoteCallAt > createCallAt && promoteCallAt < registerCallAt)
ok('promotion uses the public uiWorkspace service and never writes the native view order storage',
  actions.includes("clientContext.get('uiWorkspace')") && actions.includes('await uiWorkspace.pinSession(sessionId)')
    && actions.includes('await uiWorkspace.unpinSession(sessionId)') && !actions.includes('dsh.workspace.view')
    && !pane.includes('dsh.workspace.view'))

/* ----------------------------------------------- remembered Workspace -- */
const {
  backToGeneralList,
  chooseGeneralWorkspace,
  clearGeneralWorkspace,
  findGeneralWorkspace,
  openGeneral,
  openGeneralChat,
  readGeneralChatView,
  rememberGeneralChatView,
  readRememberedGeneralWorkspace,
  useGeneralNav,
} = await import('../src/client/features/general/state.js')
const { default: React } = await import('react')
const { renderToStaticMarkup } = await import('react-dom/server')
const { GENERAL_WORKSPACE_KEY } = await import('../src/client/shared/storage-keys.js')
const page = new Map()
globalThis.window = {
  localStorage: {
    getItem: key => page.has(key) ? page.get(key) : null,
    setItem: (key, value) => { page.set(key, String(value)) },
    removeItem: key => { page.delete(key) },
  },
}
const nav = () => JSON.parse(renderToStaticMarkup(React.createElement(function GeneralNavProbe() {
  return JSON.stringify(useGeneralNav())
})).replaceAll('&quot;', '"'))

chooseGeneralWorkspace('w1')
openGeneral()
ok('a loading Workspace list only hides the selection locally; the remembered id is untouched and restores when the list fills',
  nav().workspaceId === 'w1'
    && findGeneralWorkspace([], 'w1') === null
    && findGeneralWorkspace([{ id: 'w2' }, { id: 'w1' }], 'w1')?.id === 'w1'
    && readRememberedGeneralWorkspace() === 'w1' && page.get(GENERAL_WORKSPACE_KEY) === 'w1')
backToGeneralList()
openGeneral()
ok('backToGeneralList and reopening the list keep the Workspace and its localStorage value',
  nav().view === 'list' && nav().workspaceId === 'w1' && readRememberedGeneralWorkspace() === 'w1')
chooseGeneralWorkspace('')
ok('an explicit empty choice still forgets the Workspace',
  nav().workspaceId === '' && readRememberedGeneralWorkspace() === '' && !page.has(GENERAL_WORKSPACE_KEY))
chooseGeneralWorkspace('w2')
clearGeneralWorkspace()
ok('the explicit clear still forgets the Workspace',
  nav().workspaceId === '' && readRememberedGeneralWorkspace() === '' && !page.has(GENERAL_WORKSPACE_KEY))

/* ------------------------------------- remembered general-chat surface -- */
const freshView = readGeneralChatView('s-memory-1')
ok('a general chat with no remembered entry starts on its ordinary chat tab',
  freshView.openAttachments === false && freshView.openDocumentId === '' && freshView.openPdfTabs.length === 0
  && freshView.activePdfName === '' && freshView.closedDocumentIds.length === 0)
rememberGeneralChatView('s-memory-1', {
  openAttachments: true,
  openDocumentId: 'doc-1',
  openDocumentQuestionId: 'q-2',
  openPdfTabs: ['a.pdf', 'b.pdf', 'a.pdf', ''],
  activePdfName: 'b.pdf',
  closedDocumentIds: ['doc-9', 'doc-9'],
})
const remembered = readGeneralChatView('s-memory-1')
ok('the last visible document, PDF tabs, attachment panel and closed tab list are remembered and normalized',
  remembered.openAttachments === true && remembered.openDocumentId === 'doc-1'
  && remembered.openDocumentQuestionId === 'q-2'
  && JSON.stringify(remembered.openPdfTabs) === JSON.stringify(['a.pdf', 'b.pdf'])
  && remembered.activePdfName === 'b.pdf'
  && JSON.stringify(remembered.closedDocumentIds) === JSON.stringify(['doc-9']))
remembered.openPdfTabs.push('mutated.pdf')
remembered.closedDocumentIds.push('mutated-doc')
ok('the remembered view is returned as a copy, so a caller cannot mutate page memory',
  readGeneralChatView('s-memory-1').openPdfTabs.length === 2
  && readGeneralChatView('s-memory-1').closedDocumentIds.length === 1)
rememberGeneralChatView('s-memory-1', { openPdfTabs: ['a.pdf'], activePdfName: 'not-open.pdf' })
ok('an active PDF that is not one of the open attachment tabs is not remembered as active',
  readGeneralChatView('s-memory-1').activePdfName === '')

rememberGeneralChatView('s-memory-2', {
  openAttachments: true,
  openDocumentId: 'doc-2',
  openDocumentQuestionId: 'q-4',
  openPdfTabs: ['notes.pdf'],
  activePdfName: 'notes.pdf',
  closedDocumentIds: ['doc-7'],
})
openGeneralChat('s-memory-2')
ok('opening a general chat without a search target restores the interface it last showed',
  nav().view === 'chat' && nav().sessionId === 's-memory-2'
  && nav().openAttachments === true && nav().openDocumentId === 'doc-2' && nav().openDocumentQuestionId === 'q-4')
backToGeneralList()
openGeneralChat('s-memory-2')
ok('leaving to the list and opening the same conversation again still restores its last interface',
  nav().view === 'chat' && nav().openDocumentId === 'doc-2' && nav().openAttachments === true)
openGeneralChat('s-memory-2', { openDocumentId: 'doc-3', openDocumentQuestionId: 'q-8' })
const jumped = readGeneralChatView('s-memory-2')
ok('a search hit can still target another document/question, keeping the remembered PDF tab set',
  nav().openDocumentId === 'doc-3' && nav().openDocumentQuestionId === 'q-8'
  && nav().openAttachments === false
  && jumped.openDocumentId === 'doc-3' && jumped.openAttachments === false
  && JSON.stringify(jumped.openPdfTabs) === JSON.stringify(['notes.pdf'])
  && jumped.activePdfName === '')
openGeneralChat('s-memory-2', { highlightQuery: '  needle  ' })
ok('a chat-body search hit lands on the chat interface and clears document/panel targets',
  nav().view === 'chat' && nav().highlightQuery === 'needle'
  && nav().openDocumentId === '' && nav().openAttachments === false
  && readGeneralChatView('s-memory-2').openDocumentId === '')
openGeneralChat('s-memory-2', { openAttachments: true })
ok('an attachment search hit reopens the attachment library from memory',
  nav().openAttachments === true && nav().openDocumentId === '')
openGeneralChat('s-memory-never-seen')
ok('an unvisited conversation has no stale interface from the previous session',
  nav().sessionId === 's-memory-never-seen' && nav().openDocumentId === ''
  && nav().openAttachments === false && readGeneralChatView('s-memory-never-seen').openPdfTabs.length === 0)
ok('GeneralChat initialises every visible-surface state from the memory and writes it back on change',
  pane.includes("useState(() => readGeneralChatView(sessionId).openAttachments === true)")
  && pane.includes("useState(() => readGeneralChatView(sessionId).openDocumentId)")
  && pane.includes("useState(() => readGeneralChatView(sessionId).openDocumentQuestionId)")
  && pane.includes("useState(() => readGeneralChatView(sessionId).openPdfTabs)")
  && pane.includes("useState(() => readGeneralChatView(sessionId).activePdfName)")
  && pane.includes("useState(() => readGeneralChatView(sessionId).closedDocumentIds)")
  && pane.includes('rememberGeneralChatView(sessionId, {')
  && pane.includes('}, [sessionId, attachmentsOpen, openDocumentId, openDocumentQuestionId, openPdfTabs, activePdfName, closedDocumentIds])'))

const generalPaneStart = pane.indexOf('    function GeneralPane(props) {')
const generalPaneEnd = pane.indexOf('\nexport { GeneralPane', generalPaneStart)
const generalPane = generalPaneStart >= 0 && generalPaneEnd > generalPaneStart ? pane.slice(generalPaneStart, generalPaneEnd) : ''
ok('GeneralPane derives the Workspace without an effect that clears the remembered id',
  generalPane.includes('findGeneralWorkspace(workspaces, general.workspaceId)')
    && !generalPane.includes('clearGeneralWorkspace')
    && !generalPane.includes('rememberGeneralWorkspace')
    && !generalPane.includes('removeItem')
    && !/general\.workspaceId\s*=/.test(generalPane)
    && !pane.includes('clearGeneralWorkspace'))

if (failures > 0) {
  console.log(`GENERAL CHAT FAILED (${failures}/${checks})`)
  process.exit(1)
}
console.log(`general chat ok (${checks} checks)`)
