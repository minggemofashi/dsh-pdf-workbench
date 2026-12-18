/**
 * G5 question-HTML conversation protocol and client wiring.
 *
 *   node test/general-questions.test.mjs
 */
import { readFileSync } from 'node:fs'
import {
  QUESTION_FAILURE_TEXT,
  generalQuestionCandidateInstruction,
  generalQuestionDocumentInstruction,
  generalQuestionFeedbackVisibleText,
  generalQuestionFollowupInstruction,
  generalQuestionManualTranscript,
  generalQuestionUpdateInstruction,
  parseGeneralQuestionFeedback,
  questionProtocolOf,
} from '../src/client/features/general/questions.js'
import { mapForQuestions, saveGeneralQuestionDocument, updatedGeneralQuestionMap } from '../src/client/features/general/documents.js'
import { stripAttachmentContext } from '../src/client/features/chat/attachment-model.js'
import { zh, en } from '../src/client/shared/locale.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const fence = (name, payload) => '```' + name + '\n' + JSON.stringify(payload) + '\n```'

ok('a normal assistant answer has no protocol', questionProtocolOf('直接回答，不是候选题。').kind === 'none')
ok('an unclosed candidate fence reports streaming instead of parsing half JSON',
  questionProtocolOf('```pdfdesk-candidates\n{"documentTitle":"x","candidates":[{"prompt":').kind === 'streaming')
const candidates = questionProtocolOf('说明文字\n```pdfdesk-candidates\n{"documentTitle":"安装主题","candidates":[{"prompt":"如何安装？"},{"prompt":"如何卸载？"},{"prompt":"如何安装？"},{"prompt":"   "}]}\n```\n尾部')
ok('candidate JSON is parsed into ordered unique editable prompts', candidates.kind === 'candidates'
  && candidates.title === '安装主题' && candidates.candidates.join('|') === '如何安装？|如何卸载？', candidates)
ok('empty candidate list is a gentle no-question branch rather than an error',
  questionProtocolOf(fence('pdfdesk-candidates', { documentTitle: '', candidates: [] })).kind === 'empty')
ok('malformed candidate JSON is reported as invalid, not thrown',
  questionProtocolOf('```pdfdesk-candidates\nnot-json\n```').kind === 'invalid')
ok('malformed candidate shape is reported as invalid', questionProtocolOf(fence('pdfdesk-candidates', { documentTitle: 'x' })).kind === 'invalid')

const documentPayload = {
  title: '安装与卸载',
  questions: [
    { prompt: '如何安装？', answerMarkdown: '先下载，再运行：\n\n```powershell\nsetup.exe\n```\n\n| 项 | 值 |\n| --- | --- |\n| 状态 | 完成 |' },
    { prompt: '如何卸载？', answerMarkdown: '使用系统卸载程序。' },
    { prompt: '如何清理？', answerMarkdown: '删除残留目录。' },
  ],
  map: {
    keywords: [
      { label: '安装', questions: [1, 1, 9] },
      { label: '卸载', questions: [2] },
      { label: '空链接', questions: [0] },
    ],
    relations: [{ from: 0, to: 1, label: '先后步骤' }, { from: 0, to: 8 }, { from: 2, to: 2 }],
  },
}
const parsedDocument = questionProtocolOf(fence('pdfdesk-question-document', documentPayload))
ok('the confirmed document payload keeps all Markdown answers, including code fences and tables',
  parsedDocument.kind === 'document' && parsedDocument.title === '安装与卸载'
    && parsedDocument.questions.length === 3 && parsedDocument.questions[0].answerMarkdown.includes('```powershell')
    && parsedDocument.questions[0].answerMarkdown.includes('| 项 | 值 |'), parsedDocument)
ok('map indices are normalized to zero-based real question links and invalid entries dropped',
  parsedDocument.map?.keywords?.length === 2 && parsedDocument.map.keywords[0].questions.join(',') === '0'
    && parsedDocument.map.keywords[1].questions.join(',') === '1'
    && parsedDocument.map.relations.length === 1 && parsedDocument.map.relations[0].from === 0
    && parsedDocument.map.relations[0].to === 1 && parsedDocument.map.relations[0].label === '先后步骤', parsedDocument.map)
