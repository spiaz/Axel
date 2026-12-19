// V1: the planner's view of every week, rebuilt from the plan alone and
// compared with what the planner itself serves (I-01).
import { differences } from './json.mjs'

const span = (start, end) => (start === null ? null : { start, end })
const group = (rows, key) => {
  const out = new Map()
  for (const row of rows) {
    if (!out.has(row[key])) out.set(row[key], [])
    out.get(row[key]).push(row)
  }
  return out
}
const sameIds = (a, b) => a.length === b.length && a.every((id, index) => id === b[index])
const sameSpan = (a, b) => a?.start === b?.start && a?.end === b?.end

// contract, labels: CONTRACT and TYPE_LABELS of the planner's contract.
export function projectPlan(plan, { contract, labels }) {
  const t = plan.tables
  const weekOf = new Map(t.source_week.map(row => [row.week_code, row]))
  const blockOf = new Map(t.source_block.map(row => [JSON.stringify([row.source_week, row.block_key]), row]))
  const peers = group(t.source_activity.map(row => ({ ...row, block: JSON.stringify([row.source_week, row.source_block]) })), 'block')
  const sourcePeople = group(t.source_participant, 'source_activity')
  const label = type => (Object.hasOwn(labels, type) ? labels[type] : 'Activity')

  const originals = new Map(t.source_activity.map(row => {
    const key = JSON.stringify([row.source_week, row.source_block])
    const block = blockOf.get(key)
    const own = span(row.own_start_min, row.own_end_min)
    const window = span(block.start_min, block.end_min)
    const effective = row.own_time_state === 'absent' ? window : own
    const uncertainties = []
    const note = (kind, code) => uncertainties.push({ kind, code })
    if (block.is_alternate) note('source-uncertainty', 'alternate-column')
    if (block.scope_review) note('source-uncertainty', 'scope-review')
    if (block.uncertain_source) note('source-uncertainty', 'uncertain-source')
    if (!Object.hasOwn(labels, row.activity_type)) note('source-uncertainty', 'unrecognised-type')
    if (row.group_reference_unresolved) note('source-uncertainty', 'group-reference-unresolved')
    if (row.source_status === 'unspecified') note('source-uncertainty', 'source-status-unspecified')
    if (own && window && (own.start < window.start || own.end > window.end)) note('business-review', 'own-time-outside-block')
    return [row.source_key, {
      row, block, span: effective, uncertainties, size: peers.get(key).length,
      timeSource: effective === null ? 'unknown' : own ? 'activity' : 'block'
    }]
  }))

  const versionOf = new Map(t.activity_version.map(row => [row.activity_id, row]))
  const copyOf = new Map(t.activity_copy_provenance.map(row => [row.activity_id, row]))
  const coachesOf = group(t.activity_coach, 'activity_id')
  const groupsOf = group(t.activity_group, 'activity_id')
  const peopleOf = group(t.activity_participant, 'activity_id')

  function item(activity) {
    const version = versionOf.get(activity.activity_id)
    const original = originals.get(activity.origin_source_activity)
    const copy = copyOf.get(activity.activity_id)
    const coaches = (coachesOf.get(activity.activity_id) ?? []).map(row => row.coach)
    const groups = (groupsOf.get(activity.activity_id) ?? []).map(row => row.training_group ?? row.unresolved_group_ref)
    const time = span(version.start_min, version.end_min)
    const modified = original && (version.time_mode === 'individual' || version.planning_week !== original.row.source_week ||
      version.day !== original.block.day || version.resource !== original.block.resource || version.activity_type !== original.row.activity_type ||
      !sameSpan(time, original.span) || version.comment !== '' ||
      !sameIds(coaches, original.row.coach_refs) || !sameIds(groups, original.row.group_refs))
    return {
      ...(original && {
        subtype: original.row.subtype, granularity: original.row.assignment_granularity, sourceStatus: original.row.source_status,
        position: original.row.position
      }),
      id: activity.activity_id, week: version.planning_week, day: version.day, resource: version.resource, type: version.activity_type,
      // A type without a label of its own keeps the label of its origin, which is the same word.
      label: label(version.activity_type), span: time, comment: version.comment, timeSource: version.time_source,
      coaches: { state: version.coach_list_state, ids: coaches }, groups: { state: version.group_list_state, ids: groups },
      participants: {
        state: version.participant_list_state,
        items: (peopleOf.get(activity.activity_id) ?? []).map(row => ({ skaterId: row.skater, status: row.status }))
      },
      block: original ? { id: original.block.block_key, alternate: original.block.is_alternate, size: original.size } : { id: null, alternate: false, size: 1 },
      countable: original ? !original.block.is_alternate : true,
      sourceWindow: original ? { week: original.row.source_week, day: original.block.day, span: original.span, timeSource: original.timeSource } : null,
      uncertainties: original?.uncertainties ?? [],
      copiedFrom: copy && {
        week: copy.copied_from_week, activityId: copy.copied_from_activity,
        templateId: copy.template_legacy_id ?? undefined, templateName: copy.template_name ?? undefined
      },
      change: !original || activity.split_from !== null ? 'Created' : modified ? 'Modified' : '',
      replacedBy: undefined, splitFrom: activity.split_from ?? undefined, cancelled: version.is_cancelled
    }
  }

  function summary(code) {
    const blocks = t.source_block.filter(row => row.source_week === code)
    const items = [...originals.values()].filter(({ row }) => row.source_week === code)
    return {
      blocks: blocks.length, alternativeBlocks: blocks.filter(row => row.is_alternate).length,
      activities: items.length, alternativeActivities: items.filter(({ block }) => block.is_alternate).length,
      retainedForOccupancy: items.filter(({ block, span: time }) => !block.is_alternate && time).length
    }
  }

  const season = t.season[0].code
  const { timezone } = t.section[0]
  const meta = row => ({
    code: row.week_code, dateStart: row.date_start, isoWeek: row.iso_week, ...(row.week_origin === 'planner_draft' && { status: 'draft' })
  })
  const index = {
    contract, season, timezone, editable: true, weeks: t.planning_week.map(meta),
    templates: t.template.map(row => ({ id: row.template_id, name: row.name }))
  }
  const names = new Map(t.resource.map(row => [row.legacy_value, row.name]))
  const weeks = new Map(t.planning_week.map(row => {
    const activities = t.activity
      .filter(({ activity_id: id }) => versionOf.get(id).planning_week === row.week_code && versionOf.get(id).replaced_by === null).map(item)
    return [row.week_code, {
      contract, season, timezone, extractionVersion: t.extraction[0].extraction_version, dirty: false,
      week: { ...meta(row), ...(weekOf.has(row.source_week) && { summary: summary(row.source_week) }) },
      activities,
      resources: [...new Set(activities.map(entry => entry.resource))].map(id => ({ id, name: names.get(id) })),
      coaches: t.coach.map(entry => ({ id: entry.legacy_value, name: entry.display_label })),
      groups: t.training_group.map(entry => ({ id: entry.legacy_value, name: entry.name })),
      skaters: t.skater.map(entry => ({ id: entry.legacy_value, name: entry.display_label }))
    }]
  }))
  return { index, weeks }
}

