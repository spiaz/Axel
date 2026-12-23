// Printable weekly sheet. It is built from the projected activities and the
// filters on screen, so the output shows what the user sees, and it requests no
// data. Cancelled activities are already removed by project(). Private-lesson
// participants appear only as display labels ("Prénom N."); identifiers and
// planning comments are never printed.
//
// Layout rules, kept in print CSS (see styles.css, prefixed ps-):
// - one table per lane, so the lane title and day headers repeat on every page;
// - rows may break across pages, entries do not, so no page is left mostly empty;
// - class names carry the ps- prefix, so global screen rules cannot apply.
import { plusDays } from './contract.js'
import { time } from './editor.js'
import { cpParticipantsText, filterItems, lanesFor, resourceStyles } from './consultation.js'

// Two independent print options. The defaults reproduce the sheet exactly as it was before the options existed.
export const PRINT_DEFAULTS = Object.freeze({ orientation: 'landscape', pagination: 'compact' })
export const printSettings = value => ({
  orientation: value?.orientation === 'portrait' ? 'portrait' : PRINT_DEFAULTS.orientation,
  pagination: value?.pagination === 'individual' ? 'individual' : PRINT_DEFAULTS.pagination
})

const categories = { resources: 'Resources', coaches: 'Coaches', groups: 'Groups' }
const missing = { absent: 'Assignment not recorded', unknown: 'Assignment not recorded', invalid: 'Invalid in source' }
const emptyLane = { resources: 'Without resource', coaches: 'Without coach', groups: 'Without group' }

// Names of one dimension for one activity, in recorded order. `own` is an identifier to leave out
// (the coach view passes it only for a session with that single coach); undefined leaves nothing out.
// "none" means not applicable, so nothing is shown; other states give the missing-assignment text.
function assigned(entry, names, own, t) {
  if (entry.ids.length) return entry.ids.filter(id => id !== own).map(id => names.get(id) ?? t('Unresolved')).join(', ')
  return missing[entry.state] ? t(missing[entry.state]) : ''
}

// Group lessons carry no label: the unlabelled entry is the group lesson.
// A private lesson names its participants: "CP · Alice M., ?".
function labelOf(item, t, skaters) {
  if (item.type === 'cp') return 'CP · ' + cpParticipantsText(item, skaters, t)
  if (item.type === 'autonomy') return 'AUT'
  if (item.type === 'group_or_off_ice') return item.subtype ? t(item.subtype).replace(/_/g, ' ') : ''
  return t(item.label)
}

// "Du 1 au 7 mars 2032", "Du 29 décembre 2031 au 4 janvier 2032".
function dateRange(start, end, locale, t) {
  const parts = iso => {
    const date = new Date(iso + 'T00:00:00Z')
    return { day: date.getUTCDate(), month: date.toLocaleDateString(locale, { month: 'long', timeZone: 'UTC' }), year: date.getUTCFullYear() }
  }
  const a = parts(start)
  const b = parts(end)
  const from = a.year !== b.year ? `${a.day} ${a.month} ${a.year}` : a.month !== b.month ? `${a.day} ${a.month}` : `${a.day}`
  return `${t('From')} ${from} ${t('to')} ${b.day} ${b.month} ${b.year}`
}

