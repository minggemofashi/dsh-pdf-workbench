/**
 * H52: the local identity and break-down sidecar of an address-less AI
 * homework answer.  A question's `hw-…` address comes from its statement's
 * content, not its position/time: reordering, a proof-only rewrite and a
 * restart keep the same target; a changed statement is a different question.
 * The sidecar holds one break-down per (address, mode) and never mixes books.
 *
 *   node test/homework-scaffold.test.mjs
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  HOMEWORK_SCAFFOLD_FORMAT,
  homeworkAnchorsOf,
  homeworkScaffoldNameOf,
  homeworkStepsForStorage,
  mergeHomeworkScaffold,
  parseHomeworkScaffolds,
  readHomeworkScaffolds,
} from '../src/host/homework-scaffold.js'

let checks = 0
let failures = 0
function ok(name, pass, detail) {
  checks += 1
  if (pass) console.log(`PASS  ${name}`)
  else {
    failures += 1
    console.log(`FAIL  ${name}  ${JSON.stringify(detail ?? '')}`)
  }
}

const md = [
  '# 作业十三 解答',
  '',
  '## 1. 甲',
  '',
  '::: stmt',
  '第一道题的题干。',
  ':::',
  '',
  '::: prf',
  '第一题证明。',
  ':::',
  '',
  '## 2. 乙',
  '',
  '::: stmt',
  '第二道题的题干。',
  ':::',
  '',
  '::: prf',
  '第二题证明。',
  ':::',
  '',
  '## 3. 丙',
  '',
  '::: stmt',
  '第三道题的题干。',
  ':::',
  '',
  '::: prf',
  '第三题证明。',
  ':::',
  '',
].join('\n')

const anchors = homeworkAnchorsOf(md)
ok('a complete homework answer gets one statement-derived hw-… address per heading',
  Array.isArray(anchors) && anchors.length === 3
  && anchors.every((anchor, index) => anchor.headingIndex === index && /^hw-[0-9a-f]{16}$/u.test(anchor.address))
  && new Set(anchors.map(anchor => anchor.address)).size === 3,
  anchors)

const sections = md.split(/(?=^## )/mu)
const reordered = [sections[0], sections[3], sections[1], sections[2]].join('')
const reorderedAnchors = homeworkAnchorsOf(reordered)
ok('section order is not part of a question identity: reordering keeps the same address set',
  JSON.stringify(reorderedAnchors.map(anchor => anchor.address).sort())
    === JSON.stringify(anchors.map(anchor => anchor.address).sort()),
  { before: anchors, after: reorderedAnchors })

const proofChanged = homeworkAnchorsOf(md.replace('第一题证明。', '第一题的新证明。'))
ok('rewriting only a proof keeps the address of the same question',
  JSON.stringify(proofChanged.map(anchor => anchor.address)) === JSON.stringify(anchors.map(anchor => anchor.address)),
  proofChanged)

const headingChanged = homeworkAnchorsOf(md.replace('## 1. 甲', '## 1. 甲（改过标题）'))
ok('changing only a heading title keeps the address (the statement is the identity)',
  JSON.stringify(headingChanged.map(anchor => anchor.address)) === JSON.stringify(anchors.map(anchor => anchor.address)),
  headingChanged)

const statementChanged = homeworkAnchorsOf(md.replace('第一道题的题干。', '完全不同的新题干。'))
ok('a changed statement becomes a different question, not the old address with an old scaffold',
  statementChanged[0].address !== anchors[0].address
  && statementChanged[1].address === anchors[1].address
  && statementChanged[2].address === anchors[2].address,
  { before: anchors, after: statementChanged })

const crlfAnchors = homeworkAnchorsOf(md.replace(/\n/gu, '\r\n'))
ok('CRLF line endings and trailing line whitespace are formatting, not content',
  JSON.stringify(crlfAnchors.map(anchor => anchor.address)) === JSON.stringify(anchors.map(anchor => anchor.address))
  && JSON.stringify(homeworkAnchorsOf(md.replace('第一道题的题干。\n', '第一道题的题干。   \n')).map(anchor => anchor.address))
    === JSON.stringify(anchors.map(anchor => anchor.address)),
  crlfAnchors)

const duplicateMd = [
  '## 甲', '', '::: stmt', '同一道题干。', ':::', '', '::: prf', '证明甲。', ':::', '',
  '## 乙', '', '::: stmt', '同一道题干。', ':::', '', '::: prf', '证明乙。', ':::', '',
].join('\n')
const duplicateAnchors = homeworkAnchorsOf(duplicateMd)
const duplicateSwapped = homeworkAnchorsOf([
  '## 乙', '', '::: stmt', '同一道题干。', ':::', '', '::: prf', '证明乙。', ':::', '',
  '## 甲', '', '::: stmt', '同一道题干。', ':::', '', '::: prf', '证明甲。', ':::', '',
].join('\n'))
ok('two identical statements get distinct deterministic addresses, unchanged by their swap',
  duplicateAnchors.length === 2 && duplicateAnchors[0].address !== duplicateAnchors[1].address
  && JSON.stringify([...duplicateAnchors.map(anchor => anchor.address)].sort())
    === JSON.stringify([...duplicateSwapped.map(anchor => anchor.address)].sort()),
  { duplicateAnchors, duplicateSwapped })

ok('a section without both stmt and prf boxes is not an address-less homework answer',
  homeworkAnchorsOf(md.replace('第一题证明。', '')) === null
  && homeworkAnchorsOf('## 只有标题\n\n正文。\n') === null
  && homeworkAnchorsOf('') === null,
  true)

ok('the sidecar name sits beside the Markdown and is only for Markdown sources',
  homeworkScaffoldNameOf('作业13 解答.md') === '作业13 解答.homework.json'
  && homeworkScaffoldNameOf('作业13 解答.markdown') === '作业13 解答.homework.json'
  && homeworkScaffoldNameOf('作业13 解答.html') === ''
  && homeworkScaffoldNameOf('') === '',
  homeworkScaffoldNameOf('作业13 解答.md'))

const sameSteps = [{ title: '同逻辑第一步', statement: 'SAME_STATEMENT', proof: 'SAME_PROOF' }]
const stepSteps = [{ title: '按逻辑第一步', statement: 'STEP_STATEMENT', proof: 'STEP_PROOF' }]
const newerSame = [{ title: '新的同逻辑第一步', statement: 'NEW_SAME_STATEMENT', proof: 'NEW_SAME_PROOF' }]
const expected = { book: '书', code: 'c02' }
let body = mergeHomeworkScaffold('', expected, {
  address: anchors[0].address, mode: 'same', steps: sameSteps, updatedAt: '2026-12-21T00:00:00.000Z',
})
body = mergeHomeworkScaffold(body, expected, {
  address: anchors[0].address, mode: 'steps', steps: stepSteps, updatedAt: '2026-12-21T00:01:00.000Z',
})
body = mergeHomeworkScaffold(body, expected, {
  address: anchors[0].address, mode: 'same', steps: newerSame, updatedAt: '2026-12-21T00:02:00.000Z',
})
body = mergeHomeworkScaffold(body, expected, {
  address: anchors[1].address, mode: 'same', steps: sameSteps, updatedAt: '2026-12-21T00:03:00.000Z',
})
const parsed = parseHomeworkScaffolds(body, expected)
const parsedJson = JSON.parse(body)
ok('the sidecar is format 1 and records only its book/code and the (address, mode) entries',
  parsedJson.format === HOMEWORK_SCAFFOLD_FORMAT && parsedJson.book === '书' && parsedJson.code === 'c02'
  && Array.isArray(parsedJson.items) && parsedJson.items.length === 3,
  parsedJson)
ok('a same-question same-mode write replaces that entry and keeps the other mode',
  parsed.length === 3
  && parsed.filter(entry => entry.address === anchors[0].address).length === 2
  && parsed.find(entry => entry.address === anchors[0].address && entry.mode === 'same')?.steps[0].statement === 'NEW_SAME_STATEMENT'
  && parsed.find(entry => entry.address === anchors[0].address && entry.mode === 'steps')?.steps[0].statement === 'STEP_STATEMENT',
  parsed)
ok('another question of the same page is kept when one mode is rewritten',
  parsed.find(entry => entry.address === anchors[1].address && entry.mode === 'same')?.steps[0].statement === 'SAME_STATEMENT',
  parsed)

ok('another book/code or a foreign format reads as no break-down',
  parseHomeworkScaffolds(body, { book: '别的书', code: 'c02' }).length === 0
  && parseHomeworkScaffolds(body, { book: '书', code: 'c99' }).length === 0
  && parseHomeworkScaffolds(body.replace('"format": 1', '"format": 2'), expected).length === 0
  && parseHomeworkScaffolds('{bad json', expected).length === 0,
  true)
const dirty = JSON.parse(body)
dirty.items.push({ address: 'thm-exr-1', mode: 'same', steps: sameSteps })
dirty.items.push({ address: anchors[2].address, mode: 'auto', steps: sameSteps })
dirty.items.push({ address: anchors[2].address, mode: 'steps', steps: [] })
dirty.items.push({ address: anchors[2].address, mode: 'steps', steps: [{ title: '坏', statement: '   ', proof: 'x' }] })
dirty.items.push({ address: anchors[2].address, mode: 'same', steps: [{ title: 'x'.repeat(201), statement: '过长标题要丢弃', proof: '' }] })
dirty.items.push({ address: anchors[2].address, mode: 'same', steps: [{ title: '第一位', statement: 'KEEP_FIRST', proof: '' }] })
dirty.items.push({ address: anchors[2].address, mode: 'same', steps: [{ title: '第二位', statement: 'DROP_DUPLICATE', proof: '' }] })
const dirtyParsed = parseHomeworkScaffolds(JSON.stringify(dirty), expected)
ok('foreign addresses, auto mode, empty/over-long-titled steps and duplicate (address, mode) entries are filtered',
  dirtyParsed.length === 4
  && dirtyParsed.some(entry => entry.address === anchors[2].address && entry.mode === 'same' && entry.steps[0].statement === 'KEEP_FIRST')
  && !dirtyParsed.some(entry => entry.mode === 'auto' || entry.address === 'thm-exr-1')
  && !dirtyParsed.some(entry => entry.steps[0].statement === '过长标题要丢弃' || entry.steps[0].statement === 'DROP_DUPLICATE'),
  dirtyParsed)

const goodSteps = homeworkStepsForStorage([{ title: '  第一步  ', statement: '  做一件事。  ', proof: '  因为。  ' }])
ok('a new write requires well-formed steps and trims their fields',
  goodSteps !== null && goodSteps.length === 1 && goodSteps[0].title === '第一步' && goodSteps[0].statement === '做一件事。' && goodSteps[0].proof === '因为。'
  && homeworkStepsForStorage([]) === null
  && homeworkStepsForStorage([{ title: 'x'.repeat(201), statement: '题。', proof: '' }]) === null
  && homeworkStepsForStorage([{ title: '一步', statement: '   ', proof: '' }]) === null
  && homeworkStepsForStorage([{ title: '一步', statement: '题。', proof: 7 }]) === null,
  { goodSteps })

const work = await mkdtemp(join(tmpdir(), 'pdfdesk-homework-scaffold-'))
try {
  const path = join(work, '作业13 解答.homework.json')
  await writeFile(path, body, 'utf8')
  const fromDisk = await readHomeworkScaffolds(path, expected)
  ok('readHomeworkScaffolds reads the same entries from disk', fromDisk.length === 3, fromDisk)
  ok('a missing sidecar reads as no break-down', (await readHomeworkScaffolds(join(work, 'missing.homework.json'), expected)).length === 0, true)
  ok('a broken sidecar reads as no break-down', await (async () => {
    await writeFile(path, '{ not json', 'utf8')
    return (await readHomeworkScaffolds(path, expected)).length === 0
  })(), true)
} finally {
  await rm(work, { recursive: true, force: true })
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`HOMEWORK SCAFFOLD FAILED (${failures})`)
  process.exit(1)
}
console.log('homework scaffold ok')
