/** Generated guide-card text must not print the JSON field name as content. */
import { stripGuideTextLabel } from '../src/host/note-cards.js'
import { projectNoteDocument } from '../src/host/note-projection.js'

let failures = 0
function ok(name, value) {
  console.log(`${value ? 'PASS' : 'FAIL'}  ${name}`)
  if (!value) failures += 1
}
ok('plain text： lead is removed', stripGuideTextLabel('text： 考虑如下自治系统。') === '考虑如下自治系统。')
ok('ascii and bold-wrapped labels are removed', stripGuideTextLabel('**text：** 考虑如下自治系统。') === '考虑如下自治系统。'
  && stripGuideTextLabel('**text**: 正文') === '正文' && stripGuideTextLabel('text: body') === 'body')
ok('content mentioning the word later is untouched', stripGuideTextLabel('这里的 text：是字段名本身。') === '这里的 text：是字段名本身。')
ok('leading whitespace before the accidental label is tolerated', stripGuideTextLabel('\n  text： 真正正文') === '真正正文')
ok('bold around only the word (the model variant **text**：) is removed',
  stripGuideTextLabel('**text**： 研究自治系统。') === '研究自治系统。'
  && stripGuideTextLabel('**text**：\n第二行。') === '第二行。')
ok('a chapter guide rendered directly no longer prints its transport label',
  (() => {
    const source = {
      sections: [{ id: 's-1', number: '1', title: '集合', page: 1, order: 0 }],
      theorems: [], proofs: [], figures: [], tables: [],
    }
    const notebook = {
      format: 1, version: 1, book: '书', code: 'c01', updatedAt: 1,
      cards: [{
        id: 'card-s-1', address: 's-1', kind: 'guide', hidden: false, deletedAt: null,
        blocks: [{ id: 'b1', type: 'guide-card', text: '**text**：这是正文。' }],
      }],
    }
    const markdown = projectNoteDocument(notebook, source, { view: 'full', skeleton: true }).markdown
    return markdown.includes('> 这是正文。') && !markdown.includes('**text**')
  })())
if (failures > 0) process.exitCode = 1