// Builds the printable structure. Pure: it never mutates its inputs.
export function sheetModel(input, t, dayLabel) {
  const { week, all, options, lists, resources, dirty, printedAt, locale } = input
  // Without a roster, identified participants read "Unknown skater": nothing leaks.
  const skaters = lists.skaters ?? new Map()
  const view = options.view
  const items = filterItems(all, options.filters)
  const lanes = lanesFor(items, options, resources).filter(([, entries]) => entries.length)
  const days = [0, 1, 2, 3, 4, 5, 6]
  // Same tone as the screen: resource colour, read from the shared palette.
  const colors = resourceStyles(input.resources ?? [])

  // Entries with the same time, label, resource and flags merge into one box that
  // lists each activity's assignment line. Different times never merge.
  const cellOf = (entries, day, laneId) => {
    const merged = new Map()
    for (const item of entries.filter(a => a.day === day).sort((x, y) => (x.span?.start ?? Infinity) - (y.span?.start ?? Infinity))) {
      const resource = view === 'resources' ? '' : lists.resources.get(item.resource) ?? t('Unresolved')
      const label = labelOf(item, t, skaters)
      const alternative = Boolean(item.block.alternate)
      const uncertain = item.uncertainties.length > 0
      const when = item.span ? time(item.span.start) + '–' + time(item.span.end) : t('Time unknown')
      // A private lesson is never merged: each keeps its own participants and coach.
      const key = item.type === 'cp' ? 'cp#' + entries.indexOf(item)
        : [when, label, resource, alternative, uncertain].join('|')
      // A group page names only its own group, for a session of one group or of several. A page
      // without a group (laneId null) keeps the recorded assignment state. Every coach stays listed.
      const groups = view === 'groups' && laneId !== null ? lists.groups.get(laneId) ?? t('Unresolved') : assigned(item.groups, lists.groups, undefined, t)
      const coaches = assigned(item.coaches, lists.coaches, view === 'coaches' && item.coaches.ids.length === 1 ? laneId : undefined, t)
      // Groups and coaches read as "groups — coaches"; the legend in the footer explains the order.
      const line = groups && coaches ? groups + ' — ' + coaches : groups || coaches
      if (!merged.has(key)) merged.set(key, { time: when, label, resource, tone: colors.get(item.resource) ?? null, alternative, uncertain, count: 0, lines: [] })
      const box = merged.get(key)
      box.count += 1
      if (line && !box.lines.includes(line)) box.lines.push(line)
    }
    return [...merged.values()]
  }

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
    period: dateRange(week.dateStart, plusDays(week.dateStart, 6), locale, t),
    // Only working drafts carry a status; an imported source week is not a draft.
    status: week.status === 'draft' ? t('Draft') : t('Imported source'),
    unsaved: Boolean(dirty),
    view: t(categories[view]),
    filters,
    printedAt,
    shown: items.length,
    total: all.length,
    days: days.map(day => dayLabel(day)),
    lanes: lanes.map(([id, entries]) => ({
      title: id === null ? t(emptyLane[view]) : lists[view].get(id) ?? t('Unresolved'),
      cells: days.map(day => cellOf(entries, day, id))
    }))
  }
}

// Fit of one lane on one A4 page, estimated from the text itself: 0 = the normal layout, 1 = tight spacing.
// Type sizes never change (tile text stays 6.75 pt, see styles.css); only spacing tightens. The estimate is
// deliberately pessimistic (wide characters, whole wrapped lines). When even the tight layout is too tall the
// table simply continues on the next page, with its title and day headers repeated and no entry split.
const MM = 72 / 25.4
const PAGE_MM = { landscape: { width: 277, height: 186 }, portrait: { width: 190, height: 273 } } // A4 less the @page margins
const OVERHEAD = { landscape: 200, portrait: 215 } // pt: sheet head, table header rows, legend
const TILE_PT = 6.75
const GLYPH = 0.58 * TILE_PT // pt per character, pessimistic for a bold 6.75 pt sans-serif
const SPACING = [{ entry: 5, cell: 6 }, { entry: 3, cell: 4 }] // pt per tile, pt per cell, by tier
const ALTERNATIVE_NOTE = 30 // characters of the "Alternative, not confirmed" line, either language

export function fitTier(lane, orientation) {
  const page = PAGE_MM[orientation] ?? PAGE_MM.landscape
  const perLine = Math.max(1, Math.floor((page.width * MM / 7 - 11.5) / GLYPH))
  const rows = text => Math.max(1, Math.ceil(String(text).length / perLine))
  const available = page.height * MM - (OVERHEAD[orientation] ?? OVERHEAD.landscape)
  const height = tier => Math.max(0, ...lane.cells.map(cell => SPACING[tier].cell + cell.reduce((sum, box) => {
    const heading = [box.time, box.label, box.uncertain && '?', box.count > 1 && '×' + box.count].filter(Boolean).join(' · ')
    const lines = rows(heading) + (box.alternative ? rows('x'.repeat(ALTERNATIVE_NOTE)) : 0) + (box.resource ? rows(box.resource) : 0)
      + box.lines.reduce((total, line) => total + rows(line), 0)
    return sum + lines * TILE_PT * 1.2 + SPACING[tier].entry
  }, 0)))
  return height(0) <= available ? 0 : 1
}

function element(document, tag, text = '', css = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = css
  return node
}

