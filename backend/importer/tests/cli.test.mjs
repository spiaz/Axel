// The real command line, in its own process: identity, acceptance, files,
// reports, diagnostics and interruption (cases I, R, P, X-01 to X-03,
// RC-IMP-01 and RC-IMP-03).
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, chmodSync, copyFileSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CLI, GOLDEN, MARK, clean, cli, cliArguments, defaultProfile, inputs, leftovers, plannerDocument, privateDirectory, readReport, richDocument, richSource, start
} from './support.mjs'
import { run } from '../src/run.mjs'
import { canonicalSha256 } from '../src/json.mjs'
import { readPrivateFile } from '../src/files.mjs'

const rich = richDocument()
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
// Runs the command line; checks that no output holds private text.
function execute(paths, { command = 'dry-run', extra = [], ...options } = {}) {
  const done = cli(cliArguments(paths, command, extra), options)
  let report = null
  try { report = readFileSync(paths.report, 'utf8') } catch { /* not every run writes one */ }
  for (const text of [done.stdout, done.stderr, report ?? '']) assert.ok(!text.includes(MARK), 'private text in an output')
  assert.ok(!(done.stdout + done.stderr).includes(paths.directory), 'path in the console output')
  assert.deepEqual(leftovers(paths.out), [])
  return { ...done, report: report && JSON.parse(report) }
}
const codes = report => report.findings.map(entry => entry.code)
const next = paths => ({ ...paths, report: join(paths.out, `report-${readdirSync(paths.out).length}.json`) })

test('I-01 I-02 separate processes, locales, time zones and directories give one result', () => {
  const paths = inputs({ working: rich })
  const environments = [{}, {}, { LC_ALL: 'C' }, { LC_ALL: 'en_US.UTF-8', LANG: 'en_US.UTF-8' }, { LC_ALL: 'tr_TR.UTF-8', LANG: 'tr_TR.UTF-8' },
    { TZ: 'Pacific/Kiritimati' }, { TZ: 'America/St_Johns', LC_ALL: 'fr_CH.UTF-8' }, { NODE_ENV: 'production' }]
  const results = environments.map((env, index) => {
    const { status, report } = execute(next(paths), { env, cwd: index % 2 ? tmpdir() : '/' })
    assert.equal(status, 0)
    return canonicalSha256(report.result)
  })
  assert.equal(new Set(results).size, 1)
})

// Other key order and white space; the planner itself reads `fields` and
// `span` in order, so these two keep theirs.
function reordered(value, key) {
  if (Array.isArray(value)) return value.map(entry => reordered(entry))
  if (value === null || typeof value !== 'object') return value
  const entries = Object.entries(value).map(([name, entry]) => [name, reordered(entry, name)])
  return Object.fromEntries(['fields', 'span'].includes(key) ? entries : entries.reverse())
}

test('I-03 I-04 RC-IMP-01 other formatting: other files, same plan, other acceptance', () => {
  const first = execute(inputs({ working: rich }))
  const compact = JSON.stringify(reordered(rich)).replaceAll('SYN-A1', 'SYN\\u002dA1')
  const second = execute(inputs({ working: compact, dataset: JSON.stringify(reordered(rich.source), null, '\t') }))
  assert.deepEqual([first.status, second.status], [0, 0])
  const [a, b] = [first.report.result.binding, second.report.result.binding]
  assert.notEqual(a.working.sha256, b.working.sha256)
  assert.notEqual(a.dataset.sha256, b.dataset.sha256)
  assert.equal(a.planSha256, b.planSha256)
  assert.equal(first.report.result.extraction.canonicalSha256, second.report.result.extraction.canonicalSha256)
  // I-59: the new bytes are a new archival obligation.
  assert.notEqual(a.archivalSha256, b.archivalSha256)
  assert.notEqual(first.report.result.acceptanceSha256, second.report.result.acceptanceSha256)
})

