/**
 * The default note style: the font, size, colour and alignment a fresh text
 * note starts with. The settings' style prompt and the note editor both read
 * this object, so "reset to default" means one value everywhere.
 * @module dsh-pdf-workbench/client/shared/note-style
 */

    /**
     * The line that tells every new conversation to think about the whole
     * chapter. The reader's page is not injected, so this replaces the old
     * "reading position: page N" suffix and says the page is not what matters.
     */
    /**
     * Default style instruction per mode; the settings page may replace either one.
     * @type {{ quality: string, daily: string }}
     */
    const DEFAULT_STYLE = {
      quality: '阅读方式：整章思考（整章一起理解，不限定某一页；需要定位时我会描述具体段落）。可以充分展开推导与证明，长答案没问题。',
      daily: '阅读方式：整章已读过，可据此作答。回答像网页聊天：先给结论，3–5 句内说清，需要时再补要点；不要长篇推导。',
    }

export {
  DEFAULT_STYLE,
}
