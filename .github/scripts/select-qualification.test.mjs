// Tests of the selection logic with synthetic lists of changed files. No git, no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { classify, parse, plain, select } from './select-qualification.mjs'

const ALL = { planner: true, importer: true, database: true, database_qualification: true }
const NO = { planner: false, importer: false, database: false, database_qualification: false }
const jobs = result => ({ planner: result.planner, importer: result.importer, database: result.database, database_qualification: result.database_qualification })
const check = (lines, expected, full = false) => {
  const result = select(lines)
  assert.deepEqual(jobs(result), expected, JSON.stringify(lines))
  assert.equal(result.full, full, JSON.stringify(lines))
}

test('documentation only selects no job', () => {
  check(['M\tREADME.md', 'A\tspecs/new.md', 'M\tideas/observability.md', 'M\tAGENTS.md', 'M\tbackend/docs/identity-rollout.md', 'M\tbackend/README.md'], NO)
})

test('documentation exemption is by format: only Markdown, and only where it is documentation', () => {
  check(['A\tspecs/sub/deep/new.md', 'M\tideas/a.md', 'D\tbackend/docs/old.md'], NO)
  for (const path of ['specs/data.json', 'specs/query.sql', 'specs/run.sh', 'specs/diagram.png', 'specs/page.html', 'specs/a.yaml', 'specs/a.mjs', 'specs/noextension',
    'ideas/a.txt', 'ideas/a.MD', 'ideas/a.md.bak', 'ideas/.md', 'ideas/sub/.md', 'backend/docs/a.sql', 'backend/docs/a.json', 'backend/docs/Makefile',
    'specs/a.md/b', 'README.md.txt', 'docs/README.md', 'backend/README.txt', 'AGENTS.markdown']) {
    check([`M\t${path}`], ALL, true)
  }
  // Markdown under a code directory belongs to that code: the Planner boundary scans it, the importer README is part of its tree.
  check(['M\tbackend/importer/README.md'], { ...NO, importer: true })
  check(['M\tbackend/migrations/README.md'], { ...NO, importer: true, database: true, database_qualification: true })
  check(['M\tapps/planner/mocks/planner-dataset/README.md'], { ...NO, planner: true, importer: true })
  // A Markdown file renamed to another format, or the reverse, is not documentation only.
  check(['R100\tspecs/a.md\tspecs/a.json'], ALL, true)
  check(['R100\tspecs/a.json\tspecs/a.md'], ALL, true)
  // A type change (file <-> symbolic link) is never trusted, even for a Markdown file.
  check(['T\tspecs/a.md'], ALL, true)
})

test('Planner and PDF recipe changes select the Planner and the importer, which pins Planner modules', () => {
  const expected = { ...NO, planner: true, importer: true }
  check(['M\tapps/planner/mocks/planner-dataset/print.js'], expected)
  check(['M\tapps/planner/mocks/planner-dataset/qualification/pdf-recipe.mjs'], expected)
  check(['M\tapps/planner/README.md'], expected)
  check(['M\tapps/glisse/README.md'], expected)
})

test('importer changes select the importer only', () => {
  check(['M\tbackend/importer/src/files.mjs', 'M\tbackend/importer/tests/cli.test.mjs'], { ...NO, importer: true })
})

test('migrations select the importer (schema test) and both database jobs', () => {
  check(['M\tbackend/migrations/M05_planning.up.sql'], { ...NO, importer: true, database: true, database_qualification: true })
  check(['M\tbackend/checks/hosting.sql'], { ...NO, importer: true, database: true, database_qualification: true })
})

test('database tooling selects the database jobs only', () => {
  check(['M\ttests/integration/db/run.sh'], { ...NO, database: true, database_qualification: true })
  check(['M\tcompose.yaml'], { ...NO, database: true, database_qualification: true })
  check(['M\ttests/integration/smoke.sql'], { ...NO, database: true, database_qualification: true })
})

test('CI, qualification tooling and uncategorised files select everything', () => {
  for (const path of ['.github/workflows/ci.yml', '.github/scripts/select-qualification.mjs', '.github/CODEOWNERS', 'Makefile', '.gitignore', '.env.example', '.gitmodules',
    'package.json', 'backend/other/file.sql', 'backend/importer', 'apps', 'tests/other.sh', 'README.markdown', 'docs/a.md', 'Apps/planner/a.js', 'specs']) {
    check([`M\t${path}`], ALL, true)
  }
})

test('mixed changes select the union', () => {
  check(['M\tREADME.md', 'M\tbackend/importer/src/run.mjs'], { ...NO, importer: true })
  check(['M\tapps/planner/mocks/planner-dataset/app.js', 'M\ttests/integration/db/run.sh'], ALL)
  check(['M\tspecs/a.md', 'M\tbackend/migrations/M01_foundation.up.sql', 'M\tapps/planner/mocks/planner.html'], ALL)
  check(['M\tbackend/importer/src/run.mjs', 'M\tMakefile'], ALL, true)
})

