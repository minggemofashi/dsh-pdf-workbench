/**
 * The mindmap reading-style preference: `focus` (C 聚焦图谱, the default) or
 * `rail` (A 轨道图). This is independent of light/dark, which follows DSH.
 *
 * @module dsh-pdf-workbench/client/shared/mindmap-style
 */
import { MINDMAP_STYLE_KEY } from './storage-keys.js'
import { useEffect, useState } from './react.js'

/** Event fired in this window after a style preference is written. */
const MINDMAP_STYLE_EVENT = 'pdfdesk:mindmap-style'

/** Allowed values, in display order. */
const MINDMAP_STYLES = Object.freeze(['focus', 'rail'])

/**
 * Normalize any stored or requested value; unknown values read as the C
 * default so old/malformed profiles need no migration.
 * @param {unknown} value
 * @returns {'focus'|'rail'}
 */
function normalizeMindmapStyle(value) {
  return value === 'rail' ? 'rail' : 'focus'
}

/** @returns {'focus'|'rail'} the remembered style (defaults to `focus`). */
function readMindmapStyle() {
  try {
    return normalizeMindmapStyle(window.localStorage.getItem(MINDMAP_STYLE_KEY))
  } catch {
    return 'focus'
  }
}

/**
 * Persist the style and notify other surfaces in this window.
 * @param {unknown} value
 * @returns {'focus'|'rail'} the stored normalized value.
 */
function writeMindmapStyle(value) {
  const next = normalizeMindmapStyle(value)
  try {
    window.localStorage.setItem(MINDMAP_STYLE_KEY, next)
  } catch {
    // Storage unavailable: this visit still uses the returned value.
  }
  try {
    window.dispatchEvent(new CustomEvent(MINDMAP_STYLE_EVENT, { detail: next }))
  } catch {
    // Older test shims may lack CustomEvent; the next read still works.
  }
  return next
}

/**
 * Subscribe to local writes and storage events from another window.
 * @param {(style: 'focus'|'rail') => void} listener
 * @returns {() => void}
 */
function subscribeMindmapStyle(listener) {
  if (typeof listener !== 'function') return () => {}
  const onLocal = event => listener(normalizeMindmapStyle(event?.detail))
  const onStorage = event => {
    if (event !== null && event !== undefined && event.key !== null && event.key !== undefined && event.key !== MINDMAP_STYLE_KEY) return
    listener(readMindmapStyle())
  }
  window.addEventListener(MINDMAP_STYLE_EVENT, onLocal)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(MINDMAP_STYLE_EVENT, onLocal)
    window.removeEventListener('storage', onStorage)
  }
}

/** React hook used by the addon stage; re-renders when the preference changes. */
function useMindmapStyle() {
  const [style, setStyle] = useState(readMindmapStyle)
  useEffect(() => subscribeMindmapStyle(next => setStyle(normalizeMindmapStyle(next))), [])
  return style
}

export {
  MINDMAP_STYLE_EVENT,
  MINDMAP_STYLES,
  normalizeMindmapStyle,
  readMindmapStyle,
  writeMindmapStyle,
  subscribeMindmapStyle,
  useMindmapStyle,
}
