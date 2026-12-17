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

test('title keeps the recorded seasonal code and the period is written out in French', () => {
  const model = sheetModel(input(all), fr, dayLabel)
  assert.equal(model.title, 'Semaine saisonnière ' + bundle.week.code)
  assert.equal(model.season, bundle.season)
  assert.equal(model.period, 'Du 1 au 7 mars 2032')
  assert.equal(model.days.length, 7)
})

test('period spans a year and a month boundary, with leap years handled by the calendar', () => {
  const period = dateStart => sheetModel(input(all, { week: { ...bundle.week, dateStart } }), fr, dayLabel).period
  assert.equal(period('2031-12-29'), 'Du 29 décembre 2031 au 4 janvier 2032')
  assert.equal(period('2032-02-23'), 'Du 23 au 29 février 2032')
  assert.equal(period('2031-02-23'), 'Du 23 février au 1 mars 2031')
})

test('English period reads from and to', () => {
  const model = sheetModel(input(all, { locale: 'en-GB' }), en, dayLabel)
  assert.equal(model.period, 'From 1 to 7 March 2032')
})

test('cancelled activities are excluded by the projection and never printed', () => {
  const withCancelled = structuredClone(bundle)
  withCancelled.activities = [...all.map(item => ({ ...item, cancelled: false })),
    { ...all[0], id: 'cancelled-one', cancelled: true }]
  const projected = project(withCancelled)
  const model = sheetModel(input(projected, { source: withCancelled }), fr, dayLabel)
  assert.equal(model.total, all.length)
  assert.ok(!JSON.stringify(model).includes('cancelled-one'))
})

test('alternatives are marked as not confirmed and CP activities are labelled CP', () => {
  const alternatives = all.filter(item => item.block.alternate).length
  const cps = all.filter(item => item.type === 'cp').length
  assert.ok(alternatives > 0, 'fixture must contain an alternative block')
  assert.ok(cps > 0, 'fixture must contain a CP activity')
  const model = sheetModel(input(all), fr, dayLabel)
  assert.equal(countOf(model, box => box.alternative), alternatives)
  assert.equal(countOf(model, box => box.label === 'CP'), cps)
})

test('group lessons carry no repeated label, so "Cours collectif" is never printed per entry', () => {
  const model = sheetModel(input(all), fr, dayLabel)
  assert.ok(boxes(model).every(box => box.label !== 'Cours collectif' && box.label !== 'Group lesson'))
})

test('no individual participant is included in the printable model', () => {
  const model = JSON.stringify(sheetModel(input(all), fr, dayLabel))
  for (const participant of JSON.stringify(fixture).match(/SKA-[A-Za-z0-9-]+/g) ?? [])
    assert.ok(!model.includes(participant), `${participant} must not be printed`)
})

test('draft and unsaved state are stated explicitly', () => {
  const draft = sheetModel(input(all, { week: { ...bundle.week, status: 'draft' }, dirty: true }), fr, dayLabel)
  assert.equal(draft.status, 'Brouillon')
  assert.equal(draft.unsaved, true)
  const imported = sheetModel(input(all), fr, dayLabel)
  assert.equal(imported.status, fr('Imported source, not a draft'))
  assert.equal(imported.unsaved, false)
})

test('filters are applied as on screen, alone and combined, and the printed scope names them', () => {
  const resource = bundle.resources[0]
  const options = preferences()
  options.filters.resources = new Set([resource.id])
  const model = sheetModel(input(all, { options }), fr, dayLabel)
  assert.equal(model.shown, filterItems(all, options.filters).length)
  assert.ok(model.lanes.every(lane => lane.title === resource.name))
  assert.deepEqual(model.filters, [resource.name])

  options.filters.coaches = new Set([bundle.coaches[0].id])
  const combined = sheetModel(input(all, { options }), fr, dayLabel)
  assert.equal(combined.shown, filterItems(all, options.filters).length)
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
  assert.equal(model.shown, 150)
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
      const key = [day, resource, box.time, box.label].join('|')
      assert.equal(expected.get(key), box.count, key)
      expected.delete(key)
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
  assert.equal(model.shown, 2)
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
  assert.equal(model.status, 'Draft')
  assert.equal(model.view, 'Resources')
  assert.ok(model.lanes.length > 0)
})

test('every new interface string has a French translation', () => {
  for (const key of ['Print or save as PDF', 'Season', 'Printed', 'Alternative, not confirmed',
    'Only the current view and filters are printed.', 'Cancelled activities are not shown.',
    'Individual participants are not shown.', 'Imported source, not a draft', 'From', 'to',
    'Assignment not recorded', 'Without resource', 'Without coach', 'Without group',
    'Unlabelled entries are group lessons.', 'Unofficial demonstrator. This sheet is not an official planning.'])
    assert.notEqual(fr(key), key, `missing French translation for ${key}`)
})

// Minimal DOM double: only what renderSheet uses. It never parses HTML.
class Node {
  children = []
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  all() { return [this, ...this.children.flatMap(child => child.all?.() ?? [])] }
}

test('each lane is its own table with a repeating header that carries the lane title and seven days', () => {
  const document = { createElement: tag => Object.assign(new Node(), { tag, textContent: '', className: '' }) }
  const model = sheetModel(input(all), fr, dayLabel)
  const sheet = renderSheet(document, model, fr)
  const tables = sheet.all().filter(node => node.tag === 'table')
  assert.equal(tables.length, model.lanes.length)
  for (const [index, table] of tables.entries()) {
    const headRow = table.children[0].children[0]
    assert.equal(headRow.children.length, 8)
    assert.equal(headRow.children[0].textContent, model.lanes[index].title)
    assert.equal(headRow.children[0].className, 'ps-lane-title')
    assert.equal(headRow.children[1].textContent, 'D0')
  }
  const entries = sheet.all().filter(node => node.className?.startsWith('ps-entry'))
  assert.equal(entries.length, boxes(model).length)
  assert.ok(sheet.all().some(node => node.textContent === model.title))
})
