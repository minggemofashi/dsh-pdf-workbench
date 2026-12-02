/**
 * dsh-study-clock · Host half.
 *
 * Two responsibilities:
 *  1. companion contracts — read where the user is reading through the
 *     optional `pdfdesk.reading()` service, and expose
 *     `studyClock.summaryFor(book)` so the reader can show focus time;
 *  2. records — append-only sessions/segments, daily totals, and the
 *     multi-window lease.
 *
 * Rendering lives in `client.js`.
 *
 * @module dsh-study-clock
 */
import {
  appendEvent,
  lease,
  loadEvents,
  ensureDir,
  readLease,
  replay,
  aggregate,
  streak,
  summaryForBook,
  todaySnapshot,
} from './store.js'

const PREFIX = '/study-clock'
const VERSION = '0.2.0'

/** Routes must be reachable from the local browser only. */
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/** Largest JSON body the clock accepts. */
const MAX_BODY = 64 * 1024

function isLoopback(request) {
  const address = String(request?.remoteAddress ?? request?.socket?.remoteAddress ?? '')
  return LOOPBACK.has(address)
}

function json(response, status, payload) {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(Buffer.byteLength(body)),
  })
  response.end(body)
}

async function readBody(request) {
  let size = 0
  const chunks = []
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY) return null
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function normalizeReading(value) {
  if (value === null || value === undefined || typeof value !== 'object') return null
  const book = value.book !== null && typeof value.book === 'object' ? value.book : null
  const chapter = value.chapter !== null && typeof value.chapter === 'object' ? value.chapter : null
  if (book === null && chapter === null) return null
  const page = Number(value.page)
  return {
    book: book === null ? null : { id: String(book.id ?? ''), title: String(book.title ?? '') },
    chapter: chapter === null ? null : { code: String(chapter.code ?? ''), title: String(chapter.title ?? '') },
    page: Number.isFinite(page) && page > 0 ? Math.round(page) : 0,
    at: Number.isFinite(Number(value.at)) ? Number(value.at) : 0,
  }
}

export const inject = ['webServer']

/**
 * Register the companion routes and the read-only summary service.
 * @param {import('@deepseek-ai/cordis').Context} ctx plugin context.
 */
export function apply(ctx) {
  function reading() {
    try {
      const desk = ctx.get('pdfdesk')
      if (desk === undefined || desk === null || typeof desk.reading !== 'function') return null
      return normalizeReading(desk.reading())
    } catch {
      return null
    }
  }

  // The reader consumes this through `ctx.get('studyClock')`. A null summary
  // means "this book has no recorded sessions yet".
  ctx.provide('studyClock', {
    /** @param {string} bookId book id. @returns {Promise<object|null>} totals. */
    summaryFor(bookId) {
      if (typeof bookId !== 'string' || bookId === '') return Promise.resolve(null)
      return summaryForBook(bookId).catch(() => null)
    },
  })

  /**
   * @param {import('node:http').IncomingMessage} request the HTTP request.
   * @param {import('node:http').ServerResponse} response the HTTP response.
   */
  const handler = async (request, response) => {
    try {
      const connection = ctx.get('connection')
      if (connection !== undefined && connection !== null && typeof connection.requestRejection === 'function') {
        const rejection = connection.requestRejection(request)
        if (rejection !== undefined) {
          response.statusCode = rejection
          response.end()
          return
        }
      }
      if (!isLoopback(request)) {
        json(response, 403, { ok: false, error: 'forbidden' })
        return
      }
      const url = new URL(request.url ?? '/', 'http://localhost')
      const path = url.pathname.replace(/\/+$/, '')
      const method = String(request.method ?? 'GET').toUpperCase()

      if (path === `${PREFIX}/health`) {
        json(response, 200, { ok: true, version: VERSION })
        return
      }

      if (path === `${PREFIX}/reading` && method === 'GET') {
        json(response, 200, { ok: true, reading: reading() })
        return
      }

      if (path === `${PREFIX}/state` && method === 'GET') {
        const [current, snapshot] = await Promise.all([readLease(), todaySnapshot()])
        json(response, 200, {
          ok: true,
          lease: current,
          today: {
            netReadingSec: Math.round(snapshot.today.netReadingMs / 1000),
            awaySec: Math.round((snapshot.today.awayVisibleMs + snapshot.today.awayHiddenMs) / 1000),
            pomodoros: snapshot.today.pomodoros,
            interrupted: snapshot.today.interrupted,
          },
          streakDays: snapshot.streakDays,
        })
        return
      }

      if (path === `${PREFIX}/lease` && method === 'POST') {
        const body = await readBody(request)
        if (body === null) {
          json(response, 400, { ok: false, error: 'bad-body' })
          return
        }
        const owner = typeof body.owner === 'string' ? body.owner.slice(0, 80) : ''
        const id = typeof body.id === 'string' ? body.id.slice(0, 80) : ''
        const action = body.action === 'release' ? 'release' : body.action === 'renew' ? 'renew' : 'acquire'
        const result = await lease(owner, id, action)
        json(response, 200, { ok: true, granted: result.ok, lease: result.lease })
        return
      }

      if (path === `${PREFIX}/events` && method === 'POST') {
        const body = await readBody(request)
        if (body === null) {
          json(response, 400, { ok: false, error: 'bad-body' })
          return
        }
        const list = Array.isArray(body.events) ? body.events : body.event !== undefined ? [body.event] : []
        const accepted = []
        await ensureDir()
        for (const event of list.slice(0, 200)) {
          if (event === null || typeof event !== 'object') continue
          if (typeof event.type !== 'string' || typeof event.id !== 'string') continue
          const clean = {
            type: event.type,
            id: event.id.slice(0, 80),
            at: Number(event.at) || 0,
            kind: typeof event.kind === 'string' ? event.kind : undefined,
            from: Number(event.from) || 0,
            to: Number(event.to) || 0,
            outcome: typeof event.outcome === 'string' ? event.outcome : undefined,
            plan: event.plan !== null && typeof event.plan === 'object' ? event.plan : undefined,
            book: event.book !== null && typeof event.book === 'object' ? event.book : undefined,
            chapter: event.chapter !== null && typeof event.chapter === 'object' ? event.chapter : undefined,
          }
          await appendEvent(clean)
          accepted.push(clean.type)
        }
        json(response, 200, { ok: true, accepted: accepted.length })
        return
      }

      if (path === `${PREFIX}/days` && method === 'GET') {
        const snapshot = await todaySnapshot()
        const days = {}
        for (const [day, value] of Object.entries(snapshot.days)) {
          days[day] = { minutes: Math.round(value.netReadingMs / 60000), pomodoros: value.pomodoros }
        }
        json(response, 200, { ok: true, days, streakDays: snapshot.streakDays })
        return
      }

      if (path === `${PREFIX}/summary` && method === 'GET') {
        const bookId = url.searchParams.get('book') ?? ''
        json(response, 200, { ok: true, summary: await summaryForBook(bookId) })
        return
      }

      if (path === `${PREFIX}/export` && method === 'GET') {
        const events = await loadEvents()
        const { days, books } = aggregate(replay(events))
        json(response, 200, { ok: true, version: 1, exportedAt: Date.now(), events, days, books })
        return
      }

      json(response, 404, { ok: false, error: 'not-found' })
    } catch (error) {
      try {
        json(response, 500, { ok: false, error: String(error && error.message ? error.message : error) })
      } catch {
        // The socket may already be gone.
      }
    }
  }

  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: PREFIX, handler }), 'study-clock: routes')
}
