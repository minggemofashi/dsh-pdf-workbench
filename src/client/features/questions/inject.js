/**
 * Question injection: the old text announcement (kept for its seed text) and
 * the explicit 「加入聊天」 attachment. A mark only reaches the composer when the
 * reader asks for it; drawing alone writes nothing. With no pane listening the
 * attachment is written straight into the chapter's draft store: no session is
 * created, opened, switched or sent.
 * @module dsh-pdf-workbench/client/features/questions/inject
 */

import { readOutputMode, readStylePrompt } from '../settings/prefs.js'
import { attachmentDraftKey, readDrafts, writeDrafts } from '../chat/draft-store.js'
import { addAttachment, attachmentsOf } from '../chat/attachment-model.js'
import { QA_SLOT, questionAttachmentOf } from '../chat/questions-inbox.js'
import { request } from '../../shared/api.js'
import { QUESTION_INJECT_EVENT } from '../../shared/events.js'
import { format } from '../../shared/locale.js'
import { QUESTION_INJECT_KEY } from '../../shared/storage-keys.js'

    /**
     * The chapter's display label (`book title · code title`), read from the
     * same bootstrap the workbench already loads. Without it the model only sees
     * a page number and goes looking through the library; the fetch is best
     * effort and never blocks the announcement.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @returns {Promise<string>} the label, or ''.
     */
    async function chapterLabel(bookId, code) {
      try {
        const boot = await request('GET', 'bootstrap')
        const books = Array.isArray(boot === null || boot === undefined ? undefined : boot.books) ? boot.books : []
        const book = books.find(item => item !== null && typeof item === 'object' && String(item.id) === String(bookId))
        const chapters = book !== null && book !== undefined && Array.isArray(book.chapters) ? book.chapters : []
        const chapter = chapters.find(item => item !== null && typeof item === 'object'
          && String(item.code).toLowerCase() === String(code).toLowerCase())
        const title = book === null || book === undefined ? '' : String(book.title ?? '').trim()
        const chapterTitle = chapter === null || chapter === undefined ? '' : String(chapter.title ?? '').trim()
        const head = title === '' ? String(bookId) : title
        const tail = chapterTitle === '' ? String(code) : `${String(code)} ${chapterTitle}`
        return `${head} · ${tail}`
      } catch {
        return ''
      }
    }

    /**
     * Whether a created question should be announced to the open conversation.
     * Missing preference means on: the setting is the opt-out.
     * @returns {boolean} the preference.
     */
    function questionInjectEnabled() {
      try {
        return window.localStorage.getItem(QUESTION_INJECT_KEY) !== '0'
      } catch {
        return true
      }
    }

    /** Questions already announced, so one mark is never injected twice. */
    const injectedQuestions = new Set()

    /**
     * Announce `看到疑问：<name>（第 N 页）` to the chat pane.
     *
     * The page is what lets the model find the mark: a mark is a position on the
     * PDF, not a line of text in the chapter, so the block also names the
     * chapter label, the normalised box and the `pdf_page` instruction. The
     * announcement is one window event (`QUESTION_INJECT_EVENT`): a chat pane
     * takes it only when it is already on this chapter and on the 答疑 slot, and
     * says so by setting `handled` in the event detail. No pane listening means
     * the mark is not announced at all — it is never written into a composer the
     * reader did not open, and no session is created, opened or sent.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ id: string, name: string, page?: number, rect?: { x: number, y: number, w: number, h: number }, image?: string }} question - the created mark.
     * @returns {Promise<boolean>} whether a chat pane took the text.
     */
    async function injectQuestionLine(bookId, code, question) {
      if (!questionInjectEnabled()) return false
      const key = `${bookId}|${code}|${question.id}`
      if (injectedQuestions.has(key)) return false
      injectedQuestions.add(key)
      const page = Math.round(Number(question.page))
      const where = Number.isFinite(page) && page > 0 ? `（第 ${page} 页）` : ''
      const rect = question === null || question === undefined ? null : question.rect
      const box = rect !== null && rect !== undefined
        && [rect.x, rect.y, rect.w, rect.h].every(value => Number.isFinite(Number(value)))
        ? [rect.x, rect.y, rect.w, rect.h].map(value => Math.round(Number(value) * 1000) / 1000).join(', ')
        : ''
      const lines = [`看到疑问：${question.name}${where}`]
      const label = await chapterLabel(bookId, code)
      if (label !== '') lines.push(`〔本章〕${label}`)
      if (where !== '') {
        // The model was grepping the whole workspace because the announcement
        // never said the mark is a position on the chapter's own PDF.
        lines.push(`这是本章 PDF 的物理第 ${page} 页上的框选区域，不要在工作区里搜索这本书、这一页或这段文字。`)
      }
      if (box !== '') lines.push(`框选区域（页宽/页高的归一化坐标 x, y, w, h）：${box}`)
      if (where !== '') {
        lines.push(`先调 pdf_page 看第 ${page} 页（不传页码就是读者此刻那一页）；要找原话再用 pdf_text / pdf_find。`)
      }
      if (typeof question.image === 'string' && question.image !== '') {
        lines.push(`框选区域图片：${question.image}\n用 read_image 打开这张图片，看清框里的内容。`)
      }
      if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return false
      const detail = { bookId, code, text: lines.join('\n'), handled: false }
      window.dispatchEvent(new CustomEvent(QUESTION_INJECT_EVENT, { detail }))
      return detail.handled === true
    }

    /**
     * Render the mark's crop when the Host can, for the chip's human-only
     * detail. A failed crop is not a failed add: page and address still go along.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ id?: string, page?: number, rect?: object }} question - the mark.
     * @returns {Promise<string>} the crop's absolute path, or ''.
     */
    async function questionCropPath(bookId, code, question) {
      try {
        const payload = await request('POST', 'question-crop', {
          book: bookId,
          code,
          id: question.id,
          page: question.page,
          rect: question.rect,
        })
        return payload !== null && payload !== undefined && typeof payload.path === 'string' ? payload.path.trim() : ''
      } catch {
        // A missing picture still leaves the page and address for the model.
        return ''
      }
    }

    /**
     * The explicit 「加入聊天」 action: attach one mark to the chapter's
     * unsent 答疑 draft as a removable chip.
     *
     * The chip is metadata, not composer text: the pane renders its label and
     * sends only the page + P4 address. The crop path is `preview`, kept for the
     * human-opening detail and never serialized into the prompt. The event is
     * the existing `QUESTION_INJECT_EVENT`, with `mode: 'attachment'`; a pane
     * already open on this chapter takes it, otherwise the chapter's draft store
     * is written directly so a closed chat gets the chip next time it opens.
     * Nothing is sent, no session is created and no chat is opened. Re-adding
     * the same mark is a no-op.
     * @param {string} bookId - book id.
     * @param {string} code - chapter code.
     * @param {{ id?: string, name?: string, page?: number, rect?: object }} question - the mark.
     * @param {string} [address] - the page's P4 address, or ''.
     * @returns {Promise<boolean>} whether the chip is now on the draft.
     */
    async function addQuestionToChat(bookId, code, question, address) {
      const book = typeof bookId === 'string' ? bookId : ''
      const chapter = typeof code === 'string' ? code : ''
      if (book === '' || chapter === '' || question === null || typeof question !== 'object') return false
      const id = typeof question.id === 'string' ? question.id : ''
      const image = id === '' ? '' : await questionCropPath(book, chapter, question)
      const attachment = questionAttachmentOf(question, address, image)
      if (attachment === null) return false
      const detail = { bookId: book, code: chapter, mode: 'attachment', attachment, handled: false }
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        try {
          window.dispatchEvent(new CustomEvent(QUESTION_INJECT_EVENT, { detail }))
        } catch {
          // A listener's failure must not lose the draft write below.
        }
      }
      if (detail.handled !== true) {
        const drafts = readDrafts(book, chapter)
        const key = attachmentDraftKey(QA_SLOT)
        const current = attachmentsOf(drafts[key])
        const next = addAttachment(current, attachment)
        // The list the pane reports as handled is authoritative there. Here a
        // duplicate is still a successful add: the chip is already present.
        if (next.length !== current.length) writeDrafts(book, chapter, { ...drafts, [key]: next })
      }
      return true
    }

    /**
     * The context line every new conversation starts with: which book, chapter
     * and PDF it belongs to. The reader's page is deliberately **not** injected:
     * a session covers the whole chapter, and a page number would make the model
     * answer about one screenful and go stale as soon as the reader turns a page.
     * The page stays a UI-only value used for jumping. The one exception is a
     * guide session, where the page is the range the note was asked for, not a
     * cursor: `sessionSeedText` states it once (see the `mode === 'guide'` branch).
     * With `paths`, the block
     * also names the library, the chapter's folder and the exact PDF, so the model
     * never has to search for the book.
     * @param {{ title: string }} bookRow - catalog book row.
     * @param {{ code: string, title: string, file: string }} chapter - catalog chapter row.
     * @param {{ pdf: string, page: number, mode: string } | null} position - the open reader when it is this chapter; its PDF name is used, and a guide session also uses its page.
     * @param {{ libraryDir: string, bookDir: string, pdfPath: string, artifactDir: string } | null} [paths] - the chapter's absolute locations.
     * @param {string} [tier] - the Q&A answer tier: `quick`, `close`, `long`, or ''.
     * @param {{ name: string, path: string }[]} [attachments] - the chapter's own files as absolute paths.
     * @param {{ name: string, state: string }[]} [concepts] - the book's ledger entries for this chapter.
     * @param {string} [mode] - session mode (`qa`, `exercise`, ...); Q&A/exercise get the per-block concept-mark rule.
     * @returns {string} the header block.
     */
    /**
     * The "chapter attachments" block of a conversation seed, or ''.
     *
     * Shared by every session type: a general conversation is still chapter-
     * scoped, so a file the reader attached to the chapter must be reachable
     * there too (`read_image` for pictures, `read` for the rest).
     *
     * @param {Array<{ name: string, path: string }>} attachments - files.
     * @returns {string} the block, or '' when there is nothing to list.
     */
    function attachmentsSeed(attachments) {
      if (!Array.isArray(attachments) || attachments.length === 0) return ''
      // The chapter's own files, by address: the model opens them instead of
      // asking where they are. Pictures go through read_image.
      const lines = ['附件（本章已有，直接打开；图片用 read_image，其它文件用 read）：']
      for (const item of attachments.slice(0, 12)) lines.push(`- ${item.name}：${item.path}`)
      return lines.join('\n')
    }

    /**
     * The one line the reader's default-output setting adds to a seed, by mode.
     *
     * This text is written for the model, not for the reader, so it stays
     * Chinese like the rest of the seed. A Q&A session never gets one: its own
     * contract already says "answer in chat only", and a second line would
     * contradict the tier shape rather than reinforce it.
     * @type {Readonly<Record<'chat'|'html'|'both', string>>}
     */
    const OUTPUT_SEED_LINES = Object.freeze({
      chat: '默认输出（读者设置）：只在对话里回答，不写文件、不生成 HTML/PDF 产物；用户明确要产物时，再说明可以切到「习题」会话或用阅读器「生成本章笔记」。上面若写了产物或交付流程，以本档为准：先只在对话里回答，只有用户明确要产出时才产出。',
      html: '默认输出（读者设置）：能交付时优先交付 HTML 产物（只写 Markdown，由阅读器渲染），对话里只留产物名与一句结构。',
      both: '默认输出（读者设置）：既在对话里讲清，也交付 HTML 产物；对话里不重复产物全文。',
    })

    function sessionSeedText(bookRow, chapter, position, paths, daily, tier, attachments, concepts, mode) {
      const pdf = position === null
        ? (chapter.file === '' ? '' : `${chapter.file}.pdf`)
        : position.pdf
      const parts = [
        `〔PDF阅读〕本章：${bookRow.title}`,
        `${chapter.code} ${chapter.title}`,
      ]
      if (pdf !== '') parts.push(`PDF：${pdf}`)
      const header = parts.join(' · ')
      const lines = [header, readStylePrompt(daily === true ? 'daily' : 'quality')]
      if (mode === 'qa') {
        // Every Q&A session follows the same answer shape: first paragraph is
        // the answer, then 2–4 steps, no headings and no magazine opener. A
        // tier only changes the length, so an untiered Q&A still gets the shape.
        lines.push(format('qaContract'))
        if (typeof tier === 'string' && tier !== '') lines.push(format(`tierSeed.${tier}`))
      } else if (mode === 'exercise') {
        // Exercise sessions are PDF-first: the solution goes straight into the
        // chapter product with the 04 handout layout, not into the chat first.
        lines.push(format('exerciseContract'))
      } else if (mode === 'guide') {
        // A guide is its own deliverable (map + motivation, PDF by default);
        // the Q&A house style and its tiers do not apply to it.
        lines.push(format('guideContract'))
        // A guide is written for the place the reader opened it, so its page is
        // a creation-time range, not the live cursor the block comment rules out
        // for Q&A. It is stated once here and never refreshed.
        const page = position === null || position === undefined ? NaN : Math.round(Number(position.page))
        if (Number.isFinite(page) && page > 0) {
          lines.push(`读者此刻在第 ${page} 页（PDF 物理页；这是本次会话创建时的位置）：按它定位读者所在的一节，不要反问读者在哪一页。`)
        }
      }
      // The reader's default output is a session-type fact, so it is stated once
      // here and read nowhere else. It comes **after** the contracts on purpose:
      // `exerciseContract` and `guideContract` hard-code an `article_pdf`
      // delivery, and a later line is what actually overrides them for a reader
      // who chose chat.
      if (mode !== 'qa') lines.push(OUTPUT_SEED_LINES[readOutputMode()])
      const hasPaths = paths !== null && paths !== undefined
      if (hasPaths) {
        lines.push('路径（已给出，不要搜索或列举目录）：')
        if (paths.libraryDir !== '') lines.push(`书库：${paths.libraryDir}`)
        if (paths.bookDir !== '') lines.push(`书目录：${paths.bookDir}`)
        if (paths.pdfPath !== '') lines.push(`本章 PDF：${paths.pdfPath}`)
        if (paths.artifactDir !== '') lines.push(`产物目录：${paths.artifactDir}`)
      }
      if (hasPaths && typeof paths.pdfPath === 'string' && paths.pdfPath !== '') {
        // The model used to open the PDF with its general tools and read it two
        // pages at a time — one round trip per pair. `pdf_page` replaces that.
        lines.push('看书：不要用 read / pwsh / Python 打开这个 PDF 逐页读；读者说「这页/当前页」或要看某一页时调 pdf_page（高清一次最多 4 页，不传页码就是读者此刻那一页），查原话、定理名或“某词在哪页”调 pdf_find / pdf_text（文字层；扫描件没有文字层时会提示改用 pdf_page）。不知道内容在哪几页时，先用 pdf_page 的 detail:"scan" 低清扫一遍（一次最多 8 页）定位，再对目标页取高清；不要为了找一处把整章渲成高清图。要看「本章有几节、每节从第几页起、本章做过导读没有」，先调 chapter_index（数的是已缓存的文本，不取页）；`pdf_text` 传 mode:"skeleton" 只回页首行与定理/定义编号，定位时用它省 token。')
      }
      if (Array.isArray(attachments) && attachments.length > 0) {
        lines.push(attachmentsSeed(attachments))
      }
      if (Array.isArray(concepts) && concepts.length > 0) {
        // The reader's own ledger: what this book already met, what is shaky, what
        // was never introduced. Names only — the model must not echo the list.
        const buckets = { known: [], shaky: [], unknown: [] }
        for (const item of concepts.slice(0, 8)) {
          const bucket = buckets[item.state] === undefined ? buckets.shaky : buckets[item.state]
          bucket.push(item.name)
        }
        const summary = []
        if (buckets.known.length > 0) summary.push(`已会：${buckets.known.join('、')}`)
        if (buckets.shaky.length > 0) summary.push(`看过但虚：${buckets.shaky.join('、')}`)
        if (buckets.unknown.length > 0) summary.push(`没学过：${buckets.unknown.join('、')}`)
        lines.push(`〔本章概念画像，只用来决定讲到多深，不要在回答里复述〕${summary.join('；')}`)
        lines.push('画像是读者在这本书里的真实状态：标「没学过」的当第一次讲；「虚」的要用一个具体动作重新落锚。')
      }
      // One concept per explanation block lets the answer action row offer a
      // per-concept 「懂了吗」pair instead of one verdict for the whole answer.
      if (mode === 'qa' || mode === 'exercise') {
        lines.push('分块：每讲完一个解释块，先用 concept_mark 标出这一块真正讲到的 1 个核心概念（用书里的原词），再写下一块；最后一块也要标；不要在回答里复述名单。')
      } else if (Array.isArray(concepts) && concepts.length > 0) {
        lines.push('回答结束前用 concept_mark 记下这次真正讲到的 1–3 个概念。')
      }
      return lines.join('\n')
    }

export {
  addQuestionToChat,
  attachmentsSeed,
  questionInjectEnabled,
  injectedQuestions,
  injectQuestionLine,
  sessionSeedText,
}
