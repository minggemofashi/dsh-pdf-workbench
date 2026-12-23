/**
 * The chapter brief as a session-scoped system section.
 *
 *   node test/branch-brief.test.mjs
 *
 * The rule: a branch created from the shared prefix registers the brief on the
 * agent's own system-prompt registry (the composer stays empty), the preset
 * composition still runs first, an empty brief registers nothing, and a host
 * without the system-prompt service must not throw.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { BRANCH_TOOL_ALLOW, CHAPTER_TEXT_LIMIT, PDF_READER_PRESET, baseScanPrompt, branchSetup, chapterComposition, chapterSectionText, ensureBaseSession, ensureBranchSession, scanSectionText } from '../src/host/base-session.js'
import { formatChapterText, prepareChapterText, textLayerDamagedOf, textQualityOf } from '../src/host/chapter-text.js'
import { createChapterLocator } from '../src/host/page-tool.js'

let checks = 0
let failures = 0

/** One named assertion. */
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const brief = '本章 PDF：/库/分片/书/c06.pdf\n产物目录：/库/产物/书/c06/'
let lastSection = null
// Cordis exposes optional services through ctx.get; accessing ctx.systemPrompt
// directly throws when the scope does not expose it.
const ctx = () => ({
  get: name => (name === 'systemPrompt'
    ? {
      section: config => {
        lastSection = config
        return config
      },
    }
    : undefined),
})

// 1. A composition runs first, then the section is registered with the brief.
{
  const calls = []
  const setup = branchSetup({
    agentPreset: 'standard',
    setup: async () => { calls.push('preset') },
  }, brief)
  ok('a brief + composition returns a setup callback', typeof setup === 'function')
  lastSection = null
  await setup(ctx())
  ok('the preset composition runs before the section', calls.length === 1 && calls[0] === 'preset', calls)
  ok('the section is registered as pdfdesk:chapter-brief', lastSection !== null && lastSection.name === 'pdfdesk:chapter-brief', lastSection)
  ok('the section order is stable', lastSection.order === 500, lastSection.order)
  ok('the section text is the brief', lastSection.text() === brief, lastSection.text())
  ok('the section has a retirement notice', typeof lastSection.retirement === 'string' && lastSection.retirement.length > 0, lastSection.retirement)
  ok('the section text is literal (no prompt interpolation)', lastSection.interpolate === false, lastSection.interpolate)
}

// 2. No composition still registers the section.
{
  lastSection = null
  await branchSetup(null, brief)(ctx())
  ok('without a preset the section is still registered', lastSection !== null && lastSection.name === 'pdfdesk:chapter-brief', lastSection)
}

// 3. An empty brief registers nothing but still runs the composition.
{
  const calls = []
  lastSection = null
  await branchSetup({ agentPreset: 'standard', setup: async () => { calls.push('preset') } }, '   ')(ctx())
  ok('an empty brief registers no section', lastSection === null && calls.length === 1, { calls, lastSection })
}

// 4. A host without systemPrompt must not throw.
{
  const setup = branchSetup({ agentPreset: 'standard', setup: async () => undefined }, brief)
  let threw = false
  try {
    await setup({ get: () => undefined })
  } catch {
    threw = true
  }
  ok('a missing systemPrompt service is skipped', threw === false)
}

// 4b. A context whose get() throws must not break the branch either.
{
  const setup = branchSetup(null, brief)
  let threw = false
  try {
    await setup({ get: () => { throw new Error('service unavailable') } })
  } catch {
    threw = true
  }
  ok('a throwing service lookup is contained', threw === false)
}

// 4c. The outcome reports whether the section really landed.
{
  const applied = {}
  await branchSetup(null, brief, applied)(ctx())
  const skipped = {}
  await branchSetup(null, brief, skipped)({ get: () => undefined })
  ok('outcome.applied is true when the section is registered', applied.applied === true, applied)
  ok('outcome.applied is false when the service is missing', skipped.applied === false, skipped)
}

// 5. Trimming: surrounding whitespace does not reach the model.
{
  lastSection = null
  await branchSetup(null, `  ${brief}  `)(ctx())
  ok('the brief is trimmed', lastSection !== null && lastSection.text() === brief, lastSection && lastSection.text())
}

