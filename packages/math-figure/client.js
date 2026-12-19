/**
 * dsh-math-figure · optional browser bridge.
 *
 * The illustration workbench is a self-contained page served by this add-on at
 * `/math-figure/ui`. The workbench's note page cannot host the editor (it runs
 * in a sandboxed iframe), so this tiny bridge mounts one app-level overlay on
 * demand, forwards the pressed extension action to that page and refreshes an
 * open note when the page reports a successful insertion or removed blocks.
 */
window.__ModuleLoader__.load({
  id: 'dsh-math-figure',
  factory(require) {
    const OVERLAY_ID = 'dsh-math-figure-overlay'
    const FRAME_ID = 'dsh-math-figure-frame'
    const EXTENSION_EVENT = 'pdfdesk:extension-action'
    const NOTEBOOK_CHANGED_EVENT = 'pdfdesk:notebook-changed'
    const THEME_MESSAGE = 'pdfdesk-ext:theme'
    // D3 (2026-12-19): the host's generic add-on tab bridge. When it is present
    // the mindmap opens as a workspace tab; an older host without the bridge
    // keeps the old overlay behavior below unchanged.
    const ADDON_TABS_GLOBAL = '__pdfdeskAddonTabs'
    const ADDON_TAB_NAME = 'math-figure:mindmap'
    const ADDON_TAB_LABEL = '思维导图'
    const ADDON_TAB_MESSAGE_TYPE = 'pdfdesk-ext:mindmap'
    const MINDMAP_ACTION = 'ext-math-figure-mindmap'
    const OPEN_MINDMAP_TAB_MESSAGE = 'pdfdesk-ext:open-mindmap-tab'
    // Bounded retries for a host whose main client plugin applies after this
    // one: the bridge may not exist at apply time yet.
    const TAB_REGISTRATION_RETRY_MS = [0, 100, 300, 800, 1500, 3000]

    /**
     * The page the mindmap tab loads: the chapter's Atlas page, with the theme
     * the host asked for. Opening it never generates anything — the page's own
     * button does that.
     * @param {{ bookId?: string, code?: string, theme?: string }} params - the chapter and scheme.
     * @returns {string} the same-origin `/math-figure/map` URL.
     */
    function mindmapTabUrl(params) {
      const value = params !== null && params !== undefined && typeof params === 'object' ? params : {}
      const book = typeof value.bookId === 'string' ? value.bookId : ''
      const code = typeof value.code === 'string' ? value.code : ''
      const theme = value.theme === 'dark' ? 'dark' : 'light'
      const section = typeof value.sectionId === 'string' ? value.sectionId.trim() : ''
      return '/math-figure/map?book=' + encodeURIComponent(book)
        + '&code=' + encodeURIComponent(code)
        + (section === '' ? '' : '&section=' + encodeURIComponent(section))
        + '&theme=' + theme
    }

    /** The one provider this companion registers with the host. */
    const MINDMAP_TAB_PROVIDER = Object.freeze({
      name: ADDON_TAB_NAME,
      label: ADDON_TAB_LABEL,
      messageType: ADDON_TAB_MESSAGE_TYPE,
      urlOf: mindmapTabUrl,
    })

    /** The host bridge, when this host has one. @returns {object|null} */
    function addonTabsBridge() {
      if (typeof window === 'undefined' || window === null) return null
      const bridge = window[ADDON_TABS_GLOBAL]
      if (bridge === null || typeof bridge !== 'object') return null
      if (typeof bridge.register !== 'function') return null
      return bridge
    }

    /**
     * The shell's current scheme, read the same way the reader's own
     * `shared/theme.js` does: the optional `theme` service wins, the shell's
     * body attribute is the fallback, and an older shell without either
     * attribute follows the OS preference. Never throws.
     * @returns {boolean} true when the shell is showing its dark palette.
     */
    function shellThemeDark(ctx) {
      try {
        if (ctx !== null && ctx !== undefined && typeof ctx.get === 'function') {
          const service = ctx.get('theme')
          if (service !== null && service !== undefined && typeof service.getTheme === 'function') {
            const snapshot = service.getTheme()
            const active = snapshot !== null && snapshot !== undefined ? snapshot.active : null
            const scheme = active !== null && active !== undefined ? active.colorScheme : ''
            if (scheme === 'dark' || scheme === 'light') return scheme === 'dark'
          }
        }
      } catch {
        // theme registry not ready: the DOM witnesses below still answer
      }
      if (typeof document !== 'undefined' && document !== null
        && document.body !== null && document.body !== undefined
        && typeof document.body.hasAttribute === 'function'
        && document.body.hasAttribute('data-ds-dark-theme')) return true
      const root = typeof document !== 'undefined' && document !== null ? document.documentElement : null
      const sourced = root !== null && root !== undefined && typeof root.hasAttribute === 'function'
        && root.hasAttribute('data-ds-theme-source')
      if (!sourced && typeof window !== 'undefined' && window !== null && typeof window.matchMedia === 'function') {
        try { return window.matchMedia('(prefers-color-scheme: dark)').matches === true } catch { /* fall through */ }
      }
      return false
    }

    /** @returns {HTMLElement|null} the overlay element when one was mounted. */
    function overlayOf() {
      return typeof document === 'undefined' ? null : document.getElementById(OVERLAY_ID)
    }

    /**
     * Build the single lazy overlay. Everything is done through DOM APIs; no
     * markup from a note or a companion ever reaches innerHTML here.
     * @returns {{ overlay: HTMLElement, frame: HTMLIFrameElement }} the elements.
     */
    function mountOverlay() {
      const overlay = document.createElement('div')
      overlay.id = OVERLAY_ID
      overlay.style.cssText = [
        'position:fixed', 'inset:0', 'z-index:2147482500', 'display:none',
        'background:rgba(15,23,42,.38)', 'backdrop-filter:blur(2px)',
        'align-items:center', 'justify-content:center', 'padding:24px', 'box-sizing:border-box',
      ].join(';')
      const frame = document.createElement('iframe')
      frame.id = FRAME_ID
      frame.title = '数学插图'
      frame.setAttribute('allow', 'clipboard-write')
      frame.style.cssText = [
        'width:min(1240px,96vw)', 'height:min(860px,92vh)', 'border:0',
        'border-radius:14px', 'background:#f4f5f7', 'box-shadow:0 24px 80px rgba(15,23,42,.28)',
      ].join(';')
      frame.dataset.loaded = 'false'
      overlay.appendChild(frame)
      document.body.appendChild(overlay)
      return { overlay, frame }
    }

    /**
     * Install the bridge once for this client plugin.
     * @returns {() => void} cleanup.
     */
    function installBridge(ctx) {
      /** @type {{ overlay: HTMLElement, frame: HTMLIFrameElement } | null} */
    let mounted = null
    let pending = null
    let pendingSection = ''
      let lastFocus = null
      let themeDark = shellThemeDark(ctx)
      let themeObserver = null
      let themeOff = null
      let themeMediaOff = null
      // The host add-on tab registration this bridge owns: `{ bridge, off }`.
      let tabRegistration = null
      let tabRetryTimer = null

      /**
       * Make sure this companion's provider is registered on the current host
       * bridge. Called at apply and again from every open path, so a host that
       * loads its main plugin later still gets the tab provider. Never throws.
       * @returns {object|null} the host bridge when one is available.
       */
      const syncTabProvider = () => {
        const bridge = addonTabsBridge()
        if (bridge === null) return null
        if (tabRegistration !== null && tabRegistration.bridge === bridge) return bridge
        if (tabRegistration !== null && typeof tabRegistration.off === 'function') {
          try { tabRegistration.off() } catch { /* the old bridge is gone */ }
        }
        let off = null
        try { off = bridge.register(MINDMAP_TAB_PROVIDER) } catch { off = null }
        tabRegistration = { bridge, off: typeof off === 'function' ? off : null }
        return bridge
      }

      /**
       * The deferred registration attempt. The main plugin installs the bridge
       * in its own apply; whichever plugin loads first, the provider lands as
       * soon as the bridge exists.
       * @param {number} attempt - index into {@link TAB_REGISTRATION_RETRY_MS}.
       * @returns {void}
       */
      const retryTabRegistration = attempt => {
        if (syncTabProvider() !== null) return
        if (attempt >= TAB_REGISTRATION_RETRY_MS.length) return
        if (typeof window.setTimeout !== 'function') return
        tabRetryTimer = window.setTimeout(() => {
          tabRetryTimer = null
          retryTabRegistration(attempt + 1)
        }, TAB_REGISTRATION_RETRY_MS[attempt])
      }

      /**
       * Open (or focus) this chapter's mindmap workspace tab through the host
       * bridge. Returns false when there is no usable bridge (old host, wrong
       * shape) or the request was refused, so the caller can fall back to the
       * old overlay.
       * @param {*} bookId - canonical book id.
       * @param {*} code - canonical chapter code.
       * @returns {boolean} true when the host accepted the tab open.
       */
      const openMindmapTab = (bookId, code, sectionId) => {
        const book = typeof bookId === 'string' ? bookId.trim() : ''
        const chapter = typeof code === 'string' ? code.trim() : ''
        if (book === '' || chapter === '') return false
        const bridge = syncTabProvider()
        if (bridge === null || typeof bridge.openTab !== 'function') return false
        try {
          const section = typeof sectionId === 'string' ? sectionId.trim() : ''
          return bridge.openTab({
            name: ADDON_TAB_NAME,
            bookId: book,
            code: chapter,
            ...(section === '' ? {} : { sectionId: section }),
          }) !== false
        } catch {
          return false
        }
      }

      // Register right away when the host is already up; otherwise a bounded
      // retry catches the main plugin's later apply.
      retryTabRegistration(0)

      const postTheme = () => {
        if (mounted === null || mounted.frame.contentWindow === null) return
        mounted.frame.contentWindow.postMessage({ type: THEME_MESSAGE, payload: { dark: themeDark } }, window.location.origin)
      }

      // `force` is for moments when the frame must hear the state even if it
      // did not change: right after load and whenever the overlay is reopened.
      const syncTheme = force => {
        const next = shellThemeDark(ctx)
        const changed = next !== themeDark
        themeDark = next
        if (mounted !== null) {
          mounted.frame.style.background = themeDark ? '#10151c' : '#f4f5f7'
        }
        if (force || changed) postTheme()
      }

      // DSH publishes its live scheme on body[data-ds-dark-theme] and
      // (older shells) html[data-ds-theme-source]; the theme service also
      // fires theme/change. Witness all of them, exactly like shared/theme.js.
      if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document !== null) {
        const observer = new MutationObserver(() => syncTheme(false))
        if (document.body !== null && document.body !== undefined) {
          observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
        }
        const root = document.documentElement
        if (root !== null && root !== undefined) {
          observer.observe(root, { attributes: true, attributeFilter: ['data-ds-theme-source'] })
        }
        themeObserver = observer
      }
      if (ctx !== null && ctx !== undefined && typeof ctx.on === 'function') {
        try {
          const off = ctx.on('theme/change', () => syncTheme(false))
          if (typeof off === 'function') themeOff = off
        } catch {
          // no theme service in this shell: the DOM witnesses still fire
        }
      }
      if (typeof window !== 'undefined' && window !== null && typeof window.matchMedia === 'function') {
        try {
          const media = window.matchMedia('(prefers-color-scheme: dark)')
          if (media !== null && media !== undefined && typeof media.addEventListener === 'function') {
            const onMedia = () => syncTheme(false)
            media.addEventListener('change', onMedia)
            themeMediaOff = () => media.removeEventListener('change', onMedia)
          }
        } catch {
          // a matchMedia that cannot attach a listener is not a theme source
        }
      }

      const notifyFrame = detail => {
        if (mounted === null || mounted.frame.contentWindow === null) return
        mounted.frame.contentWindow.postMessage({ type: 'pdfdesk-ext:open', payload: detail }, window.location.origin)
      }

      const openOverlay = detail => {
        if (mounted === null) mounted = mountOverlay()
        syncTheme(false)
        lastFocus = document.activeElement
        mounted.overlay.style.display = 'flex'
        pending = detail
        pendingSection = typeof detail.sectionId === 'string' ? detail.sectionId.trim() : ''
        const frame = mounted.frame
        // The workbench owns the keyboard while it is open: its preview
        // shortcuts and inputs live in this frame, so an action pressed on a
        // note card must hand focus to the panel instead of leaving it on the
        // parent document (where the pane's own shortcuts would keep firing).
        const focusFrame = () => {
          try {
            frame.focus({ preventScroll: true })
          } catch {
            try { frame.focus() } catch { /* Focus is a convenience, never the open path. */ }
          }
        }
        if (frame.dataset.loaded === 'true') {
          syncTheme(true)
          notifyFrame(pending)
          pending = null
          focusFrame()
          return
        }
        if (frame.dataset.started !== 'true') {
          frame.dataset.started = 'true'
          frame.src = '/math-figure/ui'
          frame.addEventListener('load', () => {
            frame.dataset.loaded = 'true'
            syncTheme(true)
            if (pending !== null) {
              notifyFrame(pending)
              pending = null
            }
            focusFrame()
          }, { once: true })
        }
        focusFrame()
      }

      const closeOverlay = () => {
        if (mounted !== null) mounted.overlay.style.display = 'none'
        if (lastFocus !== null && typeof lastFocus.focus === 'function') {
          try { lastFocus.focus() } catch { /* The original control may be gone. */ }
        }
      }

      const onExtensionAction = event => {
        const detail = event !== null && typeof event === 'object' ? event.detail : null
        const action = detail !== null && typeof detail === 'object' && typeof detail.action === 'string' ? detail.action : ''
        if (!action.startsWith('ext-math-figure-')) return
        const bookId = typeof detail.bookId === 'string' ? detail.bookId : ''
        const code = typeof detail.code === 'string' ? detail.code : ''
        const sectionId = typeof detail.sectionId === 'string' ? detail.sectionId : ''
        // D3: 「本章思维导图」 now opens the chapter's Atlas page in a workspace
        // tab (never generates). An old host without the bridge keeps the old
        // overlay path, and every other action is unchanged.
        if (action === MINDMAP_ACTION && openMindmapTab(bookId, code, sectionId)) {
          // The tab is now the visible place; an old preview still open from
          // an earlier press gets out of its way.
          closeOverlay()
          return
        }
        openOverlay({
          action,
          bookId,
          code,
          sectionId,
          address: typeof detail.address === 'string' ? detail.address : '',
          text: typeof detail.text === 'string' ? detail.text : '',
          figureId: typeof detail.figureId === 'string' ? detail.figureId : '',
        })
      }

      const onMessage = event => {
        if (mounted === null || event.source !== mounted.frame.contentWindow) return
        const data = event.data !== null && typeof event.data === 'object' ? event.data : null
        if (data === null) return
        // D3: the old preview's 「在标签中打开」 button asks for the same
        // chapter's mindmap tab. With a host bridge the tab opens and the
        // overlay gets out of its way; without one the press is a no-op (the
        // old preview itself stays open and usable).
        if (data.type === OPEN_MINDMAP_TAB_MESSAGE) {
          const bookId = typeof data.bookId === 'string' ? data.bookId : ''
          const code = typeof data.code === 'string' ? data.code : ''
          const sectionId = typeof data.sectionId === 'string' ? data.sectionId
            : (mounted !== null && pendingSection !== '' ? pendingSection : '')
          if (openMindmapTab(bookId, code, sectionId)) closeOverlay()
          return
        }
        if (data.type === 'pdfdesk-ext:close') {
          closeOverlay()
          return
        }
        // `inserted` announces a new figure block; `changed` also covers the
        // figure blocks removed when an inserted figure is deleted from the
        // gallery. Both mean "an open note in this chapter should re-read".
        if (data.type === 'pdfdesk-ext:inserted' || data.type === 'pdfdesk-ext:changed') {
          const detail = data.payload !== null && typeof data.payload === 'object' ? data.payload : {}
          if (typeof detail.bookId !== 'string' || typeof detail.code !== 'string') return
          window.dispatchEvent(new CustomEvent(NOTEBOOK_CHANGED_EVENT, {
            detail: {
              bookId: detail.bookId,
              code: detail.code,
              address: typeof detail.address === 'string' ? detail.address : '',
              source: 'math-figure',
            },
          }))
        }
      }

      const onKeyDown = event => {
        if (event.key === 'Escape' && mounted !== null && mounted.overlay.style.display !== 'none') closeOverlay()
      }

      window.addEventListener(EXTENSION_EVENT, onExtensionAction)
      window.addEventListener('message', onMessage)
      window.addEventListener('keydown', onKeyDown)
      return () => {
        window.removeEventListener(EXTENSION_EVENT, onExtensionAction)
        window.removeEventListener('message', onMessage)
        window.removeEventListener('keydown', onKeyDown)
        if (tabRetryTimer !== null && typeof window.clearTimeout === 'function') {
          try { window.clearTimeout(tabRetryTimer) } catch { /* already gone */ }
        }
        tabRetryTimer = null
        if (tabRegistration !== null && typeof tabRegistration.off === 'function') {
          try { tabRegistration.off() } catch { /* the host bridge is gone */ }
        }
        tabRegistration = null
        if (themeObserver !== null) themeObserver.disconnect()
        if (typeof themeOff === 'function') {
          try { themeOff() } catch { /* already gone */ }
        }
        if (typeof themeMediaOff === 'function') {
          try { themeMediaOff() } catch { /* already gone */ }
        }
        if (mounted !== null) mounted.overlay.remove()
        mounted = null
      }
    }

    return {
      name: 'dsh-math-figure',
      inject: [],
      apply(ctx) {
        if (typeof window === 'undefined' || typeof document === 'undefined') return
        const dispose = installBridge(ctx)
        if (ctx !== null && ctx !== undefined && typeof ctx.effect === 'function') {
          ctx.effect(() => dispose, 'math-figure: illustration overlay')
        }
      },
    }
  },
})
