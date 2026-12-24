import { gestures } from './gestures.js'
import { openForm, operationForm, weekForm } from './editor.js'
import { translate } from './i18n.js'
import { choices, cpAssociations, cpHeading, cpParticipantsText, filterItems, lanesFor, participantLabel, participantsSummary, preferences, resourceStyles } from './consultation.js'
import { attachTooltip, hideTooltip } from './tooltip.js'
import { project, tracks } from './adapter.js'
import { coachSheets, individualSheets, PRINT_DEFAULTS, printCoachSheets, printSheet, printSettings, sheetModel } from './print.js'
import { weeklyInsights } from './insights.js'
import { printMenu } from './print-menu.js'

// The preview has a single active language, set on each full render.
let language = 'fr'
const t = key => translate(language, key)
const count = n => n + ' ' + t(n === 1 ? 'activity' : 'activities')

function element(tag, text = '', css = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = css
  return node
}

function button(label, action, css) {
  const node = element('button', label, css)
  node.addEventListener('click', action)
  return node
}

const names = list => new Map(list.map(entry => [entry.id, entry.name]))

// Calendar date of a day index. Day 0 is the Monday given by dateStart.
function dayLabel(week, day) {
  const value = new Date(week.dateStart + 'T00:00:00Z')
  value.setUTCDate(value.getUTCDate() + day)
  return value.toLocaleDateString(language === 'fr' ? 'fr-CH' : 'en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'
  })
}

const clock = minutes => [Math.floor(minutes / 60), minutes % 60]
  .map(n => String(n).padStart(2, '0')).join(':')

function range(span) {
  return clock(span.start) + '–' + clock(span.end)
}

function timing(item) {
  if (!item.span) return t('Time unknown')
  const label = item.timeSource === 'block' ? t('Block window') : t('Activity')
  return label + ' · ' + range(item.span)
}

// Explicit source states are shown as they are; none is turned into an assumption.
function stateText(entry, names) {
  switch (entry.state) {
    case 'absent': return t('Not provided')
    case 'unknown': return t('Unknown')
    case 'none': return t('None assigned')
    case 'invalid': return t('Invalid in source')
    default: return entry.ids.map(id => names.get(id) ?? t('Unresolved')).join(', ')
  }
}

function participantText(entry, skaters) {
  switch (entry.state) {
    case 'absent': return t('Not provided')
    case 'unknown': return t('Unknown')
    case 'none': return t('None recorded')
    // Detail panels keep the source status next to each name; tiles show only "?".
    case 'listed': return entry.items.map(p => participantLabel(p, skaters, t) +
      (p.skaterId === null && p.status === 'free' ? '' : ' · ' + t(p.status))).join(', ')
    default: return t('Invalid in source')
  }
}

function assignment(label, entry, refs) {
  const field = element('div')
  field.append(element('small', label), element('b', stateText(entry, refs)))
  return field
}

function technicalDetails(item, skaters) {
  const info = element('details')
  info.append(element('summary', t('Technical details')))
  if (item.block.id) info.append(
    element('p', t('Block') + ' ' + item.block.id + (item.block.alternate ? ' · ' + t('Alternative') : '')))
  if (item.block.size > 1) info.append(element('p', item.block.size + ' ' + t('activities share this block.')))
  if (item.granularity) info.append(element('p', t('Assignment') + ': ' + t(item.granularity)))
  if (item.subtype) info.append(element('p', t('Subtype') + ': ' + t(item.subtype)))
  info.append(element('p', t('Type') + ': ' + t(item.label)), element('p', t('Source status') + ': ' + (t(item.sourceStatus ?? 'Not provided'))))
  if (item.participants.state !== 'listed')
    info.append(element('p', t('Participants') + ': ' + participantText(item.participants, skaters)))
  const notes = item.uncertainties.map(u => t(u.kind) + ': ' + t(u.code))
  info.append(element('p', t('Uncertainties') + ': ' + (notes.join(' · ') || t('None recorded'))))
  return info
}

