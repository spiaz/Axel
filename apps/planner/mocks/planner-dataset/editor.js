import { TYPE_LABELS, parseClock, draftWeek, plusDays, isoWeek } from './contract.js'
import { translate } from './i18n.js'
import { participantLabel, participantsSummary, resultCount, searchRoster } from './consultation.js'

// Results shown at once in the roster picker; the status line asks to refine beyond this.
const RESULT_LIMIT = 40

// Display names of the skaters in the week payload; identifiers stay the keys.
const skaterNames = bundle => new Map((bundle.skaters ?? []).map(s => [s.id, s.name]))

export const time = n => [Math.floor(n / 60), n % 60].map(v => String(v).padStart(2, '0')).join(':')

export function interval(start, end, allowUnknown) {
  if (!start && !end && allowUnknown) return null
  const a = parseClock(start).minutes
  const b = parseClock(end, true).minutes
  if (!(a < b)) throw new Error('Invalid interval')
  return { start: a, end: b }
}

function node(tag, text = '') {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}

export function openForm(dialog, state, action, item) {
  const { index, bundle, resources, language, day, editor } = state
  const t = key => translate(language, key)
  const form = node('form')
  form.className = 'activity-form'
  form.autocomplete = 'off'
  const fields = {}
  function field(key, title, input) {
    const label = node('label', t(title))
    input.name = key
    fields[key] = input
    label.append(input)
    form.append(label)
  }
  function select(key, title, pairs, value) {
    const input = node('select')
    for (const [id, name] of pairs) {
      const option = node('option', name)
      option.value = String(id)
      input.append(option)
    }
    input.value = String(value)
    input.required = true
    field(key, title, input)
    return input
  }
  function multiple(key, title, list) {
    const assigned = item?.[key].ids ?? []
    const refs = new Map(list.map(r => [r.id, r.name]))
    for (const id of assigned) if (!refs.has(id)) refs.set(id, t('Unresolved') + ' · ' + id)
    const box = node('fieldset')
    box.append(node('legend', t(title)))
    const inputs = []
    for (const id of new Set([...assigned, ...refs.keys()])) {
      const name = refs.get(id)
      const label = node('label')
      const input = node('input')
      input.type = 'checkbox'
      input.value = id
      input.checked = assigned.includes(id)
      label.append(input, node('span', name))
      box.append(label)
      inputs.push(input)
    }
    form.append(box)
    return () => inputs.filter(input => input.checked).map(input => input.value)
  }

  form.append(node('h2', t({ create: 'New activity', update: 'Edit', duplicate: 'Duplicate' }[action])))
  const week = select('week', 'Week', index.weeks.map(w => [w.code, w.code + ' · ' + w.dateStart]),
    item?.week ?? bundle.week.code)
  const days = select('day', 'Day', Array.from({ length: 7 }, (_, i) => [i, '']), item?.day ?? day)
  function dates() {
    const monday = index.weeks.find(w => w.code === week.value)
    const date = new Date(monday.dateStart + 'T00:00:00Z')
    for (const option of days.options) {
      option.textContent = date.toLocaleDateString(language === 'fr' ? 'fr-CH' : 'en-GB',
        { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
      date.setUTCDate(date.getUTCDate() + 1)
    }
  }
  dates()
  week.addEventListener('change', dates)
  const allowUnknown = action === 'update' && !item.span
  for (const key of ['start', 'end']) {
    const input = node('input')
    input.placeholder = 'HH:MM'
    input.maxLength = 5
    input.required = !allowUnknown
    input.value = item?.span ? time(item.span[key]) : ''
    field(key, key === 'start' ? 'Start' : 'End', input)
  }
  if (item?.timeSource === 'block') form.append(node('p', t('Inherited window. Changing times sets individual times.')))
  if (allowUnknown) form.append(node('p', t('Leave both times blank to keep the unknown interval.')))
  select('resource', 'Resources', resources.map(r => [r.id, r.name]), item?.resource ?? '')
  const types = Object.entries(TYPE_LABELS).map(([id, name]) => [id, t(name)])
  if (item && !Object.hasOwn(TYPE_LABELS, item.type)) types.push([item.type, item.type])
  const typeInput = select('type', 'Type', types, item?.type ?? '')
  const coaches = multiple('coaches', 'Coaches', bundle.coaches)
  const groups = multiple('groups', 'Groups', bundle.groups)
  const participants = participantPicker(bundle.skaters ?? [], item)
  const syncParticipants = () => participants.box.hidden = typeInput.value !== 'cp'
  syncParticipants()
  typeInput.addEventListener('change', syncParticipants)
  if (action === 'duplicate' && item.participants.items.length)
    form.append(node('p', t('Participant references will be copied as unconfirmed.')))
  const comment = node('textarea')
  comment.value = item?.comment ?? ''
  comment.maxLength = 2000
  field('comment', 'Planning comment', comment)

  // Duplicates keep their copied references as unconfirmed, so only create and update send participants.
  finish(dialog, state, form, () => {
    const span = interval(fields.start.value, fields.end.value, allowUnknown)
    const values = {
      week: week.value, day: Number(days.value), resource: fields.resource.value,
      type: fields.type.value, span, coaches: coaches(), groups: groups(), comment: comment.value
    }
    if (action !== 'duplicate' && typeInput.value === 'cp') values.participants = participants.read()
    return { action, id: item?.id, fields: values }
  }, week)

  // Roster picker. The search is dynamic and accent-insensitive; the selection lives
  // in memory, so it survives every change of search. Only identifiers are submitted.
  // Homonyms are told apart by their identifiers.
  function participantPicker(roster, current) {
    const items = current?.participants.items ?? []
    const names = new Map(roster.map(s => [s.id, s.name]))
    const selected = new Map()
    for (const p of items) {
      if (p.skaterId === null || selected.has(p.skaterId)) continue
      selected.set(p.skaterId, names.get(p.skaterId) ?? t('Unknown skater'))
    }
    const counts = new Map()
    for (const s of roster) counts.set(s.name, (counts.get(s.name) ?? 0) + 1)
    const withId = (name, id) => counts.get(name) > 1 ? name + ' · ' + id : name

    // Full panel width; only the result list scrolls, so the search field stays in view.
    const box = node('fieldset')
    box.className = 'wide roster'
    box.append(node('legend', t('Participants')))
    const search = node('input')
    search.type = 'search'
    search.value = ''
    search.autocomplete = 'off'
    search.placeholder = t('Search a skater')
    search.setAttribute('aria-label', t('Search a skater'))
    const status = node('p')
    status.setAttribute('role', 'status')
    // Two named groups: what is selected (with its count) and what the search found.
    // Selection is also said in words, so it never relies on the green colour alone.
    const chosenTitle = node('p')
    chosenTitle.className = 'roster-title'
    const chosen = node('div')
    chosen.className = 'roster-chosen'
    const resultsTitle = node('p')
    resultsTitle.className = 'roster-title'
    resultsTitle.textContent = t('Search results')
    const results = node('div')
    results.className = 'roster-results'
    box.append(search, status, chosenTitle, chosen, resultsTitle, results)
    if (items.some(p => p.skaterId === null)) box.append(node('p', t('Unidentified entries of this activity are replaced by the selection.')))

    const toggle = (id, name) => selected.has(id) ? selected.delete(id) : selected.set(id, name)
    function draw() {
      const query = search.value
      const matches = searchRoster(roster, query)
      chosenTitle.textContent = t('Selected participants') + ' (' + selected.size + ')'
      chosen.replaceChildren(...[...selected].map(([id, name]) => {
        const remove = node('button', withId(name, id) + ' ×')
        remove.type = 'button'
        remove.setAttribute('aria-label', t('Remove') + ' ' + withId(name, id))
        remove.addEventListener('click', () => { selected.delete(id); draw() })
        return remove
      }))
      results.replaceChildren(...matches.slice(0, RESULT_LIMIT).map(entry => {
        const picked = selected.has(entry.id)
        const option = node('button', withId(entry.name, entry.id) + (picked ? ' · ' + t('Selected') : ''))
        option.type = 'button'
        option.setAttribute('aria-pressed', String(picked))
        option.addEventListener('click', () => { toggle(entry.id, entry.name); draw() })
        return option
      }))
      status.textContent = !query.trim() ? t('Type a name to find a skater.')
        : resultCount(matches.length, t) + (matches.length > RESULT_LIMIT ? ' · ' + t('Refine the search') : '')
    }
    search.addEventListener('input', draw)
    // Enter adds the first result without submitting the form.
    search.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      const first = searchRoster(roster, search.value)[0]
      if (first && !selected.has(first.id)) selected.set(first.id, first.name)
      draw()
    })
    draw()
    form.append(box)
    return { box, read: () => [...selected.keys()] }
  }
}

