/**
 * Match a book id to an entry on disk.
 *
 * The splitter writes `<book>` or `<book>-2`; a name like `拓扑学` must never be
 * matched to `拓扑学白皮书` (a different book), which the old bare
 * `startsWith` did — and `/trash-book` moves whatever it matches into the
 * recycle bin. So: an exact name wins; otherwise only a separator-bounded
 * prefix (`<book>_…`, `<book>-…`, or the reverse) counts, and only when exactly
 * one entry matches. Anything ambiguous returns '' and the caller reports a
 * miss instead of guessing.
 *
 * @module dsh-pdf-workbench/book-match
 */

/**
 * @param {string[]} names - entry names (folder names or PDF file stems).
 * @param {string} book - the book id being resolved.
 * @returns {string} the unique matching name, or '' when none/ambiguous.
 */
export function pickBookName(names, book) {
  const wanted = typeof book === 'string' ? book.trim() : ''
  if (wanted === '') return ''
  const list = (Array.isArray(names) ? names : [])
    .filter(name => typeof name === 'string' && name !== '')
  if (list.includes(wanted)) return wanted
  const forward = list.filter(name => name.startsWith(`${wanted}_`) || name.startsWith(`${wanted}-`))
  if (forward.length === 1) return forward[0]
  const reverse = list.filter(name => wanted.startsWith(`${name}_`) || wanted.startsWith(`${name}-`))
  if (reverse.length === 1) return reverse[0]
  return ''
}
