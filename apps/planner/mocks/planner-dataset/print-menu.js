// A button that opens a short menu of print actions. Works with mouse, keyboard
// and touch. It closes after a choice, on an outside click, or with Escape.
// Callers pass labels and handlers only; no data is read here.
import { fillNotice } from './notice.js'

// `settings` are labelled selects shown above the actions: { label, value, choices: [[value, text]], change(value) }.
// Changing one never closes the menu or prints; the handlers of the actions read the current values.
export function printMenu(document, { label, items, settings = [] }) {
  const wrap = document.createElement('div')
  wrap.className = 'print-menu'

  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.textContent = label
  toggle.setAttribute('aria-haspopup', 'menu')
  toggle.setAttribute('aria-expanded', 'false')

  const list = document.createElement('div')
  list.className = 'print-menu-list'
  list.setAttribute('role', 'menu')
  list.hidden = true

  const status = document.createElement('p')
  status.className = 'print-menu-status'
  status.setAttribute('role', 'status')

  if (settings.length) {
    const group = document.createElement('div')
    group.className = 'print-menu-settings'
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', label)
    for (const setting of settings) {
      const field = document.createElement('label')
      const caption = document.createElement('span')
      caption.textContent = setting.label
      const select = document.createElement('select')
      for (const [value, text] of setting.choices) {
        const option = document.createElement('option')
        option.value = value
        option.textContent = text
        select.append(option)
      }
      select.value = setting.value
      select.addEventListener('change', () => setting.change(select.value))
      field.append(caption, select)
      group.append(field)
    }
    list.append(group)
  }

  const options = items.map(item => {
    const option = document.createElement('button')
    option.type = 'button'
    option.textContent = item.label
    option.setAttribute('role', 'menuitem')
    option.addEventListener('click', () => {
      close()
      item.run()
    })
    list.append(option)
    return option
  })

  function close() {
    list.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
  }

  function open() {
    list.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    options[0]?.focus()
  }

  // A message from the previous choice is cleared when the menu opens again.
  toggle.addEventListener('click', () => {
    if (list.hidden) {
      status.textContent = ''
      status.className = 'print-menu-status'
      open()
    } else close()
  })

  wrap.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      close()
      toggle.focus()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    if (event.target?.tagName === 'SELECT') return
    event.preventDefault()
    if (list.hidden) return open()
    const index = options.indexOf(document.activeElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    const next = index < 0 ? (step > 0 ? 0 : options.length - 1) : (index + step + options.length) % options.length
    options[next]?.focus()
  })

  // Outside clicks close the menu. The listener removes itself once the menu leaves the page.
  const outside = event => {
    if (!wrap.isConnected) {
      document.removeEventListener('click', outside)
      return
    }
    if (!wrap.contains(event.target)) close()
  }
  document.addEventListener('click', outside)

  wrap.append(toggle, list, status)
  return {
    element: wrap,
    // Warnings stay visible until the next action: they explain why nothing was printed.
    notify: (text, kind = 'warning') => fillNotice(document, status, { kind, text, base: 'print-menu-status notice' })
  }
}