// 6. The section text carries the brief and the whole chapter, with a cap.
{
  const text = chapterSectionText('本章规则', '第一章正文')
  ok('section text starts with the brief', text.startsWith('本章规则'), text.slice(0, 40))
  ok('section text includes the chapter text', text.includes('第一章正文'))
  const long = 'x'.repeat(CHAPTER_TEXT_LIMIT + 10)
  const clipped = chapterSectionText('', long)
  ok('chapter text is capped', clipped.length < CHAPTER_TEXT_LIMIT + 200, clipped.length)
  ok('the truncation is explained', clipped.includes('已截断'), clipped.slice(-80))
  ok('empty input produces no section', chapterSectionText('   ', '   ') === '')
}

// 6b. The text-quality gate: garbage OCR layers must not become a prefix.
{
  const good = formatChapterText([{ page: 1, text: '这是正常的教材正文，足够长的中文段落，可以有公式 $x^2$ 和说明。' }])
  ok('normal text is usable', textQualityOf(good, 1) === 'ok', textQualityOf(good, 1))
  const broken = formatChapterText([{ page: 1, text: `${'\uF013'.repeat(60)}abc` }])
  ok('private-use glyphs mark a broken font encoding', textQualityOf(broken, 1) === 'low', textQualityOf(broken, 1))
  const corruptNative = formatChapterText([{ page: 1, text: '1ÔÙ\nVÇ4•½n\x0f\x1bïÄ3VÇØ¥Ók\x1b/ , ÙSN²~´†‘ÅCþS\x0f\x1bÜ©\nÚk\'\x1bÂñ5Ÿ, •)fŒê½Æ.' }])
  ok('control-character mojibake marks a damaged native text layer, not a usable chapter',
    textQualityOf(corruptNative, 1) === 'low' && textLayerDamagedOf(corruptNative) === true
    && textLayerDamagedOf(good) === false, { quality: textQualityOf(corruptNative, 1), damaged: textLayerDamagedOf(corruptNative) })
  ok('a scan marker page is low quality without being reported as damaged native text',
    textLayerDamagedOf(formatChapterText([{ page: 1, text: '' }])) === false)
  const scanned = formatChapterText([{ page: 1, text: '' }, { page: 2, text: '' }])
  ok('mostly empty pages mark a scan', textQualityOf(scanned, 2) === 'low', textQualityOf(scanned, 2))
  const sparse = formatChapterText([{ page: 1, text: '短' }])
  ok('almost empty text is not usable', textQualityOf(sparse, 1) === 'low', textQualityOf(sparse, 1))
}

