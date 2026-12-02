import { DialogsPane } from './panes/dialogs.js'
import { ReaderPane } from './panes/reader.js'
import { ShelfPane } from './panes/shelf.js'
import { NOTICE_MS, SAVE_DELAY_MS, useWorkbench } from './use-workbench.js'
import { CSS } from './theme.js'
import { PageBoundary } from './boundary.js'
import { h } from '../shared/react.js'

/**
 * The workbench shell: the slot component and the page's render. All state and
 * every verb live in `app/use-workbench.js`; the three panes live in
 * `app/panes/`. This file only assembles them.
 * @module dsh-pdf-workbench/client/app/workbench
 */

    /** A no-op callback that keeps a stable identity across renders. */
    const noop = () => {}

    /**
     * The workbench page.
     * @returns {import('react').ReactElement} the page.
     */
    function WorkbenchPage() {
      const {
        importFiles,
        importInput,
        importPdfFile,
        paneProps,
        pdfInput,
        preview,
        rootRef,
      } = useWorkbench()

      return h('div', { className: 'md-root', 'data-preview': preview === null ? undefined : 'open', ref: rootRef },
        h('style', null, CSS),
        h('input', {
          type: 'file', multiple: true, ref: importInput,
          style: { display: 'none' }, onChange: importFiles,
        }),
        h('input', {
          type: 'file', accept: '.pdf,.zip,.lnk,application/pdf,application/zip', ref: pdfInput,
          style: { display: 'none' }, onChange: importPdfFile,
        }),
        h(ShelfPane, paneProps),
        h(DialogsPane, paneProps),
        h(ReaderPane, paneProps),
      )
    }

    /**
     * The slot component: the boundary owns any render failure of the page.
     * @returns {import('react').ReactElement} the guarded page.
     */
    function WorkbenchRoot() {
      return h(PageBoundary, null, h(WorkbenchPage))
    }

export {
  noop,
  NOTICE_MS,
  SAVE_DELAY_MS,
  WorkbenchPage,
  WorkbenchRoot,
}
