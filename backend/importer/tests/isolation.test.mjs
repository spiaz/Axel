// No database, no network, no other writes: static and observed evidence.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CLI, MARK, cli, cliArguments, inputs, leftovers, privateDirectory, readReport, richDocument } from './support.mjs'

const IMPORTER = dirname(CLI)
const PLANNER = fileURLToPath(new URL('../../../apps/planner/mocks/planner-dataset/', import.meta.url))
const FILTER = fileURLToPath(new URL('./tools/deny-network.py', import.meta.url))
const rich = richDocument()
const sources = ['cli.mjs', ...readdirSync(join(IMPORTER, 'src')).map(name => `src/${name}`)]
const read = name => readFileSync(join(IMPORTER, name), 'utf8')

test('static: the importer imports five Node.js modules and its own files', () => {
  const builtins = new Set()
  for (const name of sources) {
    for (const [, from] of read(name).matchAll(/(?:from|import)\s+'([^']+)'/g)) if (!from.startsWith('./')) builtins.add(from)
    // Computed imports exist only for the pinned planner modules.
    assert.equal(/import\(|require\(|process\.binding|getBuiltinModule/.test(read(name)), name === 'src/planner.mjs', name)
  }
  assert.deepEqual([...builtins].sort(), ['node:crypto', 'node:fs', 'node:path', 'node:url', 'node:util'])
  const modules = new Set(['contract.js', 'adapter.js', 'working.mjs'].flatMap(name =>
    [...readFileSync(join(PLANNER, name), 'utf8').matchAll(/from '([^']+)'/g)].map(match => match[1])).filter(name => !name.startsWith('./')))
  assert.deepEqual([...modules].filter(name => !/^node:(fs|path|crypto)$/.test(name)), [])
})

test('static: no apply command, connection setting, SQL text or environment variable', () => {
  for (const name of sources) {
    assert.doesNotMatch(read(name), /postgres(ql)?:\/\/|PGHOST|DATABASE_URL|\bINSERT INTO\b|\bCREATE TABLE\b|node:(net|tls|http|https|dgram|dns|child_process|worker_threads)|\bfetch\(|WebSocket|process\.env/, name)
  }
  const manifest = JSON.parse(read('package.json'))
  assert.ok(!manifest.dependencies && !manifest.devDependencies && !manifest.scripts)
  assert.ok(!readdirSync(IMPORTER).includes('node_modules'))
})

// Every file and directory below a path, with its content and times.
function snapshot(root, skip = () => false) {
  const out = new Map()
  const visit = path => {
    const stat = lstatSync(path, { bigint: true })
    const content = stat.isFile() ? createHash('sha256').update(readFileSync(path)).digest('hex') : ''
    out.set(path, [stat.mode, stat.size, stat.mtimeNs, stat.ctimeNs, content].join(' '))
    if (stat.isDirectory()) for (const name of readdirSync(path)) if (!skip(join(path, name))) visit(join(path, name))
  }
  visit(root)
  return out
}

test('P-04 observed: only the report appears; code, planner, inputs and temporary directory stay as they are', () => {
  const temporary = privateDirectory()
  const home = privateDirectory()
  const paths = inputs({ working: rich })
  const results = join(IMPORTER, 'results')
  const take = () => [IMPORTER, PLANNER, paths.directory, temporary, home].map(path => snapshot(path, entry => entry === results || entry === paths.out))
  const before = take()
  const { status } = cli(cliArguments(paths), { env: { TMPDIR: temporary, HOME: home }, cwd: home })
  assert.equal(status, 0)
  assert.deepEqual(take(), before)
  assert.deepEqual(readdirSync(paths.out), ['report.json'])
})

test('P-04 observed: complete run with Node.js permissions for the named paths only', t => {
  // Inputs and report in separate directories, as in the README.
  const paths = inputs({ working: rich })
  paths.out = privateDirectory()
  paths.report = join(paths.out, 'report.json')
  const permissions = ['--permission', `--allow-fs-read=${IMPORTER}/*`, `--allow-fs-read=${PLANNER}*`, `--allow-fs-read=${paths.directory}/*`, `--allow-fs-read=${paths.out}/*`,
    `--allow-fs-write=${paths.out}/*`]
  const done = cli(cliArguments(paths), { node: permissions })
  assert.equal(done.status, 0, done.stdout + done.stderr.slice(0, 300))
  assert.deepEqual(leftovers(paths.out), [])
  assert.equal(readReport(paths.report).result.outcome, 'accepted')
  const blind = cli(cliArguments({ ...paths, report: join(paths.out, 'second.json') }), { node: permissions.filter(entry => entry !== `--allow-fs-read=${paths.out}/*`) })
  assert.deepEqual([blind.status, blind.stdout.includes('finding not-readable: 1')], [1, true])
  // Control: the same permissions stop child processes and other writes.
  const control = code => spawnSync(process.execPath, [...permissions, '-e', code], { encoding: 'utf8' })
  assert.match(control(`require('fs').writeFileSync(${JSON.stringify(join(paths.directory, 'other'))}, '')`).stderr, /ERR_ACCESS_DENIED/)
  assert.match(control("require('child_process').spawnSync('true')").stderr, /ERR_ACCESS_DENIED/)
  t.diagnostic('write permission: report directory only')
})

const python = spawnSync('python3', ['-I', FILTER, 'true']).status === 0
test('P-04 observed: complete runs while the kernel kills any use of a socket', { skip: !python && 'needs python3 and seccomp on Linux x86-64' }, () => {
  const wrapper = ['python3', '-I', FILTER]
  const paths = inputs({ working: rich })
  const accepted = cli(cliArguments(paths), { wrapper })
  assert.equal(accepted.status, 0)
  const report = join(paths.out, 'verify.json')
  assert.equal(cli(cliArguments({ ...paths, report }, 'verify', ['--accepted-report', paths.report]), { wrapper }).status, 0)
  const refused = inputs({ working: { ...rich, [MARK]: 1 } })
  assert.equal(cli(cliArguments(refused), { wrapper }).status, 2)
  // Control: the filter ends a process that opens any kind of socket.
  for (const code of ["net').connect(9, '127.0.0.1')", `net').connect(${JSON.stringify(join(tmpdir(), 'none.sock'))})`, "dgram').createSocket('udp4').bind()", "net').createServer().listen(0)"]) {
    assert.equal(spawnSync(wrapper[0], [...wrapper.slice(1), process.execPath, '-e', `require('node:${code}`]).signal, 'SIGSYS', code)
  }
})