ok('a document with a missing/empty answer or no questions is invalid',
  questionProtocolOf(fence('pdfdesk-question-document', { title: 'x', questions: [{ prompt: '题', answerMarkdown: '' }] })).kind === 'invalid'
    && questionProtocolOf(fence('pdfdesk-question-document', { title: 'x', questions: [] })).kind === 'invalid')

const hiddenCandidate = generalQuestionCandidateInstruction({
  documents: [{ title: '旧文档', questions: [{ prompt: '已经收录的问题' }] }],
})
ok('candidate instruction tells the model to return candidates only, deduplicate existing questions and stay hidden',
  hiddenCandidate.includes('只整理候选题') && hiddenCandidate.includes('不要回答') && hiddenCandidate.includes('已经收录的问题')
    && hiddenCandidate.includes('pdfdesk-candidates') && hiddenCandidate.includes('不要提及这条内部说明')
    && stripAttachmentContext(hiddenCandidate).trim() === '', hiddenCandidate.slice(0, 220))
const hiddenDocument = generalQuestionDocumentInstruction({
  title: '新标题', prompts: ['确认题一', '修改后的题二'], existingTitle: '已有文档',
})
ok('document instruction carries only confirmed prompts as JSON data and asks for Markdown answers plus optional map',
  hiddenDocument.includes('确认题一') && hiddenDocument.includes('修改后的题二') && hiddenDocument.includes('已有文档')
    && hiddenDocument.includes('pdfdesk-question-document') && hiddenDocument.includes('answerMarkdown')
    && hiddenDocument.includes('JSON 字符串数组') && stripAttachmentContext(hiddenDocument).trim() === '')
ok('the no-question failure uses the required gentle wording', QUESTION_FAILURE_TEXT === '不好意思呀，我没明白你的问题是什么，如果写成 HTML 的话效果会很差呢。再补充一下吧')
const updateReply = '```pdfdesk-question-update\n' + JSON.stringify({
  documentId: 'doc-1', questionId: 'q-2', prompt: '怎样卸载并保留设置？', answerMarkdown: '先导出设置，再卸载。',
}) + '\n```'
const parsedUpdate = questionProtocolOf(updateReply)
ok('a settled question update protocol keeps the stable document/question ids and new Markdown answer',
  parsedUpdate.kind === 'question-update' && parsedUpdate.documentId === 'doc-1' && parsedUpdate.questionId === 'q-2'
    && parsedUpdate.prompt === '怎样卸载并保留设置？' && parsedUpdate.answerMarkdown.includes('先导出设置'), parsedUpdate)
ok('a question update with missing ids or empty answer is rejected as invalid update',
  questionProtocolOf(fence('pdfdesk-question-update', { questionId: 'q-1', prompt: 'p', answerMarkdown: 'a' })).kind === 'invalid'
    && questionProtocolOf(fence('pdfdesk-question-update', { documentId: 'd', questionId: 'q', prompt: 'p', answerMarkdown: '' })).kind === 'invalid')
const updateInstruction = generalQuestionUpdateInstruction({
  documentId: 'doc-1', documentTitle: '安装与卸载', questionId: 'q-2', prompt: '如何卸载？',
  action: 'supplement', note: '请补充备份设置的步骤',
})
ok('question-update instruction carries ids, the action and user feedback inside hidden markers with the new fence schema',
  updateInstruction.includes('pdfdesk-question-update') && updateInstruction.includes('doc-1') && updateInstruction.includes('q-2')
    && updateInstruction.includes('请补充备份设置的步骤') && updateInstruction.includes('保留原问题')
    && stripAttachmentContext(updateInstruction).trim() === '')
