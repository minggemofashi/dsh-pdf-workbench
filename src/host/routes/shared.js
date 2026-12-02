/**
 * Small helpers shared by more than one route domain. Everything here is pure:
 * no context, no request, no filesystem.
 *
 * @module dsh-pdf-workbench/routes/shared
 */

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
