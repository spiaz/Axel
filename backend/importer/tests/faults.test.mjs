// Deliberate defects in copies of the sources (RC-IMP-04, plan section 12).
// Each defect must be found: transformation defects by the importer's own
// checks, the other defects by a probe that the unchanged sources satisfy.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { GOLDEN, MARK, defaultProfile, inputs, plannerDocument, privateDirectory, richDocument } from './support.mjs'
import { failed, load, prepare } from './pipeline.mjs'

const SOURCES = fileURLToPath(new URL('../src/', import.meta.url))
const PLANNER = 'apps/planner/mocks/planner-dataset'
const root = privateDirectory()
mkdirSync(join(root, PLANNER), { recursive: true })
for (const name of ['contract.js', 'adapter.js', 'working.mjs']) {
  copyFileSync(fileURLToPath(new URL(`../../../${PLANNER}/${name}`, import.meta.url)), join(root, PLANNER, name))
}
writeFileSync(join(root, 'package.json'), '{"type":"module"}')

// A copy of the sources with the given replacements; each must match once.
let copies = 0
function copyWith(...edits) {
  const directory = join(root, 'backend', `copy-${copies++}`, 'src')
  cpSync(SOURCES, directory, { recursive: true })
  for (const [file, from, to] of edits) {
    const text = readFileSync(join(directory, file), 'utf8')
    assert.equal(text.split(from).length, 2, `${file}: the text to replace must occur once: ${from}`)
    writeFileSync(join(directory, file), text.replace(from, () => to))
  }
  return load(pathToFileURL(`${directory}/`))
}

const rich = richDocument()
const read = name => JSON.parse(readFileSync(join(GOLDEN, name), 'utf8'))
const golden = { document: read('working.json'), dataset: read('dataset.json'), profile: read('profile.json') }
const dated = { ...defaultProfile(), affiliationStart: { rule: 'date', date: '2031-01-01' }, skaterLabelForm: 'source' }
// Two states that the other documents do not have: a copy of a source row with
// an individual time, and a source row changed by the order of its coaches only.
const small = plannerDocument((w, find) => {
  const fields = item => ({ week: item.week, day: item.day, resource: item.resource, type: item.type, span: item.span,
    coaches: item.coaches.ids, groups: item.groups.ids, comment: item.comment })
  const pair = find('SYN-A', item => item.coaches.ids.length === 2)
  w.apply({ action: 'update', id: pair.id, fields: { ...fields(pair), coaches: [...pair.coaches.ids].reverse() } })
  const block = find('SYN-A', item => item.timeSource === 'block' && item.id !== pair.id)
  w.apply({ action: 'update', id: block.id, fields: { ...fields(block), span: { start: block.span.start, end: block.span.end - 5 } } })
  w.apply({ action: 'createWeek', fields: { code: 'SYN-C', dateStart: '2032-03-15', mode: 'week', source: 'SYN-A', includeCP: true } })
})
const cases = [{ document: rich }, golden, { document: rich, profile: dated, purpose: 'final' }, { document: small }]

test('the copied, unchanged sources accept the reference documents', async () => {
  const M = await copyWith()
  for (const entry of cases) assert.deepEqual(failed(M.verifyPlan(await prepare(M, entry))), [])
})

