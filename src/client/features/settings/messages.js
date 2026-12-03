/**
 * The 提醒语录 line in Settings → 番茄钟.
 *
 * The editor itself lives in its own window (`features/insights/messages-window`)
 * because the list grows without bound and the settings page has one line's
 * worth of room for it. This row only says what the quotes are and opens it.
 * @module dsh-pdf-workbench/client/features/settings/messages
 */

import React from 'react'

import { KitButton } from '../../shared/kit.js'
import { format, useT } from '../../shared/locale.js'
import { h } from '../../shared/react.js'

    /**
     * @param {{ onOpen: Function }} props - opens the reminder-quote window.
     * @returns {import('react').ReactElement} the settings row.
     */
    function ClockMessagesRow(props) {
      useT()
      return h('div', { className: 'md-settings-row md-clock-msg-entry' },
        h('div', { className: 'md-clock-msg-entry-text' },
          h('span', null, format('clockMessages')),
          h('p', { className: 'md-settings-note' }, format('clockMessagesHint'))),
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-clock-msg-entry-open',
          onClick: () => {
            if (typeof props.onOpen === 'function') props.onOpen()
          },
        }, format('clockMessagesEdit')))
    }

export {
  ClockMessagesRow,
}