test('RC-IMP-01 what changes the plan and what changes only the acceptance', () => {
  const base = execute(inputs({ working: rich })).report.result
  const changed = (options, purpose) => {
    const paths = inputs({ working: rich, ...options })
    const args = cliArguments(paths)
    if (purpose) args[args.indexOf('initial')] = purpose
    assert.equal(cli(args).status, 0)
    const { binding, acceptanceSha256 } = readReport(paths.report).result
    return [binding.planSha256 !== base.binding.planSha256, acceptanceSha256 !== base.acceptanceSha256]
  }
  assert.deepEqual(changed({ profile: JSON.stringify(reordered(defaultProfile())) }), [false, false], 'profile with other formatting')
  assert.deepEqual(changed({}, 'final'), [false, true], 'purpose')
  for (const profile of [
    { ...defaultProfile(), organisation: { code: 'SYN-ORG', name: 'Other' } }, { ...defaultProfile(), skaterLabelForm: 'source' },
    { ...defaultProfile(), affiliationStart: { rule: 'date', date: '2031-01-01' } }, { ...defaultProfile(), season: { startsOn: '2031-08-01', endsOn: null } }
  ]) assert.deepEqual(changed({ profile }), [true, true], 'profile value')
  const comment = structuredClone(rich)
  comment.activities.at(-1).fields.comment += '.'
  assert.deepEqual(changed({ working: comment }), [true, true], 'hidden comment')
  // A stale copied list is never read by the planner: same content, new bytes.
  const stale = structuredClone(rich)
  delete stale.activities.find(row => row.participantItems && row.copiedParticipants).copiedParticipants
  stale.activities.find(row => row.participantItems && !row.copiedParticipants && row.origin === null && !row.copiedFrom && !row.splitFrom)
  assert.deepEqual(changed({ working: stale })[1], true, 'dropped key')
  const label = structuredClone(rich)
  label.source.schedules[0].blocks[0].activities[1].participants[1].label = 'archive only'
  assert.deepEqual(changed({ working: label }), [true, true], 'archive-only source text changes the extraction')
})

test('I-05 E-08 a dataset that differs from the embedded source is refused', () => {
  const dataset = structuredClone(rich.source)
  dataset.reference.skaters.reverse()
  const { status, report } = execute(inputs({ working: rich, dataset }))
  assert.deepEqual([status, codes(report), report.result], [2, ['source-mismatch'], null])
})

