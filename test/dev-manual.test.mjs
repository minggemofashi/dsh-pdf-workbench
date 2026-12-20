/**
 * The dev-manual tree stays navigable, lean at the two human entry points,
 * and linked to the case/feature cards.
 *
 *   node test/dev-manual.test.mjs
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) { console.log(`PASS  ${name}`); return }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manual = join(repo, 'docs', 'dev-manual')
const manualRel = path => relative(manual, path).split(sep).join('/')
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => (
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  ))
}
const markdown = walk(manual).filter(file => file.endsWith('.md'))
const entries = ['README.md', 'common-bugs.md', 'feature-paths.md']
ok('the dedicated manual folder has both human entry files plus README',
  entries.every(name => existsSync(join(manual, name))))
const oldRootDocsGone = !existsSync(join(repo, 'docs', 'COMMON-BUGS.md')) && !existsSync(join(repo, 'docs', 'FEATURE-PATHS.md'))
ok('old docs-root manuals were moved (not duplicated) into docs/dev-manual', oldRootDocsGone)

const linkErrors = []
for (const file of markdown) {
  const text = readFileSync(file, 'utf8')
  for (const match of text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    const href = match[1].trim().replace(/^<|>$/g, '')
    if (href === '' || href.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue
    const pathOnly = href.split('#')[0]
    let target
    try { target = resolve(dirname(file), decodeURIComponent(pathOnly)) } catch { linkErrors.push([manualRel(file), href, 'decode']); continue }
    if (!target.startsWith(manual + sep)) { linkErrors.push([manualRel(file), href, 'outside manual tree']); continue }
    if (!existsSync(target)) linkErrors.push([manualRel(file), href, 'missing'])
  }
}
ok('every relative link in the manual tree resolves to an existing file inside the tree', linkErrors.length === 0, linkErrors)

const commonText = readFileSync(join(manual, 'common-bugs.md'), 'utf8')
const featureText = readFileSync(join(manual, 'feature-paths.md'), 'utf8')
const caseFiles = markdown.filter(file => manualRel(file).startsWith('cases/'))
const featureFiles = markdown.filter(file => manualRel(file).startsWith('features/'))
ok('every case card is linked from the human common-bugs entry',
  caseFiles.length >= 18 && caseFiles.every(file => commonText.includes(`cases/${manualRel(file).slice('cases/'.length)}`)),
  caseFiles.map(manualRel))
ok('every feature card is linked from the human feature-paths entry',
  featureFiles.length >= 12 && featureFiles.every(file => featureText.includes(`features/${manualRel(file).slice('features/'.length)}`)),
  featureFiles.map(manualRel))
ok('the two human entries stay short enough to read (common <= 130 lines, feature paths <= 160, README <= 110)',
  readFileSync(join(manual, 'common-bugs.md'), 'utf8').split(/\r?\n/u).length <= 130
  && featureText.split(/\r?\n/u).length <= 160
  && readFileSync(join(manual, 'README.md'), 'utf8').split(/\r?\n/u).length <= 110)
ok('every case card keeps symptom, root cause and regression sections',
  caseFiles.every(file => {
    const text = readFileSync(file, 'utf8')
    return /## (现场|历史|三类现场)/u.test(text) && /## 根因/u.test(text) && /## .*防回归|## 防回归|## 关键测试|## 规则/u.test(text)
  }), caseFiles.map(manualRel))
const agents = readFileSync(join(repo, 'AGENTS.md'), 'utf8')
const role = readFileSync(join(repo, 'docs', 'roles', 'programmer.md'), 'utf8')
ok('AGENTS and the programmer role point at the two dev-manual entries and require updating the tree',
  agents.includes('docs/dev-manual/common-bugs.md') && agents.includes('docs/dev-manual/feature-paths.md')
  && agents.includes('docs/dev-manual/README.md') && role.includes('docs/dev-manual/common-bugs.md')
  && role.includes('docs/dev-manual/feature-paths.md'))
const readmeText = readFileSync(join(manual, 'README.md'), 'utf8')
const checklistText = readFileSync(join(manual, 'workflows', 'feature-parity-checklist.md'), 'utf8')
ok('the mandatory user-question rule covers AGENTS, the programmer role, both human entries, README and the checklist',
  agents.includes('手册冲突必问') && agents.includes('等用户明确裁决后再继续')
  && role.includes('手册冲突必问') && role.includes('等用户明确裁决')
  && readmeText.includes('手册矛盾必问用户') && readmeText.includes('位置**：手册文件 + 小节/条目')
  && commonText.includes('手册矛盾必问') && featureText.includes('手册矛盾必问')
  && checklistText.includes('手册矛盾必问') && checklistText.includes('得到裁决前不要改代码或手册'))
const ids = caseFiles.map(file => /^CB-(\d+)/u.exec(manualRel(file).slice('cases/'.length))?.[1]).filter(Boolean)
ok('case ids are unique and gap-free from CB-01 onward',
  ids.length === caseFiles.length && [...new Set(ids)].length === ids.length
  && ids.map(Number).sort((a, b) => a - b).every((value, index) => value === index + 1), ids)

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.log(`DEV MANUAL FAILED (${failures})`)
  process.exit(1)
}
console.log('dev manual ok')