function details(dialog, state, members) {
  const { bundle, editor, options } = state
  const first = members[0]
  const coaches = names(bundle.coaches)
  const groups = names(bundle.groups)
  const skaters = names(bundle.skaters ?? [])
  const mixed = members.some(item => item.timeSource !== first.timeSource)
  const header = element('div', '', 'detail-header')
  const title = element('div', '', 'row')
  title.append(element('h2', names(state.resources ?? bundle.resources).get(first.resource) ?? t('Unknown resource')),
    element('b', count(members.length), 'tag active'),
    button(t('Close'), () => dialog.close(), 'primary push'))
  header.append(title, element('p', dayLabel(bundle.week, first.day) + ' · ' +
    (mixed ? range(first.span) : timing(first))))
  if (first.block.alternate) header.append(element('b', t('Alternative'), 'tag orange'))
  if (mixed || first.timeSource === 'block') {
    header.append(element('small', mixed ? t('Block windows do not confirm individual durations.')
      : t('Individual duration is not confirmed.')))
  }
  if (state.slots?.length > 1) {
    const position = state.slots.indexOf(members)
    const pager = element('nav', '', 'slot-pager')
    function step(delta, label) {
      const next = state.slots[position + delta]
      const control = button(t(label), () => details(dialog, state, next))
      control.disabled = !next
      return control
    }
    pager.append(step(-1, 'Previous slot'),
      element('small', (position + 1) + ' / ' + state.slots.length),
      step(1, 'Next slot'))
    header.append(pager)
  }
  if (members.length > 1 && members.some(a => a.type === 'cp')) {
    const pairs = element('div', '', 'lesson-pairs')
    pairs.append(element('b', t('Coaches')), element('b', t('Participants')))
    for (const item of members) {
      if (item.type !== 'cp') continue
      pairs.append(element('span', stateText(item.coaches, coaches)),
        element('span', cpParticipantsText(item, skaters, t)))
    }
    header.append(element('h3', t('Private lessons')), pairs)
  }
  dialog.replaceChildren(header)
  for (const item of members) {
    const row = element('section', '', 'activity-detail')
    const type = item.type === 'cp' ? 'CP' : item.type === 'autonomy' ? 'AUT' : t(item.label)
    const fields = element('div', '', 'assignments')
    fields.append(element('b', type, 'tag active'),
      assignment(t('Coaches'), item.coaches, coaches), assignment(t('Groups'), item.groups, groups))
    if (editor && members.length > 1) row.append(element('b', '#' + (members.indexOf(item) + 1) +
      (editor.selected === item.id ? ' · ' + t('Selected') : '')))
    row.append(fields)
    if (mixed) row.append(element('small', item.timeSource === 'block' ? t('Block window') : t('Activity times')))
    if (item.participants.state === 'listed')
      row.append(element('p', t('Participants') + ': ' + participantText(item.participants, skaters)))
    const warnings = item.uncertainties.filter(u => u.code !== 'alternate-column')
    if (warnings.length)
      row.append(element('p', warnings.map(u => t(u.code).replaceAll('-', ' ')).join(' · '), 'detail-warning'))
    if (item.comment) row.append(element('p', item.comment, 'planning-comment'))
    const info = technicalDetails(item, skaters)
    if (item.copiedFrom) {
      const { week, templateName } = item.copiedFrom
      info.append(element('p', [t('Copied from'), week, templateName].filter(Boolean).join(' · ')))
    }
    if (item.sourceWindow) {
      const source = item.sourceWindow
      const week = state.index.weeks.find(w => w.code === source.week)
      info.append(element('p', [t('Original window'), source.week, dayLabel(week, source.day),
        timing(source)].join(' · ')))
    }
    row.append(info)
    if (item.change || item.cancelled)
      row.append(element('b', t(item.cancelled ? 'Cancelled' : item.change), 'tag orange'))
    if (editor && options.view !== 'groups') {
      const actions = element('div', '', 'row edit-actions')
      if (!item.cancelled) {
        if (options.period === 'day' && members.length > 1) {
          actions.append(button(t('Select for dragging'), () => {
            editor.selected = item.id
            dialog.close()
            state.redraw()
          }))
        }
        actions.append(button(t('Edit'), () => openForm(dialog, state, 'update', item)),
          button(t('Duplicate'), () => openForm(dialog, state, 'duplicate', item)))
        if (options.period === 'day') {
          actions.append(button(t('Split'), () => operationForm(dialog, state, item, 'split')))
          if (bundle.activities.some(a => !a.cancelled && a.id !== item.id && a.type === item.type &&
            a.day === item.day && a.resource === item.resource))
            actions.append(button(t('Merge'), () => operationForm(dialog, state, item, 'merge')))
        }
      }
      actions.append(button(t(item.cancelled ? 'Restore' : 'Cancel activity'), async () => {
        if (!item.cancelled && !window.confirm(t('Cancel this activity?'))) return
        if (await editor.submit({ action: item.cancelled ? 'restore' : 'cancel', id: item.id })) dialog.close()
        else row.append(element('p', t(editor.message), 'detail-warning'))
      }))
      row.append(actions)
    }
    dialog.append(row)
  }
  if (!dialog.open) dialog.showModal()
  else {
    title.tabIndex = -1
    title.focus()
  }
  dialog.scrollTop = 0
}

// Group only the visible timed projections. Each alternative block stays separate.
export function visualTiles(items) {
  const tiles = new Map()
  for (const item of items) {
    const { week, day, resource, span, block } = item
    if (!span) continue
    const key = JSON.stringify([week, day, resource, span.start, span.end, block.alternate ? block.id : null])
    if (!tiles.has(key)) tiles.set(key, { week, day, resource, span, members: [] })
    tiles.get(key).members.push(item)
  }
  return [...tiles.values()]
}

