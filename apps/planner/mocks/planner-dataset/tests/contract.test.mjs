import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../synthetic.mjs'
import { normalizeSource, toIndex, toWeekPayload, parseClock, isoWeek, SourceError, TYPE_LABELS } from '../contract.js'
import { translate } from '../i18n.js'

const clone = () => structuredClone(fixture)
const run = source => normalizeSource(source)
// Index plus one payload per week, as the server builds them.
const payloadOf = source => {
  const model = run(source)
  return { index: toIndex(model), weeks: model.weeks.map(week => toWeekPayload(model, week.code)) }
}
const codes = source => {
  try { run(source); return [] } catch (error) {
    assert.ok(error instanceof SourceError)
    return error.errors.map(e => e.code)
  }
}
const block = (source, id, week = 0) => source.schedules[week].blocks.find(b => b.id === id)
const payloadBlock = (payload, id, week = 0) => payload.weeks[week].week.blocks.find(b => b.id === id)

test('valid synthetic fixture normalises; each week keeps only the references it uses', () => {
  const payload = payloadOf(clone())
  assert.equal(payload.weeks.length, 2)
  const [a, b] = payload.weeks
  assert.deepEqual(a.resources.map(r => r.id), ['RES-N', 'RES-S', 'RES-T'])
  assert.deepEqual(a.coaches.map(c => c.id), ['COA-1', 'COA-2'])
  assert.deepEqual(a.groups.map(g => g.id), ['GRP-1', 'GRP-2'])
  assert.deepEqual(b.resources.map(r => r.id), ['RES-S', 'RES-L'])
})

test('reference shapes follow the documented schema: coaches and skaters use label, groups and resources use name', () => {
  const coach = clone(); coach.reference.coaches[0] = { id: 'COA-1', name: 'Wrong key' }
  assert.ok(codes(coach).includes('missing-field'))
  const skater = clone(); delete skater.reference.skaters
  assert.ok(codes(skater).includes('missing-field'))
  const group = clone(); group.reference.groups[0] = { id: 'GRP-1', label: 'Wrong key' }
  assert.ok(codes(group).includes('missing-field'))
})

test('administrative reference fields are validated by presence but never transmitted', () => {
  const text = JSON.stringify(payloadOf(clone()))
  for (const value of ['DIV-SYN', 'PKG-SYN', 'SLOT-SYN', 'Synthetic Skater', 'Unused Skater', 'Rink North']) {
    assert.ok(!text.includes(value) || value === 'Rink North', 'leaked ' + value)
  }
  assert.ok(!keysOf(payloadOf(clone())).has('packages'))
  assert.ok(!keysOf(payloadOf(clone())).has('division'))
})

test('a participant identifier must resolve to a skater reference', () => {
  const unknown = clone(); block(unknown, 'W1-1').activities[1].participants[0].skater_id = 'SKA-MISSING'
  assert.deepEqual(codes(unknown), ['unknown-reference'])
})

test('timezone must be Europe/Zurich and date_start must be a Monday', () => {
  const zone = clone(); zone.schedules.forEach(s => { s.timezone = 'UTC' })
  assert.deepEqual(codes(zone).sort(), ['unsupported-timezone', 'unsupported-timezone'])
  const tuesday = clone(); tuesday.schedules[0].date_start = '2032-03-02'
  assert.deepEqual(codes(tuesday), ['date-not-monday'])
})

test('the index lists weeks without any activity or reference data', () => {
  const { index } = payloadOf(clone())
  assert.deepEqual(Object.keys(index).sort(), ['contract', 'season', 'timezone', 'weeks'])
  assert.deepEqual(index.weeks.map(w => Object.keys(w).sort()), [['code', 'dateStart', 'isoWeek'], ['code', 'dateStart', 'isoWeek']])
  assert.deepEqual(index.weeks.map(w => w.code), ['SYN-A', 'SYN-B'])
  assert.equal(JSON.stringify(index).includes('W1-1'), false)
})

