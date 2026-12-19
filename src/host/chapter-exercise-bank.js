/**
 * Chapter textbook-exercise HTML renderer (片 B, 2026-12-19).
 *
 * Renders one chapter's canonical exercise index (A's `chapter-exercise-index`)
 * into a single deterministic, self-contained HTML page with the fixed three
 * levels agreed in MINDMAP-REDESIGN §11–§12:
 *
 *   chapter galaxies (one galaxy per section, every statement listed)
 *     → section star map (all questions of that section, no ten-question paging)
 *       → one question (statement always visible, answer or 「暂无解答」).
 *
 * The only statement source is `index.questions[].statement`; the only answer
 * source is `index.answers[address].body`. Old Markdown products are never
 * read here: A already merged their `::: prf` bodies by address, and the
 * renderer never uses an old statement as the new one. Stars, short title,
 * tags and summary come from `index.meta[address]` and are omitted when empty
 * or when `stars` is not a 1–5 integer.
 *
 * Pure: no network, no clock, no randomness, no filesystem. The same index +
 * renderer version + theme produce the same bytes. `generatedAt` is never
 * rendered. `assets` holds the new CSS/JS (not the old `BANK_SCRIPT` state
 * machine, which is not imported or changed).
 *
 * @module dsh-pdf-workbench/chapter-exercise-bank
 */
import {
  documentHtml,
  escapeAttr,
  escapeHtml,
  katexStylesheet,
  renderMarkdownFragment,
} from './html-render.js'
import { hash32 } from './exercise-catalog.js'
import { galaxyLayout } from './exercise-galaxy.js'
import { normalizeSolutionBody, PENDING_SOLUTION_TEXT } from './exercise-page.js'
import { CHAPTER_BANK_CSS, CHAPTER_BANK_SCRIPT } from './chapter-exercise-assets.js'

/** Bump when the generated markup or the inline CSS/JS changes. */
export const CHAPTER_BANK_RENDERER_VERSION = 2

/** The visible title of the reserved textbook-exercise tab/page. */
export const CHAPTER_EXERCISES_TITLE = '章节习题'

/** The overview shows five galaxies per page; every group is always present. */
const CHAPTER_HOME_PAGE_SIZE = 5

/**
 * Fixed, deterministic landing spots for one overview page (design A).
 * Coordinates are in the 1600×1000 reference frame of the full-page sky map;
 * CSS turns them into percentages so the same drawing scales to the main pane.
 * Last pages with fewer than five groups use balanced subsets, never empty gaps.
 */
const CHAPTER_HOME_POSITIONS = Object.freeze({
  1: [[1045, 468]],
  2: [[790, 474], [1280, 408]],
  3: [[792, 492], [1045, 308], [1286, 492]],
  4: [[712, 478], [876, 336], [1222, 334], [1388, 486]],
  5: [[679, 484], [787, 380], [1279, 332], [1396, 480], [1120, 624]],
})

/** How many planets one orbit band of a large section map may carry. */
const MAX_PER_BAND = 8

/** A plain record (never null and never an array). */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A trimmed string, or '' for anything else. */
function trimOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** Zero-pad a non-negative count to two digits for the star-map labels. */
function pad2(value) {
  return String(Math.max(0, Math.trunc(Number(value) || 0))).padStart(2, '0')
}

/** Round to two decimals for stable, compact inline geometry. */
function round2(value) {
  return Math.round(value * 100) / 100
}

