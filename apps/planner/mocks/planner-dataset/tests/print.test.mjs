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
const dayLabel = day => 'D' + day

// Same input shape as show(): projected items, lists, filters and the draft flag.
function input(items, { week = bundle.week, options = preferences(), dirty = false, source = bundle } = {}) {
  return {
    week, season: source.season, timezone: source.timezone, all: items, options,
    lists: choices(items, source, source.resources), resources: source.resources,
    dirty, printedAt: '17.12.2026 10:00'
  }
}

// Projection of one activity, reused to build precise scenarios.
const base = all[0]
const at = (start, end, extra = {}) => ({ ...base, day: 2, span: { start, end }, timeSource: 'activity', ...extra })

test('title keeps the recorded seasonal code, the season and the Monday to Sunday dates', () => {
  const model = sheetModel(input(all), fr, dayLabel)
  assert.equal(model.title, 'Semaine saisonnière ' + bundle.week.code)
  assert.equal(model.season, bundle.season)
  assert.equal(model.dateStart, bundle.week.dateStart)
  assert.equal(model.dateEnd, '2032-03-07')
  assert.equal(model.days.length, 7)
})

test('end date is start plus six days across a month and a year boundary', () => {
  const crossYear = { ...bundle.week, dateStart: '2031-12-29' }
  assert.equal(sheetModel(input(all, { week: crossYear }), fr, dayLabel).dateEnd, '2032-01-04')
  const leapMonth = { ...bundle.week, dateStart: '2032-02-23' }
  assert.equal(sheetModel(input(all, { week: leapMonth }), fr, dayLabel).dateEnd, '2032-02-29')
  const plainMonth = { ...bundle.week, dateStart: '2031-02-23' }
  assert.equal(sheetModel(input(all, { week: plainMonth }), fr, dayLabel).dateEnd, '2031-03-01')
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
  const alternate = all.find(item => item.block.alternate)
  const cp = all.find(item => item.type === 'cp')
  assert.ok(alternate, 'fixture must contain an alternative block')
  assert.ok(cp, 'fixture must contain a CP activity')
  const entries = sheetModel(input(all), fr, dayLabel).rows.flatMap(row => row.cells.flat())
  const alternatives = entries.filter(entry => entry.alternative)
  assert.equal(alternatives.length, all.filter(item => item.block.alternate).length)
  assert.equal(entries.filter(entry => entry.label === 'CP').length, all.filter(item => item.type === 'cp').length)
  assert.equal(alternate.label !== undefined, true)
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
  assert.ok(model.rows.every(row => row.title === resource.name))
  assert.deepEqual(model.filters, [resource.name])

  const coach = bundle.coaches[0]
  options.filters.coaches = new Set([coach.id])
  const combined = sheetModel(input(all, { options }), fr, dayLabel)
  assert.equal(combined.shown, filterItems(all, options.filters).length)
  assert.equal(combined.filters.length, 2)
})

test('long days in an amplitude of fourteen hours print 24-hour times, with simultaneous and short activities in time order', () => {
  const resource = bundle.resources[0].id
  const items = [at(420, 1260, { resource }), at(430, 435, { resource }), at(425, 440, { resource })]
  const model = sheetModel(input(items), fr, dayLabel)
  const cell = model.rows[0].cells[2]
  assert.deepEqual(cell.map(entry => entry.time), ['07:00–21:00', '07:05–07:20', '07:10–07:15'])
  assert.equal(cell[0].duration, '840′')
  for (const entry of cell) assert.ok(!/AM|PM/i.test(entry.time))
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
  const en = key => translate('en', key)
  const model = sheetModel(input(all, { week: { ...bundle.week, status: 'draft' } }), en, dayLabel)
  assert.equal(model.status, 'Draft')
  assert.equal(model.view, 'Resources')
  assert.ok(model.rows.length > 0)
})

test('every new interface string has a French translation', () => {
  for (const key of ['Print or save as PDF', 'Season', 'Printed', 'Alternative, not confirmed',
    'Only the current view and filters are printed.', 'Cancelled activities are not shown.',
    'Individual participants are not shown.', 'Imported source, not a draft'])
    assert.notEqual(fr(key), key, `missing French translation for ${key}`)
})

// Minimal DOM double: only what renderSheet uses. It never parses HTML.
class Node {
  children = []
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  all() { return [this, ...this.children.flatMap(child => child.all?.() ?? [])] }
}

test('rendered sheet has a repeating header row with the lane column and seven days', () => {
  const document = { createElement: tag => Object.assign(new Node(), { tag, textContent: '' }) }
  const model = sheetModel(input(all), fr, dayLabel)
  const sheet = renderSheet(document, model, fr)
  const nodes = sheet.all()
  const table = nodes.find(node => node.tag === 'table')
  const head = table.children[0].children[0]
  assert.equal(head.children.length, 8)
  assert.equal(head.children[1].textContent, 'D0')
  assert.equal(nodes.filter(node => node.tag === 'div' && node.className.startsWith('entry')).length,
    model.rows.reduce((sum, row) => sum + row.cells.flat().length, 0))
  assert.ok(nodes.some(node => node.textContent === model.title))
})
