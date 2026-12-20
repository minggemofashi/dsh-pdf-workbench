/**
 * The browser half's HTTP layer: the route prefix, the one `request()` every
 * call goes through, and the one place a thrown value becomes display text.
 *
 * The prefix mirrors `src/host/contracts.js`; the two must move together.
 * @module dsh-pdf-workbench/client/shared/api
 */
import { format } from './locale.js'
import { CHAPTER_EXERCISES_PATH, TEXTBOOK_EXERCISES_TAB } from './textbook.js'

    /** Route prefix every call goes through. */
    const ENDPOINT = 'pdfdesk/'
    /** Default budget for one call, in milliseconds. */
    const REQUEST_TIMEOUT_MS = 12000

    /* ----------------------------------------------------------------- api -- */

    /** Concurrent identical GETs share one request; nothing is cached afterwards. */
    const inflightGets = new Map()

    /**
     * Call one plugin route and unwrap its `{ ok }` envelope. A call that does
     * not answer within the timeout rejects with `timeout`; long jobs (rendering
     * a whole chapter) pass their own budget.
     * @param {string} method - HTTP method.
     * @param {string} path - route suffix under `/pdfdesk/`.
     * @param {unknown} [body] - JSON body for mutations.
     * @param {number} [timeoutMs] - how long to wait, in milliseconds.
     * @returns {Promise<any>} the response payload.
     */
    function request(method, path, body, timeoutMs) {
      const key = method === 'GET' && body === undefined ? path : ''
      if (key !== '' && inflightGets.has(key)) return inflightGets.get(key)
      const budget = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : REQUEST_TIMEOUT_MS
      const controller = typeof AbortController === 'function' ? new AbortController() : null
      const timer = controller === null ? null : setTimeout(() => controller.abort(), budget)
      /** @type {RequestInit} */
      const init = {
        method,
        credentials: 'same-origin',
        headers: body === undefined
          ? { accept: 'application/json' }
          : { accept: 'application/json', 'content-type': 'application/json' },
      }
      if (body !== undefined) init.body = JSON.stringify(body)
      if (controller !== null) init.signal = controller.signal
      const promise = fetch(ENDPOINT + path, init)
        .then(response => response.json()
          .catch(() => null)
          .then(payload => {
            if (!response.ok || payload === null || payload.ok !== true) {
              const message = payload !== null && payload.error !== undefined && payload.error.message !== undefined
                ? payload.error.message
                : `HTTP ${response.status}`
              const error = /** @type {Error & { code?: string }} */ (new Error(message))
              error.code = payload !== null && payload.error !== undefined && typeof payload.error.code === 'string'
                ? payload.error.code
                : `http-${response.status}`
              throw error
            }
            return payload
          }))
        .catch(error => {
          if (error !== null && error !== undefined && error.name === 'AbortError') throw new Error('timeout')
          throw error
        })
        .finally(() => {
          if (timer !== null) clearTimeout(timer)
        })
      if (key !== '') {
        inflightGets.set(key, promise)
        promise.then(() => inflightGets.delete(key), () => inflightGets.delete(key))
      }
      return promise
    }

    /**
     * Call one plugin route and return the response as-is (`{ status, ok, text }`).
     *
     * The `{ ok }` envelope is not universal: `note-task`/`note-preview` answer
     * JSON errors (flat or nested under `error`) and the preview answers
     * text/html. Those callers still need the route prefix and the timeout rule,
     * so this helper is the raw sibling of `request()`; parsing and envelope
     * checks stay with the caller that knows its contract.
     *
     * @param {string} method - HTTP method.
     * @param {string} path - route suffix under `/pdfdesk/`.
     * @param {unknown} [body] - JSON body for mutations.
     * @param {number} [timeoutMs] - how long to wait, in milliseconds.
     * @returns {Promise<{ status: number, ok: boolean, text: string }>} the raw response.
     */
    function requestRaw(method, path, body, timeoutMs) {
      const budget = typeof timeoutMs === 'number' && timeoutMs > 0 ? timeoutMs : REQUEST_TIMEOUT_MS
      const controller = typeof AbortController === 'function' ? new AbortController() : null
      const timer = controller === null ? null : setTimeout(() => controller.abort(), budget)
      /** @type {RequestInit} */
      const init = {
        method,
        credentials: 'same-origin',
        headers: body === undefined
          ? { accept: 'application/json, text/html' }
          : { accept: 'application/json, text/html', 'content-type': 'application/json' },
      }
      if (body !== undefined) init.body = JSON.stringify(body)
      if (controller !== null) init.signal = controller.signal
      return fetch(ENDPOINT + path, init)
        .then(response => response.text().then(text => ({ status: response.status, ok: response.ok, text })))
        .catch(error => {
          if (error !== null && error !== undefined && error.name === 'AbortError') {
            const timeout = /** @type {Error & { code?: string }} */ (new Error('timeout'))
            timeout.code = 'timeout'
            throw timeout
          }
          throw error
        })
        .finally(() => {
          if (timer !== null) clearTimeout(timer)
        })
    }

    /**
     * Turn a thrown value into display text.
     * @param {unknown} reason - thrown value.
     * @returns {string} localized text.
     */
    function errorText(reason) {
      const info = /** @type {{ name?: unknown, message?: unknown }} */ (reason)
      const name = reason !== null && reason !== undefined && typeof info.name === 'string' ? info.name : ''
      // pdf.js names its failures well; say what the reader can actually do about
      // them instead of dropping `PasswordException` on the page.
      if (name === 'PasswordException') return format('pdfPassword')
      if (name === 'InvalidPDFException') return format('pdfInvalid')
      if (name === 'MissingPDFException') return format('pdfMissing')
      if (name === 'UnexpectedResponseException') return format('pdfUnreachable')
      const message = String(reason !== null && reason !== undefined && info.message !== undefined ? info.message : reason)
      return message === 'timeout' ? format('timeout') : message
    }

    /**
     * The URL one produced file's self-contained HTML is served from (S2b).
     *
     * The Host renders the page lazily from the product's Markdown and returns
     * it inline (CSS/fonts/images embedded), so the address is all the split's
     * iframe needs. `name` may be the `.html` product or its `.md` source. The
     * path is absolute like the other document routes the app embeds
     * (`/pdfdesk/attachments/file`): the plugin's routes sit at the origin root,
     * not beside the page.
     * @param {string} bookId - catalog book id.
     * @param {string} code - chapter code.
     * @param {string} name - the produced file's name.
     * @param {'dark'|'light'|''} [theme] - the shell's reading theme; only those two literals are appended, every other value leaves the URL unchanged (2026-12-16).
     * @returns {string} the URL to load in the iframe.
     */
    function artifactHtmlUrl(bookId, code, name, theme = '') {
      // The reserved name is not a file under `产物/`: the chapter page is
      // served on demand from the chapter source. Keeping the branch here means
      // every html tab (the chapter entry, note links, D3's jump) still goes
      // through one URL builder.
      if (name === TEXTBOOK_EXERCISES_TAB) {
        const page = `${CHAPTER_EXERCISES_PATH}?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}`
        return theme === 'dark' || theme === 'light' ? `${page}&theme=${theme}` : page
      }
      const base = `/pdfdesk/artifact-html?book=${encodeURIComponent(bookId)}&code=${encodeURIComponent(code)}&name=${encodeURIComponent(name)}`
      return theme === 'dark' || theme === 'light' ? `${base}&theme=${theme}` : base
    }

    /** Read the UTF-8 filename the Host put in Content-Disposition. */
    function pdfNameOf(disposition, fallback) {
      const raw = typeof disposition === 'string' ? disposition : ''
      const star = /filename\*=UTF-8''([^;]+)/iu.exec(raw)
      if (star !== null) {
        try {
          return decodeURIComponent(star[1].trim().replace(/^"|"$/gu, ''))
        } catch {
          // Fall through to the ASCII filename.
        }
      }
      const plain = /filename="?([^";]+)"?/iu.exec(raw)
      return plain === null ? fallback : plain[1].trim()
    }

    /**
     * Export one textbook exercise bank to PDF with local headless Chromium and
     * start its download. The Host renders a static print-only page, so the
     * browser's own print path never needs to embed vector outlines.
     * @param {string} bookId - catalog book id.
     * @param {string} code - chapter code.
     * @param {string} name - the product name shown in the artifact tab.
     * @param {string} [section] - canonical chapter-exercise section id; omitted for legacy artifacts.
     * @returns {Promise<string>} the downloaded file name.
     */
    async function downloadArtifactPdf(bookId, code, name, section = '') {
      if (typeof bookId !== 'string' || bookId === '' || typeof code !== 'string' || code === ''
        || typeof name !== 'string' || name === '') throw new Error('没有可导出的习题')
      const controller = typeof AbortController === 'function' ? new AbortController() : null
      const timer = controller === null ? null : setTimeout(() => controller.abort(), 120000)
      const payload = { book: bookId, code, name }
      const canonicalSection = typeof section === 'string' ? section.trim() : ''
      if (canonicalSection !== '') payload.section = canonicalSection
      let response
      try {
        response = await fetch(`${ENDPOINT}artifact-pdf`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { accept: 'application/pdf', 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller === null ? undefined : controller.signal,
        })
      } catch (error) {
        if (error !== null && error !== undefined && error.name === 'AbortError') throw new Error('timeout')
        throw error
      } finally {
        if (timer !== null) clearTimeout(timer)
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        const message = payload !== null && payload.error !== undefined && payload.error.message !== undefined
          ? payload.error.message
          : `HTTP ${response.status}`
        throw new Error(message)
      }
      const blob = await response.blob()
      if (blob.size === 0) throw new Error('浏览器没有生成 PDF 文件')
      const fallback = `${name.replace(/\.(?:md|markdown|html)$/iu, '')}.pdf`
      const fileName = pdfNameOf(response.headers.get('content-disposition'), fallback)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = fileName
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      try {
        anchor.click()
      } finally {
        anchor.remove()
        setTimeout(() => URL.revokeObjectURL(url), 10000)
      }
      return fileName
    }

export { ENDPOINT, REQUEST_TIMEOUT_MS, request, requestRaw, errorText, artifactHtmlUrl, downloadArtifactPdf }
