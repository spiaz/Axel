import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPayloads } from '../server.mjs'
import { freezeSource, project } from '../adapter.js'
import { choices, preferences, filterItems } from '../consultation.js'
import { sheetModel, renderSheet } from '../print.js'
import { translate } from '../i18n.js'
import { fixture } from '../synthetic.mjs'

// Synthetic payloads only, exactly as the browser receives them.
const built = buildPayloads()
const bundle = freezeSource(JSON.parse(built.weeks.get('SYN-A')))
const all = project(bundle)
const fr = key => translate('fr', key)
const en = key => translate('en', key)
const dayLabel = day => 'D' + day

// Same input shape as show(): projected items, lists, filters and the draft flag.
function input(items, { week = bundle.week, options = preferences(), dirty = false, source = bundle, locale = 'fr-CH' } = {}) {
  return {
    week, season: source.season, timezone: source.timezone, all: items, options,
    lists: choices(items, source, source.resources), resources: source.resources,
    dirty, locale, printedAt: '17.12.2026 10:00'
  }
}

const boxes = model => model.lanes.flatMap(lane => lane.cells.flat())
const countOf = (model, predicate) => boxes(model).filter(predicate).reduce((sum, box) => sum + box.count, 0)
const minutes = value => String(Math.floor(value / 60)).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0')

// Projection of one activity, reused to build precise scenarios.
const base = all[0]
const at = (start, end, extra = {}) => ({ ...base, day: 2, span: { start, end }, timeSource: 'activity', subtype: null, ...extra })

test('the reference keeps the recorded seasonal code and writes the period out in French', () => {
  const model = sheetModel(input(all), fr, dayLabel)
  assert.equal(model.title, 'Planning des ressources')
  assert.equal(model.titleOne, 'Planning de la ressource')
  assert.equal(model.season, bundle.season)
  assert.equal(model.reference, bundle.week.code + ' | Du 1 au 7 mars 2032')
  assert.equal(model.days.length, 7)
})

test('period spans a year and a month boundary, with leap years handled by the calendar', () => {
  const period = dateStart => sheetModel(input(all, { week: { ...bundle.week, dateStart } }), fr, dayLabel).reference.split(' | ')[1]
  assert.equal(period('2031-12-29'), 'Du 29 décembre 2031 au 4 janvier 2032')
  assert.equal(period('2032-02-23'), 'Du 23 au 29 février 2032')
  assert.equal(period('2031-02-23'), 'Du 23 février au 1 mars 2031')
})

test('English period reads from and to', () => {
  const model = sheetModel(input(all, { locale: 'en-GB' }), en, dayLabel)
  assert.equal(model.reference, bundle.week.code + ' | From 1 to 7 March 2032')
})

test('cancelled activities are excluded by the projection and never printed', () => {
  const withCancelled = structuredClone(bundle)
  withCancelled.activities = [...all.map(item => ({ ...item, cancelled: false })),
    { ...all[0], id: 'cancelled-one', cancelled: true }]
  const projected = project(withCancelled)
  const model = sheetModel(input(projected, { source: withCancelled }), fr, dayLabel)
  assert.ok(!JSON.stringify(model).includes('cancelled-one'))
})

test('alternatives are marked as not confirmed and CP activities are labelled CP with their participants', () => {
  const alternatives = all.filter(item => item.block.alternate).length
  const cps = all.filter(item => item.type === 'cp').length
  assert.ok(alternatives > 0, 'fixture must contain an alternative block')
  assert.ok(cps > 0, 'fixture must contain a CP activity')
  const model = sheetModel(input(all), fr, dayLabel)
  assert.equal(countOf(model, box => box.alternative), alternatives)
  assert.equal(countOf(model, box => box.label.startsWith('CP · ')), cps)
})

test('group lessons carry no repeated label, so "Cours collectif" is never printed per entry', () => {
  const model = sheetModel(input(all), fr, dayLabel)
  assert.ok(boxes(model).every(box => box.label !== 'Cours collectif' && box.label !== 'Group lesson'))
})

test('the printable model carries no skater identifier', () => {
  const model = JSON.stringify(sheetModel(input(all), fr, dayLabel))
  for (const participant of JSON.stringify(fixture).match(/SKA-[A-Za-z0-9-]+/g) ?? [])
    assert.ok(!model.includes(participant), `${participant} must not be printed`)
})