const followupInstruction = generalQuestionFollowupInstruction({
  documents: [{ id: 'doc-1', title: '安装与卸载', questions: [{ id: 'q-2', prompt: '如何卸载？', answerHtml: '<p>旧答案</p>' }] }],
})
ok('ordinary follow-up guidance lists stable document/question ids and allows a normal answer when no edit is intended',
  followupInstruction.includes('普通聊天') && followupInstruction.includes('questionId="q-2"')
    && followupInstruction.includes('documentId="doc-1"') && followupInstruction.includes('如何卸载')
    && followupInstruction.includes('按普通聊天自由回答') && followupInstruction.includes('不要输出任何围栏')
    && stripAttachmentContext(followupInstruction).trim() === ''
    && generalQuestionFollowupInstruction({ documents: [] }) === '', followupInstruction.slice(0, 300))

const map = mapForQuestions({
  keywords: [{ label: '安装', questions: [0, 2] }, { label: '坏', questions: [9] }],
  relations: [{ from: 0, to: 1 }, { from: 0, to: 0 }],
}, ['q-1', 'q-2', 'q-3'])
ok('mapForQuestions converts AI question numbers into stable Host ids and drops invalid links/relations',
  map?.keywords?.length === 1 && map.keywords[0].questions.join(',') === 'q-1,q-3'
    && map.relations.length === 0, map)
const keywordUpdate = questionProtocolOf(fence('pdfdesk-question-update', {
  documentId: 'doc-1', questionId: 'q-2', prompt: '如何重装？', answerMarkdown: '先备份设置。',
  keywords: ['备份', ' 重装 ', '备份', ''], 
}))
ok('question-update protocol accepts unique bounded star-map keywords without changing the stable ids',
  keywordUpdate.kind === 'question-update' && keywordUpdate.keywords?.join(',') === '备份,重装', keywordUpdate)
const refreshedMap = updatedGeneralQuestionMap({
  id: 'doc-1',
  map: {
    keywords: [
      { id: 'kw-a', label: '安装', questions: ['q-1', 'q-2'] },
      { id: 'kw-b', label: '旧标签', questions: ['q-2'] },
      { id: 'kw-c', label: '卸载', questions: ['q-2', 'q-3'] },
    ],
    relations: [{ from: 'kw-a', to: 'kw-c', label: '顺序' }, { from: 'kw-a', to: 'kw-b' }],
  },
}, 'q-2', ['安装', '重装', '恢复'])
ok('a question update refreshes only that question links: drops orphaned keywords/relations and preserves surviving keyword ids',
  refreshedMap !== null && refreshedMap.keywords.find(keyword => keyword.id === 'kw-a').questions.join(',') === 'q-1,q-2'
    && refreshedMap.keywords.find(keyword => keyword.id === 'kw-c').questions.join(',') === 'q-3'
    && !refreshedMap.keywords.some(keyword => keyword.label === '旧标签')
    && refreshedMap.keywords.some(keyword => keyword.label === '重装' && keyword.questions.join(',') === 'q-2')
    && refreshedMap.keywords.some(keyword => keyword.label === '恢复' && keyword.questions.join(',') === 'q-2')
    && refreshedMap.relations.length === 1 && refreshedMap.relations[0].from === 'kw-a' && refreshedMap.relations[0].to === 'kw-c',
  refreshedMap)

const routedCandidates = questionProtocolOf(fence('pdfdesk-candidates', {
  documentTitle: '数据库设计', targetDocumentId: 'new', candidates: [{ prompt: '如何设计索引？' }],
}))
ok('candidate protocol carries a new-topic target and keeps a valid existing documentId',
  routedCandidates.kind === 'candidates' && routedCandidates.targetDocumentId === 'new'
    && questionProtocolOf(fence('pdfdesk-candidates', {
      documentTitle: '安装与卸载', targetDocumentId: 'doc-abc-123', candidates: [{ prompt: '如何重装？' }],
    })).targetDocumentId === 'doc-abc-123', routedCandidates)
ok('an invalid target id is ignored instead of steering the save to an arbitrary document',
  questionProtocolOf(fence('pdfdesk-candidates', {
    documentTitle: 'x', targetDocumentId: '../outside', candidates: [{ prompt: '题' }],
  })).targetDocumentId === undefined
    && questionProtocolOf(fence('pdfdesk-question-document', {
      title: 'x', targetDocumentId: '../outside', questions: [{ prompt: '题', answerMarkdown: '答' }],
    })).targetDocumentId === undefined)
