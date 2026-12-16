/**
 * `note_cards_put`: the only structured-card tool a live note-generation
 * branch may call. The Host owns validation and the task-local draft; the
 * model sends a small batch and gets back only accepted/rejected counts and
 * the next missing addresses, so it never needs to carry every card in a
 * single final JSONL answer.
 *
 * @module dsh-pdf-workbench/note-card-tool
 */

/** The registered tool name (also used in the branch allow-list). */
export const NOTE_CARD_TOOL_NAME = 'note_cards_put'

/** Most cards one call accepts; batches stay small enough to review and retry. */
export const NOTE_CARD_BATCH_MAX = 8

/**
 * Build the DSH tool definition from pure dependency callbacks.
 * @param {{ submit: (sessionId: string, args: unknown) => Promise<object> | object, applies: (sessionId: string) => boolean }} deps - task adapter.
 * @returns {object} the tool definition.
 */
export function createNoteCardTool(deps) {
  /**
   * @param {unknown} args - the model's tool arguments.
   * @param {{ agent?: { id: string } }} exec - the calling agent context.
   * @returns {Promise<object>} the compact Host verdict.
   */
  async function execute(args, exec) {
    const sessionId = exec !== null && exec !== undefined && exec.agent !== undefined
      ? exec.agent.id : ''
    return await deps.submit(sessionId, args)
  }

  return {
    name: NOTE_CARD_TOOL_NAME,
    description: '把已经整理好的笔记卡片分批提交到本次生成的工作台。一次 1–8 张，每张为 {"address":"…","blocks":[…]}; Host 立即校验并保留通过的卡片，告诉你被退回的具体原因以及还剩哪些地址。已收下的不要重交；只修正被退回的卡片。全部要写的卡片提交完就结束，不要在最终正文再输出整批 JSONL。只在当前笔记生成任务里可用。',
    parameters: {
      type: 'object',
      properties: {
        cards: {
          type: 'array',
          minItems: 1,
          maxItems: NOTE_CARD_BATCH_MAX,
          items: {
            type: 'object',
            properties: {
              address: { type: 'string', description: '本次生成地址索引里的地址，逐字复制。' },
              blocks: {
                type: 'array',
                minItems: 1,
                items: {
                  type: 'object',
                  properties: {
                    type: { type: 'string', enum: ['guide-card', 'guide-gap'] },
                    fields: { type: 'object', additionalProperties: true },
                    text: { type: 'string' },
                  },
                  required: ['type'],
                  additionalProperties: true,
                },
              },
            },
            required: ['address', 'blocks'],
            additionalProperties: false,
          },
        },
      },
      required: ['cards'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          error: { type: 'string' },
          accepted: { type: 'number' },
          updated: { type: 'number' },
          draftCount: { type: 'number' },
          total: { type: 'number' },
          remainingCount: { type: 'number' },
          remainingSample: { type: 'array', items: { type: 'string' } },
          rejected: { type: 'array', items: { type: 'object', additionalProperties: true } },
          message: { type: 'string' },
        },
        required: ['ok', 'accepted', 'rejected', 'draftCount', 'total'],
        additionalProperties: false,
      },
      render: (args, value) => [{
        type: 'text',
        text: JSON.stringify(value),
      }],
    },
    execute,
    applies: deps.applies,
  }
}
