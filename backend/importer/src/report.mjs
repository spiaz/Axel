// Private report. Holds counts, codes, hashes, week codes and dates. Never a
// name, a label, a comment, an identifier, a time or a file path.
import { UNICODE_16_LETTERS } from './constants.mjs'

const KNOWN_TYPES = ['group_or_off_ice', 'cp', 'autonomy', 'resurface', 'unspecified']
const KNOWN_STATUSES = ['listed', 'matched', 'ambiguous', 'free', 'unconfirmed', 'unspecified']

// Values outside the known vocabulary are counted as <other>.
function tally(values, known) {
  const out = {}
  for (const value of values) {
    const name = known && !known.includes(value) ? '<other>' : String(value)
    out[name] = (out[name] ?? 0) + 1
  }
  return out
}

export function planCounts(plan) {
  const t = plan.tables
  const kinds = new Map(t.activity.map(row => [row.activity_id, row.creation_kind]))
  const people = new Map()
  for (const row of t.activity_participant) people.set(row.activity_id, [...(people.get(row.activity_id) ?? []), row.status])
  const weeks = t.planning_week.map(week => {
    const rows = t.activity_version.filter(row => row.planning_week === week.week_code)
    return {
      week: week.week_code, dateStart: week.date_start, isoWeek: week.iso_week, origin: week.week_origin, activities: rows.length,
      creationKinds: tally(rows.map(row => kinds.get(row.activity_id))),
      cancelled: rows.filter(row => row.is_cancelled).length, replaced: rows.filter(row => row.replaced_by !== null).length,
      withComment: rows.filter(row => row.comment !== '').length, types: tally(rows.map(row => row.activity_type), KNOWN_TYPES),
      timeModes: tally(rows.map(row => row.time_mode)), timeSources: tally(rows.map(row => row.time_source)),
      coachStates: tally(rows.map(row => row.coach_list_state)), groupStates: tally(rows.map(row => row.group_list_state)),
      participantStates: tally(rows.map(row => row.participant_list_state)), participantOrigins: tally(rows.map(row => row.participant_origin)),
      participantStatuses: tally(rows.flatMap(row => people.get(row.activity_id) ?? []), KNOWN_STATUSES)
    }
  })
  return {
    tables: Object.fromEntries(Object.entries(t).map(([name, rows]) => [name, rows.length])),
    weeks,
    templateItems: t.template.map(row => t.template_item.filter(item => item.template_id === row.template_id).length),
    sourceStatusWithoutSkater: tally(t.source_participant.filter(row => row.skater === null).map(row => row.status), KNOWN_STATUSES)
  }
}

// RC-IMP-05: what the dry run cannot decide about names.
export function unicodeStatus(plan) {
  const names = plan.tables.template.map(row => row.name)
  return {
    templateNames: names.length,
    outsideAscii: names.filter(name => /[^\x00-\x7f]/.test(name)).length,
    withUnicode16Letters: names.filter(name => UNICODE_16_LETTERS.some(letter => name.includes(letter))).length,
    databaseCompatibility: 'database-check-pending'
  }
}
