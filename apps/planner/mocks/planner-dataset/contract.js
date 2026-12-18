// Normalised contract for schedule and reference files.
//
// Used by the local server before anything is served, and by the browser
// projection through the payload only. Source vocabulary is preserved as
// explicit states, never collapsed:
//   absent  key not provided by the source
//   unknown value explicitly null
//   none    explicit empty list
//   listed  at least one value
//   invalid value present but malformed (always also a structural error)
//
// Findings are classified as:
//   structural error     rejects the whole load
//   source uncertainty   kept on the entity, shown to staff
//   business review      kept on the entity, to be arbitrated later
// Messages carry codes and JSON-like paths only, never source values.

export const CONTRACT = 'axel-planner-preview-3'

const TIMEZONE = 'Europe/Zurich'
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
export const TYPE_LABELS = {
  group_or_off_ice: 'Group lesson',
  cp: 'Private lesson',
  autonomy: 'Autonomy',
  resurface: 'Resurfacing',
  unspecified: 'Unspecified'
}

export class SourceError extends Error {
  constructor(errors) {
    super(`Source rejected: ${errors.length} structural error(s)`)
    this.name = 'SourceError'
    this.errors = errors
  }
}

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function context() {
  const errors = []
  const notes = []
  return {
    errors,
    notes,
    error(code, path) { errors.push({ level: 'error', kind: 'structural', code, path }) },
    note(kind, code, path) {
      const note = { kind, code, path }
      notes.push(note)
      return { kind, code }
    }
  }
}

export function isDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

// ISO 8601 week number, for display next to the source week code.
export function isoWeek(dateStart) {
  const date = new Date(dateStart + 'T00:00:00Z')
  const day = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  return Math.ceil(((date - yearStart) / 86400000 + 1) / 7)
}

// Returns minutes from midnight, or a state. '24:00' is accepted only as an end.
export function parseClock(value, endOfDay = false) {
  if (value === null) return { state: 'unknown' }
  if (typeof value === 'string') {
    const match = CLOCK.exec(value)
    if (match) return { state: 'known', minutes: Number(match[1]) * 60 + Number(match[2]) }
    if (endOfDay && value === '24:00') return { state: 'known', minutes: 1440 }
  }
  return { state: 'invalid' }
}

function interval(start, end, path, ctx) {
  const from = parseClock(start, false)
  const to = parseClock(end, true)
  if (from.state === 'invalid' || to.state === 'invalid') {
    ctx.error('invalid-time', path)
    return null
  }
  if (from.state === 'unknown' && to.state === 'unknown') return null
  if (from.state === 'unknown' || to.state === 'unknown') {
    ctx.error('incomplete-interval', path)
    return null
  }
  if (to.minutes <= from.minutes) {
    ctx.error('inverted-interval', path)
    return null
  }
  return { start: from.minutes, end: to.minutes }
}

function text(object, key, path, ctx) {
  if (!has(object, key)) {
    ctx.error('missing-field', `${path}.${key}`)
    return null
  }
  if (typeof object[key] !== 'string' || object[key] === '') {
    ctx.error('invalid-type', `${path}.${key}`)
    return null
  }
  return object[key]
}

function optionalText(object, key, path, ctx) {
  if (!has(object, key) || object[key] === null) return null
  if (typeof object[key] !== 'string') {
    ctx.error('invalid-type', `${path}.${key}`)
    return null
  }
  return object[key]
}

function flag(object, key, path, ctx) {
  if (!has(object, key)) return false
  if (typeof object[key] !== 'boolean') {
    ctx.error('invalid-type', `${path}.${key}`)
    return false
  }
  return object[key]
}