const T = 'transform.mjs'
const EACH = 'for (const row of document.activities) {'
const TRANSFORMATION = {
  'absent and none merged (source coaches)': [[T, 'coach_list_state: activity.coaches.state,', "coach_list_state: activity.coaches.ids.length ? 'listed' : 'none',"]],
  'unknown and absent merged (source groups)': [[T, 'group_list_state: activity.groups.state,', "group_list_state: activity.groups.state === 'unknown' ? 'absent' : activity.groups.state,"]],
  'explicit null interval treated as absent': [[T, "raw.start === null ? 'unknown'", "raw.start === null ? 'absent'"]],
  'P-ASSIGN ignores the state of the source list': [[T, 'list && sameIds(ids, list.ids) ? list.state : ids.length', 'ids.length']],
  'P-ASSIGN ignores the copied source': [[T, 'const reference = original ?? originals.get(copy?.sourceKey)', 'const reference = original']],
  'P-PART: source before operational': [[T, 'if (row.participantItems) {', 'if (row.participantItems && !original) {']],
  'P-PART: explicit empty choice becomes absent': [[T, "state: row.participantItems.length ? 'listed' : 'none'", "state: row.participantItems.length ? 'listed' : 'absent'"]],
  'P-PART: stale copied list used': [[T, 'if (row.participantItems) {', 'if (row.participantItems && !row.copiedParticipants) {']],
  'copied participants marked matched': [[T, "status: 'unconfirmed'", "status: 'matched'"]],
  'P-TIME: time source of a copy read from the source': [[T, '(original ?? copy).timeSource', '(reference ?? copy).timeSource']],
  'P-TIME: individual time marked inherited': [[T, "time_mode: row.explicit ? 'individual' : 'inherited'", "time_mode: 'inherited'"]],
  'replaced rows skipped': [[T, EACH, 'for (const row of document.activities.filter(entry => !entry.replacedBy)) {']],
  'cancelled rows skipped': [[T, EACH, 'for (const row of document.activities.filter(entry => !entry.cancelled)) {']],
  'rows in another order': [[T, EACH, 'for (const row of document.activities.toReversed()) {']],
  'rows sorted by identifier': [[T, EACH, 'for (const row of document.activities.toSorted((a, b) => byKey(a.id, b.id))) {']],
  'week taken from the origin': [[T, 'planning_week: fields.week,', 'planning_week: original ? JSON.parse(original.id)[2] : fields.week,']],
  'day taken from the origin': [[T, 'day: fields.day, activity_type: fields.type, time_mode', 'day: original?.day ?? fields.day, activity_type: fields.type, time_mode']],
  'comment trimmed': [[T, 'comment: fields.comment, is_cancelled', 'comment: fields.comment.trim(), is_cancelled']],
  'replacement link lost': [[T, 'replaced_by: row.replacedBy ?? null', 'replaced_by: null']],
  'split lineage lost': [[T, 'split_from: row.splitFrom ?? null', 'split_from: null']],
  'split part marked as source': [[T, "row.splitFrom ? 'split_part'", "row.splitFrom && !original ? 'split_part'"]],
  'provenance of deleted templates lost': [[T, 'template_legacy_id: copy.templateId ?? null', 'template_legacy_id: liveTemplates.has(copy.templateId) ? copy.templateId : null']],
  'reference to a deleted template kept': [[T, 'template: liveTemplates.has(copy.templateId) ? copy.templateId : null', 'template: copy.templateId ?? null']],
  'copied interval replaced by the current one': [[T, 'start_min: start(copy.span), end_min: end(copy.span), source_key', 'start_min: start(fields.span), end_min: end(fields.span), source_key']],
  'unresolved group stored as a known group': [[T, ': { training_group: null, unresolved_group_ref: id })', ': { training_group: id, unresolved_group_ref: null })']],
  'coaches sorted': [[T, 'fields.coaches.forEach(', ';[...fields.coaches].sort().forEach(']],
  'coaches of replaced rows lost': [[T, 'fields.coaches.forEach(', ';(row.replacedBy ? [] : fields.coaches).forEach(']],
  'references dropped': [[T, 'const entities = map => [...map.values()]', 'const entities = map => [...map.values()].slice(0, 1)']],
  'references missing in the identifier table': [[T, "...legacy('group', refs.groups), ", '']],
  'candidates lost': [[T, 'rawItem.candidates?.length ?? 0', '0']],
  'label flag lost': [[T, '(rawItem.label ?? null) !== null', 'false']],
  'scope review lost': [[T, 'scope_review: rawBlock.scope_review ?? null', 'scope_review: null']],
  'alternate column lost': [[T, 'is_alternate: block.alternate', 'is_alternate: false']],
  'empty blocks skipped': [[T, 'week.blocks.forEach((block, b) => {', 'week.blocks.forEach((block, b) => {\n      if (!block.activities.length) return']],
  'draft week marked as source': [[T, "week_origin: 'planner_draft', source_week: null", "week_origin: 'source', source_week: null"]],
  'revision marked validated': [[T, "state: 'draft', state_origin", "state: 'validated', state_origin"]],
  'season date invented': [[T, 'starts_on: profile.season.startsOn', "starts_on: '2031-08-01'"]],
  'affiliation rule ignored': [[T, "profile.affiliationStart.rule === 'date' ? profile.affiliationStart.date : mondays[0]", 'mondays[0]']],
  'label form ignored': [[T, "profile.skaterLabelForm === 'planner-display' ? planner.displayName(name) : name", 'planner.displayName(name)']],
  'resource kind invented': [[T, 'organisation, name, kind: null', "organisation, name, kind: 'ice'"]],
  'template items reversed': [[T, 'template.items.map((item, position)', 'template.items.toReversed().map((item, position)']],
  'template coaches sorted backwards': [[T, 'coaches: [...fields.coaches]', 'coaches: [...fields.coaches].reverse()']],
  'IR-02 template groups all stored as unresolved': [[T, 'groups: fields.groups.map(groupRef)', 'groups: fields.groups.map(id => ({ training_group: null, unresolved_group_ref: id }))']],
  'template provenance interval lost': [[T, 'start_min: start(copiedFrom.span), end_min: end(copiedFrom.span)', 'start_min: null, end_min: null']],
  'extraction hash of other content': [[T, 'canonicalSha256(source)', 'canonicalSha256(source.schedules)']],
  'archival: files exchanged': [['archival.mjs', "dataset: 'planning_extraction', working: 'planning_working'", "dataset: 'planning_working', working: 'planning_extraction'"]],
  'archival: wrong size': [['archival.mjs', 'byte_size: files[name].byteSize', 'byte_size: files.dataset.byteSize']],
  'archival: purpose ignored': [['archival.mjs', "import_batch: [{ mode: 'applied', purpose }]", "import_batch: [{ mode: 'applied', purpose: 'initial' }]"]]
}