// The schema keeps no order for reference lists (U10): compare them by key.
const byId = list => [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

// view: the planner's index and weeks. displayName: applied to skater labels
// when the profile stores them in their source form.
// Returns { failures, keyOrder }: differing places, and the rows that only the
// order of JSON keys makes "Modified" for the planner (U11).
export function compareProjection(plan, view, { contract, labels, displayName, skaterLabelForm }) {
  const projected = projectPlan(plan, { contract, labels })
  const failures = differences(projected.index, view.index, 'index')
  let keyOrder = 0
  if (projected.weeks.size !== view.weeks.size) failures.push('weeks.length')
  let position = 0
  for (const [code, expected] of view.weeks) {
    const path = `weeks[${position++}]`
    const actual = projected.weeks.get(code)
    if (!actual) { failures.push(path); continue }
    const label = skater => (skaterLabelForm === 'source' ? { ...skater, name: displayName(skater.name) } : skater)
    const ordered = bundle => ({ ...bundle, coaches: byId(bundle.coaches), groups: byId(bundle.groups), skaters: byId(bundle.skaters) })
    const found = differences({ ...ordered(actual), skaters: byId(actual.skaters).map(label) }, ordered(expected), path)
    for (const difference of found) {
      const match = /^weeks\[\d+\]\.activities\[(\d+)\]\.change$/.exec(difference)
      // Every value equals the source, yet the planner shows "Modified".
      if (match && actual.activities[match[1]].change === '' && expected.activities[match[1]].change === 'Modified') keyOrder++
      else failures.push(difference)
    }
  }
  return { failures, keyOrder }
}
