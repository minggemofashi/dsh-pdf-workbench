/**
 * S0 route freeze: the seventeen `/pdfdesk/*` endpoints owned by
 * `src/host/routes/notes.js`, exercised through the real `createHandler`
 * boundary.
 *
 *   node test/routes-notes.test.mjs
 *
 * `routes/notes.js` is being split into smaller modules; this file is the
 * freeze every slice must keep passing. It only says what the routes answer
 * today: one handler per endpoint, the method guard that lives inside the
 * handler, the missing-parameter statuses, and the three reads an empty library
 * can already answer. No store contents are asserted — a moved handler must not
 * change a single one of these answers.
 *
 * The handler is built here on purpose: `createRouteTable` refuses a duplicate
 * path, so "construction did not throw" is the one check that proves no two
 * routes registered the same path. The architecture snapshot de-duplicates the
 * path list and cannot see a duplicate, which is why this test exists.
 *
 * Plain Node, a temp library, no network, nothing written to the repository.
 * Exit: 0 = every check passes, 1 = at least one failed.
 *
 * @module dsh-pdf-workbench/test/routes-notes
 */
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { writeChapterSessions } from '../src/host/chapter-sessions.js'
import { chapterTextPath } from '../src/host/chapter-text.js'
import { resolveConfig } from '../src/host/config.js'
import { createHandler } from '../src/host/routes.js'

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

/** Two JSON values are equal. */
function same(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), { actual, expected })
}

/* --------------------------------------------------------------- harness -- */

/**
 * A request `isLoopback`/`isSameOrigin`/`readJson` accept.
 * @param {string} method - HTTP method.
 * @param {string} url - request target.
 * @param {object} [body] - JSON body for a mutation.
 * @returns {object} the fake inbound message.
 */
function fakeRequest(method, url, body) {
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body), 'utf8')
  const listeners = {}
  const request = {
    method,
    url,
    headers: {
      host: '127.0.0.1:53276',
      origin: 'http://127.0.0.1:53276',
      'content-type': 'application/json',
    },
    socket: { remoteAddress: '127.0.0.1' },
    on(event, listener) {
      (listeners[event] ??= []).push(listener)
      // `readJson` registers `data` first and resolves on `end`; replay the
      // buffered body once the final listener is attached.
      if (event === 'end' && payload !== null) {
        queueMicrotask(() => {
          for (const dataListener of listeners.data ?? []) dataListener(payload)
          for (const endListener of listeners.end ?? []) endListener()
        })
      }
      return request
    },
    destroy() {},
  }
  return request
}

/**
 * A response `sendJson`/`fail`/`sendNoteHtml` can write to.
 * @returns {object} the fake outbound message.
 */
function fakeResponse() {
  const response = {
    status: 0,
    body: '',
    headers: {},
    writableEnded: false,
    destroyed: false,
    writeHead(status, headers) {
      response.status = status
      response.headers = headers ?? {}
    },
    end(chunk) {
      response.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : typeof chunk === 'string' ? chunk : ''
      response.writableEnded = true
    },
  }
  return response
}