test('RC-IMP-01 an accepted report is confirmed only by the same evidence', async t => {
  const paths = inputs({ working: rich })
  assert.equal(execute(paths).status, 0)
  const accepted = readReport(paths.report)
  const verify = (report, { change = {}, purpose } = {}) => {
    const evidence = paths.write(`accepted-${readdirSync(paths.directory).length}.json`, report)
    const target = next({ ...paths, ...change })
    const args = cliArguments(target, 'verify', ['--accepted-report', evidence])
    if (purpose) args[args.indexOf('initial')] = purpose
    const done = cli(args)
    const text = readFileSync(target.report, 'utf8')
    assert.ok(!text.includes(MARK) && !done.stdout.includes(MARK))
    return [done.status, JSON.parse(text).findings.map(({ code, path }) => `${code} ${path}`)]
  }
  const edit = change => { const report = structuredClone(accepted); change(report); return report }
  const resealed = change => edit(report => { change(report.result.binding); report.result.acceptanceSha256 = canonicalSha256(report.result.binding) })
  await t.test('unchanged', () => assert.deepEqual(verify(accepted), [0, []]))
  await t.test('changed count', () => assert.deepEqual(verify(edit(r => { r.result.counts.tables.activity++ })), [3, ['accepted-report-differs counts']]))
  await t.test('changed check', () => assert.deepEqual(verify(edit(r => { r.result.checks[0].failures = 1 })), [3, ['accepted-report-differs checks']]))
  await t.test('changed digest', () =>
    assert.deepEqual(verify(edit(r => { r.result.acceptanceSha256 = '0'.repeat(64) })), [3, ['acceptance-digest-wrong accepted-report']]))
  await t.test('changed binding', () => assert.deepEqual(verify(edit(r => { r.result.binding.purpose = 'final' })), [3, ['acceptance-digest-wrong accepted-report']]))
  for (const key of ['planSha256', 'profileSha256', 'archivalSha256', 'toolVersion', 'ruleVersion', 'implementationSha256', 'purpose']) {
    await t.test(`changed ${key}, with a new digest`, () => {
      const [status, findings] = verify(resealed(binding => { binding[key] = `${binding[key]}x` }))
      assert.deepEqual([status, findings], [3, ['accepted-report-differs acceptanceSha256', `accepted-report-differs binding.${key}`]])
    })
  }
  await t.test('added key', () => assert.deepEqual(verify(edit(r => { r.result[`${MARK}key`] = MARK })), [3, ['accepted-report-differs <other>']]))
  await t.test('other outcome', () => assert.deepEqual(verify(edit(r => { r.result.outcome = 'verification-failed' })), [2, ['not-an-accepted-report accepted-report']]))
  // IR-01: these files hold nothing that could be compared.
  for (const value of ['null', 'false', '0', '""', '[]', '{}', 'true']) {
    await t.test(`IR-01 ${value}`, () => assert.deepEqual(verify(value), [2, ['not-an-accepted-report accepted-report']]))
  }
  // IR-03: the parts around the result.
  for (const [name, change] of Object.entries({
    'run status': r => { r.run.status = 3 }, 'run outcome': r => { r.run.outcome = 'mismatch' }, 'run command': r => { r.run.command = 'verify' },
    'added key in run': r => { r.run.approvedBy = MARK }, 'added key': r => { r.approvedBy = MARK }, findings: r => { r.findings = [{ code: MARK, path: MARK }] },
    'number of findings': r => { r.findingsTotal = 1 }, 'missing warnings': r => { delete r.warnings }, format: r => { r.format = MARK }
  })) await t.test(`IR-03 ${name}`, () => assert.deepEqual(verify(edit(change)), [2, ['not-an-accepted-report accepted-report']]))
  await t.test('IR-03 file hashes', () =>
    assert.deepEqual(verify(edit(r => { r.files.working.sha256 = '0'.repeat(64) })), [3, ['accepted-report-differs files']]))
  await t.test('IR-03 the report of a failed or of a successful verification', () => {
    const run = (report, extra) => { const target = { ...paths, report }; return cli(cliArguments(target, 'verify', ['--accepted-report', extra])).status }
    const wrong = paths.write('wrong.json', edit(r => { r.result.counts.tables.activity++ }))
    const [failedReport, goodReport] = [join(paths.out, 'failed.json'), join(paths.out, 'good.json')]
    assert.equal(run(failedReport, wrong), 3)
    assert.equal(run(join(paths.out, 'after-failed.json'), failedReport), 2)
    assert.equal(run(goodReport, paths.report), 0)
    assert.equal(run(join(paths.out, 'after-good.json'), goodReport), 0)
  })
  await t.test('other purpose', () => {
    const [status, findings] = verify(accepted, { purpose: 'final' })
    assert.equal(status, 3)
    assert.ok(findings.includes('accepted-report-differs binding.purpose'))
  })
  await t.test('other profile', () => {
    const profile = paths.write('profile-2.json', { ...defaultProfile(), section: { code: 'SYNTHETIC', name: 'Other' } })
    const [status, findings] = verify(accepted, { change: { profile } })
    assert.equal(status, 3)
    assert.ok(findings.includes('accepted-report-differs binding.profileSha256') && findings.includes('accepted-report-differs binding.planSha256'))
  })
  await t.test('other bytes, same content', () => {
    const working = paths.write('working-2.json', JSON.stringify(rich))
    const [status, findings] = verify(accepted, { change: { working } })
    assert.equal(status, 3)
    assert.ok(findings.includes('accepted-report-differs binding.working') && !findings.includes('accepted-report-differs binding.planSha256'))
  })
})

function golden() {
  const paths = inputs({
    dataset: readFileSync(join(GOLDEN, 'dataset.json')), working: readFileSync(join(GOLDEN, 'working.json')), profile: readFileSync(join(GOLDEN, 'profile.json'))
  })
  return { paths, diagnostic: JSON.parse(readFileSync(join(GOLDEN, 'structure-report.json'), 'utf8')) }
}