function aggregateContent(tile, members, groups, coaches, skaters, short, detailed) {
  const { span, block } = members[0]
  const unique = values => [...new Set(values)].join(', ')
  const assigned = (key, refs) => {
    const ids = new Set(members.flatMap(a => a[key].ids))
    return [...ids].map(id => refs.get(id) ?? t('Unresolved')).join(', ')
  }
  // Each member keeps its own participant, coach and time in the tooltip, so no
  // participant is associated with another activity's coach.
  const perActivity = members.filter(a => a.type === 'cp').map(a => [
    cpHeading(a, skaters, t), a.span ? range(a.span) : t('Time unknown'), stateText(a.coaches, coaches)].join(' · '))
  const groupNames = assigned('groups', groups)
  const coachNames = assigned('coaches', coaches)
  const types = unique(members.filter(a => a.type !== 'group_or_off_ice' || !a.groups.ids.length)
    .map(a => a.type === 'cp' ? 'CP' : a.type === 'autonomy' ? 'AUT' : t(a.label)))
  const inherited = members.filter(a => a.timeSource === 'block').length
  const marker = inherited === members.length ? '≈' : inherited ? t('Mixed') : ''
  const warnings = unique(members.flatMap(a => a.uncertainties.map(u => t(u.code))))
  const badge = (warnings ? '? ' : '') + '×' + members.length
  const privateOnly = members.every(a => a.type === 'cp')
  const summary = privateOnly ? t('Private lessons') : [types, groupNames].filter(Boolean).join(' · ')
  const description = [members.length + ' ' + t('activities'), block.alternate && t('Alternative'), range(span),
    inherited && t('Block window') + ' · ' + t('Individual duration is not confirmed.'),
    inherited < members.length && t('Activity times'), types, groupNames && t('Groups') + ': ' + groupNames,
    coachNames && t('Coaches') + ': ' + coachNames, perActivity.join(' ; '), warnings].filter(Boolean).join(' · ')
  if (short) {
    tile.className += ' short'
    tile.append(element('b', badge), element('span', marker || (span.end - span.start) + '′'), element('span', types))
  } else {
    tile.className += ' aggregate'
    tile.append(element('span', (marker ? marker + ' ' : '') + range(span)),
      element('b', badge), element('b', summary),
      element('span', privateOnly ? t('View assignments') + ' ›' : t('Coaches') + ': ' + (coachNames || '—')))
    // Detailed mode only, two lines at most to keep the row height; the tooltip lists all.
    if (detailed) {
      const lines = cpAssociations(members, a => stateText(a.coaches, coaches), skaters, t)
      for (const line of lines.slice(0, 2)) tile.append(element('span', line, 'assoc'))
      if (lines.length > 2) tile.append(element('span', '+' + (lines.length - 2)))
      // Three base rows (time, badge and summary, coaches) plus the association rows
      // actually shown. The tile grows to its content; compact and short tiles are unchanged.
      const rows = 3 + Math.min(lines.length, 2) + (lines.length > 2 ? 1 : 0)
      tile.style.height = Math.max(68, 10 + 18 * rows) + 'px'
    }
  }
  return description
}

// Tooltip rows of a tile or an untimed entry: each piece of information on its own line.
// Private-lesson participants appear as labels; each coach and participant pair is kept
// as it is recorded, and nothing is shown for an empty field.
function tileRows(members, lists) {
  const first = members[0]
  const rows = []
  const add = (label, text) => { if (text) rows.push([label, text]) }
  const idsOf = key => [...new Set(members.flatMap(a => a[key].ids))]
  const namesOf = (key, refs) => idsOf(key).map(id => refs.get(id) ?? t('Unresolved')).join(', ')
  const inherited = members.filter(a => a.timeSource === 'block').length
  add(t('Resource'), lists.resources.get(first.resource))
  add(t('Time'), first.span ? range(first.span) : t('Time unknown'))
  if (inherited) add(t('Block window'), inherited === members.length
    ? t('Individual duration is not confirmed.') : t('Activity times'))
  else add(t('Time source'), t('Activity times'))
  add(t('Type'), [...new Set(members.map(a => a.type === 'cp' ? 'CP' : a.type === 'autonomy' ? 'AUT' : t(a.label)))].join(', '))
  add(t('Activities'), members.length > 1 ? String(members.length) : '')
  if (first.block.alternate) add(t('Alternative'), t('Alternative, not confirmed'))
  add(t('Groups'), namesOf('groups', lists.groups))
  add(t('Coaches'), namesOf('coaches', lists.coaches))
  const privateLessons = members.filter(a => a.type === 'cp')
  if (members.length === 1 && privateLessons.length) {
    add(t('Participants'), cpParticipantsText(first, lists.skaters, t))
  } else for (const lesson of privateLessons) {
    // One line per private lesson: its own coach, then its own participants.
    const coaches = stateText(lesson.coaches, lists.coaches)
    add(t('Participants'), [coaches, cpParticipantsText(lesson, lists.skaters, t)].filter(Boolean).join(' : '))
  }
  for (const lesson of privateLessons) add(t('Planning comment'), lesson.comment)
  const uncertain = [...new Set(members.flatMap(a => a.uncertainties.map(u => t(u.code))))]
  add(t('Uncertainties'), uncertain.join(', '))
  add(t('Change'), [...new Set(members.map(a => a.change).filter(Boolean).map(change => t(change)))].join(', '))
  return rows
}

