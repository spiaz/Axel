// Printable weekly sheet. It is built from the projected activities and the
// filters on screen, so the output shows what the user sees, and it requests no
// data. Cancelled activities are already removed by project(). Participants are
// never included: the first version prints no individual skater.
import { plusDays } from './contract.js'
import { time } from './editor.js'
import { filterItems, lanesFor } from './consultation.js'

const categories = { resources: 'Resources', coaches: 'Coaches', groups: 'Groups' }
const unassigned = { absent: 'Not provided', unknown: 'Unknown', none: 'None assigned', invalid: 'Invalid in source' }

function namesOf(entry, names, t) {
  if (entry.ids.length) return entry.ids.map(id => names.get(id) ?? t('Unresolved')).join(', ')
  return t(unassigned[entry.state] ?? 'None assigned')
}

function labelOf(item, t) {
  if (item.type === 'cp') return 'CP'
  if (item.type === 'autonomy') return 'AUT'
  return t(item.label)
}

// Builds the printable structure. Pure: it never mutates its inputs.
export function sheetModel(input, t, dayLabel) {
  const { week, all, options, lists, resources, dirty, printedAt } = input
  const items = filterItems(all, options.filters)
  const lanes = lanesFor(items, options, resources).filter(([, entries]) => entries.length)
  const entryOf = item => ({
    time: item.span ? time(item.span.start) + '–' + time(item.span.end) : t('Time unknown'),
    duration: item.span ? (item.span.end - item.span.start) + '′' : '',
    label: labelOf(item, t),
    groups: namesOf(item.groups, lists.groups, t),
    coaches: namesOf(item.coaches, lists.coaches, t),
    resource: options.view === 'resources' ? '' : lists.resources.get(item.resource) ?? t('Unresolved'),
    alternative: Boolean(item.block.alternate),
    uncertain: item.uncertainties.length > 0
  })
  const cellOf = (entries, day) => entries
    .filter(item => item.day === day)
    .sort((x, y) => (x.span?.start ?? Infinity) - (y.span?.start ?? Infinity))
    .map(entryOf)
  const filters = []
  for (const key of Object.keys(options.filters))
    for (const id of options.filters[key]) {
      const name = lists[key]?.get(id) ?? id
      filters.push(key === 'types' ? t(name) : name)
    }
  return {
    title: t('Seasonal week') + ' ' + week.code,
    season: input.season,
    timezone: input.timezone,
    dateStart: week.dateStart,
    dateEnd: plusDays(week.dateStart, 6),
    // Only working drafts carry a status; an imported source week is not a draft.
    status: week.status === 'draft' ? t('Draft') : t('Imported source, not a draft'),
    unsaved: Boolean(dirty),
    view: t(categories[options.view]),
    filters,
    printedAt,
    shown: items.length,
    total: all.length,
    days: [0, 1, 2, 3, 4, 5, 6].map(day => dayLabel(day)),
    rows: lanes.map(([id, entries]) => ({
      title: id === null ? t('No assignment') : lists[options.view].get(id) ?? t('Unresolved'),
      cells: [0, 1, 2, 3, 4, 5, 6].map(day => cellOf(entries, day))
    }))
  }
}

function element(document, tag, text = '', css = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = css
  return node
}

// Renders the model with textContent only. Table header rows repeat across pages.
export function renderSheet(document, model, t) {
  const sheet = element(document, 'section', '', 'sheet')
  const head = element(document, 'header')
  head.append(element(document, 'h1', model.title))
  const period = [model.season && t('Season') + ' ' + model.season,
    t('Monday') + ' ' + model.dateStart + ' – ' + model.dateEnd, model.timezone].filter(Boolean).join(' · ')
  head.append(element(document, 'p', period))
  const state = [model.status, model.unsaved && t('Unsaved changes'), t('Shown') + ' · ' + model.shown + ' / ' + model.total]
    .filter(Boolean).join(' · ')
  head.append(element(document, 'p', state, 'state'))
  const scope = [model.view, ...model.filters].join(' · ')
  head.append(element(document, 'p', scope))
  head.append(element(document, 'p', t('Printed') + ' ' + model.printedAt, 'small'))
  sheet.append(head)

  const table = element(document, 'table')
  const thead = element(document, 'thead')
  const headRow = element(document, 'tr')
  headRow.append(element(document, 'th', model.view))
  for (const day of model.days) headRow.append(element(document, 'th', day))
  thead.append(headRow)
  table.append(thead)

  const tbody = element(document, 'tbody')
  for (const row of model.rows) {
    const tr = element(document, 'tr')
    tr.append(element(document, 'th', row.title, 'lane'))
    for (const cell of row.cells) {
      const td = element(document, 'td')
      for (const entry of cell) {
        const box = element(document, 'div', '', entry.alternative ? 'entry alternative' : 'entry')
        box.append(element(document, 'b', [entry.time, entry.duration, entry.label].filter(Boolean).join(' · ')))
        if (entry.alternative) box.append(element(document, 'small', t('Alternative, not confirmed')))
        if (entry.uncertain) box.append(element(document, 'small', '? ' + t('Uncertainties')))
        box.append(element(document, 'small', [entry.groups, entry.coaches].join(' · ')))
        if (entry.resource) box.append(element(document, 'small', entry.resource))
        td.append(box)
      }
      tr.append(td)
    }
    tbody.append(tr)
  }
  table.append(tbody)
  sheet.append(table)

  sheet.append(element(document, 'footer', [
    t('Only the current view and filters are printed.'),
    t('Cancelled activities are not shown.'),
    t('Individual participants are not shown.'),
    t('Observed schedules do not confirm allocations or availability.')
  ].join(' · ')))
  return sheet
}

// Renders into the print host, then opens the browser print dialog.
export function printSheet(document, host, model, t) {
  host.replaceChildren(renderSheet(document, model, t))
  globalThis.print()
}