function finish(dialog, state, form, command, focus, submitLabel = 'Apply') {
  const { editor } = state
  const t = key => translate(state.language, key)
  const error = node('p')
  error.setAttribute('role', 'alert')
  const apply = node('button', t(submitLabel))
  apply.className = 'primary'
  apply.type = 'submit'
  const close = node('button', t('Close'))
  close.type = 'button'
  const discard = () => !editor.draft || window.confirm(t('Discard form changes?'))
  function cancel(event) {
    if (editor.busy || !discard()) event.preventDefault()
  }
  dialog.addEventListener('cancel', cancel)
  dialog.addEventListener('close', () => {
    editor.draft = false
    dialog.removeEventListener('cancel', cancel)
  }, { once: true })
  close.addEventListener('click', () => { if (discard()) dialog.close() })
  form.addEventListener('input', () => { editor.draft = true })
  form.addEventListener('submit', async event => {
    event.preventDefault()
    let change
    try { change = command() }
    catch { error.textContent = t('Enter valid times with the end after the start.'); return }
    if (change === null) return
    if (!change) { error.textContent = t('Select at least two activities.'); return }
    if (editor.busy) return
    apply.disabled = close.disabled = true
    if (await editor.submit(change)) {
      editor.draft = false
      dialog.close()
    } else {
      error.textContent = t('Change refused. Check the fields and references.')
      apply.disabled = close.disabled = false
    }
  })
  form.append(error, apply, close)
  dialog.replaceChildren(form)
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
  focus?.focus()
}