// Assignment line of a single tile. A group is not relevant to a private lesson when
// none is recorded, so it is left out there; identical texts are shown once. The detail
// panel keeps every state, and real uncertainty is never hidden.
export function assignmentText(item, groupNames, coachNames) {
  const groupRelevant = !(item.type === 'cp' && ['none', 'absent'].includes(item.groups.state))
  return [...new Set([groupRelevant ? groupNames : null, coachNames].filter(Boolean))].join(' · ')
}

// Private lessons name their participants in the heading: "CP · Emma D.".
function kindText(item, skaters) {
  return item.type === 'cp' ? cpHeading(item, skaters, t) : t(item.label)
}

function singleContent(tile, item, groups, coaches, skaters, short) {
  const groupNames = stateText(item.groups, groups)
  const coachNames = stateText(item.coaches, coaches)
  const heading = (item.block.alternate ? t('Alternative') + ' · ' : '') +
    (item.block.size > 1 ? t('Shared') + ' ' + item.block.id + ' · ' : '') + kindText(item, skaters)
  const inherited = item.timeSource === 'block'
  const timeHint = timing(item) + (inherited ? ' · ' + t('Individual duration is not confirmed.') : '')
  const description = [heading, timeHint, groupNames, coachNames, ...item.uncertainties.map(u => t(u.code)),
    item.comment && t('Planning comment') + ': ' + item.comment].filter(Boolean).join(' · ')
  if (short) {
    tile.className += ' short'
    tile.textContent = inherited ? '≈' : (item.span.end - item.span.start) + '′'
  } else {
    tile.append(element('span', (inherited ? '≈ ' : '') + range(item.span)),
      element('b', (item.uncertainties.length ? '? ' : '') + heading),
      element('span', assignmentText(item, groupNames, coachNames)))
  }
  return description
}

const categories = { resources: 'Resources', coaches: 'Coaches', groups: 'Groups', types: 'Types' }

function insightsPanel(ctx, all) {
  const panel = element('details', '', 'insights')
  panel.append(element('summary', t('Weekly review')))
  panel.addEventListener('toggle', () => {
    if (panel.open && panel.children.length === 1) fillInsights(panel, ctx, all)
  })
  return panel
}

function fillInsights(panel, ctx, all) {
  const report = weeklyInsights(all)
  panel.append(
    element('p', t('Whole week, excluding alternatives and cancellations. Filters do not apply.')))
  const daily = element('div', '', 'review-days')
  report.daily.forEach((n, day) => daily.append(element('span', dayLabel(ctx.week, day) + ' · ' + n)))
  panel.append(daily)
  const table = element('table')
  const heading = element('tr')
  for (const key of ['Coaches', 'Individual times', 'Additional block time', 'Untimed activities'])
    heading.append(element('th', t(key)))
  table.append(heading)
  const duration = n => Math.floor(n / 60) + ' h ' + String(n % 60).padStart(2, '0')
  for (const row of report.workloads) {
    const tr = element('tr')
    tr.append(element('th', ctx.lists.coaches.get(row.id) ?? t('Unresolved')),
      element('td', duration(row.individual)), element('td', duration(row.estimated)),
      element('td', String(row.unknown)))
    table.append(tr)
  }
  if (report.workloads.length) panel.append(table)
  panel.append(element('p', t('Overlapping minutes count once. Block times are estimates. Shared supervision can be intentional.')))
  function section(label, entries) {
    const list = element('details')
    list.append(element('summary', t(label) + ' (' + entries.length + ')'))
    panel.append(list)
    return list
  }
  function slot(a) {
    return button([dayLabel(ctx.week, a.day), timing(a), ctx.lists.resources.get(a.resource), t(a.label)]
      .filter(Boolean).join(' · '), () => ctx.open([a]))
  }
  const conflicts = section('Possible overlaps', report.conflicts)
  for (const { kind, id, a, b } of report.conflicts) {
    const row = element('div', '', 'row')
    const refs = kind === 'coach' ? ctx.lists.coaches : ctx.lists.skaters
    row.append(element('b', t(kind === 'coach' ? 'Coach' : 'Skater') + ' · ' + (refs.get(id) ?? t('Unresolved'))),
      slot(a), slot(b))
    conflicts.append(row)
  }
  for (const [label, entries] of [['Lessons without a known coach', report.unassigned],
    ['Times to confirm', report.uncertain]]) {
    const list = section(label, entries)
    for (const item of entries) list.append(slot(item))
  }
}

