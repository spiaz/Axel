import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const previewPath = fileURLToPath(new URL('./', root))

test('original Planner remains byte-identical', () => {
  const bytes = readFileSync(new URL('../planner.html', root))
  assert.equal(createHash('sha256').update(bytes).digest('hex'),
    '840fd5b0217fd3068fbbfe9323b1d9b4b65f29c808eda625a0511a83e949a23b')
})

// Policy. It targets what must never be committed, not where files live:
// directory names such as reference/ or schedules/ are legitimate for code and
// synthetic fixtures. Targeted rules:
//  1. No symbolic link anywhere in the preview tree.
//  2. Only source, style, page and note types may be committed, plus JSON that
//     either declares itself synthetic or is the local package manifest.
//  3. Committed text must carry no private markers.
const CODE_TYPES = new Set(['.js', '.mjs', '.html', '.css', '.md'])
const MANIFEST_KEYS = new Set(['name', 'private', 'type', 'engines'])
const PRIVATE_MARKERS = [
  /[a-z0-9]+[-_]private[/\\]/i,
  /[a-z0-9]+[-_][a-z0-9]+[-_]v\d/i,
  /[/\\](?:home|Users)[/\\][^/\\ ]+[/\\]/i,
  /\x00/
]

export function classify(path, content) {
  const extension = path.slice(path.lastIndexOf('.'))
  if (PRIVATE_MARKERS.some(marker => marker.test(path) || marker.test(content))) return 'private-marker'
  if (CODE_TYPES.has(extension)) return 'ok'
  if (extension === '.json') {
    let value
    try { value = JSON.parse(content) } catch { return 'invalid-json' }
    if (path === 'package.json') {
      const manifest = value && typeof value === 'object' && value.private === true &&
        Object.keys(value).every(key => MANIFEST_KEYS.has(key))
      return manifest ? 'ok' : 'unexpected-manifest'
    }
    return value && value.classification === 'synthetic' ? 'ok' : 'undeclared-data'
  }
  return 'type-not-allowed'
}

test('policy: legitimate code in reference-like folders passes; undeclared data and private markers fail', () => {
  assert.equal(classify('reference/coaches.js', 'export const coaches = []'), 'ok')
  assert.equal(classify('schedules/synthetic-week.json', '{"classification":"synthetic"}'), 'ok')
  assert.equal(classify('registrations/week.json', '{"blocks":[]}'), 'undeclared-data')
  assert.equal(classify('validation/report.csv', 'a,b'), 'type-not-allowed')
  assert.equal(classify('exports/week.pdf', '%PDF'), 'type-not-allowed')
  assert.equal(classify('notes.js', 'const path = "/ho' + 'me/someone/x"'), 'private-marker')
  assert.equal(classify('notes.md', 'sample-' + 'private/archive'), 'private-marker')
  assert.equal(classify('notes.md', 'sample-' + 'export-v2'), 'private-marker')
  assert.equal(classify('package.json', '{"private":true,"type":"module","dependencies":{}}'), 'unexpected-manifest')
  assert.equal(classify('package.json', '{"name":"x","private":true,"type":"module"}'), 'ok')
})

function walk(dir, prefix = '') {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix + entry.name
    const url = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir)
    if (entry.isSymbolicLink()) files.push({ path, link: true })
    else if (entry.isDirectory()) files.push(...walk(url, path + '/'))
    else files.push({ path, link: false, url })
  }
  return files
}

test('working tree: no symbolic links, and every file that Git would commit follows the policy', () => {
  const everything = walk(new URL('./', root))
  assert.deepEqual(everything.filter(file => file.link).map(file => file.path), [])
  for (const file of everything) assert.ok(lstatSync(file.url).isFile(), file.path)
  const candidates = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '.'],
    { cwd: previewPath, encoding: 'utf8' }).split('\0').filter(Boolean)
  for (const path of candidates) {
    const content = readFileSync(new URL(path, root), 'utf8')
    assert.equal(classify(path, content), 'ok', 'Policy rejects ' + path)
  }
})

test('Git index: tracked preview files are regular, non-executable blobs that follow the policy', () => {
  const git = (...args) => execFileSync('git', args, { cwd: previewPath, encoding: 'utf8' })
  for (const record of git('ls-files', '--stage', '-z', '--', '.').split('\0').filter(Boolean)) {
    const [meta, path] = record.split('\t')
    const [mode, hash] = meta.split(' ')
    assert.equal(mode, '100644', path)
    assert.equal(classify(path, git('cat-file', 'blob', hash)), 'ok', path)
  }
})

test('ignore rules: private outputs are ignored; synthetic fixture names are not', () => {
  const ignored = path => {
    const { status } = spawnSync('git', ['check-ignore', '--no-index', '-q', '--', path], { cwd: previewPath })
    assert.ok(status === 0 || status === 1, 'Cannot check ignore rule for ' + path)
    return status === 0
  }
  for (const path of ['private/example.json', 'exports/report.csv', 'test-results/demo.png',
    'sample-dataset.json', 'sample-working.json', 'sample-working.json.bak', 'sample-working-demo.json',
    'sample-working.json.bak.random.tmp', 'secrets/code', 'nested/sample-' + 'private/input.csv',
    'capture.har', 'archive.zip', 'sample-' + 'export-v2/notes.txt', 'private/schedules/week.json']) {
    assert.ok(ignored(path), 'Expected ignored: ' + path)
  }
  for (const path of ['schedules/synthetic-week.json', 'registrations/synthetic.json', 'reference/coaches.js',
    '../../../glisse/tests/planner-working-synthetic.json', '../../../glisse/tests/planner-dataset-example.json']) {
    assert.ok(!ignored(path), 'Legitimate path must not be ignored: ' + path)
  }
})
