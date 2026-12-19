// Content that the planner accepts and the qualified schema refuses. Runs after
// the planner's validation, on structures that are therefore complete.
// It is a diagnostic: the schema stays the authority. Unicode case folding in
// the database is not checked here (RC-IMP-05).
import { LIMITS } from './constants.mjs'
import { Refusal } from './errors.mjs'

// PostgreSQL btrim() removes spaces only.
const blank = value => /^ *$/.test(value)

export function precheck(document) {
  const findings = []
  let total = 0
  const report = (code, path) => {
    total++
    if (findings.length < LIMITS.findings) findings.push({ code, path })
  }
  const filled = (value, path) => { if (typeof value === 'string' && blank(value)) report('blank-text', path) }
  const { source } = document
  // Values of unique indexes (LIMITS.identifierBytes).
  const identifier = (value, path) => {
    if (typeof value === 'string' && Buffer.byteLength(value) > LIMITS.identifierBytes) report('identifier-too-long', path)
  }
  // The planner looks up its label for these names in a plain object.
  const type = (value, path) => {
    filled(value, path)
    if (value in Object.prototype) report('reserved-type-name', path)
  }

  filled(source.extractionVersion, 'source.extractionVersion')
  identifier(source.extractionVersion, 'source.extractionVersion')
  const codes = new Set()
  const mondays = new Set()
  source.schedules.forEach((week, w) => {
    const path = `source.schedules[${w}]`
    if (!/^[A-Za-z0-9_-]+$/.test(week.week)) report('week-code-format', `${path}.week`)
    else if (codes.has(week.week.toLowerCase())) report('week-code-case', `${path}.week`)
    codes.add(week.week.toLowerCase())
    if (mondays.has(week.date_start)) report('week-date-duplicate', `${path}.date_start`)
    mondays.add(week.date_start)
    // PostgreSQL has no year 0; the planner's ISO week is wrong before year 100.
    if (week.date_start.startsWith('00')) report('date-out-of-range', `${path}.date_start`)
    if (week.section !== source.schedules[0].section) report('section-inconsistent', `${path}.section`)
    for (const key of ['season', 'section']) filled(week[key], `${path}.${key}`)
    for (const key of ['season', 'section', 'week']) identifier(week[key], `${path}.${key}`)
    week.blocks.forEach((block, b) => identifier(block.id, `${path}.blocks[${b}].id`))
    week.blocks.forEach((block, b) => block.activities.forEach((activity, a) => {
      const at = `${path}.blocks[${b}].activities[${a}]`
      type(activity.type, `${at}.type`)
      const key = JSON.stringify([source.extractionVersion, week.season, week.week, block.id, a])
      if (Buffer.byteLength(key) > LIMITS.sourceKeyBytes) report('source-key-too-long', at)
      for (const [g, group] of (activity.group_ids ?? []).entries()) identifier(group, `${at}.group_ids[${g}]`)
      for (const [p, entry] of (activity.participants ?? []).entries()) filled(entry.status, `${at}.participants[${p}].status`)
    }))
  })
  for (const [list, key] of [['resources', 'name'], ['groups', 'name'], ['coaches', 'label'], ['skaters', 'label']]) {
    source.reference[list].forEach((entry, i) => {
      identifier(entry.id, `source.reference.${list}[${i}].id`)
      // A skater label made of other white space has an empty display form.
      if (blank(entry[key]) || (list === 'skaters' && entry[key].trim() === '')) report('blank-text', `source.reference.${list}[${i}].${key}`)
    })
  }
  document.activities.forEach((row, r) => {
    type(row.fields.type, `activities[${r}].fields.type`)
    for (const [i, item] of (row.participantItems ?? []).entries()) filled(item.status, `activities[${r}].participantItems[${i}].status`)
    // The planner does not look for repeated skaters here (I-18).
    const seen = new Set()
    for (const [i, skater] of (row.copiedParticipants ?? []).entries()) {
      if (skater !== null && seen.has(skater)) report('copied-participant-duplicate', `activities[${r}].copiedParticipants[${i}]`)
      seen.add(skater)
    }
  })
  for (const [i, draft] of (document.drafts ?? []).entries()) {
    identifier(draft.code, `drafts[${i}].code`)
    if (draft.dateStart.startsWith('00')) report('date-out-of-range', `drafts[${i}].dateStart`)
  }
  if (total) {
    const refusal = new Refusal('refused', findings)
    refusal.total = total
    throw refusal
  }
}