test('unsaved state is stated; no draft or source status is printed', () => {
  const draft = sheetModel(input(all, { week: { ...bundle.week, status: 'draft' }, dirty: true }), fr, dayLabel)
  assert.equal('status' in draft, false)
  assert.equal(draft.unsaved, true)
  const imported = sheetModel(input(all), fr, dayLabel)
  assert.equal(imported.unsaved, false)
})

test('filters are applied as on screen, alone and combined, and the printed scope names them', () => {
  const resource = bundle.resources[0]
  const options = preferences()
  options.filters.resources = new Set([resource.id])
  const model = sheetModel(input(all, { options }), fr, dayLabel)
  assert.ok(model.lanes.every(lane => lane.title === resource.name))
  assert.deepEqual(model.filters, [resource.name])

  options.filters.coaches = new Set([bundle.coaches[0].id])
  const combined = sheetModel(input(all, { options }), fr, dayLabel)
  assert.equal(combined.filters.length, 2)
})

test('an amplitude of fourteen hours prints 24-hour times, simultaneous and short activities in time order', () => {
  const resource = bundle.resources[0].id
  const items = [at(420, 1260, { resource }), at(430, 435, { resource }), at(425, 440, { resource })]
  const model = sheetModel(input(items), fr, dayLabel)
  const cell = model.lanes[0].cells[2]
  assert.deepEqual(cell.map(box => box.time), ['07:00–21:00', '07:05–07:20', '07:10–07:15'])
  assert.equal(cell.length, 3, 'different times never merge')
  for (const box of cell) assert.ok(!/AM|PM/i.test(box.time))
})

test('identical time, label and resource merge into one box, and every activity is kept', () => {
  const resource = bundle.resources[0].id
  const items = [at(600, 660, { resource }), at(600, 660, { resource }), at(600, 660, { resource })]
  const model = sheetModel(input(items), fr, dayLabel)
  const merged = model.lanes[0].cells[2]
  assert.equal(merged.length, 1)
  assert.equal(merged[0].count, 3)
})

test('a dense week of about 150 synthetic activities keeps every activity, time and assignment', () => {
  const resources = bundle.resources.map(r => r.id)
  const items = Array.from({ length: 150 }, (_, i) => at(
    480 + (i % 40) * 15, 480 + (i % 40) * 15 + 30 + (i % 4) * 15,
    { day: i % 7, resource: resources[i % resources.length], type: i % 5 === 0 ? 'cp' : 'group_or_off_ice', label: i % 5 === 0 ? 'Private lesson' : 'Group lesson' }))
  const model = sheetModel(input(items), fr, dayLabel)
  assert.equal(countOf(model, () => true), 150)
  const expected = new Map()
  for (const item of items) {
    const key = [item.day, item.resource, minutes(item.span.start) + '–' + minutes(item.span.end),
      item.type === 'cp' ? 'CP' : ''].join('|')
    expected.set(key, (expected.get(key) ?? 0) + 1)
  }
  model.lanes.forEach(lane => {
    const resource = bundle.resources.find(r => r.name === lane.title).id
    lane.cells.forEach((cell, day) => cell.forEach(box => {
      // A private lesson is never merged: its box covers one activity, so the same
      // key may appear several times. Every expected activity must still be covered.
      const key = [day, resource, box.time, box.label.startsWith('CP ·') ? 'CP' : box.label].join('|')
      const left = expected.get(key)
      assert.ok(left >= box.count, key)
      if (left === box.count) expected.delete(key)
      else expected.set(key, left - box.count)
    }))
  })
  assert.equal(expected.size, 0, 'no expected activity is missing from the sheet')
})

test('a filtered planning with two activities prints exactly those two', () => {
  const resource = bundle.resources[0].id
  const items = [at(540, 600, { resource }), at(660, 720, { resource, day: 4 })]
  const options = preferences()
  options.filters.resources = new Set([resource])
  const model = sheetModel(input(items, { options }), fr, dayLabel)
  assert.equal(countOf(model, () => true), 2)
  assert.equal(model.lanes.length, 1)
})

test('an unset dimension prints nothing, while a missing assignment is stated', () => {
  const resource = bundle.resources[0].id
  const none = at(540, 600, { resource, groups: { state: 'none', ids: [] }, coaches: { state: 'none', ids: [] } })
  const absent = at(660, 720, { resource, groups: { state: 'none', ids: [] }, coaches: { state: 'absent', ids: [] } })
  const model = sheetModel(input([none, absent]), fr, dayLabel)
  const [first, second] = boxes(model)
  assert.deepEqual(first.lines, [])
  assert.equal(second.lines.length, 1)
  assert.ok(second.lines[0].endsWith('Affectation non renseignée'))
})

