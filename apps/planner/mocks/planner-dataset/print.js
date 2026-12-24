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

const missing = { absent: 'Assignment not recorded', unknown: 'Assignment not recorded', invalid: 'Invalid in source' }
const emptyLane = { resources: 'Without resource', coaches: 'Without coach', groups: 'Without group' }
// Context line under the title: plural on a sheet listing several lanes, singular under a lane's own name.
// The last entry reads the assignment line of a tile, for what it holds in that view: a group's tiles name only
// coaches (the group is the title), so nothing needs reading and there is no sentence.
const contexts = {
  groups: ['Training schedule', 'Training schedule', null],
  coaches: ['Coach schedules', 'Coach schedule', 'Lines read: groups — other coaches.'],
  resources: ['Resource schedules', 'Resource schedule', 'Lines read: groups — coaches.']
}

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
      // A group's own table or page is titled with that group, so its tiles do not repeat the name (and name no
      // other group). A lane without a group (laneId null) keeps the recorded assignment state. Every coach stays listed.
      // "Not recorded" on the lane that already says "Without group" (or coach) would only repeat it; an invalid
      // source entry is a different fact and stays.
      const redundant = (dimension, entry) => view === dimension && laneId === null && !entry.ids.length && missing[entry.state] === missing.absent
      const groups = view === 'groups' && laneId !== null || redundant('groups', item.groups) ? '' : assigned(item.groups, lists.groups, undefined, t)
      // A coach's own page or table is titled with that coach: the name is not repeated in the tile, the co-coaches are.
      const coaches = redundant('coaches', item.coaches) ? '' : assigned(item.coaches, lists.coaches, view === 'coaches' ? laneId : undefined, t)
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
    title: t(contexts[view][0]),
    titleOne: t(contexts[view][1]),
    legend: contexts[view][2] && t(contexts[view][2]),
    season: input.season,
    // "SE17 | Du 21 au 27 décembre 2026"
    reference: week.code + ' | ' + dateRange(week.dateStart, plusDays(week.dateStart, 6), locale, t),
    unsaved: Boolean(dirty),
    filters,
    printedAt,
    days: days.map(day => dayLabel(day)),
    lanes: lanes.map(([id, entries]) => ({
      title: id === null ? t(emptyLane[view]) : lists[view].get(id) ?? t('Unresolved'),
      cells: days.map(day => cellOf(entries, day, id))
    }))
  }
}

// Fit of one lane on one A4 page, estimated from the text itself: 0 = the normal layout, 1 = tight spacing.
// Type sizes never change (tile text stays 7.25 pt, see styles.css); only spacing tightens. The estimate is
// deliberately pessimistic (wide characters, whole wrapped lines). When even the tight layout is too tall the
// table simply continues on the next page, with its title and day headers repeated and no entry split.
const MM = 72 / 25.4
const PAGE_MM = { landscape: { width: 277, height: 186 }, portrait: { width: 190, height: 273 } } // A4 less the @page margins
const OVERHEAD = { landscape: 188, portrait: 203 } // pt: page head, day header row, legend, edition date
const TILE_PT = 7.25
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

// Brand on the left, season on the right.
function bar(document, model, t) {
  const row = element(document, 'div', '', 'ps-bar')
  row.append(element(document, 'span', 'Axel', 'ps-brand'), element(document, 'span', model.season ? t('Season') + ' ' + model.season : '', 'ps-season'))
  return row
}

// Reference line (week code and dates), then what only applies on some sheets: the filters in force and unsaved changes.
// A filter that only selects the page's own entity (a coach's sheet is built with a coach filter) is the title already.
function details(document, model, t, own = []) {
  const lines = [element(document, 'p', model.reference, 'ps-ref')]
  const extra = [model.unsaved && t('Unsaved changes'), ...model.filters.filter(name => !own.includes(name))].filter(Boolean)
  if (extra.length) lines.push(element(document, 'p', extra.join(' · '), 'ps-filters'))
  return lines
}

// Renders the model with textContent only. Each lane is its own table, so its
// title and day headers repeat on every page it spans. Header and body are
// both seven columns wide.
// Compact sheet: one general head, then a table per lane titled with the lane. Individualised page (one lane,
// an entity): the lane's name is the page title, and the whole head sits in the table header, so it is printed
// once on the first page and repeated, for identification, if the table runs onto another.
export function renderSheet(document, model, t) {
  const sheet = element(document, 'div', '', 'ps-sheet')
  const identity = model.coach?.label ?? model.entity
  if (!identity) {
    const head = element(document, 'div', '', 'ps-head')
    head.append(bar(document, model, t), element(document, 'h1', model.title), ...details(document, model, t))
    sheet.append(head)
  }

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
    let title
    if (identity) {
      title = element(document, 'th', '', 'ps-page-head')
      title.append(bar(document, model, t), element(document, 'h1', identity, 'ps-lane-title'),
        element(document, 'p', model.titleOne, 'ps-context'), ...details(document, model, t, [identity, lane.title]))
    } else title = element(document, 'th', lane.title, 'ps-lane-title')
    title.colSpan = 7
    titleRow.append(title)
    const dayRow = element(document, 'tr')
    for (const day of model.days) dayRow.append(element(document, 'th', day, 'ps-day'))
    thead.append(titleRow, dayRow)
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
    model.legend,
    t('Unlabelled entries are group lessons.'),
    t('Cancelled activities are not shown.'),
    t('Private-lesson participants are shown as first name and initial of the surname.')
  ].filter(Boolean).join(' '), 'ps-foot'))
  sheet.append(element(document, 'p', t('Issued') + ' ' + model.printedAt, 'ps-issued'))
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
