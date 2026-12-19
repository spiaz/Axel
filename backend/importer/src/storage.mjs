// Constraints of the qualified schema (migrations M02 to M07) that can be
// checked without a database. Second net after the pre-check: a failure here is
// a defect of the importer, reported by table, column and number only.
//
// Not covered, on purpose: Unicode folding of template names (RC-IMP-05) and
// everything that depends on the content of the target database.

import { PLAN_FORMAT, TEMPLATE_ITEM_FORMAT } from './constants.mjs'

const blank = value => /^ *$/.test(value)
const string = value => typeof value === 'string' && !value.includes('\0') && value.isWellFormed()
const text = value => string(value) && !blank(value)
const nonempty = value => string(value) && value !== ''
const bool = value => typeof value === 'boolean'
const int = (min, max) => value => Number.isInteger(value) && value >= min && value <= max
const small = int(0, 32767)
const oneOf = (...values) => value => values.includes(value)
const nullable = rule => value => value === null || rule(value)
const nothing = value => value === null
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const day = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001') return false
  const date = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}
const monday = value => day(value) && new Date(value + 'T00:00:00Z').getUTCDay() === 1
const identifiers = value => Array.isArray(value) && value.every(nonempty) && new Set(value).size === value.length
const scalar = value => bool(value) || string(value)
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const minute = nullable(int(0, 1440))
// An object with exactly these keys.
const record = rules => value => object(value) && Object.keys(value).length === Object.keys(rules).length &&
  Object.entries(rules).every(([key, rule]) => Object.hasOwn(value, key) && rule(value[key]))
const states = oneOf('absent', 'unknown', 'none', 'listed')
const timeSource = oneOf('unknown', 'block', 'activity')
const period = { section: text, valid_from: day, valid_to: nothing }

const comment = value => string(value) && value.length <= 2000
const interval = row => (row.start_min === null) === (row.end_min === null) && (row.start_min === null || row.start_min < row.end_min)
const timed = row => interval(row) && (row.time_source === 'unknown') === (row.start_min === null)
const groupTarget = row => (row.training_group === null) !== (row.unresolved_group_ref === null)

// The stored form axel-template-item-1.
const snapshotGroup = record({ training_group: nullable(nonempty), unresolved_group_ref: nullable(nonempty) })
const snapshotCopy = record({ activity: uuid, week: text, time_source: timeSource, start_min: minute, end_min: minute, source_key: nullable(nonempty) })
const snapshotFields = record({
  week: text, day: int(0, 6), resource: nonempty, activity_type: text, start_min: minute, end_min: minute, coaches: identifiers,
  groups: value => Array.isArray(value) && value.every(entry => snapshotGroup(entry) && groupTarget(entry)), comment, copied_from: snapshotCopy
})
const snapshot = value => snapshotFields(value) && interval(value) && timed(value.copied_from)