/* --------------------------------------------------------------- checks -- */

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-routes-'))
try {
  const config = resolveConfig({ libraryDir: work, dataDir: join(work, 'data') })
  // One split book so the notebook actions can resolve a real chapter; the
  // catalog only reads file names, so a placeholder PDF is enough.
  await mkdir(join(config.fragmentDir, 'book1'), { recursive: true })
  await writeFile(join(config.fragmentDir, 'book1', 'book1_c01_p1-2.pdf'), Buffer.from('%PDF-1.4 routes-notes', 'utf8'))
  const library = {
    id: 'test',
    name: '',
    mode: 'math',
    libraryDir: work,
    fragmentDir: config.fragmentDir,
    artifactDir: config.artifactDir,
    coverDir: config.coverDir,
    indexPath: config.indexPath,
  }

  /** Guide branches the reset action archived. */
  const archivedBranches = []
  /** The one short session `/pdfdesk/intent` created, for the fake log to answer. */
  let intentSessionId = ''
  /** Every `agents.create` call, so a passthrough test can prove no branch opened. */
  let sessionCreates = 0
  /** The handler under test, or null when construction failed. */
  let handler = null
  /** Why construction failed, for the assertion above it. */
  let buildError = null
  try {
    handler = createHandler(config, {
      libraries: {
        active: async () => library,
        list: async () => ({ items: [] }),
      },
      sessionServices: () => ({
        workspace: {
          archiveSession: async sessionId => { archivedBranches.push(sessionId) },
        },
        // The N7e body passthrough reaches `startNoteTask`, whose preflight
        // needs the session services the route checks for. No agent ever starts
        // in these checks: the requests stop at a scope/section refusal.
        // `/pdfdesk/intent` is the one route that starts a short turn here, and
        // it reads its one-line answer back from the fake log below.
        agents: {
          get: () => null,
          async create(createOptions) {
            sessionCreates += 1
            intentSessionId = createOptions.sessionId
            return {
              agent: { followup() {}, whenIdle: async () => {}, cancel() {} },
              async dispose() {},
            }
          },
        },
        query: {
          readSession: async sessionId => ({
            sessionId,
            events: sessionId !== '' && sessionId === intentSessionId
              ? [{
                type: 'assistant/message',
                seq: 1,
                time: 1,
                data: { message: { content: [{ type: 'text', text: '{"kind":"exercise"}' }] } },
              }]
              : [],
          }),
        },
        agentOptions: () => ({ provider: 'fake', model: 'fake-model' }),
      }),
    })
  } catch (error) {
    buildError = error
  }

  /**
   * One end-to-end request against the built handler.
   * @param {string} method - HTTP method.
   * @param {string} path - request target.
   * @param {object} [body] - JSON body for a mutation.
   * @returns {Promise<{ status: number, body: string, json: object | null }>} the answer.
   */
  async function call(method, path, body) {
    const response = fakeResponse()
    await handler(fakeRequest(method, path, body), response)
    let json = null
    try {
      json = JSON.parse(response.body)
    } catch {
      json = null
    }
    return { status: response.status, body: response.body, json }
  }

  // Proves the route table accepted every module exactly once: `createRouteTable`
  // throws on a repeated path, and the snapshot cannot (it stores a Set of paths).
  ok('creating the handler does not throw (no duplicate route path)',
    buildError === null && typeof handler === 'function',
    buildError === null ? undefined : String(buildError && buildError.message ? buildError.message : buildError))

  if (buildError === null) {
    // A request the router answers only after the whole table was built: if any
    // route threw while registering, nothing would answer here.
    const probe = await call('GET', '/pdfdesk/does-not-exist')
    ok('the built handler answers a request', probe.status === 404,
      { status: probe.status, body: probe.body.slice(0, 200) })

    // ------------------------------------------------ the method guards --
    // Every endpoint keeps its guard inside the handler; a split must not turn
    // one of these into a fall-through to another route.
    const wrongMethods = [
      ['POST', '/pdfdesk/questions'],
      ['POST', '/pdfdesk/book-ids'],
      ['GET', '/pdfdesk/book-ids/repair'],
      ['POST', '/pdfdesk/journal'],
      ['POST', '/pdfdesk/bookmarks'],
      ['PATCH', '/pdfdesk/blanks'],
      ['POST', '/pdfdesk/concepts'],
      ['POST', '/pdfdesk/concepts/session'],
      ['GET', '/pdfdesk/concepts/mark'],
      ['POST', '/pdfdesk/year-stats'],
      ['GET', '/pdfdesk/book-rename'],
      ['PUT', '/pdfdesk/notebook'],
      ['PUT', '/pdfdesk/note-task'],
      ['GET', '/pdfdesk/note-preview'],
      ['POST', '/pdfdesk/note-html'],
      ['GET', '/pdfdesk/answer-card'],
      ['GET', '/pdfdesk/intent'],
    ]
    for (const [method, path] of wrongMethods) {
      const answer = await call(method, path)
      ok(`${method} ${path} is a 405 method-not-allowed`,
        answer.status === 405 && answer.json?.error?.code === 'method-not-allowed', answer.json)
    }

    // ------------------------------------------------ the missing args --
    // A read without its chapter query is refused before any store is touched;
    // the codes that come from `chapterFromQuery` are plain 400s here.
    const missingChapter = [
      '/pdfdesk/questions',
      '/pdfdesk/bookmarks',
      '/pdfdesk/blanks',
      '/pdfdesk/notebook',
      '/pdfdesk/note-html',
    ]
    for (const path of missingChapter) {
      const answer = await call('GET', path)
      ok(`GET ${path} without a chapter is a 400`, answer.status === 400, answer.json)
    }

    const concepts = await call('GET', '/pdfdesk/concepts')
    ok('GET /pdfdesk/concepts without a book is a 400 invalid-book',
      concepts.status === 400 && concepts.json?.error?.code === 'invalid-book', concepts.json)

    const year = await call('GET', '/pdfdesk/year-stats')
    ok('GET /pdfdesk/year-stats without a year is a 400 invalid-year',
      year.status === 400 && year.json?.error?.code === 'invalid-year', year.json)

    const unknownTask = await call('GET', '/pdfdesk/note-task?task=missing')
    ok('GET /pdfdesk/note-task with an unknown task is a 404 unknown-task',
      unknownTask.status === 404 && unknownTask.json?.error?.code === 'unknown-task', unknownTask.json)

    // 「停止生成笔记」: the same POST gained a cancel verb. It is answered before
    // the generate preconditions, so it needs no chapter and no model — only a
    // taskId, and a task that is not live is `not-running`.
    const cancelNoId = await call('POST', '/pdfdesk/note-task', { action: 'cancel' })
    ok('POST note-task action:cancel without a taskId is a 400 invalid-task',
      cancelNoId.status === 400 && cancelNoId.json?.error?.code === 'invalid-task', cancelNoId.json)

    const cancelUnknown = await call('POST', '/pdfdesk/note-task', { action: 'cancel', taskId: 'note-missing' })
    ok('POST note-task action:cancel for an unknown task is a 409 not-running',
      cancelUnknown.status === 409 && cancelUnknown.json?.ok === false
      && cancelUnknown.json?.error?.code === 'not-running', cancelUnknown.json)

    const cancelChapterless = await call('POST', '/pdfdesk/note-task', {
      action: 'cancel', taskId: 'note-missing', book: 'no-book', code: 'nope',
    })
    ok('action:cancel is answered before the chapter/kind preconditions',
      cancelChapterless.status === 409 && cancelChapterless.json?.error?.code === 'not-running',
      cancelChapterless.json)

    // ------------------------------------------------ empty-library reads --
    const bookIds = await call('GET', '/pdfdesk/book-ids')
    ok('GET /pdfdesk/book-ids on an empty library is a 200',
      bookIds.status === 200 && bookIds.json?.ok === true, bookIds.json)

    const journal = await call('GET', '/pdfdesk/journal')
    ok('GET /pdfdesk/journal on an empty library is a 200',
      journal.status === 200 && journal.json?.ok === true, journal.json)

    const session = await call('GET', '/pdfdesk/concepts/session')
    ok('GET /pdfdesk/concepts/session on an empty library is a 200',
      session.status === 200 && session.json?.ok === true, session.json)

    // ---------------------------------------- the notebook chapter actions --
    // N7c: `reset-guide` and `organize` are chapter-level verbs behind the same
    // /pdfdesk/notebook POST, with the unchanged `{ ok, notebook }` response.
    const notebookFile = join(work, '.pdfdesk', 'notebook', 'book1', 'c01.json')
    const blankReview = { dueAt: null, lastAt: null, intervalDays: 0, streak: 0 }
    /**
     * Write one notebook file for the route to read.
     * @param {object[]} cards - the cards to store.
     * @returns {Promise<void>}
     */
    async function seedNotebook(cards) {
      await mkdir(dirname(notebookFile), { recursive: true })
      await writeFile(notebookFile, `${JSON.stringify({
        format: 1,
        version: 1,
        book: 'book1',
        code: 'c01',
        updatedAt: 1,
        cards,
        prune: [],
      })}\n`, 'utf8')
    }
    await seedNotebook([
      {
        id: 'card-thm-thm-1.1',
        address: 'thm-thm-1.1',
        kind: 'theorem',
        blocks: [
          { id: 'blk-1', type: 'guide-card', text: '一句话' },
          { id: 'blk-2', type: 'qa', text: '答疑' },
        ],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
      {
        id: 'card-thm-def-1.1',
        address: 'thm-def-1.1',
        kind: 'definition',
        blocks: [{ id: 'blk-3', type: 'guide-gap', text: '卡点' }],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
    ])
    await writeChapterSessions(work, 'book1', 'c01', {
      format: 3,
      base: { id: 'session-base', atSeq: 1 },
      pdf: { size: 1, mtimeMs: 1 },
      branches: { guide: 'session-guide', qa: 'session-qa' },
      sections: { guide: true },
    })
    const resetGuide = await call('POST', '/pdfdesk/notebook', { action: 'reset-guide', book: 'book1', code: 'c01' })
    ok('POST reset-guide answers 200 with the unchanged { ok, notebook } shape',
      resetGuide.status === 200 && resetGuide.json?.ok === true
      && JSON.stringify(Object.keys(resetGuide.json ?? {})) === '["ok","notebook"]', resetGuide.json)
    same('POST reset-guide drops the three guide types and keeps the qa block',
      resetGuide.json?.notebook?.cards?.map(card => [card.address, card.blocks.map(block => block.type)]),
      [['thm-thm-1.1', ['qa']]])
    same('POST reset-guide writes the cleared notebook to disk',
      JSON.parse(await readFile(notebookFile, 'utf8')).cards.length, 1)
    const sessionsAfterReset = JSON.parse(await readFile(join(work, '.pdfdesk', 'cache', 'book1', 'c01', 'sessions.json'), 'utf8'))
    same('POST reset-guide forgets the guide branch and keeps the other modes',
      [sessionsAfterReset.branches.guide, sessionsAfterReset.branches.qa], [undefined, 'session-qa'])
    same('POST reset-guide clears the guide section marker', sessionsAfterReset.sections.guide, undefined)
    same('POST reset-guide archives the old guide conversation', archivedBranches, ['session-guide'])

    await seedNotebook([{
      id: 'card-thm-thm-1.1',
      address: 'thm-thm-1.1',
      kind: 'theorem',
      blocks: [
        { id: 'blk-1', type: 'qa', text: '同一段' },
        { id: 'blk-2', type: 'guide-card', text: '一句话' },
        { id: 'blk-3', type: 'qa', text: '同一段' },
      ],
      hidden: false,
      deletedAt: null,
      review: blankReview,
    }])
    const organized = await call('POST', '/pdfdesk/notebook', { action: 'organize', book: 'book1', code: 'c01' })
    ok('POST organize answers 200 with the unchanged { ok, notebook } shape',
      organized.status === 200 && organized.json?.ok === true, organized.json)
    same('POST organize groups by type and drops the repeated block',
      organized.json?.notebook?.cards?.[0]?.blocks?.map(block => block.type), ['guide-card', 'qa'])
    same('POST organize keeps the first block id of a duplicate',
      organized.json?.notebook?.cards?.[0]?.blocks?.[1]?.id, 'blk-1')
    same('POST organize stores the tidied notebook',
      JSON.parse(await readFile(notebookFile, 'utf8')).cards[0].blocks.map(block => block.type),
      ['guide-card', 'qa'])

    // ---------------------------------------------- add-block idempotency --
    // 「加载卡片」 posts a block the walk turn already wrote back. The second
    // call answers `duplicate: true` with the notebook it read and writes
    // nothing; every other success keeps exactly `{ ok, notebook }`.
    await seedNotebook([{
      id: 'card-thm-thm-1.1',
      address: 'thm-thm-1.1',
      kind: 'theorem',
      blocks: [{ id: 'blk-1', type: 'guide-card', text: '一句话' }],
      hidden: false,
      deletedAt: null,
      review: blankReview,
    }])
    const derivationBlock = { type: 'guide-derivation', text: '取 A={1} 把关键步骤走一遍。' }
    const addedOnce = await call('POST', '/pdfdesk/notebook', {
      action: 'add-block', book: 'book1', code: 'c01', address: 'thm-thm-1.1', block: derivationBlock,
    })
    ok('POST add-block appends a new block with the unchanged { ok, notebook } shape',
      addedOnce.status === 200 && addedOnce.json?.ok === true
      && JSON.stringify(Object.keys(addedOnce.json ?? {})) === '["ok","notebook"]'
      && addedOnce.json?.notebook?.cards?.[0]?.blocks?.length === 2, addedOnce.json)
    const afterFirstAdd = await readFile(notebookFile, 'utf8')
    const addedAgain = await call('POST', '/pdfdesk/notebook', {
      action: 'add-block',
      book: 'book1',
      code: 'c01',
      address: 'thm-thm-1.1',
      block: { ...derivationBlock, title: '推导', createdAt: 123 },
    })
    ok('the same add-block again answers { ok, notebook, duplicate }',
      addedAgain.status === 200 && addedAgain.json?.ok === true
      && addedAgain.json?.duplicate === true
      && JSON.stringify(Object.keys(addedAgain.json ?? {})) === '["ok","notebook","duplicate"]', addedAgain.json)
    same('a duplicate add-block appends no second block',
      addedAgain.json?.notebook?.cards?.[0]?.blocks?.length, 2)
    ok('a duplicate add-block does not rewrite the notebook file',
      (await readFile(notebookFile, 'utf8')) === afterFirstAdd)
    const addedOther = await call('POST', '/pdfdesk/notebook', {
      action: 'add-block', book: 'book1', code: 'c01', address: 'thm-thm-1.1',
      block: { type: 'guide-derivation', text: '另一段推导' },
    })
    ok('a different block still appends normally and carries no duplicate flag',
      addedOther.status === 200 && addedOther.json?.duplicate === undefined
      && addedOther.json?.notebook?.cards?.[0]?.blocks?.length === 3, addedOther.json)

    // 2026-12-13: the intent card. `add-block` must carry the tag and the three
    // new fields through to disk — `validateNotePatch` is the only gate between
    // the client's block and `addBlock`, so a key it dropped would never land.
    const intentBlock = {
      type: 'qa',
      intent: 'why',
      fields: {
        lens: '前置知识欠缺',
        question: '为什么这一步成立',
        why: '把同态想成了群的',
        answer: '由定义',
        check: '拿 Z/2 试一遍',
        position: 'p.1',
      },
    }
    const intentAdded = await call('POST', '/pdfdesk/notebook', {
      action: 'add-block', book: 'book1', code: 'c01', address: 'thm-thm-1.1', block: intentBlock,
    })
    const intentStored = intentAdded.json?.notebook?.cards?.[0]?.blocks?.at(-1)
    ok('POST add-block keeps the intent tag', intentAdded.status === 200 && intentStored?.intent === 'why',
      intentAdded.json)
    same('POST add-block keeps the three intent-card fields and the legacy position', intentStored?.fields, {
      lens: '前置知识欠缺',
      question: '为什么这一步成立',
      why: '把同态想成了群的',
      position: 'p.1',
      answer: '由定义',
      check: '拿 Z/2 试一遍',
    })
    same('POST add-block writes the intent card to disk',
      JSON.parse(await readFile(notebookFile, 'utf8')).cards[0].blocks.at(-1).intent, 'why')

    const invalidAction = await call('POST', '/pdfdesk/notebook', { action: 'reset-all', book: 'book1', code: 'c01' })
    ok('an action outside the whitelist is still a 400 invalid-action',
      invalidAction.status === 400 && invalidAction.json?.error?.code === 'invalid-action', invalidAction.json)

    // --------------------------------------- 片 E: 读者作答 (answer-quiz) --
    // A quiz block's 提交 stores the reader's choices on that block instead of
    // rewriting it. The verb names both the card (`address`) and the block
    // (`blockId`), and its own answer sheet is checked before the notebook is
    // touched: a malformed id or sheet is a 400 (`bad-block` / `bad-answers`),
    // while a card or block that is not there is a 404. The success answer stays
    // the same `{ ok, notebook }` every other write answers.
    await seedNotebook([{
      id: 'card-thm-thm-1.1',
      address: 'thm-thm-1.1',
      kind: 'theorem',
      blocks: [
        { id: 'blk-1', type: 'guide-card', text: '一句话' },
        { id: 'blk-2', type: 'check', text: '这道题选哪个？' },
      ],
      hidden: false,
      deletedAt: null,
      review: blankReview,
    }])
    /** One block of the stored notebook, by id. */
    const storedBlock = (notebook, id) => (Array.isArray(notebook?.cards) ? notebook.cards : [])
      .flatMap(card => (Array.isArray(card?.blocks) ? card.blocks : []))
      .find(block => block !== null && typeof block === 'object' && block.id === id)
    const answeredQuiz = await call('POST', '/pdfdesk/notebook', {
      action: 'answer-quiz',
      book: 'book1',
      code: 'c01',
      address: 'thm-thm-1.1',
      blockId: 'blk-2',
      answers: [2, 0],
    })
    ok('POST answer-quiz answers 200 with the unchanged { ok, notebook } shape',
      answeredQuiz.status === 200 && answeredQuiz.json?.ok === true
      && JSON.stringify(Object.keys(answeredQuiz.json ?? {})) === '["ok","notebook"]', answeredQuiz.json)
    same('POST answer-quiz stores the sheet on the block it names',
      storedBlock(answeredQuiz.json?.notebook, 'blk-2')?.quiz?.answers, [2, 0])
    same('POST answer-quiz leaves the other block alone',
      storedBlock(answeredQuiz.json?.notebook, 'blk-1')?.quiz, undefined)
    same('POST answer-quiz writes the sheet to disk',
      storedBlock(JSON.parse(await readFile(notebookFile, 'utf8')), 'blk-2')?.quiz?.answers, [2, 0])
    const beforeBadQuiz = await readFile(notebookFile, 'utf8')
    const badQuizBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'answer-quiz', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: 'quiz-1', answers: [0],
    })
    ok('answer-quiz with a malformed blockId is a 400 bad-block',
      badQuizBlock.status === 400 && badQuizBlock.json?.ok === false
      && badQuizBlock.json?.error?.code === 'bad-block', badQuizBlock.json)
    const missingQuizBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'answer-quiz', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: 'blk-nope', answers: [0],
    })
    ok('answer-quiz for a block this card does not carry is a 404 no-block',
      missingQuizBlock.status === 404 && missingQuizBlock.json?.error?.code === 'no-block', missingQuizBlock.json)
    const missingQuizCard = await call('POST', '/pdfdesk/notebook', {
      action: 'answer-quiz', book: 'book1', code: 'c01', address: 'card-unknown', blockId: 'blk-2', answers: [0],
    })
    ok('answer-quiz for a card the notebook does not have is a 404 no-card',
      missingQuizCard.status === 404 && missingQuizCard.json?.error?.code === 'no-card', missingQuizCard.json)
    // The answers live on a `check` block; a block that is not one has no quiz
    // to answer, and the store would refuse the write by returning the same
    // notebook. The route refuses it as a bad target instead of answering a
    // success that wrote nothing.
    const notQuizBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'answer-quiz', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: 'blk-1', answers: [0],
    })
    ok('answer-quiz on a block that is not a quiz block is a 400 bad-block',
      notQuizBlock.status === 400 && notQuizBlock.json?.error?.code === 'bad-block', notQuizBlock.json)
    const badSheets = [
      ['out-of-range', [2, 10]],
      ['negative', [-1]],
      ['not whole', [1.5]],
      ['not numbers', ['2', '0']],
      ['empty', []],
      ['over the ceiling', Array.from({ length: 21 }, () => 0)],
      ['not an array', '2,0'],
      ['missing', undefined],
    ]
    for (const [name, answers] of badSheets) {
      const refused = await call('POST', '/pdfdesk/notebook', {
        action: 'answer-quiz', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: 'blk-2', answers,
      })
      ok(`answer-quiz refuses an answers sheet that is ${name} (400 bad-answers)`,
        refused.status === 400 && refused.json?.error?.code === 'bad-answers', refused.json)
    }
    ok('a refused answer-quiz writes nothing',
      (await readFile(notebookFile, 'utf8')) === beforeBadQuiz)

    // ---------------------------------------- N2a block-level hide/restore --
    // The same two verbs take an optional `blockId`. With it the Host records a
    // block tombstone (`{ cardId, blockId, at, action }`) and leaves the card —
    // and every block on it — alone; without it both verbs answer exactly as
    // they did before. A malformed blockId is the one new refusal.
    await seedNotebook([
      {
        id: 'card-thm-thm-1.1',
        address: 'thm-thm-1.1',
        kind: 'theorem',
        blocks: [
          { id: 'blk-1', type: 'guide-card', text: '一句话' },
          { id: 'blk-2', type: 'qa', text: '答疑' },
        ],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
      {
        id: 'card-thm-def-1.1',
        address: 'thm-def-1.1',
        kind: 'definition',
        blocks: [{ id: 'blk-3', type: 'guide-gap', text: '卡点' }],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
    ])
    const hiddenBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'hide', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: 'blk-2',
    })
    ok('POST hide with a blockId keeps the unchanged { ok, notebook } shape',
      hiddenBlock.status === 200 && hiddenBlock.json?.ok === true
      && JSON.stringify(Object.keys(hiddenBlock.json ?? {})) === '["ok","notebook"]'
      && JSON.stringify(Object.keys(hiddenBlock.json?.notebook ?? {}))
       === '["format","version","book","code","updatedAt","cards","prune","reflections"]', hiddenBlock.json)
    ok('POST hide with a blockId records the block tombstone',
      hiddenBlock.json?.notebook?.prune?.length === 1
      && hiddenBlock.json.notebook.prune[0].cardId === 'card-thm-thm-1.1'
      && hiddenBlock.json.notebook.prune[0].blockId === 'blk-2'
      && hiddenBlock.json.notebook.prune[0].action === 'hide'
      && hiddenBlock.json.notebook.prune[0].at > 0, hiddenBlock.json?.notebook?.prune)
    same('POST hide with a blockId leaves the card and its blocks alone',
      [hiddenBlock.json?.notebook?.cards?.[0]?.hidden,
        hiddenBlock.json?.notebook?.cards?.[0]?.blocks?.map(block => block.id)],
      [false, ['blk-1', 'blk-2']])
    const storedHiddenBlock = JSON.parse(await readFile(notebookFile, 'utf8'))
    same('POST hide with a blockId stores the block id on disk',
      [storedHiddenBlock.prune.length, storedHiddenBlock.prune[0].blockId,
        storedHiddenBlock.cards[0].blocks.length], [1, 'blk-2', 2])

    const hiddenBlockAgain = await call('POST', '/pdfdesk/notebook', {
      action: 'hide', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: 'blk-2',
    })
    same('hiding the same block twice stores one record',
      [hiddenBlockAgain.status, hiddenBlockAgain.json?.notebook?.prune?.length], [200, 1])

    const restoredBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'restore', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: 'blk-2',
    })
    same('POST restore with a blockId records the way back',
      [restoredBlock.status, restoredBlock.json?.notebook?.prune?.map(entry => entry.action)],
      [200, ['hide', 'restore']])
    same('the restored block is still on the card',
      restoredBlock.json?.notebook?.cards?.[0]?.blocks?.map(block => block.id), ['blk-1', 'blk-2'])
    same('the block-level round trip reaches the file',
      JSON.parse(await readFile(notebookFile, 'utf8')).prune.map(entry => entry.blockId), ['blk-2', 'blk-2'])

    // A block of another card: only this card's own blocks can be pruned, so the
    // route answers 200 with the notebook it read and writes no record.
    const foreignBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'hide', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: 'blk-3',
    })
    same('a blockId owned by another card stores nothing',
      [foreignBlock.status, foreignBlock.json?.notebook?.prune?.length], [200, 2])

    const beforeBadBlock = await readFile(notebookFile, 'utf8')
    const badBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'hide', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: 'blk bad!',
    })
    ok('a malformed blockId is a 400 invalid-block',
      badBlock.status === 400 && badBlock.json?.ok === false
      && badBlock.json?.error?.code === 'invalid-block', badBlock.json)
    const emptyBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'restore', book: 'book1', code: 'c01', address: 'thm-thm-1.1', blockId: '',
    })
    ok('an empty blockId is a 400 invalid-block',
      emptyBlock.status === 400 && emptyBlock.json?.error?.code === 'invalid-block', emptyBlock.json)
    ok('a refused blockId writes nothing', (await readFile(notebookFile, 'utf8')) === beforeBadBlock)

    // The shape of the input is settled before the card is looked for: a
    // malformed id is a client bug whatever the card state is, so it answers
    // `invalid-block` even on an address with no card.
    const badBlockOnMissingCard = await call('POST', '/pdfdesk/notebook', {
      action: 'hide', book: 'book1', code: 'c01', address: 'card-unknown', blockId: 'bad id',
    })
    ok('a malformed blockId beats the missing-card check',
      badBlockOnMissingCard.status === 400 && badBlockOnMissingCard.json?.error?.code === 'invalid-block',
      badBlockOnMissingCard.json)
    const knownBlockOnMissingCard = await call('POST', '/pdfdesk/notebook', {
      action: 'hide', book: 'book1', code: 'c01', address: 'card-unknown', blockId: 'blk-1',
    })
    ok('a well-formed blockId on a missing card is still a 400 no-card',
      knownBlockOnMissingCard.status === 400 && knownBlockOnMissingCard.json?.error?.code === 'no-card',
      knownBlockOnMissingCard.json)

    // `review` never reads `blockId`: the old action keeps answering even when a
    // client sends the field by mistake.
    const reviewWithBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'review', book: 'book1', code: 'c01', address: 'thm-thm-1.1', result: 'pass', blockId: 'nonsense',
    })
    same('review ignores a stray blockId',
      [reviewWithBlock.status, reviewWithBlock.json?.notebook?.cards?.[0]?.review?.streak], [200, 1])

    // The whole-card path is untouched: no blockId means no block record, and the
    // card tombstone plus its schedule land exactly where they did before.
    await seedNotebook([{
      id: 'card-thm-thm-1.1',
      address: 'thm-thm-1.1',
      kind: 'theorem',
      blocks: [
        { id: 'blk-1', type: 'guide-card', text: '一句话' },
        { id: 'blk-2', type: 'qa', text: '答疑' },
      ],
      hidden: false,
      deletedAt: null,
      review: blankReview,
    }])
    const plainHide = await call('POST', '/pdfdesk/notebook', {
      action: 'hide', book: 'book1', code: 'c01', address: 'thm-thm-1.1',
    })
    same('a hide without a blockId is still the card-level verb',
      [plainHide.status, plainHide.json?.notebook?.cards?.[0]?.hidden,
        Object.keys(plainHide.json?.notebook?.prune?.[0] ?? {})],
      [200, true, ['cardId', 'at', 'action']])
    same('a hide without a blockId still schedules the first review',
      plainHide.json?.notebook?.cards?.[0]?.review?.intervalDays, 1)
    same('a hide without a blockId still keeps every block',
      plainHide.json?.notebook?.cards?.[0]?.blocks?.length, 2)

    // ------------------------------------- 片 I: the whole example group (12-14) --
    // An example's 条目 form one group and the group's title line prunes them all.
    // The group is chapter-wide — its first item's card holds the title line, the
    // later items' blocks sit on their own cards — so the body names the list and
    // no address: the Host records one block tombstone per hit, on the card that
    // owns the block, in one write, and answers the unchanged `{ ok, notebook }`.
    await seedNotebook([
      {
        id: 'card-thm-ex-2.1',
        address: 'thm-ex-2.1',
        kind: 'example',
        blocks: [
          { id: 'blk-1', type: 'guide-card', text: '一句话' },
          { id: 'blk-2', type: 'guide-gap', text: '卡点' },
        ],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
      {
        id: 'card-thm-ex-2.2',
        address: 'thm-ex-2.2',
        kind: 'example',
        blocks: [
          { id: 'blk-3', type: 'qa', text: '第二条例子的答疑' },
          { id: 'blk-4', type: 'qa', text: '不在这一组里' },
        ],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
    ])
    const hiddenGroup = await call('POST', '/pdfdesk/notebook', {
      action: 'hide-blocks', book: 'book1', code: 'c01', blockIds: ['blk-1', 'blk-3'],
    })
    ok('POST hide-blocks answers 200 with the unchanged { ok, notebook } shape',
      hiddenGroup.status === 200 && hiddenGroup.json?.ok === true
      && JSON.stringify(Object.keys(hiddenGroup.json ?? {})) === '["ok","notebook"]', hiddenGroup.json)
    same('POST hide-blocks records one tombstone per block, on the card that owns it',
      hiddenGroup.json?.notebook?.prune?.map(entry => [entry.cardId, entry.blockId, entry.action]),
      [['card-thm-ex-2.1', 'blk-1', 'hide'], ['card-thm-ex-2.2', 'blk-3', 'hide']])
    same('POST hide-blocks leaves both cards and their blocks alone',
      hiddenGroup.json?.notebook?.cards?.map(card => [card.hidden, card.blocks.map(block => block.id)]),
      [[false, ['blk-1', 'blk-2']], [false, ['blk-3', 'blk-4']]])
    same('POST hide-blocks writes both tombstones to disk',
      JSON.parse(await readFile(notebookFile, 'utf8')).prune.map(entry => entry.blockId), ['blk-1', 'blk-3'])

    const restoredGroup = await call('POST', '/pdfdesk/notebook', {
      action: 'restore-blocks', book: 'book1', code: 'c01', blockIds: ['blk-3', 'blk-1'],
    })
    same('POST restore-blocks records the way back for the whole group',
      [restoredGroup.status, restoredGroup.json?.notebook?.prune?.map(entry => entry.action)],
      [200, ['hide', 'hide', 'restore', 'restore']])
    same('the group round trip reaches the file',
      JSON.parse(await readFile(notebookFile, 'utf8')).prune.map(entry => [entry.blockId, entry.action]),
      [['blk-1', 'hide'], ['blk-3', 'hide'], ['blk-1', 'restore'], ['blk-3', 'restore']])

    // A partial list still writes: only "nothing matched" is an error.
    const partialGroup = await call('POST', '/pdfdesk/notebook', {
      action: 'hide-blocks', book: 'book1', code: 'c01', blockIds: ['blk-4', 'blk-9'],
    })
    same('a list with one known block still writes that one',
      [partialGroup.status, partialGroup.json?.notebook?.prune?.length,
        partialGroup.json?.notebook?.prune?.at(-1)?.cardId,
        partialGroup.json?.notebook?.prune?.at(-1)?.blockId,
        partialGroup.json?.notebook?.prune?.at(-1)?.action],
      [200, 5, 'card-thm-ex-2.2', 'blk-4', 'hide'])

    const beforeBadBlocks = await readFile(notebookFile, 'utf8')
    const badBlockLists = [
      ['a non-array list', 'blk-1'],
      ['an empty list', []],
      ['an over-long list', Array.from({ length: 51 }, (_, index) => `blk-${index + 1}`)],
      ['a malformed id', ['blk bad!']],
      ['a non-string item', ['blk-1', 7]],
      ['a missing list', undefined],
    ]
    for (const [name, blockIds] of badBlockLists) {
      const refused = await call('POST', '/pdfdesk/notebook', {
        action: 'hide-blocks', book: 'book1', code: 'c01', blockIds,
      })
      ok(`hide-blocks refuses ${name} (400 bad-blocks)`,
        refused.status === 400 && refused.json?.ok === false
        && refused.json?.error?.code === 'bad-blocks', refused.json)
    }
    ok('a refused block list writes nothing', (await readFile(notebookFile, 'utf8')) === beforeBadBlocks)

    // A list no card of this chapter carries is a 404 — there is nothing to
    // write, and the store would otherwise answer 200 while changing nothing.
    const groupOfUnknownBlocks = await call('POST', '/pdfdesk/notebook', {
      action: 'restore-blocks', book: 'book1', code: 'c01', blockIds: ['blk-9', 'blk-8'],
    })
    ok('hide/restore-blocks naming no block the notebook carries is a 404 no-block',
      groupOfUnknownBlocks.status === 404 && groupOfUnknownBlocks.json?.error?.code === 'no-block',
      groupOfUnknownBlocks.json)
    ok('a refused group write writes nothing', (await readFile(notebookFile, 'utf8')) === beforeBadBlocks)

    // ------------------------------------------------ delete-block (2026-12-15) --
    // 「重新插入」 physically removes exactly one qa block: other blocks on the
    // same card stay, a card left with no blocks disappears, and no hide
    // tombstone is written (so the next locate can insert the answer again).
    await seedNotebook([
      {
        id: 'card-thm-ex-1',
        address: 'thm-ex-1',
        kind: 'example',
        blocks: [
          { id: 'blk-1', type: 'qa', fields: { question: '问', answer: '要重新插入的答疑' } },
          { id: 'blk-2', type: 'guide-card', fields: { name: '同卡别的笔记' } },
        ],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
      {
        id: 'card-thm-ex-2',
        address: 'thm-ex-2',
        kind: 'example',
        blocks: [{ id: 'blk-3', type: 'qa', fields: { question: '问2', answer: '只有这一块' } }],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
    ])
    const deletion = await call('POST', '/pdfdesk/notebook', {
      action: 'delete-block', book: 'book1', code: 'c01', address: 'thm-ex-1', blockId: 'blk-1',
    })
    ok('POST delete-block answers 200 with the unchanged { ok, notebook } shape',
      deletion.status === 200 && deletion.json?.ok === true
      && JSON.stringify(Object.keys(deletion.json ?? {})) === '["ok","notebook"]', deletion.json)
    same('delete-block physically removes that one block and keeps the other blocks of the card',
      deletion.json?.notebook?.cards?.map(card => [card.address, card.blocks.map(block => block.id)]),
      [['thm-ex-1', ['blk-2']], ['thm-ex-2', ['blk-3']]])
    same('delete-block records no hide tombstone and keeps the rest of the card',
      [deletion.json?.notebook?.prune, deletion.json?.notebook?.cards?.[0]?.kind,
        deletion.json?.notebook?.cards?.[0]?.blocks?.[0]?.fields?.name],
      [[], 'example', '同卡别的笔记'])
    same('delete-block writes the physical removal to disk',
      JSON.parse(await readFile(notebookFile, 'utf8')).cards.map(card => card.blocks.map(block => block.id)),
      [['blk-2'], ['blk-3']])
    const deletionLast = await call('POST', '/pdfdesk/notebook', {
      action: 'delete-block', book: 'book1', code: 'c01', address: 'thm-ex-2', blockId: 'blk-3',
    })
    same('delete-block on the last block removes the whole card with no tombstone',
      [deletionLast.status, deletionLast.json?.notebook?.cards?.map(card => card.address),
        deletionLast.json?.notebook?.prune],
      [200, ['thm-ex-1'], []])
    same('the emptied card is gone from disk too',
      JSON.parse(await readFile(notebookFile, 'utf8')).cards.map(card => card.address), ['thm-ex-1'])

    const beforeBadDelete = await readFile(notebookFile, 'utf8')
    const missingDeleteAddress = await call('POST', '/pdfdesk/notebook', {
      action: 'delete-block', book: 'book1', code: 'c01', blockId: 'blk-2',
    })
    ok('delete-block without an address is a 400 bad-address',
      missingDeleteAddress.status === 400 && missingDeleteAddress.json?.error?.code === 'bad-address',
      missingDeleteAddress.json)
    const malformedDeleteBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'delete-block', book: 'book1', code: 'c01', address: 'thm-ex-1', blockId: 'blk bad!',
    })
    ok('delete-block with a malformed blockId is a 400 bad-block',
      malformedDeleteBlock.status === 400 && malformedDeleteBlock.json?.error?.code === 'bad-block',
      malformedDeleteBlock.json)
    const missingDeleteCard = await call('POST', '/pdfdesk/notebook', {
      action: 'delete-block', book: 'book1', code: 'c01', address: 'thm-nope-1', blockId: 'blk-2',
    })
    ok('delete-block for a card the notebook does not have is a 404 no-card',
      missingDeleteCard.status === 404 && missingDeleteCard.json?.error?.code === 'no-card',
      missingDeleteCard.json)
    const missingDeleteBlock = await call('POST', '/pdfdesk/notebook', {
      action: 'delete-block', book: 'book1', code: 'c01', address: 'thm-ex-1', blockId: 'blk-999',
    })
    ok('delete-block for a block this card does not carry is a 404 no-block',
      missingDeleteBlock.status === 404 && missingDeleteBlock.json?.error?.code === 'no-block',
      missingDeleteBlock.json)
    ok('a refused delete-block writes nothing and never falls back to a hide tombstone',
      (await readFile(notebookFile, 'utf8')) === beforeBadDelete
      && JSON.parse(beforeBadDelete).prune.length === 0)


    // ---------------------------------------- N7e scope/section passthrough --
    // `/pdfdesk/note-task` only forwards `scope`/`section`; `startNoteTask` owns
    // their validation. An unknown scope coming back as 400 invalid-scope is
    // therefore proof the field crossed the route (the route never reads it),
    // and a section start on text with no sections proves the scope reached the
    // section gate instead of widening to a whole-chapter run. (2026-12-13: that
    // gate now runs against the index the run resolves, so a chapter whose text
    // does have sections is accepted and builds the index itself.)
    const c01Pdf = await stat(join(config.fragmentDir, 'book1', 'book1_c01_p1-2.pdf'))
    // One theorem and one example: the answer-card checks below need two printed
    // items (an empty `address` resolves from `定理 1.1`, and the reader-typed
    // `position` resolves `例 1`), and a page header alone is not a section, so
    // the `scope:'section'` refusal below still holds.
    await writeFile(chapterTextPath(work, 'book1', 'c01'),
      '## 第 1 页\n\n定理 1.1 任意集合包含自身。\n\n例 1 取任意集合 A，验证 A⊆A。\n', 'utf8')
    await writeChapterSessions(work, 'book1', 'c01', {
      format: 3,
      base: { id: 'session-base', atSeq: 1 },
      pdf: { size: c01Pdf.size, mtimeMs: Math.round(c01Pdf.mtimeMs) },
      branches: {},
    })
    const badScope = await call('POST', '/pdfdesk/note-task', {
      kind: 'generate', book: 'book1', code: 'c01', scope: 'chapter',
    })
    ok('note-task forwards `scope`: an unknown value is a 400 invalid-scope',
      badScope.status === 400 && badScope.json?.error?.code === 'invalid-scope', badScope.json)
    const noIndexSection = await call('POST', '/pdfdesk/note-task', {
      kind: 'generate', book: 'book1', code: 'c01', scope: 'section', section: '1.1',
    })
    ok('note-task forwards scope/section: a section start on text without sections is a 409 no-sections',
      noIndexSection.status === 409 && noIndexSection.json?.error?.code === 'no-sections', noIndexSection.json)

    // ------------------------------------------- 片 G: the `only` passthrough --
    // 「补齐缺的」 starts the same generate task with the addresses a finished run
    // left unwritten. The route owns only that field's shape: a string array
    // crosses into `startNoteTask`, a non-array (or an array with a non-string
    // item) is a 400, and an empty list is the old request again. The Host
    // half's acceptance of the list is `test/note-task.test.mjs`'s; the runtime
    // proof here is that a valid list still starts and a malformed one never
    // reaches a start at all.
    const plainGenerate = await startAndStop({ kind: 'generate', book: 'book1', code: 'c01' })
    ok('note-task generate without only starts and answers 202 { ok, taskId }',
      plainGenerate.status === 202 && plainGenerate.json?.ok === true
      && typeof plainGenerate.json?.taskId === 'string', plainGenerate.json)
    const onlyStart = await startAndStop({
      kind: 'generate', book: 'book1', code: 'c01', only: ['thm-thm-1.1'],
    })
    ok('note-task generate with only:[…] answers 202 with a taskId',
      onlyStart.status === 202 && onlyStart.json?.ok === true
      && typeof onlyStart.json?.taskId === 'string', onlyStart.json)
    const onlyNotArray = await call('POST', '/pdfdesk/note-task', {
      kind: 'generate', book: 'book1', code: 'c01', only: 'thm-thm-1.1',
    })
    ok('note-task with a non-array only is a 400 bad-only',
      onlyNotArray.status === 400 && onlyNotArray.json?.error?.code === 'bad-only', onlyNotArray.json)
    const onlyBadItem = await call('POST', '/pdfdesk/note-task', {
      kind: 'generate', book: 'book1', code: 'c01', only: ['thm-thm-1.1', 2],
    })
    ok('note-task with a non-string item in only is a 400 bad-only',
      onlyBadItem.status === 400 && onlyBadItem.json?.error?.code === 'bad-only', onlyBadItem.json)
    const onlyEmpty = await startAndStop({ kind: 'generate', book: 'book1', code: 'c01', only: [] })
    ok('note-task with only:[] answers the same 202 envelope as the plain generate',
      onlyEmpty.status === 202
      && JSON.stringify(Object.keys(onlyEmpty.json ?? {}))
        === JSON.stringify(Object.keys(plainGenerate.json ?? {})), onlyEmpty.json)
    // The route itself never knows the chapter's addresses; that refusal is
    // `startNoteTask`'s. Seeing it here is the runtime proof that the list
    // crossed the route boundary (the runner names the unknown address back).
    const onlyUnknown = await call('POST', '/pdfdesk/note-task', {
      kind: 'generate', book: 'book1', code: 'c01', only: ['thm-not-in-this-chapter'],
    })
    ok('the route forwards only into startNoteTask: the runner refuses an address it does not know',
      onlyUnknown.status === 400 && onlyUnknown.json?.error?.code === 'bad-only'
      && String(onlyUnknown.json?.error?.message).includes('thm-not-in-this-chapter'),
      onlyUnknown.json)

    // ------------------------------------------- fillEmpty passthrough --
    // 「填入全文的空卡片」 is the same generate endpoint with fillEmpty:true.
    // A notebook that already covers every expected address must end done
    // without opening a session, sending a prompt or calling a model — an
    // ordinary generate would open a branch and fail on the empty fake log.
    // So that outcome is the runtime proof this field crossed the route.
    const sessionsBeforeFill = sessionCreates
    await seedNotebook([
      {
        id: 'card-thm-thm-1.1',
        address: 'thm-thm-1.1',
        kind: 'theorem',
        blocks: [{ id: 'blk-1', type: 'guide-card', fields: { name: '已有卡' }, text: '已有正文' }],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
      {
        id: 'card-thm-ex-1',
        address: 'thm-ex-1',
        kind: 'example',
        blocks: [{ id: 'blk-2', type: 'guide-card', fields: { name: '已有例' }, text: '已有正文' }],
        hidden: false,
        deletedAt: null,
        review: blankReview,
      },
    ])
    const fillAnswer = await call('POST', '/pdfdesk/note-task', {
      kind: 'generate', book: 'book1', code: 'c01', fillEmpty: true,
    })
    let fillTask = null
    let fillLog = null
    if (fillAnswer.status === 202 && typeof fillAnswer.json?.taskId === 'string') {
      const fillId = encodeURIComponent(fillAnswer.json.taskId)
      for (let attempt = 0; attempt < 80; attempt += 1) {
        const read = await call('GET', `/pdfdesk/note-task?task=${fillId}&log=1`)
        fillTask = read.json?.task ?? null
        fillLog = read.json?.log ?? null
        if (fillTask !== null && ['done', 'failed', 'cancelled'].includes(fillTask.state)
          && fillLog !== null) break
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      // The single-flight slot is freed in the runner's finally, just after
      // the terminal state is visible; let it settle before the next start.
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    ok('note-task forwards fillEmpty: a fully covered chapter ends done with no session or prompt',
      fillAnswer.status === 202 && fillTask?.state === 'done'
      && fillTask.coverage?.expected === 2 && fillTask.coverage?.written === 2
      && fillTask.coverage?.missing?.length === 0
      && fillLog?.prompt === ''
      && sessionCreates === sessionsBeforeFill
      && Array.isArray(fillTask.process?.notes)
      && fillTask.process.notes.some(note => note.text.includes('本章没有需要填写的空卡片')),
      { status: fillAnswer.status, coverage: fillTask?.coverage, prompt: fillLog?.prompt,
        sessions: [sessionsBeforeFill, sessionCreates], notes: fillTask?.process?.notes })

    // ------------------------------------ the answer card's empty address --
    // The model writes `"address":""` when the turn named no printed item.
    // The route resolves it from the card's own words and answers the resolved
    // address instead of refusing; a card that names nothing is a 400.
    const emptyAddressFence = [
      '```pdfdesk-card',
      JSON.stringify({
        address: '',
        blocks: [{ type: 'qa', fields: { position: '定理 1.1', answer: '按定义，任意 x∈A 推出 x∈A。' } }],
      }),
      '```',
    ].join('\n')
    const resolvedCard = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1',
      code: 'c01',
      address: '',
      text: `定理 1.1 对任意集合成立。\n\n${emptyAddressFence}`,
    })
    ok('an empty answer-card address resolves from the text and answers 200 with that address',
      resolvedCard.status === 200 && resolvedCard.json?.ok === true
      && resolvedCard.json?.address === 'thm-thm-1.1'
      && resolvedCard.json?.card?.address === 'thm-thm-1.1', resolvedCard.json)
    const noAddress = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1',
      code: 'c01',
      address: '',
      text: '这一步为什么成立？',
    })
    ok('an answer that names no printed item is a 400 no-address',
      noAddress.status === 400 && noAddress.json?.error?.code === 'no-address', noAddress.json)

    // -------------------------------- the reader-typed position (2026-12-14) --
    // When the answer names no printed item, the client lets the reader type
    // where the card goes (`例 1`, `定理 4.1.1`) and retries with `position`.
    // The route hands it to the same resolver as the prose: a phrase that names
    // an item wins over the answer's words, and a phrase that names nothing is
    // still the old 400 `no-address` (the client answers by showing the box
    // again). A phrase longer than 200 characters is the route's own 400.
    const typedFence = [
      '```pdfdesk-card',
      JSON.stringify({
        address: '',
        blocks: [{ type: 'qa', fields: { position: '任意集合 A', answer: 'A⊆A 直接由定义得到。' } }],
      }),
      '```',
    ].join('\n')
    const typedText = `为什么 A⊆A？\n\n${typedFence}`
    const typedPosition = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1', code: 'c01', address: '', text: typedText, position: '例 1',
    })
    ok('a typed position resolves `例 1` on an answer that names nothing (200 with that address)',
      typedPosition.status === 200 && typedPosition.json?.ok === true
      && typedPosition.json?.address === 'thm-ex-1'
      && typedPosition.json?.card?.address === 'thm-ex-1', typedPosition.json)
    const paddedPosition = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1', code: 'c01', address: '', text: typedText, position: '   例 1   ',
    })
    ok('the typed position is trimmed before it is resolved',
      paddedPosition.status === 200 && paddedPosition.json?.address === 'thm-ex-1', paddedPosition.json)
    // The same body without the field is the behaviour this route had before:
    // the new field must be what changed the answer, not the fixture.
    const untypedPosition = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1', code: 'c01', address: '', text: typedText,
    })
    ok('without position the same answer is still a 400 no-address',
      untypedPosition.status === 400 && untypedPosition.json?.error?.code === 'no-address', untypedPosition.json)
    const blankPosition = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1', code: 'c01', address: '', text: typedText, position: '   ',
    })
    ok('a blank position is the absent one: still a 400 no-address',
      blankPosition.status === 400 && blankPosition.json?.error?.code === 'no-address', blankPosition.json)
    const nonStringPosition = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1', code: 'c01', address: '', text: typedText, position: 12,
    })
    ok('a non-string position is ignored, not a new error',
      nonStringPosition.status === 400 && nonStringPosition.json?.error?.code === 'no-address',
      nonStringPosition.json)
    const unknownPosition = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1', code: 'c01', address: '', text: typedText, position: '习题二',
    })
    ok('a typed position that names no item is the same 400 no-address (no new code)',
      unknownPosition.status === 400 && unknownPosition.json?.error?.code === 'no-address', unknownPosition.json)
    const longPosition = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1', code: 'c01', address: '', text: typedText, position: '落'.repeat(201),
    })
    ok('a typed position over 200 characters is a 400 bad-position',
      longPosition.status === 400 && longPosition.json?.error?.code === 'bad-position'
      && longPosition.json?.error?.message === '落点太长了（最多 200 字）', longPosition.json)
    const boundaryPosition = await call('POST', '/pdfdesk/answer-card', {
      book: 'book1', code: 'c01', address: '', text: typedText, position: '落'.repeat(200),
    })
    ok('exactly 200 characters is still in contract: it is resolved, not refused as bad-position',
      boundaryPosition.status === 400 && boundaryPosition.json?.error?.code === 'no-address',
      boundaryPosition.json)

    // ------------------------------------------------ the intent judgement --
    // `/pdfdesk/intent` answers `{ ok, kind }` for a question the client will
    // send anyway; its refusals keep the repository's `{ ok:false, error:{ code,
    // message } }` envelope, so the client can log the code and fail-open.
    const intentEmpty = await call('POST', '/pdfdesk/intent', { text: '   ' })
    ok('POST /pdfdesk/intent with an empty text is a 400 bad-request',
      intentEmpty.status === 400 && intentEmpty.json?.ok === false
      && intentEmpty.json?.error?.code === 'bad-request', intentEmpty.json)
    const intentLong = await call('POST', '/pdfdesk/intent', { text: 'a'.repeat(4097) })
    ok('POST /pdfdesk/intent over 4096 bytes is a 413 too-long',
      intentLong.status === 413 && intentLong.json?.ok === false
      && intentLong.json?.error?.code === 'too-long', intentLong.json)
    const intent = await call('POST', '/pdfdesk/intent', { text: '1.1 节第 3 题怎么证明？' })
    ok('POST /pdfdesk/intent answers 200 with exactly { ok, kind }',
      intent.status === 200 && intent.json?.ok === true && intent.json?.kind === 'exercise'
      && JSON.stringify(Object.keys(intent.json ?? {})) === '["ok","kind"]', intent.json)

    // ------------------------------------ N8: kind:'answer' (walk / check) --
    // The same endpoint gained a third kind: 「按例子的证明」 (walk) and
    // 「检验理解」 (check) run one turn at one address. The route owns only its
    // own shape — a known verb and a non-empty address — and forwards
    // `action`/`address`/`blockId`; `startNoteTask` owns the address space.
    // `card` belongs to absorb, so an answer start must not inherit its check.
    //
    // The card below only pins the chapter's notebook to a visible card at the
    // address the walk names, so the 202 depends on the route letting the start
    // through rather than on an earlier `hide` in this file.
    await seedNotebook([{
      id: 'card-thm-thm-1.1',
      address: 'thm-thm-1.1',
      kind: 'theorem',
      blocks: [{ id: 'blk-1', type: 'guide-card', text: '一句话' }],
      hidden: false,
      deletedAt: null,
      review: blankReview,
    }])
    /**
     * One note-task start. A 202 starts a real (fake-model) run, so it is stopped
     * at once: the chapter's single-flight slot must stay free for the checks
     * below and no check here is meant to run a model turn.
     * @param {object} body - the POST body.
     * @returns {Promise<object>} the answer.
     */
    async function startAndStop(body) {
      const answer = await call('POST', '/pdfdesk/note-task', body)
      if (answer.status === 202 && typeof answer.json?.taskId === 'string') {
        const taskId = answer.json.taskId
        await call('POST', '/pdfdesk/note-task', { action: 'cancel', taskId })
        // A chapter's single-flight slot frees only when the runner settles, and
        // a start while the cancelled job still reads waiting/running joins that
        // old job instead of starting its own. Wait for the terminal state so
        // each of these checks really starts (and stops) its own task, and so
        // no support log lands after the temp library is removed.
        for (let attempt = 0; attempt < 40; attempt += 1) {
          const read = await call('GET', `/pdfdesk/note-task?task=${encodeURIComponent(taskId)}`)
          const state = read.json?.task?.state
          if (state === 'done' || state === 'failed' || state === 'cancelled') break
          await new Promise(resolve => setTimeout(resolve, 50))
        }
      }
      return answer
    }
    const walk = await startAndStop({
      kind: 'answer', action: 'walk', address: 'thm-thm-1.1', book: 'book1', code: 'c01',
    })
    ok('POST note-task kind:answer action:walk with an address answers 202 { ok, taskId }',
      walk.status === 202 && walk.json?.ok === true && typeof walk.json?.taskId === 'string',
      walk.json)

    // A missing or unknown verb is refused before any start: the 400 is the
    // client's bug, and the body carries no taskId.
    const noAction = await call('POST', '/pdfdesk/note-task', {
      kind: 'answer', address: 'thm-thm-1.1', book: 'book1', code: 'c01',
    })
    ok('note-task kind:answer without an action is a 400 invalid-action',
      noAction.status === 400 && noAction.json?.error?.code === 'invalid-action'
      && noAction.json?.taskId === undefined, noAction.json)
    const badAction = await call('POST', '/pdfdesk/note-task', {
      kind: 'answer', action: 'explain', address: 'thm-thm-1.1', book: 'book1', code: 'c01',
    })
    ok('note-task kind:answer with an unknown action is a 400 invalid-action naming walk/check',
      badAction.status === 400 && badAction.json?.error?.code === 'invalid-action'
      && typeof badAction.json?.error?.message === 'string'
      && badAction.json.error.message.includes('walk')
      && badAction.json.error.message.includes('check'), badAction.json)

    // The address is only checked for presence here; its shape stays the task's.
    const blankAddress = await call('POST', '/pdfdesk/note-task', {
      kind: 'answer', action: 'check', address: '   ', book: 'book1', code: 'c01',
    })
    ok('note-task kind:answer with a blank address is a 400 bad-address',
      blankAddress.status === 400 && blankAddress.json?.error?.code === 'bad-address', blankAddress.json)
    const missingAnswerAddress = await call('POST', '/pdfdesk/note-task', {
      kind: 'answer', action: 'walk', book: 'book1', code: 'c01',
    })
    ok('note-task kind:answer without an address is a 400 bad-address',
      missingAnswerAddress.status === 400
      && missingAnswerAddress.json?.error?.code === 'bad-address', missingAnswerAddress.json)
    const numericAddress = await call('POST', '/pdfdesk/note-task', {
      kind: 'answer', action: 'walk', address: 12, book: 'book1', code: 'c01',
    })
    ok('note-task kind:answer with a non-string address is a 400 bad-address',
      numericAddress.status === 400 && numericAddress.json?.error?.code === 'bad-address', numericAddress.json)

    // `card` is absorb's: an answer start must not answer 400 bad-card.
    const noCard = await startAndStop({
      kind: 'answer', action: 'check', address: 'thm-thm-1.1', book: 'book1', code: 'c01',
    })
    ok('note-task kind:answer needs no card (never a 400 bad-card)',
      noCard.json?.error?.code !== 'bad-card', noCard.json)

    // The kind gate still refuses everything else, and its copy now names the
    // third kind as well.
    const unknownKind = await call('POST', '/pdfdesk/note-task', { kind: 'absorb2', book: 'book1', code: 'c01' })
    ok('an unknown kind is still a 400 invalid-kind that names all three kinds',
      unknownKind.status === 400 && unknownKind.json?.error?.code === 'invalid-kind'
      && typeof unknownKind.json?.error?.message === 'string'
      && unknownKind.json.error.message.includes('kind:answer'), unknownKind.json)

    // ------------------------------------- kind:locate (2026-12-14) --
    // When the answer names no printed item (`no-address`), the client opens its
    // 「放到哪个条目」 box and posts `kind: 'locate'` with the answer (`text`) and
    // the reader's own words (`hint`); one hidden turn decides the address. The
    // route owns only the two fields' presence and size — which address exists
    // is `startNoteTask`'s — so every 400 here is a client-shape refusal that
    // never reaches a start.
    const locateAnswer = '定理 1.1 说任意集合包含自身，所以这里也是同一个结论。'
    const locate = await startAndStop({
      kind: 'locate', text: locateAnswer, hint: '放在例 1 后面', book: 'book1', code: 'c01',
    })
    ok('POST note-task kind:locate with text and hint answers 202 { ok, taskId }',
      locate.status === 202 && locate.json?.ok === true && typeof locate.json?.taskId === 'string',
      locate.json)
    const locateNoText = await call('POST', '/pdfdesk/note-task', {
      kind: 'locate', hint: '例 1', book: 'book1', code: 'c01',
    })
    ok('note-task kind:locate without text is a 400 bad-text',
      locateNoText.status === 400 && locateNoText.json?.error?.code === 'bad-text', locateNoText.json)
    const locateLongText = await call('POST', '/pdfdesk/note-task', {
      kind: 'locate', text: '字'.repeat(20001), hint: '例 1', book: 'book1', code: 'c01',
    })
    ok('note-task kind:locate with an answer over 20000 characters is a 400 bad-text',
      locateLongText.status === 400 && locateLongText.json?.error?.code === 'bad-text'
      && String(locateLongText.json?.error?.message).includes('20000'), locateLongText.json)
    const locateNoHint = await call('POST', '/pdfdesk/note-task', {
      kind: 'locate', text: locateAnswer, book: 'book1', code: 'c01',
    })
    ok('note-task kind:locate without hint is a 400 bad-hint',
      locateNoHint.status === 400 && locateNoHint.json?.error?.code === 'bad-hint', locateNoHint.json)
    const locateLongHint = await call('POST', '/pdfdesk/note-task', {
      kind: 'locate', text: locateAnswer, hint: '落'.repeat(201), book: 'book1', code: 'c01',
    })
    ok('note-task kind:locate with a hint over 200 characters is a 400 bad-hint',
      locateLongHint.status === 400 && locateLongHint.json?.error?.code === 'bad-hint'
      && String(locateLongHint.json?.error?.message).includes('200'), locateLongHint.json)
    ok('a malformed locate carries no taskId',
      [locateNoText, locateLongText, locateNoHint, locateLongHint].every(item => item.json?.taskId === undefined),
      [locateNoText.json, locateNoHint.json])
    const locateBoundary = await startAndStop({
      kind: 'locate', text: locateAnswer, hint: '落'.repeat(200), book: 'book1', code: 'c01',
    })
    ok('exactly 200 characters of hint is in contract: 202, never a 400 bad-hint',
      locateBoundary.status === 202 && locateBoundary.json?.ok === true, locateBoundary.json)

    // ------------------------------------------------ the 404 fallback --
    ok('a path no route owns is a 404 not-found',
      probe.status === 404 && probe.json?.error?.code === 'not-found', probe.json)
  }
} finally {
  // A cancelled generation writes its support log with `mkdir`/`rename` after
  // the task settles, so a one-shot removal can lose that race on Windows
  // (`ENOTEMPTY`). This is cleanup of a temp directory, not an assertion: retry
  // briefly instead of failing the file on the last write.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      await rm(work, { recursive: true, force: true })
      break
    } catch (error) {
      if (attempt === 19) throw error
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
}

console.log(`\n${checks - failures}/${checks} checks passed`)
process.exit(failures === 0 ? 0 : 1)
