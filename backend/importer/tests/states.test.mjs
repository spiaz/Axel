// Valid files: weeks, time, list states, participants and the activity life
// cycle (cases V, W, S and L of the qualification plan).
import test from 'node:test'
import assert from 'node:assert/strict'
import { MARK, clean, defaultProfile, fixture, plannerDocument, richDocument, richSource } from './support.mjs'
import { load, prepare, failed } from './pipeline.mjs'
import { archiveOnly, distinctions, keyOrderRows } from '../src/reconcile.mjs'

const M = await load()
const rich = await prepare(M, { document: richDocument() })
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected)
const tally = values => values.reduce((out, value) => ({ ...out, [value]: (out[value] ?? 0) + 1 }), {})

// One object per activity: identity, version, provenance and lists.
function rows({ plan: { tables: t } }) {
  const by = (table, id) => t[table].filter(row => row.activity_id === id)
  return t.activity.map(row => ({
    ...row, ...by('activity_version', row.activity_id)[0], copy: by('activity_copy_provenance', row.activity_id)[0],
    coaches: by('activity_coach', row.activity_id).map(entry => entry.coach),
    groups: by('activity_group', row.activity_id).map(entry => entry.training_group ?? `?${entry.unresolved_group_ref}`),
    people: by('activity_participant', row.activity_id).map(entry => [entry.skater, entry.status])
  }))
}
const all = rows(rich)
const sources = new Map(rich.plan.tables.source_activity.map(row => [row.source_key, row]))
const sourceOf = row => sources.get(row.origin_source_activity)
const verified = context => same(failed(M.verifyPlan(context)), [])
// A document whose last row was made by `change`; returns context and that row.
async function edited(edit, source = fixture) {
  const context = await prepare(M, { document: plannerDocument(edit, source) })
  verified(context)
  return rows(context)
}
async function sourceOnly(change) {
  const source = structuredClone(fixture)
  change(source)
  const context = await prepare(M, { document: plannerDocument(() => {}, source) })
  verified(context)
  return context.plan.tables
}

test('V-01 an unedited file: one primary row per source activity', async () => {
  const context = await prepare(M, { document: plannerDocument() })
  verified(context)
  same(tally(rows(context).map(row => row.creation_kind)), { source: 10 })
  assert.equal(context.plan.tables.source_activity.length, 10)
})

test('V-03 formats 1, 2 and 3', async () => {
  const first = plannerDocument()
  const second = plannerDocument((w, find) => {
    const item = find('SYN-A', () => true)
    const part = { resource: 'RES-N', span: { start: 540, end: 570 }, coaches: [], groups: [], participants: [] }
    w.apply({ action: 'split', id: item.id, fields: { parts: [part, { ...part, span: { start: 570, end: 600 } }] } })
  })
  for (const [document, version] of [[first, 1], [second, 2], [richDocument(), 3]]) {
    assert.equal(document.version, version)
    const context = await prepare(M, { document })
    assert.equal(context.archival.operational_snapshot[0].format_version, version)
    verified(context)
  }
})

test('V-04 optional source fields: absent and null are one value, text is kept', async () => {
  const values = { absent: undefined, null: null, empty: '', set: 'text' }
  for (const [name, value] of Object.entries(values)) {
    const t = await sourceOnly(source => {
      const [block] = source.schedules[0].blocks
      const [activity] = block.activities
      for (const [object, keys] of [[activity, ['subtype', 'assignment_granularity', 'status']], [block, ['source_cell']], [source, ['classification']]]) {
        for (const key of keys) { if (value === undefined) delete object[key]; else object[key] = value }
      }
    })
    const stored = value ?? null
    const row = t.source_activity[0]
    same([row.subtype, row.assignment_granularity, row.source_status, t.source_block[0].source_cell, t.extraction[0].classification], Array(5).fill(stored), name)
  }
})

test('V-05 reference entities that no week uses are kept', () => {
  const t = rich.plan.tables
  assert.ok(t.coach.some(row => row.legacy_value === 'COA-9') && t.resource.some(row => row.legacy_value === 'RES-X'))
  assert.ok(t.training_group.some(row => row.legacy_value === 'GRP-9') && t.skater.some(row => row.legacy_value === 'SKA-9'))
  assert.equal(t.legacy_identifier.length, t.coach.length + t.resource.length + t.training_group.length + t.skater.length)
})