test('printing never mutates the projected activities or the bundle', () => {
  const beforeItems = structuredClone(all)
  const beforeBundle = structuredClone(bundle)
  const options = preferences()
  options.filters.groups = new Set(bundle.groups.slice(0, 1).map(group => group.id))
  sheetModel(input(all, { options, dirty: true }), fr, dayLabel)
  assert.deepEqual(all, beforeItems)
  assert.deepEqual(bundle, beforeBundle)
})

test('English output keeps the same structure with English labels', () => {
  const model = sheetModel(input(all, { week: { ...bundle.week, status: 'draft' }, locale: 'en-GB' }), en, dayLabel)
  assert.equal(model.title, 'Resource schedules')
  assert.equal(model.titleOne, 'Resource schedule')
  assert.ok(model.lanes.length > 0)
})

test('every new interface string has a French translation', () => {
  for (const key of ['Print or save as PDF', 'Season', 'Issued', 'Alternative, not confirmed',
    'Training schedule', 'Coach schedules', 'Coach schedule', 'Resource schedules', 'Resource schedule', 'Working week', 'Create week', 'Schedule',
    'Cancelled activities are not shown.',
    'Private-lesson participants are shown as first name and initial of the surname.', 'From', 'to', 'Lines read: groups — coaches.', 'Lines read: groups — other coaches.',
    'Assignment not recorded', 'Without resource', 'Without coach', 'Without group',
    'Unlabelled entries are group lessons.'])
    assert.notEqual(fr(key), key, `missing French translation for ${key}`)
})

// Minimal DOM double: only what renderSheet uses. It never parses HTML.
class Node {
  children = []
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  all() { return [this, ...this.children.flatMap(child => child.all?.() ?? [])] }
}

function rendered(model, t) {
  const document = { createElement: tag => Object.assign(new Node(), { tag, textContent: '', className: '' }) }
  return renderSheet(document, { ...model, days: model.days }, t)
}
const tablesOf = sheet => sheet.all().filter(node => node.tag === 'table')
const rowsOf = table => table.children.filter(node => node.tag === 'thead' || node.tag === 'tbody')
  .flatMap(section => section.children)

test('each lane is one table: seven columns, a two-row repeating header, and a body of seven cells', () => {
  const model = sheetModel(input(all), fr, dayLabel)
  const tables = tablesOf(rendered(model, fr))
  assert.equal(tables.length, model.lanes.length)
  for (const [index, table] of tables.entries()) {
    const cols = table.children.find(node => node.tag === 'colgroup').children
    assert.equal(cols.length, 7)
    const thead = table.children.find(node => node.tag === 'thead')
    assert.equal(thead.children.length, 2, 'title row and day row')
    const [titleRow, dayRow] = thead.children
    assert.equal(titleRow.children.length, 1)
    assert.equal(titleRow.children[0].colSpan, 7)
    assert.equal(titleRow.children[0].textContent, model.lanes[index].title)
    assert.equal(dayRow.children.length, 7)
    assert.equal(dayRow.children[0].textContent, 'D0')
    const body = table.children.find(node => node.tag === 'tbody').children
    assert.equal(body.length, 1)
    assert.equal(body[0].children.length, 7, 'body row has exactly seven cells')
  }
})

// Regression: header column N and body cell N must be the same day, so the
// activity of a given date sits under that date.
function assertAligned(dateStart, t) {
  const week = { ...bundle.week, dateStart }
  const dayName = day => {
    const date = new Date(dateStart + 'T00:00:00Z')
    date.setUTCDate(date.getUTCDate() + day)
    return date.toISOString().slice(0, 10)
  }
  const resource = bundle.resources[0].id
  const items = [0, 1, 2, 3, 4, 5, 6].map(day => at(480 + day * 30, 510 + day * 30, { resource, day }))
  const model = sheetModel(input(items, { week }), t, dayName)
  const table = tablesOf(rendered(model, t))[0]
  const [, dayRow] = table.children.find(node => node.tag === 'thead').children
  const body = table.children.find(node => node.tag === 'tbody').children[0].children
  for (let day = 0; day < 7; day++) {
    assert.equal(dayRow.children[day].textContent, dayName(day), `header ${day} on ${dateStart}`)
    const entries = body[day].children.filter(node => node.className?.startsWith('ps-entry'))
    assert.equal(entries.length, 1, `one activity under ${dayName(day)}`)
    const expected = minutes(480 + day * 30)
    assert.ok(entries[0].children[0].textContent.startsWith(expected),
      `activity of day ${day} sits under ${dayName(day)}`)
  }
}

