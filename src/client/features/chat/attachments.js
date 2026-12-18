/**
 * The composer's attachment strip and the quote row a sent message keeps.
 *
 * `ComposerAttachments` is the reusable half: it knows only
 * `{ kind, id, label, payload }` and renders one single-line row of chips,
 * with `‹`/`›` only when the row actually overflows. Clicking a chip opens a
 * read-only detail (the payload) and its delete `×`; there is no inline edit.
 * The `question`, `artifact` and `quote` producers all reuse this component
 * as-is — only their own model builders and `attachment-model` branches are new.
 *
 * `MessageAttachmentQuote` is the sent half: one expandable `引用：…` row
 * above the user's bubble. It reads the attachments parsed out of the sent
 * prompt; the bubble body itself never contains them. Each row's wording comes
 * from `attachmentQuoteRow`, so this file never branches on a kind, and a row
 * with nowhere to go (a quote without an address) is plain text, not a dead
 * button.
 *
 * `QuotePickButton` is the one explicit confirm of a live text selection:
 * selecting words never adds a chip by itself, in the chat or in a page.
 * @module dsh-pdf-workbench/client/features/chat/attachments
 */

import { createPortal } from 'react-dom'
import { format } from '../../shared/locale.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'
import { attachmentDetailText, attachmentKey, attachmentQuoteRow, attachmentSummary, attachmentsOf } from './attachment-model.js'

    const ROW_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '2px',
      minWidth: 0,
      flexWrap: 'nowrap',
      minHeight: '24px',
    }
    const SCROLL_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '4px',
      flex: '1 1 auto',
      minWidth: 0,
      overflowX: 'auto',
      overflowY: 'hidden',
      whiteSpace: 'nowrap',
      scrollbarWidth: 'none',
      msOverflowStyle: 'none',
    }
    const ARROW_STYLE = {
      flex: '0 0 auto',
      width: '16px',
      height: '22px',
      padding: 0,
      border: 0,
      background: 'transparent',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
      font: 'inherit',
      fontSize: '14px',
      lineHeight: 1,
      cursor: 'pointer',
    }
    const CHIP_STYLE = {
      flex: '0 0 auto',
      maxWidth: '180px',
      padding: '1px 8px',
      cursor: 'default',
    }
    const OPEN_STYLE = {
      minWidth: 0,
      maxWidth: '140px',
      padding: 0,
      border: 0,
      background: 'transparent',
      color: 'inherit',
      font: 'inherit',
      lineHeight: 1.6,
      textAlign: 'left',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      cursor: 'pointer',
    }
    const DETAIL_ICON_STYLE = {
      flex: '0 0 auto',
      width: '26px',
      height: '24px',
      padding: 0,
      border: 0,
      background: 'transparent',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
      font: 'inherit',
      fontSize: '15px',
      lineHeight: 1,
      cursor: 'pointer',
    }
    const DETAIL_TEXT_STYLE = {
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
      fontSize: '12px',
      lineHeight: 1.55,
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
    }
    const DETAIL_TITLE_STYLE = {
      fontSize: '12px',
      fontWeight: 600,
      lineHeight: 1.4,
      color: 'var(--pdf-text, var(--dsw-alias-label-primary))',
    }
    const DELETE_ROW_STYLE = {
      width: 'auto',
      marginLeft: 'auto',
      marginTop: '6px',
      padding: '2px 8px',
      fontSize: '12px',
    }
    const QUOTE_STYLE = {
      width: '100%',
      minWidth: 0,
      fontSize: '12px',
      color: 'var(--pdf-text-sub, var(--dsw-alias-label-secondary))',
    }
    const QUOTE_SUMMARY_STYLE = {
      cursor: 'pointer',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      textAlign: 'right',
      lineHeight: 1.5,
    }
    const QUOTE_BODY_STYLE = {
      marginTop: '4px',
      padding: '6px 8px',
      border: '1px solid var(--flux-line, var(--pdf-border, var(--dsw-alias-border-l2)))',
      borderRadius: '2px',
      background: 'var(--flux-surface, var(--pdf-bg-sub, var(--dsw-alias-bg-layer-1)))',
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
      fontSize: '12px',
      lineHeight: 1.55,
      textAlign: 'left',
    }
    const QUOTE_ROW_STYLE = {
      display: 'flex',
      alignItems: 'baseline',
      gap: '8px',
      minWidth: 0,
      padding: '2px 0',
    }
    const QUOTE_LINK_STYLE = {
      padding: 0,
      border: 0,
      background: 'transparent',
      color: 'var(--pdf-accent, var(--dsw-alias-brand-primary))',
      font: 'inherit',
      fontSize: '12px',
      lineHeight: 1.5,
      textAlign: 'left',
      textDecoration: 'underline',
      cursor: 'pointer',
      wordBreak: 'break-all',
    }
    // A row with nowhere to go keeps the link's placement and loses its two
    // link affordances: no accent, no underline, no pointer.
    const QUOTE_TEXT_STYLE = {
      ...QUOTE_LINK_STYLE,
      color: 'inherit',
      textDecoration: 'none',
      cursor: 'default',
    }
    // The floating 「引用」 confirm sits in the top-right corner of the frame it
    // belongs to (a note/artifact page); the chat's own float passes fixed
    // coordinates instead.
    const QUOTE_PICK_STYLE = {
      position: 'absolute',
      top: '8px',
      right: '8px',
      zIndex: 3,
    }
    const QUOTE_LABEL_STYLE = {
      flex: '1 1 auto',
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    }

    /**
     * One attachment's read-only detail, anchored above its chip.
     * @param {{ attachment: object, left: number, top?: number, bottom?: number, onClose: Function, onRemove: Function }} props - the open chip and its position.
     * @returns {import('react').ReactElement | null} the portal, or null before mount.
     */
    function AttachmentDetail(props) {
      const node = useRef(null)
      useEffect(() => {
        const first = node.current
        const button = first === null ? null : first.querySelector('button')
        if (button !== null && typeof button.focus === 'function') button.focus()
      }, [])
      useEffect(() => {
        const onDown = event => {
          const target = event.target
          if (node.current !== null && typeof Element !== 'undefined'
            && target instanceof Element && node.current.contains(target)) return
          props.onClose()
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          props.onClose()
        }
        window.addEventListener('pointerdown', onDown, true)
        window.addEventListener('keydown', onKeyDown, true)
        return () => {
          window.removeEventListener('pointerdown', onDown, true)
          window.removeEventListener('keydown', onKeyDown, true)
        }
      }, [props])
      if (typeof document === 'undefined') return null
      return createPortal(h('div', {
        className: 'md-pane-menu md-chat-model-menu md-chat-attachment-menu md-flux-portal-menu',
        ref: node,
        role: 'dialog',
        'aria-label': props.attachment.label,
        style: { left: `${props.left}px`, top: props.top === undefined ? 'auto' : `${props.top}px`, bottom: props.bottom === undefined ? 'auto' : `${props.bottom}px` },
      },
        h('div', { style: DETAIL_TITLE_STYLE }, props.attachment.label),
        h('div', { style: DETAIL_TEXT_STYLE }, attachmentDetailText(props.attachment)),
        h('button', {
          type: 'button',
          className: 'md-fallback-row',
          style: DELETE_ROW_STYLE,
          title: format('libraryRemove'),
          'aria-label': `${format('libraryRemove')} ${props.attachment.label}`,
          onClick: () => {
            props.onRemove(props.attachment)
            props.onClose()
          },
        }, '×')), document.body)
    }

    /**
     * The single-line strip above the composer's textarea. Only chips that fit
     * are shown; `‹`/`›` appear at the edges that still have content.
     * @param {{ attachments?: Array<object>, onRemove?: Function }} props - the draft's attachments and the removal writer.
     * @returns {import('react').ReactElement | null} the strip, or null without attachments.
     */
    function ComposerAttachments(props) {
      const attachments = attachmentsOf(props.attachments)
      const [overflow, setOverflow] = useState({ left: false, right: false })
      const [open, setOpen] = useState(null)
      const scroll = useRef(null)
      const measure = () => {
        const node = scroll.current
        if (node === null) return
        const left = node.scrollLeft > 1
        const right = node.scrollLeft + node.clientWidth < node.scrollWidth - 1
        setOverflow(previous => (previous.left === left && previous.right === right ? previous : { left, right }))
      }
      useEffect(() => {
        const node = scroll.current
        if (node === null) return undefined
        measure()
        if (typeof ResizeObserver === 'function') {
          const observer = new ResizeObserver(measure)
          observer.observe(node)
          return () => observer.disconnect()
        }
        window.addEventListener('resize', measure)
        return () => window.removeEventListener('resize', measure)
      }, [attachments.length])
      // A newly added chip is the one the reader just asked for: keep it in
      // view instead of silently appending it past the right edge.
      useEffect(() => {
        const node = scroll.current
        if (node === null) return
        node.scrollLeft = node.scrollWidth
        measure()
      }, [attachments.length])
      if (attachments.length === 0) return null
      const scrollBy = direction => {
        const node = scroll.current
        if (node === null) return
        node.scrollBy({ left: direction * 140, behavior: 'smooth' })
      }
      const openDetail = (attachment, event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        const width = 260
        const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
        // Above the chip when there is room, below it when the composer sits
        // high in a short window. The panel is capped by .md-chat-model-menu.
        const above = rect.top > 220
        setOpen(above
          ? { attachment, left, bottom: Math.max(8, window.innerHeight - rect.top + 6) }
          : { attachment, left, top: rect.bottom + 6 })
      }
      const row = h('div', { className: 'md-chat-attachments md-flux-attachments', style: ROW_STYLE, role: 'list' },
        overflow.left
          ? h('button', {
            type: 'button',
            className: 'md-chat-attachment-arrow',
            style: ARROW_STYLE,
            'aria-label': '向前',
            title: '向前',
            onClick: () => scrollBy(-1),
          }, '‹')
          : null,
        h('div', { className: 'md-chat-attachments-scroll', ref: scroll, style: SCROLL_STYLE, onScroll: measure },
          attachments.map(attachment => h('span', {
            key: attachmentKey(attachment),
            className: 'md-chat-chip md-chat-attachment',
            style: CHIP_STYLE,
            role: 'listitem',
            'data-kind': attachment.kind,
            'data-id': attachment.id,
          },
            h('button', {
              type: 'button',
              className: 'md-chat-attachment-open',
              style: OPEN_STYLE,
              title: attachment.label,
              onClick: event => openDetail(attachment, event),
            }, attachment.label)))),
        overflow.right
          ? h('button', {
            type: 'button',
            className: 'md-chat-attachment-arrow',
            style: ARROW_STYLE,
            'aria-label': '向后',
            title: '向后',
            onClick: () => scrollBy(1),
          }, '›')
          : null)
      return h('div', { className: 'md-flux-attachments-wrap', style: { minWidth: 0 } },
        row,
        open === null
          ? null
          : h(AttachmentDetail, {
            attachment: open.attachment,
            left: open.left,
            top: open.top,
            bottom: open.bottom,
            onClose: () => setOpen(null),
            onRemove: attachment => { if (typeof props.onRemove === 'function') props.onRemove(attachment) },
          }))
    }

    /**
     * The sent message's one expandable quote row. The full detail is the same
     * read-only text the chip showed before sending; the bubble body is not
     * touched.
     * @param {{ attachments?: Array<object>, onOpen?: Function }} props - the parsed attachments and the address opener.
     * @returns {import('react').ReactElement | null} the row, or null.
     */
    function MessageAttachmentQuote(props) {
      const attachments = attachmentsOf(props.attachments)
      if (attachments.length === 0) return null
      const summary = attachmentSummary(attachments)
      return h('details', { className: 'md-chat-attachment-quote md-flux-quote', style: QUOTE_STYLE, 'data-attachment-quote': 'true' },
        h('summary', { style: QUOTE_SUMMARY_STYLE, title: summary }, summary),
        h('div', { style: QUOTE_BODY_STYLE }, attachments.map(item => {
          const row = attachmentQuoteRow(item)
          return h('div', { key: attachmentKey(item), style: QUOTE_ROW_STYLE },
            row.label === ''
              ? null
              : h('span', { style: QUOTE_LABEL_STYLE }, row.label),
            row.link !== true
              ? h('span', { className: 'md-chat-attachment-text', style: QUOTE_TEXT_STYLE, title: row.title }, row.text)
              : h('button', {
                type: 'button',
                className: 'md-chat-attachment-link',
                style: QUOTE_LINK_STYLE,
                title: row.title,
                onClick: () => { if (typeof props.onOpen === 'function') props.onOpen(item) },
              }, row.text))
        })))
    }

    /**
     * The one explicit「引用」action for a live text selection.
     *
     * Selecting words never adds a chip by itself: in the chat a small float
     * appears above the selection and in a note/artifact page it appears in the
     * frame's corner, and only this button writes the quote. Cancelling the
     * mousedown keeps the browser from clearing the highlight under the pointer
     * before the click lands, so the reader still sees what they are quoting.
     * @param {{ style?: object, onPick?: Function }} props - where the button sits and the one add action.
     * @returns {import('react').ReactElement} the button.
     */
    function QuotePickButton(props) {
      return h('button', {
        type: 'button',
        className: 'md-btn md-btn-small md-chat-quote-pick',
        title: '引用所选',
        'aria-label': '引用所选',
        style: props.style === null || typeof props.style !== 'object' ? QUOTE_PICK_STYLE : props.style,
        onMouseDown: event => {
          if (typeof event.preventDefault === 'function') event.preventDefault()
        },
        onClick: () => {
          if (typeof props.onPick === 'function') props.onPick()
        },
      }, '引用')
    }

export {
  AttachmentDetail,
  ComposerAttachments,
  MessageAttachmentQuote,
  QuotePickButton,
}
