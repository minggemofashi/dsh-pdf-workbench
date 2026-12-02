/**
 * The small chrome both reader panes share: the paper-mode icons, the tool
 * labels, the diagnostics hook and its panel, the host-menu fallback, and the
 * side preview's title bar.
 * @module dsh-pdf-workbench/client/features/reader/chrome
 */

import { KitButton } from '../../shared/kit.js'
import { DIAG_KEY } from '../../shared/storage-keys.js'
import { format, useT } from '../../shared/locale.js'
import { h, useEffect, useState } from '../../shared/react.js'
import { sideTarget } from '../../shared/side-panel.js'

    /** Icons for the reader's paper-mode button (sun while inverted). */
    const PAPER_ICON_MOON = 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z'

    const PAPER_ICON_SUN = 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M18.4 5.6l1.4-1.4M4.2 19.8l1.4-1.4'

    /** Locale label for each rail tool, used by the hover settings panel. */
    const TOOL_LABELS = {
      hand: 'annotHand',
      select: 'annotSelect',
      pen: 'annotPen',
      erase: 'annotErase',
      text: 'annotText',
      question: 'questionTool',
      mask: 'overlayToggle',
      line: 'shapeLine',
      arrow: 'shapeArrow',
      rect: 'shapeRect',
      diamond: 'shapeDiamond',
      ellipse: 'shapeEllipse',
    }

    /**
     * Development-only readout: Ctrl+Alt+D toggles a small overlay that shows
     * which page every layer thinks it is on. The preference is persisted so a
     * reload keeps it on while a bug is being chased; end users never see it.
     * @returns {boolean} whether the overlay is on.
     */
    function useDiag() {
      const [on, setOn] = useState(() => {
        try {
          return window.localStorage.getItem(DIAG_KEY) === '1'
        } catch {
          return false
        }
      })
      useEffect(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
        const onKeyDown = event => {
          if (event.ctrlKey !== true || event.altKey !== true || String(event.key).toLowerCase() !== 'd') return
          event.preventDefault()
          event.stopPropagation()
          let now = false
          try {
            now = window.localStorage.getItem(DIAG_KEY) === '1'
            window.localStorage.setItem(DIAG_KEY, now ? '0' : '1')
          } catch {
            // storage unavailable: the toggle still works for this render
          }
          setOn(!now)
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [])
      return on
    }

    /**
     * The diagnostic overlay: one line per fact, in the order the views resolve
     * them. Pointer events pass through, so it can never block the page.
     * @param {{ lines: string[] }} props - the lines to show.
     * @returns {import('react').ReactElement} the readout.
     */
    function DiagPanel(props) {
      return h('pre', { className: 'md-hud', 'aria-hidden': true }, props.lines.join('\n'))
    }

    /**
     * The preview's own action list, used only when the host's shared context
     * menu service is not mounted: same rows, same callbacks, so every action
     * stays reachable instead of a dead right-click. Groups expand in place.
     * @param {{ x: number, y: number, rows: Array<object>, onClose: Function }} props - position and rows.
     * @returns {import('react').ReactElement} the menu.
     */
    function FallbackMenu(props) {
      const [openGroup, setOpenGroup] = useState('')
      useEffect(() => {
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          props.onClose()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [props.onClose])
      const view = typeof window === 'undefined' ? { width: 0, height: 0 } : { width: window.innerWidth, height: window.innerHeight }
      const left = Math.max(8, Math.min(props.x, view.width - 230))
      const top = Math.max(8, Math.min(props.y, view.height - 340))
      const run = row => {
        if (row.disabled === true || typeof row.run !== 'function') return
        props.onClose()
        row.run()
      }
      return h('div', {
        className: 'md-fallback-backdrop',
        onClick: props.onClose,
        onContextMenu: event => { event.preventDefault(); props.onClose() },
      },
        h('div', {
          className: 'md-fallback-menu',
          role: 'menu',
          style: { left: `${left}px`, top: `${top}px` },
          onClick: event => event.stopPropagation(),
        },
          props.rows.map(row => {
            if (Array.isArray(row.children) && row.children.length > 0) {
              const open = openGroup === row.id
              return h('div', { key: row.id, className: 'md-fallback-group' },
                h(KitButton, {
                  type: 'button',
                  className: 'md-fallback-row md-fallback-parent',
                  'aria-expanded': open ? 'true' : 'false',
                  onClick: () => setOpenGroup(open ? '' : row.id),
                }, `${row.label} ${open ? '▾' : '▸'}`),
                open
                  ? h('div', { className: 'md-fallback-children' }, row.children.map(child => h(KitButton, {
                    key: child.id,
                    type: 'button',
                    className: 'md-fallback-row',
                    disabled: child.disabled === true,
                    onClick: () => run(child),
                  }, child.label)))
                  : null)
            }
            return h(KitButton, {
              key: row.id,
              type: 'button',
              className: 'md-fallback-row',
              disabled: row.disabled === true,
              onClick: () => run(row),
            }, row.label)
          })))
    }

    /**
     * The tab chip: the chapter this preview shows.
     * @param {{ useTabInfo: Function }} props - the slot's tab information hook.
     * @returns {import('react').ReactNode} the chip text.
     */
    function SideTitle(props) {
      useT()
      const info = props.useTabInfo()
      const target = sideTarget(info.tab.contentId)
      if (target === null) return format('sideForeign')
      return format('sideTabTitle', { book: target.bookId, code: target.code })
    }

export {
  PAPER_ICON_MOON,
  PAPER_ICON_SUN,
  TOOL_LABELS,
  useDiag,
  DiagPanel,
  FallbackMenu,
  SideTitle,
}