test('a week payload contains no block of another week', () => {
  const payload = payloadOf(clone())
  const [a, b] = payload.weeks.map(w => w.week.blocks.map(block => block.id))
  assert.deepEqual(a.filter(id => b.includes(id)), [])
  assert.ok(a.includes('W1-1') && !a.includes('W2-1'))
  assert.ok(b.includes('W2-1') && !b.includes('W1-1'))
})

test('unknown week codes have no payload', () => {
  const model = run(clone())
  assert.equal(toWeekPayload(model, 'SYN-Z'), null)
})

test('fidelity counts keep alternatives and separate the retained subset', () => {
  const [a, b] = payloadOf(clone()).weeks.map(w => w.week.summary)
  assert.deepEqual(a, { blocks: 6, alternativeBlocks: 1, activities: 7, alternativeActivities: 1, retainedForOccupancy: 5 })
  assert.deepEqual(b, { blocks: 3, alternativeBlocks: 0, activities: 3, alternativeActivities: 0, retainedForOccupancy: 3 })
})

const FORBIDDEN_KEYS = new Set(['source_cell', 'sourceCell', 'alternate_yodli_column', 'scope_review',
  'uncertain_source', 'day_index', 'section', 'schema_version', 'classification', 'date_start', 'division',
  'packages', 'slots'])
function keysOf(value, found = new Set()) {
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      found.add(key)
      keysOf(child, found)
    }
  }
  return found
}

test('payload is minimal: no source-only keys (at any depth) and no unused reference entries', () => {
  const payload = payloadOf(clone())
  const keys = keysOf(payload)
  for (const key of FORBIDDEN_KEYS) assert.ok(!keys.has(key), 'leaked key ' + key)
  const text = JSON.stringify(payload)
  for (const value of ['Unused', 'COA-9', 'GRP-9', 'RES-X']) assert.ok(!text.includes(value), 'leaked ' + value)
})

test('HH:MM converts to minutes without loss for every clock value', () => {
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 60; m++) {
      const text = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')
      assert.deepEqual(parseClock(text), { state: 'known', minutes: h * 60 + m })
    }
  }
  assert.deepEqual(parseClock('24:00', true), { state: 'known', minutes: 1440 })
  assert.deepEqual(parseClock(null), { state: 'unknown' })
})

test('malformed clock values are structural errors, 24:00 only as an end', () => {
  for (const bad of ['24:00', '9:00', '09:60', '10:5', '1000', 12, '']) {
    assert.deepEqual(parseClock(bad, false).state, 'invalid', String(bad))
  }
  assert.equal(parseClock('24:01', true).state, 'invalid')
  const source = clone(); block(source, 'W1-2').start = '24:00'
  assert.deepEqual(codes(source), ['invalid-time'])
  const late = clone(); block(late, 'W1-2').end = '24:00'
  assert.deepEqual(codes(late), [])
})

test('inverted or equal block intervals are rejected', () => {
  const inverted = clone(); Object.assign(block(inverted, 'W1-2'), { start: '11:00', end: '10:00' })
  assert.deepEqual(codes(inverted), ['inverted-interval'])
  const equal = clone(); Object.assign(block(equal, 'W1-2'), { start: '10:00', end: '10:00' })
  assert.deepEqual(codes(equal), ['inverted-interval'])
})

test('half-known intervals are rejected, fully unknown intervals are kept as unknown', () => {
  const half = clone(); block(half, 'W1-2').end = null
  assert.deepEqual(codes(half), ['incomplete-interval'])
  const missing = clone(); delete block(missing, 'W1-2').end
  assert.deepEqual(codes(missing), ['missing-field'])
  const payload = payloadOf(clone())
  assert.equal(payloadBlock(payload, 'W1-6').span, null)
  assert.equal(payloadBlock(payload, 'W1-6').activities[0].timeSource, 'unknown')
})

test('own activity times: partial pairs are errors, explicit unknown overrides the block', () => {
  const partial = clone(); block(partial, 'W1-2').activities[0].start = '10:00'
  assert.deepEqual(codes(partial), ['incomplete-interval'])
  const explicit = clone(); Object.assign(block(explicit, 'W1-2').activities[0], { start: null, end: null })
  const activity = payloadBlock(payloadOf(explicit), 'W1-2').activities[0]
  assert.equal(activity.timeSource, 'unknown')
  assert.equal(activity.span, null)
})

