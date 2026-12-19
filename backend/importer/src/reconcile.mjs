// V2 to V4: verification that does not use the planner's view (RC-IMP-04).
//
// This module is written from mapping document v0.3.1 and imports neither the
// transformation nor the planner's validation. It reads the raw documents.
//
// V2 rebuilds both files from the plan alone and compares them with the raw
// files. It covers what no projection shows: replaced rows, unused references,
// lineage, source metadata, template items.
// V3 derives every computed column a second time, for all rows.
// V4 checks the archival part against the bytes that were read.
import { createHash } from 'node:crypto'
import { differences } from './json.mjs'

const has = (object, key) => Object.hasOwn(object, key)
const minutes = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3))
const clock = value => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
const interval = (from, to) => (from === null && to === null ? null : { start: from, end: to })
const sorted = list => [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

// Rows with one value in one column, in order; indexed once per array.
const indexes = new WeakMap()
function children(rows, key, value) {
  if (!indexes.has(rows)) indexes.set(rows, new Map())
  const byKey = indexes.get(rows)
  if (!byKey.has(key)) {
    const index = new Map()
    for (const row of rows) {
      if (!index.has(row[key])) index.set(row[key], [])
      index.get(row[key]).push(row)
    }
    byKey.set(key, index)
  }
  return byKey.get(key).get(value) ?? []
}

// ---- V2: what both sides look like once the documented distinctions are gone

// Absent and null optional text, and absent and false flags, are one value (U6).
// The schema version is compared as text (U7). Labels and candidates are
// reduced to what the schema keeps; reference lists are sorted (U10).
function reducedSource(source, skaterName) {
  const list = value => (value === undefined ? { absent: true } : value)
  return {
    extractionVersion: source.extractionVersion,
    classification: source.classification ?? null,
    reference: {
      resources: sorted(source.reference.resources.map(({ id, name }) => ({ id, name }))),
      coaches: sorted(source.reference.coaches.map(({ id, label }) => ({ id, label }))),
      groups: sorted(source.reference.groups.map(({ id, name }) => ({ id, name }))),
      skaters: sorted(source.reference.skaters.map(({ id, label }) => ({ id, label: skaterName(label) })))
    },
    schedules: source.schedules.map(week => ({
      schema_version: `${week.schema_version}`, season: week.season, section: week.section, classification: week.classification,
      timezone: week.timezone, day_index: week.day_index, week: week.week, date_start: week.date_start,
      blocks: week.blocks.map(block => ({
        id: block.id, day: block.day, start: block.start, end: block.end, resource_id: block.resource_id,
        source_cell: block.source_cell ?? null, alternate_yodli_column: block.alternate_yodli_column ?? false,
        uncertain_source: block.uncertain_source ?? false, scope_review: block.scope_review ?? null,
        activities: block.activities.map(activity => ({
          type: activity.type, subtype: activity.subtype ?? null, assignment_granularity: activity.assignment_granularity ?? null,
          status: activity.status ?? null, group_reference_unresolved: activity.group_reference_unresolved ?? false,
          own: has(activity, 'start') ? { start: activity.start, end: activity.end } : { absent: true },
          coach_ids: list(activity.coach_ids), group_ids: list(activity.group_ids),
          participants: Array.isArray(activity.participants) ? activity.participants.map(entry => ({
            skater_id: entry.skater_id ?? null, status: entry.status,
            label: entry.label !== undefined && entry.label !== null, candidates: (entry.candidates ?? []).length
          })) : list(activity.participants)
        }))
      }))
    }))
  }
}

function reducedWorking(document) {
  const copy = fact => fact && {
    week: fact.week, activityId: fact.activityId, timeSource: fact.timeSource, span: fact.span,
    sourceKey: fact.sourceKey, templateId: fact.templateId, templateName: fact.templateName
  }
  const fields = value => ({
    week: value.week, day: value.day, resource: value.resource, type: value.type, span: value.span,
    coaches: value.coaches, groups: value.groups, comment: value.comment
  })
  return {
    activities: document.activities.map(row => ({
      id: row.id, origin: row.origin, splitFrom: row.splitFrom, replacedBy: row.replacedBy, cancelled: row.cancelled, explicit: row.explicit,
      fields: fields(row.fields), copiedFrom: copy(row.copiedFrom), participantItems: row.participantItems,
      // A stale list next to participantItems is never read by the planner (U1).
      copiedParticipants: row.participantItems ? undefined : row.copiedParticipants
    })),
    drafts: (document.drafts ?? []).map(({ code, dateStart, isoWeek, status }) => ({ code, dateStart, isoWeek, status })),
    templates: (document.templates ?? []).map(({ id, name, week, items }) =>
      ({ id, name, week, items: items.map(item => ({ fields: fields(item.fields), copiedFrom: copy(item.copiedFrom) })) }))
  }
}

// The inverse of the transformation, from the plan alone.
function rebuild(t) {
  const listOf = (state, ids) => ({ absent: { absent: true }, unknown: null, none: [], listed: ids })[state]
  const named = (rows, key, column) => rows.map(row => ({ id: row.legacy_value, [key]: row[column] }))
  const source = {
    extractionVersion: t.extraction[0].extraction_version,
    classification: t.extraction[0].classification,
    reference: {
      resources: named(t.resource, 'name', 'name'), coaches: named(t.coach, 'label', 'display_label'),
      groups: named(t.training_group, 'name', 'name'), skaters: named(t.skater, 'label', 'display_label')
    },
    schedules: t.source_week.map(week => ({
      schema_version: week.schema_version, season: t.extraction[0].season, section: t.extraction[0].section, classification: week.classification,
      timezone: week.timezone, day_index: week.day_index_convention, week: week.week_code, date_start: week.date_start,
      blocks: children(t.source_block, 'source_week', week.week_code).map(block => ({
        id: block.block_key, day: block.day, resource_id: block.resource, source_cell: block.source_cell,
        start: block.start_min === null ? null : clock(block.start_min), end: block.end_min === null ? null : clock(block.end_min),
        alternate_yodli_column: block.is_alternate, uncertain_source: block.uncertain_source, scope_review: block.scope_review,
        activities: children(children(t.source_activity, 'source_week', week.week_code), 'source_block', block.block_key).map(activity => ({
          type: activity.activity_type, subtype: activity.subtype, assignment_granularity: activity.assignment_granularity,
          status: activity.source_status, group_reference_unresolved: activity.group_reference_unresolved,
          own: {
            absent: { absent: true }, unknown: { start: null, end: null },
            known: { start: clock(activity.own_start_min ?? 0), end: clock(activity.own_end_min ?? 0) }
          }[activity.own_time_state],
          coach_ids: listOf(activity.coach_list_state, activity.coach_refs), group_ids: listOf(activity.group_list_state, activity.group_refs),
          participants: listOf(activity.participant_list_state, children(t.source_participant, 'source_activity', activity.source_key)
            .map(row => ({ skater_id: row.skater, status: row.status, label: row.has_label, candidates: row.candidate_count })))
        }))
      }))
    }))
  }
  const groupId = row => row.training_group ?? row.unresolved_group_ref
  const optional = value => value ?? undefined
  const working = {
    activities: t.activity.map(activity => {
      const id = activity.activity_id
      const [version] = children(t.activity_version, 'activity_id', id)
      const [copy] = children(t.activity_copy_provenance, 'activity_id', id)
      const people = children(t.activity_participant, 'activity_id', id)
      return {
        id, origin: activity.origin_source_activity, splitFrom: optional(activity.split_from), replacedBy: optional(version.replaced_by),
        cancelled: version.is_cancelled, explicit: version.time_mode === 'individual',
        fields: {
          week: version.planning_week, day: version.day, resource: version.resource, type: version.activity_type,
          span: interval(version.start_min, version.end_min), comment: version.comment,
          coaches: children(t.activity_coach, 'activity_id', id).map(row => row.coach),
          groups: children(t.activity_group, 'activity_id', id).map(groupId)
        },
        copiedFrom: copy && {
          week: copy.copied_from_week, activityId: copy.copied_from_activity, timeSource: copy.time_source, span: interval(copy.start_min, copy.end_min),
          sourceKey: optional(copy.source_key), templateId: optional(copy.template_legacy_id), templateName: optional(copy.template_name)
        },
        participantItems: version.participant_origin === 'operational' ? people.map(row => ({ skaterId: row.skater, status: row.status })) : undefined,
        copiedParticipants: version.participant_origin === 'copied' ? people.map(row => row.skater) : undefined
      }
    }),
    drafts: children(t.planning_week, 'week_origin', 'planner_draft')
      .map(week => ({ code: week.week_code, dateStart: week.date_start, isoWeek: week.iso_week, status: 'draft' })),
    templates: t.template.map(template => ({
      id: template.template_id, name: template.name, week: template.source_planning_week,
      items: children(t.template_item, 'template_id', template.template_id).map(({ snapshot: s }) => ({
        fields: {
          week: s.week, day: s.day, resource: s.resource, type: s.activity_type, span: interval(s.start_min, s.end_min),
          coaches: s.coaches, groups: s.groups.map(groupId), comment: s.comment
        },
        copiedFrom: {
          week: s.copied_from.week, activityId: s.copied_from.activity, timeSource: s.copied_from.time_source,
          span: interval(s.copied_from.start_min, s.copied_from.end_min), sourceKey: optional(s.copied_from.source_key)
        }
      }))
    }))
  }
  return { source, working }
}

// ---- V3: computed columns, derived from the raw files

const compact = value => {
  if (Array.isArray(value)) return `[${value.map(compact)}]`
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${compact(value[key])}`)}}`
}

function listState(object, key) {
  if (!has(object, key)) return 'absent'
  return object[key] === null ? 'unknown' : object[key].length === 0 ? 'none' : 'listed'
}

// ISO 8601: the week of the Thursday, counted from the first Thursday.
function isoWeekOf(monday) {
  const thursday = new Date(Date.parse(`${monday}T00:00:00Z`) + 3 * 86400000)
  return 1 + Math.floor((thursday - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / (7 * 86400000))
}

function sourceFacts(source) {
  const facts = new Map()
  for (const week of source.schedules) {
    for (const block of week.blocks) {
      for (const [position, activity] of block.activities.entries()) {
        const key = JSON.stringify([source.extractionVersion, source.schedules[0].season, week.week, block.id, position])
        const own = has(activity, 'start') && activity.start !== null
        const inherited = !has(activity, 'start') && block.start !== null
        facts.set(key, { week: week.week, block: block.id, position, activity, timeSource: own ? 'activity' : inherited ? 'block' : 'unknown' })
      }
    }
  }
  return facts
}

// Expected values of the computed columns, one entry per row, in row order.
function derived(document, profile) {
  const { source } = document
  const [first] = source.schedules
  const facts = sourceFacts(source)
  const drafts = document.drafts ?? []
  const weeks = [...source.schedules.map(week => [week.week, week.date_start, 'source']), ...drafts.map(week => [week.code, week.dateStart, 'planner_draft'])]
  const earliest = weeks.map(([, monday]) => monday).reduce((a, b) => (a < b ? a : b))
  const since = profile.affiliationStart.rule === 'date' ? profile.affiliationStart.date : earliest
  const ids = name => source.reference[name].map(entry => entry.id).sort((a, b) => (a < b ? -1 : 1))
  const org = profile.organisation.code
  const { section, season } = first
  const affiliations = (column, name, extra) => ids(name).map(id => ({ [column]: id, section, valid_from: since, valid_to: null, ...extra }))
  const templates = new Set((document.templates ?? []).map(template => template.id))

  // P-ASSIGN, from the raw source list of the origin or of the copied source.
  const assigned = (chosen, fact, key) => {
    const raw = fact?.activity[key]
    if (fact && compact(chosen) === compact(raw ?? [])) return listState(fact.activity, key)
    return chosen.length > 0 ? 'listed' : 'none'
  }
  const target = id => {
    const known = source.reference.groups.some(entry => entry.id === id)
    return { training_group: known ? id : null, unresolved_group_ref: known ? null : id }
  }
  const time = value => ({ start_min: value ? value.start : null, end_min: value ? value.end : null })
  return {
    organisation: [{ code: org, name: profile.organisation.name }],
    season: [{ code: season, starts_on: profile.season.startsOn, ends_on: profile.season.endsOn }],
    section: [{ organisation: org, code: section, name: profile.section.name, timezone: first.timezone }],
    section_season: [{ section, season }],
    resource: ids('resources').map(() => ({ organisation: org, kind: null })),
    coach: ids('coaches').map(() => ({ organisation: org })),
    skater: ids('skaters').map(() => ({ organisation: org })),
    training_group: ids('groups').map(() => ({ section, division: null, package_definition: null, slot_definition: null })),
    resource_section: affiliations('resource', 'resources'),
    coach_section: affiliations('coach', 'coaches'),
    skater_section: affiliations('skater', 'skaters', { eligibility: null }),
    legacy_identifier: [['resource', 'resources'], ['coach', 'coaches'], ['group', 'groups'], ['skater', 'skaters']]
      .flatMap(([kind, name]) => ids(name).map(id => ({ id_kind: kind, namespace: `${section}:planner-reference`, legacy_value: id }))),
    extraction: [{
      section, season, schema_version: `${first.schema_version}`, canonical_sha256: createHash('sha256').update(compact(source), 'utf8').digest('hex')
    }],
    source_week: source.schedules.map((_, position) => ({ position })),
    source_block: source.schedules.flatMap(week => week.blocks.map((block, position) => ({
      source_week: week.week, position,
      start_min: block.start === null ? null : minutes(block.start), end_min: block.end === null ? null : minutes(block.end)
    }))),
    source_activity: [...facts].map(([key, { week, block, position, activity }]) => ({
      source_week: week, source_block: block, position, source_key: key,
      own_time_state: !has(activity, 'start') ? 'absent' : activity.start === null ? 'unknown' : 'known',
      own_start_min: activity.start ? minutes(activity.start) : null, own_end_min: activity.end ? minutes(activity.end) : null,
      coach_list_state: listState(activity, 'coach_ids'), group_list_state: listState(activity, 'group_ids'),
      participant_list_state: listState(activity, 'participants'),
      coach_refs: activity.coach_ids ?? [], group_refs: activity.group_ids ?? []
    })),
    source_participant: [...facts].flatMap(([key, { activity }]) => (activity.participants ?? []).map((_, position) => ({ source_activity: key, position }))),
    planning_week: weeks.map(([code, monday, origin]) => ({
      section, season, week_code: code, date_start: monday, iso_week: isoWeekOf(monday), week_origin: origin, source_week: origin === 'source' ? code : null
    })),
    planning_revision: weeks.map(([code]) => ({
      planning_week: code, based_on_revision: null, revision_no: 1, state: 'draft', state_origin: 'migrated_default', version: 0, reason: null, validated_at: null
    })),
    activity: document.activities.map(row => {
      let kind = 'created'
      if (has(row, 'copiedParticipants')) kind = 'duplicated'
      if (has(row, 'copiedFrom')) kind = has(row.copiedFrom, 'templateId') ? 'template_copy' : 'week_copy'
      if (row.origin !== null) kind = 'source'
      if (has(row, 'splitFrom')) kind = 'split_part'
      return { activity_id: row.id, section, creation_kind: kind }
    }),
    activity_copy_provenance: document.activities.filter(row => has(row, 'copiedFrom')).map(({ id, copiedFrom }) => ({
      activity_id: id, source_activity: copiedFrom.sourceKey ?? null, template: templates.has(copiedFrom.templateId) ? copiedFrom.templateId : null
    })),
    activity_version: document.activities.map(row => {
      const origin = facts.get(row.origin)
      const reference = origin ?? facts.get(row.copiedFrom?.sourceKey)
      let people = ['none', 'absent']
      if (has(row, 'copiedParticipants')) people = ['copied', row.copiedParticipants.length > 0 ? 'listed' : 'absent']
      if (origin) people = ['source', listState(origin.activity, 'participants')]
      if (has(row, 'participantItems')) people = ['operational', row.participantItems.length > 0 ? 'listed' : 'none']
      return {
        activity_id: row.id, time_mode: row.explicit ? 'individual' : 'inherited',
        time_source: row.explicit ? 'activity' : origin ? origin.timeSource : row.copiedFrom?.timeSource,
        coach_list_state: assigned(row.fields.coaches, reference, 'coach_ids'), group_list_state: assigned(row.fields.groups, reference, 'group_ids'),
        participant_origin: people[0], participant_list_state: people[1]
      }
    }),
    activity_coach: document.activities.flatMap(row => row.fields.coaches.map((_, position) => ({ activity_id: row.id, position }))),
    activity_group: document.activities.flatMap(row => row.fields.groups.map((id, position) => ({ activity_id: row.id, position, ...target(id) }))),
    activity_participant: document.activities.flatMap(row => {
      const origin = facts.get(row.origin)
      const people = row.participantItems ?? (origin
        ? (origin.activity.participants ?? []).map(entry => ({ skaterId: entry.skater_id ?? null, status: entry.status }))
        : (row.copiedParticipants ?? []).map(skaterId => ({ skaterId, status: 'unconfirmed' })))
      return people.map(({ skaterId, status }, position) => ({ activity_id: row.id, position, skater: skaterId, status }))
    }),
    template: (document.templates ?? []).map(template => ({ template_id: template.id, section, deleted_at: null })),
    template_item: (document.templates ?? []).flatMap(template => template.items.map((item, position) => ({
      template_id: template.id, position, snapshot_format: 'axel-template-item-1',
      // The whole stored object, with its exact keys: V2 reads only known keys.
      snapshot: {
        week: item.fields.week, day: item.fields.day, resource: item.fields.resource, activity_type: item.fields.type, ...time(item.fields.span),
        coaches: item.fields.coaches, groups: item.fields.groups.map(target), comment: item.fields.comment,
        copied_from: {
          activity: item.copiedFrom.activityId, week: item.copiedFrom.week, time_source: item.copiedFrom.timeSource, ...time(item.copiedFrom.span),
          source_key: has(item.copiedFrom, 'sourceKey') ? item.copiedFrom.sourceKey : null
        }
      }
    })))
  }
}

// ---- Entry points. Each returns structural paths of the differences.

export function compareReconstruction(plan, dataset, document, skaterName) {
  const rebuilt = rebuild(plan.tables)
  return [
    ...differences(rebuilt.source, reducedSource(dataset, skaterName), 'dataset'),
    ...differences(rebuilt.source, reducedSource(document.source, skaterName), 'working.source'),
    ...differences(rebuilt.working, reducedWorking(document), 'working')
  ]
}

export function compareDerivation(plan, document, profile) {
  const expected = derived(document, profile)
  const failures = Object.keys(plan.tables).filter(table => !has(expected, table))
  for (const [table, rows] of Object.entries(expected)) {
    const actual = plan.tables[table] ?? []
    if (actual.length !== rows.length) failures.push(`${table}.length`)
    rows.forEach((row, index) => {
      for (const column of Object.keys(row)) {
        if (actual[index] && compact(actual[index][column] ?? null) !== compact(row[column] ?? null)) failures.push(`${table}[${index}].${column}`)
      }
    })
  }
  return failures
}

export function compareArchival(archival, buffers, document, purpose) {
  const digest = bytes => createHash('sha256').update(bytes).digest('hex')
  const [dataset, working] = [digest(buffers.dataset), digest(buffers.working)]
  return differences(archival, {
    source_file: [
      { sha256: dataset, byte_size: buffers.dataset.length, media_type: 'application/json' },
      { sha256: working, byte_size: buffers.working.length, media_type: 'application/json' }
    ],
    import_batch_file: [
      { source_file: dataset, role: 'planning_extraction', logical_path: 'planner-dataset.json' },
      { source_file: working, role: 'planning_working', logical_path: 'planner-working.json' }
    ],
    operational_snapshot: [{
      source_file: working, format_version: document.version, embedded_equals_reference_file: true, row_count: document.activities.length,
      draft_count: (document.drafts ?? []).length, template_count: (document.templates ?? []).length, purpose: purpose === 'final' ? 'final' : 'shadow'
    }],
    import_batch: [{ mode: 'applied', purpose }]
  }, 'archival')
}

// U11: visible source rows with the values of the source, whose keys stand in
// another order than the planner writes them. The planner calls them "Modified".
// Counted from the raw file, so that V1 cannot excuse any other difference.
export function keyOrderRows(document) {
  const initial = new Map()
  const { source } = document
  for (const week of source.schedules) {
    for (const block of week.blocks) {
      for (const [position, activity] of block.activities.entries()) {
        const time = has(activity, 'start') ? activity : block
        initial.set(JSON.stringify([source.extractionVersion, source.schedules[0].season, week.week, block.id, position]), {
          week: week.week, day: block.day, resource: block.resource_id, type: activity.type,
          span: time.start === null ? null : { start: minutes(time.start), end: minutes(time.end) },
          coaches: activity.coach_ids ?? [], groups: activity.group_ids ?? [], comment: ''
        })
      }
    }
  }
  return document.activities.filter(row => {
    const expected = initial.get(row.origin)
    return expected && !row.explicit && !has(row, 'splitFrom') && !has(row, 'replacedBy') &&
      compact(row.fields) === compact(expected) && JSON.stringify(row.fields) !== JSON.stringify(expected)
  }).length
}

// Distinctions that the schema does not keep, as numbers (design 7.3).
export function distinctions(document) {
  const { source } = document
  const activities = source.schedules.flatMap(week => week.blocks.flatMap(block => block.activities))
  const blocks = source.schedules.flatMap(week => week.blocks)
  const participants = activities.flatMap(activity => activity.participants ?? [])
  const nulls = (list, keys) => list.reduce((n, entry) => n + keys.filter(key => entry[key] === null || entry[key] === false).length, 0)
  const parents = new Set(document.activities.map(row => row.splitFrom).filter(Boolean))
  const templates = new Set((document.templates ?? []).map(template => template.id))
  const unsorted = name => {
    const ids = source.reference[name].map(entry => entry.id)
    return compact(ids) === compact([...ids].sort((a, b) => (a < b ? -1 : 1))) ? 0 : 1
  }
  return {
    U1: document.activities.filter(row => has(row, 'participantItems') && has(row, 'copiedParticipants')).length,
    U4: document.activities.filter(row => row.copiedFrom && has(row.copiedFrom, 'templateId') && !templates.has(row.copiedFrom.templateId)).length,
    U5: (document.templates ?? []).reduce((n, template) => n + template.items.length, 0),
    U6: nulls(activities, ['subtype', 'assignment_granularity', 'status', 'group_reference_unresolved']) +
      nulls(blocks, ['source_cell', 'alternate_yodli_column', 'uncertain_source']) + blocks.filter(block => block.scope_review === null).length +
      nulls(participants, ['skater_id', 'label']) + participants.filter(entry => entry.candidates?.length === 0).length + nulls([source], ['classification']),
    U7: source.schedules.filter(week => typeof week.schema_version === 'number').length,
    // Created rows that were split: they may have been duplicated rows.
    U8: document.activities.filter(row => row.origin === null && parents.has(row.id) &&
      !['splitFrom', 'copiedFrom', 'copiedParticipants'].some(key => has(row, key))).length,
    U11: keyOrderRows(document),
    U10: ['resources', 'coaches', 'groups', 'skaters'].reduce((n, name) => n + unsorted(name), 0)
  }
}

// Values that only the raw archive keeps (R9, I-27), as numbers.
export function archiveOnly(source) {
  const { groups, resources } = source.reference
  const people = source.schedules.flatMap(week => week.blocks.flatMap(block => block.activities.flatMap(activity => activity.participants ?? [])))
  const present = (list, key) => list.filter(entry => (entry[key] ?? null) !== null).length
  return {
    resourceKinds: present(resources, 'kind'), groupDivisions: present(groups, 'division'), groupPackages: present(groups, 'packages'),
    groupSlots: present(groups, 'slots'), participantLabels: present(people, 'label'), participantCandidates: present(people, 'candidates')
  }
}
