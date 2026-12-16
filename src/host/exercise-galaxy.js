/**
 * Deterministic orbit geometry for an exercise-bank galaxy page.
 *
 * One question owns one ring. Questions 1–10 become rings from the inner to
 * the outer edge, with one numbered planet on each. The geometry depends only
 * on the group's persisted seed and the current question count, so a refresh,
 * a theme switch or an HTML re-render draws exactly the same sky; adding or
 * removing questions changes the count and lays the sky out once for it.
 *
 * Coordinates are in the 1000 × 680 SVG viewBox. The renderer places the SVG
 * rings and the HTML planet buttons from this one description, never from a
 * second random pass.
 *
 * @module dsh-pdf-workbench/exercise-galaxy
 */
import { GALAXY_PAGE_SIZE, hash32 } from './exercise-catalog.js'

export const GALAXY_VIEW_WIDTH = 1000
export const GALAXY_VIEW_HEIGHT = 680
export const GALAXY_CENTER_X = 500
export const GALAXY_CENTER_Y = 342

/** Round to two decimals for stable, compact inline geometry. */
function round2(value) {
  return Math.round(value * 100) / 100
}

/** A small deterministic PRNG (mulberry32) returning [0, 1). */
function randomSource(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The full deterministic geometry of one galaxy page.
 * @param {string} seed - the catalog's persisted seed.
 * @param {number} count - question count on this page (1–10).
 * @returns {{ width: number, height: number, centerX: number, centerY: number,
 *   stars: Array<{x: number, y: number, r: number, opacity: number, bright: boolean}>,
 *   rings: Array<{index: number, rx: number, ry: number, tiltDeg: number, angleRad: number,
 *     x: number, y: number, scale: number}> }} geometry.
 */
export function galaxyLayout(seed, count) {
  const n = Math.max(1, Math.min(GALAXY_PAGE_SIZE, Math.trunc(Number(count) || 0)))
  const rng = randomSource(hash32(`${String(seed ?? '')}|${n}|galaxy-v1`))
  const baseTilt = (rng() - 0.5) * 24
  const baseSquash = 0.52 + rng() * 0.08
  const phase = rng() * Math.PI * 2
  const stars = []
  for (let i = 0; i < 58; i += 1) {
    stars.push({
      x: round2(18 + rng() * (GALAXY_VIEW_WIDTH - 36)),
      y: round2(14 + rng() * (GALAXY_VIEW_HEIGHT - 28)),
      r: round2(0.55 + rng() * (rng() > 0.9 ? 1.5 : 0.7)),
      opacity: round2(0.16 + rng() * 0.58),
      bright: rng() > 0.92,
    })
  }
  const rings = []
  const placed = []
  for (let index = 0; index < n; index += 1) {
    const t = n === 1 ? 0.56 : index / (n - 1)
    const eased = Math.pow(t, 0.94)
    const rx = 118 + (452 - 118) * eased
    const ry = rx * (baseSquash + (rng() - 0.5) * 0.07)
    const tiltDeg = baseTilt + (rng() - 0.5) * 7
    const tilt = tiltDeg * Math.PI / 180
    let angle = phase + index * 2.399963229728653 + (rng() - 0.5) * 0.42
    let x = 0
    let y = 0
    for (let attempt = 0; attempt < 48; attempt += 1) {
      const dx = rx * Math.cos(angle)
      const dy = ry * Math.sin(angle)
      x = GALAXY_CENTER_X + dx * Math.cos(tilt) - dy * Math.sin(tilt)
      y = GALAXY_CENTER_Y + dx * Math.sin(tilt) + dy * Math.cos(tilt)
      // Leave enough celestial sky between two planet buttons that neither
      // the inner discs nor the expanding selection frames can touch, even
      // when the orbit field is drawn at phone width. The renderer's dot is
      // 20px and its selected frame 45px on desktop; 118 viewBox units keep
      // the smallest rendered gaps above that across the supported widths.
      const crowded = placed.some(previous => Math.hypot(previous.x - x, previous.y - y) < 118)
      if (!crowded) break
      angle += 0.57
    }
    placed.push({ x, y })
    rings.push({
      index,
      rx: round2(rx),
      ry: round2(ry),
      tiltDeg: round2(tiltDeg),
      angleRad: Math.round(angle * 10000) / 10000,
      x: round2(x),
      y: round2(y),
      scale: round2(0.9 + rng() * 0.18),
    })
  }
  return {
    width: GALAXY_VIEW_WIDTH,
    height: GALAXY_VIEW_HEIGHT,
    centerX: GALAXY_CENTER_X,
    centerY: GALAXY_CENTER_Y,
    stars,
    rings,
  }
}

/**
 * The stable number of a question on a galaxy page (1–10), used by the `*`
 * shortcuts and the planet labels. The full sequence number is `index + 1`.
 * @param {number} index - global zero-based question index.
 * @returns {number} its one-based position inside its galaxy page.
 */
export function galaxySlotOf(index) {
  const value = Math.max(0, Math.trunc(Number(index) || 0))
  return value % GALAXY_PAGE_SIZE
}

export {
  randomSource,
}