// 6c. A scanned chapter keeps its page count and gets a page-reading prompt.
{
  const prompt = baseScanPrompt({
    pdfPath: '/库/分片/书/书_c01_章_p001-028.pdf',
    bookTitle: '书',
    chapterTitle: '第一章',
    pageCount: 28,
  })
  ok('the scan prompt names the page count', prompt.includes('28 页'), prompt.slice(0, 100))
  ok('the scan prompt asks for pdf_page', prompt.includes('pdf_page'))
  ok('the scan prompt carries the PDF path', prompt.includes('/库/分片/书/书_c01_章_p001-028.pdf'))
  ok('the scan prompt forbids passing path to pdf_page', prompt.includes('不要传 path 参数'), prompt.slice(0, 260))
  ok('the scan prompt reads the whole chapter in batches of eight',
    prompt.includes('每批最多 8 页') && prompt.includes('约 4 批看完') && !prompt.includes('最多 16 页'),
    prompt.slice(0, 200))
  ok('a long chapter is read to the end too, with the batch count spelled out',
    baseScanPrompt({ pageCount: 135 }).includes('约 17 批看完')
      && !baseScanPrompt({ pageCount: 135 }).includes('最多看前 40 页'),
    baseScanPrompt({ pageCount: 135 }).slice(0, 120))
  ok('the scan prompt caps the map length', prompt.includes('≤800 字'))
  ok('the scan prompt asks for a quick pass, not close reading',
    prompt.includes('通读') && prompt.includes('章节地图') && prompt.includes('不要逐页精读'),
  prompt.slice(0, 160))
  ok('the scan prompt returns the map as the final message, not READY',
    prompt.includes('作为最后一条回复') && prompt.includes('不要回复 READY'),
  prompt.slice(-160))
  const mapSection = scanSectionText('本章规则', '## 8.1 p1-8')
  ok('a scan section puts the map after the rules',
    mapSection.startsWith('本章规则') && mapSection.includes('章节地图') && mapSection.includes('## 8.1 p1-8'),
    mapSection)
  ok('an empty map and empty rules produce no section', scanSectionText('   ', '   ') === '')
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-scan-'))
  try {
    const run = async () => JSON.stringify({
      pages: [{ page: 1, text: '' }, { page: 2, text: '' }],
      chars: 0,
      pageCount: 2,
    })
    const kept = await prepareChapterText({
      script: 'pdf_text.py',
      source: 'x.pdf',
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      run,
      allowEmpty: true,
    })
    ok('a zero-text scan keeps its page count', kept.quality === 'low' && kept.pageCount === 2, kept)
    const text = await readFile(kept.path, 'utf8')
    ok('the scan text file uses the page markers', text.includes('（本页无文本，可能是扫描页）'), text.slice(0, 80))
    let noText = false
    try {
      await prepareChapterText({
        script: 'pdf_text.py',
        source: 'x.pdf',
        libraryDir: dir,
        book: 'book',
        code: 'c01',
        run,
        refresh: true,
      })
    } catch (error) {
      noText = error !== null && error !== undefined && error.code === 'no-text'
    }
    ok('without allowEmpty a text-only caller still gets no-text', noText)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 7. A section branch is fresh: no seed, no base log read, section registered.
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-section-'))
  try {
    const created = []
    let baseRead = false
    lastSection = null
    const agents = {
      get: () => undefined,
      create: async options => {
        created.push(options)
        await options.setup({
          get: name => (name === 'systemPrompt'
            ? { section: config => { lastSection = config; return config } }
            : undefined),
        })
        return { agent: {} }
      },
    }
    const manifest = {
      format: 3,
      base: { id: 'session-base', atSeq: 25 },
      pdf: { size: 1, mtimeMs: 1 },
      branches: {},
    }
    const result = await ensureBranchSession({
      agents,
      sessionQuery: { readSession: async () => { baseRead = true; return { events: [] } } },
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      cwd: dir,
      manifest,
      mode: 'guide',
      brief: '本章规则',
      section: true,
      chapterText: '第一章正文',
      agentOptions: { provider: 'provider', model: 'model' },
      newId: () => 'session-new',
    })
    ok('a section branch creates one fresh agent', created.length === 1)
    ok('a section branch has no seed', created[0].seed === undefined && created[0].inheritedEventCount === undefined, created[0])
    ok('a section branch carries the model selection', created[0].agentOptions !== undefined
      && created[0].agentOptions.provider === 'provider' && created[0].agentOptions.model === 'model',
    created[0].agentOptions)
    ok('a section branch is not marked seeded', created[0].meta.isSeeded === false, created[0].meta)
    ok('a section branch does not read the base log', baseRead === false)
    ok('a section branch reports the section landed', result.created === true && result.briefApplied === true, result)
    ok('a section branch records its mode', result.manifest.branches.guide === 'session-new', result.manifest)
    ok('a section branch marks its carrier', result.manifest.sections.guide === true, result.manifest)
    const map = JSON.parse(await readFile(join(dir, '.pdfdesk', 'cache', 'book', 'c01', 'sessions.json'), 'utf8'))
    ok('a section branch writes the chapter map', map.branches.guide === 'session-new' && map.sections.guide === true, map)
    ok('the registered section has both parts', lastSection !== null
      && lastSection.text().includes('本章规则') && lastSection.text().includes('第一章正文'),
    lastSection === null ? null : lastSection.text())
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 7d. A scan branch is a fresh session carrying the quick-browse map, not the seed.
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-scan-branch-'))
  try {
    const created = []
    let baseRead = false
    let lastSection = null
    const agents = {
      create: async options => {
        created.push(options)
        await options.setup({
          get: name => (name === 'systemPrompt'
            ? { section: config => { lastSection = config; return config } }
            : undefined),
        })
        return { agent: {} }
      },
    }
    const result = await ensureBranchSession({
      agents,
      sessionQuery: { readSession: async () => { baseRead = true; return { events: [] } } },
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      cwd: dir,
      manifest: { format: 3, base: { id: 'session-base', atSeq: 25 }, pdf: { size: 1, mtimeMs: 1 }, branches: {} },
      mode: 'guide',
      brief: '本章规则',
      scan: true,
      scanMap: '## 8.1 p1-8\n关键定理 24',
      agentOptions: { provider: 'provider', model: 'model' },
      newId: () => 'session-scan',
    })
    ok('a scan branch creates a fresh session', created.length === 1 && created[0].seed === undefined, created.length)
    ok('a scan branch has no inherited READY turn', created[0].meta.isSeeded === false, created[0].meta)
    ok('a scan branch does not read the base log', baseRead === false)
    ok('a scan branch carries the map in its section', lastSection !== null
      && lastSection.text().includes('本章规则') && lastSection.text().includes('关键定理 24'),
    lastSection === null ? null : lastSection.text())
    ok('a scan branch marks its section carrier', result.manifest.sections.guide === true, result.manifest)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 7e. A branch the archive set hides is rebuilt instead of reopened.
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-archived-branch-'))
  try {
    const created = []
    const archivedCalls = []
    const agents = {
      create: async options => {
        created.push(options)
        await options.setup({ get: () => undefined })
        return { agent: {} }
      },
    }
    const result = await ensureBranchSession({
      agents,
      sessionQuery: { readSession: async () => ({ events: [] }) },
      workspace: {
        archivedSessionIds: ['session-old'],
        archiveSession: async id => { archivedCalls.push(id) },
      },
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      cwd: dir,
      manifest: {
        format: 3,
        base: { id: 'session-base', atSeq: 25 },
        pdf: { size: 1, mtimeMs: 1 },
        branches: { guide: 'session-old' },
        sections: { guide: true },
        scan: true,
        scanText: '## 8.1 p1-8\n关键定理 24',
      },
      mode: 'guide',
      brief: '本章规则',
      scan: true,
      scanMap: '## 8.1 p1-8\n关键定理 24',
      agentOptions: { provider: 'provider', model: 'model' },
      newId: () => 'session-fresh',
    })
    ok('an archived branch is replaced, not reopened',
      created.length === 1 && result.sessionId === 'session-fresh', result.sessionId)
    ok('the replacement branch lands in the manifest',
      result.manifest.branches.guide === 'session-fresh', result.manifest.branches)
    ok('the old branch id is archived again (harmlessly)',
      archivedCalls.includes('session-old'), archivedCalls)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 7g. 另起 asks for a new conversation: `fresh` must not reopen the healthy
// branch (reopening renames it and drags its whole history along).
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-fresh-branch-'))
  try {
    const created = []
    const agents = {
      get: () => undefined,
      create: async options => {
        created.push(options)
        await options.setup({
          get: name => (name === 'systemPrompt' ? { section: () => undefined } : undefined),
        })
        return { agent: {} }
      },
    }
    const manifest = {
      format: 3,
      base: { id: 'session-base', atSeq: 25 },
      pdf: { size: 1, mtimeMs: 1 },
      branches: { guide: 'session-old' },
      sections: { guide: true },
      scan: true,
      scanText: '## 8.1 p1-8\n关键定理 24',
    }
    const reused = await ensureBranchSession({
      agents,
      sessionQuery: { readSession: async () => ({ events: [] }) },
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      cwd: dir,
      manifest,
      mode: 'guide',
      brief: '本章规则',
      scan: true,
      scanMap: '## 8.1 p1-8\n关键定理 24',
      agentOptions: { provider: 'provider', model: 'model' },
      newId: () => 'session-second',
    })
    ok('without fresh a healthy branch is still reused (no new agent)',
      reused.created === false && reused.sessionId === 'session-old' && created.length === 0, reused)
    const fresh = await ensureBranchSession({
      agents,
      sessionQuery: { readSession: async () => ({ events: [] }) },
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      cwd: dir,
      manifest: reused.manifest,
      mode: 'guide',
      brief: '本章规则',
      scan: true,
      scanMap: '## 8.1 p1-8\n关键定理 24',
      fresh: true,
      agentOptions: { provider: 'provider', model: 'model' },
      newId: () => 'session-second',
    })
    ok('fresh creates a new session instead of reopening the old one',
      fresh.created === true && fresh.sessionId === 'session-second' && created.length === 1, fresh)
    ok('the chapter mapping moves to the new session',
      fresh.manifest.branches.guide === 'session-second' && fresh.manifest.sections.guide === true, fresh.manifest)
    ok('the fresh branch registers the brief on its own agent', fresh.briefApplied === true, fresh)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 7f. A section that missed at setup time is retried on the live agent.
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-brief-retry-'))
  try {
    const sections = []
    const live = {
      ctx: {
        get: name => (name === 'systemPrompt'
          ? { section: config => { sections.push(config) } }
          : undefined),
      },
    }
    const agents = {
      // The setup runs while the preset is still settling: no systemPrompt yet.
      create: async options => {
        await options.setup({ get: () => undefined })
        return { agent: {} }
      },
      get: () => live,
    }
    const result = await ensureBranchSession({
      agents,
      sessionQuery: { readSession: async () => ({ events: [] }) },
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      cwd: dir,
      manifest: { format: 3, base: { id: 'session-base', atSeq: 25 }, pdf: { size: 1, mtimeMs: 1 }, branches: {} },
      mode: 'guide',
      brief: '本章规则',
      scan: true,
      scanMap: '## 8.1 p1-8\n关键定理 24',
      agentOptions: { provider: 'provider', model: 'model' },
      newId: () => 'session-retry',
    })
    ok('a section that missed during setup is retried on the live agent',
      result.briefApplied === true && result.briefReason === '', result)
    ok('the retry registers the chapter section',
      sections.length === 1 && sections[0].name === 'pdfdesk:chapter-brief', sections.map(entry => entry.name))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 7a. A fresh section branch without a model is refused, not created broken.
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-no-model-'))
  try {
    let code = ''
    try {
      await ensureBranchSession({
        agents: { create: async () => { throw new Error('must not create') } },
        sessionQuery: { readSession: async () => ({ events: [] }) },
        libraryDir: dir,
        book: 'book',
        code: 'c01',
        cwd: dir,
        manifest: { format: 3, base: { id: 'session-base', atSeq: 25 }, pdf: { size: 1, mtimeMs: 1 }, branches: {} },
        mode: 'guide',
        brief: '规则',
        section: true,
        chapterText: '正文',
        newId: () => 'session-new',
      })
    } catch (error) {
      code = error !== null && error !== undefined ? error.code : ''
    }
    ok('a section branch without a model is refused', code === 'no-model', code)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 7b. A branch that already died with `no provider/model` is archived and replaced.
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-broken-branch-'))
  try {
    const created = []
    const archived = []
    const agents = {
      create: async options => {
        created.push(options)
        await options.setup({
          get: name => (name === 'systemPrompt' ? { section: () => undefined } : undefined),
        })
        return { agent: {} }
      },
    }
    const result = await ensureBranchSession({
      agents,
      sessionQuery: {
        readSession: async id => ({
          events: id === 'session-old'
            ? [{ type: 'turn/end', seq: 6, data: { reason: { kind: 'error', error: { message: 'agent "session-old" has no provider/model: set AgentOptions' } } } }]
            : [],
        }),
      },
      workspace: { archiveSession: async id => { archived.push(id) } },
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      cwd: dir,
      manifest: {
        format: 3,
        base: { id: 'session-base', atSeq: 25 },
        pdf: { size: 1, mtimeMs: 1 },
        branches: { guide: 'session-old' },
        sections: { guide: true },
      },
      mode: 'guide',
      brief: '规则',
      section: true,
      chapterText: '正文',
      agentOptions: { provider: 'provider', model: 'model' },
      newId: () => 'session-new',
    })
    ok('a branch that died without a model is archived', archived.includes('session-old'), archived)
    ok('a broken branch is replaced by a fresh one', result.created === true && result.sessionId === 'session-new', result)
    ok('the replacement branch records the model', created.length === 1
      && created[0].agentOptions.provider === 'provider', created.length === 0 ? null : created[0].agentOptions)
    ok('the chapter map points at the replacement', result.manifest.branches.guide === 'session-new', result.manifest)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 8. A scan base session binds the chapter while it reads pages, then unbinds.
{
  const dir = await mkdtemp(join(tmpdir(), 'pdfdesk-scan-base-'))
  try {
    const prompts = []
    const pendingCalls = []
    let disposed = false
    const agents = {
      create: async () => ({
        agent: {
          session: { id: 'session-base' },
          followup: message => { prompts.push(message) },
          whenIdle: async () => undefined,
        },
        dispose: async () => { disposed = true },
      }),
      turnBoundaryOf: () => ({
        openTurnStartSeq: null,
        lastStepStartSeq: 6,
        lastStepBoundary: { kind: 'end', seq: 7 },
        lastTurn: 1,
      }),
    }
    const sessionQuery = {
      readSession: async () => ({
        events: [
          { type: 'turn/end', seq: 7, data: { reason: { kind: 'completed' } } },
          { type: 'assistant/message', seq: 6, data: { message: { content: [{ type: 'text', text: '## 章节地图\n8.1 p1-8：关键定理 24' }] } } },
          { type: 'tool/result', seq: 5, data: {} },
        ],
      }),
    }
    const pending = {
      put: async (id, entry) => { pendingCalls.push(['put', id, entry]) },
      remove: async id => { pendingCalls.push(['remove', id]) },
    }
    const result = await ensureBaseSession({
      agents,
      sessionQuery,
      libraryDir: dir,
      book: 'book',
      code: 'c01',
      cwd: dir,
      pdf: { size: 10, mtimeMs: 20 },
      scan: true,
      pdfPath: '/库/分片/book_c01_p001-028.pdf',
      pageCount: 28,
      pending,
      bookTitle: '书',
      chapterTitle: '第一章',
      agentOptions: { provider: 'provider', model: 'model' },
      createMessage: text => ({ role: 'user', content: [{ type: 'text', text }] }),
      newId: () => 'session-base',
      atSeqOf: () => 7,
    })
    ok('a scan base reads pages instead of a text file', prompts.length === 1
      && prompts[0].content[0].text.includes('pdf_page')
      && prompts[0].content[0].text.includes('28 页'),
    prompts.length === 0 ? null : prompts[0].content[0].text.slice(0, 120))
    ok('a scan base binds the chapter for the turn', pendingCalls[0] !== undefined
      && pendingCalls[0][0] === 'put' && pendingCalls[0][1] === 'session-base'
      && pendingCalls[0][2].bookId === 'book' && pendingCalls[0][2].code === 'c01',
    pendingCalls[0])
    ok('a scan base unbinds the chapter after the turn', pendingCalls.some(call => call[0] === 'remove' && call[1] === 'session-base'), pendingCalls)
    ok('a scan base records the turn boundary', result.manifest.base.id === 'session-base' && result.manifest.base.atSeq === 7, result.manifest)
    ok('a scan base returns the chapter map', result.mapText.includes('章节地图') && result.manifest.scan === true
      && result.manifest.scanText === result.mapText, result.mapText)
    ok('a scan base disposes its agent', disposed === true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// 8b. The temporary pending record is what makes `pdf_page` visible to a base.
{
  const locator = createChapterLocator({
    libraries: { active: async () => ({ id: 'library', libraryDir: 'library' }) },
    pending: { get: async id => (id === 'session-base' ? { bookId: 'book', code: 'c01' } : null) },
    titleOf: async () => '',
  })
  const chapter = await locator.chapterCached('session-base')
  ok('a pending record binds the base to its chapter', chapter !== null && chapter.book === 'book' && chapter.code === 'c01', chapter)
  const unrelated = await locator.chapterCached('session-other')
  ok('a session without a pending/title has no chapter', unrelated === null, unrelated)

  // The note-task path: agent/created asks before the pending record exists and
  // leaves a 60 s negative answer. Writing the binding must invalidate it so the
  // very next tool-visibility refresh exposes pdf_text to step 1 (the missing
  // tools made a real fill-empty task call cua_run_code 96 times).
  let bound = null
  const late = createChapterLocator({
    libraries: { active: async () => ({ id: 'library', libraryDir: 'library' }) },
    pending: { get: async id => (id === 'session-late' ? bound : null) },
    titleOf: async () => '',
  })
  const beforeBinding = await late.chapterCached('session-late')
  bound = { bookId: 'book', code: 'c01' }
  const stillCached = await late.chapterCached('session-late')
  ok('a negative chapter lookup stays cached until it is explicitly forgotten',
    beforeBinding === null && stillCached === null, stillCached)
  late.forgetChapter('session-late')
  const afterBinding = await late.chapterCached('session-late')
  ok('forgetting the negative chapter cache exposes the pending chapter immediately',
    afterBinding !== null && afterBinding.book === 'book' && afterBinding.code === 'c01', afterBinding)
}

// 9. A chapter branch trims the deployment's tool catalog to the chapter tools.
{
  // The log of a 导读 branch carried 40 tools / 38 KB of schemas (T-20261206-41):
  // pwsh, workflow, subagent*, schedule_*, plugin_manager, goals, jobs, web.
  const restrictions = []
  const sections = []
  const agentCtx = {
    get: name => name === 'tools'
      ? { restrict: filter => { restrictions.push(filter) } }
      : name === 'systemPrompt'
        ? { section: section => { sections.push(section) } }
        : undefined,
  }
  const outcome = {}
  const setup = branchSetup({ agentPreset: 'standard', setup: async () => {} }, '本章规则', outcome)
  await setup(agentCtx)
  ok('a branch restricts the tool catalog once when the allow mask is accepted', restrictions.length === 1, restrictions)
  ok('the restriction carries the exported allow list', restrictions[0]?.allow === BRANCH_TOOL_ALLOW, restrictions[0])
  const allow = Array.isArray(restrictions[0]?.allow) ? restrictions[0].allow : []
  ok('the allow list keeps the chapter tools',
    ['pdf_page', 'pdf_text', 'pdf_find', 'article_pdf', 'concept_mark'].every(name => allow.includes(name)), allow)
  ok('the allow list keeps the figure renderer and the file tools',
    ['figure_render', 'read', 'read_image', 'write', 'edit'].every(name => allow.includes(name)), allow)
  ok('the allow list carries the structured card workbench',
    allow.includes('note_cards_put'), allow)
  ok('the allow list drops the deployment tools',
    !allow.some(name => ['pwsh', 'workflow', 'subagent', 'subagent_fork', 'schedule_create', 'plugin_manager', 'music_control', 'web_search', 'skill', 'cordis_inspect'].includes(name)),
    allow)
  ok('the branch still lands its brief section', outcome.applied === true && sections.length === 1, outcome)
  // A host without a preset (SDK / headless) keeps its global catalog.
  const bare = []
  const bareCtx = { get: name => name === 'tools' ? { restrict: filter => { bare.push(filter) } } : undefined }
  await branchSetup(null, '本章规则', {})(bareCtx)
  ok('a preset-free branch does not restrict tools', bare.length === 0, bare)
  const fallback = []
  const fallbackCtx = {
    get: name => name === 'tools'
      ? {
        restrict: filter => {
          if (filter.allow !== undefined) throw new Error('one optional allow name is not inherited')
          fallback.push(filter)
        },
      }
      : undefined,
  }
  await branchSetup({ agentPreset: 'standard', setup: async () => {} }, '本章规则', {})(fallbackCtx)
  ok('when the allow mask is rejected, a deny fallback still removes the code tool',
    fallback.length === 1 && Array.isArray(fallback[0].deny)
    && fallback[0].deny.includes('cua_run_code'), fallback)

  // The section is the only thing that keeps the composer empty, so a branch
  // that cannot register it must say why (the route logs it).
  const noPrompt = {}
  await branchSetup({ agentPreset: 'standard', setup: async () => {} }, '本章规则', noPrompt)({ get: () => undefined })
  ok('a missing prompt service is reported, not swallowed',
    noPrompt.applied === false && noPrompt.reason === 'no-prompt-service', noPrompt)

  const threw = {}
  const throwingCtx = {
    get: name => name === 'systemPrompt'
      ? { section: () => { throw new Error('no room') } }
      : undefined,
  }
  await branchSetup({ agentPreset: 'standard', setup: async () => {} }, '本章规则', threw)(throwingCtx)
  ok('a failed section registration reports the error',
    threw.applied === false && typeof threw.reason === 'string' && threw.reason.startsWith('section-threw:'), threw)
}

// 10. Chapter sessions mount the plugin's own preset, falling back to the default.
{
  const mounts = []
  const registry = resolve => ({ resolve, mount: async (ctx, id) => { mounts.push(id) } })

  const withPreset = registry(async id => {
    if (id === PDF_READER_PRESET) return { id: PDF_READER_PRESET }
    if (id === undefined) return { id: 'standard' }
    throw new Error('unknown preset')
  })
  const composition = await chapterComposition(withPreset)
  ok('the plugin preset wins when the deployment registers it', composition?.agentPreset === PDF_READER_PRESET, composition)
  await composition.setup({})
  ok('the composition mounts that preset', mounts[0] === PDF_READER_PRESET, mounts)

  const withoutPreset = registry(async id => {
    if (id === undefined) return { id: 'standard' }
    throw new Error('unknown preset')
  })
  const fallback = await chapterComposition(withoutPreset)
  ok('an unregistered plugin preset falls back to the default', fallback?.agentPreset === 'standard', fallback)
  ok('the fallback still mounts through the registry', typeof fallback.setup === 'function', fallback)

  ok('a missing preset registry yields no composition', await chapterComposition(undefined) === null)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`${failures} failing`)
  process.exit(1)
}