for (const [name, edits] of Object.entries(TRANSFORMATION)) {
  test(`transformation defect: ${name}`, async t => {
    const M = await copyWith(...edits)
    const found = new Set()
    for (const entry of cases) for (const check of failed(M.verifyPlan(await prepare(M, entry)))) found.add(check)
    assert.ok(found.size > 0, 'not found')
    // The planner's view alone must not be needed to find a defect.
    assert.ok([...found].some(check => /^V[234]/.test(check)), `found only by ${[...found]}`)
    t.diagnostic(`fault "${name}": found by ${[...found].map(check => check.slice(0, 2)).sort().join(' ')}`)
  })
}

// Comparing identifier lists as sets does not change any stored state (two
// equal sets are both empty or both listed). It is visible in the view only.
test('P-ASSIGN with sets: no stored value changes; the same defect in V1 is found', async () => {
  const sets = 'a.length === b.length && a.every(id => b.includes(id))'
  const stored = await copyWith([T, 'a.length === b.length && a.every((id, index) => id === b[index])', sets])
  const M = await copyWith()
  assert.deepEqual((await prepare(stored, cases[3])).plan, (await prepare(M, cases[3])).plan)
  const view = await copyWith(['project.mjs', 'a.length === b.length && a.every((id, index) => id === b[index])', sets])
  assert.deepEqual(failed(view.verifyPlan(await prepare(view, cases[3]))), ['V1 projection'])
})

