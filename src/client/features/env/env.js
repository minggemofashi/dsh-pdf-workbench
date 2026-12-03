/**
 * The environment surface: what the Host can render with, what the optional
 * toolkits installed, and the first-run guide that points at the downloads.
 *
 * Everything here reads `/pdfdesk/environment` through `request`; the status
 * hooks keep one polled snapshot per surface, and the copy falls back to plain
 * markup when the host primitives are not loaded.
 * @module dsh-pdf-workbench/client/features/env/env
 */

import React from 'react'
import { request } from '../../shared/api.js'
import { KitButton, KitModal } from '../../shared/kit.js'
import { format, translate } from '../../shared/locale.js'
import { TEXLIVE_URL } from '../../shared/links.js'
import { h, useEffect, useRef, useState } from '../../shared/react.js'

    /**
     * First-run environment guide (A): one checklist of what the plugin needs,
     * with the state of each item and a jump to the fix. Shown once per kind of
     * missing capability; the settings page can bring it back.
     * @param {{ envTools: object, onClose: Function, onOpenSettings: Function }} props - environment and actions.
     * @returns {import('react').ReactElement} the dialog.
     */
    function EnvGuide(props) {
      const [engine, setEngine] = useState(null)
      useEffect(() => {
        void request('GET', 'engine').then(setEngine).catch(() => setEngine({ engine: '', source: 'missing' }))
      }, [])
      const row = (label, ok, hint, action) => h('div', {
        className: `md-settings-row md-env-row ${ok ? 'md-env-row-ok' : 'md-env-row-missing'}`,
      },
        h('span', null, `${ok ? '✓' : '✗'} ${label}`),
        h('span', { className: 'md-shelf-sub' }, hint),
        action === null ? null : action)
      const openLink = url => {
        try {
          window.open(url, '_blank', 'noopener')
        } catch {
          // popup blocked
        }
      }
      return h(KitModal, {
        title: format('envGuideTitle'),
        className: 'md-env-guide-modal',
        onClose: props.onClose,
        children: h('div', { className: 'md-env-guide' },
          h('p', { className: 'md-shelf-sub' }, format('envGuideIntro')),
          row(format('envPython'), props.envTools.python === true,
            `${format('envPythonSize')} · ${format('envGuideWhyPython')}`,
            props.envTools.python === true ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: () => openLink('https://www.python.org/downloads/windows/'),
            }, format('envDownload'))),
          row(format('envTex'), props.envTools.tex === true,
            `${format('envTexSize')} · ${format('envGuideWhyTex')}`,
            props.envTools.tex === true ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: () => openLink(TEXLIVE_URL),
            }, format('envDownload'))),
          row(format('envEngine'), engine !== null && engine.engine === 'typst',
            `${engine === null ? '…' : engine.engine === 'typst'
              ? format('envEngineTypst', { version: engine.version === '' ? '?' : engine.version })
              : format('envEngineMissing')} · ${format('envGuideWhyTypst')}`,
            null),
          row(format('aiModels'), props.modelOk === true,
            `${props.modelLabel} · ${format('envGuideWhyModel')}`,
            props.modelOk === true ? null : h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: props.onOpenSettings,
            }, format('envGuideSettings'))),
          h('p', { className: 'md-shelf-sub' }, format('envGuideAlways'))),
        footer: [
          h(KitButton, { key: 'never', variant: 'outline', onClick: props.onNever }, format('envGuideNever')),
          h(KitButton, { key: 'ok', variant: 'primary', onClick: props.onClose }, format('envGuideOk')),
        ],
      })
    }

    /**
     * Live typesetting-engine status, shared by the settings row and the three
     * lights so one screen probes once instead of once per component (DEC-0013).
     * @returns {{ info: object | null, engine: string, typst: boolean, version: string, busy: boolean, note: string, error: string, install: Function, reload: Function }} the state.
     */
    function useEngineStatus() {
      const [info, setInfo] = useState(null)
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState('')
      const [preferenceNote, setPreferenceNote] = useState('')
      const [error, setError] = useState('')
      const load = () => {
        void request('GET', 'engine')
          .then(payload => { setError(''); setInfo(payload) })
          .catch(failure => {
            // Keep the install button available even when the probe fails: the
            // POST does not depend on it, and a dead row hides the only fix.
            setError(String(failure && failure.message ? failure.message : failure))
            setInfo({ engine: 'latex', source: 'missing', version: '', installed: false })
          })
      }
      useEffect(() => { load() }, [])
      const install = () => {
        setBusy(true)
        setNote('')
        void request('POST', 'engine')
          .then(() => { setNote(format('envEngineInstalled')); load() })
          .catch(failure => setNote(format('envEngineFailed', {
            reason: String(failure && failure.message ? failure.message : failure),
          })))
          .finally(() => setBusy(false))
      }
      /**
       * Save the article/guide PDF engine preference. The Host resolves it at
       * start-up (like installing Typst), so the note says restart.
       * @param {'auto'|'latex'|'typst'} value - the preference.
       * @returns {void}
       */
      const setPreference = value => {
        if (busy) return
        setBusy(true)
        setPreferenceNote('')
        void request('POST', 'typeset', { preference: value })
          .then(payload => {
            setInfo(current => (current === null ? current : {
              ...current,
              preference: payload !== null && typeof payload === 'object' && typeof payload.preference === 'string'
                ? payload.preference
                : value,
            }))
            setPreferenceNote(format('settingsTypesetSaved'))
          })
          .catch(failure => setPreferenceNote(format('settingsTypesetFailed', {
            reason: String(failure && failure.message ? failure.message : failure),
          })))
          .finally(() => setBusy(false))
      }
      const engine = info === null ? '' : String(info.engine ?? '')
      return {
        info,
        engine,
        typst: engine === 'typst',
        version: info === null ? '' : String(info.version ?? ''),
        busy,
        note,
        preferenceNote,
        error,
        install,
        setPreference,
        reload: load,
      }
    }

    /**
     * Typesetting engine status and the on-demand Typst install (DEC-0013).
     * The install button only shows when Typst is not in charge; the note says a
     * restart is needed because the Host resolves the engine once at start-up.
     * @param {{ state: object }} props - the shared engine state from `useEngineStatus`.
     * @returns {import('react').ReactElement} the settings row.
     */
    function EngineRow(props) {
      const state = props.state
      const source = state.info === null ? '' : String(state.info.source ?? '')
      // "LaTeX typesets for now" is only true when LaTeX exists; with neither
      // engine installed the row has to say that instead.
      const none = state.info !== null && state.info.articleAvailable === false
      const label = state.typst
        ? format('envEngineTypst', { version: state.version === '' ? '?' : state.version })
        : none
          ? format('settingsTypesetMissingAll')
          : source === 'forced' ? format('envEngineForced') : format('envEngineMissing')
      return h('div', { className: 'md-settings-row' },
        h('span', null, `${format('envEngine')}：${label}`),
        state.busy
          ? h('span', { className: 'md-shelf-sub' }, format('envEngineInstalling'))
          : state.info === null || !state.typst
            ? h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: state.install,
            }, format('envEngineInstall'))
            : null,
        state.note === '' ? null : h('span', { className: 'md-shelf-sub' }, state.note),
        state.error === '' ? null : h('span', { className: 'md-shelf-sub' }, state.error),
      )
    }

    /**
     * The generated-PDF engine preference: LaTeX for quality, Typst for speed.
     * Translation and the overlay keep the engine resolved for speed; only
     * article/guide PDFs follow this row. The Host reads it at start-up, so the
     * note says a restart is needed.
     * @param {{ state: object }} props - the shared engine state from `useEngineStatus`.
     * @returns {import('react').ReactElement} the row.
     */
    function TypesetRow(props) {
      const state = props.state
      const info = state.info === null ? {} : state.info
      const preference = ['auto', 'latex', 'typst'].includes(info.preference) ? info.preference : 'auto'
      const articleEngine = String(info.articleEngine ?? '')
      const available = info.articleAvailable !== false
      const engineLabel = articleEngine === 'typst'
        ? format('settingsTypesetTypst')
        : articleEngine === 'latex' ? format('settingsTypesetLatex') : format('settingsTypesetUnknown')
      const missing = available
        ? ''
        : info.articleReason === 'latex-missing'
          ? format('settingsTypesetMissingLatex')
          : info.articleReason === 'typst-missing'
            ? format('settingsTypesetMissingTypst')
            : format('settingsTypesetMissingAll')
      const options = [
        ['auto', 'settingsTypesetAuto'],
        ['latex', 'settingsTypesetLatex'],
        ['typst', 'settingsTypesetTypst'],
      ]
      return h(React.Fragment, null,
        h('div', { className: 'md-settings-row md-typeset-row' },
          h('span', null, format('settingsTypesetEngine')),
          h('div', { className: 'md-typeset-options' }, options.map(([id, label]) => h(KitButton, {
            key: id,
            type: 'button',
            className: 'md-btn md-btn-small',
            'aria-pressed': preference === id ? 'true' : 'false',
            disabled: state.busy === true,
            onClick: () => state.setPreference(id),
          }, format(label))))),
        h('p', { className: 'md-shelf-sub' }, format('settingsTypesetHint')),
        h('p', { className: 'md-shelf-sub' }, `${format('settingsTypesetCurrent', { engine: engineLabel })}${missing === '' ? '' : ` · ${missing}`}`),
        state.preferenceNote === '' ? null : h('p', { className: 'md-shelf-sub' }, state.preferenceNote)
      )
    }

    /**
     * The PyMuPDF/Pillow install state: the small alternative to the 63 MB
     * toolkit, for a machine whose Python already works. The Host runs pip in the
     * background and this polls it, so no request waits for a download.
     * @param {Function} [onReady] - called once when the packages are in place.
     * @returns {{ progress: object | null, installing: boolean, ready: boolean, busy: boolean, start: Function }} the state.
     */
    function usePipPackages(onReady) {
      const [progress, setProgress] = useState(null)
      const [busy, setBusy] = useState(false)
      const load = () => {
        void request('GET', 'pip-packages')
          .then(payload => {
            if (payload === null || typeof payload !== 'object') return
            setProgress(payload.progress === undefined ? null : payload.progress)
          })
          // A dropped poll is a blip; the next tick asks again.
          .catch(() => {})
      }
      useEffect(() => { load() }, [])
      const installing = progress !== null && progress.installing === true
      useEffect(() => {
        if (!installing) return undefined
        const timer = setInterval(load, 1200)
        return () => clearInterval(timer)
      }, [installing])
      const ready = progress !== null && progress.phase === 'done'
      const told = useRef(false)
      useEffect(() => {
        if (!ready || told.current) return
        told.current = true
        if (typeof onReady === 'function') onReady()
      }, [ready])
      const start = () => {
        setBusy(true)
        void request('POST', 'pip-packages')
          .then(() => { load() })
          .catch(failure => {
            setProgress({ installing: false, phase: 'error', error: String(failure && failure.message ? failure.message : failure), code: 'request-failed' })
          })
          .finally(() => setBusy(false))
      }
      return { progress, installing, ready, busy, start }
    }

    /**
     * The Python packages the bundled tools need. Two clicks used to be three
     * steps — copy a command, open a terminal, run it — so the row installs them
     * itself now; the command stays in a folded block for offline machines.
     * @param {{ state: object }} props - the shared state from `usePipPackages`.
     * @returns {import('react').ReactElement} the row.
     */
    function PipPackagesRow(props) {
      const state = props.state === undefined || props.state === null ? {} : props.state
      const progress = state.progress === undefined ? null : state.progress
      const installing = state.installing === true
      const ready = state.ready === true
      const failed = progress !== null && progress.phase === 'error'
      // "No usable Python" is not a pip failure: the only fix is the 63 MB
      // toolkit, so the row offers exactly that instead of an English launcher
      // error the user cannot act on.
      const noPython = failed && progress !== null && String(progress.code ?? '') === 'no-python'
      const status = ready
        ? format('envPipReady')
        : installing
          ? format('envPipInstalling')
          : noPython
            ? format('envPipNoPython')
            : format('envPipHint')
      const startToolkit = () => {
        if (typeof props.onInstallToolkit === 'function') props.onInstallToolkit()
      }
      return h(React.Fragment, null,
        h('div', { className: 'md-settings-row' },
          h('span', null, `${format('envPipPackages')}：${status}`),
          installing || ready
            ? null
            : noPython
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-btn-primary',
                disabled: state.busy === true || typeof props.onInstallToolkit !== 'function',
                onClick: startToolkit,
              }, format('envPipUseToolkit'))
              : h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                disabled: state.busy === true,
                onClick: () => { if (typeof state.start === 'function') state.start() },
              }, format(failed ? 'envToolkitRetry' : 'envPipInstall'))),
        failed && !noPython && progress !== null && String(progress.error ?? '') !== ''
          ? h('p', { className: 'md-settings-note' }, format('envToolkitFailed', { reason: String(progress.error) }))
          : null,
        noPython ? h('p', { className: 'md-shelf-sub' }, format('envPipNoPythonHint')) : null,
        installing && progress !== null && String(progress.tail ?? '') !== ''
          ? h('p', { className: 'md-shelf-sub' }, String(progress.tail))
          : null,
        h('details', { className: 'md-details' },
          h('summary', { className: 'md-details-summary' }, format('envPipManual')),
          h('p', { className: 'md-shelf-sub' }, format('envPipManualHint')),
          h('code', { className: 'md-path' }, format('envPipCommand')))
      )
    }

    /**
     * One human line for an in-flight toolkit install, shared by the row and the
     * translate light so both say the same thing at the same moment.
     * @param {object | null} state - the toolkit state.
     * @returns {string} the phase line, or '' when nothing is running.
     */
    function toolkitProgressText(state) {
      const progress = state === null || state === undefined || state.progress === undefined ? null : state.progress
      if (progress === null || progress.installing !== true) return ''
      const phases = {
        download: 'envToolkitPhaseDownload',
        extract: 'envToolkitPhaseExtract',
        wheels: 'envToolkitPhaseWheels',
        pip: 'envToolkitPhasePip',
        probe: 'envToolkitPhaseProbe',
        done: 'envToolkitPhaseDone',
      }
      const key = phases[String(progress.phase ?? '')]
      const name = key === undefined ? format('envToolkitPhaseDownload') : format(key)
      const total = Number(progress.total) || 0
      const done = Number(progress.done) || 0
      const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0
      return percent > 0
        ? format('envToolkitPercent', { phase: name, percent })
        : format('envToolkitInstalling', { phase: name })
    }

    /**
     * The reading-toolkit install state, shared by the settings row and the
     * translate light. The Host installs in the background and this polls its
     * progress, which keeps a 63 MB download out of one request.
     * @param {Function} [onReady] - called once when the toolkit becomes ready, so
     *   the reader's buttons stop being gray without a page reload.
     * @returns {{ info: object | null, progress: object | null, installing: boolean, ready: boolean, busy: boolean, error: string, note: string, start: Function }} the state.
     */
    function useToolkitStatus(onReady) {
      const [info, setInfo] = useState(null)
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState('')
      const [error, setError] = useState('')
      const load = () => {
        void request('GET', 'toolkit')
          .then(payload => {
            setInfo(payload)
            const failed = payload === null || payload.progress === undefined
              ? ''
              : String(payload.progress.error ?? '')
            const code = payload === null || payload.progress === undefined
              ? ''
              : String(payload.progress.code ?? '')
            // Only the Host's own failure counts: a dropped poll is a network
            // blip, and a finished install clears whatever the last attempt said.
            if (payload !== null && payload.ready === true) setError('')
            else if (failed !== '') setError(code === '' ? failed : `${failed}（${code}）`)
            else setError('')
          })
          // A failed poll must not paint "安装失败": the next tick asks again.
          .catch(() => {})
      }
      useEffect(() => { load() }, [])
      const progress = info === null || info.progress === undefined ? null : info.progress
      const installing = progress !== null && progress.installing === true
      useEffect(() => {
        if (!installing) return undefined
        const timer = setInterval(load, 1200)
        return () => clearInterval(timer)
      }, [installing])
      const ready = info !== null && info.ready === true
      const told = useRef(false)
      useEffect(() => {
        if (!ready || told.current) return
        told.current = true
        setNote(format('envToolkitDone'))
        if (typeof onReady === 'function') onReady()
      }, [ready])
      const start = () => {
        setBusy(true)
        setError('')
        setNote('')
        void request('POST', 'toolkit')
          .then(() => { load() })
          .catch(failure => setError(String(failure && failure.message ? failure.message : failure)))
          .finally(() => setBusy(false))
      }
      return { info, progress, installing, ready, busy, error, note, start }
    }

    /**
     * One-click install of the reading toolkit: a portable Python plus PyMuPDF
     * and Pillow, downloaded by the Host. Translation and export need it;
     * reading, notes and questions never do, so this row is an offer, not a
     * gate.
     * @param {{ state: object, compact?: boolean }} props - shared state from
     *   `useToolkitStatus`, and whether the long hint is worth the space here.
     * @returns {import('react').ReactElement} the settings row.
     */
    function ToolkitRow(props) {
      const state = props.state
      const info = state.info
      const progress = state.progress
      const ready = state.ready === true
      const installing = state.installing === true
      const total = progress === null ? 0 : Number(progress.total) || 0
      const done = progress === null ? 0 : Number(progress.done) || 0
      const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0
      const status = info === null || info.ok !== true
        ? format('envToolkitMissing')
        : ready
          ? format('envToolkitReady', {
            python: info.python === '' ? '?' : info.python,
            pymupdf: info.pymupdf === '' ? '?' : info.pymupdf,
            pillow: info.pillow === '' ? '?' : info.pillow,
          })
          : format('envToolkitMissing')
      return h(React.Fragment, null,
        h('div', { className: 'md-settings-row' },
          h('span', null, `${format('envToolkit')}：${status}`),
          installing
            ? h('span', { className: 'md-shelf-sub' }, toolkitProgressText(state))
            : ready
              ? null
              : h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                disabled: state.busy === true,
                onClick: state.start,
              }, state.error === ''
                ? format('envToolkitInstallSize', { size: info !== null && typeof info.size === 'string' && info.size !== '' ? info.size : '63 MB' })
                : format('envToolkitRetry'))
        ),
        state.busy && !installing ? h('p', { className: 'md-shelf-sub' }, format('envToolkitInstalling', { phase: format('envToolkitPhaseDownload') })) : null,
        props.compact === true ? null : h('p', { className: 'md-shelf-sub' }, format('envToolkitSettingsHint')),
        state.note === '' ? null : h('p', { className: 'md-shelf-sub' }, state.note),
        state.error === '' ? null : h('p', { className: 'md-settings-note' }, format('envToolkitFailed', { reason: state.error }))
      )
    }

    /**
     * Three lights for the environment tab: what reading, translation and
     * typesetting need, and the one action that fixes the missing piece. Reading
     * is always on — the reader is pdf.js in the bundle and installs nothing.
     * @param {{ envTools: object, toolkit: object, engine: object, model: object | null, onOpenAi: Function }} props - the states and where to send the user.
     * @returns {import('react').ReactElement} the block.
     */
    function EnvLights(props) {
      const envTools = props.envTools === undefined ? {} : props.envTools
      const toolkit = props.toolkit
      const engine = props.engine
      const model = props.model === undefined ? null : props.model
      const typst = engine !== null && engine !== undefined && engine.typst === true
      const tex = envTools.tex === true
      const typesetOk = typst || tex
      const modelOk = model !== null && model.images === true
      const toolkitOk = toolkit !== null && toolkit !== undefined && toolkit.ready === true
      const installing = toolkit !== null && toolkit !== undefined && toolkit.installing === true
      const translateOk = toolkitOk && typesetOk && modelOk
      const engineLabel = typst
        ? format('envLampTypst', { version: engine.version === '' ? '?' : engine.version })
        : tex ? format('envLampTex') : format('envLampNone')
      const toolkitLabel = toolkitOk
        ? format('envLampToolkit', { python: toolkit.info === null || toolkit.info === undefined || toolkit.info.python === '' ? '?' : toolkit.info.python })
        : installing ? toolkitProgressText(toolkit) : format('envLampMissingToolkit')
      const modelLabel = modelOk ? `${model.provider} / ${model.model}` : format('envLampMissingModel')
      const missing = []
      if (!toolkitOk) missing.push(installing ? toolkitLabel : format('envLampMissingToolkit'))
      if (!typesetOk) missing.push(format('envLampMissingEngine'))
      if (!modelOk) missing.push(format('envLampMissingModel'))
      const lamp = (key, ok, name, text, action) => h('div', {
        key,
        className: `md-env-lamp${ok ? '' : ' md-env-lamp-missing'}`,
      },
        h('span', { className: 'md-env-dot', 'aria-hidden': true }),
        h('span', { className: 'md-env-lamp-name' }, name),
        h('span', { className: 'md-env-lamp-text', title: text }, text),
        action === null || action === undefined ? null : action)
      const installToolkit = toolkitOk || installing
        ? null
        : h(KitButton, {
          type: 'button', className: 'md-btn md-btn-small',
          disabled: toolkit.busy === true,
          onClick: toolkit.start,
        }, format('envToolkitInstallSize', {
          size: toolkit.info !== null && toolkit.info !== undefined && typeof toolkit.info.size === 'string' && toolkit.info.size !== ''
            ? toolkit.info.size
            : '63 MB',
        }))
      const installEngine = typesetOk
        ? null
        : h(KitButton, {
          type: 'button', className: 'md-btn md-btn-small',
          disabled: engine.busy === true,
          onClick: engine.install,
        }, format('envLampInstallEngine'))
      const pickModel = modelOk || typeof props.onOpenAi !== 'function'
        ? null
        : h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: props.onOpenAi }, format('envLampPickModel'))
      const translateAction = installToolkit ?? installEngine ?? pickModel
      return h('div', { className: 'md-env-lights' },
        lamp('read', true, format('envLampRead'), format('envLampReadText'), null),
        lamp('translate', translateOk, format('envLampTranslate'),
          translateOk ? `${toolkitLabel} · ${engineLabel} · ${modelLabel}` : missing.join(' · '),
          translateOk ? null : translateAction),
        lamp('typeset', typesetOk, format('envLampTypeset'),
          typesetOk ? engineLabel : format('envLampNone'),
          typesetOk ? null : installEngine)
      )
    }

export {
  EnvGuide,
  EngineRow,
  TypesetRow,
  PipPackagesRow,
  ToolkitRow,
  EnvLights,
  useEngineStatus,
  usePipPackages,
  useToolkitStatus,
  toolkitProgressText,
}
