/**
 * C3: the chat status bar's data hook.
 *
 * The status line reads the existing `GET /pdfdesk/context` route; this module
 * only decides **when** to read it: once when the watched session changes, then
 * every two seconds while a turn is running, and once more whenever the
 * conversation's last row changes. That last trigger is what catches the turn's
 * settled events: they can land after the read taken the instant `running`
 * flipped false, and without it the step count stayed one behind. Responses
 * that arrive after the session changed or after the pane unmounted are
 * dropped, so a slow read can never paint one session's numbers onto another.
 *
 * No route, storage key or Host field is added here.
 *
 * @module dsh-pdf-workbench/client/features/chat/context
 */
import { request } from '../../shared/api.js'
import { useEffect, useRef, useState } from '../../shared/react.js'
import { chatStatusData } from './status-bar.js'

/** How often a running turn refreshes the line; idle sessions read once. */
export const CHAT_CONTEXT_POLL_MS = 2000

/**
 * The route suffix for one session's context payload.
 * @param {string} sessionId - the watched session.
 * @returns {string} `context?session=<encoded>`, or plain `context` without an id.
 */
export function chatContextQuery(sessionId) {
  const id = typeof sessionId === 'string' ? sessionId : ''
  return id === '' ? 'context' : `context?session=${encodeURIComponent(id)}`
}

/**
 * Read the context route for one session and normalize it for `ChatStatusBar`.
 *
 * A session change clears the previous numbers immediately; a failed poll keeps
 * the last good value rather than blanking a working line. The returned value
 * is already `chatStatusData`-shaped, but the component accepts a raw payload
 * too.
 *
 * @param {string | null | undefined} sessionId - the chat session, or empty when none is open.
 * @param {boolean} [running] - poll every `CHAT_CONTEXT_POLL_MS` while true.
 * @param {string} [messageKey] - the last row's key; a change reads once more,
 *   so a settled turn's numbers are not stuck at the pre-settle value.
 * @returns {ReturnType<typeof chatStatusData> | null} the view, or null before the first answer.
 */
export function useChatContext(sessionId, running, messageKey) {
  const id = typeof sessionId === 'string' ? sessionId : ''
  const poll = running === true
  // Only a new row's key changes here; a text delta keeps the same key, so a
  // streaming answer does not read the Host's whole log once per chunk. The
  // two-second poll stays the running-turn cadence.
  const tail = typeof messageKey === 'string' ? messageKey : ''
  const [data, setData] = useState(null)
  const watched = useRef('')

  useEffect(() => {
    if (id === '') {
      watched.current = ''
      setData(null)
      return undefined
    }
    // Switching conversations must not show the old session's tokens under the
    // new title while the first read is in flight.
    if (watched.current !== id) {
      watched.current = id
      setData(null)
    }
    let contextAlive = true
    let contextReading = false
    let contextTimer = null
    const readContextStatus = () => {
      // A slow Host must not stack polls: skip the tick while the last read is
      // still outstanding.
      if (contextReading) return
      contextReading = true
      request('GET', chatContextQuery(id))
        .then(payload => {
          if (contextAlive) setData(chatStatusData(payload))
        })
        .catch(() => {
          // A transient failure keeps the last good numbers; the next tick
          // retries while the turn is still running.
        })
        .then(() => {
          contextReading = false
        })
    }
    readContextStatus()
    if (poll) contextTimer = setInterval(readContextStatus, CHAT_CONTEXT_POLL_MS)
    return () => {
      contextAlive = false
      if (contextTimer !== null) clearInterval(contextTimer)
    }
  }, [id, poll, tail])

  return data
}
