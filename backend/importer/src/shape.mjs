// Allowlist of object keys and types for the two planner files and the profile.
//
// The planner ignores unknown keys; the importer refuses them (E-07), so that no
// content is lost without notice. Rules that the planner's source contract
// already reports with a code and a path are left to it. Rules of the working
// file are checked here, because the planner gives one generic message for them.
import { LIMITS } from './constants.mjs'
import { Refusal } from './errors.mjs'

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isDateText = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)

// A rule is a function (value, path, report). An object rule has `keys`.
const is = test => (value, path, report) => { if (!test(value)) report('unexpected-type', path) }
const any = () => {}
const text = is(value => typeof value === 'string')
const filled = is(value => typeof value === 'string' && value !== '')
const textOrNull = is(value => value === null || typeof value === 'string')
const bool = is(value => typeof value === 'boolean')
const integer = is(Number.isInteger)
const uuid = is(value => typeof value === 'string' && UUID.test(value))
const scalar = is(value => value === null || ['boolean', 'string'].includes(typeof value))

const list = rule => (value, path, report) => {
  if (!Array.isArray(value)) return report('unexpected-type', path)
  value.forEach((entry, index) => rule(entry, `${path}[${index}]`, report))
}
// A list whose form the planner checks itself.
const plannerList = rule => (value, path, report) => {
  if (Array.isArray(value)) value.forEach((entry, index) => rule(entry, `${path}[${index}]`, report))
}
const VOCABULARY = new Set()
function object(required, optional = {}, { planner = false } = {}) {
  const rules = { ...required, ...optional }
  for (const key of Object.keys(rules)) VOCABULARY.add(key)
  return (value, path, report) => {
    if (!isObject(value)) { if (!planner) report('unexpected-type', path); return }
    for (const key of Object.keys(value)) {
      if (Object.hasOwn(rules, key)) rules[key](value[key], path ? `${path}.${key}` : key, report)
      else report('unexpected-key', path)
    }
    if (planner) return
    for (const key of Object.keys(required)) {
      if (!Object.hasOwn(value, key)) report('missing-key', path ? `${path}.${key}` : key)
    }
  }
}
const planner = { planner: true }

// Source extraction. `any` marks fields that the planner's contract validates.
const participant = object({ skater_id: any, status: any }, { label: textOrNull, candidates: list(text) }, planner)
const activity = object({ type: any }, {
  subtype: any, assignment_granularity: any, status: any, group_reference_unresolved: any,
  start: any, end: any, coach_ids: any, group_ids: any, participants: plannerList(participant)
}, planner)
const block = object({ id: any, day: any, start: any, end: any, resource_id: any, activities: plannerList(activity) }, {
  source_cell: any, alternate_yodli_column: any, uncertain_source: bool, scope_review: scalar
}, planner)
const schedule = object({
  schema_version: any, season: any, section: any, classification: any, timezone: any,
  day_index: any, week: any, date_start: any, blocks: plannerList(block)
}, {}, planner)
const reference = object({
  resources: plannerList(object({ id: any, name: any }, { kind: textOrNull }, planner)),
  coaches: plannerList(object({ id: any, label: any }, {}, planner)),
  skaters: plannerList(object({ id: any, label: any }, {}, planner)),
  groups: plannerList(object({ id: any, name: any },
    { division: textOrNull, packages: list(text), slots: list(text) }, planner))
}, {}, planner)
const source = object({ extractionVersion: any, schedules: plannerList(schedule), reference }, { classification: textOrNull })

// Working file. Values that the planner tests only for truth get an exact type.
const interval = object({ start: integer, end: integer })
const span = (value, path, report) => {
  if (value === null) return
  interval(value, path, report)
  if (isObject(value) && Number.isInteger(value.start) && Number.isInteger(value.end) &&
      !(value.start >= 0 && value.start < value.end && value.end <= 1440)) report('invalid-interval', path)
}
const fields = object({
  week: filled, day: integer, resource: filled, type: filled, span, coaches: list(filled), groups: list(filled), comment: text
})
const copyFact = { week: filled, activityId: uuid, timeSource: filled, span }
const rowCopy = object(copyFact, { sourceKey: filled, templateId: uuid, templateName: text })
const copiedFrom = (value, path, report) => {
  rowCopy(value, path, report)
  if (isObject(value) && Object.hasOwn(value, 'templateId') !== Object.hasOwn(value, 'templateName')) {
    report('incomplete-template-provenance', path)
  }
}
const participantItem = object({ skaterId: is(value => value === null || (typeof value === 'string' && value !== '')), status: filled })
const row = object({
  id: uuid, origin: is(value => value === null || (typeof value === 'string' && value !== '')), fields, cancelled: bool, explicit: bool
}, {
  splitFrom: uuid, replacedBy: uuid, copiedFrom,
  copiedParticipants: list(is(value => value === null || (typeof value === 'string' && value !== ''))),
  participantItems: list(participantItem)
})
const draft = object({ code: filled, dateStart: filled, isoWeek: integer, status: filled })
const template = object({
  id: uuid, name: text, week: filled, items: list(object({ fields, copiedFrom: object(copyFact, { sourceKey: filled }) }))
})
const working = object({ version: integer, source, activities: list(row) }, { drafts: list(draft), templates: list(template) })

// Import profile: every choice is explicit, the tool has no default.
const realDate = value => isDateText(value) && value >= '0100' &&
  !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value)
const date = (value, path, report) => {
  if (!isDateText(value)) report('unexpected-type', path)
  else if (!realDate(value)) report('invalid-date', path)
}
const dateOrNull = (value, path, report) => { if (value !== null) date(value, path, report) }
const seasonDates = object({ startsOn: dateOrNull, endsOn: dateOrNull })
const season = (value, path, report) => {
  seasonDates(value, path, report)
  if (isObject(value) && isDateText(value.startsOn) && isDateText(value.endsOn) && value.endsOn <= value.startsOn) report('season-period', path)
}
// Text that the schema stores: not empty and not made of spaces only.
const stored = (value, path, report) => {
  if (typeof value !== 'string') report('unexpected-type', path)
  else if (/^ *$/.test(value)) report('blank-text', path)
}
const code = (value, path, report) => {
  stored(value, path, report)
  if (typeof value === 'string' && Buffer.byteLength(value) > LIMITS.identifierBytes) report('identifier-too-long', path)
}
const affiliationStart = (value, path, report) => {
  if (!isObject(value)) return report('unexpected-type', path)
  if (value.rule === 'earliest-week') object({ rule: text })(value, path, report)
  else if (value.rule === 'date') object({ rule: text, date })(value, path, report)
  else report('unexpected-value', path + '.rule')
}
const profile = object({
  profileVersion: is(value => value === 1),
  organisation: object({ code, name: stored }),
  section: object({ code, name: stored }),
  season,
  affiliationStart,
  skaterLabelForm: is(value => ['planner-display', 'source'].includes(value))
})
for (const key of ['rule', 'date']) VOCABULARY.add(key)

export const KNOWN_KEYS = VOCABULARY

function check(rule, value) {
  const findings = []
  let total = 0
  rule(value, '', (code, path) => {
    total++
    if (findings.length < LIMITS.findings) findings.push({ code, path })
  })
  if (total) {
    const refusal = new Refusal('refused', findings)
    refusal.total = total
    throw refusal
  }
}
export const checkDataset = value => check(source, value)
export const checkWorking = value => check(working, value)
export const checkProfile = value => check(profile, value)