function controls(options, lists, render) {
  const panel = element('section', '', 'panel controls')
  const bar = element('div', '', 'row')
  function switcher(values, selected, select) {
    const group = element('div', '', 'switcher')
    for (const [key, label] of Object.entries(values)) {
      const tab = button(t(label), () => { select(key); render() })
      tab.setAttribute('aria-pressed', String(key === selected))
      group.append(tab)
    }
    bar.append(group)
    return group
  }
  switcher({ resources: 'Resources', coaches: 'Coaches', groups: 'Groups' },
    options.view, key => { options.view = key })
  switcher({ day: 'Day', week: 'Week' }, options.period, key => { options.period = key })
  switcher({ compact: 'Compact', detailed: 'Detailed' }, options.density[options.period],
    key => { options.density[options.period] = key })
  if (options.period === 'day') {
    const zoom = switcher({ 2: '50%', 3: '75%', 4: '100%', 6: '150%' }, String(options.zoom),
      key => { options.zoom = Number(key) })
    zoom.setAttribute('aria-label', 'Zoom')
    zoom.setAttribute('title', 'Zoom')
  }
  function checkbox(label, checked, change) {
    const field = element('label')
    const input = element('input')
    input.type = 'checkbox'
    input.checked = checked
    input.addEventListener('change', () => {
      change(input.checked)
      render()
    })
    field.append(input, element('span', label))
    return field
  }
  if (options.view === 'resources')
    bar.append(checkbox(t('Hide empty resources'), options.hideEmpty, value => { options.hideEmpty = value }))
  panel.append(bar)
  const strip = element('div', '', 'row filter-bar')
  const fields = element('div', '', 'filter-fields')
  const toggle = button(t('Filters') + (options.filtersOpen ? ' ▴' : ' ▾'), () => {
    options.filtersOpen = !options.filtersOpen
    render()
  }, 'active')
  toggle.setAttribute('aria-expanded', String(options.filtersOpen))
  strip.append(toggle)
  for (const [key, title] of Object.entries(categories)) {
    const selected = options.filters[key]
    const field = element('fieldset')
    field.append(element('legend', t(title)))
    // Keep selected values from other weeks removable even when absent here.
    for (const id of new Set([...lists[key].keys(), ...selected])) {
      const value = lists[key].get(id) ?? options.selectedNames.get(key + ':' + id)
      const label = id === null ? t('No assignment') : key === 'types' ? t(value) : value ?? t('Unresolved')
      if (selected.has(id)) strip.append(button(t(title) + ' · ' + label + ' ×', () => {
        selected.delete(id)
        render()
      }, 'active'))
      if (options.filtersOpen) field.append(checkbox(label, selected.has(id), checked => {
        if (checked) {
          selected.add(id)
          options.selectedNames.set(key + ':' + id, value)
        } else selected.delete(id)
      }))
    }
    fields.append(field)
  }
  strip.append(button(t('Reset'), () => {
    for (const selected of Object.values(options.filters)) selected.clear()
    options.selectedNames.clear()
    options.hideEmpty = false
    render()
  }, 'push'))
  panel.append(strip)
  if (options.filtersOpen) panel.append(fields)
  return panel
}

function laneTitle(ctx, id) {
  if (id === null) return t('No assignment')
  return ctx.lists[ctx.options.view].get(id) ?? t('Unresolved')
}

function laneLabel(ctx, id) {
  const side = element('div', '', 'side')
  const color = ctx.options.view === 'resources' ? ctx.colors.get(id) : 'active'
  side.append(element('b', laneTitle(ctx, id), 'tag ' + color))
  return side
}

function activityButton(ctx, members, weekly = false, hints = []) {
  const first = members[0]
  const { options, colors, lists, open } = ctx
  const resource = lists.resources.get(first.resource)
  const css = (weekly ? 'entry ' : 'tile ') + colors.get(first.resource) +
    (first.block.alternate ? ' alternate' : '')
  // Register the actual visible groups in board order, including lane-specific subsets.
  ctx.slots.push(members)
  const tile = button('', () => open(members, ctx.slots), css)
  const short = !weekly && (first.span.end - first.span.start) * options.zoom < 100
  let description = members.length > 1
    ? aggregateContent(tile, members, lists.groups, lists.coaches, lists.skaters, short, !weekly && !short)
    : singleContent(tile, first, lists.groups, lists.coaches, lists.skaters, short)
  if (options.view !== 'resources') {
    description = resource + ' · ' + description
    if (!short) tile.append(element('span', resource, 'venue'))
  }
  if (members.some(a => a.uncertainties.length || a.participants.items.some(p => p.status === 'ambiguous'))) {
    tile.className += ' uncertain'
    if (short) tile.append(element('b', '?', 'flag'))
    description = '? · ' + description
  }
  for (const change of new Set(members.map(a => a.change).filter(Boolean))) {
    tile.className += ' changed'
    description = t(change) + ' · ' + description
    tile.append(element('b', change === 'Created' ? '+' : '✎', 'edit-mark'))
  }
  // The accessible name is the description; the visible help is the structured tooltip.
  tile.setAttribute('aria-label', [description, ...hints.map(([label, text]) => label + ' : ' + text)].join(' · '))
  attachTooltip(document, tile, { tone: ctx.colors.get(first.resource), rows: [...tileRows(members, lists), ...hints] })
  return tile
}