const routedDocument = questionProtocolOf(fence('pdfdesk-question-document', {
  targetDocumentId: 'doc-abc-123', title: '安装与卸载',
  questions: [{ prompt: '如何重装？', answerMarkdown: '先备份，再重装。' }],
}))
ok('document protocol echoes the chosen target documentId next to its Markdown answers',
  routedDocument.kind === 'document' && routedDocument.targetDocumentId === 'doc-abc-123'
    && routedDocument.questions[0].answerMarkdown === '先备份，再重装。', routedDocument)

const docsForRoute = [{ id: 'doc-abc-123', title: '安装与卸载', questions: [{ prompt: '如何安装？' }] }]
const routedCandidateInstruction = generalQuestionCandidateInstruction({ documents: docsForRoute })
ok('candidate instruction lists existing document ids and asks the model to choose one or new',
  routedCandidateInstruction.includes('documentId=doc-abc-123') && routedCandidateInstruction.includes('targetDocumentId')
    && routedCandidateInstruction.includes('填 "new"') && routedCandidateInstruction.includes('不要编造 documentId')
    && stripAttachmentContext(routedCandidateInstruction).trim() === '')
const routedExistingInstruction = generalQuestionDocumentInstruction({
  title: '安装与卸载', prompts: ['如何重装？'], existingTitle: '安装与卸载', targetDocumentId: 'doc-abc-123',
})
ok('document instruction for merge names the exact existing id and requires the model to echo it',
  routedExistingInstruction.includes('并入现有问题 HTML 文档《安装与卸载》')
    && routedExistingInstruction.includes('必须原样回传为 "doc-abc-123"'), routedExistingInstruction.slice(0, 500))
const routedNewInstruction = generalQuestionDocumentInstruction({
  title: '数据库设计', prompts: ['如何设计索引？'], existingTitle: '安装与卸载', targetDocumentId: 'new',
})
ok('document instruction for a second document asks for a new document and echoes new',
  routedNewInstruction.includes('创建一份新的问题 HTML 文档') && routedNewInstruction.includes('必须原样回传为 "new"')
    && !routedNewInstruction.includes('必须原样回传为 "doc-'), routedNewInstruction.slice(0, 500))

const manualSingleInstruction = generalQuestionCandidateInstruction({
  documents: [], scope: 'single', selected: { question: '怎样备份设置？', answer: '打开导入导出面板，选择导出设置。' },
})
ok('manual single instruction scopes candidates to the selected Q&A pair inside hidden markers',
  manualSingleInstruction.includes('手动点「整理此条」') && manualSingleInstruction.includes('选中的用户问题')
    && manualSingleInstruction.includes('怎样备份设置？') && manualSingleInstruction.includes('打开导入导出面板')
    && manualSingleInstruction.includes('不要从其它聊天内容找题')
    && stripAttachmentContext(manualSingleInstruction).trim() === '')
const manualAllInstruction = generalQuestionCandidateInstruction({
  documents: [], scope: 'all', transcript: '用户：\n怎样恢复备份？\n\n助手：\n导入刚才的备份文件。',
})
ok('manual all instruction scopes candidates to the transcript gathered since the last organization',
  manualAllInstruction.includes('手动点「整理整段」') && manualAllInstruction.includes('上次整理之后新增的普通对话')
    && manualAllInstruction.includes('怎样恢复备份？') && manualAllInstruction.includes('导入刚才的备份文件')
    && stripAttachmentContext(manualAllInstruction).trim() === '')

const transcript = generalQuestionManualTranscript([
  { role: 'user', text: '已经收录的旧问题' },
  { role: 'assistant', text: fence('pdfdesk-question-document', { title: '旧文档', questions: [{ prompt: '旧题', answerMarkdown: '旧答' }] }) },
  { role: 'user', text: '新增的问题一' },
  { role: 'assistant', text: '新增的回答一' },
  { role: 'user', text: '〔整理问题 HTML〕整段\n把上次整理后新增的对话整理成问题 HTML。' },
  { role: 'assistant', text: fence('pdfdesk-candidates', { candidates: [{ prompt: '新增的问题一' }] }) },
  { role: 'user', text: '〔问题 HTML 反馈〕旧文档 · 问题 1\n请补充细节' },
  { role: 'assistant', text: '新增的回答二' },
])
ok('manual transcript starts after the last document response and skips protocol, organize and feedback rows',
  transcript.includes('新增的问题一') && transcript.includes('新增的回答一') && transcript.includes('新增的回答二')
    && !transcript.includes('已经收录的旧问题') && !transcript.includes('旧答') && !transcript.includes('pdfdesk-')
    && !transcript.includes('整理问题 HTML') && !transcript.includes('请补充细节'), transcript)

