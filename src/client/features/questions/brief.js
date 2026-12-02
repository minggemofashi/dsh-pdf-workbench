/**
 * The question brief the workbench hands to a session: the chapter's questions
 * as prompt text, and the switch that turns on auto-injection.
 * @module dsh-pdf-workbench/client/features/questions/brief
 */

import { loadChapterQuestions } from './questions.js'
import { request } from '../../shared/api.js'
import { QUESTION_INJECT_KEY } from '../../shared/storage-keys.js'

    /**
     * Remember the injection preference.
     * @param {boolean} on - the choice.
     * @returns {void}
     */
    function writeQuestionInject(on) {
      try {
        window.localStorage.setItem(QUESTION_INJECT_KEY, on ? '1' : '0')
      } catch {
        // storage unavailable
      }
    }

    /**
     * One block that tells a new conversation which question marks already exist
     * in the chapter. A mark stores a page and a rectangle; the picture is what
     * lets the model see the framed region even on a scanned page.
     * @param {object[]} questions - the chapter's marks.
     * @returns {string} the block, or '' when the chapter has no marks.
     */
    function questionsSeedText(questions) {
      const rows = (Array.isArray(questions) ? questions : [])
        .map(question => {
          const name = question !== null && question !== undefined ? question.name : ''
          return {
            name: String(name ?? '').trim(),
            page: Math.max(0, Math.round(Number(question !== null && question !== undefined ? question.page : 0) || 0)),
            image: typeof (question === null || question === undefined ? undefined : question.image) === 'string'
              ? question.image.trim()
              : '',
          }
        })
        .filter(row => row.name !== '' && row.page > 0)
      if (rows.length === 0) return ''
      const list = rows.map(row => `- ${row.name}（第 ${row.page} 页）${row.image === '' ? '' : `\n  图片：${row.image}`}`).join('\n')
      return `本章疑问标记（用户标在 PDF 上的位置，不是正文；用户说「看到疑问…」时指这些）：\n${list}`
    }

    /**
     * The chapter's question marks as seed text. Missing or unreadable marks
     * simply add nothing: the session must still open. The Host renders one
     * crop per mark (and reuses cached ones), so existing marks get pictures too.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<string>} the block, or ''.
     */
    async function chapterQuestionsBrief(bookId, code) {
      try {
        const payload = await loadChapterQuestions(bookId, code)
        const images = new Map()
        try {
          const crops = await request('POST', 'question-crops', { book: bookId, code })
          for (const item of Array.isArray(crops === null || crops === undefined ? undefined : crops.items) ? crops.items : []) {
            if (typeof item.id === 'string' && typeof item.path === 'string') images.set(item.id, item.path)
          }
        } catch {
          // No pictures is still better than failing the session seed.
        }
        return questionsSeedText(payload.questions.map(question => (
          images.has(question.id) ? { ...question, image: images.get(question.id) } : question
        )))
      } catch {
        return ''
      }
    }

export {
  questionsSeedText,
  chapterQuestionsBrief,
  writeQuestionInject,
}
