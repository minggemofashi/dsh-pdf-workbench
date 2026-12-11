/**
 * The one place the browser half reads DSH's light/dark state and stamps it on
 * a Host page before that page becomes an iframe's `srcDoc`.
 *
 * The note pages are complete documents the Host renders: their stylesheet sits
 * in a sandboxed frame and cannot see the shell, so the frame has to be told
 * which palette the shell is showing. The Host answers `html[data-theme]` with
 * screen-only rules, so the client writes that one attribute and nothing else
 * about the page changes. `light` is written explicitly instead of left to the
 * page default: the attribute then always says what was decided, and a test can
 * tell "asked for light" from "never injected". The print dialog's own page is
 * not built through this module — printed notes stay on white paper.
 *
 * The theme service (`ctx.get('theme')`, an optional client service so older
 * shells keep working) is the source of truth when present. Those shells
 * project the same answer into `body[data-ds-dark-theme]` /
 * `html[data-ds-theme-source]`; the DOM is the fallback, exactly as
 * `features/settings/prefs.js` already reads it for paper mode.
 * @module dsh-pdf-workbench/client/shared/theme
 */
import { clientContext } from './plugin-context.js'
import { useEffect, useState } from './react.js'

    /** The attribute the Host stylesheet reads; the only page detail written. */
    const THEME_ATTRIBUTE = 'data-theme'

    /** The scheme the theme service reports, or '' when it is absent/incomplete. */
    function serviceScheme() {
      const ctx = clientContext
      if (ctx === null || ctx === undefined || typeof ctx.get !== 'function') return ''
      try {
        const service = ctx.get('theme')
        if (service === null || service === undefined || typeof service.getTheme !== 'function') return ''
        const snapshot = service.getTheme()
        const active = snapshot !== null && snapshot !== undefined ? snapshot.active : null
        const scheme = active !== null && active !== undefined ? active.colorScheme : ''
        return scheme === 'dark' || scheme === 'light' ? scheme : ''
      } catch {
        // A shell whose theme registry is not ready yet: the DOM witnesses
        // below still answer.
        return ''
      }
    }

    /**
     * Whether the shell's own markers say dark. Body's `data-ds-dark-theme` is
     * the current shell; an older shell publishes only `data-ds-theme-source`,
     * in which case the OS preference is the fallback.
     * @returns {boolean} true when the shell documents dark.
     */
    function domThemeDark() {
      if (typeof document === 'undefined' || document === null) return false
      if (document.body === null || document.body === undefined) return false
      const body = document.body
      if (typeof body.hasAttribute === 'function' && body.hasAttribute('data-ds-dark-theme')) return true
      const root = document.documentElement
      const sourced = root !== null && root !== undefined && typeof root.hasAttribute === 'function'
        && root.hasAttribute('data-ds-theme-source')
      if (!sourced && typeof window !== 'undefined' && window !== null && typeof window.matchMedia === 'function') {
        return window.matchMedia('(prefers-color-scheme: dark)').matches === true
      }
      return false
    }

    /**
     * Whether the shell is showing its dark palette. The theme service wins when
     * it can answer; the shell's DOM attributes are the fallback.
     * @returns {boolean} true for dark.
     */
    function readThemeDark() {
      const scheme = serviceScheme()
      if (scheme !== '') return scheme === 'dark'
      return domThemeDark()
    }

    /** The page's first real `<html …>` opening tag; a `<html` in text is not one. */
    const OPEN_HTML = /<html(?=[\s>])([^>]*)>/i

    /** One `data-theme` attribute as the Host or an earlier pass wrote it. */
    const DATA_THEME = /(^|\s)data-theme\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/i

    /**
     * Stamp the shell's scheme on a complete Host page.
     *
     * Only the first real `<html …>` tag changes: an existing `data-theme`
     * attribute is replaced (so the call is idempotent), `<body>` and every
     * other byte are untouched. A fragment with no `<html>` tag (a preview
     * fragment, an empty answer) comes back exactly as given.
     * @param {string} html - the Host document.
     * @param {boolean} dark - whether the shell is dark.
     * @returns {string} the document with `data-theme="light"` or `"dark"`.
     */
    function withDocumentTheme(html, dark) {
      const page = typeof html === 'string' ? html : ''
      const open = OPEN_HTML.exec(page)
      if (open === null) return page
      const scheme = dark === true ? 'dark' : 'light'
      const attrs = open[1].replace(DATA_THEME, '').replace(/\/\s*$/, '')
      return `${page.slice(0, open.index)}<html${attrs} ${THEME_ATTRIBUTE}="${scheme}">${page.slice(open.index + open[0].length)}`
    }

    /**
     * Hear about every way the shell can flip its palette: the service's own
     * `theme/change`, the OS preference (only an older shell relies on it), and
     * the two DOM attributes the shell updates. Each witness re-reads
     * {@link readThemeDark}; the disposer removes all of them.
     * @param {(dark: boolean) => void} listener - called with the new state.
     * @returns {() => void} the unsubscribe.
     */
    function subscribeThemeDark(listener) {
      if (typeof listener !== 'function') return () => {}
      const disposers = []
      const ctx = clientContext
      if (ctx !== null && ctx !== undefined && typeof ctx.on === 'function') {
        try {
          const off = ctx.on('theme/change', () => listener(readThemeDark()))
          if (typeof off === 'function') disposers.push(off)
        } catch {
          // no theme service in this shell: the DOM witnesses below still fire
        }
      }
      if (typeof window !== 'undefined' && window !== null && typeof window.matchMedia === 'function') {
        try {
          const media = window.matchMedia('(prefers-color-scheme: dark)')
          if (media !== null && media !== undefined && typeof media.addEventListener === 'function') {
            const onMedia = () => listener(readThemeDark())
            media.addEventListener('change', onMedia)
            disposers.push(() => media.removeEventListener('change', onMedia))
          }
        } catch {
          // a matchMedia that cannot attach a listener is not a theme source
        }
      }
      if (typeof document !== 'undefined' && document !== null && typeof MutationObserver === 'function') {
        const body = document.body
        const root = document.documentElement
        const observer = new MutationObserver(() => listener(readThemeDark()))
        if (body !== null && body !== undefined) {
          observer.observe(body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
        }
        if (root !== null && root !== undefined) {
          observer.observe(root, { attributes: true, attributeFilter: ['data-ds-theme-source'] })
        }
        disposers.push(() => observer.disconnect())
      }
      return () => {
        for (const dispose of disposers) {
          try {
            dispose()
          } catch {
            // already gone
          }
        }
      }
    }

    /**
     * The shell's palette as React state. Every note surface that renders a
     * sandboxed Host page calls this once and hands `dark` down to its frames.
     * @returns {boolean} true while the shell is dark.
     */
    function useThemeDark() {
      const [dark, setDark] = useState(readThemeDark)
      useEffect(() => {
        const off = subscribeThemeDark(setDark)
        // The theme may have flipped between the first render and the
        // observers being attached, so take one fresh reading.
        setDark(readThemeDark())
        return off
      }, [])
      return dark
    }

export {
  readThemeDark,
  subscribeThemeDark,
  useThemeDark,
  withDocumentTheme,
}