// Renders the model with textContent only. Each lane is its own table, so its
// title and day headers repeat on every page it spans. Header and body are
// both seven columns wide.
export function renderSheet(document, model, t) {
  const sheet = element(document, 'div', '', 'ps-sheet')
  const head = element(document, 'div', '', 'ps-head')
  head.append(element(document, 'p', 'Axel', 'ps-brand'))
  head.append(element(document, 'h1', model.title))
  head.append(element(document, 'p', [model.season && t('Season') + ' ' + model.season, model.period, model.timezone]
    .filter(Boolean).join(' · ')))
  head.append(element(document, 'p', [model.status, model.unsaved && t('Unsaved changes'),
    t('Shown') + ' ' + model.shown + ' / ' + model.total].filter(Boolean).join(' · '), 'ps-strong'))
  head.append(element(document, 'p', [model.view, ...model.filters].join(' · ')))
  head.append(element(document, 'p', t('Unofficial demonstrator. This sheet is not an official planning.'), 'ps-note'))
  head.append(element(document, 'p', t('Printed') + ' ' + model.printedAt, 'ps-note'))
  sheet.append(head)

  for (const lane of model.lanes) {
    // A lane carries a tier only on a fitted (individualised) page; without one the table is unchanged.
    const table = element(document, 'table', '', lane.tier === 1 ? 'ps-lane ps-tight' : 'ps-lane')
    // Seven equal columns. The title row spans them, the day row labels them, and
    // the body has exactly seven cells, so cell N is always day N.
    const colgroup = element(document, 'colgroup')
    for (let day = 0; day < 7; day++) colgroup.append(element(document, 'col', '', 'ps-col'))
    table.append(colgroup)
    const thead = element(document, 'thead')
    const titleRow = element(document, 'tr')
    const title = element(document, 'th', lane.title, 'ps-lane-title')
    title.colSpan = 7
    titleRow.append(title)
    const dayRow = element(document, 'tr')
    for (const day of model.days) dayRow.append(element(document, 'th', day, 'ps-day'))
    // Coach sheets and individualised pages repeat the entity, the seasonal code and the dates on continuation pages.
    const rows = [titleRow]
    const identity = model.coach?.label ?? model.entity
    if (identity) {
      const meta = element(document, 'th', [identity, model.title, model.period].join(' · '), 'ps-meta')
      meta.colSpan = 7
      const metaRow = element(document, 'tr')
      metaRow.append(meta)
      rows.push(metaRow)
    }
    thead.append(...rows, dayRow)
    table.append(thead)
    const tbody = element(document, 'tbody')
    const row = element(document, 'tr')
    for (const cell of lane.cells) {
      const td = element(document, 'td')
      for (const [index, box] of cell.entries()) {
        // Successive slots alternate a light band, readable in greyscale print too.
        // A resource tone replaces the alternating bands; the text stays dark and readable in greyscale.
        const band = box.tone ? 'ps-tone-' + box.tone : index % 2 ? 'ps-band-b' : 'ps-band-a'
        const css = ['ps-entry', band, box.alternative && 'ps-alt'].filter(Boolean).join(' ')
        const entry = element(document, 'div', '', css)
        const heading = [box.time, box.label, box.uncertain && '?', box.count > 1 && '×' + box.count].filter(Boolean).join(' · ')
        entry.append(element(document, 'b', heading))
        if (box.alternative) entry.append(element(document, 'span', t('Alternative, not confirmed')))
        if (box.resource) entry.append(element(document, 'span', box.resource))
        for (const line of box.lines) entry.append(element(document, 'span', line))
        td.append(entry)
      }
      row.append(td)
    }
    tbody.append(row)
    table.append(tbody)
    sheet.append(table)
  }

  sheet.append(element(document, 'p', [
    t('Lines read: groups — coaches.'),
    t('Unlabelled entries are group lessons.'),
    model.coach ? t('This sheet covers the whole week for one coach.') : t('Only the current view and filters are printed.'),
    t('Cancelled activities are not shown.'),
    t('Private-lesson participants are shown as first name and initial of the surname.'),
    t('Observed schedules do not confirm allocations or availability.')
  ].join(' · '), 'ps-foot'))
  return sheet
}