// The 27 tables of the semantic plan.
export const TABLES = {
  organisation: { code: text, name: text },
  season: { code: text, starts_on: nullable(day), ends_on: nullable(day) },
  section: { organisation: text, code: text, name: text, timezone: text },
  section_season: { section: text, season: text },
  resource: { legacy_value: nonempty, organisation: text, name: text, kind: nothing },
  resource_section: { resource: nonempty, ...period },
  coach: { legacy_value: nonempty, organisation: text, display_label: text },
  coach_section: { coach: nonempty, ...period },
  training_group: { legacy_value: nonempty, section: text, name: text, division: nothing, package_definition: nothing, slot_definition: nothing },
  skater: { legacy_value: nonempty, organisation: text, display_label: text },
  skater_section: { skater: nonempty, ...period, eligibility: nothing },
  legacy_identifier: { id_kind: oneOf('resource', 'coach', 'group', 'skater'), namespace: text, legacy_value: nonempty },
  extraction: {
    section: text, season: text, extraction_version: text, canonical_sha256: hash, schema_version: text, classification: nullable(string)
  },
  source_week: {
    week_code: text, date_start: monday, timezone: text, day_index_convention: string, schema_version: string,
    classification: nullable(string), position: small
  },
  source_block: {
    source_week: text, block_key: nonempty, position: small, day: int(0, 6), start_min: minute, end_min: minute, resource: nonempty,
    source_cell: nullable(string), is_alternate: bool, uncertain_source: bool, scope_review: nullable(scalar)
  },
  source_activity: {
    source_week: text, source_block: nonempty, position: small, source_key: nonempty, activity_type: text, subtype: nullable(string),
    assignment_granularity: nullable(string), source_status: nullable(string), group_reference_unresolved: bool,
    own_time_state: oneOf('absent', 'unknown', 'known'), own_start_min: minute, own_end_min: minute,
    coach_list_state: states, coach_refs: identifiers, group_list_state: states, group_refs: identifiers, participant_list_state: states
  },
  source_participant: {
    source_activity: nonempty, position: small, skater: nullable(nonempty), status: text, has_label: bool, candidate_count: small
  },
  planning_week: {
    section: text, season: text, week_code: value => string(value) && /^[A-Za-z0-9_-]+$/.test(value), date_start: monday,
    iso_week: int(1, 53), week_origin: oneOf('source', 'planner_draft'), source_week: nullable(text)
  },
  planning_revision: {
    planning_week: text, based_on_revision: nothing, revision_no: oneOf(1), state: oneOf('draft'), state_origin: oneOf('migrated_default'),
    version: oneOf(0), reason: nothing, validated_at: nothing
  },
  activity: {
    activity_id: uuid, section: text, origin_source_activity: nullable(nonempty), split_from: nullable(uuid),
    creation_kind: oneOf('source', 'week_copy', 'template_copy', 'created', 'duplicated', 'split_part')
  },
  activity_copy_provenance: {
    activity_id: uuid, copied_from_activity: uuid, copied_from_week: text, source_activity: nullable(nonempty), template: nullable(uuid),
    time_source: timeSource, start_min: minute, end_min: minute, source_key: nullable(nonempty),
    template_legacy_id: nullable(uuid), template_name: nullable(string)
  },
  activity_version: {
    activity_id: uuid, planning_week: text, resource: nonempty, replaced_by: nullable(uuid), day: int(0, 6), activity_type: text,
    time_mode: oneOf('inherited', 'individual'), time_source: timeSource, start_min: minute, end_min: minute,
    comment, is_cancelled: bool, coach_list_state: states, group_list_state: states,
    participant_list_state: states, participant_origin: oneOf('operational', 'source', 'copied', 'none')
  },
  activity_coach: { activity_id: uuid, coach: nonempty, position: small },
  activity_group: { activity_id: uuid, position: small, training_group: nullable(nonempty), unresolved_group_ref: nullable(nonempty) },
  activity_participant: { activity_id: uuid, position: small, skater: nullable(nonempty), status: text },
  template: {
    template_id: uuid, section: text, source_planning_week: text, deleted_at: nothing,
    name: value => string(value) && value.length >= 1 && value.length <= 100 && value === value.trim()
  },
  template_item: { template_id: uuid, position: small, snapshot, snapshot_format: oneOf(TEMPLATE_ITEM_FORMAT) }
}

// Rules over several columns of one row.
const ROW_RULES = [
  ['season period', 'season', r => r.starts_on === null || r.ends_on === null || r.ends_on > r.starts_on],
  ['block interval', 'source_block', interval],
  ['own interval', 'source_activity', r => interval({ start_min: r.own_start_min, end_min: r.own_end_min }) &&
    (r.own_time_state === 'known') === (r.own_start_min !== null)],
  ['source coach list', 'source_activity', r => (r.coach_list_state === 'listed') === (r.coach_refs.length > 0)],
  ['source group list', 'source_activity', r => (r.group_list_state === 'listed') === (r.group_refs.length > 0)],
  ['week origin', 'planning_week', r => (r.week_origin === 'source') === (r.source_week !== null)],
  ['split kind', 'activity', r => (r.creation_kind === 'split_part') === (r.split_from !== null) && r.split_from !== r.activity_id],
  ['origin kind', 'activity', r => r.creation_kind === 'split_part' || (r.creation_kind === 'source') === (r.origin_source_activity !== null)],
  ['copy time', 'activity_copy_provenance', timed],
  ['copy source', 'activity_copy_provenance', r => r.copied_from_activity !== r.activity_id && r.source_activity === r.source_key],
  ['copy template', 'activity_copy_provenance', r => (r.template_legacy_id === null) === (r.template_name === null) &&
    (r.template === null || r.template === r.template_legacy_id)],
  ['version time', 'activity_version', r => timed(r) && (r.time_mode === 'inherited' || r.time_source === 'activity')],
  ['version replaced', 'activity_version', r => r.replaced_by === null || (!r.is_cancelled && r.replaced_by !== r.activity_id)],
  ['participant origin', 'activity_version', ({ participant_origin: origin, participant_list_state: state }) =>
    origin === 'source' || (origin === 'operational' && ['none', 'listed'].includes(state)) ||
    (origin === 'copied' && ['listed', 'absent'].includes(state)) || (origin === 'none' && state === 'absent')],
  ['group target', 'activity_group', groupTarget]
]

