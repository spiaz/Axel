// Status messages share one shape: a kind (info, success, warning, error), an icon
// and a text. The kind is never carried by colour alone: the icon and the text say it
// too. Errors use an alert role, everything else a status role.
export const noticeKinds = ['info', 'success', 'warning', 'error']
const icons = { info: 'i', success: '✓', warning: '!', error: '×' }

// Fills an existing node with a message. Callers keep the node, so live regions stay in place.
export function fillNotice(document, node, { kind = 'info', text = '', base = 'notice' } = {}) {
  const tone = noticeKinds.includes(kind) ? kind : 'info'
  node.className = base + ' notice-' + tone
  node.setAttribute('role', tone === 'error' ? 'alert' : 'status')
  const icon = document.createElement('span')
  icon.className = 'notice-icon'
  icon.setAttribute('aria-hidden', 'true')
  icon.textContent = icons[tone]
  const message = document.createElement('span')
  message.textContent = text
  node.textContent = ''
  node.append(icon, message)
  return node
}