/** Deterministic PRNG (mulberry32) returning [0, 1). */
function randomFrom(seed) {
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
 * The deterministic orbit geometry of one section star map.
 *
 * Up to ten questions keep the existing bank's `galaxyLayout` sky. A section
 * with more than ten questions cannot use it (it clamps to GALAXY_PAGE_SIZE
 * and would silently drop planets), so a new banded layout spreads the whole
 * set across two or more concentric orbits: up to eight planets per band, the
 * bands balanced (13 → 7 + 6), angles evenly spaced with a per-band phase.
 * Every planet of the section is placed, and adding a question re-lays the
 * whole sky deterministically for that count.
 * @param {string} seed - stable seed for this section.
 * @param {number} count - question count of the section (≥1).
 * @returns {{ width: number, height: number, centerX: number, centerY: number,
 *   stars: Array<{x:number,y:number,r:number,opacity:number,bright:boolean}>,
 *   rings: Array<{index:number, band:number, rx:number, ry:number, tiltDeg:number, x:number, y:number, scale:number}> }} geometry.
 */
export function chapterGalaxyGeometry(seed, count) {
  const n = Math.max(1, Math.trunc(Number(count) || 0))
  if (n <= 10) {
    const base = galaxyLayout(seed, n)
    return { ...base, rings: base.rings.map(ring => ({ ...ring, band: ring.index })) }
  }
  const centerX = 500
  const centerY = 342
  const width = 1000
  const height = 680
  const rng = randomFrom(hash32(`${String(seed ?? '')}|${n}|chapter-galaxy-v1`))
  const stars = []
  for (let i = 0; i < 58; i += 1) {
    stars.push({
      x: round2(18 + rng() * (width - 36)),
      y: round2(14 + rng() * (height - 28)),
      r: round2(0.55 + rng() * (rng() > 0.9 ? 1.5 : 0.7)),
      opacity: round2(0.16 + rng() * 0.58),
      bright: rng() > 0.92,
    })
  }
  const bands = Math.ceil(n / MAX_PER_BAND)
  const base = Math.floor(n / bands)
  const extra = n % bands
  const phase = rng() * Math.PI * 2
  const rings = []
  let ordinal = 0
  for (let band = 0; band < bands; band += 1) {
    const size = base + (band < extra ? 1 : 0)
    const rx = bands === 2
      ? (band === 0 ? 212 : 446)
      : 170 + ((446 - 170) * band) / (bands - 1)
    const ry = rx * (0.54 + (rng() - 0.5) * 0.05)
    const tiltDeg = (rng() - 0.5) * 9
    const tilt = tiltDeg * Math.PI / 180
    const start = phase + band * 0.71
    for (let slot = 0; slot < size; slot += 1) {
      const angle = start + (slot / size) * Math.PI * 2 + (rng() - 0.5) * 0.1
      const dx = rx * Math.cos(angle)
      const dy = ry * Math.sin(angle)
      rings.push({
        index: ordinal,
        band,
        rx: round2(rx),
        ry: round2(ry),
        tiltDeg: round2(tiltDeg),
        x: round2(centerX + dx * Math.cos(tilt) - dy * Math.sin(tilt)),
        y: round2(centerY + dx * Math.sin(tilt) + dy * Math.cos(tilt)),
        scale: round2(0.9 + rng() * 0.16),
      })
      ordinal += 1
    }
  }
  return { width, height, centerX, centerY, stars, rings }
}

/** Build the inline style for one planet button from its layout. */
function planetStyle(ring) {
  return `--tb-x:${ring.x / 10};--tb-y:${ring.y / 6.8};--tb-scale:${ring.scale}`
}

/**
 * The SVG sky of one section star map. Stars, orbits and ticks are decorative;
 * the accessible controls are the HTML planet buttons laid over the same
 * geometry. One ellipse is drawn per distinct orbit (all ten old rings for the
 * ≤10 layout; one per band for a larger section).
 * @param {ReturnType<typeof chapterGalaxyGeometry>} layout - deterministic geometry.
 * @param {number} count - question count.
 * @param {string} label - section label for the accessible name.
 * @returns {string} SVG HTML.
 */
function skySvg(layout, count, label) {
  const stars = layout.stars.map(star =>
    `<circle class="tb-star${star.bright ? ' tb-star-bright' : ''}" cx="${star.x}" cy="${star.y}" r="${star.r}" opacity="${star.opacity}"/>`,
  ).join('')
  const unique = []
  const seen = new Set()
  for (const ring of layout.rings) {
    const key = `${ring.rx}|${ring.ry}|${ring.tiltDeg}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(ring)
  }
  const maxIndex = unique.length - 1
  const ellipses = unique.map((ring, index) => {
    const t = maxIndex === 0 ? 1 : index / maxIndex
    const outer = index === maxIndex
    const width = outer ? 1.35 : 0.5 + 0.3 * t
    const opacity = outer ? 0.88 : 0.2 + 0.32 * t
    const cls = outer ? 'tb-ring tb-ring-outer' : 'tb-ring'
    return `<ellipse class="${cls}" cx="${layout.centerX}" cy="${layout.centerY}" rx="${ring.rx}" ry="${ring.ry}" transform="rotate(${ring.tiltDeg} ${layout.centerX} ${layout.centerY})" style="stroke-width:${width};opacity:${opacity}"/>`
  }).join('')
  const outer = unique[maxIndex]
  const ticks = []
  const tilt = outer.tiltDeg * Math.PI / 180
  for (let i = 0; i < 36; i += 1) {
    const angle = (i / 36) * Math.PI * 2
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const innerX = layout.centerX + outer.rx * c * Math.cos(tilt) - outer.ry * s * Math.sin(tilt)
    const innerY = layout.centerY + outer.rx * c * Math.sin(tilt) + outer.ry * s * Math.cos(tilt)
    const extra = i % 3 === 0 ? 8 : 4
    const outerX = layout.centerX + (outer.rx + extra) * c * Math.cos(tilt) - (outer.ry + extra) * s * Math.sin(tilt)
    const outerY = layout.centerY + (outer.rx + extra) * c * Math.sin(tilt) + (outer.ry + extra) * s * Math.cos(tilt)
    ticks.push(`<line class="tb-tick" x1="${innerX.toFixed(1)}" y1="${innerY.toFixed(1)}" x2="${outerX.toFixed(1)}" y2="${outerY.toFixed(1)}" opacity="${i % 3 === 0 ? .55 : .28}"/>`)
  }
  return `<svg class="tb-orbit-map" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="${escapeAttr(`${label}星图，共 ${count} 道题`)}">`
    + `<g aria-hidden="true">${stars}</g>`
    + `<line class="tb-axis" x1="44" y1="${layout.centerY}" x2="${layout.width - 44}" y2="${layout.centerY}"/>`
    + `<line class="tb-axis" x1="${layout.centerX}" y1="26" x2="${layout.centerX}" y2="${layout.height - 26}"/>`
    + `<circle class="tb-core-halo" cx="${layout.centerX}" cy="${layout.centerY}" r="56"/>`
    + `<g aria-hidden="true">${ellipses}</g>`
    + `<g aria-hidden="true">${ticks.join('')}</g>`
    + `<circle class="tb-core" cx="${layout.centerX}" cy="${layout.centerY}" r="13" style="stroke-width:1"/>`
    + `<circle class="tb-core-dot" cx="${layout.centerX}" cy="${layout.centerY}" r="3.2"/>`
    + '</svg>'
}

/**
 * The small decorative galaxy on a home card: a deterministic star field, up
 * to three thin orbits and one dot per question (solved ones use the accent
 * colour). Purely decorative; the card's text carries the facts.
 * @param {string} seed - stable seed.
 * @param {number} count - question count.
 * @param {number} solved - solved count.
 * @returns {string} SVG HTML.
 */
function miniGalaxySvg(seed, count, solved) {
  const rng = randomFrom(hash32(`${String(seed ?? '')}|${count}|mini-galaxy-v1`))
  const stars = []
  for (let i = 0; i < 22; i += 1) {
    const x = round2(8 + rng() * 224)
    const y = round2(6 + rng() * 128)
    const r = round2(0.5 + rng() * 1.1)
    const bright = rng() > 0.86
    stars.push(`<circle class="tb-mini-star${bright ? ' tb-mini-star-bright' : ''}" cx="${x}" cy="${y}" r="${r}" opacity="${round2(0.25 + rng() * 0.5)}"/>`)
  }
  const orbits = count <= 5 ? 1 : count <= 12 ? 2 : 3
  const plane = ['<ellipse class="tb-mini-ring" cx="120" cy="70" rx="40" ry="21" transform="rotate(-18 120 70)"/>']
  for (let band = 1; band < orbits; band += 1) {
    const rx = 40 + band * 27
    plane.push(`<ellipse class="tb-mini-ring" cx="120" cy="70" rx="${rx}" ry="${round2(rx * 0.5)}" transform="rotate(-18 120 70)"/>`)
  }
  const phase = rng() * Math.PI * 2
  const planets = []
  for (let i = 0; i < count; i += 1) {
    const band = i % orbits
    const groupSize = Math.ceil((count - band) / orbits)
    const slot = Math.floor(i / orbits)
    const angle = phase + band * 0.8 + (slot / Math.max(1, groupSize)) * Math.PI * 2 + (rng() - 0.5) * 0.12
    const rx = 40 + band * 27
    const ry = rx * 0.5
    const x = round2(120 + rx * Math.cos(angle))
    const y = round2(70 + ry * Math.sin(angle))
    planets.push(`<circle class="${i < solved ? 'tb-mini-planet' : 'tb-mini-planet-unsolved'}" cx="${x}" cy="${y}" r="${count > 24 ? 1.7 : 2.2}"/>`)
  }
  return `<svg viewBox="0 0 240 140" role="img" aria-label="本节星系，${count} 道题">`
    + `<g aria-hidden="true">${stars.join('')}</g>`
    + `<g aria-hidden="true">${plane.join('')}</g>`
    + `<circle cx="120" cy="70" r="7" style="fill:var(--tb-bg);stroke:var(--tb-accent);stroke-width:1.2"/>`
    + `<circle cx="120" cy="70" r="2" style="fill:var(--tb-accent)"/>`
    + `<g aria-hidden="true">${planets.join('')}</g>`
    + '</svg>'
}

/**
 * A section's clickable galaxy glyph for the chapter overview: a miniature
 * orbital star map drawn with the same grammar as the section's own sky
 * (center core, nested tilted orbits, one dot per textbook exercise). Rings
 * scale with the group's exercise count and saturate at twelve visible orbits;
 * every question still contributes a dot (capped only against absurd input).
 * All colours come from the page's light/dark `--tb-*` tokens via CSS classes.
 * @param {number} count - number of textbook exercises in the section.
 * @param {number} ordinal - global zero-based group ordinal.
 * @returns {string} inline SVG markup (decorative; the button carries the name).
 */
function chapterHomeGlyphSvg(count, ordinal) {
  const rings = Math.max(4, Math.min(12, Math.trunc(Number(count) || 0)))
  const tilts = [-13, -18, -9, -16, -11, -20, -8, -15, -12, -19, -10, -17]
  const phases = [17, 73, 41, 123, 59, 91, 11, 137, 29, 107, 61, 151]
  const tilt = tilts[ordinal % tilts.length]
  const phase = phases[ordinal % phases.length]
  const c = Math.cos(tilt * Math.PI / 180)
  const s = Math.sin(tilt * Math.PI / 180)
  let ellipses = ''
  let dots = ''
  for (let i = 0; i < rings; i += 1) {
    const f = (i + 1) / rings
    const rx = 45 + f * 58
    const ry = rx * (0.58 + 0.03 * Math.sin(phase + i * 0.7))
    const outer = i === rings - 1
    const opacity = (0.44 + f * 0.36).toFixed(2)
    ellipses += `<ellipse class="cx-g-ring${outer ? ' cx-g-ring-outer' : ''}" cx="120" cy="120" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" transform="rotate(${tilt} 120 120)" opacity="${opacity}"/>`
  }
  const visibleDots = Math.max(0, Math.min(48, Math.trunc(Number(count) || 0)))
  for (let i = 0; i < visibleDots; i += 1) {
    const ringIndex = i % rings
    const f = (ringIndex + 1) / rings
    const rx = 45 + f * 58
    const ry = rx * (0.58 + 0.03 * Math.sin(phase + ringIndex * 0.7))
    const slot = Math.floor(i / rings)
    const slotsOnRing = Math.ceil((visibleDots - ringIndex) / rings)
    const angle = (phase + i * 137.508 + slot * (360 / Math.max(1, slotsOnRing))) * Math.PI / 180
    const x0 = rx * Math.cos(angle)
    const y0 = ry * Math.sin(angle)
    const x = 120 + x0 * c - y0 * s
    const y = 120 + x0 * s + y0 * c
    const dr = 2.2 + f * 1.55
    dots += `<circle class="${i % 3 === 0 ? 'cx-g-dot' : 'cx-g-dot-alt'}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${dr.toFixed(1)}"/>`
  }
  return `<svg class="cx-glyph" viewBox="0 0 240 240" aria-hidden="true" focusable="false">${ellipses}${dots}<circle class="cx-g-halo" cx="120" cy="120" r="13"/><circle class="cx-g-core" cx="120" cy="120" r="6.2"/><circle class="cx-g-shine" cx="120" cy="120" r="2.2"/></svg>`
}

/**
 * The overview's one large orbital sky. The five galaxy buttons are positioned
 * by CSS in the same 1600×1000 reference frame, so this decorative SVG scales
 * with them. One outer orbit, lighter nested orbits, ticks, axis and core echo
 * the approved per-section star map.
 * @returns {string} inline SVG markup.
 */
function chapterHomeSkySvg() {
  const cx = 1045
  const cy = 442
  const tilt = -9
  const rings = [[408,255],[360,230],[314,205],[270,178],[225,150],[180,122],[135,98]]
  const c = Math.cos(tilt * Math.PI / 180)
  const s = Math.sin(tilt * Math.PI / 180)
  let ellipses = ''
  for (let i = 0; i < rings.length; i += 1) {
    const [rx, ry] = rings[i]
    const outer = i === 0 || i === rings.length - 1
    ellipses += `<ellipse class="cx-ring${i === 0 ? ' cx-ring-outer' : ''}" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${tilt} ${cx} ${cy})" stroke-width="${i === 0 ? 1.35 : (outer ? 1 : 0.8)}" opacity="${i === 0 ? '.62' : (outer ? '.6' : (.52 - i * .035).toFixed(2))}"/>`
  }
  let ticks = ''
  const tr = rings[0]
  const point = (rx, ry, x, y) => [cx + x * c - y * s, cy + x * s + y * c]
  for (let i = 0; i < 60; i += 1) {
    const a = (i * 6 + 2) * Math.PI / 180
    const x1 = tr[0] * Math.cos(a), y1 = tr[1] * Math.sin(a)
    const x2 = (tr[0] + (i % 5 === 0 ? 9 : 4)) * Math.cos(a), y2 = (tr[1] + (i % 5 === 0 ? 7 : 3)) * Math.sin(a)
    const [ax, ay] = point(tr[0], tr[1], x1, y1)
    const [bx, by] = point(tr[0], tr[1], x2, y2)
    ticks += `<line class="cx-tick" x1="${ax.toFixed(1)}" y1="${ay.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${by.toFixed(1)}" opacity="${i % 5 === 0 ? '.55' : '.28'}"/>`
  }
  const starX = [614,662,718,1260,1348,1414,1472,604,1236,1300,1390,1458,648,738,1226,1330,1430,648,700,786,1192,1250,1330,1450,1490]
  const starY = [354,122,138,66,88,80,270,530,518,568,530,590,598,550,424,472,450,220,230,94,590,536,608,142,588]
  let stars = ''
  for (let i = 0; i < starX.length; i += 1) stars += `<circle cx="${starX[i]}" cy="${starY[i]}" r="${i % 5 === 0 ? 1.2 : .9}" fill="var(--tb-orbit)" opacity="${i % 3 === 0 ? '.42' : '.27'}"/>`
  return `<svg class="cx-orbit-map" viewBox="0 0 1600 1000" preserveAspectRatio="none" aria-hidden="true" focusable="false"><circle class="cx-map-halo" cx="${cx}" cy="${cy}" r="72"/><line class="cx-axis" x1="568" y1="${cy}" x2="1522" y2="${cy}"/><line class="cx-axis" x1="${cx}" y1="136" x2="${cx}" y2="816"/><g aria-hidden="true">${stars}</g><g aria-hidden="true">${ellipses}</g><g aria-hidden="true">${ticks}</g><circle class="cx-map-core" cx="${cx}" cy="${cy}" r="15" stroke-width="1.3"/><circle class="cx-map-dot" cx="${cx}" cy="${cy}" r="4.3"/></svg>`
}

/** Five-slot star label, or '' when the metadata has no 1–5 rating. */
function starsLabel(stars) {
  const number = Number(stars)
  if (!Number.isInteger(number) || number < 1 || number > 5) return ''
  return '★'.repeat(number) + '☆'.repeat(5 - number)
}

/**
 * Clean one stored answer body before rendering.
 *
 * `normalizeSolutionBody` is the old exercise page's own projection: it drops
 * a leading `## 第 N 题` heading and unwraps the outer `::: prf` box, so an
 * old product can never contribute a heading or a fence to the new answer
 * area. A body that is only the old 「（解答待生成）」 placeholder counts as no
 * answer. A leading old `::: stmt` block (a copying model sometimes writes
 * the statement back) is dropped from the *answer* body only — the new
 * statement still comes exclusively from the source.
 * @param {unknown} raw - `answers[address].body` (or any stored answer text).
 * @param {unknown} [origin] - A's answer origin. `md`/`solutions` (and an
 *   absent origin) are old bodies and go through `normalizeSolutionBody`; a
 *   canonical/unknown origin is already clean Markdown, so only the old
 *   leading `::: stmt` guard and the pending-placeholder guard apply — a
 *   legitimate leading `###` heading in a canonical answer is kept.
 * @returns {string} the cleaned Markdown body, or '' when there is no answer.
 */
export function chapterAnswerBodyOf(raw, origin) {
  const source = typeof raw === 'string' ? raw.trim() : ''
  if (source === '') return ''
  const legacy = origin === undefined || origin === null || origin === ''
    || origin === 'md' || origin === 'solutions'
  let body = legacy ? normalizeSolutionBody(source) : source
  if (body === '') return ''
  // A whole leading stmt block is old 题面 furniture, not part of the answer.
  const stmt = /^:::\s*stmt[^\n]*\n[\s\S]*?\n:::\s*(?:\n|$)/iu.exec(body)
  if (stmt !== null) body = body.slice(stmt[0].length).trim()
  const plain = body
    .replace(/^:::\s*[A-Za-z-]*\s*$/gmu, '')
    .replace(PENDING_SOLUTION_TEXT, '')
    .trim()
  if (plain === '' || body.trim() === PENDING_SOLUTION_TEXT) return ''
  return body
}

/**
 * Normalise the canonical index into the ordered groups/questions this page
 * draws. Questions keep the index's group order and their printed numbers;
 * a question left outside every group gets a synthetic trailing group so it
 * is never dropped.
 * @param {unknown} index - the canonical chapter exercise index.
 * @returns {{ groups: object[], questions: object[] }} the drawing model.
 */
function chapterModelOf(index) {
  const record = isRecord(index) ? index : {}
  const rawQuestions = Array.isArray(record.questions) ? record.questions : []
  const questions = []
  for (const item of rawQuestions) {
    if (!isRecord(item)) continue
    const address = trimOf(item.address)
    if (address === '') continue
    const position = Number(item.position)
    const page = Number(item.page)
    questions.push({
      address,
      sectionId: trimOf(item.sectionId),
      position: Number.isFinite(position) ? position : questions.length,
      number: trimOf(item.number),
      page: Number.isFinite(page) && page > 0 ? page : 0,
      statement: typeof item.statement === 'string' ? item.statement : '',
    })
  }
  const byAddress = new Map(questions.map(question => [question.address, question]))
  const claimed = new Set()
  const groups = []
  const rawGroups = Array.isArray(record.groups) ? record.groups : []
  for (let order = 0; order < rawGroups.length; order += 1) {
    const item = rawGroups[order]
    if (!isRecord(item)) continue
    let sectionId = trimOf(item.sectionId)
    if (sectionId === '') sectionId = `section-${order + 1}`
    const addresses = Array.isArray(item.addresses)
      ? item.addresses.filter(address => typeof address === 'string' && address !== '')
      : []
    const owned = []
    const take = question => {
      if (question === undefined || claimed.has(question.address)) return
      claimed.add(question.address)
      owned.push(question)
    }
    for (const address of addresses) take(byAddress.get(address))
    for (const question of questions) {
      if (question.sectionId === sectionId) take(question)
    }
    if (owned.length === 0) continue
    for (const question of owned) question.sectionId = sectionId
    groups.push({
      sectionId,
      label: trimOf(item.label) || '习题',
      number: trimOf(item.number),
      title: trimOf(item.title),
      addresses: owned.map(question => question.address),
      questions: owned,
    })
  }
  const rest = questions.filter(question => !claimed.has(question.address))
  if (rest.length > 0) {
    const sectionId = '__ungrouped__'
    for (const question of rest) question.sectionId = sectionId
    groups.push({
      sectionId,
      label: '习题',
      number: '',
      title: '',
      addresses: rest.map(question => question.address),
      questions: rest,
    })
  }
  const ordered = []
  for (const group of groups) {
    for (const question of group.questions) {
      question.index = ordered.length
      question.numberText = question.number !== '' ? question.number : String(ordered.length + 1)
      ordered.push(question)
    }
  }
  return { groups, questions: ordered }
}

/**
 * Render one chapter's textbook-exercise page.
 * @param {object} index - A's canonical `chapter-exercise-index` (read-only; not mutated).
 * @param {{ bookTitle?: string, chapterTitle?: string, book?: string, code?: string, theme?: 'light'|'dark', assetDir?: string, inlineFonts?: boolean, title?: string }} [options] - chapter identity and page options.
 * @returns {Promise<string>} the complete self-contained HTML document.
 */
export async function renderChapterExerciseHtml(index, options = {}) {
  const opts = isRecord(options) ? options : {}
  const record = isRecord(index) ? index : {}
  const theme = opts.theme === 'dark' ? 'dark' : 'light'
  const book = trimOf(opts.book) || trimOf(record.book)
  const code = trimOf(opts.code) || trimOf(record.code)
  const bookTitle = trimOf(opts.bookTitle)
  const chapterTitle = trimOf(opts.chapterTitle)
  const assetDir = typeof opts.assetDir === 'string' ? opts.assetDir : ''
  const inlineFonts = opts.inlineFonts !== false
  const { groups, questions } = chapterModelOf(record)
  const answerMap = isRecord(record.answers) ? record.answers : {}
  const metaMap = isRecord(record.meta) ? record.meta : {}
  const totalSolved = []

  for (const question of questions) {
    const rawAnswer = answerMap[question.address]
    const rawBody = isRecord(rawAnswer) && typeof rawAnswer.body === 'string' ? rawAnswer.body : ''
    const rawOrigin = isRecord(rawAnswer) ? rawAnswer.origin : ''
    question.answerBody = chapterAnswerBodyOf(rawBody, rawOrigin)
    question.solved = question.answerBody !== ''
    if (question.solved) totalSolved.push(question.address)
    const rawMeta = metaMap[question.address]
    const meta = isRecord(rawMeta) ? rawMeta : {}
    const stars = Number(meta.stars)
    question.stars = Number.isInteger(stars) && stars >= 1 && stars <= 5 ? stars : 0
    question.shortTitle = trimOf(meta.shortTitle)
    question.tags = Array.isArray(meta.tags)
      ? meta.tags.filter(tag => typeof tag === 'string' && tag.trim() !== '').map(tag => tag.trim()).slice(0, 8)
      : []
    question.summary = trimOf(meta.summary)
  }
  for (const group of groups) {
    group.solvedCount = group.questions.filter(question => question.solved).length
  }

  // Render each statement/answer once; the same fragment is reused by the
  // home list, the section list and the question article. That keeps a chapter
  // with 54 questions cheap while keeping every statement literally present.
  for (const question of questions) {
    question.statementHtml = question.statement.trim() === ''
      ? ''
      : (await renderMarkdownFragment(question.statement, { assetDir, tocEntries: [], exerciseLeads: false })).body
    question.answerHtml = question.answerBody === ''
      ? ''
      : (await renderMarkdownFragment(question.answerBody, { assetDir, tocEntries: [], exerciseLeads: false })).body
  }

  const safeTitle = (value, fallback) => {
    const text = trimOf(value)
    return text === '' ? fallback : text
  }

  /** One question row in a list (home or section); the whole row jumps. */
  function questionItem(question) {
    const stateLabel = question.solved ? '已生成解答' : '暂无解答'
    return `<li><a class="tb-qitem" href="#addr-${escapeAttr(question.address)}" data-textbook-jump="${escapeAttr(question.address)}" data-solved="${question.solved}">`
      + `<span class="tb-qnum">第 ${escapeHtml(question.numberText)} 题</span>`
      + `<span class="tb-qtext">${question.statementHtml === '' ? '（题干为空）' : question.statementHtml}</span>`
      + `<span class="tb-qstate" data-solved="${question.solved}"><span class="tb-qdot" aria-hidden="true"></span>${stateLabel}</span>`
      + '</a></li>'
  }

  function groupList(group) {
    return `<div class="tb-group" data-textbook-group="${escapeAttr(group.sectionId)}">`
      + '<div class="tb-group-head">'
      + `<h3 class="tb-group-label">${escapeHtml(group.label)}</h3>`
      + (group.title === '' ? '' : `<span class="tb-group-title">${escapeHtml(group.title)}</span>`)
      + `<span class="tb-group-count">${group.questions.length} 题 · 已解 ${group.solvedCount}</span>`
      + '</div>'
      + `<ol class="tb-qlist">${group.questions.map(questionItem).join('')}</ol>`
      + '</div>'
  }

  /** Print-only section sheet: every statement and its current answer, in order. */
  function printSheet(group) {
    const items = group.questions.map(question =>
      '<article class="tb-print-q">'
      + `<h3>第 ${escapeHtml(question.numberText)} 题</h3>`
      + `<div class="tb-prose tb-print-statement">${question.statementHtml === '' ? '<p>（题干为空）</p>' : question.statementHtml}</div>`
      + '<h4>解答</h4>'
      + `<div class="tb-prose tb-print-answer">${question.answerHtml === '' ? '<p>暂无解答</p>' : question.answerHtml}</div>`
      + '</article>',
    ).join('')
    return `<div class="tb-print-sheet" aria-hidden="true">${items}</div>`
  }

  /* -------------------------------------------------------------- home -- */
  // Unified chapter overview — design A (approved 2026-12-19): the familiar
  // star-map cover with its planets replaced by miniature orbital maps, five
  // per page. No question statement or answer exists in this view; a galaxy
  // opens its section star map below. The satellites `⊛` are direct entries.
  const homePages = []
  for (let start = 0; start < groups.length; start += CHAPTER_HOME_PAGE_SIZE) {
    homePages.push(groups.slice(start, start + CHAPTER_HOME_PAGE_SIZE).map((group, local) => ({
      group,
      ordinal: start + local,
    })))
  }
  const firstHomePage = homePages.length === 0 ? [] : homePages[0]
  const homeShortcutsHtml = homePages.map((page, pageIndex) => {
    const buttons = page.map(({ group, ordinal }) => {
      const titleText = group.title === '' ? group.label : `${group.label} · ${group.title}`
      return `<button type="button" class="cx-shortcut" data-cx-shortcut="${escapeAttr(group.sectionId)}" aria-label="${escapeAttr(`直达${titleText}`)}" title="${escapeAttr(`直达${titleText}`)}">⊛</button>`
    }).join('')
    return `<div class="cx-shortcuts" data-cx-shortcuts-page="${pageIndex}"${pageIndex === 0 ? '' : ' hidden'}>${buttons}</div>`
  }).join('')
  const homePagesHtml = homePages.map((page, pageIndex) => {
    const positions = CHAPTER_HOME_POSITIONS[page.length] ?? CHAPTER_HOME_POSITIONS[5]
    const nodes = page.map(({ group, ordinal }, local) => {
      const count = group.questions.length
      const titleText = group.title === '' ? '本节习题' : group.title
      const aria = `进入${group.label}星图：${titleText}，${count} 道习题`
      const [x, y] = positions[local]
      return `<button type="button" class="cx-galaxy" data-textbook-section="${escapeAttr(group.sectionId)}" aria-label="${escapeAttr(aria)}" title="${escapeAttr(`进入${group.label} · ${titleText}`)}" style="left:${(x / 16).toFixed(2)}%;top:${(y / 10).toFixed(2)}%">`
        + `<span class="cx-orb" aria-hidden="true">${chapterHomeGlyphSvg(count, ordinal)}</span>`
        + `<span class="cx-caption"><span class="cx-cap-main"><b>${pad2(ordinal + 1)}</b><span>${escapeHtml(group.label)}</span></span>`
        + `<span class="cx-cap-sub">${escapeHtml(titleText)}</span></span></button>`
    }).join('')
    return `<div class="cx-page" data-cx-page="${pageIndex}"${pageIndex === 0 ? '' : ' hidden'}>${nodes}</div>`
  }).join('')
  const homeStats = '<div class="cx-stats" aria-label="本章习题统计">'
    + `<span class="cx-stat"><strong>${pad2(groups.length)}</strong><span>GROUPS</span></span>`
    + `<span class="cx-stat"><strong>${pad2(questions.length)}</strong><span>EXERCISES</span></span>`
    + `<span class="cx-stat"><strong>${pad2(homePages.length)}</strong><span>PAGES</span></span>`
    + '</div>'
  const pagerHtml = homePages.length > 1
    ? '<div class="cx-pager" role="group" aria-label="切换星系页">'
      + '<button type="button" class="cx-nav-btn" data-cx-page-prev aria-label="上一页" title="上一页" disabled>←</button>'
      + `<span class="cx-nav-count" data-cx-page-position aria-live="polite">01 / ${pad2(homePages.length)}</span>`
      + '<button type="button" class="cx-nav-btn" data-cx-page-next aria-label="下一页" title="下一页">→</button>'
      + '</div>'
    : ''
  const homeKickerTail = chapterTitle === '' ? CHAPTER_EXERCISES_TITLE : `${CHAPTER_EXERCISES_TITLE} · ${chapterTitle}`
  const homeEdge = `${code === '' ? '' : `${code.toUpperCase()} / `}${chapterTitle}`
  const homeHtml = '<section class="tb-view cx-home" data-textbook-view="home" aria-label="章节习题星系图">'
    + '<header class="cx-top"><div class="cx-crumb"><b>' + escapeHtml(bookTitle) + '</b><i aria-hidden="true">/</i><span>' + escapeHtml(chapterTitle) + '</span></div>'
    + '<div class="cx-edition"><span class="cx-edition-accent">INTERACTIVE</span><span class="cx-edition-sep">·</span><span>CHAPTER EXERCISES / <span data-cx-edition-page>01</span></span></div></header>'
    + `<div class="cx-counter" aria-hidden="true"><strong data-cx-page-count>${pad2(firstHomePage.length)}</strong><span>GALAXIES<em>THIS PAGE</em></span></div>`
    + '<div class="cx-intro">'
    + `<div class="cx-kicker"><span class="cx-kicker-rule" aria-hidden="true"></span><span>CHAPTER EXERCISES</span><span class="cx-kicker-sep">/</span><span>${escapeHtml(homeKickerTail)}</span></div>`
    + homeShortcutsHtml
    + `<h1 class="cx-title" data-textbook-home-focus tabindex="-1">${escapeHtml(CHAPTER_EXERCISES_TITLE)}</h1>`
    + `<p class="cx-sub">${escapeHtml(chapterTitle)}</p>`
    + homeStats
    + '</div>'
    + '<div class="cx-sky-glow" aria-hidden="true"></div>'
    + (groups.length === 0 ? '' : chapterHomeSkySvg() + homePagesHtml)
    + (groups.length === 0
      ? '<div class="cx-empty-state"><div class="tb-empty"><p class="tb-empty-title">本章暂无习题</p><p>这份章节源里没有可归入章节习题的条目；源文补充习题后重新打开即可。</p></div></div>'
      : `<div class="cx-field-foot"><span data-cx-field-label>ORBITAL FIELD / 01</span><span data-cx-field-count>${pad2(firstHomePage.length)} GALAXIES · ONE SYSTEM EACH</span></div>`)
    + '<footer class="cx-home-foot"><div class="cx-foot-note"><b>STUDY SHEET</b> · ' + pad2(groups.length) + ' 个分节 · ' + pad2(questions.length) + ' 道习题</div><div class="cx-foot-end"><span class="cx-foot-hint">点击星系进入分节星图 · 点 <b>⊛</b> 直达 <i aria-hidden="true">→</i></span>' + pagerHtml + '</div></footer>'
    + (homeEdge === '' ? '' : `<span class="cx-edge-label" aria-hidden="true">${escapeHtml(homeEdge)}</span>`)
    + '</section>'

  /* ----------------------------------------------------------- sections -- */
  const sectionHtml = groups.map(group => {
    const seed = `${code}|${group.sectionId}|${group.label}`
    const count = group.questions.length
    const layout = chapterGalaxyGeometry(seed, count)
    const planets = group.questions.map((question, localIndex) => {
      const ring = layout.rings[localIndex]
      const aria = `${group.label}第 ${question.numberText} 题，${question.solved ? '已生成解答' : '暂无解答'}`
      return `<button type="button" class="tb-planet" data-textbook-jump="${escapeAttr(question.address)}" data-textbook-planet="${escapeAttr(question.address)}" data-solved="${question.solved}" aria-label="${escapeAttr(aria)}" style="${planetStyle(ring)}"><span aria-hidden="true"></span></button>`
    }).join('')
    const sub = [group.number === '' ? '' : `§${group.number}`, group.title].filter(part => part !== '').join(' · ')
    return `<section class="tb-view tb-section" data-textbook-view="section" data-textbook-section-view="${escapeAttr(group.sectionId)}" data-section-id="${escapeAttr(group.sectionId)}" hidden aria-label="${escapeAttr(`${group.label}星图`)}">`
      + '<nav class="tb-crumbs" aria-label="面包屑"><button type="button" data-textbook-home>← 章节习题</button><span aria-hidden="true">/</span><span aria-current="page">' + escapeHtml(group.label) + '</span></nav>'
      + `<header class="tb-section-head"><h1 class="tb-section-title" data-textbook-section-title tabindex="-1">${escapeHtml(group.label)}</h1>`
      + (sub === '' ? '' : `<span class="tb-section-sub">${escapeHtml(sub)}</span>`)
      + `<span class="tb-section-count">${count} 题 · 已解 ${group.solvedCount}</span>`
      + '<button type="button" class="tb-btn tb-print-btn" data-textbook-print title="只打印这一节的题目与已有解答">打印本节</button></header>'
      + `<div class="tb-starfield"><div class="tb-orbit">${skySvg(layout, count, group.label)}${planets}</div></div>`
      + `<div class="tb-all" aria-label="${escapeAttr(`${group.label}全部题目`)}"><h2 class="tb-h2">本节题目<span>ALL ${count} QUESTIONS</span></h2>${groupList(group)}</div>`
      + printSheet(group)
      + '</section>'
  }).join('')

  /* ----------------------------------------------------------- questions -- */
  const questionHtml = questions.map(question => {
    const group = groups.find(item => item.sectionId === question.sectionId) ?? null
    const groupLabel = group === null ? '习题' : group.label
    const heading = question.shortTitle !== '' ? question.shortTitle : `第 ${question.numberText} 题`
    const stars = starsLabel(question.stars)
    const metaParts = []
    if (stars !== '') metaParts.push(`<span class="tb-stars" aria-label="难度：${question.stars} 星">${stars}</span>`)
    for (const tag of question.tags) metaParts.push(`<span class="tb-tag">#${escapeHtml(tag)}</span>`)
    if (question.summary !== '') metaParts.push(`<p class="tb-summary"><span class="tb-summary-label">摘要</span>${escapeHtml(question.summary)}</p>`)
    const metaHtml = metaParts.length === 0 ? '' : `<div class="tb-qmeta">${metaParts.join('')}</div>`
    const answerHtml = question.solved
      ? `<div class="tb-prose tb-proof-prose">${question.answerHtml}</div>`
      : '<div class="tb-empty" data-textbook-answer-empty><p class="tb-empty-title">暂无解答</p><p>这道题还没有生成解答。点击下方「生成解答」，在习题会话中按需生成；也可以先问 AI 梳理思路，不会自动改写答案。</p></div>'
    const prevDisabled = question.index <= 0 ? ' disabled' : ''
    const nextDisabled = question.index >= questions.length - 1 ? ' disabled' : ''
    const sectionLabel = group === null ? '' : group.label
    return `<article class="tb-view tb-question" data-textbook-view="question" data-textbook-question="${escapeAttr(question.address)}" id="addr-${escapeAttr(question.address)}" data-pdfdesk-address="${escapeAttr(question.address)}" data-solved="${question.solved}" hidden tabindex="-1" aria-labelledby="tb-qtitle-${escapeAttr(question.address)}">`
      + '<nav class="tb-crumbs" aria-label="面包屑">'
      + '<button type="button" data-textbook-home>章节习题</button><span aria-hidden="true">/</span>'
      + (sectionLabel === '' ? '' : `<button type="button" data-textbook-back-section="${escapeAttr(question.sectionId)}">${escapeHtml(sectionLabel)}</button><span aria-hidden="true">/</span>`)
      + `<span aria-current="page">第 ${escapeHtml(question.numberText)} 题</span></nav>`
      + '<header class="tb-qhead">'
      + `<p class="tb-qkicker">${escapeHtml(groupLabel)} · 第 ${escapeHtml(question.numberText)} 题</p>`
      + `<h1 class="tb-qtitle" id="tb-qtitle-${escapeAttr(question.address)}" data-textbook-qtitle tabindex="-1">${escapeHtml(heading)}</h1>`
      + metaHtml
      + '</header>'
      + '<section class="tb-statement" aria-label="题干"><div class="tb-section-label">题干<span aria-hidden="true">PROBLEM</span></div>'
      + `<div class="tb-prose tb-statement-prose">${question.statementHtml === '' ? '（题干为空）' : question.statementHtml}</div></section>`
      + `<section class="tb-answer" aria-label="解答" data-textbook-answer="${question.solved ? 'present' : 'pending'}"><div class="tb-section-label">解答<span aria-hidden="true">SOLUTION</span></div>${answerHtml}</section>`
      + '<footer class="tb-qfoot">'
      + '<div class="tb-actions">'
      + `<button type="button" class="tb-btn tb-btn-solid" data-textbook-solve>${question.solved ? '重新生成解答' : '生成解答'}</button>`
      + '<button type="button" class="tb-btn tb-ask" data-textbook-ask>问 AI 这道题</button>'
      + '<p class="tb-standalone-note" data-textbook-standalone-note hidden>请在「章节习题」标签中打开后，使用「生成解答」或「问 AI」。</p>'
      + '</div>'
      + '<nav class="tb-stepnav" aria-label="切换题目">'
      + `<button type="button" data-textbook-prev${prevDisabled}>← 上一题</button>`
      + `<button type="button" data-textbook-next${nextDisabled}>下一题 →</button>`
      + '</nav></footer>'
      + '</article>'
  }).join('')

  /* -------------------------------------------------------------- data -- */
  const data = {
    bookId: book,
    code,
    groups: groups.map(group => ({
      sectionId: group.sectionId,
      label: group.label,
      number: group.number,
      title: group.title,
      addresses: group.addresses,
      count: group.questions.length,
      solved: group.solvedCount,
    })),
    questions: questions.map(question => ({
      address: question.address,
      index: question.index,
      sectionId: question.sectionId,
      number: question.numberText,
      statement: question.statement,
      solved: question.solved,
    })),
  }
  const dataJson = JSON.stringify(data)
    .replace(/</gu, '\\u003c')
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029')

  const body = '<div class="tb-transition" data-textbook-transition hidden aria-hidden="true"></div>'
    + homeHtml + sectionHtml + questionHtml
    + `<script type="application/json" id="textbook-data">${dataJson}</script>`

  const title = safeTitle(opts.title, [bookTitle, chapterTitle, CHAPTER_EXERCISES_TITLE].filter(part => part !== '').join(' · ') || CHAPTER_EXERCISES_TITLE)
  const mathCss = body.includes('class="katex') ? await katexStylesheet(body, inlineFonts) : ''
  const articleAttributes = `data-textbook-root data-view="home" data-book="${escapeAttr(book)}" data-code="${escapeAttr(code)}"`
  const html = documentHtml(title, body, mathCss, {
    bridge: true,
    extraCss: CHAPTER_BANK_CSS,
    extraScript: CHAPTER_BANK_SCRIPT,
    articleClass: 'pdfdesk-bank pdfdesk-textbook',
    articleAttributes,
    bodyClass: 'pdfdesk-bank-body pdfdesk-textbook-body',
  })
  // documentHtml has no theme option (other pages never carry a theme); the
  // chapter page stamps its palette on <html> exactly like the note wrapper
  // stamps data-theme on the note document.
  return html.replace('<html lang="zh">', `<html lang="zh" data-theme="${theme}">`)
}