test('V-06 V-07 comments and names are stored exactly', async () => {
  const comments = ['  spaces  ', '"quoted" \'single\'\n\r\n\ttab', "<b>&amp;</b>'; DROP TABLE x;--", 'é\u0301 \u{1f600} \u200b', `${'\u{1f600}'.repeat(999)}ab`]
  for (const comment of comments) {
    const [row] = (await edited(w => w.apply({ action: 'create', fields: { ...clean, comment } }))).slice(-1)
    assert.equal(row.comment, comment)
  }
  assert.equal(comments.at(-1).length, 2000)
  const t = await sourceOnly(source => { source.reference.groups[0].name = ' Équipe <i>\u{1f600}</i> ' })
  assert.equal(t.training_group[0].name, ' Équipe <i>\u{1f600}</i> ')
})

test('V-08 I-27 archive-only content leaves no text in the plan', () => {
  const text = JSON.stringify(rich.plan)
  for (const value of ['printed', 'unsure', 'DIV-SYN', 'PKG-SYN', 'SLOT-SYN']) assert.ok(!text.includes(value), value)
  assert.ok(rich.plan.tables.resource.every(row => row.kind === null))
  // IR-08: the report counts what stays in the archive.
  const source = structuredClone(fixture)
  source.reference = { ...source.reference, resources: source.reference.resources.map((entry, i) => ({ ...entry, kind: i ? null : 'ice' })),
    groups: source.reference.groups.map((entry, i) => ({ id: entry.id, name: entry.name, ...(i === 0 && { division: 'D', packages: [], slots: ['S'] }) })) }
  for (const week of source.schedules) for (const block of week.blocks) for (const activity of block.activities) delete activity.participants
  source.schedules[0].blocks[0].activities[0].participants = [{ skater_id: 'SKA-1', status: 'listed', label: 'x' }, { status: 'ambiguous', label: null, candidates: ['SKA-1'] }]
  same(archiveOnly(source), { resourceKinds: 1, groupDivisions: 1, groupPackages: 1, groupSlots: 1, participantLabels: 1, participantCandidates: 1 })
})

test('W-01 W-02 a source week without block and a block without activity', async () => {
  const t = await sourceOnly(source => { source.schedules[1].blocks = []; source.schedules[0].blocks[0].activities = [] })
  same(t.planning_week.map(row => [row.week_code, row.source_week]), [['SYN-A', 'SYN-A'], ['SYN-B', 'SYN-B']])
  assert.equal(t.planning_revision.length, 2)
  assert.ok(t.source_block.some(row => row.block_key === 'W1-1') && !t.source_activity.some(row => row.source_block === 'W1-1'))
})

test('W-03 W-04 W-05 W-13 blank, partly filled and emptied weeks keep file order', async () => {
  same(rich.plan.tables.planning_week.map(row => [row.week_code, row.week_origin]), [
    ['SYN-A1', 'source'], ['SYN-B2', 'source'], ['SYN-COPY3', 'planner_draft'], ['SYN-AGAIN4', 'planner_draft'],
    ['SYN-TPL5', 'planner_draft'], ['SYN-OLD6', 'planner_draft'], ['SYN-EMPTY7', 'planner_draft']])
  assert.equal(all.filter(row => row.planning_week === 'SYN-EMPTY7').length, 1)
  const list = await edited((w, find) => {
    w.apply({ action: 'createWeek', fields: { code: 'D1', dateStart: '2032-03-15', mode: 'blank' } })
    w.apply({ action: 'createWeek', fields: { code: 'D2', dateStart: '2032-03-22', mode: 'blank' } })
    for (let item; (item = find('SYN-B', () => true));) {
      w.apply({ action: 'update', id: item.id, fields: { week: 'D1', day: item.day, resource: item.resource, type: item.type, span: item.span,
        coaches: item.coaches.ids, groups: item.groups.ids, comment: '' } })
    }
  })
  same(tally(list.map(row => row.planning_week)), { 'SYN-A': 7, D1: 3 })
  assert.ok(list.filter(row => row.planning_week === 'D1').every(row => row.origin_source_activity.includes('SYN-B') && row.creation_kind === 'source'))
})

