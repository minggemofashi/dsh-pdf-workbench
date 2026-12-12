/**
 * Which typesetting kernel the workbench uses for the translation products.
 *
 * v1.5 D replaced the LaTeX overlay/reading kernels with Typst. The engine is
 * resolved once per Host start: an explicit `MATH_DESK_TYPST` (or a copy under
 * `tools/typst/`, or `typst` on PATH) enables Typst when both Typst scripts are
 * present; otherwise the LaTeX kernels stay in charge so the plugin still works
 * on a machine without Typst. `MATH_DESK_ENGINE=latex` forces the old path.
 *
 * @module dsh-pdf-workbench/engine
 */
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { detectEnvironment } from './environment.js'
import { probeVersion } from './typst-install.js'
import { normalizeTypesetPreference } from './typeset-preference.js'

const TYPST_NAMES = ['typst.exe', 'typst']

function onPath(name) {
  for (const entry of String(process.env.PATH ?? '').split(delimiter)) {
    const dir = entry.trim()
    if (dir === '') continue
    const candidate = join(dir, name)
    if (existsSync(candidate)) return candidate
  }
  return ''
}

/** Absolute path to a Typst executable, or '' when none is installed. */
export function findTypst(toolsDir) {
  return locateTypst(toolsDir).path
}

/**
 * Where the binary came from, so the settings page can explain a fallback.
 * @param {string} toolsDir - absolute path of the bundled `tools/`.
 * @returns {{ path: string, source: 'env'|'tools'|'local'|'path'|'' }} the chosen copy.
 */
export function locateTypst(toolsDir) {
  const explicit = String(process.env.MATH_DESK_TYPST ?? '').trim()
  if (explicit !== '' && existsSync(explicit)) return { path: explicit, source: 'env' }
  for (const name of TYPST_NAMES) {
    const local = join(toolsDir, 'typst', name)
    if (existsSync(local)) return { path: local, source: 'tools' }
  }
  // A per-user install keeps the 52 MB binary out of the plugin package; this is
  // where a manual/on-demand install is expected to land.
  const localAppData = String(process.env.LOCALAPPDATA ?? '').trim()
  if (localAppData !== '') {
    for (const name of TYPST_NAMES) {
      const perUser = join(localAppData, 'dsh-pdf-workbench', 'typst', name)
      if (existsSync(perUser)) return { path: perUser, source: 'local' }
    }
  }
  for (const name of TYPST_NAMES) {
    const found = onPath(name)
    if (found !== '') return { path: found, source: 'path' }
  }
  return { path: '', source: '' }
}

/**
 * Resolve the engine and the two scripts that belong to it.
 * @param {string} toolsDir - absolute path of the bundled `tools/`.
 * @returns {{ engine: 'typst'|'latex', typst: string, typstVersion: string, typstSource: 'env'|'tools'|'local'|'path'|''|'forced'|'missing'|'incomplete', overlayScript: string, readingScript: string, overlayName: string, env: Record<string,string> }} the choice.
 */
export function resolveTypeset(toolsDir) {
  const requested = String(process.env.MATH_DESK_ENGINE ?? 'auto').trim().toLowerCase()
  const found = locateTypst(toolsDir)
  const typst = found.path
  const typstReady = typst !== ''
    && existsSync(join(toolsDir, 'md2overlay_typst.py'))
    && existsSync(join(toolsDir, 'md2typst.py'))
  const useTypst = typstReady && requested !== 'latex'
  return {
    engine: useTypst ? 'typst' : 'latex',
    typst: useTypst ? typst : '',
    typstVersion: useTypst ? probeVersion(typst) : '',
    // Why Typst is not in charge, for the settings row: forced, missing, or the
    // bundled scripts are absent (an old package).
    typstSource: useTypst ? found.source : requested === 'latex' ? 'forced' : typst === '' ? 'missing' : 'incomplete',
    overlayScript: join(toolsDir, useTypst ? 'md2overlay_typst.py' : 'md2overlay.py'),
    readingScript: join(toolsDir, useTypst ? 'md2typst.py' : 'md2tex.py'),
    overlayName: useTypst ? 'md2overlay_typst.py' : 'md2overlay.py',
    // The Python tools resolve Typst themselves; a copy far from tools/typst
    // (for example the tests' .dsh-scratch install) is handed over explicitly.
    env: useTypst ? { MATH_DESK_TYPST: typst } : {},
  }
}

/**
 * Resolve the engine for generated article/guide PDFs.
 *
 * This is separate from {@link resolveTypeset}: the overlay and translation
 * keep Typst's speed, while an article may opt into LaTeX, whose maths and CJK
 * line breaking are better. `auto` prefers Typst (a 21 MB download) and falls
 * back to LaTeX only when Typst is missing; `MATH_DESK_ENGINE=latex|typst` still
 * wins as the emergency override. A forced engine that is not installed is
 * reported as unavailable instead of silently switching, so the tool can explain
 * why.
 * @param {string} toolsDir - absolute path of the bundled `tools/`.
 * @param {unknown} preference - `auto`, `latex` or `typst`.
 * @param {boolean} [latexAvailable] - TeX detection override (tests).
 * @returns {{ engine: 'typst'|'latex', available: boolean, reason: string, requested: string,
 *   readingScript: string, env: Record<string,string>, typst: string, typstVersion: string }} the choice.
 */
export function resolveArticleTypeset(toolsDir, preference = 'auto', latexAvailable) {
  const envChoice = String(process.env.MATH_DESK_ENGINE ?? '').trim().toLowerCase()
  const requested = envChoice === 'latex' || envChoice === 'typst'
    ? envChoice
    : normalizeTypesetPreference(preference)
  const found = locateTypst(toolsDir)
  const typstReady = found.path !== ''
    && existsSync(join(toolsDir, 'md2typst.py'))
  const tex = typeof latexAvailable === 'boolean' ? latexAvailable : detectEnvironment().tex
  const latexReady = tex && existsSync(join(toolsDir, 'md2tex.py'))
  /** @type {'typst' | 'latex'} */
  let engine
  if (requested === 'latex') engine = 'latex'
  else if (requested === 'typst') engine = 'typst'
  // `auto` is Typst first: it is a 21 MB download against TeX Live's 5 GB, so it
  // is the one most machines can actually get. LaTeX stays as the opt-in for
  // maths-heavy output and as the fallback where Typst is absent.
  else engine = typstReady ? 'typst' : latexReady ? 'latex' : 'latex'
  const available = engine === 'typst' ? typstReady : latexReady
  const reason = available
    ? ''
    : engine === 'typst'
      ? 'typst-missing'
      : requested === 'auto' && !typstReady ? 'no-engine' : 'latex-missing'
  return {
    engine,
    available,
    reason,
    requested,
    readingScript: join(toolsDir, engine === 'typst' ? 'md2typst.py' : 'md2tex.py'),
    env: engine === 'typst' && available ? { MATH_DESK_TYPST: found.path } : {},
    typst: engine === 'typst' && available ? found.path : '',
    typstVersion: engine === 'typst' && available ? probeVersion(found.path) : '',
  }
}
