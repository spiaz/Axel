import { translate } from './i18n.js'
import { preferences, orderResources } from './consultation.js'
import { loadIndex, loadWeek, loadResources, submitChange } from './loader.js'
import { show } from './view.js'

const form = document.querySelector('form')
const input = form.querySelector('input')
const message = form.querySelector('p')
const main = document.querySelector('main')
const dialog = document.querySelector('dialog')
const status = document.querySelector('#status')

let secret = null
let index = null
let current = null
let ticket = 0
const weeks = new Map()
const options = preferences()
const source = document.querySelector('#source')
const sourceLabel = source.textContent
let language = 'fr'
let resources
const t = key => translate(language, key)

const editor = {
  busy: false, dirty: false, draft: false, message: '',
  async submit(command) {
    if (editor.busy || options.view === 'groups') return false
    editor.busy = true
    ++ticket
    const saving = command.action === 'save'
    editor.message = saving ? 'Saving…' : ''
    render()
    try {
      current.bundle = await submitChange(secret, { ...command, currentWeek: current.bundle.week.code })
      if (current.bundle.index) index = current.bundle.index
      if (command.action === 'createWeek') current.day = 0
      editor.selected = null
      editor.dirty = current.bundle.dirty
      editor.message = saving ? 'Saved' : ''
      return true
    } catch {
      editor.message = saving ? 'Save failed. Changes remain in memory.' : 'Change refused. Check the fields and references.'
      return false
    } finally {
      editor.busy = false
      render()
    }
  }
}

function warnBeforeLeaving(event) {
  if (editor.dirty || editor.draft || editor.busy) {
    event.preventDefault()
    event.returnValue = true
  }
}

function render() {
  if (!current) return
  const scroll = main.querySelector?.('.scroll')?.scrollLeft
  const fields = [...(main.querySelectorAll?.('fieldset') ?? [])]
  const focus = fields.map(field => [...field.querySelectorAll('input')].indexOf(document.activeElement))
  show({ index, ...current, resources, language, options, editor: index.editable ? editor : null }, main, dialog, navigate, render)
  const panel = main.querySelector?.('.scroll')
  if (panel && scroll !== undefined) panel.scrollLeft = scroll
  main.querySelectorAll?.('fieldset').forEach((field, i) => {
    if (!fields[i]) return
    field.scrollTop = fields[i].scrollTop
    field.querySelectorAll('input')[focus[i]]?.focus({ preventScroll: true })
  })
}

function localise(lang) {
  language = lang
  document.documentElement.lang = lang
  document.title = 'Axel · ' + t('Planner preview')
  source.textContent = t(sourceLabel)
  const demo = document.querySelector('#demo')
  if (demo) demo.textContent = t('Demonstrator — Unofficial schedule.')
  dialog.setAttribute('aria-label', t('Activity details'))
  form.querySelector('h1').textContent = t('Planner preview')
  form.querySelector('#prompt').textContent = t('Temporary access code from the server terminal')
  form.querySelector('button').textContent = t('Open schedule')
  for (const code of ['fr', 'en'])
    document.querySelector('#' + code).setAttribute('aria-pressed', String(lang === code))
  if (message.textContent) message.textContent = t('Unable to open schedule. Check the server and access code.')
  if (status.textContent) status.textContent = t('This week could not be loaded. The previous view is unchanged.')
  render()
}

for (const code of ['fr', 'en'])
  document.querySelector('#' + code).addEventListener('click', () => localise(code))
localise(language)

// Every navigation takes a ticket. Only the latest ticket may change the page,
// so a slow response cannot overwrite a newer choice. A failed load leaves the
// previously displayed week untouched.
async function navigate(code, day) {
  if (editor.busy) return
  const mine = ++ticket
  status.textContent = ''
  let bundle = current?.bundle.week.code === code ? current.bundle : weeks.get(code)
  if (!bundle) {
    try {
      bundle = await loadWeek(secret, code)
      if (!index.editable) weeks.set(code, bundle)
    } catch {
      if (mine === ticket) status.textContent = t('This week could not be loaded. The previous view is unchanged.')
      return
    }
  }
  if (mine !== ticket) return
  editor.selected = null
  current = { bundle, day }
  if (index.editable) editor.dirty = bundle.dirty
  try {
    render()
  } catch {
    const failure = document.createElement('p')
    failure.textContent = t('The schedule could not be displayed.')
    main.replaceChildren(failure)
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  const mine = ++ticket
  const code = input.value.trim()
  input.value = ''
  message.textContent = ''
  let loaded
  try {
    loaded = await Promise.all([loadIndex(code), loadResources(code)])
  } catch {
    if (mine === ticket) message.textContent = t('Unable to open schedule. Check the server and access code.')
    return
  }
  if (mine !== ticket) return
  // A new access code starts a new session: nothing from the previous one is kept.
  secret = code
  index = loaded[0]
  if (index.editable) window.addEventListener('beforeunload', warnBeforeLeaving)
  resources = orderResources(loaded[1])
  current = null
  weeks.clear()
  await navigate(index.weeks[0].code, 0)
})
