/**
 * math-figure: deterministic math figures from a JSON spec.
 *
 * The model writes a spec (plane geometry or a commutative diagram); this
 * bundle validates it, draws plain SVG itself and — when Typst is available —
 * rasterizes that SVG so the figure can appear inline in the conversation. No
 * model-authored drawing code, no LaTeX round trip: the same spec always yields
 * the same picture.
 *
 * The package is independent of the PDF reader and its toolkit (DEC-0017): it
 * registers one tool, keeps its cache under `~/.dsh/math-figure/`, and works
 * with or without the reader installed.
 *
 * Visibility follows DEC-0020: `figure_render` only appears in a reader
 * conversation, i.e. a session the workbench opened on one chapter. The
 * workbench renames such a session `[<book> cNN] <mode>` (the same convention
 * `src/host/page-tool.js` parses), and that title is the only host-visible
 * marker: the math/general workflow toggle lives in the browser's localStorage
 * and never reaches the Host.
 *
 * @module dsh-math-figure
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { figuresRoot, findTypst, rasterize } from './src/rasterize.js'
import { runtimeState } from './src/runtime.js'
import { FigureSpecError, normalizeSpec } from './src/spec.js'
import {
  FALLBACK_FIGURE_TYPE,
  FIGURE_TYPE_LABELS,
  FIGURE_TYPE_UNION,
  FIGURE_TYPES,
  figureType,
} from './src/types.js'
import { ILLUSTRATION_EXTENSION, ILLUSTRATION_PREFIX, createIllustrationService } from './src/illustration-service.js'

/** Plugin name shown by the loader. */
export const name = 'math-figure'

/**
 * The drawing package is an add-on to the big workbench: it reuses the
 * `pdfdesk` service (library paths, Typst next to the reader) and only makes
 * sense once that package is installed. Declaring it as a hard dependency keeps
 * the figure tool out of profiles that do not have the workbench.
 */
export const inject = ['tools', 'pdfdesk']

/** Bumping this invalidates every cached figure. */
const RENDERER_VERSION = 'math-figure/3'

/**
 * Draw one normalized spec.
 * @param {object} spec - normalized spec.
 * @returns {{ width: number, height: number, svg: string }} the drawing.
 */
function draw(spec) {
  const entry = figureType(spec.type) ?? FALLBACK_FIGURE_TYPE
  return entry.draw(spec)
}

/**
 * Human label for one figure type.
 * @param {string} type - spec type.
 * @returns {string} Chinese label.
 */
function typeLabel(type) {
  return (figureType(type) ?? FALLBACK_FIGURE_TYPE).label
}

/**
 * Build the `figure_render` tool.
 * @param {object} ctx - plugin context.
 * @returns {object} tool definition.
 */
function createFigureTool(ctx) {
  const root = figuresRoot()
  const cacheDir = join(root, 'cache')

  /**
   * Render, cache and publish one figure.
   * @param {unknown} args - model arguments.
   * @returns {Promise<object>} the tool value.
   */
  async function execute(args) {
    const raw = args !== null && typeof args === 'object' ? args.spec : undefined
    let spec
    try {
      spec = normalizeSpec(raw)
    } catch (error) {
      if (error instanceof FigureSpecError) throw new Error(`规格不合法：${error.message}`)
      throw error
    }
    const caption = args !== null && typeof args === 'object' && typeof args.caption === 'string'
      ? args.caption.trim().slice(0, 120)
      : ''
    const drawing = draw(spec)
    // The optional toolkit (scripts/install.mjs) pins one verified Typst and
    // raises the raster density; without it any Typst on the machine serves at
    // the basic density. Never a gate: the figure is drawn either way.
    const toolkit = runtimeState()
    const typst = toolkit.installed ? toolkit.typst : findTypst()
    const quality = toolkit.installed ? 'high' : 'basic'
    const digest = createHash('sha1')
      .update(RENDERER_VERSION)
      .update(quality)
      .update(JSON.stringify({ spec, caption }))
      .digest('hex')
      .slice(0, 16)
    await mkdir(cacheDir, { recursive: true })
    const base = join(cacheDir, digest)
    const svgPath = `${base}.svg`
    const specPath = `${base}.json`
    const pngPath = `${base}.png`
    if (!existsSync(svgPath)) await writeFile(svgPath, drawing.svg, 'utf8')
    if (!existsSync(specPath)) await writeFile(specPath, `${JSON.stringify(spec, null, 2)}\n`, 'utf8')

    let image = null
    if (typst !== '') {
      if (!existsSync(pngPath)) {
        await rasterize({ svgPath, pngPath, width: drawing.width, height: drawing.height, typst, ppi: toolkit.ppi })
      }
      const store = ctx.get('attachments')
      if (store !== undefined && store !== null && typeof store.saveImage === 'function') {
        const data = await readFile(pngPath)
        image = await store.saveImage({
          data,
          mediaType: 'image/png',
          name: `figure-${digest}.png`,
        })
      }
    }
    return {
      type: spec.type,
      width: drawing.width,
      height: drawing.height,
      caption,
      quality,
      svg: svgPath,
      spec: specPath,
      ...(image === null ? {} : { image }),
    }
  }

  return {
    name: 'figure_render',
    description:
      `把 JSON 规格渲染成数学插图（${FIGURE_TYPE_LABELS}），返回图片给你贴进回答。规格写法见 math-figure skill；不要自己写 TikZ、SVG 或 Python 画图代码。图片无法准确表达时才用文字解释。`,
    parameters: {
      type: 'object',
      properties: {
        spec: {
          type: 'object',
          additionalProperties: true,
          description:
            `v1 规格对象：{ v: 1, type: ${FIGURE_TYPE_UNION}, width?, height?, ... }。` +
            '几何用 elements；交换图用 nodes/arrows；函数图象用 x + functions（y=f(x)）；' +
            '极坐标用 theta + functions（r=f(t)，变量 t 或 theta，默认 0–2π）；' +
            '参数曲线用 t + functions（每项给 x、y 两条关于 t 的表达式）。字段见 math-figure skill。',
        },
        caption: {
          type: 'string',
          maxLength: 120,
          description: '可选图注（例：图 1 · 圆的切线判定），只用于结果文字与缓存命名。',
        },
      },
      required: ['spec'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          type: { type: 'string' },
          width: { type: 'integer' },
          height: { type: 'integer' },
          caption: { type: 'string' },
          quality: { type: 'string' },
          svg: { type: 'string' },
          spec: { type: 'string' },
          image: { type: 'object', additionalProperties: true },
        },
        required: ['type', 'width', 'height', 'caption', 'quality', 'svg', 'spec'],
        additionalProperties: false,
      },
      render: (args, value) => {
        const title = value.caption === '' ? typeLabel(value.type) : `${typeLabel(value.type)} · ${value.caption}`
        const density = value.quality === 'high' ? '，高清' : ''
        const blocks = [{ type: 'text', text: `${title}（${value.width}×${value.height}${density}）` }]
        if (value.image !== undefined) {
          blocks.push({ type: 'image', attachment: value.image })
        } else {
          blocks.push({
            type: 'text',
            text: `当前环境没有 Typst，图不能内联显示；SVG 已保存：${value.svg}`,
          })
        }
        return blocks
      },
    },
    execute,
  }
}

