import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPayloads } from '../server.mjs'
import { freezeSource, project } from '../adapter.js'
import { choices, preferences } from '../consultation.js'
import { coachSheets, printCoachSheets, activeCoaches, renderSheet } from '../print.js'
import { printMenu } from '../print-menu.js'
import { translate } from '../i18n.js'

// Synthetic payloads only. Items are projected exactly as the browser receives them.
const built = buildPayloads()
const bundle = freezeSource(JSON.parse(built.weeks.get('SYN-A')))
const all = project(bundle)
const fr = key => translate('fr', key)
const en = key => translate('en', key)
const dayLabel = day => 'D' + day

const names = new Map([['COA-1', 'Coach Sun'], ['COA-2', 'Coach Moon'], ['COA-3', 'Coach Ada']])
const lists = { ...choices(all, bundle, bundle.resources), coaches: names }
const withCoaches = (item, ids, extra = {}) => ({ ...structuredClone(item), coaches: { state: ids.length ? 'listed' : 'absent', ids }, ...extra })
const inputOf = (items, extra = {}) => ({
  week: bundle.week, season: bundle.season, timezone: bundle.timezone, all: items,
  options: preferences(), lists, resources: bundle.resources, dirty: false, locale: 'fr-CH', printedAt: '18.12.2026 10:00', ...extra
})
const boxes = model => model.lanes.flatMap(lane => lane.cells.flat())
const countOf = model => boxes(model).reduce((sum, box) => sum + box.count, 0)
const texts = node => node.nodes().map(n => n.textContent).filter(Boolean)

// Minimal DOM double: enough for renderSheet and printCoachSheets.
class N {
  constructor(tag) { this.tag = tag; this.children = []; this.className = '' }
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  nodes() { return [this, ...this.children.flatMap(child => child.nodes())] }
}
const doc = { createElement: tag => new N(tag) }

// Scenario: A and C are with COA-1, B and C with COA-2 (C is shared), COA-3 only on a cancelled
// activity, and N has no coach at all.
const A = withCoaches(all[0], ['COA-1'], { day: 0 })
const B = withCoaches(all[1], ['COA-2'], { day: 1 })
const C = withCoaches(all[2], ['COA-1', 'COA-2'], { day: 2 })
const X = withCoaches(all[3], ['COA-3'], { cancelled: true })
const NONE = withCoaches(all[4], [], {})
const scenario = [A, B, C, X, NONE]

test('active coaches are those with a non-cancelled activity, ordered alphabetically by name', () => {
  const sections = coachSheets(inputOf(scenario), fr, dayLabel)
  assert.deepEqual(sections.map(s => s.coach.id), ['COA-2', 'COA-1'])
  assert.deepEqual(activeCoaches(scenario, names, 'fr-CH').map(c => c.id), ['COA-2', 'COA-1'])
})

test('a cancelled-only coach and an activity without coach never appear in any section', () => {
  const sections = coachSheets(inputOf(scenario), fr, dayLabel)
  assert.equal(sections.some(s => s.coach.id === 'COA-3'), false)
  // Only A, B and C are printed: four coach assignments in total, C counted once per coach.
  assert.equal(sections.reduce((sum, s) => sum + countOf(s), 0), 4)
})

test('a shared activity appears once in each coach section', () => {
  const sections = coachSheets(inputOf(scenario), fr, dayLabel)
  const perCoach = Object.fromEntries(sections.map(s => [s.coach.id, countOf(s)]))
  assert.deepEqual(perCoach, { 'COA-1': 2, 'COA-2': 2 })
})

test('day, view and filters of the screen are not applied to coach sheets', () => {
  const plain = coachSheets(inputOf(scenario), fr, dayLabel)
  const filtered = coachSheets(inputOf(scenario, {
    options: { ...preferences(), view: 'resources', filters: { ...preferences().filters, resources: new Set([A.resource]), coaches: new Set(['COA-9']) } }
  }), fr, dayLabel)
  assert.equal(JSON.stringify(filtered), JSON.stringify(plain))
})

test('a week without active coach yields no section', () => {
  assert.deepEqual(coachSheets(inputOf([NONE, X]), fr, dayLabel), [])
})

test('identical names keep distinct sections, labelled with their identifiers', () => {
  const homonyms = new Map([['COA-1', 'Coach Sun'], ['COA-3', 'Coach Sun'], ['COA-2', 'Coach Moon']])
  const items = [A, withCoaches(all[3], ['COA-3'], { day: 3 }), B]
  const sections = coachSheets(inputOf(items, { lists: { ...lists, coaches: homonyms } }), fr, dayLabel)
  const labels = sections.map(s => s.coach.label)
  assert.equal(new Set(labels).size, labels.length)
  assert.ok(labels.includes('Coach Sun (COA-1)') && labels.includes('Coach Sun (COA-3)'))
  assert.ok(labels.includes('Coach Moon'))
})

test('building coach sheets never mutates the activities, options or lists', () => {
  const items = structuredClone(scenario)
  const options = preferences()
  const before = JSON.stringify([items, options, lists.coaches.size])
  coachSheets(inputOf(items, { options }), fr, dayLabel)
  assert.equal(JSON.stringify([items, options, lists.coaches.size]), before)
})