test('deletions are classified like modifications, including a deleted unknown file', () => {
  check(['D\tbackend/migrations/M11_person.up.sql'], { ...NO, importer: true, database: true, database_qualification: true })
  check(['D\tapps/planner/mocks/planner-dataset/print.js'], { ...NO, planner: true, importer: true })
  check(['D\tspecs/old.md'], NO)
  check(['D\tsomething/unknown.txt'], ALL, true)
})

test('renames check both the old and the new path', () => {
  // Documentation moved into the Planner and the reverse.
  check(['R100\tspecs/a.md\tapps/planner/a.md'], { ...NO, planner: true, importer: true })
  check(['R090\tapps/planner/a.md\tspecs/a.md'], { ...NO, planner: true, importer: true })
  // Moved out of a qualified area into an unknown one, and into a qualified area from an unknown one.
  check(['R100\tbackend/migrations/M01_foundation.up.sql\tarchive/M01.sql'], ALL, true)
  check(['R100\tarchive/M01.sql\tbackend/migrations/M01_foundation.up.sql'], ALL, true)
  // A copy lists its source too.
  check(['C100\tspecs/a.md\tbackend/importer/a.md'], { ...NO, importer: true })
  // Importer to migrations.
  check(['R100\tbackend/importer/a.sql\tbackend/migrations/a.sql'], { ...NO, importer: true, database: true, database_qualification: true })
})

test('uncertainty selects everything: empty list, unreadable lines, odd paths, other events', () => {
  check([], ALL, true)
  check([''], ALL, true)
  check(['specs/a.md'], { ...NO }) // bare path list is accepted
  for (const line of ['X\tspecs/a.md', 'M', 'M\t', 'M\tspecs/a.md\textra', 'R100\tspecs/a.md', 'U\tspecs/a.md', 'MM\tspecs/a.md', 'M\t"specs/\\303\\251.md"',
    'M\tspecs/../apps/a.js', 'M\t/specs/a.md', 'M\tspecs//a.md', 'M\t./specs/a.md', 'M\tspecs\\a.md', 'M\tspecs/a\u0000.md', 'M\tspecs/ ']) {
    assert.equal(select([line]).full, true, JSON.stringify(line))
  }
  for (const event of ['push', 'workflow_dispatch', 'schedule', 'merge_group', undefined, '']) {
    const result = select(['M\tREADME.md'], event === undefined ? 'push' : event)
    assert.deepEqual([result.full, jobs(result)], [true, ALL], String(event))
  }
})

test('one uncategorised file in a long documentation list still selects everything', () => {
  const lines = Array.from({ length: 300 }, (_, i) => `M\tspecs/file-${i}.md`)
  check(lines, NO)
  check([...lines, 'A\tnotes.txt'], ALL, true)
})

test('classify and plain', () => {
  assert.equal(classify('backend/importer/src/files.mjs').name, 'importer')
  assert.equal(classify('backend/importer-extra/a.js'), null)
  assert.equal(classify('apps-extra/a.js'), null)
  assert.equal(classify('specs'), null)
  assert.equal(classify('README.md.bak'), null)
  assert.equal(plain('a/b.txt'), true)
  assert.equal(plain(''), false)
  assert.equal(plain(42), false)
  assert.deepEqual(parse(['M\ta', 'R100\tb\tc']).paths, ['a', 'b', 'c'])
})

test('the command line writes GITHUB_OUTPUT lines and falls back to full on a push', () => {
  const script = fileURLToPath(new URL('./select-qualification.mjs', import.meta.url))
  const run = (input, ...args) => execFileSync(process.execPath, [script, ...args], { input, encoding: 'utf8' }).trim().split('\n')
  assert.deepEqual(run('M\tspecs/a.md\n'), ['full=false', 'planner=false', 'importer=false', 'database=false', 'database_qualification=false', 'reason=documentation'])
  assert.equal(run('M\tspecs/a.md\n', '--event', 'push')[0], 'full=true')
  assert.equal(run('')[0], 'full=true')
})

// Static guard on the workflow: a job added later must not escape the selection and the gate.
test('workflow: every job depends on select, and the gate waits for every other job', () => {
  const text = readFileSync(new URL('../workflows/ci.yml', import.meta.url), 'utf8')
  const body = text.slice(text.indexOf('\njobs:\n'))
  const names = [...body.matchAll(/^  ([a-z][a-z-]*):\n/gm)].map(match => match[1])
  assert.deepEqual([...names].sort(), ['database', 'database-qualification', 'gate', 'importer', 'planner', 'select'])
  const section = name => { const start = body.indexOf(`\n  ${name}:\n`); const next = names[names.indexOf(name) + 1]; return body.slice(start, next ? body.indexOf(`\n  ${next}:\n`) : undefined) }
  for (const name of names.filter(name => name !== 'select' && name !== 'gate')) assert.match(section(name), /\n    needs: select\n/, name)
  const gate = section('gate').match(/\n    needs: \[([^\]]*)\]/)[1].split(',').map(name => name.trim()).sort()
  assert.deepEqual(gate, names.filter(name => name !== 'gate').sort())
  assert.match(body, /set -euo pipefail/)
  assert.match(text, /\n  workflow_dispatch:\n/)
})