/** A session title names its chapter: `[<book id> cNN] <mode>` (page-tool.js). */
const CHAPTER_TITLE = /^\[(.+?) (c\d{2,3})\]/u

/**
 * Decide whether `figure_render` belongs in one session.
 *
 * DEC-0020 wants it only in the math workflow, but that toggle lives in the
 * browser's localStorage: the Host only sees `context.agent.id`. The reader
 * does leave a host-visible trace though — it renames every workbench session
 * `[<book> cNN] <mode>` on its first turn — so "a session the workbench opened
 * on a chapter" is the closest honest signal. Everything else (this coding
 * conversation, plain chats) does not see the tool.
 *
 * A positive answer is remembered forever; a negative one is not cached, because
 * a brand-new chapter session is renamed during its first turn and a cached "no"
 * would hide the tool from it. `readTitle` is a live-preferred metadata read, so
 * re-asking is cheap. The predicate never throws: a rejected `when` fails the
 * whole model step (`TOOL_ACTIVATION_FAILED`).
 *
 * @param {object} ctx - plugin context.
 * @returns {(agent: { id?: string } | undefined) => Promise<boolean>} the predicate.
 */
function createVisibility(ctx) {
  const readerSessions = new Set()
  /**
   * @param {{ id?: string } | undefined} agent - the preparing agent.
   * @returns {Promise<boolean>} true for a chapter conversation.
   */
  return async function visible(agent) {
    const sessionId = agent !== null && agent !== undefined && typeof agent.id === 'string' ? agent.id : ''
    if (sessionId === '') return false
    if (readerSessions.has(sessionId)) return true
    try {
      const query = ctx.get('sessionQuery')
      if (query === undefined || query === null || typeof query.readTitle !== 'function') return false
      const snapshot = await query.readTitle(sessionId)
      const title = snapshot !== null && snapshot !== undefined && typeof snapshot.title === 'string' ? snapshot.title : ''
      if (!CHAPTER_TITLE.test(title)) return false
      readerSessions.add(sessionId)
      return true
    } catch {
      // No readable title means "not a reader conversation", not a broken step.
      return false
    }
  }
}

/**
 * Register the tool. Host-only bundle: nothing runs until a conversation calls
 * `figure_render`.
 * @param {object} ctx - plugin context.
 * @returns {void}
 */
export function apply(ctx) {
  const tools = ctx.tools ?? ctx.get('tools')
  if (tools !== undefined && tools !== null && typeof tools.register === 'function') {
    const tool = createFigureTool(ctx)
    const visible = createVisibility(ctx)
    ctx.effect(() => tools.register(tool, { when: async context => visible(context?.agent) }), 'math-figure: figure_render tool')
  }

  // The optional illustration workbench: note-page actions plus its own
  // self-contained page and JSON routes. Both are optional capabilities on the
  // host: an environment without the web carrier (tests, CLI-only installs)
  // keeps the figure tool above without failing to load.
  const desk = ctx.get('pdfdesk')
  if (desk !== undefined && desk !== null && typeof desk.registerNoteExtension === 'function') {
    ctx.effect(() => desk.registerNoteExtension(ILLUSTRATION_EXTENSION), 'math-figure: note actions')
  }
  let webServer
  try {
    webServer = ctx.get('webServer')
  } catch {
    webServer = undefined
  }
  if (webServer !== undefined && webServer !== null && typeof webServer.register === 'function') {
    const illustrations = createIllustrationService(ctx)
    ctx.effect(() => webServer.register({
      kind: 'prefix',
      path: ILLUSTRATION_PREFIX,
      handler: illustrations.handle,
    }), 'math-figure: illustration routes')
  }
}
