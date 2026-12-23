/**
 * The small inline icons the reader's tool rail draws.
 * @module dsh-pdf-workbench/client/features/reader/icons
 */

import { h } from '../../shared/react.js'

    /**
     * One slanted eraser for all four erase entries (reader sub-toolbar, reader
     * rail, side rail, blank-sheet rail). Keeping one constant is what stops the
     * four paths from drifting again.
     */
    const ERASER_ICON = 'M3 16.5 11.4 8.1a2.1 2.1 0 0 1 3 0l4.5 4.5a2.1 2.1 0 0 1 0 3L13.5 21H8.2L3 15.8a1.1 1.1 0 0 1 0-.7ZM8 21h13M5.6 14.2l4.4 4.4'

    /**
     * The crop frame for the reader's region-copy tool (main toolbars and the
     * split preview rail). Standard crop mark: the two L-shaped frame corners.
     */
    const SNIP_ICON = 'M6 2v16a2 2 0 0 0 2 2h14M2 6h16a2 2 0 0 1 2 2v14'

    /**
     * One stroked icon for the tool row; the label lives in title/aria-label
     * so the buttons stay compact.
     * @param {string} d - SVG path data.
     * @param {number} [size=15] - square size in px; most icons keep 15.
     * @returns {import('react').ReactElement} the icon.
     */
    function annotIcon(d, size = 15) {
      return h('svg', {
        className: 'md-icon',
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      }, h('path', { d }))
    }

export {
  ERASER_ICON,
  SNIP_ICON,
  annotIcon,
}
