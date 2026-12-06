/**
 * The Host's route contract: the one place a `/pdfdesk/*` path, a method guard
 * or an error code is spelled out.
 *
 * Route modules declare `{ path, handler }`; the table in `router.js` collects
 * them and `routes.js` dispatches. Nothing else should invent a path string —
 * the browser half asks for the same suffixes in `client.js` (Phase 2 moves
 * those into a shared key table), and the architecture snapshot in
 * `scripts/arch-snapshot.mjs` freezes the resulting list.
 *
 * @module dsh-pdf-workbench/contracts
 */
import { fail } from './http.js'

/** Route prefix owned by this plugin. */
export const PREFIX = '/pdfdesk'

/** The `405` message per method, as the client has always shown it. */
export const METHOD_TEXT = Object.freeze({
  GET: '这个接口只接受 GET',
  POST: '这个接口只接受 POST',
  PUT: '这个接口只接受 PUT',
})

/**
 * Refuse a request whose method is not one the route accepts.
 *
 * @param {import('node:http').IncomingMessage} request - the request.
 * @param {import('node:http').ServerResponse} response - outbound response.
 * @param {...string} methods - accepted methods; the first is named in the message.
 * @returns {boolean} whether the request may continue.
 */
export function allows(request, response, ...methods) {
  if (methods.includes(request.method)) return true
  fail(response, 405, 'method-not-allowed', METHOD_TEXT[methods[0]] ?? `这个接口只接受 ${methods[0]}`)
  return false
}

/** Cross-origin writes are refused with this code everywhere. */
export const CROSS_ORIGIN = Object.freeze({ status: 403, code: 'cross-origin', message: '拒绝跨站写入' })

/** A library that is not configured yet answers like this. */
export const NO_LIBRARY = Object.freeze({ status: 409, code: 'no-library', message: '还没有书库，请先在书库页添加一个' })

/** A store the deployment did not provide answers like this. */
export function unavailable(response, what) {
  fail(response, 503, 'unavailable', `${what}不可用`)
}

/**
 * Routes that answer without a library. Everything else stops at a 409
 * (`no-library`) so the browser shows the add-a-library page instead of an
 * invented default catalog.
 */
const LIBRARY_FREE = new Set([
  `${PREFIX}/bootstrap`,
  `${PREFIX}/update`,
  `${PREFIX}/font`,
  `${PREFIX}/font/file`,
  `${PREFIX}/engine`,
  `${PREFIX}/toolkit`,
  `${PREFIX}/backup/settings`,
  `${PREFIX}/state`,
  `${PREFIX}/pending`,
  `${PREFIX}/pending/remove`,
  `${PREFIX}/context`,
  `${PREFIX}/ai-catalog`,
  `${PREFIX}/ai-session`,
  `${PREFIX}/ai-probe`,
  `${PREFIX}/clear-translation-cache`,
  `${PREFIX}/notices`,
  `${PREFIX}/purge`,
  `${PREFIX}/imports`,
  `${PREFIX}/imports/stage`,
  `${PREFIX}/exports`,
  `${PREFIX}/exports/delete`,
  `${PREFIX}/reveal`,
  `${PREFIX}/storage`,
  `${PREFIX}/storage/clean`,
  `${PREFIX}/storage/prune`,
  // Optional companion bundles: installing one must work before a library exists.
  `${PREFIX}/addons`,
  `${PREFIX}/addons/install`,
])

/**
 * Whether a route works before the user has added a library.
 * @param {string} path - request pathname.
 * @returns {boolean} whether the route skips the library check.
 */
export function isLibraryFreePath(path) {
  return LIBRARY_FREE.has(path)
    || path.startsWith(`${PREFIX}/libraries`)
    || path.startsWith(`${PREFIX}/vendor/`)
}

/**
 * Routes that read or write a chapter's translation cache. They wait for the
 * one-time migration first (DEC-0014 §5), so the new folder is never read
 * half-migrated.
 */
const TRANSLATION_CACHE = new Set([
  `${PREFIX}/blocks`,
  `${PREFIX}/translate-chapter`,
  `${PREFIX}/clear-translation-cache`,
  `${PREFIX}/rebuild-overlay`,
  `${PREFIX}/realign-overlay`,
  `${PREFIX}/rebuild-translated`,
])

/**
 * Whether a route touches the library's translation cache.
 * @param {string} path - request pathname.
 * @returns {boolean} whether the caller must await the migration first.
 */
export function needsTranslationCache(path) {
  return TRANSLATION_CACHE.has(path)
}
