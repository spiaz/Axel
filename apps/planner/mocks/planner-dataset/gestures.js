import { time } from './editor.js'

// Measure travel in grid coordinates so scrolling during capture is included.
export function proposal(item, view, from, to, edge, travel, zoom) {
  const delta = Math.round(travel / (5 * zoom)) * 5
  const { week, day, type, comment, groups, coaches } = item
  const span = { ...item.span }
  if (edge !== 'end') span.start += delta
  if (edge !== 'start') span.end += delta
  if (span.start < 0 || span.end > 1440 || span.start >= span.end) return null
  const fields = { week, day, type, comment, span, groups: groups.ids, coaches: coaches.ids, resource: item.resource }
  if (!edge && from !== to) {
    if (view === 'resources') fields.resource = to
    else {
      const ids = coaches.ids.filter(id => id !== from)
      if (to !== null && !ids.includes(to)) ids.push(to)
      fields.coaches = ids
    }
  } else if (!delta) return null
  return { action: 'update', id: item.id, fields }
}

export function gestures(board, targets, lanes, options, editor) {
  let active
  let swallow = false
  function finish(apply) {
    if (!active) return
    const { ghost, tile, pointer, change, moved } = active
    active = null
    window.removeEventListener('keydown', escape)
    window.removeEventListener('blur', abort)
    ghost.remove()
    swallow = moved
    if (tile.hasPointerCapture(pointer)) tile.releasePointerCapture(pointer)
    if (apply && moved && change) editor.submit(change)
  }
  const abort = () => finish(false)
  function escape(event) {
    if (event.key === 'Escape') abort()
  }
  board.addEventListener('click', event => {
    if (swallow && event.detail) {
      event.preventDefault()
      event.stopPropagation()
      swallow = false
    }
  }, true)
  board.addEventListener('pointerdown', event => {
    // Direct manipulation is mouse-only: touch and pen keep scrolling and taps.
    if (event.pointerType !== 'mouse') return
    if (active || event.button !== 0 || editor.busy || !event.isPrimary) return
    swallow = false
    const tile = event.target.closest('.tile')
    const target = targets.get(tile)
    if (!target) return
    const ghost = document.createElement('div')
    ghost.className = 'destination'
    const edge = event.target.dataset.edge
    const left = target.rows.getBoundingClientRect().left
    active = { ...target, tile, edge, ghost, pointer: event.pointerId,
      x: event.clientX, y: event.clientY, origin: event.clientX - left }
    tile.setPointerCapture(event.pointerId)
    window.addEventListener('keydown', escape)
    window.addEventListener('blur', abort)
  })
  function move(event) {
    if (!active || active.pointer !== event.pointerId) return
    const { item, id, edge, ghost, origin, x, y } = active
    if (!active.moved && Math.hypot(event.clientX - x, event.clientY - y) < 5) return
    active.moved = true
    active.change = null
    ghost.remove()
    const hit = document.elementFromPoint(event.clientX, event.clientY)
    const lane = lanes.get(hit?.closest('.rows'))
    if (!lane || (edge && lane.id !== id)) return
    const rect = lane.rows.getBoundingClientRect()
    const travel = event.clientX - rect.left - origin
    const change = proposal(item, options.view, id, lane.id, edge, travel, options.zoom)
    if (!change) return
    active.change = change
    const { start, end } = change.fields.span
    const hint = document.createElement('b')
    hint.textContent = lane.title + ' · ' + time(start) + '–' + time(end) + ' · ' + (end - start) + ' min'
    hint.style.left = Math.max(2, Math.min(innerWidth - 280, event.clientX - 100)) + 'px'
    hint.style.top = Math.max(0, event.clientY - 48) + 'px'
    ghost.replaceChildren(hint)
    ghost.style.left = rect.left + (start - lane.start) * options.zoom + 'px'
    ghost.style.width = (end - start) * options.zoom + 'px'
    ghost.style.top = rect.top + 'px'
    ghost.style.height = rect.height + 'px'
    document.body.append(ghost)
  }
  board.addEventListener('pointermove', move)
  board.addEventListener('pointerup', event => {
    if (active?.pointer !== event.pointerId) return
    move(event)
    finish(true)
  })
  for (const name of ['pointercancel', 'lostpointercapture'])
    board.addEventListener(name, event => { if (active?.pointer === event.pointerId) abort() })
}