test('every day of the week lines up under its own header, Monday and Sunday included', () => {
  assertAligned(bundle.week.dateStart, fr)
})

test('alignment holds for weeks crossing a month, a year and a leap February', () => {
  assertAligned('2031-12-29', fr)
  assertAligned('2031-02-24', fr)
  assertAligned('2032-02-23', fr)
})

test('a line reads groups — coaches without repeated prefixes, and a missing side is stated', () => {
  const resource = bundle.resources[0].id
  const both = at(540, 600, { resource })
  const coachOnly = at(660, 720, { resource, groups: { state: 'none', ids: [] } })
  const missing = at(780, 840, { resource, groups: { state: 'absent', ids: [] } })
  const model = sheetModel(input([both, coachOnly, missing]), fr, dayLabel)
  const [first, second, third] = boxes(model)
  assert.ok(first.lines[0].includes(' — '))
  assert.ok(!first.lines[0].includes('Groupes:') && !first.lines[0].includes('Groups:'))
  assert.ok(!second.lines[0].includes(' — '))
  assert.ok(third.lines[0].startsWith('Affectation non renseignée — '))
})

test('successive slots without a tone alternate a band class (fallback)', () => {
  // Every listed resource has a tone, so the fallback is exercised on the model directly.
  const resource = bundle.resources[0].id
  const items = [at(420, 480, { resource }), at(480, 540, { resource }), at(540, 600, { resource })]
  const model = sheetModel(input(items), fr, dayLabel)
  const cell = model.lanes[0].cells[2]
  assert.equal(cell.length, 3)
  for (const box of cell) box.tone = null
  const tables = tablesOf(rendered(model, fr))
  const body = tables[0].children.find(node => node.tag === 'tbody').children[0].children
  const classes = body[2].children.filter(node => node.className?.startsWith('ps-entry')).map(node => node.className)
  assert.deepEqual(classes, ['ps-entry ps-band-a', 'ps-entry ps-band-b', 'ps-entry ps-band-a'])
})

test('a resource tone colours its slots in the sheet instead of the alternating bands', () => {
  const resource = bundle.resources[0].id
  const model = sheetModel(input([at(420, 480, { resource })]), fr, dayLabel)
  const tables = tablesOf(rendered(model, fr))
  const body = tables[0].children.find(node => node.tag === 'tbody').children[0].children
  const entry = body[2].children.find(node => node.className?.startsWith('ps-entry'))
  assert.match(entry.className, /ps-tone-[a-z]+/)
  assert.equal(entry.className.includes('ps-band'), false)
})

test('no demonstration mention is printed, the edition date is in the body and the legend explains the line order', () => {
  const model = sheetModel(input(all), fr, dayLabel)
  const sheet = rendered(model, fr)
  const text = sheet.all().map(node => node.textContent ?? '').join('\n')
  assert.doesNotMatch(text, /démonstrateur|demonstrator|non officiel|unofficial|brouillon|draft|imprimé|printed|fuseau|time ?zone|Europe\/Zurich|affichées \d|shown \d|\d+ \/ \d+/i)
  assert.ok(sheet.all().some(node => node.className === 'ps-issued' && node.textContent === 'Édité le 17.12.2026 10:00'))
  assert.ok(!sheet.all().some(node => node.className === 'ps-pagefoot'), 'no fixed footer')
  assert.ok(sheet.all().some(node => node.textContent?.includes('Lignes : groupes — formateurs.')))
})