test('own activity times inside the block are kept as activity times', () => {
  const source = clone(); Object.assign(block(source, 'W1-2').activities[0], { start: '10:15', end: '10:30' })
  const activity = payloadBlock(payloadOf(source), 'W1-2').activities[0]
  assert.equal(activity.timeSource, 'activity')
  assert.deepEqual(activity.span, { start: 615, end: 630 })
})

test('own activity times outside the block are kept and flagged for business review', () => {
  const source = clone(); Object.assign(block(source, 'W1-2').activities[0], { start: '11:00', end: '11:30' })
  const payload = payloadOf(source)
  const activity = payloadBlock(payload, 'W1-2').activities[0]
  assert.equal(activity.timeSource, 'activity')
  assert.deepEqual(activity.span, { start: 660, end: 690 })
  assert.ok(activity.uncertainties.some(u => u.kind === 'business-review' && u.code === 'own-time-outside-block'))
})

test('absent, unknown, none and listed states stay distinct', () => {
  const payload = payloadOf(clone())
  const w1 = payload.weeks[0].week.blocks
  const cp = w1.find(b => b.id === 'W1-1').activities[1]
  assert.equal(cp.groups.state, 'absent')
  assert.equal(cp.participants.state, 'listed')
  const autonomy = w1.find(b => b.id === 'W1-4').activities[0]
  assert.equal(autonomy.coaches.state, 'none')
  assert.deepEqual(autonomy.coaches.ids, [])
  const unknown = w1.find(b => b.id === 'W1-6').activities[0]
  assert.equal(unknown.coaches.state, 'unknown')
  assert.equal(unknown.groups.state, 'unknown')
  assert.equal(unknown.participants.state, 'none')
  const listed = w1.find(b => b.id === 'W1-1').activities[0]
  assert.equal(listed.coaches.state, 'listed')
  assert.deepEqual(listed.groups.ids, ['GRP-1', 'GRP-2'])
})

test('null skater identifiers are kept as unknown skaters, not dropped', () => {
  const payload = payloadOf(clone())
  const cp = payloadBlock(payload, 'W1-1').activities[1]
  assert.deepEqual(cp.participants.items, [{ skaterId: 'SKA-1', status: 'listed' }, { skaterId: null, status: 'ambiguous' }])
})

test('unresolved references: flagged source ids are kept with a note, others are errors', () => {
  const payload = payloadOf(clone())
  const flagged = payloadBlock(payload, 'W2-2', 1).activities[0]
  assert.deepEqual(flagged.groups.ids, ['GRP-7'])
  assert.ok(flagged.uncertainties.some(u => u.code === 'group-reference-unresolved'))
  const unflagged = clone()
  block(unflagged, 'W1-2').activities[0].group_ids = ['GRP-7']
  assert.deepEqual(codes(unflagged), ['unknown-reference'])
  const resource = clone(); block(resource, 'W1-2').resource_id = 'RES-MISSING'
  assert.deepEqual(codes(resource), ['unknown-reference'])
})

test('day must be an integer between 0 and 6', () => {
  for (const [value, code] of [[7, 'day-out-of-range'], [-1, 'day-out-of-range'], ['0', 'invalid-type']]) {
    const source = clone(); block(source, 'W1-2').day = value
    assert.deepEqual(codes(source), [code], String(value))
  }
  const missing = clone(); delete block(missing, 'W1-2').day
  assert.deepEqual(codes(missing), ['missing-field'])
})

test('duplicate block identifiers within a week are rejected', () => {
  const source = clone(); block(source, 'W1-2').id = 'W1-1'
  assert.deepEqual(codes(source), ['duplicate-block-id'])
})

test('invalid calendar dates are rejected', () => {
  for (const value of ['2032-02-30', '2032-3-1', '01/03/2032', 'tomorrow']) {
    const source = clone(); source.schedules[0].date_start = value
    assert.deepEqual(codes(source), ['invalid-date'], String(value))
  }
})

