/**
 * The two explanatory dialogs the workbench raises: which environment a feature
 * needs (with download links), and how to pick the folder the catalog lives in.
 * @module dsh-pdf-workbench/client/features/env/prompts
 */

import React from 'react'
import { errorText } from '../../shared/api.js'
import { KitButton, KitInput, KitModal } from '../../shared/kit.js'
import { PYTHON_URL, TEXLIVE_URL } from '../../shared/links.js'
import { format, translate } from '../../shared/locale.js'
import { h, useState } from '../../shared/react.js'

    /**
     * Standalone settings page (modal) with environment, GitHub and feature switches.
     * @param {{ version: string, envTools: object, previewPdf: boolean, allowNonPdfDelete: boolean, onPreview: Function, onNonPdf: Function, onClose: Function }} props - settings state and handlers.
     * @returns {import('react').ReactElement} the dialog.
     */
    /**
     * Explain which environment a feature needs and offer the download links.
     * @param {{ kind: string, envTools: object, onClose: Function, onOpenSettings: Function }} props - feature kind and capabilities.
     * @returns {import('react').ReactElement} the dialog.
     */
    function EnvPrompt(props) {
      const kind = props.kind
      const python = props.envTools === undefined || props.envTools.python !== true
      const tex = (kind === 'render' || kind === 'translate' || kind === 'translate-model') && (props.envTools === undefined || props.envTools.tex !== true)
      // Translation no longer needs the DeepSeek key: page images go through the
      // Host model channel, so what can be missing is an image-capable model.
      const model = kind === 'translate-model'
      const needs = [
        python ? format('envNeedPython') : '',
        tex ? format('envNeedTex') : '',
        model ? format('envNeedTranslateModel') : '',
      ].filter(Boolean)
      const useKey = kind === 'render' ? 'envUseRender' : kind === 'export' ? 'envUseExport' : 'envUseTranslate'
      const open = url => {
        try {
          window.open(url, '_blank', 'noopener')
        } catch {
          // popup blocked
        }
      }
      return h(KitModal, {
        title: format('envPromptTitle'),
        onClose: props.onClose,
        children: h('p', { className: 'md-env-body' }, format('envPromptBody', {
          needs: needs.join(' + '),
          use: format(useKey),
        })),
        footer: [
          h(KitButton, { key: 'back', variant: 'outline', onClick: props.onClose }, format('envPromptBack')),
          python ? h(KitButton, {
            key: 'python', variant: 'outline',
            onClick: () => open(PYTHON_URL),
          }, format('envPromptDownloadPython')) : null,
          python ? h(KitButton, {
            key: 'toolkit', variant: 'primary',
            onClick: () => {
              if (typeof props.onOpenSettings === 'function') props.onOpenSettings()
            },
          }, format('envPromptToolkit')) : null,
          tex ? h(KitButton, {
            key: 'tex', variant: 'outline',
            onClick: () => open(TEXLIVE_URL),
          }, format('envPromptDownloadTex')) : null,
          model ? h(KitButton, {
            key: 'model', variant: python ? 'outline' : 'primary',
            onClick: () => {
              if (typeof props.onOpenSettings === 'function') props.onOpenSettings()
            },
          }, format('envPromptAiModels')) : null,
        ],
      })
    }

    /**
     * Ask the user which workspace should own the next conversation. General
     * mode never creates one silently.
     * @param {{ workspaces: object[], defaultPath: string, onPick: Function, onCreate: Function, onCancel: Function }} props - options and callbacks.
     * @returns {import('react').ReactElement} the dialog.
     */
    function WorkspacePrompt(props) {
      const [path, setPath] = React.useState(props.defaultPath ?? '')
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      const create = async () => {
        if (busy) return
        setBusy(true)
        setError('')
        try {
          await props.onCreate(path)
        } catch (reason) {
          setError(errorText(reason))
        } finally {
          setBusy(false)
        }
      }
      return h(KitModal, {
        title: format('workspaceTitle'),
        className: 'md-workspace-dialog',
        onClose: props.onCancel,
        children: h(React.Fragment, null,
          h('p', { className: 'md-env-body' }, format('workspaceBody')),
          h('div', { className: 'md-workspace-list' },
            h('span', { className: 'md-workspace-label' }, format('workspaceSelect')),
            props.workspaces.length === 0
              ? h('span', { className: 'md-shelf-sub' }, format('workspaceEmpty'))
              : props.workspaces.map(item => h(KitButton, {
                key: item.id,
                variant: 'outline',
                onClick: () => props.onPick(item),
              }, item.title === '' ? item.path : `${item.title} · ${item.path}`))
          ),
          h('div', { className: 'md-workspace-new' },
            h('span', { className: 'md-workspace-label' }, format('workspaceNew')),
            h('span', { className: 'md-shelf-sub' }, format('workspacePath')),
            h(KitInput, {
              className: 'md-settings-input',
              value: path,
              onChange: value => setPath(value),
              onKeyDown: event => {
                if (event.key !== 'Enter') return
                event.preventDefault()
                void create()
              },
            })
          ),
          error === '' ? null : h('p', { className: 'md-settings-note' }, error)
        ),
        footer: [
          h(KitButton, { key: 'cancel', variant: 'ghost', onClick: props.onCancel }, format('workspaceCancel')),
          h(KitButton, {
            key: 'create',
            variant: 'primary',
            disabled: busy || path.trim() === '',
            onClick: () => { void create() },
          }, busy ? format('creating') : format('workspaceCreate')),
        ],
      })
    }

export {
  EnvPrompt,
  WorkspacePrompt,
}