test('RC-IMP-04 I-47 R-04 R-05 a structure diagnostic of the same files', async t => {
  const outcome = (change, flag = '--structure-report') => {
    const { paths, diagnostic } = golden()
    change(diagnostic, paths)
    const { status, report } = execute(paths, { extra: [flag, paths.write('diagnostic.json', diagnostic)] })
    const result = flag === '--structure-report' ? report.result?.structureDiagnostic : report.result?.historicalDiagnostic
    return { ...result, status, codes: codes(report), result: report.result }
  }
  await t.test('equal figures', () => {
    const { status, result, differences, compared } = outcome(() => {})
    assert.deepEqual([status, differences], [0, []])
    assert.ok(compared > 40)
    assert.notEqual(result.binding.structureReportSha256, null)
  })
  for (const [name, change] of Object.entries({
    rows: d => { d.working.rows++ }, comments: d => { d.working.comments.nonEmpty = 9 }, 'week 1, blocks': d => { d.embeddedSource.weeks[0].blocks-- },
    'list states, coaches': d => { d.working.effectiveListStates.coaches.none++ }, 'template items': d => { d.working.templates.itemsPerTemplate = [2] }
  })) {
    await t.test(`different figure: ${name}`, () => {
      const { status, differences } = outcome(change)
      assert.deepEqual([status, differences], [3, [name]])
    })
  }
  await t.test('diagnostic of other files', () => assert.deepEqual(outcome(d => { d.files.working.sha256 = 'f'.repeat(64) }).codes, ['structure-report-of-other-files']))
  await t.test('diagnostic that did not pass', () => assert.deepEqual(outcome(d => { d.integrity.allPass = false }).codes, ['structure-report-not-passing']))
  await t.test('not a diagnostic', () => assert.deepEqual(outcome(d => { d.tool = MARK }).codes, ['diagnostic-not-recognised']))
  await t.test('historical diagnostic: information only', () => {
    const { status, differences, sameFiles, result } = outcome(d => { d.files.working.sha256 = 'f'.repeat(64); d.working.rows = 306 }, '--historical-report')
    assert.deepEqual([status, differences, sameFiles, result.structureDiagnostic.status], [0, ['rows'], false, 'not-supplied'])
  })
})

test('R-03 expected file hashes', () => {
  const paths = inputs({ working: rich })
  const right = execute(paths, { extra: ['--expect-dataset-sha256', hash(paths.dataset), '--expect-working-sha256', hash(paths.working)] })
  assert.equal(right.status, 0)
  const wrong = execute(next(paths), { extra: ['--expect-working-sha256', '0'.repeat(64)] })
  assert.deepEqual([wrong.status, codes(wrong.report)], [2, ['file-hash-differs']])
})

test('R-01 counts of the report equal a separate count of the file', () => {
  const { report } = execute(inputs({ working: rich }))
  const weeks = [...rich.source.schedules.map(week => week.week), ...rich.drafts.map(week => week.code)]
  assert.deepEqual(report.result.counts.weeks.map(week => [week.week, week.activities, week.cancelled, week.replaced, week.withComment]), weeks.map(code => {
    const rows = rich.activities.filter(row => row.fields.week === code)
    return [code, rows.length, rows.filter(row => row.cancelled).length, rows.filter(row => row.replacedBy).length, rows.filter(row => row.fields.comment).length]
  }))
  assert.deepEqual(report.result.distinctions, { U1: 1, U4: 3, U5: 14, U6: 14, U7: 2, U8: 1, U10: 2, U11: 1 })
})

test('R-06 R-07 the report is new, private and complete', () => {
  const paths = inputs({ working: rich })
  const { report } = execute(paths)
  assert.equal(statSync(paths.report).mode & 0o777, 0o600)
  assert.deepEqual(Object.keys(report), ['format', 'run', 'files', 'findings', 'findingsTotal', 'warnings', 'result'])
  const text = JSON.stringify(report)
  for (const row of rich.activities) assert.ok(!text.includes(row.id))
  assert.doesNotMatch(text, /SKA-|COA-|GRP-|RES-|W1-/)
  const before = hash(paths.report)
  const again = cli(cliArguments(paths))
  assert.deepEqual([again.status, again.stdout.includes('report-exists'), hash(paths.report)], [1, true, before])
  // A symbolic link in the place of the report is not followed.
  const target = join(paths.out, 'elsewhere')
  symlinkSync(target, join(paths.out, 'link.json'))
  assert.equal(cli(cliArguments({ ...paths, report: join(paths.out, 'link.json') })).status, 1)
  assert.ok(!readdirSync(paths.out).includes('elsewhere'))
})

test('X-01 a missing working file is refused and not created', () => {
  const paths = inputs({ working: rich })
  const directory = privateDirectory()
  copyFileSync(paths.dataset, join(directory, 'planner-dataset.json'))
  chmodSync(join(directory, 'planner-dataset.json'), 0o600)
  const { status, report } = execute({ ...paths, dataset: join(directory, 'planner-dataset.json'), working: join(directory, 'planner-working.json') })
  assert.deepEqual([status, codes(report), readdirSync(directory)], [1, ['not-readable'], ['planner-dataset.json']])
})

