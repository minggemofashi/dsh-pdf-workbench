/**
 * The language a chapter is written in, judged from the chapter's own text.
 *
 * The reader's chrome follows the UI locale, but a document's address labels
 * belong to the document: an English textbook must say 「Theorem 9」 under a
 * Chinese UI, and a Chinese textbook must keep 「定理 9」 under an English one.
 * This module answers only `zh` / `en` / `''` (no evidence) from the text
 * itself — the share of Han characters among the letters of the sample — so a
 * caller that gets `''` keeps the UI locale it had before. No network, no
 * model, no dictionary: the three inputs are strings already in the record.
 *
 * @module dsh-pdf-workbench/client/shared/text-lang
 */

    /** Han characters: the CJK blocks a textbook actually prints (plus compatibility). */
    const HAN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/gu

    /** Latin letters. Digits, punctuation and symbols carry no language. */
    const LATIN = /[A-Za-z]/gu

    /**
     * Math, blanked out before measuring: `$…$`, `$$…$$`, `\(…\)`, `\[…\]` and
     * LaTeX commands. A formula is notation, not prose, so an isolated `$x$`
     * must not vote "English" just because it spells a Latin letter.
     */
    const MATH = /\$\$[\s\S]*?\$\$|\$[^$\r\n]*?\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\\[A-Za-z]+/gu

    /** Above this Han share a chapter reads as Chinese; at or below, English. */
    const HAN_SHARE = 0.15

    /**
     * The text with its math spans blanked out.
     * @param {unknown} value - any value.
     * @returns {string} the prose, '' for a non-string.
     */
    function proseOf(value) {
      if (typeof value !== 'string' || value === '') return ''
      return value.replace(MATH, ' ')
    }

    /**
     * How many matches a text holds.
     * @param {string} text - the prose.
     * @param {RegExp} pattern - a global pattern.
     * @returns {number} the count, 0 when nothing matches.
     */
    function countOf(text, pattern) {
      const found = text.match(pattern)
      return found === null ? 0 : found.length
    }

    /**
     * How many letters one text holds: the evidence a language judgement stands on.
     * @param {unknown} value - the text.
     * @returns {number} Han characters plus Latin letters; 0 for formulas and digits.
     */
    function letterCount(value) {
      const prose = proseOf(value)
      return countOf(prose, HAN) + countOf(prose, LATIN)
    }

    /**
     * The share of Han characters among the letters of a text.
     *
     * Digits and punctuation are ignored, and formulas are stripped first, so
     * the answer is about prose: `定理 1.2` is 1, `Theorem 1.2` is 0. A text
     * with no letters has no share (0); callers that need "no evidence" say so
     * through `textLang`, which checks the count first.
     * @param {unknown} value - the text.
     * @returns {number} 0…1.
     */
    function cjkShare(value) {
      const prose = proseOf(value)
      const han = countOf(prose, HAN)
      const latin = countOf(prose, LATIN)
      const total = han + latin
      return total === 0 ? 0 : han / total
    }

    /**
     * Judge one text, or the parts of one sample, by their CJK share.
     *
     * The parts are pooled before dividing, so a long English title cannot
     * outvote a short Chinese one by accident: the answer is the share of the
     * whole sample.
     * @param {unknown | unknown[]} texts - a text, or the parts of one sample.
     * @returns {'zh' | 'en' | ''} the language; '' when the sample holds no letters.
     */
    function textLang(texts) {
      const list = Array.isArray(texts) ? texts : [texts]
      let han = 0
      let latin = 0
      for (const item of list) {
        const prose = proseOf(item)
        han += countOf(prose, HAN)
        latin += countOf(prose, LATIN)
      }
      const total = han + latin
      if (total === 0) return ''
      return han / total > HAN_SHARE ? 'zh' : 'en'
    }

    /**
     * One trimmed string field of a record, or ''.
     * @param {unknown} item - the record.
     * @param {string} field - the field name.
     * @returns {string} the text.
     */
    function fieldOf(item, field) {
      if (item === null || typeof item !== 'object') return ''
      const value = item[field]
      return typeof value === 'string' ? value.trim() : ''
    }

    /**
     * The chapter's own language, from its derived source record.
     *
     * The sample is every section and statement title plus the first statement
     * that has text: the titles are the page's own words, and the first
     * statement is the first prose the reader meets. A chapter without a source,
     * or whose titles are numbers only, answers '' so the caller falls back to
     * the UI locale it always used.
     * @param {object | null} source - a `chapter-source` record.
     * @returns {'zh' | 'en' | ''} the language; '' when the sample holds no letters.
     */
    function documentLang(source) {
      const record = source !== null && typeof source === 'object' ? source : {}
      const samples = []
      const sections = Array.isArray(record.sections) ? record.sections : []
      for (const section of sections) samples.push(fieldOf(section, 'title'))
      const theorems = Array.isArray(record.theorems) ? record.theorems : []
      for (const theorem of theorems) samples.push(fieldOf(theorem, 'title'))
      const first = theorems.find(item => fieldOf(item, 'statement') !== '')
      if (first !== undefined) samples.push(fieldOf(first, 'statement'))
      return textLang(samples)
    }

export {
  cjkShare,
  letterCount,
  textLang,
  documentLang,
}
