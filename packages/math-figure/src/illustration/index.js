/**
 * Math illustration renderer: public surface.
 *
 * Runs in Node. Inputs are semantic JSON in the `dsh.illustration/1` envelope;
 * output is deterministic SVG plus its measured size. Plain labels are SVG
 * `<text>` with the system font stack. A label with `$…$` / `$$…$$` is parsed
 * with the repository's vendored KaTeX during validation and drawn as
 * renderer-generated KaTeX HTML inside a `<foreignObject>`; its scoped CSS and
 * WOFF2 fonts (data URLs) are baked into the same SVG, so there are no scripts
 * and no network requests. Media/layout libraries are not involved.
 *
 * @module math-figure/illustration
 */
import {
  ILLUSTRATION_KIND_INFO,
  ILLUSTRATION_KINDS,
  ILLUSTRATION_LIMITS,
  ILLUSTRATION_SCHEMA_VERSION,
  IllustrationValidationError,
  normalizeIllustration,
  parseIllustration,
  validateIllustration,
} from './schema.js'
import { renderArgument } from './argument.js'
import { renderCommutative } from './commutative.js'
import { renderMindmap } from './mindmap.js'
import { illustrationPromptGuide } from './guide.js'

export {
  ILLUSTRATION_SCHEMA_VERSION,
  ILLUSTRATION_KINDS,
  ILLUSTRATION_KIND_INFO,
  ILLUSTRATION_LIMITS,
  IllustrationValidationError,
  validateIllustration,
  normalizeIllustration,
  illustrationPromptGuide,
}

/**
 * Whether a value names a supported illustration kind.
 * @param {unknown} kind - candidate.
 * @returns {boolean} true for argument / commutative / mindmap.
 */
export function isIllustrationKind(kind) {
  return typeof kind === 'string' && ILLUSTRATION_KINDS.includes(kind)
}

/**
 * Validate, normalize and render one illustration document to standalone SVG.
 *
 * Throws an `IllustrationValidationError` (carrying `.errors` and `.warnings`)
 * for an invalid spec. Warnings on an otherwise valid spec are returned in
 * `warnings`. The SVG is deterministic and contains semantic `data-mi-*`
 * attributes for every statement, step, object, morphism, cell and map node.
 *
 * @param {unknown} doc - semantic `dsh.illustration/1` JSON.
 * @returns {{ svg: string, width: number, height: number, warnings: Array<{path: string, code: string, message: string}> }} standalone SVG and dimensions.
 */
export function renderIllustrationSvg(doc) {
  const parsed = parseIllustration(doc)
  if (parsed.errors.length > 0) {
    throw new IllustrationValidationError(parsed.errors, parsed.warnings)
  }
  const normalized = parsed.doc
  let rendered
  if (normalized.kind === 'argument') rendered = renderArgument(normalized)
  else if (normalized.kind === 'commutative') rendered = renderCommutative(normalized)
  else rendered = renderMindmap(normalized)
  return {
    svg: rendered.svg,
    width: rendered.width,
    height: rendered.height,
    warnings: parsed.warnings,
  }
}