test('X-02 RC-IMP-03 unexpected file types and permissions', async t => {
  const attempt = change => {
    const paths = inputs({ working: rich })
    const { status, report } = execute({ ...paths, ...change(paths) })
    return [status, ...codes(report)]
  }
  await t.test('symbolic link', () => assert.deepEqual(attempt(p => { symlinkSync(p.working, join(p.directory, 'l')); return { working: join(p.directory, 'l') } }), [1, 'symbolic-link']))
  await t.test('symbolic link in a parent directory', () => assert.deepEqual(attempt(p => {
    const other = privateDirectory()
    symlinkSync(p.directory, join(other, 'd'))
    return { working: join(other, 'd', 'working.json') }
  }), [1, 'symbolic-link']))
  await t.test('directory', () => assert.deepEqual(attempt(p => ({ working: p.out })), [1, 'not-a-regular-file']))
  await t.test('named pipe, without waiting', () => assert.deepEqual(attempt(p => {
    execFileSync('mkfifo', ['-m', '600', join(p.directory, 'pipe')])
    return { working: join(p.directory, 'pipe') }
  }), [1, 'not-a-regular-file']))
  await t.test('device', () => assert.deepEqual(attempt(() => ({ working: '/dev/null' })), [1, 'not-a-regular-file']))
  for (const mode of [0o640, 0o604, 0o620]) {
    await t.test(`mode ${mode.toString(8)}`, () => assert.deepEqual(attempt(p => { chmodSync(p.working, mode); return {} }), [1, 'permissions-too-open']))
  }
  await t.test('read-only copy', () => assert.deepEqual(attempt(p => { chmodSync(p.working, 0o400); return {} }), [0]))
  await t.test('too large', () => assert.deepEqual(attempt(p => { truncateSync(p.working, 16 * 1024 * 1024 + 1); return {} }), [2, 'file-too-large']))
  await t.test('one file twice', () => assert.deepEqual(attempt(p => ({ dataset: p.working })), [1, 'same-file-twice']))
  await t.test('one file twice, hard link', () => assert.deepEqual(attempt(p => { linkSync(p.working, join(p.directory, 'h')); return { dataset: join(p.directory, 'h') } }), [1, 'same-file-twice']))
  await t.test('open profile', () => assert.deepEqual(attempt(p => { chmodSync(p.profile, 0o644); return {} }), [1, 'permissions-too-open']))
})

test('RC-IMP-03 the report directory must be private, direct and present', () => {
  const paths = inputs({ working: rich })
  const status = report => { const done = cli(cliArguments({ ...paths, report })); return [done.status, /finding ([a-z-]+)/.exec(done.stdout)?.[1]] }
  mkdirSync(join(paths.directory, 'open'))
  chmodSync(join(paths.directory, 'open'), 0o755)
  symlinkSync(paths.out, join(paths.directory, 'link'))
  assert.deepEqual(status(join(paths.directory, 'open', 'r.json')), [1, 'permissions-too-open'])
  assert.deepEqual(status(join(paths.directory, 'link', 'r.json')), [1, 'symbolic-link'])
  assert.deepEqual(status(join(paths.directory, 'missing', 'r.json')), [1, 'report-directory-missing'])
  assert.deepEqual([readdirSync(join(paths.directory, 'open')), readdirSync(paths.out)], [[], []])
})

test('X-03 RC-IMP-03 a file that changes while it is read is refused', async () => {
  const changes = {
    append: path => appendFileSync(path, ' '), overwrite: path => writeFileSync(path, readFileSync(path)), truncate: path => truncateSync(path, 5),
    replace: path => { writeFileSync(`${path}.new`, 'other', { mode: 0o600 }); renameSync(`${path}.new`, path) }
  }
  for (const [name, change] of Object.entries(changes)) {
    for (const moment of ['afterStat', 'afterRead']) {
      const path = inputs({ working: rich }).working
      // File times have the resolution of the kernel's clock tick.
      await new Promise(done => { setTimeout(done, 20) })
      assert.throws(() => readPrivateFile(path, 'working', { [moment]: change }), error => error.findings[0].code === 'file-changed', `${name} ${moment}`)
    }
  }
  const path = inputs({ working: rich }).working
  const { bytes, sha256 } = readPrivateFile(path, 'working')
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256)
  assert.equal(hash(path), sha256)
})

