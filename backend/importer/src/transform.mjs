// Deterministic transformation of validated planner data into a relational plan.
//
// Pure: no clock, no random value, no environment. Rows refer to each other by
// natural keys. Columns have the names of the qualified schema; a column that
// names another row by natural key has the name without `_id`.
// Rules: mapping v0.3.1 (P-FIELDS, P-TIME, P-ASSIGN, P-PART) and design v0.2.
import { PLAN_FORMAT, TEMPLATE_ITEM_FORMAT } from './constants.mjs'
import { canonicalSha256 } from './json.mjs'

const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const sameIds = (a, b) => a.length === b.length && a.every((id, index) => id === b[index])
const start = span => span?.start ?? null
const end = span => span?.end ?? null

// model: the planner's normalised source. originals: source activities by key.
export function buildPlan({ document, model, originals, profile, planner }) {
  const { source } = document
  const refs = model.references
  const organisation = profile.organisation.code
  const section = model.weeks[0].qualification.section
  const namespace = `${section}:planner-reference`
  const drafts = document.drafts ?? []
  const templates = document.templates ?? []

  const mondays = [...model.weeks.map(week => week.dateStart), ...drafts.map(draft => draft.dateStart)].sort(byKey)
  const validFrom = profile.affiliationStart.rule === 'date' ? profile.affiliationStart.date : mondays[0]

  // Reference entities, sorted: the schema keeps no order for them (U10).
  const entities = map => [...map.values()].sort((a, b) => byKey(a.id, b.id))
  const affiliation = kind => ({ id }) => ({ [kind]: id, section, valid_from: validFrom, valid_to: null })
  const legacy = (kind, map) => entities(map).map(({ id }) => ({ id_kind: kind, namespace, legacy_value: id }))
  const skaterLabel = name => (profile.skaterLabelForm === 'planner-display' ? planner.displayName(name) : name)

  // Source extraction.
  const sourceWeeks = []
  const sourceBlocks = []
  const sourceActivities = []
  const sourceParticipants = []
  const keys = [...originals.keys()]
  let next = 0
  model.weeks.forEach((week, w) => {
    const rawWeek = source.schedules[w]
    sourceWeeks.push({
      week_code: week.code, date_start: week.dateStart, timezone: model.timezone,
      day_index_convention: week.qualification.dayIndex, schema_version: String(week.qualification.schemaVersion),
      classification: week.qualification.classification, position: w
    })
    week.blocks.forEach((block, b) => {
      const rawBlock = rawWeek.blocks[b]
      sourceBlocks.push({
        source_week: week.code, block_key: block.id, position: b, day: block.day,
        start_min: start(block.span), end_min: end(block.span), resource: block.resourceId, source_cell: block.sourceCell,
        is_alternate: block.alternate, uncertain_source: rawBlock.uncertain_source === true, scope_review: rawBlock.scope_review ?? null
      })
      block.activities.forEach((activity, position) => {
        const raw = rawBlock.activities[position]
        const key = keys[next++]
        const ownTime = !Object.hasOwn(raw, 'start') ? 'absent' : raw.start === null ? 'unknown' : 'known'
        const own = ownTime === 'known' ? activity.span : null
        sourceActivities.push({
          source_week: week.code, source_block: block.id, position, source_key: key, activity_type: activity.type,
          subtype: activity.subtype, assignment_granularity: activity.granularity, source_status: activity.sourceStatus,
          group_reference_unresolved: raw.group_reference_unresolved === true,
          own_time_state: ownTime, own_start_min: start(own), own_end_min: end(own),
          coach_list_state: activity.coaches.state, coach_refs: activity.coaches.ids,
          group_list_state: activity.groups.state, group_refs: activity.groups.ids,
          participant_list_state: activity.participants.state
        })
        activity.participants.items.forEach((item, p) => {
          const rawItem = raw.participants[p]
          sourceParticipants.push({
            source_activity: key, position: p, skater: item.skaterId, status: item.status,
            has_label: (rawItem.label ?? null) !== null, candidate_count: rawItem.candidates?.length ?? 0
          })
        })
      })
    })
  })

  // Planning weeks: source weeks, then drafts. One draft revision each (B-1).
  const planningWeeks = [
    ...model.weeks.map(week => ({ week_code: week.code, date_start: week.dateStart, iso_week: week.isoWeek, week_origin: 'source', source_week: week.code })),
    ...drafts.map(draft => ({ week_code: draft.code, date_start: draft.dateStart, iso_week: draft.isoWeek, week_origin: 'planner_draft', source_week: null }))
  ].map(week => ({ section, season: model.season, ...week }))

  // Rows, in file order.
  const liveTemplates = new Set(templates.map(template => template.id))
  const groupRef = id => (refs.groups.has(id)
    ? { training_group: id, unresolved_group_ref: null }
    : { training_group: null, unresolved_group_ref: id })
  const activities = []
  const provenance = []
  const versions = []
  const coaches = []
  const groups = []
  const participants = []
  for (const row of document.activities) {
    const original = originals.get(row.origin)
    const copy = row.copiedFrom
    const reference = original ?? originals.get(copy?.sourceKey)
    const { fields } = row
    const kind = row.splitFrom ? 'split_part'
      : original ? 'source'
        : copy ? (copy.templateId ? 'template_copy' : 'week_copy')
          : row.copiedParticipants ? 'duplicated' : 'created'
    activities.push({ activity_id: row.id, section, origin_source_activity: row.origin, split_from: row.splitFrom ?? null, creation_kind: kind })
    if (copy) {
      provenance.push({
        activity_id: row.id, copied_from_activity: copy.activityId, copied_from_week: copy.week, source_activity: copy.sourceKey ?? null,
        template: liveTemplates.has(copy.templateId) ? copy.templateId : null, time_source: copy.timeSource,
        start_min: start(copy.span), end_min: end(copy.span), source_key: copy.sourceKey ?? null,
        template_legacy_id: copy.templateId ?? null, template_name: copy.templateName ?? null
      })
    }

    // P-ASSIGN: unchanged identifiers keep the state of the reference list.
    const state = (ids, list) => (list && sameIds(ids, list.ids) ? list.state : ids.length ? 'listed' : 'none')
    // P-PART: operational, then source, then copied, then none.
    let people = { origin: 'none', state: 'absent', items: [] }
    if (row.participantItems) {
      people = { origin: 'operational', state: row.participantItems.length ? 'listed' : 'none', items: row.participantItems }
    } else if (original) {
      people = { origin: 'source', ...original.participants }
    } else if (row.copiedParticipants) {
      people = {
        origin: 'copied', state: row.copiedParticipants.length ? 'listed' : 'absent',
        items: row.copiedParticipants.map(skaterId => ({ skaterId, status: 'unconfirmed' }))
      }
    }

    versions.push({
      activity_id: row.id, planning_week: fields.week, resource: fields.resource, replaced_by: row.replacedBy ?? null,
      day: fields.day, activity_type: fields.type, time_mode: row.explicit ? 'individual' : 'inherited',
      time_source: row.explicit ? 'activity' : (original ?? copy).timeSource,
      start_min: start(fields.span), end_min: end(fields.span), comment: fields.comment, is_cancelled: row.cancelled,
      coach_list_state: state(fields.coaches, reference?.coaches), group_list_state: state(fields.groups, reference?.groups),
      participant_list_state: people.state, participant_origin: people.origin
    })
    fields.coaches.forEach((coach, position) => coaches.push({ activity_id: row.id, coach, position }))
    fields.groups.forEach((group, position) => groups.push({ activity_id: row.id, position, ...groupRef(group) }))
    people.items.forEach((item, position) => participants.push({ activity_id: row.id, position, skater: item.skaterId, status: item.status }))
  }

  const snapshot = ({ fields, copiedFrom }) => ({
    week: fields.week, day: fields.day, resource: fields.resource, activity_type: fields.type,
    start_min: start(fields.span), end_min: end(fields.span), coaches: [...fields.coaches], groups: fields.groups.map(groupRef), comment: fields.comment,
    copied_from: {
      activity: copiedFrom.activityId, week: copiedFrom.week, time_source: copiedFrom.timeSource,
      start_min: start(copiedFrom.span), end_min: end(copiedFrom.span), source_key: copiedFrom.sourceKey ?? null
    }
  })

  return {
    format: PLAN_FORMAT,
    tables: {
      organisation: [{ code: organisation, name: profile.organisation.name }],
      season: [{ code: model.season, starts_on: profile.season.startsOn, ends_on: profile.season.endsOn }],
      section: [{ organisation, code: section, name: profile.section.name, timezone: model.timezone }],
      section_season: [{ section, season: model.season }],
      resource: entities(refs.resources).map(({ id, name }) => ({ legacy_value: id, organisation, name, kind: null })),
      resource_section: entities(refs.resources).map(affiliation('resource')),
      coach: entities(refs.coaches).map(({ id, name }) => ({ legacy_value: id, organisation, display_label: name })),
      coach_section: entities(refs.coaches).map(affiliation('coach')),
      training_group: entities(refs.groups).map(({ id, name }) =>
        ({ legacy_value: id, section, name, division: null, package_definition: null, slot_definition: null })),
      skater: entities(refs.skaters).map(({ id, name }) => ({ legacy_value: id, organisation, display_label: skaterLabel(name) })),
      skater_section: entities(refs.skaters).map(entry => ({ ...affiliation('skater')(entry), eligibility: null })),
      legacy_identifier: [
        ...legacy('resource', refs.resources), ...legacy('coach', refs.coaches), ...legacy('group', refs.groups), ...legacy('skater', refs.skaters)
      ],
      extraction: [{
        section, season: model.season, extraction_version: model.extractionVersion, canonical_sha256: canonicalSha256(source),
        schema_version: String(model.weeks[0].qualification.schemaVersion), classification: source.classification ?? null
      }],
      source_week: sourceWeeks,
      source_block: sourceBlocks,
      source_activity: sourceActivities,
      source_participant: sourceParticipants,
      planning_week: planningWeeks,
      planning_revision: planningWeeks.map(week => ({
        planning_week: week.week_code, based_on_revision: null, revision_no: 1, state: 'draft', state_origin: 'migrated_default',
        version: 0, reason: null, validated_at: null
      })),
      activity: activities,
      activity_copy_provenance: provenance,
      activity_version: versions,
      activity_coach: coaches,
      activity_group: groups,
      activity_participant: participants,
      template: templates.map(template =>
        ({ template_id: template.id, section, source_planning_week: template.week, name: template.name, deleted_at: null })),
      template_item: templates.flatMap(template => template.items.map((item, position) =>
        ({ template_id: template.id, position, snapshot: snapshot(item), snapshot_format: TEMPLATE_ITEM_FORMAT })))
    }
  }
}
