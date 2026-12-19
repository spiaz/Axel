// make importer-qualify: runs every dry-run suite and the planner's own tests,
// and keeps the evidence in backend/importer/results/<time>/ (ignored by Git).
// Synthetic data only. No database, no container, no network.
import { run } from 'node:test'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { availableParallelism, release } from 'node:os'
import { basename, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MARK } from './support.mjs'
import { PLANNER_MODULES, RULE_VERSION, TOOL_VERSION } from '../src/constants.mjs'

const here = fileURLToPath(new URL('./', import.meta.url))
const repository = fileURLToPath(new URL('../../../', import.meta.url))
const plannerTests = join(repository, 'apps/planner/mocks/planner-dataset/tests')
const files = directory => readdirSync(directory).filter(name => name.endsWith('.test.mjs')).sort().map(name => join(directory, name))
const started = new Date()
const results = join(here, '../results', started.toISOString().replace(/[-:]/g, '').replace(/\..*/, 'Z'))
mkdirSync(results, { recursive: true, mode: 0o700 })

// Dry-run cases of the qualification plan: each must be named in the title of
// at least one test. This shows that none is forgotten, not that it is complete.
const PLANNED = { V: 8, W: 13, S: 12, L: 16, I: 5, X: 19, C: 9, R: 7, P: 6, 'RC-IMP': 5 }

async function suite(name, paths) {
  const counts = { passed: 0, failed: 0, skipped: 0 }
  const lines = new Map(paths.map(path => [path, []]))
  const titles = []
  const skipped = []
  const events = run({ files: paths, concurrency: Math.min(2, availableParallelism()) })
  // Tests declared by a helper carry the helper's path.
  const add = (data, text) => {
    if (!lines.has(data.file)) lines.set(data.file, [])
    lines.get(data.file).push('  '.repeat(data.nesting) + text)
  }
  const record = (data, state) => {
    if (data.details?.type === 'suite') return
    const outcome = data.skip !== undefined ? 'skipped' : state
    counts[outcome]++
    if (outcome === 'skipped') skipped.push(data.name)
    titles.push(data.name)
    add(data, `${outcome} ${data.name}`)
    if (state === 'failed') add(data, `  ${String(data.details.error?.cause?.message ?? data.details.error?.message).split('\n')[0]}`)
  }
  events.on('test:pass', data => record(data, 'passed'))
  events.on('test:fail', data => record(data, 'failed'))
  events.on('test:diagnostic', data => { if (/^(damage|fault|open columns|write permission)/.test(data.message)) add(data, `note ${data.message}`) })
  events.resume()
  await new Promise((done, fail) => { events.on('end', done); events.on('error', fail) })
  const text = [...lines].filter(([, entries]) => entries.length).map(([path, entries]) => `# ${basename(path ?? 'other')}\n${entries.join('\n')}\n`).join('\n')
  writeFileSync(join(results, `${name}.txt`), text, { mode: 0o600 })
  console.log(`${name}: ${counts.passed} passed, ${counts.failed} failed, ${counts.skipped} skipped`)
  for (const entry of text.matchAll(/^ *failed .*$/gm)) console.log(`  ${entry[0].trim()}`)
  return { ...counts, skippedTests: skipped, titles, text }
}

function covered(titles) {
  const found = new Set()
  for (const title of titles) {
    for (const [, kind, first, last] of title.matchAll(/\b(RC-IMP|[A-Z])-(\d\d)(?: to \1-(\d\d))?/g)) {
      for (let n = Number(first); n <= Number(last ?? first); n++) found.add(`${kind}-${String(n).padStart(2, '0')}`)
    }
  }
  const planned = Object.entries(PLANNED).flatMap(([kind, last]) => Array.from({ length: last }, (_, i) => `${kind}-${String(i + 1).padStart(2, '0')}`))
  return { planned: planned.length, missing: planned.filter(id => !found.has(id)) }
}

const importer = await suite('importer', files(here))
const planner = await suite('planner', files(plannerTests))
const cases = covered(importer.titles)
const sum = (pattern, index) => [...importer.text.matchAll(pattern)].reduce((n, match) => n + (index ? Number(match[index]) : 1), 0)

const digest = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const tree = directory => readdirSync(directory, { withFileTypes: true }).filter(entry => !['results', 'private', '__pycache__'].includes(entry.name))
  .flatMap(entry => (entry.isDirectory() ? tree(join(directory, entry.name)) : entry.isFile() ? [join(directory, entry.name)] : []))
const version = (program, ...args) => spawnSync(program, args, { encoding: 'utf8', cwd: repository }).stdout?.trim() || 'not available'
const passed = importer.failed + planner.failed + importer.skipped + cases.missing.length === 0 && !importer.text.includes(MARK)
const summary = {
  tool: TOOL_VERSION, rules: RULE_VERSION, startedAt: started.toISOString(), seconds: Math.round((Date.now() - started) / 1000),
  environment: { node: process.version, icu: process.versions.icu, unicode: process.versions.unicode, python: version('python3', '--version'), system: `${process.platform} ${release()}` },
  baseCommit: version('git', 'rev-parse', 'HEAD'), plannerModules: PLANNER_MODULES,
  importer: { passed: importer.passed, failed: importer.failed, skipped: importer.skipped, skippedTests: importer.skippedTests },
  planner: { passed: planner.passed, failed: planner.failed, skipped: planner.skipped },
  plannedCases: cases, deliberateDamages: sum(/note damage .*: (\d+) damages/g, 1),
  deliberateFaults: sum(/passed (transformation|behaviour) defect: /g),
  outcome: passed ? 'passed' : 'not passed',
  files: Object.fromEntries(tree(join(here, '..')).sort().map(path => [relative(repository, path), digest(path)]))
}
writeFileSync(join(results, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 })
console.log(`planned cases: ${cases.planned - cases.missing.length} of ${cases.planned} are named in a test title${cases.missing.length ? `; missing: ${cases.missing.join(', ')}` : ''}`)
console.log(`${summary.deliberateDamages} damaged plans and ${summary.deliberateFaults} changed sources found`)
// A skipped test is missing evidence, not a success.
console.log(`importer qualification ${summary.outcome} in ${summary.seconds} s; evidence in ${relative(repository, results)}`)
process.exitCode = passed ? 0 : 1