test('each coach starts on a new page; the first sheet does not break', () => {
  const models = coachSheets(inputOf(scenario), fr, dayLabel)
  const host = new N('div')
  let prints = 0
  globalThis.print = () => { prints += 1 }
  try { printCoachSheets(doc, host, models, fr) } finally { delete globalThis.print }
  assert.equal(prints, 1, 'the print dialog opens once for the whole document')
  assert.equal(host.children.length, models.length)
  assert.equal(host.children[0].className.includes('ps-break'), false)
  assert.equal(host.children[1].className.includes('ps-break'), true)
})

test('the coach is the page title, with the context, the seasonal code and the dates, in the repeating header', () => {
  const [model] = coachSheets(inputOf([A]), fr, dayLabel)
  const sheet = renderSheet(doc, model, fr)
  const table = sheet.nodes().find(n => n.tag === 'table')
  const header = table.nodes().find(n => n.tag === 'thead')
  const text = header.nodes().map(n => n.textContent)
  assert.equal(header.nodes().filter(n => n.tag === 'h1').map(n => n.textContent).join(), model.coach.label)
  assert.ok(text.includes('Planning du formateur'))
  assert.ok(text.includes(model.reference))
  assert.equal(sheet.nodes().filter(n => n.tag === 'h1').length, 1, 'printed once: no separate head outside the table')
  assert.equal(sheet.nodes().some(n => n.className === 'ps-meta'), false)
})

test('coach sheets and compact sheets carry the same legend, without a scope sentence', () => {
  const [model] = coachSheets(inputOf([A]), en, dayLabel)
  const footer = texts(renderSheet(doc, model, en)).join(' ')
  assert.ok(footer.includes('Cancelled activities are not shown.'))
  assert.equal(footer.includes('Only the current view and filters are printed.'), false)
  assert.equal(footer.includes('This sheet covers the whole week for one coach.'), false)
})

test('no identifier or planning comment reaches the coach sheets; participants appear as labels only', () => {
  const withSecrets = [
    { ...A, participants: { state: 'listed', items: [{ skaterId: 'SKA-1', status: 'listed' }] }, comment: 'Planning note XYZ' },
    B, C
  ]
  const sections = coachSheets(inputOf(withSecrets), fr, dayLabel)
  const everything = sections.map(s => texts(renderSheet(doc, s, fr)).join(' ')).join(' ')
  assert.equal(everything.includes('XYZ'), false)
  assert.equal(everything.includes('SKA-1'), false)
})

test('the print menu opens on click, closes after a choice, on Escape and on outside clicks', () => {
  const elements = []
  const document = {
    activeElement: null,
    listeners: {},
    createElement: tag => {
      const node = {
        tag, children: [], hidden: false, textContent: '', className: '', attributes: {},
        listeners: {}, isConnected: true,
        append(...nodes) { node.children.push(...nodes) },
        setAttribute(key, value) { node.attributes[key] = String(value) },
        addEventListener(type, handler) { (node.listeners[type] ??= []).push(handler) },
        dispatch(type, extra = {}) { for (const handler of node.listeners[type] ?? []) handler({ target: node, preventDefault() {}, ...extra }) },
        click() { node.dispatch('click') },
        focus() { document.activeElement = node },
        contains(other) { return other === node || node.children.some(child => child.contains(other)) }
      }
      elements.push(node)
      return node
    },
    addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler) },
    removeEventListener(type, handler) { this.listeners[type] = (this.listeners[type] ?? []).filter(h => h !== handler) },
    clickAnywhere(target) { for (const handler of this.listeners.click ?? []) handler({ target }) }
  }
  const ran = []
  const menu = printMenu(document, { label: 'Print', items: [
    { label: 'First', run: () => ran.push('first') },
    { label: 'Second', run: () => ran.push('second') }
  ] })
  const [toggle, list] = menu.element.children
  assert.equal(list.hidden, true)
  toggle.click()
  assert.equal(list.hidden, false)
  assert.equal(toggle.attributes['aria-expanded'], 'true')
  assert.equal(document.activeElement.textContent, 'First', 'focus moves to the first action')
  list.children[1].click()
  assert.deepEqual(ran, ['second'])
  assert.equal(list.hidden, true, 'a choice closes the menu')
  toggle.click()
  menu.element.dispatch('keydown', { key: 'Escape' })
  assert.equal(list.hidden, true, 'Escape closes the menu')
  toggle.click()
  const outside = document.createElement('section')
  document.clickAnywhere(outside)
  assert.equal(list.hidden, true, 'an outside click closes the menu')
  toggle.click()
  menu.element.dispatch('keydown', { key: 'ArrowDown' })
  assert.equal(document.activeElement.textContent, 'Second', 'arrow keys move between actions')
  menu.notify('No active coach this week.')
  // A warning: icon and text, a status role, and the kind is also said in words (the icon is hidden).
  const status = menu.element.children[2]
  assert.match(status.className, /notice notice-warning/)
  assert.equal(status.attributes?.role ?? status.role, 'status')
  assert.equal(status.children[1].textContent, 'No active coach this week.')
  assert.equal(status.children[0].attributes?.['aria-hidden'] ?? status.children[0]['aria-hidden'], 'true')
})

test('a coach sheet names the coach once: the filter that selects the coach is not printed again under the reference', () => {
  const [model] = coachSheets(inputOf([A]), fr, dayLabel)
  assert.deepEqual(model.filters, [model.coach.label.replace(/ \(.*\)$/, '')], 'the model still records the selection')
  const text = texts(renderSheet(doc, model, fr))
  assert.equal(text.filter(line => line.includes(model.coach.label)).length, 1)
  assert.equal(renderSheet(doc, model, fr).nodes().some(n => n.className === 'ps-filters'), false)
})