// Input, file and report defects. A probe returns true for correct behaviour.
const code = action => { try { action(); return 'accepted' } catch (error) { return error.findings?.[0]?.code ?? 'error' } }
const json = (M, value) => code(() => M.readJson(Buffer.from(value), 'working'))
const options = paths => ({ command: 'dry-run', purpose: 'initial', dataset: paths.dataset, working: paths.working, profile: paths.profile, report: paths.report })
async function runs(M, working, dataset, onStep) {
  const paths = inputs({ working, dataset })
  const done = await M.run(options(paths), { onStep })
  return { ...done, code: done.findings[0]?.code, paths, report: readFileSync(paths.report, 'utf8') }
}
// 260 weeks with 2 000 skaters each: above the limit, but small.
function wide() {
  const document = structuredClone(rich)
  for (let i = 0; i < 2000; i++) document.source.reference.skaters.push({ id: `SKA-W${i}`, label: 'Wide Load' })
  for (let i = 0; i < 260; i++) {
    const dateStart = new Date(Date.UTC(2033, 0, 3 + 7 * i)).toISOString().slice(0, 10)
    document.drafts.push({ code: `WIDE-${i}`, dateStart, isoWeek: isoWeek(dateStart), status: 'draft' })
  }
  return document
}
function isoWeek(monday) {
  const thursday = new Date(Date.parse(monday) + 3 * 86400000)
  return 1 + Math.floor((thursday - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 604800000)
}
const opened = (M, change) => { const paths = inputs({ working: rich }); const path = change(paths); return code(() => M.readPrivateFile(path, 'working')) }
const J = 'json.mjs'
const F = 'files.mjs'
const R = 'run.mjs'
const BEHAVIOUR = {
  'duplicate key accepted': [[[J, "if (key in out) fail('duplicate-key')", '']], M => json(M, '{"id":1,"\\u0069d":2}') === 'duplicate-key'],
  'lone surrogate replaced': [[[J, " || !out.isWellFormed()) fail('unstorable-text')\n    return out", ") fail('unstorable-text')\n    return out.toWellFormed()"]],
    M => json(M, '{"id":"\\ud800"}') === 'unstorable-text'],
  'U+0000 accepted': [[[J, "out.includes('\\0') || ", '']], M => json(M, '{"id":"\\u0000"}') === 'unstorable-text'],
  'numbers rounded': [[[J, '!Number.isSafeInteger(value) || ', '']], M => json(M, '{"id":9007199254740993}') === 'number-not-safe-integer'],
  'no depth limit': [[[J, "if (depth >= limits.depth) fail('nesting-too-deep')", '']], M => json(M, '['.repeat(17) + ']'.repeat(17)) === 'nesting-too-deep'],
  'no list limit': [[[J, "if (out.length >= limits.arrayItems) fail('array-too-long')", '']], M => json(M, `[${'0,'.repeat(10000)}0]`) === 'array-too-long'],
  'invalid UTF-8 repaired': [[[J, '{ fatal: true, ignoreBOM: true }', '{ ignoreBOM: true }']], M => json(M, [0x22, 0xff, 0x22]) === 'invalid-utf8'],
  'unknown keys ignored': [[['shape.mjs', "else report('unexpected-key', path)", '']], async M => (await runs(M, { ...rich, extra: 1 })).code === 'unexpected-key'],
  'other dataset accepted': [[[R, "if (canonical(dataset) !== canonical(document.source)) refuse('source-mismatch', 'dataset')", '']],
    async M => (await runs(M, rich, { ...rich.source, extractionVersion: 'other' })).code === 'source-mismatch'],
  'other planner rules accepted': [[['planner.mjs', 'if (actual !== expected)', 'if (false)']], async M => {
    const path = join(root, PLANNER, 'adapter.js')
    const before = readFileSync(path)
    writeFileSync(path, Buffer.concat([before, Buffer.from('\n')]))
    try { await M.loadPlanner(); return false } catch (error) { return error.findings?.[0]?.code === 'planner-rules-changed' } finally { writeFileSync(path, before) }
  }],
  'repeated copied skater left to the storage check': [[['precheck.mjs', 'if (skater !== null && seen.has(skater))', 'if (false)']], async M => {
    const document = structuredClone(rich)
    const list = document.activities.find(row => row.copiedParticipants?.[0]).copiedParticipants
    list.push(list[0])
    return (await runs(M, document)).code === 'copied-participant-duplicate'
  }],
  'open permissions accepted': [[[F, 'if ((before.mode & 0o077n) !== 0n)', 'if (false)']],
    M => opened(M, paths => { chmodSync(paths.working, 0o644); return paths.working }) === 'permissions-too-open'],
  'symbolic links followed': [[
    [F, "if (stat.isSymbolicLink()) environment('symbolic-link', role)\n    if (!stat.isFile()) environment('not-a-regular-file', role)", ''],
    [F, "if (direct(path) === false) environment('symbolic-link', role)", ''],
    [F, 'constants.O_RDONLY | constants.O_NOFOLLOW |', 'constants.O_RDONLY |']
  ], M => opened(M, paths => { const link = join(paths.directory, 'link'); symlinkSync(paths.working, link); return link }) === 'symbolic-link'],
  'change during the read ignored': [[[F, ' || identity(before) !== identity(after)', '']], M => {
    const { working } = inputs({ working: rich })
    return code(() => M.readPrivateFile(working, 'working', { afterRead: path => writeFileSync(path, 'x') })) === 'file-changed'
  }],
  'report replaced': [[[F, 'linkSync(temporary, target)', 'renameSync(temporary, target)'], [F, 'realpathSync, rmSync', 'realpathSync, renameSync, rmSync']], M => {
    const { report } = inputs({ working: rich })
    writeFileSync(report, 'first', { mode: 0o600 })
    code(() => M.publishReport(report, Buffer.from('second')))
    return readFileSync(report, 'utf8') === 'first'
  }],
  'report readable by others': [[[F, 'constants.O_SYNC, 0o600)', 'constants.O_SYNC, 0o644)']],
    async M => {
      const mask = process.umask(0)
      try { return (statSync((await runs(M, rich)).paths.report).mode & 0o777) === 0o600 } finally { process.umask(mask) }
    }],
  'private copy left behind': [[[R, 'try { removeStage(staged.stage) } catch { inputs.cleanupFailed = true }', '']],
    async M => readdirSync((await runs(M, rich)).paths.out).length === 1],
  'changed private copy ignored': [[[R, "if (readPrivateFile(staged.workingPath, 'stage').sha256 !== files.working.sha256)", 'if (false)']], async M => {
    const paths = inputs({ working: rich })
    const { findings } = await M.run(options(paths), { onStep(name) {
      if (name === 'planner-working') writeFileSync(join(paths.out, readdirSync(paths.out)[0], 'planner-working.json'), JSON.stringify(rich) + ' ')
    } })
    return findings[0]?.code === 'stage-changed'
  }],
  'raw error printed': [[[R, "findings = [{ code: 'internal-error', path: current }]", "findings = [{ code: 'internal-error', path: failure.message }]"]], async M =>
    !(await runs(M, rich, undefined, name => { if (name === 'transform') throw new Error(MARK) })).report.includes(MARK)],
  'private key name printed': [[[J, "known.has(key) ? key : '<key>'", 'key']],
    async M => !(await runs(M, `{"${MARK}":{"a":1,"a":2}}`, rich.source)).report.includes(MARK)],
  'purpose missing in the acceptance': [[[R, '    purpose: options.purpose,\n    toolVersion', '    toolVersion']],
    async M => (await runs(M, rich)).result.binding.purpose === 'initial'],
  'IR-01 an empty accepted report confirmed': [[[R, "} else if (options.command === 'verify') compareAccepted", '} else if (accepted) compareAccepted']], async M => {
    const paths = inputs({ working: rich })
    return (await M.run({ ...options(paths), command: 'verify', acceptedReport: paths.write('accepted.json', 'null') })).status === 2
  }],
  'IR-04 no limit on weeks and references': [[[R, '* entities > LIMITS.weekReferences', '* entities > Infinity']], async M => (await runs(M, wide())).code === 'too-many-week-references'],
  'failed check reported as accepted': [[[R, "outcome: verification.pass ? 'accepted' : 'verification-failed'", "outcome: 'accepted'"], [T, 'comment: fields.comment, is_cancelled', "comment: '', is_cancelled"]],
    async M => M.unchanged || (await runs(M, rich)).status === 3]
}

test('all behaviour probes are satisfied by the unchanged sources', async () => {
  const M = { ...await copyWith(), unchanged: true }
  for (const [name, [, probe]] of Object.entries(BEHAVIOUR)) assert.equal(await probe(M), true, name)
})
for (const [name, [edits, probe]] of Object.entries(BEHAVIOUR)) {
  test(`behaviour defect: ${name}`, async () => assert.equal(await probe(await copyWith(...edits)), false, 'not found'))
}

test('verification defect: an exception in a check counts as a failure', async () => {
  const M = await copyWith()
  const silent = await copyWith([R, "catch { failures = ['check-not-completed'] }", 'catch { failures = [] }'])
  const context = await prepare(M, { document: rich })
  const plan = { ...context.plan, tables: { ...context.plan.tables, source_week: null } }
  const names = failed(M.verifyPlan({ ...context, plan }))
  assert.ok(names.includes('V1 projection') && names.includes('V2 reconstruction'))
  assert.ok(!failed(silent.verifyPlan({ ...context, plan })).includes('V2 reconstruction'))
})

test('R-02 a transformation defect ends the command with a mismatch and no acceptance', async () => {
  const M = await copyWith([T, 'comment: fields.comment, is_cancelled', "comment: '', is_cancelled"])
  const done = await runs(M, rich)
  assert.deepEqual([done.status, done.outcome, done.result.outcome, done.result.binding.verified], [3, 'mismatch', 'verification-failed', false])
  assert.ok(!done.report.includes(MARK))
})