// Documented reference shapes: coaches and skaters use "label", groups and
// resources use "name". Administrative fields stay out of the model.
function referenceMap(list, name, labelKey, ctx) {
  const map = new Map()
  if (list === undefined) {
    ctx.error('missing-field', `reference.${name}`)
    return map
  }
  if (!Array.isArray(list)) {
    ctx.error('invalid-type', `reference.${name}`)
    return map
  }
  list.forEach((entry, index) => {
    const path = `reference.${name}[${index}]`
    if (!isObject(entry)) return ctx.error('invalid-type', path)
    const id = text(entry, 'id', path, ctx)
    const label = text(entry, labelKey, path, ctx)
    if (id === null || label === null) return
    if (map.has(id)) return ctx.error('duplicate-id', path)
    map.set(id, { id, name: label })
  })
  return map
}

// Returns { state, ids }. Unresolved ids are kept only when the source flags them.
function referenceList(object, key, known, path, ctx, tolerated) {
  if (!has(object, key)) return { state: 'absent', ids: [] }
  const value = object[key]
  if (value === null) return { state: 'unknown', ids: [] }
  if (!Array.isArray(value)) {
    ctx.error('invalid-type', `${path}.${key}`)
    return { state: 'invalid', ids: [] }
  }
  const seen = new Set()
  const ids = []
  value.forEach((id, index) => {
    const at = `${path}.${key}[${index}]`
    if (typeof id !== 'string' || id === '') return ctx.error('invalid-type', at)
    if (seen.has(id)) ctx.error('duplicate-assignment', at)
    seen.add(id)
    if (!known.has(id)) {
      if (tolerated) ctx.note('source-uncertainty', 'unresolved-reference', at)
      else ctx.error('unknown-reference', at)
    }
    ids.push(id)
  })
  return { state: ids.length ? 'listed' : 'none', ids }
}

function participantsOf(object, path, refs, ctx) {
  if (!has(object, 'participants')) return { state: 'absent', items: [] }
  const value = object.participants
  if (value === null) return { state: 'unknown', items: [] }
  if (!Array.isArray(value)) {
    ctx.error('invalid-type', `${path}.participants`)
    return { state: 'invalid', items: [] }
  }
  const seen = new Set()
  const items = []
  value.forEach((entry, index) => {
    const at = `${path}.participants[${index}]`
    if (!isObject(entry)) return ctx.error('invalid-type', at)
    let skaterId = null
    // Free slots and ambiguous matches may have no assigned skater.
    // Candidate lists and source labels stay in the local source only.
    if (!has(entry, 'skater_id')) {
      if (!['free', 'ambiguous'].includes(entry.status)) return ctx.error('missing-field', at + '.skater_id')
    } else if (entry.skater_id !== null) {
      if (typeof entry.skater_id !== 'string' || entry.skater_id === '') return ctx.error('invalid-type', `${at}.skater_id`)
      skaterId = entry.skater_id
      if (seen.has(skaterId)) ctx.error('duplicate-assignment', at + '.skater_id')
      seen.add(skaterId)
      if (!refs.skaters.has(skaterId)) return ctx.error('unknown-reference', `${at}.skater_id`)
    }
    const status = text(entry, 'status', at, ctx)
    if (status !== null) items.push({ skaterId, status })
  })
  return { state: items.length ? 'listed' : 'none', items }
}