// The page size is the only thing the style sheet cannot choose per print. The CSP (style-src 'self') forbids an
// injected <style>, and named pages (page:) are not honoured the same way by Firefox (extra pages of the wrong
// size). So the page rule lives in two static sheets, print-landscape.css and print-portrait.css, each holding
// the one unnamed @page; exactly one of them has media="print", the other "not all". The switch is a media
// change on two <link> elements, written before every print, so landscape -> portrait -> landscape needs no
// cleanup and a PDF taken afterwards keeps the size. Both sheets load with the page (the inactive one is just not
// applied); if one is still loading, the print waits for it.
const PAGE_SHEETS = { landscape: 'print-landscape', portrait: 'print-portrait' }

function withOrientation(document, orientation, print) {
  const active = orientation === 'portrait' ? 'portrait' : 'landscape'
  const links = Object.entries(PAGE_SHEETS).map(([name, id]) => [name, document.getElementById?.(id)])
  for (const [name, link] of links) if (link) link.media = name === active ? 'print' : 'not all'
  const chosen = links.find(([name]) => name === active)[1]
  if (!chosen || chosen.sheet || !chosen.addEventListener) return print()
  let done = false
  const once = () => { if (!done) { done = true; print() } }
  chosen.addEventListener('load', once, { once: true })
  chosen.addEventListener('error', once, { once: true })
  setTimeout(once, 2000)
}

// Renders into the print host, then opens the browser print dialog.
export function printSheet(document, host, model, t, settings = PRINT_DEFAULTS) {
  host.replaceChildren(renderSheet(document, model, t))
  withOrientation(document, printSettings(settings).orientation, () => globalThis.print())
}

// Active coaches of the week: at least one non-cancelled activity assigned to them
// by identifier. Names only order and label the sections; identifiers decide membership.
export function activeCoaches(all, names, locale) {
  const ids = new Set()
  for (const item of all) {
    if (item.cancelled) continue
    for (const id of item.coaches.ids) if (id !== null && id !== undefined) ids.add(id)
  }
  const sorted = [...ids]
    .map(id => ({ id, name: names.get(id) ?? id }))
    .sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const counts = new Map()
  for (const coach of sorted) counts.set(coach.name, (counts.get(coach.name) ?? 0) + 1)
  return sorted.map(coach => ({ ...coach, label: counts.get(coach.name) > 1 ? coach.name + ' (' + coach.id + ')' : coach.name }))
}

// One sheet per active coach, alphabetical. The whole week is the scope: day, view,
// filters and zoom are not applied. Pure: inputs are never mutated.
export function coachSheets(input, t, dayLabel, settings = PRINT_DEFAULTS) {
  const { all, lists, options, locale } = input
  const kept = all.filter(item => !item.cancelled)
  return activeCoaches(kept, lists.coaches, locale).map(coach => {
    const filters = Object.fromEntries(Object.keys(options.filters)
      .map(key => [key, key === 'coaches' ? new Set([coach.id]) : new Set()]))
    const model = sheetModel({ ...input, all: kept, options: { ...options, view: 'coaches', filters } }, t, dayLabel)
    return { ...fitted(model, settings), coach }
  })
}

// Individualised pagination of the current view: one sheet per lane (group, coach or resource), same filters,
// same projection, same rules as the compact sheet, each starting on its own page. A lane is never split in the
// model, so a shared session lists its own entity page by page exactly as the compact sheet lists it lane by lane.
export function individualSheets(input, t, dayLabel, settings = PRINT_DEFAULTS) {
  const model = fitted(sheetModel(input, t, dayLabel), { ...settings, pagination: 'individual' })
  return model.lanes.map(lane => ({ ...model, lanes: [lane], entity: lane.title }))
}

// Under individualised pagination every lane gets its fit; otherwise the model is returned untouched.
function fitted(model, settings) {
  const { orientation, pagination } = printSettings(settings)
  if (pagination !== 'individual') return model
  return { ...model, lanes: model.lanes.map(lane => ({ ...lane, tier: fitTier(lane, orientation) })) }
}

// Renders all coach sheets into the print host, each starting on a new page, then
// opens the print dialog once.
export function printCoachSheets(document, host, models, t, settings = PRINT_DEFAULTS) {
  host.replaceChildren(...models.map((model, index) => {
    const sheet = renderSheet(document, model, t)
    if (index > 0) sheet.className = sheet.className + ' ps-break'
    return sheet
  }))
  withOrientation(document, printSettings(settings).orientation, () => globalThis.print())
}