test('print CSS: real 10 mm page margins, native footer space, no fixed footer, 7.25 pt cell text', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
  const block = css.slice(css.indexOf('@media print{', css.indexOf('Printable weekly sheet'))) + readFileSync(new URL('../print-landscape.css', import.meta.url), 'utf8') // the default @page lives in its own sheet
  const page = block.match(/@page\{size:A4 landscape;margin:([\d.]+)mm ([\d.]+)mm ([\d.]+)mm ([\d.]+)mm;/)
  assert.ok(page, '@page margins are declared on the four sides')
  const [top, right, bottom, left] = page.slice(1).map(Number)
  for (const side of [top, right, left]) assert.ok(side >= 5, 'side margin at least 5 mm')
  assert.ok(bottom >= 12, 'bottom margin leaves room for the native footer')
  assert.doesNotMatch(block, /@bottom-left|Démonstrateur|demonstrator/i, 'no demonstration mention in the page margin')
  assert.match(block, /@bottom-right\{content:counter\(page\) "\/" counter\(pages\)/)
  assert.ok(!/\.ps-sheet\{[^}]*padding/.test(block), 'no compensating padding')
  assert.ok(!/position:fixed/.test(block), 'no fixed footer')
  assert.match(block, /\.ps-entry b\{[^}]*font-size:7\.25pt/)
  assert.match(block, /\.ps-entry span\{[^}]*font-size:7\.25pt/)
  const sizes = [...block.matchAll(/font(?:-size)?:(\d+(?:\.\d+)?)pt/g)].map(match => Number(match[1]))
  const cells = sizes.filter(size => size === 7.25)
  assert.equal(cells.length, 2, 'heading and detail rules use the reduced size')
  assert.ok(sizes.filter(size => size !== 7.25).every(size => size >= 9), 'titles, headers and legends keep their sizes')
})

test('print CSS: tile text is black in every tone, backgrounds and borders are kept, screen styles unchanged', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
  const start = css.indexOf('@media print{', css.indexOf('Printable weekly sheet'))
  const block = css.slice(start, css.indexOf('@media screen', start))
  assert.match(block, /\.ps-entry,\.ps-entry \*\{color:#000\}/, 'every text node inside a tile is black')
  const tones = [...block.matchAll(/\.ps-entry\.ps-tone-([a-z]+)\{([^}]*)\}/g)]
  assert.equal(tones.length, 8)
  for (const [, tone, body] of tones) {
    assert.ok(!/(^|;)color:/.test(body), `${tone}: no tone text colour in print`)
    assert.match(body, new RegExp(`background:var\\(--tone-${tone}-bg\\)`), `${tone}: background kept`)
    assert.match(body, new RegExp(`border-left-color:var\\(--tone-${tone}-accent\\)`), `${tone}: border kept`)
  }
  // The screen palette keeps its coloured text.
  assert.match(css, /\.green\{background:var\(--tone-green-bg\);color:var\(--tone-green-text\)/)
})

// Group view: each page is one group and every tile names only that group, whether the
// session belongs to it alone or is shared. Every coach of the session stays listed.
function groupLanes({ filters = {}, withCoaches = false } = {}) {
  const [first, second] = bundle.groups
  const [coachA, coachB] = bundle.coaches
  const resource = bundle.resources[0].id
  const listed = ids => ({ state: 'listed', ids })
  const coaches = withCoaches ? listed([coachA.id, coachB.id]) : { state: 'none', ids: [] }
  const shared = at(540, 600, { resource, groups: listed([first.id, second.id]), coaches })
  const onlyFirst = at(660, 720, { resource, groups: listed([first.id]), coaches })
  const onlySecond = at(780, 840, { resource, groups: listed([second.id]), coaches })
  const items = [shared, onlyFirst, onlySecond]
  const options = { ...preferences(), view: 'groups' }
  for (const key of Object.keys(filters)) options.filters[key] = new Set(filters[key])
  const before = JSON.stringify(items)
  const model = sheetModel(input(items, { options }), fr, dayLabel)
  const lane = group => model.lanes.find(entry => entry.title === group.name)
  const lines = group => lane(group).cells.flat().flatMap(box => box.lines)
  return { first, second, coachA, coachB, model, lane, lines, mutated: JSON.stringify(items) !== before }
}

// Fixed times of groupLanes(): the shared session, then the session of each group alone.
const sharedTime = '09:00–10:00', firstOnlyTime = '11:00–12:00', secondOnlyTime = '13:00–14:00'
const tileAt = (lane, time) => lane.cells.flat().filter(box => box.time === time)

test('group view: a shared session appears on each page of its groups and names only that page group', () => {
  const { first, second, lane } = groupLanes()
  for (const [group, other] of [[first, second], [second, first]]) {
    const tiles = tileAt(lane(group), sharedTime)
    assert.equal(tiles.length, 1, `the shared session is on the ${group.name} page`)
    assert.deepEqual(tiles[0].lines, [], 'the group is the page title, not repeated in the tile')
    assert.ok(!JSON.stringify(lane(group)).includes(other.name), `${other.name} is not named on the ${group.name} page`)
  }
})

test('group view: a single-group session stays on its own group page only, and names that group', () => {
  const { first, second, lane } = groupLanes()
  assert.deepEqual(tileAt(lane(first), firstOnlyTime).map(box => box.lines), [[]])
  assert.deepEqual(tileAt(lane(second), secondOnlyTime).map(box => box.lines), [[]])
  assert.equal(tileAt(lane(first), secondOnlyTime).length, 0)
  assert.equal(tileAt(lane(second), firstOnlyTime).length, 0)
})

test('group view: every coach of a shared session stays listed beside the page group', () => {
  const { first, second, coachA, coachB, lines } = groupLanes({ withCoaches: true })
  for (const group of [first, second]) {
    assert.deepEqual(lines(group), Array(2).fill(`${coachA.name}, ${coachB.name}`))
  }
})

test('group view: a group filter prints only the sessions of that group', () => {
  const { first, model, lane, lines } = groupLanes({ filters: { groups: [bundle.groups[0].id] } })
  assert.deepEqual(model.lanes.map(entry => entry.title), [first.name])
  assert.equal(lane(first).cells.flat().length, 2, 'the session of the other group is excluded')
  assert.deepEqual(lines(first), [])
})

test('group view: a session without group keeps its recorded state and the source items are not mutated', () => {
  const { mutated } = groupLanes({ withCoaches: true })
  assert.equal(mutated, false)
  const resource = bundle.resources[0].id
  const none = at(540, 600, { resource, groups: { state: 'none', ids: [] }, coaches: { state: 'none', ids: [] } })
  const absent = at(660, 720, { resource, groups: { state: 'absent', ids: [] }, coaches: { state: 'none', ids: [] } })
  const options = { ...preferences(), view: 'groups' }
  const model = sheetModel(input([none, absent], { options }), fr, dayLabel)
  assert.deepEqual(model.lanes.map(entry => entry.title), [fr('Without group')])
  // "Without group" already says it: the same words are not repeated in the tile.
  assert.deepEqual(boxes(model).flatMap(box => box.lines), [])
  // A distinct fact stays: an invalid source entry, and the coaches of the session.
  const invalid = at(720, 780, { resource, groups: { state: 'invalid', ids: [] }, coaches: { state: 'listed', ids: [bundle.coaches[0].id] } })
  const kept = sheetModel(input([invalid], { options }), fr, dayLabel)
  assert.deepEqual(boxes(kept).flatMap(box => box.lines), [`${fr('Invalid in source')} — ${bundle.coaches[0].name}`])
  // Another dimension keeps its own statement: a coach lane without group information elsewhere.
  const coachView = sheetModel(input([absent], { options: { ...preferences(), view: 'coaches' } }), fr, dayLabel)
  assert.deepEqual(boxes(coachView).flatMap(box => box.lines), [fr('Assignment not recorded')])
})

test('coach view is unchanged: all groups of a session are listed and every coach is kept', () => {
  const [first, second] = bundle.groups
  const [coachA, coachB] = bundle.coaches
  const resource = bundle.resources[0].id
  const listed = ids => ({ state: 'listed', ids })
  const shared = at(540, 600, { resource, groups: listed([first.id, second.id]), coaches: listed([coachA.id, coachB.id]) })
  const options = { ...preferences(), view: 'coaches' }
  const model = sheetModel(input([shared], { options }), fr, dayLabel)
  assert.deepEqual(model.lanes.map(entry => entry.title).sort(), [coachA.name, coachB.name].sort())
  // Each coach's page is titled with the coach: the other coach is listed, not the page's own.
  const other = { [coachA.name]: coachB.name, [coachB.name]: coachA.name }
  for (const lane of model.lanes) assert.deepEqual(lane.cells.flat().flatMap(box => box.lines), [`${first.name}, ${second.name} — ${other[lane.title]}`])
})

// Coach view (sheetModel with view "coaches"): a session with several coaches lists all of them on
// each coach's page, the page's own coach included. The individual coach sheets built by coachSheets
// are covered by coach-batch.test.mjs.
function coachLanes({ filters = {} } = {}) {
  const [first, second] = bundle.coaches
  const resource = bundle.resources[0].id
  const none = { state: 'none', ids: [] }
  const listed = ids => ({ state: 'listed', ids })
  const shared = at(540, 600, { resource, groups: none, coaches: listed([first.id, second.id]) })
  const onlyFirst = at(660, 720, { resource, groups: none, coaches: listed([first.id]) })
  const onlySecond = at(780, 840, { resource, groups: none, coaches: listed([second.id]) })
  const options = { ...preferences(), view: 'coaches' }
  for (const key of Object.keys(filters)) options.filters[key] = new Set(filters[key])
  const model = sheetModel(input([shared, onlyFirst, onlySecond], { options }), fr, dayLabel)
  const lane = coach => model.lanes.find(entry => entry.title === coach.name)
  const lines = coach => lane(coach).cells.flat().map(box => box.lines)
  return { first, second, model, lane, lines }
}

test('coach view: a multi-coach session lists the co-coaches on each page, not the page coach it is titled with', () => {
  const { first, second, lines } = coachLanes()
  assert.ok(lines(first).some(entry => entry.includes(second.name) && !entry.includes(first.name)))
  assert.ok(lines(second).some(entry => entry.includes(first.name) && !entry.includes(second.name)))
})

test('coach view: a single-coach session stays unrepeated and each page holds only its own sessions', () => {
  const { first, second, lane, lines } = coachLanes()
  for (const coach of [first, second]) {
    assert.equal(lane(coach).cells.flat().length, 2, 'one shared and one single-coach session')
    assert.equal(lines(coach).filter(entry => entry.length === 0).length, 1, 'the single-coach session adds no repeated coach')
  }
})

test('coach view: a coach filter prints only that coach sessions, shared ones with all their coaches', () => {
  const { first, second, model, lane, lines } = coachLanes({ filters: { coaches: [bundle.coaches[0].id] } })
  assert.deepEqual(model.lanes.map(entry => entry.title), [first.name])
  assert.equal(lane(first).cells.flat().length, 2, 'the session of the other coach is excluded')
  assert.ok(lines(first).some(entry => entry.includes(second.name)), 'the co-coach stays listed')
  assert.ok(lines(first).every(entry => !entry.includes(first.name)), 'the page coach is not repeated')
})

test('the PDF legend no longer carries the observed-schedules sentence; the web page keeps it', async () => {
  const { readFileSync } = await import('node:fs')
  const sheet = rendered(sheetModel(input(all), fr, dayLabel), fr)
  const text = sheet.all().map(node => node.textContent ?? '').join(' ')
  assert.ok(!text.includes('ne confirment ni les allocations'))
  assert.ok(text.includes('Lignes : groupes — formateurs.'))
  assert.match(readFileSync(new URL('../view.js', import.meta.url), 'utf8'), /Observed schedules do not confirm/)
})

test('print CSS: the legend is set 8 pt below the table, with a selector that beats the paragraph reset; tile tones are slightly more saturated, black text stays above 15:1', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
  assert.match(css, /\.ps-sheet p\.ps-foot\{margin-top:8pt/)
  assert.ok(css.indexOf('.ps-sheet p{margin:0 0 2pt') < css.indexOf('.ps-sheet p.ps-foot'))
  const channel = value => { const v = value / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
  const luminance = hex => [1, 3, 5].map(i => channel(parseInt(hex.slice(i, i + 2), 16))).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
  const tones = [...css.matchAll(/--tone-(\w+)-bg:(#[0-9a-f]{6})/g)]
  assert.equal(tones.length, 8)
  for (const [, name, bg] of tones) assert.ok((luminance(bg) + 0.05) / 0.05 > 15, `${name} keeps a contrast above 15:1 with black`)
})

test('the line-order sentence follows the view: none for groups, "other coaches" for coaches, the full pair for resources', () => {
  const legend = view => rendered(sheetModel(input(all, { options: { ...preferences(), view } }), fr, dayLabel), fr)
    .all().find(node => node.className === 'ps-foot').textContent
  assert.ok(!legend('groups').includes('Lignes :'))
  assert.ok(legend('coaches').includes('Lignes : groupes — autres formateurs.'))
  assert.ok(legend('resources').includes('Lignes : groupes — formateurs.'))
  assert.ok(legend('groups').startsWith('Sans mention : cours collectif.'), 'no leading space')
})