function activityOf(raw, path, block, refs, ctx) {
  if (!isObject(raw)) return ctx.error('invalid-type', path), null
  const uncertainties = []
  const type = text(raw, 'type', path, ctx)
  if (type !== null && !has(TYPE_LABELS, type)) {
    uncertainties.push(ctx.note('source-uncertainty', 'unrecognised-type', `${path}.type`))
  }
  const tolerated = flag(raw, 'group_reference_unresolved', path, ctx)
  if (tolerated) uncertainties.push(ctx.note('source-uncertainty', 'group-reference-unresolved', path))
  const sourceStatus = optionalText(raw, 'status', path, ctx)
  if (sourceStatus === 'unspecified') uncertainties.push(ctx.note('source-uncertainty', 'source-status-unspecified', path))

  const groups = referenceList(raw, 'group_ids', refs.groups, path, ctx, tolerated)
  const coaches = referenceList(raw, 'coach_ids', refs.coaches, path, ctx, false)
  const participants = participantsOf(raw, path, refs, ctx)

  let span = null
  let timeSource = 'unknown'
  if (has(raw, 'start') !== has(raw, 'end')) {
    ctx.error('incomplete-interval', path)
  } else if (has(raw, 'start')) {
    const own = interval(raw.start, raw.end, path, ctx)
    if (own) {
      span = own
      timeSource = 'activity'
      if (block.span && (own.start < block.span.start || own.end > block.span.end)) {
        uncertainties.push(ctx.note('business-review', 'own-time-outside-block', path))
      }
    }
  } else if (block.span) {
    span = block.span
    timeSource = 'block'
  }

  return {
    type,
    label: type !== null && has(TYPE_LABELS, type) ? TYPE_LABELS[type] : 'Activity',
    subtype: optionalText(raw, 'subtype', path, ctx),
    granularity: optionalText(raw, 'assignment_granularity', path, ctx),
    sourceStatus,
    coaches,
    groups,
    participants,
    span,
    timeSource,
    uncertainties
  }
}

function blockOf(raw, path, refs, seen, ctx) {
  if (!isObject(raw)) return ctx.error('invalid-type', path), null
  const uncertainties = []
  const id = text(raw, 'id', path, ctx)
  if (id !== null) {
    if (seen.has(id)) ctx.error('duplicate-block-id', `${path}.id`)
    seen.add(id)
  }
  if (!has(raw, 'day')) ctx.error('missing-field', `${path}.day`)
  else if (!Number.isInteger(raw.day)) ctx.error('invalid-type', `${path}.day`)
  else if (raw.day < 0 || raw.day > 6) ctx.error('day-out-of-range', `${path}.day`)
  const resourceId = text(raw, 'resource_id', path, ctx)
  if (resourceId !== null && !refs.resources.has(resourceId)) ctx.error('unknown-reference', `${path}.resource_id`)

  let span = null
  if (!has(raw, 'start')) ctx.error('missing-field', `${path}.start`)
  if (!has(raw, 'end')) ctx.error('missing-field', `${path}.end`)
  if (has(raw, 'start') && has(raw, 'end')) span = interval(raw.start, raw.end, path, ctx)

  const alternate = flag(raw, 'alternate_yodli_column', path, ctx)
  if (alternate) uncertainties.push(ctx.note('source-uncertainty', 'alternate-column', path))
  for (const key of ['scope_review', 'uncertain_source']) {
    if (raw[key]) uncertainties.push(ctx.note('source-uncertainty', key.replace('_', '-'), path))
  }
  const sourceCell = optionalText(raw, 'source_cell', path, ctx)

  if (!Array.isArray(raw.activities)) {
    ctx.error('invalid-type', `${path}.activities`)
    return null
  }
  const activities = raw.activities
    .map((entry, index) => activityOf(entry, `${path}.activities[${index}]`, { span }, refs, ctx))
    .filter(Boolean)

  return { id, day: raw.day, resourceId, span, alternate, uncertainties, sourceCell, activities }
}

function weekOf(raw, index, refs, ctx) {
  const path = `schedules[${index}]`
  if (!isObject(raw)) {
    ctx.error('invalid-type', path)
    return null
  }
  const dayIndex = text(raw, 'day_index', path, ctx)
  if (dayIndex !== null && !['Monday=0 to Sunday=6', '0=Monday, 6=Sunday'].includes(dayIndex))
    ctx.error('unsupported-day-index', path + '.day_index')
  let schemaVersion = raw.schema_version
  if (!(Number.isInteger(schemaVersion) || (typeof schemaVersion === 'string' && schemaVersion.trim()))) {
    ctx.error('invalid-schema-version', path + '.schema_version')
    schemaVersion = null
  }
  const qualification = {
    dayIndex, schemaVersion,
    section: text(raw, 'section', path, ctx),
    classification: text(raw, 'classification', path, ctx)
  }
  const code = text(raw, 'week', path, ctx)
  const season = text(raw, 'season', path, ctx)
  const timezone = text(raw, 'timezone', path, ctx)
  const dateStart = text(raw, 'date_start', path, ctx)
  if (dateStart !== null && !isDate(dateStart)) ctx.error('invalid-date', `${path}.date_start`)
  if (!Array.isArray(raw.blocks)) {
    ctx.error('invalid-type', `${path}.blocks`)
    return null
  }
  const seen = new Set()
  const blocks = raw.blocks
    .map((entry, position) => blockOf(entry, `${path}.blocks[${position}]`, refs, seen, ctx))
    .filter(Boolean)
  return { code, season, timezone, dateStart, blocks, qualification }
}