function untimed(ctx, item) {
  const label = [item.change && t(item.change), t('Time unknown'), item.block.alternate && t('Alternative'), kindText(item, ctx.lists.skaters),
    item.uncertainties.length && '?'].filter(Boolean).join(' · ')
  const members = [item]
  ctx.slots.push(members)
  const entry = button(label, () => ctx.open(members, ctx.slots), 'untimed')
  const assignments = [stateText(item.groups, ctx.lists.groups), stateText(item.coaches, ctx.lists.coaches)].join(' · ')
  entry.append(element('span', assignments))
  entry.setAttribute('aria-label', [label, ctx.lists.resources.get(item.resource), assignments].join(' · '))
  if (ctx.options.view !== 'resources') entry.append(element('span', ctx.lists.resources.get(item.resource)))
  attachTooltip(document, entry, { tone: ctx.colors.get(item.resource), rows: tileRows([item], ctx.lists) })
  return entry
}

function timeline(ctx) {
  const { items, options, lanes } = ctx
  const panel = element('section', '', 'panel scroll')
  const spans = items.filter(a => a.span).map(a => a.span)
  const start = spans.length ? Math.floor(Math.min(...spans.map(s => s.start)) / 30) * 30 : 0
  const end = spans.length ? Math.ceil(Math.max(...spans.map(s => s.end)) / 30) * 30 : 0
  const offset = minutes => (minutes - start) * options.zoom
  const marks = []
  const board = element('div', '', 'timeline ' + options.density.day)
  board.style.minWidth = 'calc(var(--sidebar) + ' + (offset(end) + 60) + 'px)'
  const axis = element('div', '', 'axis')
  for (let minute = start; spans.length && minute <= end; minute += 30) {
    const tick = element('small', clock(minute))
    tick.style.left = offset(minute) + 'px'
    marks.push(tick.style.left)
    axis.append(tick)
  }
  const header = element('div', '', 'time-header')
  header.append(element('div', t('Local time'), 'side'), axis)
  board.append(header)
  const targets = new Map()
  const destinations = new Map()
  const editable = ctx.editor && options.view !== 'groups'
  for (const [id, entries] of lanes) {
    const lane = element('div', '', 'lane')
    const rows = element('div', '', 'rows')
    destinations.set(rows, { id, rows, start, title: laneTitle(ctx, id) })
    lane.append(laneLabel(ctx, id), rows)
    if (!entries.length) rows.append(element('small', t('No visible activity'), 'empty'))
    for (const row of tracks(visualTiles(entries))) {
      const track = element('div', '', 'track')
      for (const left of marks) {
        const line = element('span', '', 'grid-line')
        line.style.left = left
        track.append(line)
      }
      // A track grows only for the tiles that need more height; other tracks keep 74 px.
      let trackHeight = 74
      for (const { span, members } of row) {
        // Movement hints are rows of the structured tooltip, never a native title.
        const item = editable ? (members.length === 1 ? members[0] : members.find(a => a.id === ctx.editor.selected)) : null
        const hints = []
        if (editable && item && members.length > 1) hints.push([t('Selected'), '#' + (members.indexOf(item) + 1)])
        if (editable && !item) hints.push([t('Move or resize'), t('Select an activity in details before dragging.')])
        const tile = activityButton(ctx, members, false, hints)
        tile.style.left = offset(span.start) + 'px'
        tile.style.width = (offset(span.end) - offset(span.start)) + 'px'
        trackHeight = Math.max(trackHeight, (parseFloat(tile.style.height) || 0) + 6)
        if (editable) {
          if (item) {
            targets.set(tile, { item, id, rows })
            tile.className += ' movable'
            if (members.length > 1) {
              tile.className += ' selected-member'
              tile.append(element('b', '#' + (members.indexOf(item) + 1), 'member-number'))
            }
            for (const edge of ['start', 'end']) {
              const handle = element('i', '', 'resize ' + edge)
              handle.setAttribute('data-edge', edge)
              tile.append(handle)
            }
          }
        }
        track.append(tile)
      }
      if (trackHeight > 74) track.style.height = trackHeight + 'px'
      rows.append(track)
    }
    for (const item of entries.filter(a => !a.span)) rows.append(untimed(ctx, item))
    board.append(lane)
  }
  if (editable) gestures(board, targets, destinations, options, ctx.editor)
  panel.append(board)
  return panel
}

function weeklyBoard(ctx, goDay) {
  const panel = element('section', '', 'panel scroll')
  const grid = element('div', '', 'weekly ' + ctx.options.density.week)
  const heading = element('div', '', 'week-row')
  heading.append(element('b', t(categories[ctx.options.view]), 'side'))
  for (let day = 0; day < 7; day++)
    heading.append(button(dayLabel(ctx.week, day), () => goDay(day), 'active'))
  grid.append(heading)
  for (const [id, entries] of ctx.lanes) {
    const row = element('div', '', 'week-row')
    row.append(laneLabel(ctx, id))
    for (let day = 0; day < 7; day++) {
      const cell = element('div', '', 'week-cell')
      const daily = entries.filter(a => a.day === day)
      for (const tile of visualTiles(daily).sort((a, b) => a.span.start - b.span.start))
        cell.append(activityButton(ctx, tile.members, true))
      for (const item of daily.filter(a => !a.span)) cell.append(untimed(ctx, item))
      row.append(cell)
    }
    grid.append(row)
  }
  panel.append(grid)
  return panel
}

