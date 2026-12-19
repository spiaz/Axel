// Analyse a single week's projections, before applying any board filters.
// A coach may supervise several activities at once. Measure elapsed time
// once per day and retain both activities for review of overlaps.
function minutes(slots) {
  let total = 0
  let day, end
  for (const slot of slots) {
    if (day !== slot.day) {
      day = slot.day
      end = 0
    }
    total += Math.max(0, slot.span.end - Math.max(end, slot.span.start))
    end = Math.max(end, slot.span.end)
  }
  return total
}

export function weeklyInsights(items) {
  const daily = Array(7).fill(0)
  const coaches = new Map()
  const skaters = new Map()
  const uncertain = []
  const unassigned = []
  const conflicts = []
  const include = (map, id, item) => {
    if (!map.has(id)) map.set(id, [])
    map.get(id).push(item)
  }
  for (const item of items) {
    if (item.cancelled || item.block.alternate) continue
    daily[item.day]++
    if (!item.span || item.timeSource !== 'activity') uncertain.push(item)
    if (!item.coaches.ids.length && ['cp', 'group_or_off_ice'].includes(item.type))
      unassigned.push(item)
    for (const id of item.coaches.ids) include(coaches, id, item)
    if (item.type === 'cp') {
      for (const p of item.participants.items) {
        if (p.skaterId && ['listed', 'matched', 'confirmed'].includes(p.status))
          include(skaters, p.skaterId, item)
      }
    }
  }
  const workloads = []
  for (const [kind, map] of [['coach', coaches], ['skater', skaters]]) {
    for (const [id, entries] of map) {
      const slots = entries.filter(a => a.span).sort((a, b) => a.day - b.day || a.span.start - b.span.start)
      if (kind === 'coach') {
        const individual = minutes(slots.filter(a => a.timeSource === 'activity'))
        workloads.push({ id, individual, estimated: minutes(slots) - individual, unknown: entries.length - slots.length })
      }
      for (let i = 0; i < slots.length; i++) {
        const a = slots[i]
        for (let j = i + 1; j < slots.length; j++) {
          const b = slots[j]
          if (a.day !== b.day || b.span.start >= a.span.end) break
          conflicts.push({ kind, id, a, b })
        }
      }
    }
  }
  return { daily, workloads, uncertain, unassigned, conflicts }
}