test('wrong value types are structural errors', () => {
  const flag = clone(); block(flag, 'W1-2').alternate_yodli_column = 'yes'
  assert.deepEqual(codes(flag), ['invalid-type'])
  const list = clone(); block(list, 'W1-2').activities[0].group_ids = 'GRP-1'
  assert.deepEqual(codes(list), ['invalid-type'])
  const item = clone(); block(item, 'W1-2').activities[0].coach_ids = [42]
  assert.deepEqual(codes(item), ['invalid-type'])
})

test('reference lists: duplicates and absence are structural errors', () => {
  const duplicate = clone(); duplicate.reference.groups.push({ id: 'GRP-1', name: 'Again' })
  assert.deepEqual(codes(duplicate), ['duplicate-id'])
  const missing = clone(); delete missing.reference
  assert.deepEqual(codes(missing), ['missing-field'])
})

test('week metadata: duplicate codes and inconsistent season or timezone are rejected', () => {
  const code = clone(); code.schedules[1].week = 'SYN-A'
  assert.deepEqual(codes(code), ['duplicate-week'])
  const season = clone(); season.schedules[1].season = '2031-2032'
  assert.deepEqual(codes(season), ['inconsistent-metadata'])
  const zone = clone(); zone.schedules[1].timezone = 'UTC'
  assert.deepEqual(codes(zone).sort(), ['inconsistent-metadata', 'unsupported-timezone'])
})

test('source uncertainties are kept on the entities, not rejected', () => {
  const payload = payloadOf(clone())
  const block1 = payloadBlock(payload, 'W1-1')
  assert.ok(block1.uncertainties.some(u => u.kind === 'source-uncertainty' && u.code === 'scope-review'))
  assert.ok(block1.activities[1].uncertainties.some(u => u.code === 'source-status-unspecified'))
  const alternate = payloadBlock(payload, 'W1-3')
  assert.equal(alternate.alternate, true)
  assert.ok(alternate.uncertainties.some(u => u.code === 'alternate-column'))
})

test('structural errors carry codes and paths, never source values', () => {
  const secret = 'PRIVATE-VALUE-7731'
  const source = clone(); block(source, 'W1-2').day = secret
  try { run(source); assert.fail('expected rejection') } catch (error) {
    assert.ok(error instanceof SourceError)
    assert.ok(!JSON.stringify(error.errors).includes(secret))
    assert.ok(!error.message.includes(secret))
    assert.equal(error.errors[0].path, 'schedules[0].blocks[1].day')
  }
})

test('all structural errors are reported together', () => {
  const source = clone()
  block(source, 'W1-2').day = 9
  block(source, 'W1-3').resource_id = 'RES-MISSING'
  block(source, 'W1-4').start = '25:00'
  assert.deepEqual(codes(source).sort(), ['day-out-of-range', 'invalid-time', 'unknown-reference'])
})

test('ISO week numbers match the calendar', () => {
  assert.equal(isoWeek('2032-03-01'), 10)
  assert.equal(isoWeek('2031-12-29'), 1)
  assert.equal(isoWeek('2032-01-01'), 1)
})

test('identifiers that match object prototype names are plain unknown references', () => {
  for (const key of ['constructor', '__proto__', 'toString']) {
    const resource = clone(); block(resource, 'W1-2').resource_id = key
    assert.deepEqual(codes(resource), ['unknown-reference'], key)
    const group = clone(); block(group, 'W1-2').activities[0].group_ids = [key]
    assert.deepEqual(codes(group), ['unknown-reference'], key)
  }
})

test('day_index must explicitly describe Monday zero through Sunday six', () => {
  for (const value of ['Sunday=0 to Saturday=6', '1=Monday, 7=Sunday', 'unknown', null, 0]) {
    const source = clone()
    source.schedules[1].day_index = value
    assert.throws(() => run(source), error => error instanceof SourceError &&
      error.errors.some(e => e.path === 'schedules[1].day_index'))
  }
  const missing = clone()
  delete missing.schedules[0].day_index
  assert.deepEqual(codes(missing), ['missing-field'])
})

