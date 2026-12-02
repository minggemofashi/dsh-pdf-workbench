/**
 * The small "pick a whole PDF and start" surface used by the library page and
 * the import settings.
 *
 * It only looks at whole books (`wholeBooksOf`) — a split book has no single
 * PDF to open — and reports the pick upward; the workbench owns the action.
 * @module dsh-pdf-workbench/client/features/split/start
 */

import React from 'react'
import { KitButton } from '../../shared/kit.js'
import { format } from '../../shared/locale.js'
import { h, useState } from '../../shared/react.js'

    /**
     * The catalog's whole-book PDFs: the only books the split panel can cut.
     * @param {object[]} books - catalog books.
     * @returns {object[]} books that are one unsplit PDF.
     */
    function wholeBooksOf(books) {
      return (Array.isArray(books) ? books : []).filter(book => book.whole === true)
    }

    /**
     * The shared "split a whole PDF by page" entry: pick a whole-book PDF and open
     * the split panel, plus an optional "import a PDF and split it" shortcut. The
     * library page and Settings → Data render this same block, so the two entries
     * cannot drift apart.
     * @param {{ books: object[], busy?: boolean, importBusy?: boolean, onStart: Function, onImport?: Function }} props - catalog books and handlers.
     * @returns {import('react').ReactElement} the picker.
     */
    function SplitStart(props) {
      const books = wholeBooksOf(props.books)
      const [picked, setPicked] = useState(() => (books.length === 0 ? '' : books[0].id))
      // A catalog reload can drop the picked book; fall back instead of leaving a
      // select that points at nothing.
      const selected = books.find(book => book.id === picked) ?? books[0] ?? null
      const busy = props.busy === true || props.importBusy === true
      return h(React.Fragment, null,
        books.length === 0
          ? h('p', { className: 'md-shelf-sub' }, format('splitPdfNone'))
          : h('div', { className: 'md-library-tools' },
            h('span', { className: 'md-shelf-sub' }, format('splitPdfPick')),
            h('select', {
              className: 'md-settings-input',
              'aria-label': format('splitPdfPick'),
              value: selected === null ? '' : selected.id,
              onChange: event => setPicked(event.target.value),
            }, books.map(book => h('option', { key: book.id, value: book.id }, book.title))),
            h(KitButton, {
              type: 'button', className: 'md-btn',
              disabled: busy || selected === null,
              onClick: () => {
                if (selected !== null) props.onStart(selected)
              },
            }, format('splitPdfStart'))
          ),
        props.onImport === undefined
          ? null
          : h('div', { className: 'md-library-tools' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: busy,
              onClick: props.onImport,
            }, format('splitPdfImport')),
            h('span', { className: 'md-shelf-sub' }, format('splitPdfImportHint'))
          )
      )
    }

export {
  SplitStart,
  wholeBooksOf,
}
