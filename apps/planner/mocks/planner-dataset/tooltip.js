// Structured tooltip for planner tiles. One shared bubble serves every tile: it opens
// on mouse hover after a short delay and on keyboard focus. Touch and pen never open
// it: a tap opens the detail panel instead. Moves and resizes are never intercepted;
// a pointer press hides the bubble so it cannot cover the operation.
const SHOW_DELAY = 350
const MARGIN = 8

// Returns the shared bubble, created on first use and attached to the page body.
function bubbleOf(document) {
  if (document.plannerTip) return document.plannerTip
  const bubble = document.createElement('div')
  bubble.id = 'planner-tip'
  bubble.setAttribute('role', 'tooltip')
  bubble.className = 'planner-tip'
  bubble.hidden = true
  bubble.owner = null
  document.body?.append(bubble)
  document.plannerTip = bubble
  // Escape closes the bubble anywhere; scrolling or resizing moves tiles, so it closes too.
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hideTooltip(document) })
  document.defaultView?.addEventListener('resize', () => hideTooltip(document))
  document.defaultView?.addEventListener('scroll', () => hideTooltip(document), true)
  return bubble
}

// Hides the bubble and clears its owner's description. Called on view changes too.
export function hideTooltip(document) {
  const bubble = document.plannerTip
  if (!bubble || !bubble.owner) return
  bubble.owner.removeAttribute?.('aria-describedby')
  bubble.owner = null
  bubble.hidden = true
}

// Places the bubble below the tile, or above it near the bottom edge, and keeps it
// inside the window horizontally.
function place(document, bubble, target) {
  const view = document.defaultView
  const rect = target.getBoundingClientRect?.() ?? { left: 0, top: 0, bottom: 0 }
  const width = bubble.offsetWidth || 280
  const height = bubble.offsetHeight || 0
  const innerWidth = view?.innerWidth ?? 1024
  const innerHeight = view?.innerHeight ?? 768
  let left = rect.left
  if (left + width > innerWidth - MARGIN) left = Math.max(MARGIN, innerWidth - width - MARGIN)
  let top = rect.bottom + 6
  if (top + height > innerHeight - MARGIN) top = Math.max(MARGIN, rect.top - height - 6)
  bubble.style.left = Math.round(left) + 'px'
  bubble.style.top = Math.round(top) + 'px'
}

// Rows are [label, text] pairs; empty texts are never passed in.
function fill(document, bubble, rows, tone) {
  bubble.className = 'planner-tip' + (tone ? ' ' + tone : '')
  bubble.replaceChildren(...rows.map(([label, text]) => {
    const row = document.createElement('p')
    if (label) {
      const name = document.createElement('b')
      name.textContent = label
      row.append(name)
    }
    const value = document.createElement('span')
    value.textContent = text
    row.append(value)
    return row
  }))
}

// Connects a tile to the shared bubble. The rows are built by the caller.
export function attachTooltip(document, target, { tone = null, rows = [] } = {}) {
  const bubble = bubbleOf(document)
  let timer = null
  const show = () => {
    clearTimeout(timer)
    if (!target.isConnected || !rows.length) return
    hideTooltip(document)
    bubble.owner = target
    fill(document, bubble, rows, tone)
    bubble.hidden = false
    target.setAttribute('aria-describedby', bubble.id)
    place(document, bubble, target)
  }
  const hideNow = () => { clearTimeout(timer); if (bubble.owner === target) hideTooltip(document) }
  target.addEventListener('pointerenter', event => {
    if (event.pointerType !== 'mouse') return
    clearTimeout(timer)
    timer = setTimeout(show, SHOW_DELAY)
  })
  target.addEventListener('pointerleave', hideNow)
  // A press starts a move, a resize or a tap: the bubble steps aside at once.
  target.addEventListener('pointerdown', hideNow)
  target.addEventListener('focus', show)
  target.addEventListener('blur', hideNow)
}
