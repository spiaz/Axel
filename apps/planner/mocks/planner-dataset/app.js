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
const logout = document.querySelector('#logout')
// Optional same-origin sign-out path, set by the server only when the deployment configures one.
const signOutMeta = document.querySelector('meta[name="planner-sign-out"]')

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

// The code is kept for this tab only, and only after a protected API accepted it.
// Without sessionStorage (private mode, policy) it stays in memory for the page's lifetime.
const STORAGE_KEY = 'planner-preview-code'
const storage = () => { try { return globalThis.sessionStorage ?? null } catch { return null } }
const remember = code => { try { storage()?.setItem(STORAGE_KEY, code) } catch { /* memory only */ } }
const forget = () => { try { storage()?.removeItem(STORAGE_KEY) } catch { /* nothing stored */ } }
const recalled = () => { try { return storage()?.getItem(STORAGE_KEY) ?? null } catch { return null } }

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
    } catch (error) {
      if (error.status === 401) {
        expire(t('Session ended. Enter the access code again.'))
        return false
      }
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
  if (logout) logout.textContent = t('Sign out')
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
    } catch (error) {
      if (error.status === 401) return expire(t('Session ended. Enter the access code again.'))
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

// Returns 'ok', 'stale' (a newer action started meanwhile) or 'refused'.
// A new access code starts a new session: nothing from the previous one is kept.
async function start(code) {
  const mine = ++ticket
  let loaded
  try {
    loaded = await Promise.all([loadIndex(code), loadResources(code)])
  } catch (error) {
    if (error.status === 401) forget()
    return mine === ticket ? 'refused' : 'stale'
  }
  if (mine !== ticket) return 'stale'
  secret = code
  index = loaded[0]
  if (index.editable) window.addEventListener('beforeunload', warnBeforeLeaving)
  resources = orderResources(loaded[1])
  current = null
  weeks.clear()
  remember(code)
  if (logout) logout.hidden = false
  await navigate(index.weeks[0].code, 0)
  return 'ok'
}

// The server no longer accepts the code: forget it and show the form again.
function expire(reason) {
  forget()
  if (index?.editable) window.removeEventListener('beforeunload', warnBeforeLeaving)
  ++ticket
  secret = null
  index = null
  current = null
  weeks.clear()
  editor.dirty = false
  editor.draft = false
  main.replaceChildren(form)
  dialog.close()
  status.textContent = ''
  message.textContent = reason
  if (logout) logout.hidden = true
}

// Ends the session in this tab. Unsaved edits are neither saved nor discarded: they stay in
// server memory until the server stops. Without a configured destination the form is shown again.
function signOut() {
  const unsaved = current && (editor.dirty || editor.draft || editor.busy)
  if (unsaved && !globalThis.confirm?.(t('Unsaved changes are not saved. They remain in server memory until it stops. Sign out anyway?'))) return
  const destination = signOutMeta?.getAttribute('content') ?? ''
  expire(t('Signed out.'))
  if (destination) globalThis.location.assign(destination)
}

logout?.addEventListener('click', signOut)

form.addEventListener('submit', async event => {
  event.preventDefault()
  const code = input.value.trim()
  input.value = ''
  message.textContent = ''
  if (await start(code) === 'refused') message.textContent = t('Unable to open schedule. Check the server and access code.')
})

// A reload in the same tab reuses the code the server accepted. A transient failure keeps it.
const remembered = recalled()
if (remembered) start(remembered).then(result => {
  if (result === 'refused') message.textContent = t('Unable to open schedule. Check the server and access code.')
})
