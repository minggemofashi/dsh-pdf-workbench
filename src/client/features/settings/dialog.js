/**
 * The settings dialog: eight tabs (shortcuts, reader, ink, AI, environment,
 * library, data, about) rendered through the host kit.
 *
 * The stored side of each tab lives in `prefs.js`; this module is the surface:
 * it reads once, writes through those helpers, and keeps the tabs' own
error/hint state. A tab only changes what its own rows show.
 * @module dsh-pdf-workbench/client/features/settings/dialog
 */

import React from 'react'
import { EngineRow, EnvSteps, PipPackagesRow, TypesetRow, useEngineStatus, usePipPackages, useToolkitStatus } from '../env/env.js'
import { openExternalLink, openFeedbackIssue } from '../../shared/feedback.js'
import { ClockPane } from './clock.js'
import { ocrInfo as loadOcrInfo } from '../ocr/client.js'
import { SplitStart } from '../split/start.js'
import { DEFAULT_SETTINGS_TAB, SETTINGS_TABS } from './tabs.js'
import { PressurePad } from '../ink/pressure.js'
import { Shelf } from '../shelf/shelf.js'
import { ENDPOINT, errorText, request } from '../../shared/api.js'
import { COLOR_FIELD_SEED, ColorField } from '../../shared/color-field.js'
import { listNotices } from '../../shared/notices.js'
import { normalizeHex } from '../../shared/color.js'
import { HEAT_PALETTES, HEAT_PALETTE_IDS, heatBaseColor } from '../../shared/heat.js'
import { useHostUi } from '../../shared/host-ui.js'
import { clientContext } from '../../shared/plugin-context.js'
import { KitButton, KitInput, KitModal } from '../../shared/kit.js'
import { GITHUB_URL, PYTHON_URL, TEXLIVE_URL } from '../../shared/links.js'
import { format, translate } from '../../shared/locale.js'
import { readMindmapStyle, writeMindmapStyle } from '../../shared/mindmap-style.js'
import { h, useCallback, useEffect, useRef, useState } from '../../shared/react.js'
import { TRANSLATE_AUTO_OVERLAY, TRANSLATE_SKIP_ASK, STORAGE_KEEP_DAYS_KEY } from '../../shared/storage-keys.js'
import { figureAddonAvailable } from './addons.js'
import {
  SHORTCUT_ACTIONS, bindingLabel, bindingList, bindingOf, isPortableSetting, loadAiCatalog,
  readAiChoice, readImportSplitChoice, readOutputMode, readPageCacheLimit, readPrefBool, readShortcutBindings,
  refreshXiaolaiFont, useChromeAutoHideChoice, usePaperMode, writeAiChoice,
  writeImportSplitChoice, writeOutputMode, writePageCacheLimit, writePrefBool, writeShortcutBindings,
} from './prefs.js'

    /**
     * A stored notice timestamp as the user's local date and time.
     * @param {unknown} value - ISO string from the Host log.
     * @returns {string} display text (the raw value when it cannot be parsed).
     */
    function noticeStamp(value) {
      const stamp = typeof value === 'string' ? Date.parse(value) : Number.NaN
      return Number.isFinite(stamp) ? new Date(stamp).toLocaleString() : String(value ?? '')
    }

    /** The locale key naming each heat-map palette. */
    const HEATMAP_PALETTE_LABELS = Object.freeze({
      default: 'heatmapPaletteDefault',
      green: 'heatmapPaletteGreen',
      orange: 'heatmapPaletteOrange',
      purple: 'heatmapPalettePurple',
      red: 'heatmapPaletteRed',
    })

    /**
     * The heat-map appearance row: one dot per preset, a custom entry that
     * opens the reusable colour field, and a reset. Fully controlled by
     * `style` + `onChange`, so the Settings tab stays a list of rows and the
     * render test can drive this piece without the whole dialog.
     * @param {{ style?: { label?: string, palette?: string, customColor?: string }, onChange: Function }} props - the library's style and its writer.
     * @returns {import('react').ReactElement} the row.
     */
    /**
     * The five level cutoffs (levels 2-6 start, in minutes). Level 1 starts at
     * one minute and the store keeps the list strictly ascending, so the row
     * only has to hand the edited array back.
     * @param {{ levels?: number[], onChange: Function }} props - the stored cutoffs and the style writer.
     * @returns {import('react').ReactElement} the row.
     */
    function HeatLevelField(props) {
      const levels = Array.isArray(props.levels) && props.levels.length === 5
        ? props.levels
        : [10, 20, 30, 60, 120]
      const setLevel = (index, raw) => {
        const minutes = Math.round(Number(String(raw).trim()))
        if (!Number.isFinite(minutes) || minutes < 1) return
        const next = levels.slice()
        next[index] = Math.min(43200, minutes)
        props.onChange({ levels: next })
      }
      return h('div', { className: 'md-heatmap-levels' }, levels.map((minutes, index) => h('label', {
        key: index,
        className: 'md-heatmap-level-field',
        title: format('heatmapLevelStart', { n: index + 2 }),
      },
        h('span', { className: 'md-heatmap-level-label' }, format('heatmapLevelStart', { n: index + 2 })),
        h(KitInput, {
          className: 'md-settings-input md-heatmap-level-input',
          value: String(minutes),
          inputMode: 'numeric',
          'aria-label': format('heatmapLevelStart', { n: index + 2 }),
          onChange: value => setLevel(index, value),
        }))))
    }

    function HeatmapStyleField(props) {
      const style = props.style ?? { label: '', palette: 'default', customColor: '' }
      const paletteLabel = id => format(HEATMAP_PALETTE_LABELS[id] ?? 'heatmapPaletteDefault')
      const pick = id => {
        if (id !== 'custom') {
          props.onChange({ palette: id })
          return
        }
        // Start the wheel from the colour the library wears today, so the
        // switch to "custom" is a nudge, not a reset.
        const seed = normalizeHex(heatBaseColor(style)) || COLOR_FIELD_SEED
        props.onChange({ palette: 'custom', customColor: style.customColor || seed })
      }
      return h(React.Fragment, null,
        h('div', { className: 'md-settings-row md-heatmap-style-row' },
          h('span', { title: format('settingsShelfPaletteHint') }, format('settingsShelfPalette')),
          h('div', {
            className: 'md-heatmap-palette',
            role: 'group',
            'aria-label': format('settingsShelfPalette'),
          },
            HEAT_PALETTE_IDS.map(id => h('button', {
              key: id,
              type: 'button',
              className: 'md-heatmap-palette-swatch',
              style: { background: HEAT_PALETTES[id] },
              title: paletteLabel(id),
              'aria-label': paletteLabel(id),
              'data-palette': id,
              'aria-pressed': style.palette === id ? 'true' : 'false',
              onClick: () => pick(id),
            })),
            h('button', {
              key: 'custom',
              type: 'button',
              className: 'md-heatmap-palette-custom',
              title: format('heatmapPaletteCustom'),
              'aria-label': format('heatmapPaletteCustom'),
              'aria-pressed': style.palette === 'custom' ? 'true' : 'false',
              onClick: () => pick('custom'),
            },
              h('span', {
                className: 'md-heatmap-palette-custom-dot',
                style: { background: normalizeHex(style.customColor) || 'conic-gradient(from 0deg, #ff5f6d, #ffc371, #47cf73, #4c8dff, #a45cff, #ff5f6d)' },
                'aria-hidden': true,
              }),
              format('heatmapPaletteCustom')),
            h(KitButton, {
              key: 'reset',
              type: 'button',
              className: 'md-btn md-btn-small md-btn-ghost',
              title: format('settingsShelfPaletteHint'),
              onClick: () => props.onChange({ palette: 'default', customColor: '' }),
            }, format('heatmapPaletteReset')))
        ),
        h('p', { className: 'md-shelf-sub' }, format('settingsShelfPaletteHint')),
        style.palette === 'custom'
          ? h(ColorField, {
            className: 'md-heatmap-color-field',
            value: style.customColor,
            label: format('settingsShelfPalette'),
            presets: HEAT_PALETTE_IDS
              .filter(id => id !== 'default')
              .map(id => ({ id, color: HEAT_PALETTES[id], label: paletteLabel(id) })),
            onChange: hex => props.onChange({ palette: 'custom', customColor: hex }),
          })
          : null)
    }

    /**
     * The rows of the AI models tab, in display order. 整章翻译 and 阅读器会话
     * always exist; 绘图 belongs to the optional dsh-math-figure add-on, so its
     * row (and the note that says when it calls a model) only appears while the
     * add-on list reports it installed and enabled.
     * @param {object[]} addons - rows from `GET /pdfdesk/addons`.
     * @returns {Array<{ kind: string, label: string, imagesOnly: boolean, hintKey?: string }>} the rows.
     */
    function aiModelRows(addons) {
      const rows = [
        { kind: 'translate', label: format('settingsAiTranslate'), imagesOnly: true },
        { kind: 'session', label: format('settingsAiSession'), imagesOnly: false, hintKey: 'settingsAiSessionHint' },
      ]
      if (figureAddonAvailable(addons)) {
        rows.push({ kind: 'figure', label: format('settingsAiFigure'), imagesOnly: false, hintKey: 'settingsAiFigureHint' })
      }
      return rows
    }

    /**
     * One AI feature's row: follow the deployment default or pin one model from
     * the inventory DSH actually exposes. `row.hintKey` adds its note below the
     * row (绘图 explains that it only calls a model on a click). Exported so
     * the plain-Node render can pin the gated row and both choice states.
     * @param {{ row: { kind: string, label: string, imagesOnly?: boolean, hintKey?: string }, catalog: object, choice: object, onChoose: Function }} props - the row, the model inventory, the stored choice and its writer.
     * @returns {import('react').ReactElement} the row and its optional note.
     */
    function AiModelRow(props) {
      const { row, catalog, choice, onChoose } = props
      const following = choice.mode !== 'pinned'
      const current = following ? catalog.default : choice
      const currentValue = current === null || current === undefined ? '' : `${current.provider}|${current.model}`
      const groups = catalog.providers.map(provider => ({
        provider,
        models: (Array.isArray(provider.models) ? provider.models : []).filter(model => row.imagesOnly !== true
          || (Array.isArray(model.modalities) && model.modalities.includes('image'))),
      })).filter(group => group.models.length > 0)
      const known = groups.some(group => group.models.some(model => `${group.provider.id}|${model.id}` === currentValue))
      return h(React.Fragment, null,
        h('div', { className: 'md-settings-row' },
          h('span', { title: format('settingsAiHint') }, row.label),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small',
            title: format('settingsAiFollowHint'),
            onClick: () => {
              if (!following) {
                onChoose(row.kind, { mode: 'follow' })
                return
              }
              if (catalog.default !== null) {
                onChoose(row.kind, {
                  mode: 'pinned',
                  provider: catalog.default.provider,
                  model: catalog.default.model,
                })
              }
            },
          }, `${format('settingsAiFollow')}：${following ? format('settingsAiOn') : format('settingsAiOff')}`),
          h('select', {
            className: 'md-settings-input',
            value: currentValue,
            'aria-label': row.label,
            onChange: event => {
              const parts = String(event.target.value).split('|')
              if (parts.length !== 2 || parts[0] === '') return
              onChoose(row.kind, { mode: 'pinned', provider: parts[0], model: parts[1] })
            },
          },
            currentValue === '' ? h('option', { value: '' }, format('settingsAiNoDefault')) : null,
            currentValue !== '' && !known
              ? h('option', { value: currentValue }, `${current.provider} / ${current.model}`)
              : null,
            groups.map(group => h('optgroup', { key: group.provider.id, label: group.provider.name },
              group.models.map(model => h('option', {
                key: `${group.provider.id}|${model.id}`,
                value: `${group.provider.id}|${model.id}`,
              }, model.name))))
          )
        ),
        row.hintKey === undefined ? null : h('p', { className: 'md-settings-note' }, format(row.hintKey)))
    }

    function SettingsDialog(props) {
      const hostUi = useHostUi()
      const paper = usePaperMode()
      const chromeAutoHide = useChromeAutoHideChoice()
      const envTools = props.envTools ?? { python: false, tex: false }
      // The env tab and the library page show the same two installers through
      // one shared state each, so a running install is not polled twice.
      const engine = useEngineStatus()
      const toolkit = useToolkitStatus(props.onToolkitReady)
      const pipPackages = usePipPackages(props.onToolkitReady)
      // The pomodoro tab belongs to the separate `dsh-study-clock` bundle: with
      // that bundle missing or disabled the tab would offer settings nothing
      // reads, so it is hidden instead. An unknown state (`null`) keeps it.
      const clockAddon = Array.isArray(props.addons) ? props.addons.find(row => row.key === 'study-clock') : undefined
      const clockTab = clockAddon === undefined || (clockAddon.installed !== false && clockAddon.enabled !== false)
      // The dialog is paged: reading switches, the keyboard table, the toolchain
      // check, and the about/update row. Tabs keep it from becoming a long scroll.
      const [tab, setTab] = useState(() => {
        const wanted = props.initialTab ?? DEFAULT_SETTINGS_TAB
        // A caller (the pomodoro capsule) may ask for a tab that is not drawn.
        return wanted === 'clock' && !clockTab ? DEFAULT_SETTINGS_TAB : wanted
      })
      const [pageCacheLimit, setPageCacheLimit] = useState(() => readPageCacheLimit())
      // The reader's default deliverable for a new session; the session seed is
      // its only consumer, so this row holds the value for the dialog alone.
      const [outputMode, setOutputMode] = useState(() => readOutputMode())
      // Mindmap reading layout: C 聚焦图谱 (default) or A 轨道图. Light/dark
      // follows the DSH theme and is deliberately not a second preference.
      const [mindmapStyle, setMindmapStyle] = useState(() => readMindmapStyle())
      // Same value the import dialog's "remember" checkbox writes; the row here
      // is how the user gets the question back.
      const [importSplitChoice, setImportSplitChoice] = useState(() => readImportSplitChoice())
      const [bindings, setBindingsState] = useState(() => readShortcutBindings())
      // The action being recorded; a key press fills it, Escape cancels.
      const [listening, setListening] = useState('')
      // Optional handwriting font: downloaded or imported on demand.
      const [font, setFont] = useState(null)
      const [fontBusy, setFontBusy] = useState(false)
      const [fontNote, setFontNote] = useState('')
      const fontInput = useRef(null)
      useEffect(() => {
        request('GET', 'font')
          .then(payload => {
            setFont(payload !== null && typeof payload === 'object'
              ? { installed: payload.installed === true, bytes: Number(payload.bytes) || 0 }
              : { installed: false, bytes: 0 })
          })
          .catch(() => setFont({ installed: false, bytes: 0 }))
      }, [])
      // The model inventory is read only when the AI tab opens, so the rest of
      // the dialog stays cheap. The route is read-only by contract.
      const [aiCatalog, setAiCatalog] = useState(null)
      const [aiCatalogError, setAiCatalogError] = useState('')
      useEffect(() => {
        // Only the AI tab reads this inventory: the environment tab shows the
        // two installers and leaves the model where it is chosen.
        if (tab !== 'ai' || aiCatalog !== null) return
        loadAiCatalog()
          .then(value => setAiCatalog(value))
          .catch(error => setAiCatalogError(error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)))
      }, [tab, aiCatalog])
      // Chapter OCR bills the DeepSeek balance, not the chat model chosen above;
      // the AI tab states both facts. `info` only reports whether a credential is
      // configured — it reads none.
      const [ocrInfo, setOcrInfo] = useState(null)
      const [ocrInfoError, setOcrInfoError] = useState('')
      useEffect(() => {
        if (tab !== 'ai' || ocrInfo !== null || ocrInfoError !== '') return
        loadOcrInfo()
          .then(value => setOcrInfo(value))
          .catch(error => setOcrInfoError(error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)))
      }, [tab, ocrInfo, ocrInfoError])
      // One stored choice per AI feature, plus the last self-check result.
      const [aiChoices, setAiChoices] = useState(() => ({
        translate: readAiChoice('translate'),
        session: readAiChoice('session'),
        figure: readAiChoice('figure'),
      }))
      const [aiProbe, setAiProbe] = useState(null)
      const [aiProbeBusy, setAiProbeBusy] = useState(false)
      const chooseAi = (kind, choice) => {
        writeAiChoice(kind, choice)
        setAiChoices(current => ({ ...current, [kind]: choice }))
        // The reader's translation gate reads the same stored choice; tell the
        // shell so a pinned model takes effect without a page reload.
        if (typeof props.onAiChange === 'function') props.onAiChange()
      }
      const fontAction = async (action, data) => {
        setFontBusy(true)
        setFontNote('')
        try {
          const payload = await request('POST', 'font', { action, data })
          const state = {
            installed: payload !== null && payload.installed === true,
            bytes: payload === null || payload === undefined ? 0 : Number(payload.bytes) || 0,
          }
          setFont(state)
          await refreshXiaolaiFont()
          if (action === 'download' && state.installed) {
            setFontNote(format('fontDownloaded', { mb: (state.bytes / 1048576).toFixed(1) }))
          } else if (action === 'install' && state.installed) {
            setFontNote(format('fontImported'))
          } else if (action === 'remove') {
            setFontNote(format('fontRemovedNote'))
          }
        } catch (error) {
          window.alert(`${format('fontFailed')} (${error !== null && error !== undefined && error.message ? error.message : String(error)})`)
        } finally {
          setFontBusy(false)
        }
      }
      const importFont = async event => {
        const file = event.target.files !== undefined && event.target.files.length > 0 ? event.target.files[0] : null
        event.target.value = ''
        if (file === null || file === undefined) return
        setFontBusy(true)
        try {
          const data = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => {
              const result = String(reader.result ?? '')
              resolve(result.slice(result.indexOf(',') + 1))
            }
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(file)
          })
          setFontBusy(false)
          await fontAction('install', data)
        } catch (error) {
          setFontBusy(false)
          window.alert(`${format('fontFailed')} (${error !== null && error !== undefined && error.message ? error.message : String(error)})`)
        }
      }
      // Data migration: pack on this machine, then choose a ZIP to upload. The
      // upload response carries the Host's verified manifest and a temp path, so
      // the ordinary JSON import below never has to trust a hand-typed path.
      const [dataBusy, setDataBusy] = useState('')
      const [dataPath, setDataPath] = useState('')
      const [dataFileName, setDataFileName] = useState('')
      const [dataInfo, setDataInfo] = useState(null)
      const [dataRoots, setDataRoots] = useState({})
      const [dataStrategy, setDataStrategy] = useState('merge')
      const [dataReport, setDataReport] = useState(null)
      // General-conversation attachment root: a Host setting, not a local pref.
      const [attachmentRoot, setAttachmentRoot] = useState(null)
      const [attachmentRootDraft, setAttachmentRootDraft] = useState('')
      const [attachmentRootBusy, setAttachmentRootBusy] = useState(false)
      const [attachmentRootNote, setAttachmentRootNote] = useState('')
      const [attachmentRootError, setAttachmentRootError] = useState('')
      const applyAttachmentRoot = useCallback(payload => {
        if (payload === null || typeof payload !== 'object' || typeof payload.root !== 'string' || payload.root === '') {
          throw new Error('invalid attachment settings response')
        }
        setAttachmentRoot({
          root: payload.root,
          defaultRoot: typeof payload.defaultRoot === 'string' ? payload.defaultRoot : payload.root,
          custom: payload.custom === true,
        })
        setAttachmentRootDraft(payload.root)
      }, [])
      const loadAttachmentRoot = useCallback(async () => {
        setAttachmentRootError('')
        try {
          applyAttachmentRoot(await request('GET', 'general/attachment-settings'))
        } catch (error) {
          setAttachmentRootError(errorText(error))
        }
      }, [applyAttachmentRoot])
      useEffect(() => {
        if (tab !== 'data' || attachmentRoot !== null) return
        void loadAttachmentRoot()
      }, [tab, attachmentRoot, loadAttachmentRoot])
      const saveAttachmentRoot = async value => {
        if (attachmentRootBusy) return
        const root = String(value ?? '').trim()
        if (root === '') {
          setAttachmentRootNote(`${format('settingsGeneralAttachmentFailed')}${format('settingsGeneralAttachmentEmpty')}`)
          return
        }
        setAttachmentRootBusy(true)
        setAttachmentRootNote('')
        try {
          applyAttachmentRoot(await request('POST', 'general/attachment-settings', { action: 'set', root }))
          setAttachmentRootNote(format('settingsGeneralAttachmentSaved'))
        } catch (error) {
          setAttachmentRootNote(`${format('settingsGeneralAttachmentFailed')}${errorText(error)}`)
        } finally {
          setAttachmentRootBusy(false)
        }
      }
      const pickAttachmentRoot = async () => {
        const uiWorkspace = clientContext === null ? null : clientContext.get('uiWorkspace')
        if (uiWorkspace === null || uiWorkspace === undefined || typeof uiWorkspace.pickDirectory !== 'function') {
          setAttachmentRootNote(format('settingsGeneralAttachmentPickUnavailable'))
          return
        }
        try {
          const picked = await uiWorkspace.pickDirectory({ title: format('settingsGeneralAttachmentPick') })
          if (typeof picked !== 'string' || picked.trim() === '') return
          setAttachmentRootDraft(picked.trim())
          await saveAttachmentRoot(picked.trim())
        } catch (error) {
          setAttachmentRootNote(`${format('settingsGeneralAttachmentFailed')}${errorText(error)}`)
        }
      }
      const resetAttachmentRoot = async () => {
        if (attachmentRootBusy) return
        setAttachmentRootBusy(true)
        setAttachmentRootNote('')
        try {
          applyAttachmentRoot(await request('POST', 'general/attachment-settings', { action: 'reset' }))
          setAttachmentRootNote(format('settingsGeneralAttachmentResetDone'))
        } catch (error) {
          setAttachmentRootNote(`${format('settingsGeneralAttachmentFailed')}${errorText(error)}`)
        } finally {
          setAttachmentRootBusy(false)
        }
      }
      const [cleanupBusy, setCleanupBusy] = useState(false)
      const [cleanupNote, setCleanupNote] = useState('')
      // Blank-session cleanup moved here from the page header, so the header only
      // keeps actions that apply to every screen. The count is reported in place.
      const runCleanup = async () => {
        setCleanupBusy(true)
        setCleanupNote('')
        try {
          const n = typeof props.onCleanupBlanks === 'function'
            ? Number(await props.onCleanupBlanks()) || 0
            : 0
          setCleanupNote(n > 0 ? format('cleanupNotice', { n }) : format('cleanupNone'))
        } catch (error) {
          setCleanupNote(errorText(error))
        } finally {
          setCleanupBusy(false)
        }
      }
      const [backupFonts, setBackupFonts] = useState(false)
      const [exportArtifacts, setExportArtifacts] = useState(false)
      const [pdfExportScope, setPdfExportScope] = useState('both')
      // Packaging runs as a Host job: a real profile's sessions make a
      // synchronous request long enough to be cut by the transport, so a click
      // returns a job id and the finished archives are listed from the backup
      // folder (a deleted/moved archive simply disappears from the list).
      const [exportItems, setExportItems] = useState([])
      const [exportJob, setExportJob] = useState(null)
      const exportBusy = exportJob !== null && exportJob.status === 'running'
      // Translation workflow preferences (fewer repeated clicks per chapter).
      const [skipAsk, setSkipAsk] = useState(() => readPrefBool(TRANSLATE_SKIP_ASK, false))
      const [autoOverlay, setAutoOverlay] = useState(() => readPrefBool(TRANSLATE_AUTO_OVERLAY, true))
      const [backupProjcache, setBackupProjcache] = useState(false)
      const [backupSettings, setBackupSettings] = useState(false)
      // Restore surfaces, read when the data tab opens: the library trash and
      // the migration import's pre-import snapshots. Both were write-only
      // before; the lists are what makes them reversible.
      const [trashItems, setTrashItems] = useState(null)
      const [trashBusy, setTrashBusy] = useState(false)
      const [trashNote, setTrashNote] = useState('')
      const [snapshots, setSnapshots] = useState(null)
      const [snapshotBusy, setSnapshotBusy] = useState(false)
      const [snapshotNote, setSnapshotNote] = useState('')
      const refreshTrash = useCallback(async () => {
        try {
          const payload = await request('GET', 'trash')
          setTrashItems(payload !== null && typeof payload === 'object' && Array.isArray(payload.items) ? payload.items : [])
        } catch {
          setTrashItems([])
        }
      }, [])
      const refreshSnapshots = useCallback(async () => {
        try {
          const payload = await request('GET', 'import-snapshots')
          setSnapshots(payload !== null && typeof payload === 'object' && Array.isArray(payload.items) ? payload.items : [])
        } catch {
          setSnapshots([])
        }
      }, [])
      useEffect(() => {
        if (tab !== 'data') return
        if (trashItems === null) void refreshTrash()
        if (snapshots === null) void refreshSnapshots()
      }, [tab, trashItems, snapshots, refreshTrash, refreshSnapshots])
      const restoreTrash = async entries => {
        if (trashBusy || !Array.isArray(entries) || entries.length === 0) return
        const ask = entries.length > 1 ? format('trashRestoreAllConfirm', { n: entries.length }) : format('trashRestoreConfirm')
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(ask)) return
        setTrashBusy(true)
        setTrashNote('')
        try {
          const payload = await request('POST', 'trash/restore', { entries })
          const restored = payload !== null && typeof payload === 'object' && Array.isArray(payload.restored) ? payload.restored.length : 0
          const failed = payload !== null && typeof payload === 'object' && Array.isArray(payload.failed) ? payload.failed : []
          setTrashNote(failed.length === 0
            ? format('trashRestored', { n: restored })
            : format('trashRestorePartial', { n: restored, failed: failed.length }))
          await refreshTrash()
          if (typeof props.onBooksRepaired === 'function') await props.onBooksRepaired()
        } catch (error) {
          setTrashNote(errorText(error))
        } finally {
          setTrashBusy(false)
        }
      }
      const restoreSnapshot = async name => {
        if (snapshotBusy || typeof name !== 'string' || name === '') return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(format('snapshotRestoreConfirm'))) return
        setSnapshotBusy(true)
        setSnapshotNote('')
        try {
          const payload = await request('POST', 'import-snapshots/restore', { name })
          const restored = payload !== null && typeof payload === 'object' && Array.isArray(payload.restored) ? payload.restored.length : 0
          setSnapshotNote(format('snapshotRestored', { n: restored }))
          await refreshSnapshots()
          if (typeof props.onBooksRepaired === 'function') await props.onBooksRepaired()
        } catch (error) {
          setSnapshotNote(errorText(error))
        } finally {
          setSnapshotBusy(false)
        }
      }
      const dataFail = error => {
        window.alert(`${format('dataFailed')} (${error !== null && error !== undefined && error.message ? error.message : String(error)})`)
      }
      const refreshExports = useCallback(async () => {
        try {
          const payload = await request('GET', 'exports')
          setExportItems(Array.isArray(payload.items) ? payload.items : [])
          const jobs = Array.isArray(payload.jobs) ? payload.jobs : []
          setExportJob(current => {
            if (current === null) return current
            const found = jobs.find(job => job.id === current.id)
            return found === undefined ? current : found
          })
        } catch {
          // The list is informational; a failed read keeps the last copy.
        }
      }, [])
      useEffect(() => { void refreshExports() }, [refreshExports])
      useEffect(() => {
        if (!exportBusy) return undefined
        const timer = setInterval(() => { void refreshExports() }, 1500)
        return () => clearInterval(timer)
      }, [exportBusy, refreshExports])
      const startPackJob = async (path, body) => {
        try {
          const payload = await request('POST', path, body)
          if (payload !== null && payload.job !== null && typeof payload.job === 'object') setExportJob(payload.job)
        } catch (error) {
          window.alert(`${format('exportPackFailed')}${error !== null && error !== undefined && error.message ? error.message : String(error)}`)
        }
      }
      const createDataBackup = async () => {
        setDataReport(null)
        const settings = {}
        if (backupSettings) {
          try {
            for (let index = 0; index < window.localStorage.length; index += 1) {
              const key = window.localStorage.key(index)
              if (typeof key === 'string' && isPortableSetting(key)) {
                settings[key] = window.localStorage.getItem(key) ?? ''
              }
            }
          } catch {
            // storage unavailable: the backup still covers the Host data
          }
        }
        await startPackJob('backup', {
          action: 'create-async',
          include: { fonts: backupFonts, projcache: backupProjcache, settings: backupSettings },
          settings,
        })
      }
      // 「导出书库包」: the library's own data, never its book PDFs.
      const runLibraryExport = async () => {
        await startPackJob('library-export', { includeArtifacts: exportArtifacts, async: true })
      }
      // 只打 PDF 区，和「书库包」「整机迁移包」分开：测试与搬书都方便。
      const runPdfExport = async () => {
        await startPackJob('pdf-export', { scope: pdfExportScope, async: true })
      }
      const openExportLocation = async name => {
        try {
          await request('POST', 'reveal', { name })
        } catch (error) {
          dataFail(error)
        }
      }
      // A package is one file in `backup/`; removing it takes the history entry
      // with it, because the history is a folder scan rather than a side file.
      const deleteExportPackage = async name => {
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(format('exportHistoryDeleteConfirm', { name }))) return
        try {
          await request('POST', 'exports/delete', { name })
          await refreshExports()
        } catch (error) {
          window.alert(`${format('exportHistoryDeleteFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        }
      }
      const inspectDataBackup = async event => {
        const file = Array.from(event.target.files ?? [])[0]
        event.target.value = ''
        if (file === undefined) return
        setDataBusy('inspect')
        setDataInfo(null)
        setDataReport(null)
        try {
          const response = await fetch(`${ENDPOINT}imports?kind=migration&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file })
          const payload = await response.json().catch(() => null)
          if (!response.ok || payload === null || payload.ok !== true) {
            const reason = payload !== null && payload.error !== undefined ? payload.error.message : `HTTP ${response.status}`
            throw new Error(reason)
          }
          const manifest = payload.manifest !== undefined ? payload.manifest : null
          setDataFileName(file.name)
          setDataPath(String(payload.path ?? ''))
          setDataInfo(manifest)
          // Pre-fill only libraries this machine already has under the same id
          // (same-machine restore). A different id gets no guess, because writing
          // another library's annotations into an unrelated root is not reversible.
          const roots = {}
          const libraries = props.libraries ?? []
          const recorded = manifest !== null && manifest.paths !== null && typeof manifest.paths === 'object'
            && manifest.paths.libraries !== null && typeof manifest.paths.libraries === 'object'
            ? manifest.paths.libraries
            : {}
          for (const id of Object.keys(recorded)) {
            const match = libraries.find(item => item.id === id)
            roots[id] = match !== undefined ? match.libraryDir : ''
          }
          setDataRoots(roots)
        } catch (error) {
          dataFail(error)
        } finally {
          setDataBusy('')
        }
      }
      const runDataImport = async () => {
        if (dataPath === '') return
        if (dataStrategy === 'overwrite' && typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(format('dataOverwriteConfirm'))) return
        setDataBusy('import')
        try {
          const payload = await request('POST', 'backup', {
            action: 'import',
            path: dataPath.trim(),
            strategy: dataStrategy,
            libraryRoots: dataRoots,
          }, 180000)
          setDataReport(payload !== null && payload !== undefined ? payload.report : null)
          // The import wrote library files, so the shelf's catalog is stale and
          // the snapshot list just gained a row: refresh both instead of making
          // the user reload the page.
          setSnapshots(null)
          await refreshSnapshots()
          if (typeof props.onBooksRepaired === 'function') await props.onBooksRepaired()
        } catch (error) {
          dataFail(error)
        } finally {
          setDataBusy('')
        }
      }
      // The per-page translation caches are only useful while a chapter is being
      // translated or resumed; the produced PDFs do not need them. One button
      // beats asking the user to find ~/.dsh/pdfdesk/translation by hand.
      const [cacheBusy, setCacheBusy] = useState(false)
      const [cacheNote, setCacheNote] = useState('')
      // The reader's failure log, kept by the Host next to the caches: closing a
      // failure bar must not make the failure unfindable. Read only when the data
      // tab opens, so the other tabs never pay for it.
      const [notices, setNotices] = useState(null)
      const [noticesNote, setNoticesNote] = useState('')
      useEffect(() => {
        if (tab !== 'data') return undefined
        let cancelled = false
        listNotices().then(list => {
          if (!cancelled) setNotices(list)
        })
        return () => {
          cancelled = true
        }
      }, [tab])
      const noticeMeta = item => [
        noticeStamp(item.at),
        typeof item.book === 'string' ? item.book : '',
        typeof item.code === 'string' ? item.code : '',
        Number(item.page) > 0 ? format('dataNoticesPlace', { n: Number(item.page) }) : '',
      ].filter(part => part !== '').join(' · ')
      const copyNotices = async () => {
        const list = Array.isArray(notices) ? notices : []
        if (list.length === 0) return
        const text = [
          format('dataNoticesTitle', { n: list.length }),
          ...list.map(item => `${noticeMeta(item)}\n${item.text}`),
        ].join('\n\n')
        try {
          const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard
          if (clipboard === undefined || typeof clipboard.writeText !== 'function') throw new Error('no-clipboard')
          await clipboard.writeText(text)
          setNoticesNote(format('dataNoticesCopied'))
        } catch {
          setNoticesNote(format('copyFailed'))
        }
      }
      const clearTranslationCache = async () => {
        if (cacheBusy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(format('dataCacheConfirm'))) return
        setCacheBusy(true)
        setCacheNote('')
        try {
          const payload = await request('POST', 'clear-translation-cache')
          const removed = payload !== null && typeof payload === 'object' ? Number(payload.removed) || 0 : 0
          const skipped = payload !== null && typeof payload === 'object' ? Number(payload.skipped) || 0 : 0
          const thumbs = payload !== null && typeof payload === 'object' ? Number(payload.thumbs) || 0 : 0
          const noticesCleared = payload !== null && typeof payload === 'object' ? Number(payload.notices) || 0 : 0
          // The button is the one "unimportant cache" entry, and the failure log
          // lives under it: the list is empty afterwards.
          setNotices([])
          setNoticesNote('')
          // `removed` counts translation entries only; the note reports the one
          // total the user cares about and breaks out the thumbnails.
          setCacheNote(`${format('dataCacheDone', { n: removed + thumbs })}${thumbs > 0 ? `（${format('dataCacheThumbs', { n: thumbs })}）` : ''}${noticesCleared > 0 ? `（${format('dataCacheNotices', { n: noticesCleared })}）` : ''}${skipped > 0 ? `（${format('dataCacheRunning', { n: skipped })}）` : ''}`)
        } catch (error) {
          setCacheNote(`${format('dataCacheFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        } finally {
          setCacheBusy(false)
        }
      }
      // Book-id repair: read the splitter's rename ledger through the Host and
      // rewrite the stores only for the ids it can prove.
      const [bookIds, setBookIds] = useState(null)
      const [bookIdsBusy, setBookIdsBusy] = useState(false)
      const [bookIdsNote, setBookIdsNote] = useState('')
      const scanBookIds = async () => {
        if (bookIdsBusy) return
        setBookIdsBusy(true)
        setBookIdsNote('')
        try {
          const payload = await request('GET', 'book-ids')
          setBookIds({
            dangling: Array.isArray(payload.dangling) ? payload.dangling : [],
            mapping: Array.isArray(payload.mapping) ? payload.mapping : [],
            conflicts: Array.isArray(payload.conflicts) ? payload.conflicts : [],
            unmapped: Array.isArray(payload.unmapped) ? payload.unmapped : [],
          })
        } catch (error) {
          setBookIdsNote(`${format('bookIdsFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        } finally {
          setBookIdsBusy(false)
        }
      }
      const repairBookIds = async () => {
        if (bookIdsBusy) return
        setBookIdsBusy(true)
        setBookIdsNote('')
        try {
          const payload = await request('POST', 'book-ids/repair')
          const applied = Array.isArray(payload.applied) ? payload.applied : []
          setBookIdsNote(format('bookIdsRepairDone', { n: applied.length }))
          // Ink, masks and saved page numbers live in the browser under the old
          // book id; move them so the book does not open blank.
          try {
            const rename = new Map(applied
              .filter(item => item !== null && typeof item === 'object' && typeof item.old === 'string' && typeof item.new === 'string')
              .map(item => [item.old, item.new]))
            if (rename.size > 0) {
              const keys = []
              for (let index = 0; index < window.localStorage.length; index += 1) keys.push(window.localStorage.key(index))
              for (const key of keys) {
                if (typeof key !== 'string') continue
                const match = /^pdfdesk:(annots|masks|page):([^:]+):(.+)$/u.exec(key)
                if (match === null) continue
                const nextId = rename.get(match[2])
                if (nextId === undefined) continue
                const value = window.localStorage.getItem(key)
                if (value !== null) window.localStorage.setItem(`pdfdesk:${match[1]}:${nextId}:${match[3]}`, value)
                window.localStorage.removeItem(key)
              }
            }
          } catch {
            // Storage unavailable: the repair still holds for the shelf and files.
          }
          setBookIds({ dangling: [], mapping: [], conflicts: [], unmapped: [] })
          if (typeof props.onBooksRepaired === 'function') props.onBooksRepaired()
        } catch (error) {
          setBookIdsNote(`${format('bookIdsFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        } finally {
          setBookIdsBusy(false)
        }
      }
      // Where the disk went, and the two deletions that are safe to offer.
      // Measured on demand when the 数据 tab opens: walking the folders at
      // startup would slow every load down for a panel most sessions never open.
      const [storage, setStorage] = useState(null)
      const [storageBusy, setStorageBusy] = useState(false)
      const [storageNote, setStorageNote] = useState('')
      // Retention window for the two prune buttons; nothing deletes on its own.
      const storageDayChoices = [30, 90, 180]
      const [storageDays, setStorageDaysState] = useState(() => {
        try {
          const stored = Number(window.localStorage.getItem(STORAGE_KEEP_DAYS_KEY))
          return storageDayChoices.includes(stored) ? stored : 90
        } catch {
          return 90
        }
      })
      const setStorageDays = value => {
        setStorageDaysState(value)
        try {
          window.localStorage.setItem(STORAGE_KEEP_DAYS_KEY, String(value))
        } catch {
          // storage unavailable
        }
      }
      const refreshStorage = useCallback(async () => {
        try {
          const payload = await request('GET', 'storage')
          const total = payload !== null && typeof payload === 'object' && payload.total !== null && typeof payload.total === 'object'
            ? { bytes: Number(payload.total.bytes) || 0, files: Number(payload.total.files) || 0 }
            : { bytes: 0, files: 0 }
          setStorage({
            total,
            areas: payload !== null && typeof payload === 'object' && Array.isArray(payload.areas) ? payload.areas : [],
          })
          setStorageNote('')
        } catch (error) {
          setStorageNote(`${format('storageFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        }
      }, [])
      useEffect(() => {
        if (tab !== 'data' || storage !== null) return
        void refreshStorage()
      }, [tab, storage, refreshStorage])
      const cleanStorage = async () => {
        if (storageBusy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(format('storageCleanConfirm'))) return
        setStorageBusy(true)
        setStorageNote('')
        try {
          const payload = await request('POST', 'storage/clean')
          const removed = payload !== null && typeof payload === 'object' ? Number(payload.removed) || 0 : 0
          const bytes = payload !== null && typeof payload === 'object' ? Number(payload.bytes) || 0 : 0
          setStorageNote(removed === 0
            ? format('storageCleanNothing')
            : format('storageCleanDone', { n: removed, mb: (bytes / 1048576).toFixed(1) }))
          await refreshStorage()
        } catch (error) {
          setStorageNote(`${format('storageFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        } finally {
          setStorageBusy(false)
        }
      }
      const emptyTrashNow = async () => {
        if (storageBusy) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function'
          && !window.confirm(format('storageEmptyTrashConfirm'))) return
        setStorageBusy(true)
        setStorageNote('')
        try {
          const payload = await request('POST', 'trash/empty')
          const removed = payload !== null && typeof payload === 'object' ? Number(payload.removed) || 0 : 0
          const bytes = payload !== null && typeof payload === 'object' ? Number(payload.bytes) || 0 : 0
          setStorageNote(removed === 0
            ? format('storageTrashEmpty')
            : format('storageTrashDone', { n: removed, mb: (bytes / 1048576).toFixed(1) }))
          setTrashNote('')
          await refreshStorage()
          // The trash list below this section reads its own state; without
          // this it keeps showing entries the Host just deleted.
          await refreshTrash()
        } catch (error) {
          setStorageNote(`${format('storageFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        } finally {
          setStorageBusy(false)
        }
      }
      // Retention pruning: every target is rebuildable or already-deleted data,
      // and each one needs its own confirmation.
      const pruneStorage = async target => {
        if (storageBusy) return
        const isTrash = target === 'trash'
        const isImages = target === 'imageCache'
        const isJobs = target === 'jobs'
        const label = format(isTrash ? 'storagePruneTrash' : isJobs ? 'storagePruneJobs' : isImages ? 'storagePruneImages' : 'storagePruneCache', { days: storageDays })
        const ask = format(isTrash ? 'storagePruneTrashConfirm' : isJobs ? 'storagePruneJobsConfirm' : isImages ? 'storagePruneImagesConfirm' : 'storagePruneCacheConfirm', { days: storageDays })
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(ask)) return
        setStorageBusy(true)
        setStorageNote('')
        try {
          const payload = await request('POST', 'storage/prune', { target, days: storageDays })
          const removed = payload !== null && typeof payload === 'object' ? Number(payload.removed) || 0 : 0
          const bytes = payload !== null && typeof payload === 'object' ? Number(payload.bytes) || 0 : 0
          setStorageNote(removed === 0
            ? format('storagePruneNone', { label })
            : format('storagePruneDone', { label, n: removed, mb: (bytes / 1048576).toFixed(1) }))
          await refreshStorage()
          if (isTrash) await refreshTrash()
        } catch (error) {
          setStorageNote(`${format('storageFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        } finally {
          setStorageBusy(false)
        }
      }
      // Content-duplicate report; scanning hashes every PDF, so it only runs when
      // the user asks and it never deletes anything.
      const [duplicates, setDuplicates] = useState(null)
      const [dupBusy, setDupBusy] = useState(false)
      const scanLibraryDuplicates = async () => {
        if (dupBusy) return
        setDupBusy(true)
        try {
          const payload = await request('GET', 'duplicates', undefined, 180000)
          setDuplicates({
            groups: payload !== null && typeof payload === 'object' && Array.isArray(payload.groups) ? payload.groups : [],
            wasted: payload !== null && typeof payload === 'object' ? Number(payload.wasted) || 0 : 0,
            scanned: payload !== null && typeof payload === 'object' ? Number(payload.scanned) || 0 : 0,
          })
        } catch (error) {
          setDuplicates(null)
          window.alert(`${format('duplicatesFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}`)
        } finally {
          setDupBusy(false)
        }
      }
      const dataPackageInput = useRef(null)
      const applyImportedSettings = async () => {
        try {
          const payload = await request('GET', 'backup/settings')
          const settings = payload !== null && payload !== undefined && payload.settings !== null && typeof payload.settings === 'object'
            ? payload.settings
            : {}
          const keys = Object.keys(settings).filter(key => isPortableSetting(key))
          if (keys.length === 0) {
            window.alert(format('dataNoSettings'))
            return
          }
          let applied = 0
          for (const key of keys) {
            try {
              window.localStorage.setItem(key, String(settings[key]))
              applied += 1
            } catch {
              // storage unavailable for this key
            }
          }
          window.alert(format('dataApplied', { n: applied }))
        } catch (error) {
          dataFail(error)
        }
      }
      useEffect(() => {
        if (listening === '') return undefined
        const onKey = event => {
          event.preventDefault()
          event.stopPropagation()
          if (event.key === 'Escape') {
            setListening('')
            return
          }
          saveBinding(listening, [bindingOf(event)])
          setListening('')
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [listening])
      const saveBinding = (id, list) => {
        const next = { ...bindings, [id]: list }
        setBindingsState(next)
        writeShortcutBindings(next)
      }
      const openLink = openExternalLink
      const tabs = SETTINGS_TABS.map(item => ({ id: item.id, label: format(item.labelKey) }))
        .filter(item => item.id !== 'clock' || clockTab)
      // The add-on list can arrive after the dialog opened, or the bundle can be
      // disabled from this very page: never leave the pane on a hidden tab.
      useEffect(() => {
        if (!clockTab && tab === 'clock') setTab(DEFAULT_SETTINGS_TAB)
      }, [clockTab, tab])
      const reading = h(React.Fragment, null,
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('settingsFeatures')),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('settingsOutputHint') }, format('settingsOutput')),
            h('select', {
              className: 'md-settings-input',
              value: outputMode,
              'aria-label': format('settingsOutput'),
              onChange: event => setOutputMode(writeOutputMode(event.target.value)),
            },
              h('option', { value: 'chat' }, format('outputChat')),
              h('option', { value: 'html' }, format('outputHtml')),
              h('option', { value: 'both' }, format('outputBoth')))
          ),
          h('p', { className: 'md-shelf-sub' }, format('settingsOutputHint')),
          h('div', { className: 'md-settings-row', 'data-setting': 'mindmap-style' },
            h('span', { title: format('settingsMindmapStyleHint') }, format('settingsMindmapStyle')),
            h('select', {
              className: 'md-settings-input',
              value: mindmapStyle,
              'aria-label': format('settingsMindmapStyle'),
              onChange: event => setMindmapStyle(writeMindmapStyle(event.target.value)),
            },
              h('option', { value: 'focus' }, format('settingsMindmapStyleFocus')),
              h('option', { value: 'rail' }, format('settingsMindmapStyleRail')))
          ),
          h('p', { className: 'md-shelf-sub' }, format('settingsMindmapStyleHint')),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('previewPdf')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: props.onPreview,
            }, props.previewPdf ? format('previewOn') : format('previewOff'))
          ),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('deleteNonPdf')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: props.onNonPdf,
            }, props.allowNonPdfDelete ? format('previewOn') : format('previewOff'))
          ),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('toolRail')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: props.onRailSide,
            }, props.railSide === 'left' ? format('railLeft') : format('railRight'))
          ),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('settingsImportSplitHint') }, format('settingsImportSplit')),
            h('select', {
              className: 'md-settings-input',
              value: importSplitChoice,
              'aria-label': format('settingsImportSplit'),
              onChange: event => setImportSplitChoice(writeImportSplitChoice(event.target.value)),
            },
              h('option', { value: 'ask' }, format('importSplitChoiceAsk')),
              h('option', { value: 'split' }, format('importSplitChoiceSplit')),
              h('option', { value: 'later' }, format('importSplitChoiceLater')))
          ),
          h('p', { className: 'md-shelf-sub' }, format('settingsImportSplitHint')),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('readCacheLimitHint') }, format('readCacheLimit')),
            h('select', {
              className: 'md-settings-input',
              value: pageCacheLimit,
              'aria-label': format('readCacheLimit'),
              onChange: event => setPageCacheLimit(writePageCacheLimit(Number(event.target.value))),
            },
              [2, 3, 5, 8].map(option => h('option', { key: option, value: option }, format('readCacheOption', { n: option }))))
          ),
          h('p', { className: 'md-shelf-sub' }, format('readCacheLimitHint')),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('paperInvertSettingHint') }, format('paperInvert')),
            h('select', {
              className: 'md-settings-input',
              value: paper.mode,
              'aria-label': format('paperInvert'),
              onChange: event => paper.setMode(event.target.value),
            },
              h('option', { value: 'auto' }, format('paperInvertAuto')),
              h('option', { value: 'on' }, format('paperInvertOn')),
              h('option', { value: 'off' }, format('paperInvertOff')))
          ),
          h('p', { className: 'md-shelf-sub' }, format('paperInvertSettingHint')),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('autoHideToolbarHint') }, format('autoHideToolbar')),
            h(KitButton, {
              type: 'button',
              className: 'md-btn md-btn-small',
              'aria-pressed': chromeAutoHide.enabled,
              onClick: () => chromeAutoHide.setEnabled(!chromeAutoHide.enabled),
            }, chromeAutoHide.enabled ? format('previewOn') : format('previewOff'))
          ),
          h('p', { className: 'md-shelf-sub' }, format('autoHideToolbarHint')),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('sketchRoughness')),
            h('input', {
              type: 'range', min: 0, max: 2, step: 0.1,
              value: props.roughness ?? 1,
              'aria-label': format('sketchRoughness'),
              onChange: event => props.onRoughness(Number(event.target.value)),
            }),
            h('span', { className: 'md-note-size-value' }, Number(props.roughness ?? 1).toFixed(1))
          ),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('fontHint') }, format('fontTitle')),
            h('span', { className: 'md-settings-note' },
              font === null
                ? ''
                : font.installed
                  ? format('fontInstalled', { mb: (font.bytes / 1048576).toFixed(1) })
                  : format('fontMissing')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: fontBusy === true || font === null,
              onClick: () => {
                if (typeof window !== 'undefined' && typeof window.confirm === 'function'
                  && !window.confirm(format('fontDownloadConfirm'))) return
                void fontAction('download')
              },
            }, font !== null && font.installed ? format('fontRedownload') : format('fontDownload')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: fontBusy === true,
              onClick: () => { if (fontInput.current !== null) fontInput.current.click() },
            }, format('fontImport')),
            font !== null && font.installed
              ? h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                disabled: fontBusy === true,
                onClick: () => fontAction('remove'),
              }, format('fontRemove'))
              : null,
            h('input', {
              ref: fontInput,
              type: 'file',
              accept: '.ttf,.otf',
              style: { display: 'none' },
              onChange: importFont,
            })
          ),
          fontNote === ''
            ? null
            : h('p', { className: 'md-settings-note', role: 'status' }, fontNote)
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('settingsNotesTitle')),
          h('p', { className: 'md-shelf-sub' }, format('settingsNotesHint')),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('sharedPrefixClearHint') }, format('sharedPrefixClear')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              title: format('sharedPrefixClearHint'),
              onClick: props.onClearSharedPrefix,
            }, format('sharedPrefixClearAction'))
          )
        )
      )
      // Shelf-page display choices. Each switch hides only its own entry; the
      // hidden state of the books and the study records never change here.
      // The six per-level emoji and the colour scale are per library, like the
      // notes they decorate; both are read from `props.heatmapStyle`.
      const heatmapStyle = props.heatmapStyle ?? { label: '', palette: 'default', customColor: '', emojis: ['', '', '', '', '', ''] }
      const heatmapEmojis = Array.isArray(heatmapStyle.emojis) && heatmapStyle.emojis.length === 6
        ? heatmapStyle.emojis
        : ['', '', '', '', '', '']
      const setHeatmapEmoji = (level, value) => {
        const next = heatmapEmojis.slice()
        next[level - 1] = value
        props.onHeatmapStyle({ emojis: next })
      }
      // 五条档位分界线（2-6 级各自的起点，分钟）。第 1 级固定从 1 分钟算起；
      // 写入时由 shared/heat.js 的 normalizeHeatLevels 保证严格递增。
      const heatmapLevels = Array.isArray(heatmapStyle.levels) && heatmapStyle.levels.length === 5
        ? heatmapStyle.levels
        : [10, 20, 30, 60, 120]
      const libraryPane = h(React.Fragment, null,
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('settingsShelfHeading')),
          h('p', { className: 'md-shelf-sub' }, format('settingsShelfHint')),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('settingsShelfHeatmapHint') }, format('settingsShelfHeatmap')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              title: format('settingsShelfHeatmapHint'),
              'aria-pressed': props.shelfHeatmap === true ? 'true' : 'false',
              onClick: props.onShelfHeatmap,
            }, props.shelfHeatmap === true ? format('previewOn') : format('previewOff'))
          ),
          h('p', { className: 'md-shelf-sub' }, format('settingsShelfHeatmapHint')),
          h('div', { className: 'md-settings-row md-heatmap-emoji-row' },
            h('span', { title: format('settingsShelfEmojisHint') }, format('settingsShelfEmojis')),
            h('div', { className: 'md-heatmap-emojis' }, [1, 2, 3, 4, 5, 6].map(level => h('label', {
              key: level,
              className: 'md-heatmap-emoji-field',
              title: format('heatmapEmojiLevel', { n: level }),
            },
              h('span', { className: 'md-heatmap-emoji-level' }, String(level)),
              h(KitInput, {
                className: 'md-settings-input md-heatmap-emoji-input',
                value: heatmapEmojis[level - 1] ?? '',
                placeholder: format('heatmapEmojiPlaceholder'),
                'aria-label': format('heatmapEmojiLevel', { n: level }),
                maxLength: 32,
                onChange: value => setHeatmapEmoji(level, value),
              }))))),
          h('p', { className: 'md-shelf-sub' }, format('settingsShelfEmojisHint')),
          h('div', { className: 'md-settings-row md-heatmap-level-row' },
            h('span', { title: format('settingsHeatLevelsHint') }, format('settingsHeatLevels')),
            h(HeatLevelField, { levels: heatmapLevels, onChange: props.onHeatmapStyle })),
          h('p', { className: 'md-shelf-sub' }, format('settingsHeatLevelsHint')),
          h(HeatmapStyleField, { style: heatmapStyle, onChange: props.onHeatmapStyle }),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('settingsShelfShowHiddenHint') }, format('settingsShelfShowHidden')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              title: format('settingsShelfShowHiddenHint'),
              'aria-pressed': props.showHiddenShelf === true ? 'true' : 'false',
              onClick: props.onShowHiddenShelf,
            }, props.showHiddenShelf === true ? format('previewOn') : format('previewOff'))
          ),
          h('p', { className: 'md-shelf-sub' }, format('settingsShelfShowHiddenHint'))
        )
      )
      // Optional companion bundles plus the journal add-on switch. Installing a
      // bundle is the Plugin Manager's job; these buttons only ask the Host to
      // install the copy shipped beside this plugin.
      const addonRows = Array.isArray(props.addons) ? props.addons : []
      const addonsPane = h(React.Fragment, null,
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('settingsAddonsTitle')),
          h('p', { className: 'md-shelf-sub' }, format('settingsAddonsHint')),
          addonRows.length === 0
            ? h('p', { className: 'md-settings-note' }, format('addonNone'))
            : addonRows.map(item => h('div', { key: item.key, className: 'md-settings-row' },
              h('span', { title: typeof item.dir === 'string' ? item.dir : '' }, format(item.key === 'study-clock' ? 'addonClock' : 'addonFigure')),
              h('span', { className: 'md-settings-note' },
                item.installed === true
                  ? (item.enabled === false ? format('addonDisabled') : format('addonInstalled'))
                  : item.present === false ? format('addonMissing') : format('addonNotInstalled')),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                title: item.installed === true && item.enabled === false
                  ? format('addonDisabled')
                  : typeof item.dir === 'string' ? item.dir : format('settingsAddonsHint'),
                disabled: props.addonBusy !== '' && props.addonBusy !== undefined
                  || item.installed === true || item.present === false,
                onClick: () => props.installAddon(item.key),
              }, props.addonBusy === item.key ? format('addonInstalling') : format('addonInstall'))
            )),
          h('p', { className: 'md-shelf-sub' }, format('addonClockHint')),
          h('p', { className: 'md-shelf-sub' }, format('addonFigureHint')),
          props.addonError === '' || props.addonError === undefined
            ? null
            : h('p', { className: 'md-settings-note', role: 'status' }, props.addonError)
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('settingsJournal')),
          h('p', { className: 'md-shelf-sub' }, format('settingsJournalHint')),
          h('div', { className: 'md-settings-row' },
            h('span', { title: format('settingsJournalHint') }, format('settingsJournal')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              title: format('settingsJournalHint'),
              'aria-pressed': props.journalOn === true ? 'true' : 'false',
              onClick: props.onJournalToggle,
            }, props.journalOn === true ? format('previewOn') : format('previewOff'))
          )
        )
      )
      const keys = h('div', { className: 'md-settings-section' },
        h('h4', { className: 'md-settings-heading' }, format('shortcutsTitle')),
        h('p', { className: 'md-shelf-sub' }, format('shortcutsHint')),
        listening === ''
          ? null
          : h('p', { className: 'md-settings-note', role: 'status' }, format('shortcutsListening', { action: format(SHORTCUT_ACTIONS.find(item => item.id === listening)?.labelKey ?? 'shortcutsTitle') })),
        h('div', { className: 'md-shortcut-list' },
          SHORTCUT_ACTIONS.map(action => h('div', { className: 'md-settings-row md-shortcut-row', key: action.id },
            h('span', { className: 'md-shortcut-name' }, format(action.labelKey)),
            h('span', { className: 'md-shortcut-key' }, listening === action.id ? format('shortcutsRecording') : bindingLabel(bindings[action.id])),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              'aria-pressed': listening === action.id ? 'true' : 'false',
              onClick: () => setListening(listening === action.id ? '' : action.id),
            }, listening === action.id ? format('shortcutsCancel') : format('shortcutsRecord')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: bindingList(bindings[action.id]).length === 0,
              onClick: () => saveBinding(action.id, []),
            }, format('shortcutsClear'))
          ))
        ),
        h('div', { className: 'md-settings-actions' },
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small',
            onClick: () => {
              /** @type {Record<string, object[]>} */
              const defaults = {}
              for (const action of SHORTCUT_ACTIONS) defaults[action.id] = bindingList(action.fallback).map(item => ({ ...item }))
              setBindingsState(defaults)
              writeShortcutBindings(defaults)
            },
          }, format('shortcutsRestore')),
          h(KitButton, {
            type: 'button', className: 'md-btn md-btn-small',
            onClick: () => {
              /** @type {Record<string, object[]>} */
              const empty = {}
              for (const action of SHORTCUT_ACTIONS) empty[action.id] = []
              setBindingsState(empty)
              writeShortcutBindings(empty)
            },
          }, format('shortcutsClearAll'))
        )
      )
      const env = h(React.Fragment, null,
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('envTitle')),
          h('p', { className: 'md-shelf-sub' }, format('envStepsHint')),
          // Two ordered steps: one primary action for the first gap, a ✓ and a
          // summary for whatever is already installed.
          h(EnvSteps, { envTools, toolkit, engine }),
          h('p', { className: 'md-shelf-sub' }, format('envStepsFoot')),
          // Everything else is the manual exit, folded away so a first run sees
          // two steps instead of a row of five buttons.
          h('details', { className: 'md-details md-manual md-env-advanced' },
            h('summary', { className: 'md-details-summary' }, format('envAdvanced')),
            h('div', { className: 'md-settings-row' },
              h('span', null, `${format('envPython')}：${envTools.python ? format('envOn') : format('envOff')}（${format('envPythonSize')}）`),
              // Step 1 installs this by itself; the official installer stays for
              // people who would rather own their Python.
              envTools.python ? null : h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
                onClick: () => openLink(PYTHON_URL),
              }, `${format('envPromptDownloadPython')}（${format('envPythonSize')}）`)
            ),
            // The two pip packages every bundled tool needs (split, text,
            // raster, overlay): one click into the Python already on PATH.
            h(PipPackagesRow, { state: pipPackages, onInstallToolkit: toolkit.start }),
            h('div', { className: 'md-settings-row' },
              h('span', null, `${format('envTex')}：${envTools.tex ? format('envOn') : format('envOff')}（${format('envTexSize')}）`),
              envTools.tex ? null : h(KitButton, { type: 'button', className: 'md-btn md-btn-small', onClick: () => openLink(TEXLIVE_URL) }, format('envDownload'))
            ),
            h(EngineRow, { state: engine }),
            h(TypesetRow, { state: engine }),
            // A diagnostic, not a preference: shows whether the stylus reports
            // pressure; real ink reads the same PointerEvent independently.
            h('div', { className: 'md-settings-section' },
              h('h4', { className: 'md-settings-heading' }, format('pressureTitle')),
              h('p', { className: 'md-shelf-sub' }, format('pressureHint')),
              h(PressurePad, null)
            ),
            h('p', { className: 'md-shelf-sub' }, format('envImpact')),
            h('div', { className: 'md-settings-row' },
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                onClick: props.onOpenEnvGuide,
              }, format('envGuideReopen'))
            ),
            h('p', { className: 'md-shelf-sub' }, format('envGuideReopenHint'))
          )
        )
      )
      // A prefilled GitHub issue: version + system only, never files or local
      // paths. The user reviews and submits it in the browser; the library
      // home's 向作者反馈 link opens the same shared URL.
      const openFeedback = () => openFeedbackIssue(props.version)
      const about = h('div', { className: 'md-settings-section' },
        // What this plugin is, for someone who opened Settings before the shelf:
        // three short paragraphs instead of a wall of bullet points.
        h('h4', { className: 'md-settings-heading' }, format('aboutIntroTitle')),
        h('p', { className: 'md-settings-note' }, format('aboutIntro')),
        h('p', { className: 'md-settings-note' }, format('aboutFeatures')),
        h('p', { className: 'md-settings-note' }, format('aboutPrivacy')),
        h('h4', { className: 'md-settings-heading' }, format('githubRepo')),
        h(KitButton, {
          type: 'button', className: 'md-btn md-btn-small',
          onClick: () => openLink(GITHUB_URL),
        }, format('githubRepo')),
        h(KitButton, {
          type: 'button', className: 'md-btn md-btn-small',
          title: format('feedbackHint'),
          onClick: openFeedback,
        }, format('feedbackIssue')),
        h(KitButton, {
          className: 'md-btn md-btn-small', disabled: props.updateBusy === true,
          title: format('updateHint'),
          onClick: props.onCheckUpdate,
        }, props.updateBusy === true ? format('updateChecking') : format('updateCheck')),
        props.updateInfo === null
          ? null
          : h('div', { className: 'md-update-box' },
            h('p', { className: 'md-shelf-sub' },
              `v${props.updateInfo.current} → v${props.updateInfo.version}`),
            props.marketUpdate !== null
              ? h(KitButton, {
                className: 'md-btn md-btn-small',
                disabled: props.updateBusy === true,
                onClick: props.onInstallUpdate,
              }, format('updateNow'))
              : h('a', {
                className: 'md-btn md-btn-small',
                href: props.updateInfo.download,
                target: '_blank',
                rel: 'noreferrer',
                title: format('updateDownloadOnly'),
              }, format('updateNow')),
            h('p', { className: 'md-shelf-sub' },
              props.marketUpdate !== null ? format('updateHint') : format('updateDownloadOnly'))
          ),
        props.updateOperation === null
          ? null
          : h('p', { className: 'md-settings-note', role: 'status' }, props.updateOperation.message),
        h('p', { className: 'md-shelf-sub' }, hostUi !== null ? format('hostUiLoaded') : format('hostUiFallback')),
        h('p', { className: 'md-settings-note' }, format('aboutCopyright'))
      )
      // Which measured folder each row stands for; the Host only sends keys.
      const storageLabel = {
        sessions: 'storageSessions',
        fonts: 'storageFonts',
        projcache: 'storageProjcache',
        translation: 'storageTranslation',
        legacy: 'storageLegacy',
        thumbs: 'storageThumbs',
        jobs: 'storageJobs',
        tmp: 'storageTmp',
        staging: 'storageStaging',
        preImport: 'storagePreImport',
        packages: 'storagePackages',
        trash: 'storageTrash',
        attachments: 'storageAttachments',
        imageCache: 'storageImageCache',
      }
      const data = h(React.Fragment, null,
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('dataLocationsTitle')),
          h('p', { className: 'md-shelf-sub' }, format('dataLocationsHint')),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('dataLocationLibrary')),
            h('code', { className: 'md-path' },
              props.libraryDir === undefined || props.libraryDir === '' ? format('dataLocationNone') : props.libraryDir)),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('dataLocationPlugin')),
            h('code', { className: 'md-path' },
              props.dataDir === undefined || props.dataDir === '' ? format('dataLocationNone') : props.dataDir)),
          h('p', { className: 'md-settings-note' }, format('dataLocationsReadOnly'))
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('settingsGeneralAttachmentHeading')),
          h('p', { className: 'md-shelf-sub' }, format('settingsGeneralAttachmentHint')),
          attachmentRoot === null
            ? h('div', { className: 'md-settings-row' },
              h('span', { className: 'md-settings-note', role: attachmentRootError === '' ? 'status' : 'alert' },
                attachmentRootError === ''
                  ? format('settingsGeneralAttachmentLoading')
                  : `${format('settingsGeneralAttachmentFailed')}${attachmentRootError}`),
              attachmentRootError === ''
                ? null
                : h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  onClick: () => { void loadAttachmentRoot() },
                }, format('generalRetry')))
            : h(React.Fragment, null,
              h('div', { className: 'md-settings-row' },
                h('span', null, format('settingsGeneralAttachmentCurrent')),
                h('code', { className: 'md-path' }, attachmentRoot.root)),
              attachmentRoot.custom === true
                ? h('div', { className: 'md-settings-row' },
                  h('span', null, format('settingsGeneralAttachmentDefault')),
                  h('code', { className: 'md-path' }, attachmentRoot.defaultRoot))
                : null,
              h('div', { className: 'md-settings-row' },
                h(KitInput, {
                  className: 'md-settings-input',
                  value: attachmentRootDraft,
                  placeholder: format('settingsGeneralAttachmentPlaceholder'),
                  'aria-label': format('settingsGeneralAttachmentHeading'),
                  onChange: value => setAttachmentRootDraft(value),
                }),
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  disabled: attachmentRootBusy,
                  onClick: () => { void pickAttachmentRoot() },
                }, format('settingsGeneralAttachmentPick')),
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  disabled: attachmentRootBusy || attachmentRootDraft.trim() === '',
                  onClick: () => { void saveAttachmentRoot(attachmentRootDraft) },
                }, format('settingsGeneralAttachmentSave')),
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  disabled: attachmentRootBusy || attachmentRoot.custom !== true,
                  onClick: () => { void resetAttachmentRoot() },
                }, format('settingsGeneralAttachmentReset'))),
              h('p', { className: 'md-settings-note' }, format('settingsGeneralAttachmentMovedNote')),
              attachmentRootNote === ''
                ? null
                : h('p', { className: 'md-settings-note', role: 'status' }, attachmentRootNote))
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('cleanupSection')),
          h('p', { className: 'md-shelf-sub' }, format('cleanupHint')),
          h('div', { className: 'md-settings-row' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: cleanupBusy,
              onClick: () => { void runCleanup() },
            }, format('cleanup')),
            cleanupNote === ''
              ? null
              : h('span', { className: 'md-settings-note', role: 'status' }, cleanupNote))
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('storageTitle')),
          h('p', { className: 'md-shelf-sub' }, format('storageHint')),
          storage === null
            ? null
            : storage.total.bytes === 0
              ? h('p', { className: 'md-shelf-sub' }, format('storageEmpty'))
              : h(React.Fragment, null,
                storage.areas
                  .filter(area => area !== null && typeof area === 'object' && Number(area.bytes) > 0)
                  .map(area => h('div', { className: 'md-settings-row', key: area.key },
                    h('span', null, format(storageLabel[area.key] ?? 'storageTotal')),
                    h('span', { className: 'md-settings-note' }, `${(Number(area.bytes) / 1048576).toFixed(1)} MB`))),
                h('div', { className: 'md-settings-row' },
                  h('strong', null, format('storageTotal')),
                  h('strong', null, `${(storage.total.bytes / 1048576).toFixed(1)} MB`))),
          h('div', { className: 'md-settings-row' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: storageBusy,
              onClick: () => { void refreshStorage() },
            }, format('storageRefresh')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: storageBusy,
              onClick: () => { void cleanStorage() },
            }, format('storageClean')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: storageBusy,
              onClick: () => { void emptyTrashNow() },
            }, format('storageEmptyTrash'))),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('storageRetention')),
            h('select', {
              className: 'md-settings-input',
              value: storageDays,
              'aria-label': format('storageRetention'),
              onChange: event => setStorageDays(Number(event.target.value) || 90),
            },
              [30, 90, 180].map(option => h('option', { key: option, value: option }, format('storageDayOption', { n: option })))),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: storageBusy,
              onClick: () => { void pruneStorage('trash') },
            }, format('storagePruneTrash', { days: storageDays })),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: storageBusy,
              onClick: () => { void pruneStorage('translation') },
            }, format('storagePruneCache', { days: storageDays })),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: storageBusy,
              onClick: () => { void pruneStorage('imageCache') },
            }, format('storagePruneImages', { days: storageDays })),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: storageBusy,
              onClick: () => { void pruneStorage('jobs') },
            }, format('storagePruneJobs', { days: storageDays }))),
          h('p', { className: 'md-shelf-sub' }, format('storageRetentionHint')),
          h('p', { className: 'md-settings-note' }, format('storageAttachmentsHint')),
          storageNote === ''
            ? null
            : h('p', { className: 'md-settings-note', role: 'status' }, storageNote)
        ),
        // The library trash, listable and restorable. It used to be a one-way
        // door: only "empty" and the retention pruning touched it.
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('trashListTitle')),
          h('p', { className: 'md-shelf-sub' }, format('trashListHint')),
          trashItems === null
            ? h('p', { className: 'md-shelf-sub' }, format('trashListLoading'))
            : trashItems.length === 0
              ? h('p', { className: 'md-settings-note' }, format('trashListEmpty'))
              : h(React.Fragment, null,
                h('ul', { className: 'md-split-preview md-trash-list' }, trashItems.slice(0, 30).map(item => h('li', { key: item.entry },
                  h('span', { className: 'md-trash-name' }, item.name),
                  h('span', { className: 'md-settings-note' },
                    `${(Number(item.bytes) / 1048576).toFixed(2)} MB · ${format('trashRestoreTo', { from: item.from })} · `),
                  h(KitButton, {
                    type: 'button', className: 'md-btn md-btn-small',
                    disabled: trashBusy,
                    onClick: () => { void restoreTrash([item.entry]) },
                  }, format('trashRestoreOne'))))),
                h('div', { className: 'md-settings-row' },
                  h(KitButton, {
                    type: 'button', className: 'md-btn md-btn-small',
                    disabled: trashBusy,
                    onClick: () => { void restoreTrash(trashItems.map(item => item.entry)) },
                  }, format('trashRestoreAll')),
                  h(KitButton, {
                    type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
                    disabled: trashBusy,
                    onClick: () => { void refreshTrash() },
                  }, format('trashRefresh')))),
          trashNote === ''
            ? null
            : h('p', { className: 'md-settings-note', role: 'status' }, trashNote)
        ),
        // The migration import's pre-import snapshots: three are kept, each
        // records the absolute paths it replaced, and restoring one copies the
        // current file aside first.
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('snapshotListTitle')),
          h('p', { className: 'md-shelf-sub' }, format('snapshotListHint')),
          snapshots === null
            ? h('p', { className: 'md-shelf-sub' }, format('trashListLoading'))
            : snapshots.length === 0
              ? h('p', { className: 'md-settings-note' }, format('snapshotListEmpty'))
              : h('ul', { className: 'md-split-preview' }, snapshots.map(item => h('li', { key: item.name },
                h('span', { className: 'md-trash-name' }, new Date(Number(item.at)).toLocaleString()),
                ' · ',
                format('snapshotRow', { files: item.files, mb: (Number(item.bytes) / 1048576).toFixed(2) }),
                ' · ',
                item.restorable === true
                  ? h(KitButton, {
                    type: 'button', className: 'md-btn md-btn-small',
                    disabled: snapshotBusy,
                    onClick: () => { void restoreSnapshot(item.name) },
                  }, format('snapshotRestore'))
                  : h('span', { className: 'md-settings-note' }, format('snapshotLegacy')))),
                h('div', { className: 'md-settings-row' },
                  h(KitButton, {
                    type: 'button', className: 'md-btn md-btn-small md-btn-ghost',
                    disabled: snapshotBusy,
                    onClick: () => { void refreshSnapshots() },
                  }, format('trashRefresh')))),
          snapshotNote === ''
            ? null
            : h('p', { className: 'md-settings-note', role: 'status' }, snapshotNote)
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('bookIdsTitle')),
          h('p', { className: 'md-shelf-sub' }, format('bookIdsHint')),
          h('div', { className: 'md-settings-row' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: bookIdsBusy,
              onClick: () => { void scanBookIds() },
            }, format('bookIdsScan')),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: bookIdsBusy || bookIds === null || bookIds.mapping.length === 0,
              onClick: () => { void repairBookIds() },
            }, format('bookIdsRepair'))),
          bookIds === null
            ? null
            : bookIds.dangling.length === 0
              ? h('p', { className: 'md-settings-note' }, format('bookIdsNone'))
              : h('div', null,
                h('p', { className: 'md-settings-note' }, format('bookIdsReport', { n: bookIds.dangling.length, m: bookIds.mapping.length })),
                bookIds.mapping.length === 0
                  ? null
                  : h('ul', { className: 'md-split-preview' }, bookIds.mapping.map(item => h('li', { key: item.old }, `${item.old} → ${item.new}`))),
                bookIds.unmapped.length === 0
                  ? null
                  : h('p', { className: 'md-settings-note' }, format('bookIdsUnmapped', { list: bookIds.unmapped.join('；') }))),
          bookIdsNote === ''
            ? null
            : h('p', { className: 'md-settings-note', role: 'status' }, bookIdsNote)),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('duplicatesTitle')),
          h('p', { className: 'md-shelf-sub' }, format('duplicatesHint')),
          h('div', { className: 'md-settings-row' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: dupBusy,
              onClick: () => { void scanLibraryDuplicates() },
            }, dupBusy ? format('duplicatesScanning') : format('duplicatesScan')),
            duplicates === null
              ? null
              : h('span', { className: 'md-settings-note' }, duplicates.groups.length === 0
                ? format('duplicatesNone')
                : format('duplicatesSummary', { n: duplicates.groups.length, mb: (duplicates.wasted / 1048576).toFixed(1) }))),
          duplicates === null || duplicates.groups.length === 0
            ? null
            : h('ul', { className: 'md-split-preview' }, duplicates.groups.slice(0, 20).map((group, index) => h('li', { key: index },
              `${format('duplicatesGroup', { count: group.count, mb: (Number(group.size) / 1048576).toFixed(2) })} — ${(group.files ?? []).join(' · ')}`)))
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('dataTitle')),
          h('p', { className: 'md-shelf-sub' }, format('dataHint')),
          dataBusy === ''
            ? null
            : h('div', { className: 'md-data-progress', role: 'status', 'aria-label': format('dataWorking') },
              h('span', { className: 'md-data-progress-bar' })),
          h('div', { className: 'md-settings-row' },
            h('label', null,
              h('input', {
                type: 'checkbox',
                checked: backupFonts,
                onChange: event => setBackupFonts(event.target.checked),
              }),
              ` ${format('dataFonts')}`),
            h('label', null,
              h('input', {
                type: 'checkbox',
                checked: backupProjcache,
                onChange: event => setBackupProjcache(event.target.checked),
              }),
              ` ${format('dataProjcache')}`),
            h('label', null,
              h('input', {
                type: 'checkbox',
                checked: backupSettings,
                onChange: event => setBackupSettings(event.target.checked),
              }),
              ` ${format('dataSettings')}`)
          ),
          storage === null
            ? null
            : h('p', { className: 'md-settings-note' }, format('dataSizeHint', {
              sessions: `${((storage.areas.find(area => area.key === 'sessions')?.bytes ?? 0) / 1048576).toFixed(1)} MB`,
              fonts: `${((storage.areas.find(area => area.key === 'fonts')?.bytes ?? 0) / 1048576).toFixed(1)} MB`,
            })),
          h('div', { className: 'md-settings-row' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: exportBusy,
              onClick: createDataBackup,
            }, format('dataBackup')),
            exportBusy ? h('span', { className: 'md-settings-note' }, format('exportPackRunning')) : null
          )
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('libraryExportTitle')),
          h('p', { className: 'md-shelf-sub' }, format('libraryExportHint')),
          h('div', { className: 'md-settings-row' },
            h('label', null,
              h('input', {
                type: 'checkbox',
                checked: exportArtifacts,
                onChange: event => setExportArtifacts(event.target.checked),
              }),
              ` ${format('libraryExportArtifacts')}`)
          ),
          h('div', { className: 'md-settings-row' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: exportBusy,
              onClick: runLibraryExport,
            }, exportBusy ? format('dataWorking') : format('libraryExportStart'))
          )
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('pdfExportTitle')),
          h('p', { className: 'md-shelf-sub' }, format('pdfExportHint')),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('pdfExportScope')),
            h('select', {
              className: 'md-settings-input',
              value: pdfExportScope,
              onChange: event => setPdfExportScope(event.target.value),
            },
              h('option', { value: 'fragments' }, format('pdfExportFragments')),
              h('option', { value: 'whole' }, format('pdfExportWhole')),
              h('option', { value: 'both' }, format('pdfExportBoth'))),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: exportBusy,
              onClick: runPdfExport,
            }, exportBusy ? format('dataWorking') : format('pdfExportStart'))
          )
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('exportHistoryTitle')),
          h('p', { className: 'md-shelf-sub' }, format('exportHistoryHint')),
          exportJob === null
            ? null
            : h('p', { className: 'md-settings-note', role: 'status' },
              exportJob.status === 'running'
                ? format('exportPackRunning')
                : exportJob.status === 'error'
                  ? `${format('exportPackFailed')}${exportJob.error ?? ''}`
                  : exportJob.result === null
                    ? null
                    : format('dataBackupCreated', {
                      name: exportJob.result.name ?? '',
                      files: Number(exportJob.result.files) || 0,
                      mb: (Number(exportJob.result.bytes) / 1048576).toFixed(1),
                    })),
          exportItems.length === 0
            ? h('p', { className: 'md-shelf-sub' }, format('exportHistoryEmpty'))
            : exportItems.map(item => h('div', { className: 'md-settings-row', key: item.name },
              h('span', null, `${format(item.kind === 'pdf-pack' ? 'exportKindPdf' : item.kind === 'library-export' ? 'exportKindLibrary' : 'exportKindBackup')}${item.library ? ` · ${item.library}` : ''} · ${new Date(item.createdAt).toLocaleString()} · ${(Number(item.bytes) / 1048576).toFixed(1)} MB`),
              h('a', {
                className: 'md-btn md-btn-small',
                href: `${ENDPOINT}backup/file?name=${encodeURIComponent(item.name)}`,
                download: item.name,
              }, format('exportHistoryDownload')),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                title: format('exportHistoryOpen'),
                onClick: () => { void openExportLocation(item.name) },
              }, '📂'),
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small md-icon-btn',
                title: format('exportHistoryDelete'),
                'aria-label': format('exportHistoryDelete'),
                onClick: () => { void deleteExportPackage(item.name) },
              }, '🗑')
            ))
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('dataCacheTitle')),
          h('p', { className: 'md-shelf-sub' }, format('dataCacheHint')),
          h('div', { className: 'md-settings-row' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: cacheBusy,
              onClick: () => { void clearTranslationCache() },
            }, format('dataCacheClear')),
            cacheNote === ''
              ? null
              : h('span', { className: 'md-settings-note' }, cacheNote)
          ),
          // The failure log: closing a bar hides it, not the evidence. Collapsed
          // by default so the tab keeps the same height it had before.
          h('details', { className: 'md-settings-notices' },
            h('summary', null, format('dataNoticesTitle', { n: notices === null ? '…' : notices.length })),
            h('p', { className: 'md-shelf-sub' }, format('dataNoticesHint')),
            notices === null
              ? h('p', { className: 'md-settings-note' }, format('dataNoticesLoading'))
              : notices.length === 0
                ? h('p', { className: 'md-settings-note' }, format('dataNoticesEmpty'))
                : h('div', { className: 'md-notice-log' }, notices.map((item, index) => h('div', {
                  className: 'md-notice-log-row',
                  key: `${typeof item.at === 'string' ? item.at : ''}-${index}`,
                },
                  h('span', { className: 'md-notice-log-meta' }, noticeMeta(item)),
                  h('span', { className: 'md-notice-log-text' }, item.text)))),
            h('div', { className: 'md-settings-row' },
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                disabled: notices === null || notices.length === 0,
                onClick: () => { void copyNotices() },
              }, format('dataNoticesCopy')),
              noticesNote === ''
                ? null
                : h('span', { className: 'md-settings-note', role: 'status' }, noticesNote))
          )
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('translatePrefsTitle')),
          h('p', { className: 'md-shelf-sub' }, format('translatePrefsHint')),
          h('div', { className: 'md-settings-row' },
            h('label', null,
              h('input', {
                type: 'checkbox',
                checked: skipAsk,
                onChange: event => {
                  setSkipAsk(event.target.checked)
                  writePrefBool(TRANSLATE_SKIP_ASK, event.target.checked)
                },
              }),
              ` ${format('translatePrefsSkipAsk')}`),
            h('label', null,
              h('input', {
                type: 'checkbox',
                checked: autoOverlay,
                onChange: event => {
                  setAutoOverlay(event.target.checked)
                  writePrefBool(TRANSLATE_AUTO_OVERLAY, event.target.checked)
                },
              }),
              ` ${format('translatePrefsAutoOverlay')}`))
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('dataImportTitle')),
          h('p', { className: 'md-shelf-sub' }, format('dataImportHint')),
          h('div', { className: 'md-settings-row' },
            h('input', {
              type: 'file', accept: '.zip,application/zip',
              style: { display: 'none' }, ref: dataPackageInput, onChange: inspectDataBackup,
            }),
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              disabled: dataBusy === 'inspect',
              onClick: () => {
                if (dataPackageInput.current !== null) dataPackageInput.current.click()
              },
            }, format('dataChoose')),
            dataFileName === ''
              ? null
              : h('span', { className: 'md-settings-note' }, format('dataChosen', { name: dataFileName }))
          ),
          dataInfo === null
            ? null
            : h(React.Fragment, null,
              h('p', { className: 'md-shelf-sub' },
                `v${dataInfo.plugin !== null && dataInfo.plugin !== undefined ? dataInfo.plugin.version : '?'} · ${new Date(dataInfo.createdAt).toLocaleString()} · ${dataInfo.files} files`),
              Object.keys(dataInfo.paths !== null && typeof dataInfo.paths === 'object' && dataInfo.paths.libraries !== null && typeof dataInfo.paths.libraries === 'object' ? dataInfo.paths.libraries : {})
                .map(id => h('div', { className: 'md-settings-row', key: id },
                  h('span', null, format('dataRootHint', { id })),
                  h('input', {
                    className: 'md-settings-input', type: 'text',
                    value: dataRoots[id] ?? '',
                    onChange: event => setDataRoots(current => ({ ...current, [id]: event.target.value })),
                  })
                )),
              h('div', { className: 'md-settings-row' },
                h('span', null, format('dataStrategy')),
                h('select', {
                  className: 'md-settings-input',
                  value: dataStrategy,
                  onChange: event => setDataStrategy(event.target.value),
                },
                  h('option', { value: 'merge' }, format('dataMerge')),
                  h('option', { value: 'overwrite' }, format('dataOverwrite')),
                  h('option', { value: 'skip' }, format('dataSkip'))),
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  disabled: dataBusy === 'import' || dataPath === '',
                  onClick: runDataImport,
                }, format('dataImport'))
              )
            ),
          dataReport === null
            ? null
            : h('p', { className: 'md-settings-note' },
              format('dataReport', {
                imported: Array.isArray(dataReport.imported) ? dataReport.imported.length : 0,
                renamed: Array.isArray(dataReport.renamed) ? dataReport.renamed.length : 0,
                skipped: Array.isArray(dataReport.skipped) ? dataReport.skipped.length : 0,
                rewritten: Array.isArray(dataReport.rewrittenLibraries) ? dataReport.rewrittenLibraries.length : 0,
              }))
          ,
          dataReport === null
            ? null
            : h('p', { className: 'md-settings-note', role: 'status' }, format('dataRefreshed')),
          dataReport === null || !Array.isArray(dataReport.warnings) || dataReport.warnings.length === 0
            ? null
            : h('div', { className: 'md-settings-note', role: 'status' },
              h('span', null, format('dataWarnings')),
              h('ul', { className: 'md-split-preview' },
                dataReport.warnings.slice(0, 8).map((warning, index) => h('li', { key: index }, warning)))),
          dataReport !== null && dataReport.libraryStateMissing === true
            ? h('p', { className: 'md-settings-note', role: 'status' }, format('dataStateMissing'))
            : null,
          dataReport === null
            ? null
            : h('div', { className: 'md-settings-row' },
              h(KitButton, {
                type: 'button', className: 'md-btn md-btn-small',
                onClick: applyImportedSettings,
              }, format('dataApplySettings')))
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('dataBookTitle')),
          h('p', { className: 'md-shelf-sub' }, format('dataBookHint')),
          h('div', { className: 'md-settings-row' },
            h(KitButton, {
              type: 'button', className: 'md-btn md-btn-small',
              onClick: props.onOpenBookWizard,
            }, format('dataBookImport'))
          )
        ),
        // Same entry as the library page, kept here so a whole PDF can be cut
        // without first switching to the shelf.
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('splitPdfTitle')),
          h('p', { className: 'md-shelf-sub' }, format('splitPdfHint')),
          h(SplitStart, {
            books: props.books,
            onStart: props.onSplitBook,
          })
        )
      )
      // One row per AI feature (see `aiModelRows`: the figure row only exists
      // while its add-on is installed and enabled). Each row follows the
      // deployment default or pins one model from the providers DSH actually
      // has; the choice is stored per feature, never written back to DSH.
      const aiRows = aiModelRows(props.addons)
      const aiPane = h(React.Fragment, null,
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('settingsAiHeading')),
          aiCatalog === null
            ? h('p', { className: 'md-settings-note' },
              aiCatalogError === '' ? format('settingsAiLoading') : `${format('settingsAiFailed')}${aiCatalogError}`)
            : h(React.Fragment, null,
              h('div', { className: 'md-settings-row' },
                h('span', null, format('settingsAiDefault')),
                h('span', { className: 'md-settings-note' },
                  aiCatalog.default === null
                    ? format('settingsAiNoDefault')
                    : `${aiCatalog.default.provider} / ${aiCatalog.default.model}`)
              ),
              h('p', { className: 'md-settings-note' }, format('settingsAiHint')),
              h('p', { className: 'md-settings-note' }, format('settingsAiStorage')),
              h('p', { className: 'md-settings-note' }, format('settingsAiDisclaimer')),
              ...aiRows.map(row => h(AiModelRow, {
                key: row.kind,
                row,
                catalog: aiCatalog,
                choice: aiChoices[row.kind],
                onChoose: chooseAi,
              })),
              aiCatalog.failures.length === 0
                ? null
                : h('p', { className: 'md-settings-note' },
                  aiCatalog.failures.map(item => `${item.name === '' ? item.id : item.name}：${item.message}`).join('；')),
              h('div', { className: 'md-settings-row' },
                h('span', { title: format('settingsAiProbeHint') }, format('settingsAiProbe')),
                h(KitButton, {
                  type: 'button', className: 'md-btn md-btn-small',
                  disabled: aiProbeBusy === true,
                  onClick: async () => {
                    setAiProbeBusy(true)
                    setAiProbe(null)
                    try {
                      const result = await request('POST', 'ai-probe', { choice: aiChoices.session })
                      const before = result !== null && typeof result === 'object' ? result.before : null
                      const after = result !== null && typeof result === 'object' ? result.after : null
                      const route = value => value === null || value === undefined ? '—' : `${value.provider} / ${value.model}`
                      if (result !== null && typeof result === 'object' && result.same === true) {
                        setAiProbe({ ok: true, text: `${format('settingsAiProbeOk')}（${route(after)}）` })
                      } else if (result !== null && typeof result === 'object' && result.same === false) {
                        setAiProbe({ ok: false, text: `${format('settingsAiProbeChanged')}（${route(before)} → ${route(after)}）` })
                      } else {
                        setAiProbe({ ok: false, text: format('settingsAiProbeUnknown') })
                      }
                    } catch (error) {
                      setAiProbe({ ok: false, text: `${format('settingsAiProbeFailed')}${error !== null && error !== undefined && error.message !== undefined ? error.message : String(error)}` })
                    } finally {
                      setAiProbeBusy(false)
                    }
                  },
                }, format('settingsAiProbeRun')),
                aiProbe === null
                  ? null
                  : h('span', { className: 'md-settings-note', 'data-tone': aiProbe.ok === true ? 'ok' : 'bad' }, aiProbe.text)
              )
            )
        ),
        h('div', { className: 'md-settings-section' },
          h('h4', { className: 'md-settings-heading' }, format('settingsOcrHeading')),
          h('p', { className: 'md-shelf-sub' }, format('settingsOcrBody')),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('settingsOcrBilling')),
            h('span', { className: 'md-settings-note' }, format('settingsOcrBillingValue'))),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('settingsOcrCredential')),
            h('span', {
              className: 'md-settings-note',
              'data-tone': ocrInfo !== null && ocrInfo.configured !== null ? 'ok' : 'bad',
            }, ocrInfoError !== ''
              ? `${format('settingsOcrCheckFailed')}${ocrInfoError}`
              : ocrInfo === null
                ? format('settingsOcrChecking')
                : ocrInfo.configured === 'api-key'
                  ? format('settingsOcrCredentialKey')
                  : ocrInfo.configured === 'account'
                    ? format('settingsOcrCredentialAccount')
                    : format('settingsOcrCredentialMissing'))),
          h('div', { className: 'md-settings-row' },
            h('span', null, format('settingsOcrLimits')),
            h('span', { className: 'md-settings-note' }, ocrInfo === null
              ? '—'
              : format('settingsOcrLimitsValue', { whole: ocrInfo.maxWholePages, chapter: ocrInfo.maxChapterPages }))),
          h('p', { className: 'md-settings-note' }, format('settingsOcrNote'))
        )
      )
      return h(KitModal, {
        title: format('settings'),
        onClose: props.onClose,
        className: 'md-settings-modal',
        contentClassName: 'md-settings-content',
        children: h(React.Fragment, null,
          h('div', { className: 'md-settings-meta' },
            h('span', { className: 'md-settings-version' }, `${format('version')} ${props.version}`),
            h('span', { className: 'md-shelf-sub' }, hostUi !== null ? format('hostUiLoaded') : format('hostUiFallback'))
          ),
          h('div', { className: 'md-settings-body' },
            h('div', { className: 'md-settings-nav', role: 'tablist' },
              tabs.map(item => h(KitButton, {
                key: item.id,
                type: 'button',
                role: 'tab',
                className: 'md-btn md-btn-small md-tab-btn',
                'data-on': tab === item.id ? 'true' : 'false',
                'aria-selected': tab === item.id ? 'true' : 'false',
                onClick: () => setTab(item.id),
              }, item.label))
            ),
            h('div', { className: 'md-settings-pane' },
              tab === 'reading' ? reading : tab === 'library' ? libraryPane : tab === 'clock' ? h(ClockPane, { onOpenMessages: props.onOpenMessages }) : tab === 'keys' ? keys : tab === 'env' ? env : tab === 'addons' ? addonsPane : tab === 'data' ? data : tab === 'ai' ? aiPane : about
            )
          )
        ),
      })
    }

export {
  AiModelRow,
  HeatLevelField,
  HeatmapStyleField,
  SettingsDialog,
  aiModelRows,
}