test('W-06 ISO weeks across years', async () => {
  const t = await sourceOnly(source => { source.schedules[0].date_start = '2029-12-31'; source.schedules[1].date_start = '2026-12-28' })
  same(t.planning_week.map(row => row.iso_week), [1, 53])
  assert.equal(rich.plan.tables.planning_week.at(-1).iso_week, 53)
})

test('W-07 W-08 alternate blocks and unknown block times', () => {
  const t = rich.plan.tables
  same(t.source_block.filter(row => row.is_alternate).map(row => row.block_key), ['W1-3'])
  const unknown = t.source_block.find(row => row.block_key === 'W1-6')
  same([unknown.start_min, unknown.end_min], [null, null])
  const row = all.find(entry => entry.origin_source_activity?.includes('W1-6'))
  same([row.time_mode, row.time_source, row.start_min], ['inherited', 'unknown', null])
})

test('W-09 W-10 W-11 own intervals: known, unknown, absent, and 24:00', () => {
  const states = rich.plan.tables.source_activity.filter(row => row.source_block === 'W1-7').map(row => [row.own_time_state, row.own_start_min, row.own_end_min])
  same(states, [['known', 480, 500], ['unknown', null, null], ['absent', null, null]])
  const times = all.filter(row => row.creation_kind === 'source' && row.origin_source_activity.includes('W1-7')).map(row => [row.time_source, row.start_min, row.end_min])
  same(times, [['activity', 480, 500], ['unknown', null, null], ['block', 1350, 1440]])
  assert.ok(all.some(row => row.time_mode === 'individual' && row.end_min === 1440))
})

test('W-12 scope_review keeps its raw value', async () => {
  for (const value of [undefined, null, false, true, '', 'text']) {
    const t = await sourceOnly(source => {
      const [block] = source.schedules[0].blocks
      if (value === undefined) delete block.scope_review; else block.scope_review = value
    })
    assert.equal(t.source_block[0].scope_review, value ?? null)
  }
})

test('S-01 the four states of coach and group lists stay distinct', async () => {
  const lists = { absent: undefined, unknown: null, none: [], listed: ['COA-2', 'COA-1'] }
  for (const [state, ids] of Object.entries(lists)) {
    const source = structuredClone(fixture)
    const [activity] = source.schedules[0].blocks[0].activities
    if (ids === undefined) delete activity.coach_ids; else activity.coach_ids = ids
    if (ids === undefined) delete activity.group_ids; else activity.group_ids = ids?.map(id => id.replace('COA', 'GRP')) ?? null
    const [row] = await edited(() => {}, source)
    same([row.coach_list_state, row.group_list_state, row.coaches], [state, state, ids ?? []])
  }
})

test('S-02 S-03 S-04 removed, restored and reordered lists', async () => {
  const pick = item => item.coaches.ids.length === 2
  const change = (w, item, coaches) => w.apply({ action: 'update', id: item.id, fields: { week: item.week, day: item.day, resource: item.resource,
    type: item.type, span: item.span, coaches, groups: item.groups.ids, comment: '' } })
  const removed = await edited((w, find) => change(w, find('SYN-A', pick), []))
  same([removed[0].coach_list_state, removed[0].coaches], ['none', []])
  const restored = await edited((w, find) => {
    const item = find('SYN-A', entry => entry.coaches.state === 'unknown')
    change(w, item, ['COA-1'])
    change(w, item, [])
  })
  assert.equal(restored.find(row => sourcesWith(row, 'W1-6')).coach_list_state, 'unknown')
  const reordered = await edited((w, find) => change(w, find('SYN-A', pick), ['COA-2', 'COA-1']))
  same([reordered[0].coach_list_state, reordered[0].coaches], ['listed', ['COA-2', 'COA-1']])
})
const sourcesWith = (row, block) => row.origin_source_activity?.includes(block)

test('S-05 an unresolved group stays on its activity and on its copies', async () => {
  const list = await edited(w => w.apply({ action: 'createWeek', fields: { code: 'D1', dateStart: '2032-03-15', mode: 'week', source: 'SYN-B' } }))
  same(list.filter(row => row.groups.includes('?GRP-7')).map(row => row.creation_kind), ['source', 'week_copy'])
})