// Print options of the PDF menu: kept for the page's lifetime, so changing week, day or view does not reset them.
const printPrefs = { ...PRINT_DEFAULTS }
const pageLabel = { groups: 'One group per page', coaches: 'One coach per page', resources: 'One resource per page' }

export function show(state, main, dialog, navigate, render = () => {}) {
  const { index, bundle, day, options = preferences(), resources = bundle.resources } = state
  hideTooltip(document)
  language = state.language ?? 'fr'
  const week = bundle.week
  const all = project(bundle)
  const visible = filterItems(all, options.filters)
  const weekly = options.period === 'week'
  const items = weekly ? visible : visible.filter(a => a.day === day)
  const ctx = {
    items, options, week, editor: state.editor,
    lists: { ...choices(all, bundle, resources), skaters: names(bundle.skaters ?? []) }, colors: resourceStyles(resources),
    lanes: lanesFor(items, options, resources), slots: [],
    open: (members, slots) => details(dialog, { ...state, slots, redraw: render }, members)
  }
  const s = week.summary
  const bar = element('div', '', 'row planner-bar')
  const period = weekly ? dayLabel(week, 0) + ' – ' + dayLabel(week, 6) : dayLabel(week, day)
  bar.append(element('h1', period + ' · ' + t('Seasonal week') + ' ' + week.code),
    element('div', '', 'push'))
  if (week.status === 'draft') bar.append(element('b', t('Working week'), 'tag orange'))
  if (index.weeks.length > 2) {
    const ordered = [...index.weeks].sort((a, b) => a.dateStart.localeCompare(b.dateStart))
    const position = ordered.findIndex(entry => entry.code === week.code)
    function step(delta, label) {
      const target = ordered[position + delta]
      const arrow = button(delta < 0 ? '‹' : '›', () => navigate(target.code, day))
      arrow.setAttribute('aria-label', t(label))
      arrow.disabled = !target
      return arrow
    }
    const select = element('select')
    select.setAttribute('aria-label', t('Week'))
    for (const entry of ordered) {
      const option = element('option', [entry.code, entry.dateStart, entry.status === 'draft' && t('Working week')].filter(Boolean).join(' · '))
      option.value = entry.code
      select.append(option)
    }
    select.value = week.code
    select.addEventListener('change', () => {
      const code = select.value
      select.value = week.code
      navigate(code, day)
    })
    bar.append(step(-1, 'Previous week'), select, step(1, 'Next week'))
  } else {
    for (const entry of index.weeks)
      bar.append(button(t('Week') + ' ' + entry.code, () => navigate(entry.code, day),
        entry.code === week.code ? 'primary' : ''))
  }
  // Print menu, last in the bar: its position does not depend on the week selector,
  // the draft tag or the view (see V-72). Both actions read the same projection.
  const dayName = day => dayLabel(week, day)
  const printInput = () => ({ week, season: bundle.season, timezone: bundle.timezone, all, options,
    lists: ctx.lists, resources, dirty: Boolean(state.editor?.dirty),
    locale: language === 'fr' ? 'fr-CH' : 'en-GB',
    printedAt: new Date().toLocaleDateString(language === 'fr' ? 'fr-CH' : 'en-GB', { timeZone: bundle.timezone }) })
  const pdfMenu = printMenu(document, {
    label: 'PDF',
    // Independent options, read when an action runs. The pagination label names the entity of the view.
    settings: [
      { label: t('Orientation'), value: printPrefs.orientation, choices: [['landscape', t('Landscape')], ['portrait', t('Portrait')]],
        change: value => { printPrefs.orientation = printSettings({ ...printPrefs, orientation: value }).orientation } },
      { label: t('Pagination'), value: printPrefs.pagination, choices: [['compact', t('Compact pages')], ['individual', t(pageLabel[options.view] ?? 'Individual pages')]],
        change: value => { printPrefs.pagination = printSettings({ ...printPrefs, pagination: value }).pagination } }
    ],
    items: [
      { label: t('Current view and filters'), run: () => {
        const host = document.getElementById('print-sheet')
        // Individualised: one page per group, coach or resource of the view. Nothing to split: the compact sheet.
        const sheets = printPrefs.pagination === 'individual' ? individualSheets(printInput(), t, dayName, printPrefs) : []
        if (sheets.length) printCoachSheets(document, host, sheets, t, printPrefs)
        else printSheet(document, host, sheetModel(printInput(), t, dayName), t, printPrefs)
      } },
      { label: t('All coaches of the week'), run: () => {
        const sections = coachSheets(printInput(), t, dayName, printPrefs)
        if (!sections.length) return pdfMenu.notify(t('No active coach this week.'))
        printCoachSheets(document, document.getElementById('print-sheet'), sections, t, printPrefs)
      } }
    ]
  })
  pdfMenu.element.children[0].setAttribute('title', t('Print or save as PDF'))
  bar.append(pdfMenu.element)
  const counts = element('section', '', 'panel fidelity')
  if (!s) counts.append(element('b', t('No imported source for this week.')))
  else counts.append(element('b', t('Source fidelity')),
    element('p', s.blocks + ' ' + t('source blocks') + ' · ' + s.alternativeBlocks + ' ' + t('flagged alternative')),
    element('p', s.activities + ' ' + t('source activities') + ' · ' + s.alternativeActivities + ' ' + t('in alternative blocks')),
    element('p', s.retainedForOccupancy + ' ' + t('retained for possible occupancy indicators (non-alternative, timed)')))
  counts.append(element('small', t('ISO week') + ' ' + week.isoWeek + ' · ' + t('Monday') + ' ' + week.dateStart + ' · ' + bundle.timezone))
  const source = element('details', '', 'source-info')
  source.append(element('summary', t('Source')), counts)
  const actions = element('div', '', 'row planner-actions')
  const toolbar = element('div', '', 'row planner-heading')
  toolbar.append(bar, actions)
  main.replaceChildren(toolbar)
  if (state.editor) {
    const { editor } = state
    const more = element('details', '', 'secondary-actions')
    const tools = element('section', '', 'row editing')
    more.append(element('summary', t('More actions')), tools)
    tools.append(element('b', t('Working schedule') + ' · ' + count(all.length)),
      element('small', '+ ' + t('Created') + ' · ✎ ' + t('Modified')))
    if (options.view === 'groups') actions.append(element('small', t('Group view is read-only.')))
    else {
      const create = button(t('New activity'), () => openForm(dialog, state, 'create'))
      const save = button(t('Save'), () => editor.submit({ action: 'save' }), 'primary')
      create.disabled = editor.busy
      save.disabled = editor.busy || !editor.dirty
      const newWeek = button(t('New week'), () => weekForm(dialog, state))
      const snapshot = button(t('Save as template'), () => weekForm(dialog, state, true))
      newWeek.disabled = snapshot.disabled = editor.busy
      create.className = 'primary'
      actions.append(create, save)
      tools.append(newWeek, snapshot)
      const entries = index.templates ?? []
      const menu = element('details')
      menu.append(element('summary', t('Templates') + ' (' + entries.length + ')'))
      for (const template of entries) {
        const line = element('div', '', 'row')
        line.append(element('b', template.name), button(t('Delete'), () => {
          if (window.confirm(t('Delete template?') + ' ' + template.name))
            editor.submit({ action: 'deleteTemplate', id: template.id, fields: { confirmed: true } })
        }))
        menu.append(line)
      }
      tools.append(menu)
    }
    const status = element('strong', [editor.dirty && t('Unsaved changes'), t(editor.message)].filter(Boolean).join(' · '))
    status.setAttribute('role', 'status')
    actions.append(more)
    const cancelled = bundle.activities.filter(a => a.cancelled)
    const list = element('details')
    list.append(element('summary', t('Cancelled activities') + ' (' + cancelled.length + ')'))
    for (const item of cancelled) list.append(button([dayLabel(week, item.day), timing(item),
      ctx.lists.resources.get(item.resource), t(item.label)].join(' · '), () => ctx.open([item])))
    tools.append(list)
    main.append(status)
  }
  if (week.reviewPending) main.append(element('p', t('The second source sheet has not been reconciled.'), 'notice'))
  const settings = controls(options, ctx.lists, render)
  settings.append(element('b', t('Shown') + ' · ' + count(items.length), 'tag active'), source)
  settings.append(insightsPanel({ ...ctx, open: members => details(dialog, { ...state, editor: null }, members) }, all))
  main.append(settings)
  const goDay = i => {
    options.period = 'day'
    navigate(week.code, i)
  }
  if (!weekly) {
    const strip = element('nav', '', 'week')
    for (let i = 0; i < 7; i++) {
      const tab = button(dayLabel(week, i), () => goDay(i), i === day ? 'primary' : '')
      tab.setAttribute('aria-pressed', String(i === day))
      const daily = visible.filter(a => a.day === i)
      const alternatives = daily.filter(a => a.block.alternate).length
      tab.append(element('small', count(daily.length)))
      if (alternatives) tab.append(element('small', t('incl.') + ' ' + alternatives + ' ' + t(alternatives === 1 ? 'alternative' : 'alternatives')))
      strip.append(tab)
    }
    main.append(strip)
  }
  main.append(element('p', t('Observed schedules do not confirm allocations or availability.'), 'disclaimer'))
  if (!items.length) main.append(element('p', t(!weekly && !all.some(a => a.day === day)
    ? 'No activities on this day.' : 'No matching activities.'), 'panel pad'))
  if (weekly) main.append(weeklyBoard(ctx, goDay))
  else if (ctx.lanes.length) main.append(timeline(ctx))
  main.append(element('footer', [bundle.timezone, t('Select an activity for details.'),
    t('≈ Block time, individual duration unconfirmed.'),
    t('× = count, ′ = duration, CP = private lesson, AUT = autonomy.'),
    t('Dashed outline = alternative. ? = uncertainty.')].join(' · ')))
}
