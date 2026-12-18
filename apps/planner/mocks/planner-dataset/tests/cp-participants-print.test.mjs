import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPayloads } from '../server.mjs'
import { freezeSource, project } from '../adapter.js'
import { choices, preferences } from '../consultation.js'
import { coachSheets, renderSheet, sheetModel } from '../print.js'
import { translate } from '../i18n.js'

// Synthetic payloads only. Display labels below are invented for these tests.
const built = buildPayloads()
const bundle = freezeSource(JSON.parse(built.weeks.get('SYN-A')))
const all = project(bundle)
const fr = key => translate('fr', key)
const en = key => translate('en', key)
const dayLabel = day => 'D' + day
const RES = bundle.resources[0].id

// Roster: display forms only. SKA-1 and SKA-3 are homonyms with distinct identifiers.
const skaters = new Map([['SKA-1', 'Alice M.'], ['SKA-2', 'Lucas B.'], ['SKA-3', 'Alice M.']])
const coaches = new Map([['COA-1', 'Coach Sun'], ['COA-2', 'Coach Moon']])
const lists = { ...choices(all, bundle, bundle.resources), coaches, skaters }
const inputOf = (items, extra = {}) => ({
  week: bundle.week, season: bundle.season, timezone: bundle.timezone, all: items,
  options: preferences(), lists, resources: bundle.resources, dirty: false, locale: 'fr-CH', printedAt: '18.12.2026 10:00', ...extra
})
const boxes = model => model.lanes.flatMap(lane => lane.cells.flat())
const labelsOf = model => boxes(model).map(box => box.label)

// Private lesson with explicit participants, coaches and comment. Nothing is shared with other tests.
const cp = (start, end, { coachIds = ['COA-1'], participants, comment, day = 2, resource = RES } = {}) => ({
  ...all[0], type: 'cp', subtype: null, label: 'Private lesson', day, resource,
  span: { start, end }, timeSource: 'activity',
  block: { id: 'B-CP', alternate: false, size: 1 }, uncertainties: [],
  comment,
  coaches: { state: 'listed', ids: coachIds },
  groups: { state: 'none', ids: [] },
  participants: participants === undefined ? { state: 'absent', items: [] } : { state: 'listed', items: participants }
})
const listed = skaterId => ({ skaterId, status: 'listed' })

// Minimal DOM double, enough for renderSheet.
class N {
  constructor(tag) { this.tag = tag; this.children = []; this.className = '' }
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  nodes() { return [this, ...this.children.flatMap(child => child.nodes())] }
}
const doc = { createElement: tag => new N(tag) }
const texts = node => node.nodes().map(n => n.textContent).filter(Boolean).join(' ')

test('1. a private lesson with one identified participant prints "CP · Alice M."', () => {
  const model = sheetModel(inputOf([cp(540, 600, { participants: [listed('SKA-1')] })]), fr, dayLabel)
  assert.deepEqual(labelsOf(model), ['CP · Alice M.'])
})

test('2. several participants are all printed, in their recorded order', () => {
  const model = sheetModel(inputOf([cp(540, 600, { participants: [listed('SKA-1'), listed('SKA-2')] })]), fr, dayLabel)
  assert.deepEqual(labelsOf(model), ['CP · Alice M., Lucas B.'])
})

test('3. unidentified and uncertain participants keep "?" and the existing uncertainty marker', () => {
  const unknownSecond = sheetModel(inputOf([cp(540, 600, {
    participants: [listed('SKA-1'), { skaterId: null, status: 'unknown' }] })]), fr, dayLabel)
  assert.deepEqual(labelsOf(unknownSecond), ['CP · Alice M., ?'])
  const ambiguous = sheetModel(inputOf([cp(540, 600, { participants: [{ skaterId: 'SKA-2', status: 'ambiguous' }] })]), fr, dayLabel)
  assert.deepEqual(labelsOf(ambiguous), ['CP · Lucas B. ?'])
  const absent = sheetModel(inputOf([cp(540, 600)]), fr, dayLabel)
  assert.deepEqual(labelsOf(absent), ['CP · ?'], 'missing participant data is never a free slot')
})

test('4. an aggregate with two coaches and two participants keeps each pair apart', () => {
  const items = [
    cp(540, 600, { coachIds: ['COA-1'], participants: [listed('SKA-1')] }),
    cp(540, 600, { coachIds: ['COA-2'], participants: [listed('SKA-2')] })
  ]
  const model = sheetModel(inputOf(items), fr, dayLabel)
  const found = boxes(model).filter(box => box.label.startsWith('CP ·'))
  assert.equal(found.length, 2, 'private lessons are never merged')
  const alice = found.find(box => box.label === 'CP · Alice M.')
  const lucas = found.find(box => box.label === 'CP · Lucas B.')
  assert.deepEqual(alice.lines, ['Coach Sun'])
  assert.deepEqual(lucas.lines, ['Coach Moon'])
})

test('5. a private lesson shared by two coaches prints once, with both coaches and the participant', () => {
  const model = sheetModel(inputOf([cp(540, 600, { coachIds: ['COA-1', 'COA-2'], participants: [listed('SKA-1')] })]), fr, dayLabel)
  const found = boxes(model).filter(box => box.label.startsWith('CP ·'))
  assert.equal(found.length, 1)
  assert.equal(found[0].count, 1)
  assert.deepEqual(found[0].lines, ['Coach Sun, Coach Moon'])
})

