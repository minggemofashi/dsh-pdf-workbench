/**
 * Optional drawing toolkit state.
 *
 * The figure feature works without anything installed: geometry and diagrams are
 * drawn by this package, and any Typst already on the machine is used as the
 * rasterizer. Installing the drawing toolkit is an **optional quality upgrade**
 * — it pins one verified Typst, raises the rasterization density, and will carry
 * the function-plot runtime (DEC-0020) — never a prerequisite.
 *
 * @module math-figure/runtime
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { figuresRoot, findTypst } from './rasterize.js'

/** Marker written by `scripts/install.mjs`. */
export const RUNTIME_MARKER = 'toolkit.json'

/** Rasterization density: sharper with the pinned toolkit, lighter without. */
export const PPI = { installed: 288, basic: 192 }

/**
 * Optional toolkit state.
 * @returns {{ installed: boolean, root: string, marker: string, typst: string, version: string, ppi: number }} the state.
 */
export function runtimeState() {
  const root = figuresRoot()
  const marker = join(root, RUNTIME_MARKER)
  const basic = { installed: false, root, marker, typst: '', version: '', ppi: PPI.basic }
  if (!existsSync(marker)) return basic
  let data
  try {
    data = JSON.parse(readFileSync(marker, 'utf8'))
  } catch {
    return basic
  }
  if (data === null || typeof data !== 'object' || data.ready !== true) return basic
  const typst = typeof data.typst === 'string' && data.typst !== '' ? data.typst : findTypst()
  if (typst === '' || !existsSync(typst)) return basic
  return {
    installed: true,
    root,
    marker,
    typst,
    version: typeof data.version === 'string' ? data.version : '',
    ppi: PPI.installed,
  }
}