// Unique keys. `?column`: a null is not compared. `~column`: ASCII case ignored.
const UNIQUE = {
  resource: ['legacy_value'],
  coach: ['legacy_value'],
  training_group: ['legacy_value'],
  skater: ['legacy_value'],
  resource_section: ['resource'],
  coach_section: ['coach'],
  skater_section: ['skater'],
  legacy_identifier: ['id_kind namespace legacy_value'],
  source_week: ['week_code', 'position'],
  source_block: ['source_week block_key', 'source_week position'],
  source_activity: ['source_key', 'source_week source_block position'],
  source_participant: ['source_activity position', 'source_activity ?skater'],
  planning_week: ['~week_code', 'date_start', '?source_week'],
  planning_revision: ['planning_week'],
  activity: ['activity_id'],
  activity_copy_provenance: ['activity_id'],
  activity_version: ['activity_id'],
  activity_coach: ['activity_id position', 'activity_id coach'],
  activity_group: ['activity_id position', 'activity_id ?training_group', 'activity_id ?unresolved_group_ref'],
  activity_participant: ['activity_id position', 'activity_id ?skater'],
  template: ['template_id'],
  template_item: ['template_id position']
}

// Foreign keys: target table and key -> columns that point to it.
const REFERENCES = {
  'organisation code': ['section.organisation', 'resource.organisation', 'coach.organisation', 'skater.organisation'],
  'season code': ['section_season.season', 'extraction.season', 'planning_week.season'],
  'section code': ['section_season.section', 'training_group.section', 'resource_section.section', 'coach_section.section', 'skater_section.section',
    'extraction.section', 'planning_week.section', 'activity.section', 'template.section'],
  'resource legacy_value': ['resource_section.resource', 'source_block.resource', 'activity_version.resource'],
  'coach legacy_value': ['coach_section.coach', 'activity_coach.coach'],
  'training_group legacy_value': ['activity_group.training_group'],
  'skater legacy_value': ['skater_section.skater', 'source_participant.skater', 'activity_participant.skater'],
  'source_week week_code': ['source_block.source_week', 'source_activity.source_week', 'planning_week.source_week'],
  'source_activity source_key': ['source_participant.source_activity', 'activity.origin_source_activity', 'activity_copy_provenance.source_activity'],
  'planning_week week_code': ['planning_revision.planning_week', 'activity_version.planning_week', 'activity_copy_provenance.copied_from_week',
    'template.source_planning_week'],
  'activity activity_id': ['activity.split_from', 'activity_version.activity_id', 'activity_version.replaced_by', 'activity_copy_provenance.activity_id',
    'activity_copy_provenance.copied_from_activity'],
  'activity_version activity_id': ['activity_coach.activity_id', 'activity_group.activity_id', 'activity_participant.activity_id'],
  'template template_id': ['template_item.template_id', 'activity_copy_provenance.template']
}