const targetState = {
  mode: 'question-html', modeChosen: true, documents: [],
}
let targetSeq = 0
const targetFetch = async (url, init = {}) => {
  const parsed = new URL(String(url), 'http://fixture.local/')
  const response = payload => ({ ok: true, status: 200, json: async () => payload })
  if (parsed.pathname !== '/pdfdesk/general/documents') throw new Error(`unexpected ${parsed.pathname}`)
  if ((init.method ?? 'GET') === 'GET') {
    const documentId = parsed.searchParams.get('document') ?? ''
    if (documentId === '') {
      return response({
        ok: true, mode: targetState.mode, modeChosen: targetState.modeChosen,
        documents: targetState.documents.map(document => ({ id: document.id, title: document.title, questions: [] })),
      })
    }
    const document = targetState.documents.find(item => item.id === documentId)
    if (document === undefined) return { ok: false, status: 404, json: async () => ({ ok: false, error: { message: '文档不存在' } }) }
    return response({ ok: true, document })
  }
  const body = JSON.parse(init.body)
  if (body.action === 'create') {
    const now = Date.now()
    const document = {
      id: `doc-target-${++targetSeq}`, title: body.title, createdAt: now, updatedAt: now,
      questions: (body.questions ?? []).map(question => ({
        id: `q-target-${++targetSeq}`, prompt: question.prompt, answerHtml: `<p>${question.answerMarkdown}</p>`, createdAt: now, updatedAt: now,
      })),
    }
    targetState.documents.push(document)
    return response({ ok: true, document })
  }
  const document = targetState.documents.find(item => item.id === body.documentId)
  if (document === undefined) return { ok: false, status: 404, json: async () => ({ ok: false, error: { message: '文档不存在' } }) }
  if (body.action === 'add-question') {
    const now = Date.now()
    document.questions.push({
      id: `q-target-${++targetSeq}`, prompt: body.prompt, answerHtml: `<p>${body.answerMarkdown}</p>`, createdAt: now, updatedAt: now,
    })
    document.updatedAt = now
  } else if (body.action === 'set-map') {
    document.map = body.map
  }
  return response({ ok: true, document })
}
const realFetch = globalThis.fetch
globalThis.fetch = targetFetch
try {
  const first = await saveGeneralQuestionDocument('s-target', {
    title: 'Python 入门', targetDocumentId: 'new',
    questions: [{ prompt: '如何安装 Python？', answerMarkdown: '从官网下载。' }],
  }, '')
  const second = await saveGeneralQuestionDocument('s-target', {
    title: '数据库设计', targetDocumentId: 'new',
    questions: [{ prompt: '如何设计索引？', answerMarkdown: '先看查询模式。' }],
  }, '')
  const secondReplay = await saveGeneralQuestionDocument('s-target', {
    title: '数据库设计', targetDocumentId: 'new',
    questions: [{ prompt: '如何设计索引？', answerMarkdown: '先看查询模式。' }],
  }, '')
  ok('target new creates a second document for a different topic, and replay of that response reuses it',
    first.created === true && second.created === true && first.document.id !== second.document.id
      && secondReplay.reused === true && secondReplay.document.id === second.document.id
      && targetState.documents.length === 2, { first: first.document.id, second: second.document.id, replay: secondReplay.document.id })
  const merged = await saveGeneralQuestionDocument('s-target', {
    title: '忽略这个建议标题', targetDocumentId: first.document.id,
    questions: [{ prompt: '如何卸载 Python？', answerMarkdown: '从系统设置中卸载。' }],
  }, second.document.id)
  const firstAfter = targetState.documents.find(document => document.id === first.document.id)
  const secondAfter = targetState.documents.find(document => document.id === second.document.id)
  ok('an existing target id adds the new question only to that document, even when another document is preferred',
    merged.created === false && merged.document.id === first.document.id
      && firstAfter.questions.map(question => question.prompt).join('|') === '如何安装 Python？|如何卸载 Python？'
      && secondAfter.questions.map(question => question.prompt).join('|') === '如何设计索引？', merged.document)
  const mergedReplay = await saveGeneralQuestionDocument('s-target', {
    title: '忽略这个建议标题', targetDocumentId: first.document.id,
    questions: [{ prompt: '如何卸载 Python？', answerMarkdown: '从系统设置中卸载。' }],
  }, second.document.id)
  ok('replaying an existing-target response is idempotent and adds no duplicate question',
    mergedReplay.reused === true && firstAfter.questions.length === 2 && secondAfter.questions.length === 1, mergedReplay)
  let missingRejected = false
  try {
    await saveGeneralQuestionDocument('s-target', {
      title: '不存在', targetDocumentId: 'doc-missing',
      questions: [{ prompt: '孤立问题', answerMarkdown: '不应写入。' }],
    }, '')
  } catch (error) {
    missingRejected = String(error?.message).includes('目标文档不存在')
  }
  ok('an unknown existing target is rejected without creating or mutating any document',
    missingRejected && targetState.documents.length === 2
      && targetState.documents.every(document => !document.questions.some(question => question.prompt === '孤立问题')))
  let ambiguousRejected = false
  try {
    await saveGeneralQuestionDocument('s-target', {
      title: '模型漏回目标', questions: [{ prompt: '不属于任何现有文档的问题', answerMarkdown: '不应写入。' }],
    }, first.document.id)
  } catch (error) {
    ambiguousRejected = String(error?.message).includes('缺少目标文档')
  }
  ok('with multiple documents an omitted model target is rejected instead of silently merging into the preferred document',
    ambiguousRejected && targetState.documents.length === 2
      && targetState.documents.every(document => !document.questions.some(question => question.prompt === '不属于任何现有文档的问题')))
} finally {
  globalThis.fetch = realFetch
}