export function operationForm(dialog, state, item, action) {
  const { bundle, resources, language } = state
  const t = key => translate(language, key)
  const form = node('form')
  form.className = 'activity-form'
  form.autocomplete = 'off'
  const merging = action === 'merge'
  form.append(node('h2', t(merging ? 'Merge' : 'Split')))
  const names = (list, ids) => ids.map(id => list.find(x => x.id === id)?.name ?? id).join(', ')
  form.append(node('p', [item.week, t(item.label), names(resources, [item.resource]),
    item.block.alternate && t('Alternative')].filter(Boolean).join(' · ')))
  function field(title, input) {
    const label = node('label', t(title))
    label.append(input)
    form.append(label)
    return input
  }
  function times() {
    const inputs = ['start', 'end'].map(key => {
      const input = field(key === 'start' ? 'Start' : 'End', node('input'))
      input.required = true
      input.placeholder = 'HH:MM'
      input.value = item.span ? time(item.span[key]) : ''
      return input
    })
    return () => interval(inputs[0].value, inputs[1].value)
  }
  function option(select, text, value) {
    const el = node('option', text)
    el.value = value
    select.append(el)
    return el
  }
  function check(box, text, checked) {
    const label = node('label')
    const input = node('input')
    input.type = 'checkbox'
    input.checked = checked
    label.append(input, node('span', text))
    box.append(label)
    return input
  }
  if (merging) {
    const candidates = bundle.activities.filter(a => !a.cancelled && a.day === item.day &&
      a.resource === item.resource && a.type === item.type)
    const box = node('fieldset')
    box.className = 'wide'
    box.append(node('legend', t('Activities to merge')))
    form.append(box)
    const retained = field('Keep', node('select'))
    const picks = candidates.map((a, i) => {
      const text = [String(i + 1), a.span ? time(a.span.start) + '–' + time(a.span.end) : t('Time unknown'),
        a.block.alternate && t('Alternative'), names(bundle.coaches, a.coaches.ids),
        names(bundle.groups, a.groups.ids), participantsSummary(a.participants, skaterNames(bundle), t),
        a.comment].filter(Boolean).join(' · ')
      const input = check(box, text, a.id === item.id)
      input.disabled = a.id === item.id
      const choice = option(retained, text, a.id)
      choice.disabled = !input.checked
      input.addEventListener('change', () => {
        if (!input.checked && retained.value === a.id) retained.value = item.id
        choice.disabled = !input.checked
      })
      return { input, id: a.id }
    })
    retained.value = item.id
    form.append(node('p', t('Only the retained activity stays active. Choose the resulting times.')))
    const span = times()
    finish(dialog, state, form, () => {
      const ids = picks.filter(p => p.input.checked).map(p => p.id)
      return ids.length >= 2 && { action, id: retained.value, fields: { ids, span: span() } }
    })
    return
  }

  function assignments(key, title) {
    const box = node('fieldset')
    box.append(node('legend', t(title)))
    const refs = new Map(bundle[key].map(ref => [ref.id, ref.name]))
    const choices = [...new Set([...item[key].ids, ...refs.keys()])].map(id => ({
      id, input: check(box, refs.get(id) ?? t('Unresolved') + ' · ' + id, false)
    }))
    form.append(box)
    return () => choices.filter(c => c.input.checked).map(c => c.id)
  }
  form.append(node('p', t('Choose assignments for each part. Unchecked means unassigned.')))
  form.append(node('p', [names(bundle.coaches, item.coaches.ids), names(bundle.groups, item.groups.ids)].join(' · ')))
  const parts = [1, 2].map(i => {
    form.append(node('h3', t('Activity') + ' ' + i))
    const span = times()
    const resource = field('Resources', node('select'))
    for (const r of resources) option(resource, r.name, r.id)
    resource.value = item.resource
    const coaches = assignments('coaches', 'Coaches')
    const groups = assignments('groups', 'Groups')
    return () => ({ span: span(), resource: resource.value, coaches: coaches(), groups: groups(), participants: [] })
  })
  const people = item.participants.items.map((p, i) => {
    const select = field(t('Participants') + ' ' + (i + 1) + ' · ' + participantLabel(p, skaterNames(bundle), t), node('select'))
    select.required = true
    option(select, '—', '')
    for (const k of [0, 1]) option(select, t('Activity') + ' ' + (k + 1), String(k))
    return select
  })
  finish(dialog, state, form, () => {
    const values = parts.map(read => read())
    people.forEach((select, i) => values[select.value].participants.push(i))
    const dropped = ['coaches', 'groups'].some(key =>
      item[key].ids.some(id => !values.some(part => part[key].includes(id))))
    if (dropped && !window.confirm(t('Remove assignments omitted from both parts?'))) return null
    return { action, id: item.id, fields: { parts: values } }
  })
}