// Returns a map: name of the violated rule -> number of rows.
export function storageFailures(plan) {
  const failures = new Map()
  const fail = name => failures.set(name, (failures.get(name) ?? 0) + 1)
  const { tables } = plan
  if (plan.format !== PLAN_FORMAT || Object.keys(plan).sort().join() !== 'format,tables') fail('plan form')
  for (const name of Object.keys(tables)) if (!Object.hasOwn(TABLES, name)) fail('unknown table')
  for (const [table, columns] of Object.entries(TABLES)) {
    if (!Array.isArray(tables[table])) { fail(`${table} missing`); continue }
    for (const row of tables[table]) {
      if (Object.keys(row).some(column => !Object.hasOwn(columns, column))) fail(`${table} unknown column`)
      for (const [column, rule] of Object.entries(columns)) if (!rule(row[column])) fail(`${table}.${column}`)
    }
  }
  // The following rules need well-typed rows.
  if (failures.size) return failures

  for (const [name, table, test] of ROW_RULES) for (const row of tables[table]) if (!test(row)) fail(name)
  for (const [table, keys] of Object.entries(UNIQUE)) {
    for (const key of keys) {
      const columns = key.split(' ').map(column => ({ name: column.replace(/^[?~]/, ''), optional: column[0] === '?', fold: column[0] === '~' }))
      const seen = new Set()
      for (const row of tables[table]) {
        if (columns.some(({ name, optional }) => optional && row[name] === null)) continue
        const value = JSON.stringify(columns.map(({ name, fold }) => (fold ? row[name].toLowerCase() : row[name])))
        if (seen.has(value)) fail(`${table} unique (${columns.map(({ name }) => name).join(', ')})`)
        seen.add(value)
      }
    }
  }
  for (const [target, columns] of Object.entries(REFERENCES)) {
    const [table, key] = target.split(' ')
    const known = new Set(tables[table].map(row => row[key]))
    for (const reference of columns) {
      const [from, column] = reference.split('.')
      for (const row of tables[from]) if (row[column] !== null && !known.has(row[column])) fail(`${reference} reference`)
    }
  }
  crossTableFailures(tables, fail)
  return failures
}

// Rules that the database checks with triggers over several tables.
function crossTableFailures(tables, fail) {
  const owners = (table, key) => new Set(tables[table].map(row => row[key]))
  const listed = (table, key, state, children) => {
    for (const row of tables[table]) if ((row[state] === 'listed') !== children.has(row[key])) fail(`${table}.${state} rows (I-16)`)
  }
  listed('source_activity', 'source_key', 'participant_list_state', owners('source_participant', 'source_activity'))
  listed('activity_version', 'activity_id', 'coach_list_state', owners('activity_coach', 'activity_id'))
  listed('activity_version', 'activity_id', 'group_list_state', owners('activity_group', 'activity_id'))
  listed('activity_version', 'activity_id', 'participant_list_state', owners('activity_participant', 'activity_id'))
  if (tables.activity_version.length !== tables.activity.length) fail('one version per activity')
  const blocks = new Set(tables.source_block.map(row => JSON.stringify([row.source_week, row.block_key])))
  for (const row of tables.source_activity) if (!blocks.has(JSON.stringify([row.source_week, row.source_block]))) fail('source_activity.source_block reference')

  const activities = new Map(tables.activity.map(row => [row.activity_id, row]))
  const copies = new Map(tables.activity_copy_provenance.map(row => [row.activity_id, row]))
  const primaries = new Set()
  for (const row of tables.activity) {
    if (row.split_from === null && row.origin_source_activity !== null) {
      if (primaries.has(row.origin_source_activity)) fail('one primary activity (I-03)')
      primaries.add(row.origin_source_activity)
    }
    // S-09: the database skips this comparison when the part is inserted first.
    const parent = activities.get(row.split_from)
    if (parent && (parent.origin_source_activity !== row.origin_source_activity || parent.section !== row.section)) fail('split lineage (I-03)')
    const copy = copies.get(row.activity_id)
    if (row.creation_kind === 'split_part') continue
    if (['week_copy', 'template_copy'].includes(row.creation_kind) !== Boolean(copy)) fail('copy provenance (I-13)')
    else if (copy && (row.creation_kind === 'template_copy') !== (copy.template_legacy_id !== null)) fail('copy template (I-13)')
  }
  // I-65: an unresolved group stays where its reference source activity has it.
  const sources = new Map(tables.source_activity.map(row => [row.source_key, row]))
  for (const row of tables.activity_group) {
    if (row.unresolved_group_ref === null) continue
    const key = activities.get(row.activity_id)?.origin_source_activity ?? copies.get(row.activity_id)?.source_activity
    const reference = sources.get(key)
    if (!reference?.group_reference_unresolved || !reference.group_refs.includes(row.unresolved_group_ref)) fail('unresolved group (I-65)')
  }
}
