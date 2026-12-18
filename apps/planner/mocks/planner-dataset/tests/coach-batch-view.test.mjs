import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPayloads } from '../server.mjs'
import { freezeSource, project } from '../adapter.js'
import { preferences } from '../consultation.js'
import { show } from '../view.js'

// Synthetic week only. The DOM double supports what the planner bar uses.
class Element {
  get options() { return this.children }
  focus() {}
  removeEventListener(event) { delete this[event] }
  children = []
  style = {}
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  setAttribute(key, value) { this[key] = value }
  addEventListener(event, handler) { this[event] = handler }
  showModal() { this.open = true }
  close() { this.open = false }
  nodes() { return [this, ...this.children.flatMap(child => child.nodes())] }
}

const built = buildPayloads()
const index = freezeSource(JSON.parse(built.index))
const bundle = freezeSource(JSON.parse(built.weeks.get('SYN-A')))

function setup(t, source = bundle) {
  const host = new Element()
  const main = new Element()
  const dialog = new Element()
  globalThis.document = {
    createElement: tag => Object.assign(new Element(), { tag }),
    addEventListener() {}, removeEventListener() {},
    getElementById: id => (id === 'print-sheet' ? host : null)
  }
  let prints = 0
  globalThis.print = () => { prints += 1 }
  t.after(() => { delete globalThis.document; delete globalThis.print })
  // The planner bar reads the flattened activities of the bundle, as the loader provides them.
  const payload = { ...source, activities: source.activities ?? project(source) }
  const state = { index, bundle: payload, editor: { dirty: false, draft: false }, language: 'en',
    options: preferences(), day: 0, resources: payload.resources }
  show(state, main, dialog, () => {})
  return { main, host, printed: () => prints }
}

test('the coach action prints one section per active coach, in one print dialog', t => {
  const { main, host, printed } = setup(t)
  const nodes = () => main.nodes()
  nodes().find(n => n.textContent === 'Print or save as PDF').click()
  assert.equal(printed(), 0, 'the menu opens first')
  nodes().find(n => n.textContent === 'All coaches of the week').click()
  assert.equal(printed(), 1)
  assert.equal(host.children.length, 2, 'two active coaches in the synthetic week')
  const headers = host.children.map(sheet => sheet.nodes().find(n => n.className === 'ps-lane-title')?.textContent)
  assert.deepEqual(headers, ['Coach Moon', 'Coach Sun'], 'alphabetical order by name')
})

test('a week without active coach prints nothing and says so', t => {
  const empty = { ...bundle, activities: [], week: { ...bundle.week, blocks: [] } }
  const { main, host, printed } = setup(t, empty)
  main.nodes().find(n => n.textContent === 'Print or save as PDF').click()
  main.nodes().find(n => n.textContent === 'All coaches of the week').click()
  assert.equal(printed(), 0)
  assert.equal(host.children.length, 0)
  assert.ok(main.nodes().some(n => n.textContent === 'No active coach this week.'))
})

test('the current-view action still prints a single sheet', t => {
  const { main, host, printed } = setup(t)
  main.nodes().find(n => n.textContent === 'Print or save as PDF').click()
  main.nodes().find(n => n.textContent === 'Current view and filters').click()
  assert.equal(printed(), 1)
  assert.equal(host.children.length, 1)
})
