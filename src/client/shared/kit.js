/**
 * The kit: the four host primitives every feature renders through
 * (button, input, modal, select), each with a plain markup fallback.
 *
 * The fallbacks are not decoration: the host bundle loads after first paint and
 * may be missing in a bare harness, so a component keeps working (and keeps its
 * accessible role) with the host's primitives absent. The host copies earn the
 * DSH look; the fallbacks keep the plugin usable.
 * @module dsh-pdf-workbench/client/shared/kit
 */
import React from 'react'

import { hostComponent, useHostUi } from './host-ui.js'
import { format } from './locale.js'
import { h, useState, useEffect, useRef, useMemo } from './react.js'

    /**
     * Button adapter: host Button when the primitives bundle is available, the
     * workbench's own button otherwise. All native button props are forwarded.
     */
    const KitButton = React.forwardRef(function KitButton(props, ref) {
      const ui = useHostUi()
      const className = typeof props.className === 'string' ? props.className : ''
      const variant = props.variant !== undefined
        ? props.variant
        : className.includes('md-btn-primary')
          ? 'primary'
          : className.includes('md-btn-ghost')
            ? 'ghost'
            : 'outline'
      // Dense workbench controls use the small host size by default.
      const size = props.size !== undefined ? props.size : 'sm'
      const hostClasses = className.split(/\s+/).filter(name => name !== ''
        && (name === 'md-btn-danger' || !name.startsWith('md-btn'))).join(' ')
      // Cards, chapter rows and picker/file rows are layout surfaces first. The
      // host Button's inline-flex chrome would flatten their internal grid, so
      // those stay on the native button while ordinary action buttons use the
      // host control.
      const nativeOnly = /(?:^|\s)(md-card|md-collection|md-row|md-picker-row|md-file|md-note-style-btn|md-note-color|md-rail-btn|md-icon-btn|md-crumb|md-crumb-current|md-btn-ghost)(?:\s|$)/.test(className)
      const { variant: _variant, size: _size, hostClassName: _hostClassName, className: _className, children, ...rest } = props
      // Every text button carries a hover hint even when the caller forgot one:
      // the aria-label wins, otherwise the visible text is the tooltip. Symbol
      // buttons keep theirs explicit (a lone "‹" is not a useful hint).
      const childText = typeof children === 'string' || typeof children === 'number' ? String(children).trim() : ''
      const hint = props.title !== undefined
        ? props.title
        : typeof props['aria-label'] === 'string' && props['aria-label'] !== ''
          ? props['aria-label']
          : childText.length > 1 ? childText : undefined
      const HostButton = ui !== null && ui !== undefined && ui.Button !== undefined
        && ui.Button !== null
        && (typeof ui.Button === 'function' || (typeof ui.Button === 'object' && ui.Button.$$typeof))
        ? ui.Button
        : null
      if (HostButton !== null && !nativeOnly) {
        return h(HostButton, {
          ...rest,
          ref,
          variant,
          size,
          className: [hostClasses, props.hostClassName].filter(Boolean).join(' '),
          disabled: props.disabled === true,
          title: hint,
          type: props.type === undefined ? 'button' : props.type,
          onClick: props.onClick,
        }, children)
      }
      return h('button', {
        ...rest,
        ref,
        type: props.type === undefined ? 'button' : props.type,
        className: props.className,
        disabled: props.disabled === true,
        title: hint,
        onClick: props.onClick,
      }, children)
    })

    /**
     * Input adapter: host Input when available; the business onChange always
     * receives the value, never the raw event.
     */
    const KitInput = React.forwardRef(function KitInput(props, ref) {
      const ui = useHostUi()
      const controlled = props.value !== undefined
      const value = controlled && props.value !== null ? String(props.value) : ''
      const change = event => {
        if (typeof props.onChange === 'function') props.onChange(event.target.value, event)
      }
      const HostInput = ui !== null && ui !== undefined && ui.Input !== undefined
        && ui.Input !== null
        && (typeof ui.Input === 'function' || (typeof ui.Input === 'object' && ui.Input.$$typeof))
        ? ui.Input
        : null
      if (HostInput !== null) {
        return h(HostInput, {
          ref,
          ...(controlled ? { value } : { defaultValue: props.defaultValue }),
          type: props.type === undefined ? 'text' : props.type,
          placeholder: props.placeholder,
          disabled: props.disabled === true,
          readOnly: props.readOnly === true,
          autoFocus: props.autoFocus === true,
          min: props.min,
          max: props.max,
          step: props.step,
          inputMode: props.inputMode,
          title: props.title,
          'aria-label': props['aria-label'],
          onChange: change,
          onKeyDown: props.onKeyDown,
          onBlur: props.onBlur,
          className: 'md-kit-input',
        })
      }
      return h('span', { className: `md-kit-input${props.className === undefined ? '' : ` ${props.className}`}` },
        h('input', {
          ref,
          className: props.className,
          type: props.type === undefined ? 'text' : props.type,
          ...(controlled ? { value } : { defaultValue: props.defaultValue }),
          placeholder: props.placeholder,
          disabled: props.disabled === true,
          readOnly: props.readOnly === true,
          autoFocus: props.autoFocus === true,
          min: props.min,
          max: props.max,
          step: props.step,
          inputMode: props.inputMode,
          title: props.title,
          'aria-label': props['aria-label'],
          onChange: change,
          onKeyDown: props.onKeyDown,
          onBlur: props.onBlur,
        })
      )
    })

    /**
     * Modal adapter: host Modal owns the portal, focus trap, Escape and scrim;
     * the fallback keeps the workbench shell.
     *
     * A dialog without `onClose` cannot be dismissed (the shared-prefix wait is
     * one). The host Modal always paints its close button and hands Escape
     * straight to `onClose`, so passing nothing used to leave a × that did
     * nothing and an Escape that threw. Such a dialog is marked `md-modal-quiet`:
     * the stylesheet hides the button and Escape gets a no-op.
     */
    function KitModal(props) {
      const ui = useHostUi()
      const HostModal = ui !== null && ui !== undefined && typeof ui.Modal === 'function' ? ui.Modal : null
      const closable = typeof props.onClose === 'function'
      if (HostModal !== null) {
        return h(HostModal, {
          open: true,
          onClose: closable ? props.onClose : () => {},
          title: props.title,
          closeLabel: format('modalClose'),
          headless: props.headless === true,
          className: props.className === undefined
            ? (closable ? undefined : 'md-modal-quiet')
            : `${props.className}${closable ? '' : ' md-modal-quiet'}`,
          contentClassName: props.contentClassName,
          children: props.children,
          footer: props.footer,
        })
      }
      return h('div', {
        className: 'md-env-backdrop',
        role: 'presentation',
        onClick: event => {
          if (event.target === event.currentTarget && typeof props.onClose === 'function') props.onClose()
        },
      },
        h('div', {
          className: `md-env-dialog${props.className === undefined ? '' : ` ${props.className}`}`,
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': props.title ?? '',
        },
          h('div', { className: 'md-modal-head' },
            h('h3', { className: 'md-env-title' }, props.title ?? ''),
            typeof props.onClose !== 'function'
              ? null
              : h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
                'aria-label': format('modalClose'), title: format('modalClose'),
                onClick: props.onClose,
              }, '×')
          ),
          h('div', { className: 'md-modal-body' }, props.children),
          props.footer === undefined || props.footer === null
            ? null
            : h('div', { className: 'md-modal-foot' }, props.footer)
        )
      )
    }

    /**
     * A notice or alert bar with its own close button. Dismissing hides the bar
     * locally only; it comes back when `resetKey` changes, so a new message (a
     * fresh error, the next notice) is never swallowed by an older dismissal.
     * The bar keeps the caller's class and role, so layout rules on
     * `.md-notice` / `.md-alert` still apply.
     * @param {{ className: string, role?: string, inert?: string, resetKey?: string, children: any }} props - the bar.
     * @returns {import('react').ReactElement | null} the bar, or nothing once closed.
     */
    function NoticeBar(props) {
      const [dismissed, setDismissed] = useState(false)
      useEffect(() => {
        setDismissed(false)
      }, [props.resetKey])
      if (dismissed === true) return null
      return h('div', {
        className: props.className,
        role: props.role,
        inert: props.inert,
      },
        props.children,
        h(KitButton, {
          type: 'button',
          className: 'md-btn md-btn-small md-btn-ghost md-notice-close',
          title: format('noticeClose'),
          'aria-label': format('noticeClose'),
          onClick: () => setDismissed(true),
        }, '×')
      )
    }

    /**
     * Select adapter: host Menu with a button anchor; fallback list stays local.
     * @param {{ value: string, label: string, placeholder?: string, options: object[], disabled?: boolean, onChange: Function, className?: string, title?: string, local?: boolean }} props - select state.
     * @returns {import('react').ReactElement} the select.
     */
    function KitSelect(props) {
      const ui = useHostUi()
      const [open, setOpen] = React.useState(false)
      const rootRef = React.useRef(null)
      React.useEffect(() => {
        if (!open) return undefined
        const onPointer = event => {
          if (rootRef.current !== null && !rootRef.current.contains(event.target)) setOpen(false)
        }
        const onKey = event => {
          if (event.key === 'Escape') setOpen(false)
        }
        window.addEventListener('pointerdown', onPointer)
        window.addEventListener('keydown', onKey)
        return () => {
          window.removeEventListener('pointerdown', onPointer)
          window.removeEventListener('keydown', onKey)
        }
      }, [open])
      const options = Array.isArray(props.options) ? props.options : []
      const value = props.value === undefined || props.value === null ? '' : String(props.value)
      const current = options.find(option => String(option.value) === value)
      const label = current === undefined ? (props.placeholder === undefined ? '' : props.placeholder) : current.label
      const trigger = h(KitButton, {
        className: `md-btn md-btn-small${props.className === undefined ? '' : ` ${props.className}`}`,
        variant: 'outline',
        disabled: props.disabled === true,
        title: props.title,
        onClick: () => setOpen(value => !value),
        'aria-label': props.label,
        'aria-expanded': open ? 'true' : 'false',
        'aria-haspopup': 'listbox',
      }, label)
      const HostMenu = props.local === true || ui === null || ui === undefined || ui.Menu === undefined
        || !(typeof ui.Menu === 'function' || (typeof ui.Menu === 'object' && ui.Menu.$$typeof))
        ? null
        : ui.Menu
      if (HostMenu !== null) {
        return h(HostMenu, {
          open,
          anchor: trigger,
          items: options.map(option => ({
            id: String(option.value),
            label: option.label,
            disabled: option.disabled === true,
          })),
          selectedId: value,
          onSelect: id => {
            setOpen(false)
            if (typeof props.onChange === 'function') props.onChange(id)
          },
          onClose: () => setOpen(false),
          side: 'bottom',
          align: 'start',
          portal: true,
          compact: true,
        })
      }
      return h('span', { className: 'md-kit-select', ref: rootRef },
        trigger,
        open
          ? h('div', { className: 'md-kit-select-menu', role: 'listbox', 'aria-label': props.label },
            options.map(option => h(KitButton, {
              key: String(option.value),
              type: 'button',
              className: 'md-kit-select-option',
              role: 'option',
              'aria-selected': String(option.value) === value ? 'true' : 'false',
              disabled: option.disabled === true,
              onClick: () => {
                setOpen(false)
                if (typeof props.onChange === 'function') props.onChange(String(option.value))
              },
            }, option.label)))
          : null
      )
    }

export { KitButton, KitInput, KitModal, KitSelect, NoticeBar }
