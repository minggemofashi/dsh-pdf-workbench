/**
 * Detect the optional typesetting environment once per bootstrap.
 *
 * The plugin never installs TeX or Python: Markdown-to-PDF is an optional
 * feature, so the browser hides its buttons until both are present.
 * @module dsh-pdf-workbench/environment
 */
import { spawnSync } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { delimiter, join } from 'node:path'
import { pythonCandidates, pythonEnv, toolkitReady } from './python-install.js'

/** Where TinyTeX/TeX Live commonly land when not on PATH. */
const TEX_DIRS = [
  'C:\\texlive\\2025\\bin\\windows',
  'C:\\texlive\\2024\\bin\\windows',
  'C:\\Program Files\\MiKTeX\\miktex\\bin\\x64',
  join(process.env.LOCALAPPDATA ?? '', 'Programs', 'MiKTeX', 'miktex', 'bin', 'x64'),
]

function onPath(names, extraDirs = []) {
  const dirs = [...(process.env.PATH ?? '').split(delimiter), ...extraDirs].filter(Boolean)
  for (const dir of dirs) {
    for (const name of names) {
      try {
        accessSync(join(dir, name), constants.X_OK)
        return true
      } catch {
        // try the next candidate
      }
    }
  }
  return false
}

/**
 * Probe results, cached briefly.
 *
 * `accessSync` only proved a file exists. Windows ships app-execution aliases at
 * `%LOCALAPPDATA%\Microsoft\WindowsApps\python.exe` and `py.exe`: those exist on
 * a machine with no Python at all and exit 9009 with "Python was not found".
 * The old existence check therefore said "已就绪" while every tool failed —
 * the one thing the settings page must not do. Spawning is the only honest test,
 * and two interpreters per bootstrap is cheap enough to cache for a minute.
 * @type {{ at: number, ok: boolean | null }}
 */
let pythonProbe = { at: 0, ok: null }

/**
 * Whether some interpreter actually runs (not merely exists).
 * @returns {boolean} true when a candidate answered `import sys` with exit 0.
 */
function pythonRuns() {
  // The ready toolkit is the runtime the tools use, and it carries PyMuPDF.
  if (toolkitReady()) return true
  const now = Date.now()
  if (pythonProbe.ok !== null && now - pythonProbe.at < 60000) return pythonProbe.ok
  let ok = false
  for (const exe of pythonCandidates()) {
    const result = spawnSync(exe, ['-c', 'import sys'], { windowsHide: true, timeout: 4000, env: pythonEnv() })
    if (result.status === 0) {
      ok = true
      break
    }
  }
  pythonProbe = { at: now, ok }
  return ok
}

/** Forget the cached probe: a fresh install must be visible without a restart. */
export function resetPythonProbe() {
  pythonProbe = { at: 0, ok: null }
}

/**
 * @returns {{ python: boolean, tex: boolean }} which optional tools exist.
 */
export function detectEnvironment() {
  return {
    python: pythonRuns(),
    tex: onPath(['xelatex.exe', 'xelatex'], TEX_DIRS),
  }
}
