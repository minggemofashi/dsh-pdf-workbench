/**
 * 答疑备考长文: one confirmed qa send becomes two assistant answers.
 *
 * The reader confirms 「确认要我讲一大堆吗？」 before a qa draft that asks for a
 * whole-chapter review / exam preparation / a long systematic explanation is
 * sent. A confirmed send carries one per-turn hidden hint: this turn writes
 * only the chapter's 脉络, in the ordinary qa voice, and still ends with the
 * normal `pdfdesk-card` fence so the 收入笔记 path is unchanged.
 *
 * When that answer settles, the pane sends one hidden follow-up instruction
 * (`longformDetailPrompt`) in the same conversation. The follow-up writes the
 * details, section by section, ≤2000 characters excluding formulas and quoted
 * theorems, and must not output a card fence. Its user row starts with an
 * invisible marker and is never shown; the assistant answer after it is tagged
 * `longformDetail` by `chatMessages` so the pane can suppress card/income rows
 * even when the model still wrote a fence.
 *
 * Pure data and decisions only — no React, storage or network. The pane owns
 * the refs and the send; these helpers are what the tests pin.
 * @module dsh-pdf-workbench/client/features/chat/longform
 */

    /** The invisible prefix of the hidden follow-up user message. */
    const LONGFORM_DETAIL_MARK = '\u2063〔长文·细节〕'

    /** Delimiters of the per-turn outline hint, a sibling of 〔回答格式〕. */
    const LONGFORM_OUTLINE_START = '〔长文·脉络〕'
    const LONGFORM_OUTLINE_END = '〔/长文·脉络〕'

    /** The per-turn hidden hint for the first answer (脉络). */
    const LONGFORM_OUTLINE_HINT = [
      '本轮先只给这一章（或读者点名的这一部分）的「脉络」：全章主线是什么，各节之间是什么关系、各自在全章什么位置。',
      '只写脉络，不展开定义、定理细节、公式推导或例题；不要在正文里说「细节下轮再讲」之类的话。',
      '本轮不受 qaContract 的 A–H 题型字数限制：整章脉络可写到约 400–800 字（不算公式），写得下就写清，写不下就删枝节。',
      '仍守答疑写法：开头固定只写一句「你问的是……」，单独成段并空一行，再写脉络；除此之外像续写本书笔记，用「我们」，纯文字为主，不列表、不写小标题、不用破折号，最多把一个术语加粗。',
      '本轮仍须照 qaContract 输出末尾的 pdfdesk-card 围栏（只含 qa 块，三行、单行 JSON）；这张「脉络」卡照常可以收入笔记。',
    ].join('\n')

    /** The hidden follow-up instruction for the second answer (细节). */
    const LONGFORM_DETAIL_HINT = [
      '（这是系统自动发来的后续指令，不是读者新问的问题；直接作答，不要复述这段。）',
      '读者已确认要一份备考用的长文。上一轮已给出脉络；本轮只写「细节」，不要重写脉络。',
      '开头仍固定只写一句「你问的是……」，单独成段并空一行，再写本轮的细节。',
      '【怎么排】按不同的节依次讲述（沿着书里的节序，不要按题型归堆），覆盖这一章或读者点名的那一部分；每节以 `### 17-1 节标题` 这样的三级小标题开头（节号照书上的写法）。每节内部固定分点分行，用短标签开头，像这样：',
      '- **主线**：一句话说清这一节解决什么问题、思路是什么（≤50 字）。',
      '- **公式/定理**：重点公式用 $$…$$ 独立成行（行内公式用 $…$）；定理或定义原文照抄独立成行，写清条件与结论，标 p.N。',
      '- **易错**：写成「易错：……」一句一条。',
      '- **例题**：不展开推演，只写一行：可以看到 PDF 里的 [例 x.y（p.N）](pdfdesk-page:N) 去锻炼能力。',
      '每节至少要有「主线」和一条「公式/定理」或「易错」；字号层级要清楚、能扫读，不要写成没有小标题的大段散文，也不要空泛的泛谈。沿用答疑语感，用「我们」，平实、直接、书面。完全为备考而写。',
      '总长不超过 2000 字（不算重点公式、独立成行引用的定理原文和例题链接）。写不下就删枝节，留考点，不要压段；同一节不要重复主线里的话。',
      '例号、书上页码和 PDF 物理页以本章原文或已经取到的文本为准；不确定例号就只写 p.N。`pdfdesk-page:N` 里的 N 是 PDF 物理页（与 pdf_page / pdf_text 用的页码一致，不是书上印的页码），必须写成这个链接格式。',
      '本轮不要输出任何 pdfdesk-card / pdfdesk-solutions 围栏，不要调用 article_pdf，不要写文件；只在对话里回答。',
    ].join('\n')

    /**
     * Add the per-turn outline hint ahead of one qa prompt.
     * @param {unknown} text - the prompt after the ordinary fence reminder.
     * @returns {string} the prompt with the hidden hint first.
     */
    function longformOutlinePrompt(text) {
      const body = typeof text === 'string' ? text : ''
      if (body.trim() === '') return ''
      return `${LONGFORM_OUTLINE_START}\n${LONGFORM_OUTLINE_HINT}\n${LONGFORM_OUTLINE_END}\n\n${body}`
    }

    /**
     * The hidden follow-up prompt that asks for the 细节 answer.
     * @returns {string} the full prompt (starts with the invisible marker).
     */
    function longformDetailPrompt() {
      return `${LONGFORM_DETAIL_MARK}\n${LONGFORM_DETAIL_HINT}`
    }

    /**
     * Whether one raw user-message text is the hidden 细节 instruction.
     * @param {unknown} text - the raw session message text.
     * @returns {boolean} true only for the exact follow-up marker.
     */
    function isLongformDetailRequest(text) {
      return typeof text === 'string' && text.startsWith(LONGFORM_DETAIL_MARK)
    }

    /**
     * Remove the per-turn outline hint from a visible user row.
     * @param {unknown} value - one user message's stripped text.
     * @returns {string} the reader's own words.
     */
    function stripLongformOutline(value) {
      let text = typeof value === 'string' ? value : ''
      for (;;) {
        const start = text.indexOf(LONGFORM_OUTLINE_START)
        if (start < 0) break
        const end = text.indexOf(LONGFORM_OUTLINE_END, start)
        if (end < 0) {
          text = text.slice(0, start)
          break
        }
        text = `${text.slice(0, start)}${text.slice(end + LONGFORM_OUTLINE_END.length)}`
      }
      return text.trim()
    }

    /**
     * The send options one confirmation button produces. 「是」 attaches the
     * per-turn outline hint; 「否」 sends the same words as an ordinary 答疑
     * question. Both bypass the pre-send gate (the reader already answered it).
     * @param {unknown} choice - `'yes'` or anything else for 「否」.
     * @param {string} text - the reader's draft, unchanged.
     * @returns {{ bypass: true, text: string, longform?: 'outline' }} the options for `sendDraft`.
     */
    function longformConfirmSend(choice, text) {
      /** @type {{ bypass: true, text: string }} */
      const base = { bypass: true, text: typeof text === 'string' ? text : '' }
      return choice === 'yes' ? { ...base, longform: 'outline' } : base
    }

    /**
     * Whether the outline turn has settled (its assistant row landed and the
     * turn is no longer running), given the baseline captured before the send.
     *
     * A send's baseline is `{ count, key, turnEndSeq }` from the pre-send view
     * (the number of assistant rows, the last one's key, and the last turn/end
     * sequence). Any later assistant row with a different key, while nothing
     * streams and a completed `turn/end` has arrived after the baseline, is the
     * outline answer — even if the live `running` flag still says true. Without
     * such an end, the older idle/running check stays as the fallback. Missing
     * or malformed input says false, so a broken snapshot never fires a
     * follow-up.
     * @param {{ messages?: unknown[], streaming?: unknown, lastTurnEndSeq?: unknown, lastTurnEndKind?: unknown } | null | undefined} view - the reduced chat window.
     * @param {{ count?: unknown, key?: unknown, turnEndSeq?: unknown } | null | undefined} baseline - the pre-send baseline.
     * @param {{ running?: unknown, sending?: unknown, failed?: unknown }} [state] - live turn flags.
     * @returns {boolean} true when the follow-up may be sent now.
     */
    function longformOutlineSettled(view, baseline, state) {
      const flags = state !== null && typeof state === 'object' ? state : {}
      if (flags.sending === true) return false
      if (view === null || typeof view !== 'object' || view.streaming === true) return false
      /** @type {Array<Record<string, any>>} */
      const messages = Array.isArray(view.messages) ? /** @type {any} */ (view.messages) : []
      if (baseline === null || baseline === undefined || typeof baseline !== 'object') return false
      const base = baseline
      const count = typeof base.count === 'number' && Number.isFinite(base.count) ? base.count : 0
      const key = typeof base.key === 'string' ? base.key : ''
      const endSeq = typeof base.turnEndSeq === 'number' && Number.isFinite(base.turnEndSeq) ? base.turnEndSeq : 0
      const assistants = messages.filter(message => message !== null && typeof message === 'object'
        && message.role === 'assistant')
      const last = assistants.length === 0 ? null : assistants[assistants.length - 1]
      if (last === null || last === undefined || last.streaming === true) return false
      const grew = assistants.length > count || (key !== '' && String(last.key ?? '') !== key)
      if (!grew) return false
      // An explicit completed turn/end is durable proof the outline answer
      // finished. It outranks the live `running` flag and the face's error
      // field: on the first real session (2026-12-15) the outline answer ended
      // at turn/end completed, yet the second message never fired. The baseline
      // end sequence keeps an older turn's end from counting as this answer's.
      const endedSeq = typeof view.lastTurnEndSeq === 'number' ? view.lastTurnEndSeq : 0
      if (endedSeq > endSeq) return view.lastTurnEndKind === 'completed'
      if (flags.running === true || flags.failed === true) return false
      return true
    }

    /**
     * The one-step decision for the automatic follow-up.
     *
     * Pure: given the current flow ref value and the live snapshot it returns
     * the next flow value and whether a send is due. A flow that is missing,
     * not accepted, or already past `outline` never sends again. A different
     * conversation/slot/chapter or a failed turn clears the flow. The `outline`
     * → `sending` transition happens synchronously in the result, so a second
     * call with the returned flow cannot send again.
     * @param {object|null|undefined} flow - the current flow ref value.
     * @param {{ matches?: unknown, busy?: unknown, prefixLocked?: unknown, running?: unknown, sending?: unknown, failed?: unknown, view?: object|null }} [snapshot] - live pane state.
     * @returns {{ flow: object|null, send: boolean }} the next ref value and whether to send now.
     */
    function longformFollowupDecision(flow, snapshot) {
      if (flow === null || flow === undefined || typeof flow !== 'object') return { flow: null, send: false }
      if (flow.phase !== 'outline' || flow.accepted !== true) return { flow, send: false }
      const state = snapshot !== null && typeof snapshot === 'object' ? snapshot : {}
      if (state.matches !== true) return { flow: null, send: false }
      if (state.busy === true || state.prefixLocked === true) return { flow, send: false }
      // A completed turn/end after the baseline is authoritative; only the
      // older fallback (no turn/end in the window) still consults `running`.
      const settled = longformOutlineSettled(state.view, {
        count: flow.baselineCount,
        key: flow.baselineKey,
        turnEndSeq: flow.baselineTurnEnd,
      }, {
        running: state.running,
        sending: state.sending,
        failed: state.failed,
      })
      if (!settled) {
        if (state.failed === true) return { flow: null, send: false }
        return { flow, send: false }
      }
      return { flow: { ...flow, phase: 'sending' }, send: true }
    }

export {
  LONGFORM_DETAIL_HINT,
  LONGFORM_DETAIL_MARK,
  LONGFORM_OUTLINE_END,
  LONGFORM_OUTLINE_HINT,
  LONGFORM_OUTLINE_START,
  isLongformDetailRequest,
  longformConfirmSend,
  longformDetailPrompt,
  longformFollowupDecision,
  longformOutlinePrompt,
  longformOutlineSettled,
  stripLongformOutline,
}