// Validates every schedule and reference, then returns the canonical model.
// Throws SourceError listing all structural errors if any are found.
export function normalizeSource(source) {
  const ctx = context()
  const { schedules, reference } = source
  const extractionVersion = text(source, 'extractionVersion', 'source', ctx)
  const refs = isObject(reference) ? {
    resources: referenceMap(reference.resources, 'resources', 'name', ctx),
    coaches: referenceMap(reference.coaches, 'coaches', 'label', ctx),
    skaters: referenceMap(reference.skaters, 'skaters', 'label', ctx),
    groups: referenceMap(reference.groups, 'groups', 'name', ctx)
  } : null
  if (!refs) throw new SourceError([{ level: 'error', kind: 'structural', code: 'missing-field', path: 'reference' }])
  if (!Array.isArray(schedules) || schedules.length === 0) {
    ctx.error('missing-field', 'schedules')
    throw new SourceError(ctx.errors)
  }
  const weeks = schedules.map((raw, index) => weekOf(raw, index, refs, ctx)).filter(Boolean)
  const codes = new Set()
  for (const [index, week] of weeks.entries()) {
    if (codes.has(week.code)) ctx.error('duplicate-week', `schedules[${index}].week`)
    codes.add(week.code)
    const version = week.qualification.schemaVersion
    const firstVersion = weeks[0].qualification.schemaVersion
    if (version !== null && firstVersion !== null && version !== firstVersion)
      ctx.error('inconsistent-metadata', `schedules[${index}].schema_version`)
    if (week.season !== weeks[0].season) ctx.error('inconsistent-metadata', `schedules[${index}].season`)
    if (week.timezone !== weeks[0].timezone) ctx.error('inconsistent-metadata', `schedules[${index}].timezone`)
    if (week.timezone !== TIMEZONE) ctx.error('unsupported-timezone', `schedules[${index}].timezone`)
    if (isDate(week.dateStart) && new Date(week.dateStart + 'T00:00:00Z').getUTCDay() !== 1) {
      ctx.error('date-not-monday', `schedules[${index}].date_start`)
    }
  }
  if (ctx.errors.length || weeks.length !== schedules.length) throw new SourceError(ctx.errors)
  return {
    contract: CONTRACT,
    extractionVersion,
    season: weeks[0].season,
    timezone: weeks[0].timezone,
    references: refs,
    weeks: weeks.map(week => ({
      qualification: week.qualification,
      code: week.code,
      dateStart: week.dateStart,
      isoWeek: isoWeek(week.dateStart),
      blocks: week.blocks
    })),
    notes: ctx.notes
  }
}

function pick(map, used) {
  return [...map.values()].filter(entry => used.has(entry.id)).map(({ id, name }) => ({ id, name }))
}

// Short display form "Prénom N." computed on the server, so that a family name
// never leaves it. Accents, apostrophes and compound given names are kept.
// A label already in that form, or a single word, is returned capitalised.
export function displayName(label) {
  const words = String(label).trim().split(/\s+/)
  const capital = value => value.charAt(0).toLocaleUpperCase('fr') + value.slice(1)
  if (words.length < 2) return capital(words[0])
  const family = words[words.length - 1]
  const given = capital(words.slice(0, -1).join(' '))
  if (family.endsWith('.') && family.length <= 2) return given + ' ' + family
  return given + ' ' + family.charAt(0).toLocaleUpperCase('fr') + '.'
}

