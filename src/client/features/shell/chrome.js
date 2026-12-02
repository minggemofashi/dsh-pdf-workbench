/**
 * Shell chrome: the sidebar entry's icon and the transient hint toast the
 * workbench shows when it cannot open a dialog.
 *
 * Both sit in slots the shell renders (sidebar panellist / page), so they stay
 * free of workbench state.
 * @module dsh-pdf-workbench/client/features/shell/chrome
 */

import { format } from '../../shared/locale.js'
import { h, useEffect, useState } from '../../shared/react.js'

    /**
     * The sidebar icon; `size` and `active` come from the sidebar owner. The
     * geometry matches `icon.svg`: three upright books on a shelf line.
     * @param {{ size?: number, active?: boolean }} props - presentation props.
     * @returns {import('react').ReactElement} the icon.
     */
    function DeskIcon(props) {
      const size = typeof props.size === 'number' && props.size > 0 ? props.size : 18
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        'aria-hidden': true,
        focusable: 'false',
        style: { display: 'block' },
      },
        h('path', { d: 'M2.8 6.8h4v13.6h-4z', fill: 'currentColor', opacity: 0.72 }),
        h('path', { d: 'M9.8 3.8h4v16.6h-4z', fill: 'currentColor' }),
        h('path', { d: 'M16.8 8.6h4v11.8h-4z', fill: 'currentColor', opacity: 0.86 }),
        h('path', { d: 'M2.2 21.4h19.6', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', fill: 'none' })
      )
    }

    /**
     * The shelf: every recognized book.
     * @param {{ books: object[], libraryDir: string, onOpen: Function, registerRef: Function }} props - catalog and opener.
     * @returns {import('react').ReactElement} the shelf.
     */
    /**
     * A one-line hint that removes itself. A banner about files already handled
     * must not sit on the library page forever: it shows for a few seconds,
     * fades, and unmounts. A changed text (new count) shows it again.
     * @param {{ text: string, inert?: string }} props - the line and inert state.
     * @returns {import('react').ReactElement | null} the banner or nothing.
     */
    function TransientHint(props) {
      const [fading, setFading] = useState(false)
      const [shown, setShown] = useState(true)
      useEffect(() => {
        setFading(false)
        setShown(true)
        const fade = window.setTimeout(() => setFading(true), 7000)
        const gone = window.setTimeout(() => setShown(false), 7800)
        return () => {
          window.clearTimeout(fade)
          window.clearTimeout(gone)
        }
      }, [props.text])
      if (!shown) return null
      return h('div', {
        className: fading ? 'md-hint md-hint-fading md-hint-dismissable' : 'md-hint md-hint-dismissable',
        'data-fading': fading ? 'true' : undefined,
        // The banner is also a dismiss control: one click removes it at once.
        title: format('hintDismiss'),
        'aria-label': format('hintDismiss'),
        onClick: () => setShown(false),
        inert: props.inert,
      }, props.text)
    }

export {
  DeskIcon,
  TransientHint,
}