test('X-03 RC-IMP-03 the path must still name the file that was read: rename, removal, symbolic link, same content', async () => {
  const changes = {
    'rename over the path, same bytes': path => { copyFileSync(path, `${path}.new`); chmodSync(`${path}.new`, 0o600); renameSync(`${path}.new`, path) },
    'removal': path => unlinkSync(path),
    'symbolic link': path => { copyFileSync(path, `${path}.target`); chmodSync(`${path}.target`, 0o600); unlinkSync(path); symlinkSync(`${path}.target`, path) }
  }
  for (const [name, change] of Object.entries(changes)) {
    for (const moment of ['afterStat', 'afterRead']) {
      const path = inputs({ working: rich }).working
      assert.throws(() => readPrivateFile(path, 'working', { [moment]: change }), error => error.findings[0].code === 'file-changed', `${name} ${moment}`)
    }
  }
  // A read without any change still succeeds, and a rename that happens after the read is out of scope.
  const path = inputs({ working: rich }).working
  const { bytes, sha256 } = readPrivateFile(path, 'working')
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256)
})

const options = paths => ({ command: 'dry-run', purpose: 'initial', ...Object.fromEntries(['dataset', 'working', 'profile', 'report'].map(name => [name, paths[name]])) })
const STEPS = ['read', 'decode', 'bind', 'planner', 'planner-working', 'precheck', 'transform', 'verify', 'report']

test('P-03 P-06 an unexpected error in any step: fixed message, no private text, no copy left', async () => {
  const seen = []
  for (const step of STEPS) {
    const paths = inputs({ working: rich })
    const done = await run(options(paths), { onStep(name) { seen.push(name); if (name === step) throw new Error(`${MARK} ${paths.working}`) } })
    assert.deepEqual([done.status, done.findings], [5, [{ code: 'internal-error', path: step }]])
    const text = readFileSync(paths.report, 'utf8')
    assert.ok(!text.includes(MARK) && !text.includes(paths.directory))
    assert.deepEqual(leftovers(paths.out), [])
  }
  assert.deepEqual([...new Set(seen)].sort(), [...STEPS].sort())
})

test('P-06 RC-IMP-03 the private copy: modes, exact bytes, early removal, detected changes', async () => {
  const paths = inputs({ working: rich })
  const during = {}
  const done = await run(options(paths), {
    onStep(name) {
      during[name] = leftovers(paths.out).map(stage => {
        const path = join(paths.out, stage)
        const [file] = readdirSync(path)
        return [(statSync(path).mode & 0o777).toString(8), file, (statSync(join(path, file)).mode & 0o777).toString(8), hash(join(path, file)) === hash(paths.working)]
      })
    }
  })
  assert.equal(done.status, 0)
  assert.deepEqual(during['planner-working'], [['500', 'planner-working.json', '600', true]])
  for (const step of STEPS.filter(name => name !== 'planner-working')) assert.deepEqual(during[step], [], step)

  // Another process of the same user edits the copy: the hash is checked.
  const changed = next(paths)
  const result = await run(options(changed), {
    onStep(name) {
      if (name !== 'planner-working') return
      const [stage] = leftovers(paths.out)
      appendFileSync(join(paths.out, stage, 'planner-working.json'), ' ')
    }
  })
  assert.deepEqual([result.status, result.findings[0].code, leftovers(paths.out)], [1, 'stage-changed', []])
})

test('P-05 the inputs keep their bytes, mode and modification time', () => {
  const broken = structuredClone(rich)
  broken.activities[0].fields.resource = MARK
  for (const working of [rich, broken, '{']) {
    const paths = inputs({ working, dataset: rich.source })
    const state = () => ['dataset', 'working', 'profile'].map(name => {
      const stat = statSync(paths[name], { bigint: true })
      return [hash(paths[name]), String(stat.mode), String(stat.mtimeNs), String(stat.ctimeNs), String(stat.ino)]
    })
    const before = state()
    const names = readdirSync(paths.directory)
    execute(paths)
    assert.deepEqual([state(), readdirSync(paths.directory)], [before, names])
  }
})