test('S-06 S-12 source participants: states, labels and candidates', () => {
  const states = rich.plan.tables.source_activity.map(row => row.participant_list_state)
  same(new Set(states).size, 4)
  for (const row of all.filter(entry => entry.participant_origin === 'source')) assert.equal(row.participant_list_state, sourceOf(row).participant_list_state)
  same(rich.plan.tables.source_participant.filter(row => row.source_activity.includes('W1-7')).map(row => [row.skater, row.has_label, row.candidate_count]),
    [['SKA-2', true, 0], [null, false, 0], [null, true, 2], ['SKA-3', false, 0]])
})

test('S-07 S-08 S-09 statuses, slots without a skater, chosen participants', () => {
  const statuses = new Set(all.flatMap(row => row.people.map(([, status]) => status)))
  for (const status of ['matched', 'listed', 'ambiguous', 'free', 'unconfirmed', `${MARK}-status`]) assert.ok(statuses.has(status), status)
  const slots = all.find(row => row.creation_kind === 'source' && sourcesWith(row, 'W1-7') && row.people.length === 4)
  same(slots.people.map(([skater]) => skater), ['SKA-2', null, null, 'SKA-3'])
  const chosen = all.find(row => row.comment === `${MARK} kept` && row.creation_kind === 'source')
  same([chosen.participant_origin, chosen.people], ['operational', [['SKA-1', 'listed']]])
})

test('S-10 S-11 an explicit empty selection stays, a stale copied list is dropped', () => {
  const empty = all.find(row => row.creation_kind === 'source' && row.participant_origin === 'operational' && row.participant_list_state === 'none')
  same([empty.people, sourceOf(empty).participant_list_state], [[], 'unknown'])
  const stale = rich.document.activities.filter(row => row.participantItems && row.copiedParticipants)
  assert.equal(stale.length, 1)
  const row = all.find(entry => entry.activity_id === stale[0].id)
  // The editor keeps the status of a participant who was already there.
  same([row.creation_kind, row.participant_origin, row.people], ['duplicated', 'operational', [['SKA-2', 'unconfirmed']]])
})

test('L-01 to L-07 every creation kind, with its provenance', async () => {
  const kinds = tally(all.map(row => row.creation_kind))
  same(Object.keys(kinds).sort(), ['created', 'duplicated', 'source', 'split_part', 'template_copy', 'week_copy'])
  for (const row of all.filter(entry => ['created', 'duplicated'].includes(entry.creation_kind))) same([row.time_mode, row.time_source], ['individual', 'activity'])
  const copied = all.filter(row => row.participant_origin === 'copied')
  same(tally(copied.map(row => row.participant_list_state)), { absent: 1, listed: 1 })
  assert.ok(copied.flatMap(row => row.people).every(([, status]) => status === 'unconfirmed'))
  // Week copies, with and without private lessons.
  for (const includeCP of [true, false]) {
    const list = await edited(w => w.apply({ action: 'createWeek', fields: { code: 'D1', dateStart: '2032-03-15', mode: 'week', source: 'SYN-A', includeCP } }))
    assert.equal(list.filter(row => row.creation_kind === 'week_copy' && row.activity_type === 'cp').length, includeCP ? 1 : 0)
  }
  // A copy of a copy keeps the source key; a copy of a created row has none.
  const again = all.filter(row => row.planning_week === 'SYN-AGAIN4' && row.creation_kind === 'week_copy')
  assert.ok(again.length && again.every(row => row.copy.copied_from_week === 'SYN-COPY3'))
  assert.ok(again.some(row => row.copy.source_key !== null) && again.some(row => row.copy.source_key === null))
  // Template copies: the second template was deleted.
  const live = all.filter(row => row.planning_week === 'SYN-TPL5' && row.creation_kind === 'template_copy')
  const dead = all.filter(row => row.planning_week === 'SYN-OLD6')
  assert.ok(live.length && live.every(row => row.copy.template === row.copy.template_legacy_id && row.copy.template_name === `${MARK} Équipe`))
  assert.ok(dead.length && dead.every(row => row.copy.template === null && row.copy.template_legacy_id !== null))
  // Moves: origin unchanged, inherited interval kept.
  const moved = all.filter(row => row.creation_kind === 'source' && sourceOf(row).source_week !== row.planning_week)
  same(moved.map(row => [row.planning_week, row.time_mode, row.time_source]).sort(), [['SYN-A1', 'inherited', 'activity'], ['SYN-EMPTY7', 'inherited', 'block']])
  // Split parts of a source row, of a part, of a created row and of a copy.
  const parts = all.filter(row => row.creation_kind === 'split_part')
  assert.equal(parts.length, 4)
  for (const row of parts) {
    const parent = all.find(entry => entry.activity_id === row.split_from)
    same([row.origin_source_activity, row.copy?.source_key ?? null], [parent.origin_source_activity, parent.copy?.source_key ?? null])
  }
  assert.ok(parts.some(row => all.find(entry => entry.activity_id === row.split_from).creation_kind === 'split_part'))
})

