/**
 * Session bookkeeping and the model routes: reading position, attached
 * sessions, created-but-unused sessions, context pressure, digests, the model
 * catalog and the one-click isolation probe.
 *
 * Moved out of `routes.js` in Phase 1.2 without a behaviour change.
 *
 * @module dsh-pdf-workbench/routes/sessions
 */
import { resolveChapter } from '../artifacts.js'
import { PREFIX, CROSS_ORIGIN, allows } from '../contracts.js'
import { bodyRecord } from './shared.js'

/**
 * @param {import('./context.js').RouteContext} context - the route context built by `routes.js`.
 * @returns {{ path: string, handler: Function }[]} this domain's routes.
 */
export function createSessionRoutes(context) {
  const { options, catalog, links, pending, config, readJson, mutationBody, fail, sendJson, writeState, isSameOrigin } = context

  /**
   * A fresh branch is created before its client can POST the pending chapter
   * binding. `agent/created` has already asked the chapter locator then, and
   * its negative answer is cached for 60 s (page-tool.js). Drop that stale
   * answer and refresh the per-Agent tool grants now, so the first model step
   * gets pdf_text/pdf_page/article_pdf instead of spending the TTL guessing
   * how to open the chapter through cua_run_code.
   * @param {string} sessionId - the session whose chapter binding changed.
   * @returns {Promise<void>} resolves after the grant refresh (failures are logged by the host).
   */
  const refreshChapterTools = async sessionId => {
    if (typeof options.forgetChapter === 'function') {
      try { options.forgetChapter(sessionId) } catch { /* locator cache is best-effort */ }
    }
    if (typeof options.toolVisibilityChanged === 'function') {
      try { await options.toolVisibilityChanged(sessionId) } catch { /* a later step re-checks */ }
    }
  }

  return [
    {
      path: `${PREFIX}/ai-catalog`,
      async handler(request, response) {
        if (!allows(request, response, 'GET')) return
        const catalogOf = typeof options.aiCatalog === 'function' ? await options.aiCatalog() : null
        sendJson(response, 200, {
          ok: true,
          providers: catalogOf === null || catalogOf === undefined ? [] : catalogOf.providers,
          default: catalogOf === null || catalogOf === undefined ? null : catalogOf.default,
          failures: catalogOf === null || catalogOf === undefined ? [] : catalogOf.failures,
        })
      },
    },
    {
      // Create one reader session with an explicit model. The model is creation
      // options only; the deployment default is never written.
      path: `${PREFIX}/ai-session`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        try {
          const body = await readJson(request)
          const created = typeof options.aiSession === 'function' ? await options.aiSession(body) : null
          if (created === null) {
            fail(response, 409, 'ai-unavailable', '宿主没有提供模型会话')
            return
          }
          sendJson(response, 200, { ok: true, sessionId: created.sessionId, selection: created.selection })
        } catch (error) {
          fail(response, 400, 'ai-session-failed', String(error !== null && error !== undefined && error.message ? error.message : error))
        }
      },
    },
    {
      // One-click isolation probe: build a throwaway session with the chosen
      // model and report whether the deployment default moved.
      path: `${PREFIX}/ai-probe`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        try {
          const body = await readJson(request)
          const result = typeof options.aiProbe === 'function' ? await options.aiProbe(body) : null
          if (result === null) {
            fail(response, 409, 'ai-unavailable', '宿主没有提供模型会话')
            return
          }
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 400, 'ai-probe-failed', String(error !== null && error !== undefined && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/context`,
      async handler(request, response, url) {
        if (!allows(request, response, 'GET')) return
        const sessionId = url.searchParams.get('session') ?? ''
        if (!/^[\w-]{1,80}$/.test(sessionId)) {
          fail(response, 400, 'invalid-session', '会话 id 不合法')
          return
        }
        const reading = typeof options.contextPressure === 'function'
          ? await options.contextPressure(sessionId)
          : null
        // C3 status-bar numbers are additive. They are read separately and a
        // failed read is swallowed here on purpose: a session whose log cannot
        // be opened must still answer its context pressure, and an old client
        // keeps ignoring the new fields.
        let status = null
        if (typeof options.sessionUsage === 'function') {
          try {
            status = await options.sessionUsage(sessionId)
          } catch {
            status = null
          }
        }
        const statusUsage = status !== null && status !== undefined
          && status.usage !== null && typeof status.usage === 'object'
          ? {
            input: Math.max(0, Number(status.usage.input) || 0),
            output: Math.max(0, Number(status.usage.output) || 0),
            total: Math.max(0, Number(status.usage.total) || 0),
            cacheRead: Math.max(0, Number(status.usage.cacheRead) || 0),
            cacheWrite: Math.max(0, Number(status.usage.cacheWrite) || 0),
          }
          : null
        const statusTurns = status !== null && status !== undefined && Number.isFinite(Number(status.turns))
          ? Math.max(0, Math.floor(Number(status.turns)))
          : 0
        const statusSteps = status !== null && status !== undefined && Number.isFinite(Number(status.steps))
          ? Math.max(0, Math.floor(Number(status.steps)))
          : 0
        const statusRate = status !== null && status !== undefined && Number.isFinite(Number(status.tokPerSec))
          && Number(status.tokPerSec) >= 0
          ? Number(status.tokPerSec)
          : null
        sendJson(response, 200, {
          ok: true,
          sessionId,
          context: reading === null ? null : {
            tokens: reading.tokens,
            window: reading.window,
            ratio: reading.ratio,
            source: reading.source,
          },
          usage: statusUsage,
          turns: statusTurns,
          steps: statusSteps,
          tokPerSec: statusRate,
        })
      },
    },
    {
      path: `${PREFIX}/digest`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        if (typeof options.digest !== 'function') {
          fail(response, 503, 'unavailable', '提纲生成不可用（缺少模型服务）')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        const match = resolveChapter(await catalog(), typeof record.bookId === 'string' ? record.bookId : '', typeof record.code === 'string' ? record.code.toLowerCase() : '')
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        const ids = Array.isArray(record.sessionIds)
          ? record.sessionIds.filter(id => typeof id === 'string' && /^[\w-]{1,80}$/.test(id)).slice(0, 50)
          : []
        if (ids.length === 0) {
          fail(response, 400, 'no-sessions', '这一章还没有可总结的会话')
          return
        }
        try {
          const result = await options.digest({
            book: match.book,
            chapter: match.chapter,
            sessionIds: ids,
            mode: typeof record.mode === 'string' && /^[\w-]{1,16}$/.test(record.mode) ? record.mode : 'all',
          })
          sendJson(response, 200, { ok: true, ...result })
        } catch (error) {
          fail(response, 502, 'digest-failed', String(error && error.message ? error.message : error))
        }
      },
    },
    {
      path: `${PREFIX}/links`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        if (links === undefined) {
          fail(response, 503, 'unavailable', '挂载存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        if (typeof record.sessionId !== 'string' || record.sessionId === '') {
          fail(response, 400, 'invalid-body', 'sessionId 缺失')
          return
        }
        // Only a chapter the catalog knows can be linked, so a typo cannot
        // create a placement the page would never render.
        const match = resolveChapter(await catalog(), typeof record.bookId === 'string' ? record.bookId : '', typeof record.code === 'string' ? record.code.toLowerCase() : '')
        if (match.ok !== true) {
          fail(response, match.code === 'unknown-chapter' ? 404 : 400, match.code, match.message)
          return
        }
        try {
          await links.add(record.sessionId, {
            bookId: match.book.id,
            code: match.chapter.code,
            mode: typeof record.mode === 'string' ? record.mode : 'qa',
            // Artifact-owned conversations name their product too: the title
            // carries it, but a long title is truncated and the link is then the
            // only surviving placement.
            artifact: typeof record.artifact === 'string' ? record.artifact : '',
          })
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        sendJson(response, 200, { ok: true, links: await links.list() })
      },
    },
    {
      path: `${PREFIX}/links/remove`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        if (links !== undefined && typeof record.sessionId === 'string' && record.sessionId !== '') {
          try {
            await links.remove(record.sessionId, typeof record.bookId === 'string' ? record.bookId : '', typeof record.code === 'string' ? record.code.toLowerCase() : '')
          } catch (error) {
            fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
            return
          }
        }
        sendJson(response, 200, { ok: true, links: links === undefined ? {} : await links.list() })
      },
    },
    {
      path: `${PREFIX}/pending`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        if (pending === undefined) {
          fail(response, 503, 'unavailable', 'pending 存储不可用')
          return
        }
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        if (typeof record.sessionId !== 'string' || record.sessionId === '') {
          fail(response, 400, 'invalid-body', 'sessionId 缺失')
          return
        }
        try {
          await pending.put(record.sessionId, record)
        } catch (error) {
          fail(response, 400, 'invalid-body', String(error && error.message ? error.message : error))
          return
        }
        await refreshChapterTools(record.sessionId)
        sendJson(response, 200, { ok: true, pending: await pending.list() })
      },
    },
    {
      path: `${PREFIX}/pending/remove`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const record = bodyRecord(body)
        if (pending !== undefined && typeof record.sessionId === 'string' && record.sessionId !== '') {
          await pending.remove(record.sessionId)
          await refreshChapterTools(record.sessionId)
        }
        sendJson(response, 200, { ok: true, pending: pending === undefined ? {} : await pending.list() })
      },
    },
    {
      path: `${PREFIX}/purge`,
      async handler(request, response) {
        if (!allows(request, response, 'POST')) return
        if (!isSameOrigin(request)) {
          fail(response, CROSS_ORIGIN.status, CROSS_ORIGIN.code, CROSS_ORIGIN.message)
          return
        }
        const result = typeof options.purge === 'function' ? await options.purge() : { purged: 0 }
        sendJson(response, 200, { ok: true, purged: result.purged })
      },
    },
    {
      path: `${PREFIX}/state`,
      async handler(request, response) {
        if (!allows(request, response, 'PUT', 'POST')) return
        const body = await mutationBody(request, response)
        if (body === undefined) return
        const state = await writeState(config.statePath, body)
        // Companion plugins may mirror the reading position; a listener must
        // never break the state write itself.
        if (typeof options.onState === 'function') {
          try {
            options.onState(state)
          } catch {
            // ignore a broken listener
          }
        }
        sendJson(response, 200, { ok: true, state })
      },
    },
  ]
}