// Skaters referenced by a week, with display names only. Identifiers are the keys.
export function skaterList(map, used) {
  return [...map.values()].filter(entry => used.has(entry.id))
    .map(({ id, name }) => ({ id, name: displayName(name) }))
}

// Counts for source fidelity. Alternative elements stay in the totals; the
// retained count is the set kept for possible occupancy indicators.
function summarise(week) {
  const alternative = week.blocks.filter(block => block.alternate)
  const activities = week.blocks.flatMap(block => block.activities)
  return {
    blocks: week.blocks.length,
    alternativeBlocks: alternative.length,
    activities: activities.length,
    alternativeActivities: alternative.reduce((n, block) => n + block.activities.length, 0),
    retainedForOccupancy: week.blocks
      .filter(block => !block.alternate)
      .reduce((n, block) => n + block.activities.filter(activity => activity.span).length, 0)
  }
}

// Index: only what is needed to choose a week. No activity, no reference data.
export function toIndex(model) {
  return {
    contract: CONTRACT,
    season: model.season,
    timezone: model.timezone,
    weeks: model.weeks.map(week => ({ code: week.code, dateStart: week.dateStart, isoWeek: week.isoWeek }))
  }
}

// Minimal payload for one week: its blocks and only the references it uses.
export function toWeekPayload(model, code) {
  const week = model.weeks.find(entry => entry.code === code)
  if (!week) return null
  const used = { resources: new Set(), coaches: new Set(), groups: new Set(), skaters: new Set() }
  const blocks = week.blocks.map(block => {
    used.resources.add(block.resourceId)
    return {
      id: block.id,
      day: block.day,
      resourceId: block.resourceId,
      span: block.span,
      alternate: block.alternate,
      uncertainties: block.uncertainties,
      activities: block.activities.map(activity => {
        for (const id of activity.coaches.ids) used.coaches.add(id)
        for (const id of activity.groups.ids) used.groups.add(id)
        for (const p of activity.participants.items) if (p.skaterId !== null) used.skaters.add(p.skaterId)
        return {
          type: activity.type,
          label: activity.label,
          subtype: activity.subtype,
          granularity: activity.granularity,
          sourceStatus: activity.sourceStatus,
          coaches: activity.coaches,
          groups: activity.groups,
          participants: activity.participants,
          span: activity.span,
          timeSource: activity.timeSource,
          uncertainties: activity.uncertainties
        }
      })
    }
  })
  return {
    contract: CONTRACT,
    season: model.season,
    timezone: model.timezone,
    extractionVersion: model.extractionVersion,
    week: { code: week.code, dateStart: week.dateStart, isoWeek: week.isoWeek, summary: summarise(week), blocks },
    resources: pick(model.references.resources, used.resources),
    coaches: pick(model.references.coaches, used.coaches),
    groups: pick(model.references.groups, used.groups),
    skaters: skaterList(model.references.skaters, used.skaters)
  }
}

// Calendar arithmetic stays in UTC so local daylight saving cannot shift a day.
export function plusDays(dateStart, days) {
  const date = new Date(dateStart + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function draftWeek(code, dateStart, existing) {
  if (!isDate(dateStart) || new Date(dateStart + 'T00:00:00Z').getUTCDay() !== 1 ||
      !isDate(plusDays(dateStart, 6))) throw new Error('Monday required')
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]+$/.test(code)) throw new Error('Invalid week code')
  if (existing.some(w => w.dateStart === dateStart || w.code.toLowerCase() === code.toLowerCase()))
    throw new Error('Week already exists')
  return { code, dateStart, isoWeek: isoWeek(dateStart), status: 'draft' }
}