test('qualification and provenance survive normalisation and stay off the wire', () => {
  const source = clone()
  for (const schedule of source.schedules) schedule.schema_version = 'schema-test'
  const model = run(source)
  assert.equal(model.extractionVersion, source.extractionVersion)
  assert.equal(model.season, source.schedules[0].season)
  assert.equal(model.timezone, source.schedules[0].timezone)
  for (const [i, raw] of source.schedules.entries()) {
    const week = model.weeks[i]
    assert.deepEqual(week.qualification, {
      schemaVersion: raw.schema_version, dayIndex: raw.day_index,
      classification: raw.classification, section: raw.section
    })
    assert.equal(week.code, raw.week)
    assert.equal(week.dateStart, raw.date_start)
    assert.deepEqual(week.blocks.map(b => b.sourceCell), raw.blocks.map(b => b.source_cell))
  }
  const keys = keysOf(payloadOf(source))
  for (const key of ['qualification', 'schemaVersion', 'dayIndex', 'sourceCell', 'section', 'classification'])
    assert.ok(!keys.has(key))
  assert.ok(!keysOf(toIndex(model)).has('extractionVersion'))
})

test('extraction version is required separately from schema version', () => {
  const source = clone()
  delete source.extractionVersion
  assert.deepEqual(codes(source), ['missing-field'])
  const invalid = clone()
  invalid.schedules[0].schema_version = {}
  assert.deepEqual(codes(invalid), ['invalid-schema-version'])
})

test('repeated coach or group IDs reject the load without changing the source', () => {
  for (const key of ['coach_ids', 'group_ids']) {
    const source = clone()
    const list = block(source, 'W1-1').activities[0][key]
    list.push(list[0])
    const before = structuredClone(source)
    assert.deepEqual(codes(source), ['duplicate-assignment'])
    assert.deepEqual(source, before)
  }
})

test('distinct unresolved group IDs survive but the same unresolved ID cannot repeat', () => {
  const source = clone()
  const ids = block(source, 'W2-2', 1).activities[0].group_ids
  ids.push('GRP-8')
  assert.deepEqual(payloadBlock(payloadOf(source), 'W2-2', 1).activities[0].groups.ids, ids)
  ids.push(ids[0])
  assert.deepEqual(codes(source), ['duplicate-assignment'])
})

test('participant identity ignores status; multiple null references remain independent', () => {
  const source = clone()
  const people = block(source, 'W1-1').activities[1].participants
  people.push({ skater_id: null, status: 'ambiguous' }, { skater_id: 'SKA-9', status: 'listed' })
  const items = payloadBlock(payloadOf(source), 'W1-1').activities[1].participants.items
  assert.deepEqual(items.map(p => p.skaterId), ['SKA-1', null, null, 'SKA-9'])
  people.push({ skater_id: 'SKA-1', status: 'ambiguous' })
  assert.deepEqual(codes(source), ['duplicate-assignment'])
})

test('free and ambiguous entries need no assigned ID and never expose possible matches', () => {
  const source = clone()
  const people = block(source, 'W1-1').activities[1].participants
  people.push({ status: 'free' }, { status: 'ambiguous', label: 'Test only', candidates: ['SKA-9'] })
  const payload = payloadOf(source)
  const items = payloadBlock(payload, 'W1-1').activities[1].participants.items
  assert.deepEqual(items.slice(-2), [{ skaterId: null, status: 'free' }, { skaterId: null, status: 'ambiguous' }])
  assert.doesNotMatch(JSON.stringify(payload), /Test only|SKA-9|candidates/)
  people.push({ status: 'matched' })
  assert.deepEqual(codes(source), ['missing-field'])
})

test('mixed schedule schema versions reject the whole load', () => {
  const source = clone()
  source.schedules[1].schema_version = 2
  assert.deepEqual(codes(source), ['inconsistent-metadata'])
})

test('every activity type label has a French translation, and the group type reads as a group lesson', () => {
  for (const label of Object.values(TYPE_LABELS))
    assert.notEqual(translate('fr', label), label, `missing French translation for ${label}`)
  assert.equal(TYPE_LABELS.group_or_off_ice, 'Group lesson')
  assert.equal(translate('fr', 'Group lesson'), 'Cours collectif')
  assert.equal(translate('en', 'Group lesson'), 'Group lesson')
})