test('L-08 S-09 a split part before its parent; another origin is refused', async () => {
  const document = plannerDocument((w, find) => {
    const item = find('SYN-A', entry => entry.type === 'cp')
    const part = { resource: 'RES-N', span: { start: 540, end: 570 }, coaches: [], groups: [], participants: [0] }
    w.apply({ action: 'split', id: item.id, fields: { parts: [part, { ...part, participants: [1] }] } })
  })
  document.activities.unshift(document.activities.pop())
  const context = await prepare(M, { document })
  verified(context)
  assert.equal(context.plan.tables.activity[0].creation_kind, 'split_part')
  // The database would skip this comparison: the importer makes it.
  const damaged = structuredClone(context.plan)
  damaged.tables.activity[0].origin_source_activity = damaged.tables.activity.at(-1).origin_source_activity
  assert.ok(failed(M.verifyPlan({ ...context, plan: damaged })).includes('V5 storage'))
  document.activities[0].origin = document.activities.at(-1).origin
  await assert.rejects(prepare(M, { document }), { name: 'Refusal' })
})

test('L-09 to L-13 merges: hidden rows keep all their content', () => {
  const replaced = all.filter(row => row.replaced_by !== null)
  assert.equal(replaced.length, 3)
  const hidden = replaced.find(row => row.comment === `${MARK} hidden`)
  same([hidden.coaches, hidden.groups, hidden.people], [['COA-2', 'COA-9'], ['GRP-2'], [['SKA-2', 'listed'], ['SKA-3', 'listed'], ['SKA-1', 'listed']]])
  const target = row => all.find(entry => entry.activity_id === row.replaced_by)
  assert.ok(replaced.some(row => target(row) === hidden), 'chain')
  same([hidden.planning_week, target(hidden).planning_week], ['SYN-A1', 'SYN-COPY3'])
  assert.ok(replaced.some(row => target(row).is_cancelled))
})

test('L-14 L-15 cancelled, restored and commented rows', () => {
  assert.equal(all.filter(row => row.is_cancelled).length, 2)
  assert.ok(all.some(row => row.start_min === 1380 && !row.is_cancelled))
  const view = rich.view.weeks.get('SYN-A1').activities
  assert.ok(view.some(item => item.change === 'Modified') && view.some(item => item.change === ''))
})

test('L-16 template items keep their order and their content', () => {
  const t = rich.plan.tables
  const [template] = rich.document.templates
  same(t.template_item.map(row => row.position), template.items.map((_, index) => index))
  same(t.template_item.map(row => row.snapshot.copied_from.activity), template.items.map(item => item.copiedFrom.activityId))
  assert.ok(template.items.length > 5)
})