const pane = readFileSync(new URL('../src/client/features/general/pane.js', import.meta.url), 'utf8')
const documentsSource = readFileSync(new URL('../src/client/features/general/documents.js', import.meta.url), 'utf8')
ok('UI wiring includes mode controls, candidate edit/checkbox actions, gentle failure choices and artifact button',
  pane.includes('generalQuestionModeOrdinary') && pane.includes('generalQuestionModeHtml')
    && pane.includes('md-gen-qc-submit') && pane.includes('type: \'checkbox\'') && pane.includes('setEdits')
    && pane.includes('generalQuestionRevise') && pane.includes('generalQuestionToOrdinary')
    && pane.includes('GeneralQuestionArtifact') && pane.includes('generalQuestionOpenDocument')
    && pane.includes('setPendingFirst({ text, busy: false })')
    && pane.includes('if (state.modeChosen !== true)') && pane.includes('chooseFirstMode'))
ok('G5 document tabs wire open/rename/remove-document and remove-question without touching chat or library',
  pane.includes('GeneralDocumentView') && pane.includes('md-gen-doctabs') && pane.includes('md-gen-doc-frame')
    && pane.includes('renameOpenQuestionDocument') && pane.includes('removeOpenQuestionDocument')
    && pane.includes('removeOpenQuestion') && pane.includes('generalDocumentRemoveConfirm')
    && pane.includes('props.onOpen(state.documentId)'))
ok('G5 per-question actions arrive from the document iframe and reuse in-place update persistence',
  pane.includes("data.type === 'pdfdesk:general-question-action'") && pane.includes('handleQuestionActionFromHtml')
    && pane.includes('pdfdesk:general-question-action-result') && pane.includes("action === 'remove'")
    && pane.includes('updateOpenQuestion({ action, questionId, prompt, note })')
    && pane.includes('generalQuestionUpdateInstruction') && pane.includes('saveQuestionUpdateResponse')
    && pane.includes('updateGeneralQuestionInDocument'))
