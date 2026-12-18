import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync, renameSync, unlinkSync, linkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { normalizeSource, toWeekPayload, toIndex, draftWeek, skaterList, TYPE_LABELS } from './contract.js'
import { project } from './adapter.js'

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/

function check(valid) {
  if (!valid) throw new Error('Invalid working schedule')
}

function readPrivate(path) {
  const stat = lstatSync(path)
  check(stat.isFile() && (stat.mode & 0o777) === 0o600)
  return readFileSync(path, 'utf8')
}

// Publish a complete file in the same directory. Initial creation never replaces a file.
function publish(path, bytes, exclusive = false) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    writeFileSync(tmp, bytes, { mode: 0o600, flag: 'wx', flush: true })
    if (exclusive) linkSync(tmp, path)
    else renameSync(tmp, path)
  } finally {
    try { unlinkSync(tmp) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}

const encode = value => JSON.stringify(value, null, 2) + '\n'
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// A frozen extraction supplies provenance. Only these fields are user-editable.
function editable(item) {
  return {
    week: item.week, day: item.day, resource: item.resource, type: item.type,
    span: item.span, coaches: item.coaches.ids, groups: item.groups.ids, comment: ''
  }
}

function assignments(ids, original) {
  if (original && same(ids, original.ids)) return original
  return { ids, state: ids.length ? 'listed' : 'none' }
}

export function openWorking(referencePath) {
  const path = join(dirname(referencePath), 'planner-working.json')
  check(resolve(referencePath) !== resolve(path) && resolve(referencePath) !== resolve(path + '.bak'))
  let bytes
  try { bytes = readPrivate(path) } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const document = bytes === undefined
    ? { version: 1, source: JSON.parse(readPrivate(referencePath)), activities: [] }
    : JSON.parse(bytes)
  check([1, 2, 3].includes(document.version) && Array.isArray(document.activities))
  if (document.version === 3) check(Array.isArray(document.drafts) && Array.isArray(document.templates))
  else check(!('drafts' in document) && !('templates' in document))
  const model = normalizeSource(document.source)
  const refs = model.references
  const weeks = new Map(model.weeks.map(w => [w.code, toWeekPayload(model, w.code)]))
  const originals = new Map()
  for (const bundle of weeks.values()) {
    for (const item of project(bundle)) {
      originals.set(item.id, item)
      if (bytes === undefined) document.activities.push({
        id: randomUUID(), origin: item.id, fields: editable(item), cancelled: false, explicit: false
      })
    }
  }

  const baseIndex = toIndex(model)
  const drafts = []
  const templates = new Map()
  const catalogue = () => [...baseIndex.weeks, ...drafts]
  function index() {
    return { ...baseIndex, editable: true, weeks: catalogue(),
      templates: [...templates.values()].map(({ id, name }) => ({ id, name })) }
  }
  function register(meta) {
    const { contract, season, timezone } = baseIndex
    weeks.set(meta.code, { contract, season, timezone, extractionVersion: model.extractionVersion, week: meta })
    drafts.push(meta)
  }
  for (const meta of document.drafts ?? []) {
    const parsed = draftWeek(meta.code, meta.dateStart, catalogue())
    check(meta.status === 'draft' && meta.isoWeek === parsed.isoWeek)
    register(parsed)
  }

  function validate(row) {
    const { fields: f, origin, id } = row
    const original = originals.get(origin)
    check(typeof id === 'string' && UUID.test(id))
    check(typeof row.cancelled === 'boolean' && typeof row.explicit === 'boolean')
    check(origin === null || original)
    const copy = row.copiedFrom
    if (copy) {
      check(origin === null && weeks.has(copy.week) && typeof copy.activityId === 'string')
      check(['unknown', 'block', 'activity'].includes(copy.timeSource))
      check((copy.span === null) === (copy.timeSource === 'unknown'))
      if (copy.sourceKey !== undefined) check(originals.has(copy.sourceKey))
      if (copy.templateId !== undefined) check(UUID.test(copy.templateId) && typeof copy.templateName === 'string')
    }
    const reference = original ?? originals.get(copy?.sourceKey)
    check(weeks.has(f.week) && Number.isInteger(f.day) && f.day >= 0 && f.day <= 6)
    check(refs.resources.has(f.resource) && typeof f.type === 'string' &&
      (Object.hasOwn(TYPE_LABELS, f.type) || reference?.type === f.type))
    check(typeof f.comment === 'string' && f.comment.length <= 2000)
    if (!row.explicit) {
      const initial = original ?? copy
      check(initial && same(f.span, initial.span))
    }
    if (f.span !== null) {
      const { start, end } = f.span
      check(Object.keys(f.span).every(k => ['start', 'end'].includes(k)))
      check(Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start < end && end <= 1440)
    } else check(!row.explicit)
    for (const key of ['coaches', 'groups']) {
      const ids = f[key]
      check(Array.isArray(ids) && new Set(ids).size === ids.length)
      for (const value of ids) check(refs[key].has(value) || reference?.[key].ids.includes(value))
    }
    if (row.participantItems !== undefined) {
      const known = new Set()
      check(Array.isArray(row.participantItems))
      for (const { skaterId, status } of row.participantItems) {
        check(typeof status === 'string' && status.length)
        if (skaterId === null) continue
        check(refs.skaters.has(skaterId) && !known.has(skaterId))
        known.add(skaterId)
      }
    }
    if (row.copiedParticipants) {
      check(!original && Array.isArray(row.copiedParticipants))
      for (const value of row.copiedParticipants) check(value === null || refs.skaters.has(value))
    }
  }

  const rows = new Map()
  const remaining = new Set(originals.keys())
  for (const row of document.activities) {
    check(document.version === 3 || !row.copiedFrom)
    validate(row)
    check(!rows.has(row.id))
    if (row.origin !== null && !row.splitFrom) check(remaining.delete(row.origin))
    rows.set(row.id, row)
  }
  check(!remaining.size)
  for (const row of rows.values()) {
    if (row.splitFrom) check(rows.get(row.splitFrom)?.origin === row.origin)
    if (row.replacedBy) check(!row.cancelled && rows.has(row.replacedBy))
    for (const key of ['splitFrom', 'replacedBy']) {
      const seen = new Set()
      for (let r = row; r; r = rows.get(r[key])) {
        check(!seen.has(r.id))
        seen.add(r.id)
      }
    }
  }
  function addTemplate(template) {
    const { name, id, items, week } = template
    check(typeof name === 'string' && name.trim() && name === name.trim() && name.length <= 100)
    check(![...templates.values()].some(t => t.name.toLowerCase() === name.toLowerCase()))
    check(weeks.has(week) && !templates.has(id) && !rows.has(id) && Array.isArray(items))
    check(typeof id === 'string' && UUID.test(id))
    for (const { fields, copiedFrom } of items) {
      check(fields.week === week && copiedFrom.week === week && rows.has(copiedFrom.activityId))
      validate({ id, fields, copiedFrom, origin: null, cancelled: false, explicit: false })
    }
    templates.set(id, template)
  }
  for (const row of rows.values()) {
    if (row.copiedFrom) check(rows.has(row.copiedFrom.activityId) && row.id !== row.copiedFrom.activityId)
  }
  for (const template of document.templates ?? []) addTemplate(template)
  if (bytes === undefined) {
    bytes = encode(document)
    publish(path, bytes, true)
  }

  function materialize(row) {
    const original = originals.get(row.origin)
    const f = row.fields
    const created = !original || row.splitFrom
    const reference = original ?? originals.get(row.copiedFrom?.sourceKey)
    const participants = row.participantItems ? {
      state: row.participantItems.length ? 'listed' : 'none', items: row.participantItems
    } : original?.participants ?? (row.copiedParticipants?.length
      ? { state: 'listed', items: row.copiedParticipants.map(skaterId => ({ skaterId, status: 'unconfirmed' })) }
      : { state: 'absent', items: [] })
    return {
      ...original, ...f, id: row.id, participants,
      block: original?.block ?? { id: null, alternate: false, size: 1 },
      countable: original?.countable ?? true,
      sourceWindow: original ? { week: original.week, day: original.day, span: original.span, timeSource: original.timeSource } : null,
      timeSource: row.explicit ? 'activity' : (original ?? row.copiedFrom).timeSource,
      copiedFrom: row.copiedFrom && { week: row.copiedFrom.week, activityId: row.copiedFrom.activityId,
        templateId: row.copiedFrom.templateId, templateName: row.copiedFrom.templateName },
      label: TYPE_LABELS[f.type] ?? original?.label ?? 'Activity',
      coaches: assignments(f.coaches, reference?.coaches),
      groups: assignments(f.groups, reference?.groups),
      uncertainties: original?.uncertainties ?? [],
      change: created ? 'Created' : row.explicit || !same(f, editable(original)) ? 'Modified' : '',
      replacedBy: row.replacedBy, splitFrom: row.splitFrom, cancelled: row.cancelled
    }
  }

  let dirty = false
  // Validate the entire operation before publishing either half in memory.
  function commit(changes) {
    for (const row of changes) validate(row)
    for (const row of changes) rows.set(row.id, row)
    dirty = true
    return changes[0].id
  }

  function merge(current, { ids, span }) {
    check(Array.isArray(ids) && ids.length >= 2 && ids.includes(current.id) && new Set(ids).size === ids.length)
    const others = ids.filter(id => id !== current.id).map(id => rows.get(id))
    const selected = [current, ...others]
    for (const row of selected) {
      check(row && !row.cancelled && !row.replacedBy)
      for (const key of ['week', 'day', 'resource', 'type']) check(row.fields[key] === current.fields[key])
    }
    const union = key => [...new Set(selected.flatMap(row => row.fields[key]))]
    const fields = { ...current.fields, span: structuredClone(span), coaches: union('coaches'), groups: union('groups') }
    const known = new Set()
    // Anonymous slots have no reliable identity. Keep each one.
    const participantItems = selected.flatMap(row => materialize(row).participants.items).filter(({ skaterId }) => {
      if (skaterId === null) return true
      if (known.has(skaterId)) return false
      known.add(skaterId)
      return true
    })
    const retained = { ...current, fields, explicit: true }
    if (participantItems.length) retained.participantItems = participantItems
    return commit([retained, ...others.map(row => ({ ...row, replacedBy: current.id }))])
  }

  function split(current, parts) {
    check(Array.isArray(parts) && parts.length === 2)
    const items = materialize(current).participants.items
    const remaining = new Set(items.keys())
    const changes = parts.map(({ resource, span, coaches, groups, participants }, i) => {
      check(Array.isArray(participants))
      const row = { ...current, explicit: true,
        fields: structuredClone({ ...current.fields, resource, span, coaches, groups }) }
      if (i) {
        row.id = randomUUID()
        check(!rows.has(row.id))
        row.splitFrom = current.id
      }
      const assigned = participants.map(index => {
        check(remaining.delete(index))
        return items[index]
      })
      if (items.length) {
        row.participantItems = assigned
        delete row.copiedParticipants
      }
      return row
    })
    check(!remaining.size)
    return commit(changes)
  }

  // Snapshot editable values only. No participant, lifecycle or validation records.
  function snapshot(week, includeCP) {
    check(weeks.has(week))
    const items = []
    for (const row of rows.values()) {
      if (row.fields.week !== week || row.cancelled || row.replacedBy ||
          (row.fields.type === 'cp' && !includeCP)) continue
      const item = materialize(row)
      if (item.block.alternate) continue
      const copiedFrom = { week, activityId: row.id, timeSource: item.timeSource,
        span: item.span, sourceKey: row.origin ?? row.copiedFrom?.sourceKey }
      items.push(structuredClone({ fields: row.fields, copiedFrom }))
    }
    return items
  }

  function createWeek({ code, dateStart, mode, source, includeCP = false }) {
    const meta = draftWeek(code, dateStart, catalogue())
    check(typeof includeCP === 'boolean')
    let items = []
    let template
    if (mode === 'week') items = snapshot(source, includeCP)
    else if (mode === 'template') {
      template = templates.get(source)
      check(template)
      items = template.items.filter(item => includeCP || item.fields.type !== 'cp')
    } else check(mode === 'blank')
    const ids = new Set()
    const copies = items.map(item => {
      const { fields, copiedFrom } = structuredClone(item)
      const id = randomUUID()
      check(!rows.has(id) && !ids.has(id))
      ids.add(id)
      if (template) Object.assign(copiedFrom, { templateId: template.id, templateName: template.name })
      const row = { id, fields, copiedFrom, origin: null, explicit: false, cancelled: false }
      validate(row)
      fields.week = code
      return row
    })
    register(meta)
    for (const row of copies) rows.set(row.id, row)
    dirty = true
    return code
  }

  function apply({ action, id, fields }) {
    if (action === 'createWeek') return createWeek(fields)
    if (action === 'createTemplate') {
      const { name, week, includeCP = false } = fields
      check(typeof includeCP === 'boolean')
      const key = randomUUID()
      addTemplate({ id: key, name: name.trim(), week, items: snapshot(week, includeCP) })
      dirty = true
      return key
    }
    if (action === 'deleteTemplate') {
      check(fields.confirmed === true && templates.has(id))
      templates.delete(id)
      dirty = true
      return id
    }
    const current = rows.get(id)
    check(action === 'create' ? id === undefined : current)
    check(!current?.replacedBy)
    if (action === 'merge' || action === 'split') {
      check(!current.cancelled)
      return action === 'merge' ? merge(current, fields) : split(current, fields.parts)
    }
    let row
    if (action === 'cancel' || action === 'restore') {
      check(current.cancelled === (action === 'restore'))
      row = { ...current, cancelled: action === 'cancel' }
    } else {
      check(['create', 'update', 'duplicate'].includes(action) && !current?.cancelled)
      check(fields && Object.keys(fields).every(k =>
        ['week', 'day', 'resource', 'type', 'span', 'coaches', 'groups', 'comment', 'participants'].includes(k)))
      if (fields.span !== null) check(Object.keys(fields.span).every(k => ['start', 'end'].includes(k)))
      row = action === 'update' ? { ...current } : {
        id: randomUUID(), origin: null, cancelled: false, explicit: true
      }
      if (action === 'duplicate') {
        row.copiedParticipants = materialize(current).participants.items.map(p => p.skaterId)
      }
      // Private-lesson participants are chosen from the reference roster. Identifiers are
      // checked; statuses of participants already retained are kept, unidentified entries
      // are replaced, and comments are never touched.
      if (fields.participants !== undefined) {
        const ids = fields.participants
        check(action !== 'duplicate' && fields.type === 'cp' && Array.isArray(ids))
        check(new Set(ids).size === ids.length && ids.every(id => typeof id === 'string' && refs.skaters.has(id)))
        const before = action === 'update' ? materialize(current).participants.items : []
        row.participantItems = ids.map(skaterId =>
          before.find(p => p.skaterId === skaterId) ?? { skaterId, status: 'listed' })
      }
      if (action !== 'update') check(!rows.has(row.id))
      else if (current.fields.span?.start !== fields.span?.start || current.fields.span?.end !== fields.span?.end) row.explicit = true
      // Participants are stored once, as participantItems, never inside the editable fields.
      const { participants: _participants, ...stored } = fields
      row.fields = structuredClone(stored)
    }
    return commit([row])
  }

  function week(code) {
    const base = weeks.get(code)
    if (!base) return null
    const activities = [...rows.values()].filter(r => !r.replacedBy && r.fields.week === code).map(materialize)
    const { blocks, ...meta } = base.week
    const resources = [...new Set(activities.map(a => a.resource))].map(id => refs.resources.get(id))
    // The editor needs the whole eligible roster to choose participants; names are display forms only.
    return { ...base, week: meta, activities, dirty, resources,
      coaches: [...refs.coaches.values()], groups: [...refs.groups.values()],
      skaters: skaterList(refs.skaters, new Set(refs.skaters.keys())) }
  }

  function save() {
    if (!dirty) return
    check(readPrivate(path) === bytes)
    // Older editors must not silently reactivate merged rows or ignore a split.
    const activities = [...rows.values()]
    const extended = document.version === 3 || drafts.length || templates.size
    const version = extended ? 3 : (activities.some(row => row.replacedBy || row.splitFrom) ? 2 : document.version)
    const next = encode({ ...document, version, activities,
      ...(extended ? { drafts, templates: [...templates.values()] } : {}) })
    publish(path + '.bak', bytes)
    publish(path, next)
    bytes = next
    dirty = false
  }
  return { source: document.source, index, hasWeek: code => weeks.has(code), week, apply, save, get dirty() { return dirty } }
}