test('L-16 IR-02 a stored template item, written by hand, with a known and an unresolved group', async () => {
  const source = structuredClone(fixture)
  source.schedules[0].blocks = [{ ...source.schedules[0].blocks[0], id: 'B-1', day: 2, start: '10:00', end: '11:00', resource_id: 'RES-N', activities: [
    { type: 'group_or_off_ice', coach_ids: ['COA-2', 'COA-1'], group_ids: ['GRP-2', 'GRP-7'], group_reference_unresolved: true }] }]
  const document = plannerDocument(w => w.apply({ action: 'createTemplate', fields: { name: 'T', week: 'SYN-A', includeCP: true } }), source)
  const context = await prepare(M, { document })
  verified(context)
  same(context.plan.tables.template_item.map(row => row.snapshot), [{
    week: 'SYN-A', day: 2, resource: 'RES-N', activity_type: 'group_or_off_ice', start_min: 600, end_min: 660, coaches: ['COA-2', 'COA-1'],
    groups: [{ training_group: 'GRP-2', unresolved_group_ref: null }, { training_group: null, unresolved_group_ref: 'GRP-7' }], comment: '',
    copied_from: {
      activity: document.activities.find(row => row.origin.includes('B-1')).id, week: 'SYN-A', time_source: 'block', start_min: 600, end_min: 660,
      source_key: JSON.stringify([source.extractionVersion, source.schedules[0].season, 'SYN-A', 'B-1', 0])
    }
  }])
})

test('IR-08 IR-09 U6 and U8 count exactly what is not stored', () => {
  const document = plannerDocument(w => {
    const made = w.apply({ action: 'create', fields: clean })
    const part = { resource: 'RES-N', coaches: [], groups: [], participants: [] }
    w.apply({ action: 'split', id: made, fields: { parts: [{ ...part, span: { start: 600, end: 630 } }, { ...part, span: { start: 630, end: 660 } }] } })
    w.apply({ action: 'create', fields: { ...clean, day: 3 } })
  })
  delete document.source.schedules[0].blocks[0].scope_review
  const before = distinctions(document)
  assert.equal(before.U8, 1)
  const added = change => { const copy = structuredClone(document); change(copy.source.schedules[0].blocks[0], copy.source); return distinctions(copy).U6 - before.U6 }
  assert.equal(added(b => { b.scope_review = false }), 0, 'stored as it is')
  assert.equal(added(b => { b.scope_review = null }), 1)
  assert.equal(added((_, s) => { s.classification = null }), 1)
  assert.equal(added(b => { b.activities.push({ type: 'cp', participants: [{ skater_id: null, status: 'free', label: null, candidates: [] }] }) }), 3)
})

test('U11 a drag away and back is the only accepted difference with the planner', async () => {
  const document = plannerDocument()
  const { week, day, type, comment, span, groups, coaches, resource } = document.activities[0].fields
  document.activities[0].fields = { week, day, type, comment, span, groups, coaches, resource }
  const context = await prepare(M, { document })
  assert.equal(context.view.weeks.get('SYN-A').activities[0].change, 'Modified')
  const result = M.verifyPlan(context)
  same([failed(result), keyOrderRows(context.document)], [[], 1])
  // The same marker without a key-order cause is a failure.
  const view = { ...context.view, weeks: new Map(context.view.weeks) }
  view.weeks.set('SYN-A', { ...view.weeks.get('SYN-A'), activities: view.weeks.get('SYN-A').activities.map((item, index) => (index === 1 ? { ...item, change: 'Modified' } : item)) })
  same(failed(M.verifyPlan({ ...context, view })), ['V1 projection'])
})

test('profile choices: label form and affiliation date', async () => {
  const document = plannerDocument(() => {}, richSource())
  const profile = { ...defaultProfile(), skaterLabelForm: 'source', affiliationStart: { rule: 'date', date: '2031-08-01' }, season: { startsOn: '2031-08-01', endsOn: '2032-07-31' } }
  const context = await prepare(M, { document, profile })
  verified(context)
  const t = context.plan.tables
  assert.equal(t.skater[0].display_label, `${MARK}SKA-1 Family`)
  assert.equal(rich.plan.tables.skater[0].display_label, `${MARK}SKA-1 F.`)
  same([t.coach_section[0].valid_from, t.season[0].starts_on, rich.plan.tables.coach_section[0].valid_from], ['2031-08-01', '2031-08-01', '2032-03-01'])
})

test('a planning layer is written for nothing else: no account, grant, role or workspace table', () => {
  for (const table of ['account', 'access_grant', 'role', 'permission', 'role_permission', 'retention_policy', 'edit_workspace', 'external_identity']) {
    assert.ok(!Object.hasOwn(rich.plan.tables, table))
  }
})
