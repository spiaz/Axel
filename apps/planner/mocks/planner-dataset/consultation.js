// Each category produces alternative IDs. Null means no known assignment.
const dimensions = {
  resources: a => [a.resource],
  coaches: a => a.coaches.ids,
  groups: a => a.groups.ids,
  types: a => [a.type]
}

export function preferences() {
  return {
    view: 'resources', period: 'day', zoom: 4, hideEmpty: false,
    density: { day: 'detailed', week: 'compact' },
    filters: Object.fromEntries(Object.keys(dimensions).map(key => [key, new Set()])),
    selectedNames: new Map(), filtersOpen: false
  }
}

function values(item, key) {
  const ids = dimensions[key](item)
  return ids.length ? ids : [null]
}

export function filterItems(items, filters) {
  return items.filter(item => Object.entries(filters).every(([key, selected]) =>
    !selected.size || values(item, key).some(id => selected.has(id))))
}

export const palette = ['green', 'blue', 'orange', 'pink', 'gray', 'purple', 'teal', 'gold']

// One participant entry. Confirmed names are plain, uncertain ones end with "?",
// an explicit free slot reads "Free" and an entry without identifier is "?".
// Labels come from the payload (display form); identifiers are only keys.
export function participantLabel(entry, names, t) {
  if (entry.skaterId === null) return entry.status === 'free' ? t('Free') : '?'
  const name = names.get(entry.skaterId) ?? t('Unknown skater')
  return ['listed', 'matched'].includes(entry.status) ? name : name + ' ?'
}

// Block-level summary. Missing or empty participant data is "?", never a free slot.
export function participantsSummary(entry, names, t) {
  if (entry.state !== 'listed') return '?'
  return entry.items.map(p => participantLabel(p, names, t)).join(', ')
}

// Private-lesson heading, by precedence: an associated participant, then an
// explicit free slot, then the free-text planning comment, then "?". The comment
// is shown as typed: it is never parsed as an identity or matched to the reference.
export function cpLabel(item, names, t) {
  const entry = item.participants
  const listed = entry.state === 'listed'
  if (listed && entry.items.some(p => p.skaterId !== null)) return participantsSummary(entry, names, t)
  if (listed && entry.items.some(p => p.skaterId === null && p.status === 'free')) return t('Free')
  if (item.comment) return '« ' + item.comment + ' »'
  return '?'
}

// Printable private-lesson label: identified participants, an explicit free slot or "?".
// Unlike cpLabel, the planning comment is never used: it is not a participant.
export function cpParticipantsText(item, names, t) {
  const entry = item.participants
  if (entry.state !== 'listed') return '?'
  if (entry.items.some(p => p.skaterId !== null)) return participantsSummary(entry, names, t)
  if (entry.items.some(p => p.skaterId === null && p.status === 'free')) return t('Free')
  return '?'
}

export function cpHeading(item, names, t) {
  return 'CP · ' + cpLabel(item, names, t)
}

// Detailed aggregate lines: one "coach : participant" pair per private lesson,
// in activity order, so each participant stays with its own coach.
export function cpAssociations(members, coachText, names, t) {
  return members.filter(a => a.type === 'cp').map(a => coachText(a) + ' : ' + cpLabel(a, names, t))
}

// Accent- and case-insensitive matching for the roster search.
export function foldText(value) {
  return String(value).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr')
}

// Result count with correct agreement: 0, 1 or several results.
export function resultCount(count, t) {
  if (count === 0) return t('No result')
  if (count === 1) return t('One result')
  return count + ' ' + t('results')
}

// Roster search. Matches start from the first letter. Rank 0: the start of the
// given name (the first word); rank 1: the start of any word, hyphens included;
// rank 2: any inner part of the label. Each rank is sorted alphabetically.
// Display names keep their accents and case; only the comparison is folded.
export function searchRoster(roster, query) {
  const needle = foldText(query).trim()
  if (!needle) return []
  const counts = new Map()
  for (const entry of roster) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1)
  const ranked = []
  for (const entry of roster) {
    const folded = foldText(entry.name)
    const words = folded.split(/[\s-]+/)
    let rank = null
    if (words[0].startsWith(needle)) rank = 0
    else if (words.some(word => word.startsWith(needle))) rank = 1
    else if (folded.includes(needle)) rank = 2
    if (rank !== null) ranked.push({ id: entry.id, name: entry.name, rank, homonym: counts.get(entry.name) > 1 })
  }
  return ranked.sort((a, b) => a.rank - b.rank ||
    a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

// Optional leading IDs. The rest follow the complete source catalogue order.
const preferredOrder = []
export function orderResources(resources) {
  const rank = id => preferredOrder.includes(id) ? preferredOrder.indexOf(id) : preferredOrder.length
  return [...resources].sort((a, b) => rank(a.id) - rank(b.id))
}

// V-70 (validated 2026-12-17): dance resources are purple and off-ice (HG) resources grey.
// Matching uses the resource name, the only reference field that tells them apart.
// Every other resource keeps its position-based colour, so existing colours are stable.
const fixedTones = [
  { tone: 'purple', match: /danse|dance/i },
  { tone: 'gray', match: /\bHG\b|hors[\s-]glace/i }
]

export function resourceStyles(resources) {
  return new Map(resources.map((resource, index) => {
    const fixed = fixedTones.find(rule => rule.match.test(resource.name ?? ''))
    return [resource.id, fixed?.tone ?? palette[index % palette.length]]
  }))
}

export function lanesFor(items, options, resources) {
  const { view, filters, hideEmpty } = options
  const selected = filters[view]
  const lanes = new Map()
  if (view === 'resources' && !hideEmpty) {
    for (const { id } of resources) if (!selected.size || selected.has(id)) lanes.set(id, [])
  }
  for (const item of items) {
    for (const id of values(item, view)) {
      if (selected.size && !selected.has(id)) continue
      if (!lanes.has(id)) lanes.set(id, [])
      lanes.get(id).push(item)
    }
  }
  if (view === 'resources') {
    return resources.filter(r => lanes.has(r.id)).map(r => [r.id, lanes.get(r.id)])
  }
  return [...lanes].sort(([a], [b]) => a === null ? 1 : b === null ? -1 : a.localeCompare(b))
}

export function choices(items, bundle, resources) {
  const result = { resources: new Map(resources.map(r => [r.id, r.name])), types: new Map() }
  for (const key of ['coaches', 'groups']) {
    const refs = new Map(bundle[key].map(r => [r.id, r.name]))
    result[key] = new Map()
    for (const item of items) {
      for (const id of values(item, key)) result[key].set(id, refs.get(id))
    }
  }
  for (const item of items) result.types.set(item.type, item.label)
  return result
}