ok('G5 document view drops the old question manager and keeps only its header plus the full-height iframe',
  pane.includes('GeneralDocumentView') && pane.includes('className: \'md-gen-doc-frame\'')
    && pane.includes('onRemove: removeOpenQuestionDocument')
    && !pane.includes('md-gen-doc-questions') && !pane.includes('md-gen-doc-question-reanswer'))
const feedbackText = generalQuestionFeedbackVisibleText('安装与卸载', 2, '请写出命令行步骤')
const parsedFeedback = parseGeneralQuestionFeedback(feedbackText)
ok('HTML feedback has a visible quote with document title + question number and a separate editable body',
  parsedFeedback !== null && parsedFeedback.documentTitle === '安装与卸载' && parsedFeedback.questionNumber === 2
    && parsedFeedback.text === '请写出命令行步骤' && parseGeneralQuestionFeedback('普通用户消息') === null)
ok('the embedded iframe feedback listener validates same-origin protocol messages and sends a quoted update prompt',
  pane.includes("data.type === 'pdfdesk:general-question-feedback'") && pane.includes('event.origin !== window.location.origin')
    && pane.includes('sendQuestionFeedbackFromHtml') && pane.includes('md-gen-feedback-quote'))
ok('G5-4D ordinary mode exposes manual single-answer and whole-conversation organize controls with their exact scopes',
  pane.includes("sendManualOrganize('single'") && pane.includes("sendManualOrganize('all')")
    && pane.includes('md-gen-manual-single-btn') && pane.includes('md-gen-manual-all-btn')
    && pane.includes('generalQuestionManualTranscript') && pane.includes("scope === 'single' ? { scope: 'single', selected } : { scope: 'all', transcript }")
    && pane.includes('generalQuestionManualSingleVisible'))
ok('G5-4D candidate bubble offers new second document, merge into existing, or cancel for a different-topic answer',
  pane.includes('md-gen-qc-topic') && pane.includes('md-gen-qc-new') && pane.includes('md-gen-qc-merge')
    && pane.includes("props.onConfirm(prompts, 'new')") && pane.includes('props.onConfirm(prompts, selectedMergeId)')
    && pane.includes('targetFromModel === \'new\'') && pane.includes('md-gen-qc-topic-select')
    && pane.includes('generalQuestionTopicNew') && pane.includes('generalQuestionTopicMerge'))
ok('G5-4D confirmation and persistence carry the chosen target through the hidden instruction and document protocol',
  pane.includes('confirmQuestionCandidates(message.key, prompts, targetDocumentId)')
    && pane.includes('targetDocumentId: chosenTarget') && pane.includes('protocol.targetDocumentId')
    && pane.includes('generalQuestionDocumentInstruction({') && pane.includes('existingTitle: targetDocument?.title'))
ok('G5 star-map keywords are requested on update and persisted through set-map only when the document has a map',
  pane.includes('setGeneralQuestionDocumentMap(sessionId, document.id, map)')
    && pane.includes('updatedGeneralQuestionMap(document, protocol.questionId, protocol.keywords)')
    && pane.includes('updateMap: document.map !== undefined')
    && documentsSource.includes('async function setGeneralQuestionDocumentMap'))
ok('ordinary follow-up routing is added only when documents exist, so edits write back while ordinary text stays protocol-free',
  pane.includes('generalQuestionFollowupInstruction') && pane.includes('} else if (questionStateRef.current.documents.length > 0) {')
    && pane.includes('if (followup !== \'\') contextParts.push(followup)'))
ok('all new generalQuestion locale keys exist in both languages with matching placeholders',
  Object.keys(zh).filter(key => key.startsWith('generalQuestion') || key.startsWith('generalDocument')).every(key =>
    typeof en[key] === 'string'
      && (zh[key].match(/\{\w+\}/g) ?? []).sort().join(',') === (en[key].match(/\{\w+\}/g) ?? []).sort().join(',')))

if (failures > 0) { console.log(`GENERAL QUESTIONS FAILED (${failures}/${checks})`); process.exit(1) }
console.log(`general questions ok (${checks} checks)`)