export function weekForm(dialog, state, template = false) {
  const { weeks, templates = [] } = state.index
  const t = key => translate(state.language, key)
  const form = node('form')
  form.className = 'activity-form week-form'
  form.autocomplete = 'off'
  function field(title, tag = 'input') {
    const label = node('label', t(title))
    label.className = 'wide'
    const input = node(tag)
    input.required = true
    label.append(input)
    form.append(label)
    return input
  }
  function option(select, value, text) {
    const el = node('option', text)
    el.value = value
    select.append(el)
    return el
  }
  form.append(node('h2', t(template ? 'Save as template' : 'New week')))
  const current = state.bundle.week
  const key = field(template ? 'Template name' : 'Seasonal week')
  key.maxLength = 100
  const feedback = node('p')
  feedback.setAttribute('role', 'alert')
  const include = node('label')
  include.className = 'wide include-cp'
  const cp = node('input')
  cp.type = 'checkbox'
  include.append(cp, node('span', t('Include private lesson slots')))
  let command
  if (template) {
    form.append(node('p', current.code + ' · ' + current.dateStart))
    command = () => {
      const name = key.value.trim()
      if (!name || templates.some(entry => entry.name.toLowerCase() === name.toLowerCase())) {
        feedback.textContent = t('Enter a unique template name.')
        return null
      }
      return { action: 'createTemplate', fields: { name, week: current.code, includeCP: cp.checked } }
    }
  } else {
    const latest = weeks.reduce((a, b) => a.dateStart > b.dateStart ? a : b)
    const monday = field('Monday')
    monday.type = 'date'
    monday.value = plusDays(latest.dateStart, 7)
    const dates = node('p')
    form.append(dates)
    function preview() {
      const date = monday.value
      dates.textContent = date && new Date(date + 'T00:00:00Z').getUTCDay() === 1
        ? date + ' – ' + plusDays(date, 6) + ' · ' + t('ISO week') + ' ' + isoWeek(date)
        : t('Monday required')
      feedback.textContent = ''
    }
    preview()
    monday.addEventListener('input', preview)
    const mode = field('Initialisation', 'select')
    option(mode, 'blank', t('Blank week'))
    option(mode, 'week', t('From a week'))
    option(mode, 'template', t('From a template')).disabled = !templates.length
    mode.value = 'blank'
    const source = field('Copy from', 'select')
    function refresh() {
      source.replaceChildren()
      source.disabled = include.hidden = source.parentElement.hidden = mode.value === 'blank'
      cp.checked = false
      if (mode.value === 'week') {
        for (const w of weeks) option(source, w.code, w.code + ' · ' + w.dateStart)
        source.value = current.code
      } else if (mode.value === 'template') {
        for (const entry of templates) option(source, entry.id, entry.name)
      }
    }
    mode.addEventListener('change', refresh)
    refresh()
    command = () => {
      const code = key.value.trim()
      try { draftWeek(code, monday.value, weeks) }
      catch (error) { feedback.textContent = t(error.message); return null }
      return { action: 'createWeek', fields: { code, dateStart: monday.value, mode: mode.value,
        source: source.value, includeCP: cp.checked } }
    }
  }
  form.append(include, node('p', t('Only active, non-alternative slots are copied. Individual participants are never copied.')),
    feedback)
  finish(dialog, state, form, command, key, template ? 'Create template' : 'Create draft')
}
