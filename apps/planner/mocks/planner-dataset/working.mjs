import { randomUUID } from 'node:crypto'
import { lstatSync, readFileSync, writeFileSync, renameSync, unlinkSync, linkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { normalizeSource, toWeekPayload, TYPE_LABELS } from './contract.js'
import { project } from './adapter.js'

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
  check([1, 2].includes(document.version) && Array.isArray(document.activities))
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

  function validate(row) {
    const { fields: f, origin, id } = row
    const original = originals.get(origin)
    check(typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id))
    check(typeof row.cancelled === 'boolean' && typeof row.explicit === 'boolean')
    check(origin === null || original)
    check(weeks.has(f.week) && Number.isInteger(f.day) && f.day >= 0 && f.day <= 6)
    check(refs.resources.has(f.resource) && typeof f.type === 'string' &&
      (Object.hasOwn(TYPE_LABELS, f.type) || original?.type === f.type))
    check(typeof f.comment === 'string' && f.comment.length <= 2000)
    if (!row.explicit) check(original && f.span?.start === original.span?.start && f.span?.end === original.span?.end)
    if (f.span !== null) {
      const { start, end } = f.span
      check(Object.keys(f.span).every(k => ['start', 'end'].includes(k)))
      check(Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start < end && end <= 1440)
    } else check(!row.explicit)
    for (const key of ['coaches', 'groups']) {
      const ids = f[key]
      check(Array.isArray(ids) && new Set(ids).size === ids.length)
      for (const value of ids) check(refs[key].has(value) || original?.[key].ids.includes(value))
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
  if (bytes === undefined) {
    bytes = encode(document)
    publish(path, bytes, true)
  }

  function materialize(row) {
    const original = originals.get(row.origin)
    const f = row.fields
    const created = !original || row.splitFrom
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
      timeSource: row.explicit ? 'activity' : original.timeSource,
      label: TYPE_LABELS[f.type] ?? original.label,
      coaches: assignments(f.coaches, original?.coaches),
      groups: assignments(f.groups, original?.groups),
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

  function apply({ action, id, fields }) {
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
        ['week', 'day', 'resource', 'type', 'span', 'coaches', 'groups', 'comment'].includes(k)))
      if (fields.span !== null) check(Object.keys(fields.span).every(k => ['start', 'end'].includes(k)))
      row = action === 'update' ? { ...current } : {
        id: randomUUID(), origin: null, cancelled: false, explicit: true
      }
      if (action === 'duplicate') {
        row.copiedParticipants = materialize(current).participants.items.map(p => p.skaterId)
      }
      if (action !== 'update') check(!rows.has(row.id))
      else if (current.fields.span?.start !== fields.span?.start || current.fields.span?.end !== fields.span?.end) row.explicit = true
      row.fields = structuredClone(fields)
    }
    return commit([row])
  }

  function week(code) {
    const base = weeks.get(code)
    if (!base) return null
    const activities = [...rows.values()].filter(r => !r.replacedBy && r.fields.week === code).map(materialize)
    const { blocks, ...meta } = base.week
    const resources = [...new Set(activities.map(a => a.resource))].map(id => refs.resources.get(id))
    return { ...base, week: meta, activities, dirty, resources,
      coaches: [...refs.coaches.values()], groups: [...refs.groups.values()] }
  }

  function save() {
    if (!dirty) return
    check(readPrivate(path) === bytes)
    // Older editors must not silently reactivate merged rows or ignore a split.
    const activities = [...rows.values()]
    const version = activities.some(row => row.replacedBy || row.splitFrom) ? 2 : document.version
    const next = encode({ ...document, version, activities })
    publish(path + '.bak', bytes)
    publish(path, next)
    bytes = next
    dirty = false
  }
  return { source: document.source, week, apply, save, get dirty() { return dirty } }
}