test('P-01 P-02 no private text in any output, for valid and refused files', () => {
  const variants = {
    valid: rich, 'unknown key': { ...rich, [`${MARK}k`]: MARK }, 'unknown reference': edit(d => { d.activities[0].fields.resource = MARK }),
    'bad source': edit(d => { d.source.schedules[0].blocks[0].start = MARK }), 'blank label': edit(d => { d.source.reference.coaches[0].label = ' ' }),
    'malformed JSON': JSON.stringify(rich).replace(`"${MARK}`, MARK), 'duplicate key': JSON.stringify(rich).replace('{', `{"${MARK}":1,"${MARK}":2,`),
    'wrong section': edit(d => { for (const week of d.source.schedules) week.section = `${MARK} section` })
  }
  function edit(change) { const document = structuredClone(rich); change(document); return document }
  for (const [name, working] of Object.entries(variants)) {
    const dataset = typeof working === 'string' ? rich.source : working.source
    const { status, report } = execute(inputs({ working, dataset }))
    assert.equal(status, name === 'valid' ? 0 : 2, `${name}: ${JSON.stringify(report.findings.slice(0, 3))}`)
    assert.equal(report.findings.length > 0, name !== 'valid')
  }
})

test('usage errors do not repeat the arguments', () => {
  const paths = inputs({ working: rich })
  const good = cliArguments(paths)
  const cases = [[], ['apply', ...good.slice(1)], [...good, '--unknown', MARK], [...good, MARK], [...good, '--purpose', 'final'], good.slice(0, -2),
    good.map(value => (value === 'initial' ? MARK : value)), good.map(value => (value === 'initial' ? 'shadow_refresh' : value)),
    [...good, '--expect-dataset-sha256', MARK], [...good, '--accepted-report', paths.report], ['verify', ...good.slice(1)]]
  for (const args of cases) {
    const done = cli(args)
    assert.equal(done.status, 1)
    assert.ok(!(done.stdout + done.stderr).includes(MARK) && done.stderr.startsWith('Usage:'))
  }
  assert.deepEqual(readdirSync(paths.out), [])
})

test('a closed output pipe changes neither the report nor the status', async () => {
  const paths = inputs({ working: rich })
  const child = start([CLI, ...cliArguments(paths)])
  child.stdout.destroy()
  let errors = ''
  child.stderr.on('data', data => { errors += data })
  const status = await new Promise(done => { child.on('close', done) })
  assert.deepEqual([status, errors, readReport(paths.report).run.status], [0, '', 0])
})

// A document that keeps the planner busy long enough to interrupt it.
function largeDocument(rows) {
  const document = plannerDocument(w => w.apply({ action: 'create', fields: clean }), richSource0())
  const last = document.activities.pop()
  for (let i = 0; i < rows; i++) {
    document.activities.push({ ...structuredClone(last), id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      participantItems: [{ skaterId: 'SKA-1', status: 'listed' }], fields: { ...last.fields, comment: `note ${i}`, coaches: ['COA-1', 'COA-2'] } })
  }
  return document
}
function richSource0() { const source = richSource(); source.schedules[0].week = 'SYN-A'; return source }
const large = largeDocument(9000)

async function interrupt(paths, signal) {
  const child = start([CLI, ...cliArguments(paths)])
  let output = ''
  child.stdout.on('data', data => { output += data })
  const ended = new Promise(done => { child.on('exit', (status, name) => done([status, name])) })
  while (leftovers(paths.out).length === 0 && child.exitCode === null) await new Promise(done => { setTimeout(done, 1) })
  child.kill(signal)
  return [...await ended, output]
}

test('P-06 RC-IMP-03 SIGINT, SIGTERM and SIGHUP remove the private copy', async () => {
  for (const [signal, status] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    const paths = inputs({ working: large })
    const [code, , output] = await interrupt(paths, signal)
    assert.deepEqual([code, readdirSync(paths.out), output.includes('interrupted')], [status, [], true], signal)
  }
})

test('P-06 RC-IMP-03 SIGKILL leaves the copy; the next run reports it and keeps it', async () => {
  const paths = inputs({ working: large })
  const [, name] = await interrupt(paths, 'SIGKILL')
  assert.equal(name, 'SIGKILL')
  const left = leftovers(paths.out)
  assert.equal(left.length, 1)
  assert.equal(statSync(join(paths.out, left[0])).mode & 0o077, 0)
  const working = paths.write('small.json', rich)
  const dataset = paths.write('small-dataset.json', rich.source)
  const done = cli(cliArguments({ ...paths, working, dataset }))
  assert.deepEqual([done.status, done.stdout.includes('warning stale-private-files: 1'), leftovers(paths.out)], [0, true, left])
})

test('volume: 9000 rows', () => {
  const started = Date.now()
  const { status, report } = execute(inputs({ working: large }))
  assert.deepEqual([status, report.result.counts.tables.activity], [0, large.activities.length])
  assert.ok(Date.now() - started < 60000)
})
