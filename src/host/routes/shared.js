/**
 * Small helpers shared by more than one route domain. Everything here is pure:
 * no context, no request, no filesystem.
 *
 * @module dsh-pdf-workbench/routes/shared
 */

/**
 * One parsed request body. `readJson` returns `unknown`, so every route that
 * reads a field needs the same guard; the fields stay `unknown` on purpose and
 * each handler narrows only the ones it uses.
 * @typedef {Record<string, unknown>} RouteBody
 */

/**
 * Narrow a parsed request body to a record. Arrays pass through, exactly like
 * the inline `body !== null && typeof body === 'object' ? body : {}` it
 * replaces; `null` and scalars become an empty record.
 * @param {unknown} body - the value `readJson` / `mutationBody` returned.
 * @returns {RouteBody} the body as a record, or an empty record.
 */
export function bodyRecord(body) {
  return body !== null && typeof body === 'object' ? /** @type {RouteBody} */ (body) : {}
}

/**
 * Narrow one optional object field of a body (`choice`, `include`, a question).
 * Every other value becomes `null`, so "absent" stays distinct from "{}".
 * @param {unknown} value - a field of a parsed body.
 * @returns {RouteBody | null} the object as a record, or null.
 */
export function optionalRecord(value) {
  return value !== null && typeof value === 'object' ? /** @type {RouteBody} */ (value) : null
}

/**
 * The manifest summary both the JSON path-import and the upload import return,
 * so the settings page renders one shape either way.
 * @param {{ manifest: object }} verified - a checksum-verified backup.
 * @returns {object} the summary.
 */
export function backupSummary(verified) {
  const included = verified.manifest.included ?? {}
  return {
    format: verified.manifest.format,
    createdAt: verified.manifest.createdAt,
    plugin: verified.manifest.plugin ?? null,
    machine: verified.manifest.machine ?? null,
    included,
    paths: verified.manifest.paths ?? null,
    files: Array.isArray(verified.manifest.files) ? verified.manifest.files.length : 0,
  }
}

/**
 * HTTP status for one import-pipeline refusal.
 * @param {string} code - `RejectError.code`.
 * @returns {number} status.
 */
export function rejectStatus(code) {
  if (code === 'too-large') return 413
  if (code === 'render-unavailable') return 503
  if (code === 'render-failed') return 502
  if (code === 'no-library') return 409
  return 400
}