test('6. homonyms with distinct identifiers are not merged and never show identifiers', () => {
  const items = [
    cp(540, 600, { coachIds: ['COA-1'], participants: [listed('SKA-1')] }),
    cp(540, 600, { coachIds: ['COA-1'], participants: [listed('SKA-3')] })
  ]
  const model = sheetModel(inputOf(items), fr, dayLabel)
  const found = boxes(model).filter(box => box.label === 'CP · Alice M.')
  assert.equal(found.length, 2, 'same display label, two separate boxes')
  assert.equal(JSON.stringify(model).includes('SKA-'), false)
})

test('7. group lessons are unchanged: no participant label and no name is printed', () => {
  const group = { ...cp(540, 600, { participants: [listed('SKA-1')] }), type: 'group_or_off_ice', subtype: null, label: 'Group lesson' }
  const model = sheetModel(inputOf([group]), fr, dayLabel)
  assert.deepEqual(labelsOf(model), [''])
  assert.equal(JSON.stringify(model).includes('Alice M.'), false)
})

test('8. planning comments are never printed, whether or not participants are known', () => {
  const absent = sheetModel(inputOf([cp(540, 600, { comment: 'Note XYZ' })]), fr, dayLabel)
  assert.deepEqual(labelsOf(absent), ['CP · ?'])
  const listedOne = sheetModel(inputOf([cp(540, 600, { participants: [listed('SKA-1')], comment: 'Note XYZ' })]), fr, dayLabel)
  assert.deepEqual(labelsOf(listedOne), ['CP · Alice M.'])
  assert.equal(JSON.stringify([absent, listedOne]).includes('XYZ'), false)
})

test('9. no technical identifier is printed, and without a roster a participant reads as unknown', () => {
  const items = [cp(540, 600, { participants: [listed('SKA-1')] })]
  const withRoster = JSON.stringify(sheetModel(inputOf(items), fr, dayLabel))
  assert.equal(withRoster.includes('SKA-1'), false)
  const noRoster = sheetModel(inputOf(items, { lists: { ...lists, skaters: undefined } }), fr, dayLabel)
  assert.deepEqual(labelsOf(noRoster), ['CP · Patineur inconnu'])
  assert.equal(JSON.stringify(noRoster).includes('SKA-1'), false)
})

test('10. the filtered export shows the participants of the filtered coach only', () => {
  const items = [
    cp(540, 600, { coachIds: ['COA-1'], participants: [listed('SKA-1')] }),
    cp(660, 720, { coachIds: ['COA-2'], participants: [listed('SKA-2')] })
  ]
  const options = preferences()
  options.filters.coaches = new Set(['COA-2'])
  const model = sheetModel(inputOf(items, { options }), fr, dayLabel)
  assert.deepEqual(labelsOf(model), ['CP · Lucas B.'])
})

test('11. the all-coaches export prints each coach with its own participants and no identifier', () => {
  const items = [
    cp(540, 600, { coachIds: ['COA-1'], participants: [listed('SKA-1')], comment: 'Note XYZ' }),
    cp(660, 720, { coachIds: ['COA-2'], participants: [listed('SKA-2')] })
  ]
  const sections = coachSheets(inputOf(items), fr, dayLabel)
  const sunSection = sections.find(section => section.coach.id === 'COA-1')
  const moonSection = sections.find(section => section.coach.id === 'COA-2')
  const sun = texts(renderSheet(doc, sunSection, fr))
  const moon = texts(renderSheet(doc, moonSection, fr))
  assert.ok(sun.includes('CP · Alice M.') && !sun.includes('Lucas B.'))
  assert.ok(moon.includes('CP · Lucas B.') && !moon.includes('Alice M.'))
  assert.equal((sun + moon).includes('SKA-'), false)
  assert.equal((sun + moon).includes('XYZ'), false)
})

test('12. French and English labels and the legend read correctly', () => {
  const freeItem = cp(540, 600, { participants: [{ skaterId: null, status: 'free' }] })
  assert.deepEqual(labelsOf(sheetModel(inputOf([freeItem]), fr, dayLabel)), ['CP · Libre'])
  assert.deepEqual(labelsOf(sheetModel(inputOf([freeItem]), en, dayLabel)), ['CP · Free'])
  const legend = 'Les participants aux cours privés sont affichés sous la forme prénom et initiale du nom.'
  assert.equal(fr('Private-lesson participants are shown as first name and initial of the surname.'), legend)
  assert.equal(en('Private-lesson participants are shown as first name and initial of the surname.'),
    'Private-lesson participants are shown as first name and initial of the surname.')
  const sheet = texts(renderSheet(doc, sheetModel(inputOf([freeItem]), fr, dayLabel), fr))
  assert.ok(sheet.includes(legend))
  assert.equal(sheet.includes('Aucun participant individuel'), false)
})

test('13. building the models never mutates the activities, options or lists', () => {
  const items = [
    cp(540, 600, { coachIds: ['COA-1'], participants: [listed('SKA-1')], comment: 'Note' }),
    cp(540, 600, { coachIds: ['COA-2'], participants: [listed('SKA-2')] })
  ]
  const input = inputOf(items)
  const before = JSON.stringify({ items, options: input.options, coaches: [...coaches], skaters: [...skaters] })
  sheetModel(input, fr, dayLabel)
  coachSheets(input, fr, dayLabel)
  assert.equal(JSON.stringify({ items, options: input.options, coaches: [...coaches], skaters: [...skaters] }), before)
})
