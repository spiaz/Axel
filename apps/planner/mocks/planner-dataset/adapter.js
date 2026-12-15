import { CONTRACT } from './contract.js'

// Deep-freezes the payload so views cannot mutate shared source objects.
export function freezeSource(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freezeSource)
    Object.freeze(value)
  }
  return value
}

// Flattens the bundle's week into activity projections. The bundle is already
// validated by the server; the duplicate check guards the identifier contract.
export function project(bundle) {
  if (bundle.contract !== CONTRACT) throw new Error('Unsupported payload contract')
  if (!bundle.extractionVersion) throw new Error('Missing extraction version')
  if (bundle.activities) return bundle.activities.filter(item => !item.cancelled)
  const week = bundle.week
  const seen = new Set()
  return week.blocks.flatMap(block => block.activities.map((activity, position) => {
    const id = JSON.stringify([bundle.extractionVersion, bundle.season, week.code, block.id, position])
    if (seen.has(id)) throw new Error('Duplicate projection identifier')
    seen.add(id)
    return {
      ...activity,
      id,
      position,
      week: week.code,
      day: block.day,
      resource: block.resourceId,
      block: { id: block.id, alternate: block.alternate, size: block.activities.length },
      countable: !block.alternate,
      uncertainties: [...block.uncertainties, ...activity.uncertainties]
    }
  }))
}

// Layout only. Shared windows do not establish a conflict, capacity verdict
// or personal duration. Half-open intervals: back-to-back windows do not overlap.
export function overlaps(a, b) {
  return Boolean(a.week === b.week && a.day === b.day && a.span && b.span &&
    a.span.start < b.span.end && b.span.start < a.span.end)
}

export function tracks(items) {
  const rows = []
  for (const item of items.filter(a => a.span).sort((a, b) => a.span.start - b.span.start)) {
    const row = rows.find(r => !r.some(other => overlaps(other, item)))
    if (row) row.push(item)
    else rows.push([item])
  }
  return rows
}
