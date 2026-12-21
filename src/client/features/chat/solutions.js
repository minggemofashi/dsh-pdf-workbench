/**
 * The solutions fence of one 习题 answer (2026-12-14, T-111).
 *
 * A 习题 turn started from the note page's exercise circle ends with one fenced
 * block carrying the solved problems, one segment per address, and each segment
 * holds only that problem's solution body (the Host adds the `##` heading and
 * the `::: prf` box from the group's own data):
 *
 *   ```pdfdesk-solutions
 *   <!-- 地址：thm-exr-1 -->
 *   …解答…
 *   <!-- 地址：thm-exr-3 -->
 *   …解答…
 *   ```
 *
 * The Host's `exercise-page` route (`action: "solutions"`) writes those
 * segments into the exercise page's sidecar and re-renders its Markdown, so the
 * client's whole job is: take the fence out of the settled answer, post it once
 * (the Host's parser finds the fence itself), and never paint it in the bubble.
 *
 * The fence is a protocol block, not content: the bubble's `stripCardFence`
 * already removes it (the scanner lives in `card.js` and takes the tags it
 * should remove), and this module only reads what that scanner found. A missing
 * or unclosed fence is not an error — the caller offers the 「收入习题页」
 * fallback instead.
 *
 * Nothing here touches the network, React or the DOM: both functions are pure
 * and pinned by `test/exercise-picker.test.mjs`.
 * @module dsh-pdf-workbench/client/features/chat/solutions
 */
import { EXERCISE_META_FENCE_TAG, PROTOCOL_FENCE_TAGS, SOLUTIONS_FENCE_TAG, scanFences } from './card.js'

    /**
     * The solutions fence of one 习题 answer, exactly as the model wrote it.
     *
     * The first **closed** fence wins: a live stream's half-written block is
     * never posted, and an answer with two fences (a retried model, say) posts
     * the first — the Host overwrites its sidecar by address, so a second post
     * of the same answer would be the same write. The fence lines travel with
     * the block: the Host's own parser finds the fence first and then splits its
     * body on the `<!-- 地址：… -->` comments, so the client forwards the block
     * verbatim and never parses the solutions themselves.
     * @param {unknown} text - one settled assistant message.
     * @returns {string | null} the fence (opening and closing lines included), or null when the answer has none.
     */
    function extractSolutionsFence(text) {
      if (typeof text !== 'string') return null
      const scan = scanFences(text, [SOLUTIONS_FENCE_TAG])
      const first = scan.blocks.find(block => block.closed === true)
      if (first === undefined) return null
      if (first.body === '') return null
      return first.raw
    }

    /**
     * The addresses named by one answer's solution markers, in fence order.
     *
     * A manual exercise answer has no picker target; its fence itself names
     * every address through the same `<!-- 地址：… -->` markers the Host reads.
     * The caller uses this list only to find the owning canonical groups; the
     * Host still parses and validates the fence it receives.
     * @param {unknown} text - one settled assistant message.
     * @returns {string[]} unique addresses, in first-seen order.
     */
    function solutionsAddressesOf(text) {
      const fence = extractSolutionsFence(text)
      if (fence === null) return []
      const addresses = []
      const marker = /<!--\s*(?:地址[：:]\s*)?([^<>]*?)\s*-->/gu
      for (const found of fence.matchAll(marker)) {
        const value = found[1].trim()
        if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/u.test(value)) continue
        if (!addresses.includes(value)) addresses.push(value)
      }
      return addresses
    }

    /**
     * The canonical groups one manual solutions answer belongs to, with one
     * target address per group for the group-scoped Host write. Unknown
     * addresses and groups are ignored; no assumed group is invented.
     * @param {unknown} index - the canonical chapter-exercise index.
     * @param {string[]} addresses - addresses named by the answer markers.
     * @returns {Array<{ sectionId: string, targetAddress: string }>} one usable target address per group.
     */
    function canonicalSolutionTargets(index, addresses) {
      const wanted = new Set(Array.isArray(addresses) ? addresses : [])
      const groups = index !== null && typeof index === 'object' && Array.isArray(index.groups) ? index.groups : []
      const targets = []
      for (const group of groups) {
        if (group === null || typeof group !== 'object' || !Array.isArray(group.addresses)) continue
        const targetAddress = group.addresses.find(address => wanted.has(address))
        if (typeof targetAddress === 'string' && targetAddress !== '') {
          targets.push({
            sectionId: typeof group.sectionId === 'string' ? group.sectionId : '',
            targetAddress,
          })
        }
      }
      return targets
    }

    /**
     * The visible text of one answer: the same words without any protocol
     * fence (the answer card and the solutions alike).
     * @param {unknown} text - the message text.
     * @returns {string} the text a person should read.
     */
    function stripSolutionsFence(text) {
      if (typeof text !== 'string') return ''
      return scanFences(text, PROTOCOL_FENCE_TAGS).text
    }

    /**
     * The structured exercise metadata a solving answer carries (2026-12-16).
     *
     * The first closed ```pdfdesk-exercise-meta fence wins. Its body is one
     * JSON array (or `{ items: [...] }`) of
     * `{ address, shortTitle, stars, tags }`; the Host owns all field bounds
     * and the fixed mystery summary, so this pure reader only refuses
     * malformed JSON / a non-array and leaves validation to the write route.
     * An absent or broken fence is not an error: the solutions write still
     * succeeds and the page keeps honest "information pending" placeholders.
     * @param {unknown} text - one settled assistant message.
     * @returns {object[] | null} metadata items, or null when none parsed.
     */
    function extractExerciseMetaFence(text) {
      if (typeof text !== 'string') return null
      const scan = scanFences(text, [EXERCISE_META_FENCE_TAG])
      const first = scan.blocks.find(block => block.closed === true)
      if (first === undefined) return null
      const body = typeof first.body === 'string' ? first.body.trim() : ''
      if (body === '') return null
      let parsed
      try {
        parsed = JSON.parse(body)
      } catch {
        return null
      }
      const items = Array.isArray(parsed)
        ? parsed
        : (parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.items) ? parsed.items : null)
      if (items === null) return null
      return items.filter(item => item !== null && typeof item === 'object' && !Array.isArray(item))
    }

export {
  canonicalSolutionTargets,
  extractExerciseMetaFence,
  extractSolutionsFence,
  solutionsAddressesOf,
  stripSolutionsFence,
}
