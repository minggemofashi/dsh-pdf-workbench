/**
 * `concept_mark`: the model records the concepts an answer actually covered.
 *
 * The ledger says what the reader already met, so the next answer can start at
 * their level. Asking the model to write the ledger through a tool costs no
 * extra model call, keeps the write path honest (only what it says it explained),
 * and gives the reader a record they can correct with the 「看不懂」 button.
 *
 * @module dsh-pdf-workbench/concept-tool
 */
import { markConcepts, MAX_MARK, MAX_MARK_NAMES, unmarkConcepts } from './stores/concepts.js'
import { createChapterLocator } from './page-tool.js'

/** The registered tool name. */
export const CONCEPT_TOOL_NAME = 'concept_mark'

/** How each state reads in the tool result. */
const STATE_LABEL = { known: '会', shaky: '虚', unknown: '没学过' }

/**
 * Build the tool from the services the plugin already owns.
 * @param {{ libraries: { active: () => Promise<object> }, config?: object, pending?: object,
 *   titleOf?: Function, chapters?: ReturnType<typeof createChapterLocator> }} deps - injected services.
 * @returns {object} a ToolDefinition plus an `applies` predicate for registration.
 */
export function createConceptTool(deps) {
  // This tool only needs `chapters`/`libraries`; `createChapterLocator` also
  // wants the pending and title stores, which the Host always passes.
  const chapters = deps.chapters ?? createChapterLocator(/** @type {Parameters<typeof createChapterLocator>[0]} */ (deps))
  const libraries = deps.libraries

  /**
   * Record the concepts one answer covered.
   * @param {unknown} args - the model's arguments.
   * @param {{ agent?: { id: string } }} exec - the calling context.
   * @returns {Promise<object>} the result value rendered by `output.render`.
   */
  async function execute(args, exec) {
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined ? exec.agent.id : ''
    const chapter = await chapters.chapterCached(sessionId)
    if (chapter === null) {
      return { ok: false, message: '这段会话不属于某一章，没有可记的概念。', marked: [], forgotten: [] }
    }
    const record = /** @type {Record<string, unknown>} */ (args !== null && typeof args === 'object' ? args : {})
    const list = Array.isArray(record.concepts) ? record.concepts : []
    const forget = Array.isArray(record.forget) ? record.forget.filter(name => typeof name === 'string') : []
    if (list.length === 0 && forget.length === 0) {
      return { ok: false, message: '没有给概念（要撤销就给 forget）。', marked: [], forgotten: [] }
    }
    try {
      const library = await libraries.active()
      const removed = forget.length === 0
        ? []
        : (await unmarkConcepts(library.libraryDir, chapter.book, forget)).removed
      // A correction call may carry both: drop the wrong name and mark the right one.
      const saved = list.length === 0
        ? { marked: [] }
        : await markConcepts(library.libraryDir, chapter.book, chapter.code, list, {
          sessionId,
          kind: 'answer',
        })
      return {
        ok: true,
        message: '',
        book: chapter.book,
        code: chapter.code,
        marked: saved.marked,
        forgotten: removed,
      }
    } catch (error) {
      return {
        ok: false,
        message: String(error !== null && error !== undefined && error.message ? error.message : error),
        marked: [],
        forgotten: [],
      }
    }
  }

  return {
    name: CONCEPT_TOOL_NAME,
    description: '每讲完一个解释块，把这一块真正讲到的 1 个核心概念记到这本书的画像里（最多 3 个，用书里的原词）。每个解释块调用一次；不要记没讲到的，也不要在回答里复述这个名单。用户说某条标错了或不算，就只传 forget 把那个名字撤掉。',
    parameters: {
      type: 'object',
      properties: {
        concepts: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_MARK,
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: '概念名，用书里的写法（例如「一致收敛」），不要加解释。' },
              state: {
                type: 'string',
                enum: ['shaky', 'unknown'],
                description: '一般省略：这次讲过但读者还没表态就用 shaky；你判断读者完全没接触过用 unknown。',
              },
            },
            required: ['name'],
            additionalProperties: false,
          },
          description: '最多 3 个，只要这次回答真正讲到的。',
        },
        forget: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_MARK_NAMES,
          items: { type: 'string' },
          description: '要撤销的概念名（用户说「这条标错了 / 不算」时用）：只删不增，写当初记下的那个名字即可；和 concepts 一起给就是「删错的、记对的」。',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          message: { type: 'string' },
          book: { type: 'string' },
          code: { type: 'string' },
          marked: {
            type: 'array',
            items: {
              type: 'object',
              properties: { name: { type: 'string' }, state: { type: 'string' } },
              required: ['name', 'state'],
              additionalProperties: false,
            },
          },
          forgotten: { type: 'array', items: { type: 'string' } },
        },
        required: ['ok', 'message', 'marked', 'forgotten'],
        additionalProperties: false,
      },
      render: (args, value) => {
        const marked = Array.isArray(value.marked) ? value.marked : []
        const forgotten = Array.isArray(value.forgotten) ? value.forgotten : []
        if (value.ok !== true) return [{ type: 'text', text: `没有记下概念：${value.message}` }]
        const parts = []
        if (marked.length > 0) {
          parts.push(`已记下：${marked.map(item => `${item.name}（${STATE_LABEL[item.state] ?? item.state}）`).join('、')}`)
        }
        if (forgotten.length > 0) parts.push(`已撤销：${forgotten.join('、')}`)
        return [{ type: 'text', text: parts.length === 0 ? '没有变化。' : parts.join('；') }]
      },
    },
    execute,
    /**
     * Whether this tool should be visible in one session. Reader conversations
     * are the ones with a chapter behind them.
     * @param {string} sessionId - the session.
     * @returns {Promise<boolean>} true for a chapter conversation.
     */
    applies: async sessionId => (await chapters.chapterCached(sessionId)) !== null,
  }
}
