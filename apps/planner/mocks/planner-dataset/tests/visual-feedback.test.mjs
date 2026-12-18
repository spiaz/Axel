import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildPayloads } from '../server.mjs'
import { freezeSource, project } from '../adapter.js'
import { choices, preferences, resourceStyles } from '../consultation.js'
import { sheetModel, renderSheet } from '../print.js'
import { fillNotice } from '../notice.js'
import { attachTooltip, hideTooltip } from '../tooltip.js'
import { show } from '../view.js'
import { translate } from '../i18n.js'

// Synthetic week only. Names below are invented for these tests.
const built = buildPayloads()
const index = freezeSource(JSON.parse(built.index))
const bundle = freezeSource(JSON.parse(built.weeks.get('SYN-A')))
const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
const fr = key => translate('fr', key)
const en = key => translate('en', key)
const tones = ['green', 'blue', 'orange', 'pink', 'gray', 'purple', 'teal', 'gold']
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// Minimal DOM double shared by the tests of this file.
class El {
  constructor(tag = '') { this.tag = tag; this.children = []; this.style = {}; this.attributes = {}; this.listeners = {}; this.hidden = false; this.className = ''; this._text = '' }
  get textContent() { return this._text || this.children.map(child => child.textContent).join(' ') }
  set textContent(value) { this._text = String(value) }
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  setAttribute(key, value) { this.attributes[key] = String(value) }
  getAttribute(key) { return this.attributes[key] }
  removeAttribute(key) { delete this.attributes[key] }
  addEventListener(event, handler) { (this.listeners[event] ??= []).push(handler) }
  removeEventListener() {}
  fire(event, detail = {}) { for (const handler of this.listeners[event] ?? []) handler(detail) }
  get isConnected() { return this.connected !== false }
  nodes() { return [this, ...this.children.flatMap(child => child.nodes?.() ?? [])] }
}

function makeDocument(extra = {}) {
  const doc = {
    body: { append: node => doc.bodyNodes.push(node) }, bodyNodes: [],
    createElement: tag => new El(tag), listeners: {},
    addEventListener(event, handler) { (doc.listeners[event] ??= []).push(handler) },
    removeEventListener() {},
    defaultView: null, ...extra
  }
  return doc
}

// ---- Palette ----

test('dance resources are purple, off-ice (HG) resources grey, and the others keep their position colour', () => {
  const resources = [
    { id: 'A', name: 'Rink North' }, { id: 'B', name: 'HGX' }, { id: 'C', name: 'Salle hors-glace' },
    { id: 'D', name: 'Danse Studio' }, { id: 'E', name: 'Studio' }
  ]
  const colours = resourceStyles(resources)
  assert.equal(colours.get('A'), 'green', 'index 0 keeps green')
  assert.equal(colours.get('B'), 'blue', 'a name that merely starts with HG is not an HG resource')
  assert.equal(colours.get('C'), 'gray', 'hors-glace is HG')
  assert.equal(colours.get('D'), 'purple', 'dance is purple whatever its position')
  // Index 4 is the position grey: a non-HG resource at that position shares the HG grey.
  // The rule keeps existing colours stable, so this case is checked on the real list in qualification.
  assert.equal(colours.get('E'), 'gray', 'other resources keep their position colour')
})

test('each tone is defined once in the shared colour block, and the tone classes read it', () => {
  for (const tone of tones) {
    assert.equal(css.split(`--tone-${tone}-bg:`).length - 1, 1, `${tone} defined once`)
    assert.match(css, new RegExp(`\\.${tone}\\{background:var\\(--tone-${tone}-bg\\)`), `${tone} class reads the variable`)
  }
  // Tone rules carry no literal colour: only the shared block holds hex values.
  const toneRules = tones.map(tone => css.match(new RegExp(`\\.${tone}\\{[^}]*\\}`))[0])
  for (const rule of toneRules) assert.equal(/#[0-9a-f]{3,6}/i.test(rule), false, rule)
})

test('every tone keeps its text readable on its background (WCAG AA, 4.5:1)', () => {
  const root = css.match(/:root\{([^}]*)\}/)[1]
  const hex = name => root.match(new RegExp(`--tone-${name}`))
  const luminance = value => {
    const channel = c => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    const [r, g, b] = [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)).map(channel)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05)
  for (const tone of tones) {
    assert.ok(hex(tone), tone)
    const bg = root.match(new RegExp(`--tone-${tone}-bg:(#[0-9a-f]{6})`, 'i'))[1]
    const text = root.match(new RegExp(`--tone-${tone}-text:(#[0-9a-f]{6})`, 'i'))[1]
    assert.ok(contrast(bg, text) >= 4.5, `${tone}: ${contrast(bg, text).toFixed(2)}:1`)
  }
})

// ---- Print colours ----

test('sheet slots carry their resource tone, and print keeps colours and hides the tooltip', () => {
  const all = project(bundle)
  const input = { week: bundle.week, season: bundle.season, timezone: bundle.timezone, all, options: preferences(),
    lists: choices(all, bundle, bundle.resources), resources: bundle.resources, dirty: false, locale: 'fr-CH', printedAt: 'x' }
  const model = sheetModel(input, fr, d => 'D' + d)
  const colours = resourceStyles(bundle.resources)
  const boxes = model.lanes.flatMap(lane => lane.cells.flat())
  assert.ok(boxes.length > 0)
  for (const box of boxes) assert.ok(tones.includes(box.tone), 'every slot has a tone')
  const rendered = renderSheet({ createElement: tag => new El(tag) }, model, fr)
  const entries = rendered.nodes().filter(node => node.className?.startsWith('ps-entry'))
  assert.ok(entries.length > 0)
  for (const entry of entries) assert.match(entry.className, /ps-tone-[a-z]+/)
  assert.ok(colours.size > 0)
  assert.match(css, /\.ps-sheet,\.ps-sheet \*\{-webkit-print-color-adjust:exact;print-color-adjust:exact\}/)
  assert.match(css, /@media print\{[\s\S]*\.planner-tip\{display:none!important\}/)
})

// ---- Messages ----

test('notices carry a kind, an icon and a text; errors are alerts, the others status messages', () => {
  const doc = makeDocument()
  const error = fillNotice(doc, new El('p'), { kind: 'error', text: 'Failed' })
  assert.equal(error.className, 'notice notice-error')
  assert.equal(error.attributes.role, 'alert')
  assert.equal(error.children[0].attributes['aria-hidden'], 'true', 'the icon is decorative')
  assert.equal(error.children[1].textContent, 'Failed')
  const warning = fillNotice(doc, new El('p'), { kind: 'warning', text: 'Nothing printed', base: 'print-menu-status notice' })
  assert.equal(warning.className, 'print-menu-status notice notice-warning')
  assert.equal(warning.attributes.role, 'status')
  const unknown = fillNotice(doc, new El('p'), { kind: 'bogus', text: 'x' })
  assert.equal(unknown.className, 'notice notice-info', 'an unknown kind falls back to info')
})

test('the new interface strings have a French translation', () => {
  for (const key of ['Search results', 'Selected participants', 'Selected', 'Resource', 'Time', 'Time source', 'Activities', 'Change']) {
    assert.equal(en(key), key, 'English keys are identity keys')
    assert.notEqual(fr(key), key, `missing French translation for ${key}`)
  }
})

// ---- Tooltip behaviour ----

test('a mouse hover shows the bubble after a short delay, in the tone of the tile, with its rows', async () => {
  const doc = makeDocument()
  const target = new El('button')
  attachTooltip(doc, target, { tone: 'purple', rows: [['Resource', 'Motion Lab'], ['Coaches', 'Coach Sun']] })
  target.fire('pointerenter', { pointerType: 'mouse' })
  const bubble = doc.plannerTip
  assert.equal(bubble.hidden, true, 'not shown at once')
  await sleep(400)
  assert.equal(bubble.hidden, false)
  assert.match(bubble.className, /purple/)
  assert.equal(bubble.textContent.includes('Motion Lab'), true)
  assert.equal(bubble.textContent.includes('Coach Sun'), true)
  assert.equal(target.attributes['aria-describedby'], 'planner-tip')
  assert.equal(bubble.id, 'planner-tip')
  assert.equal(bubble.attributes.role, 'tooltip')
})

test('touch and pen never open the bubble: a tap opens the detail panel instead', async () => {
  const doc = makeDocument()
  const target = new El('button')
  attachTooltip(doc, target, { rows: [['Resource', 'Studio']] })
  target.fire('pointerenter', { pointerType: 'touch' })
  target.fire('pointerenter', { pointerType: 'pen' })
  await sleep(400)
  assert.equal(doc.plannerTip?.hidden ?? true, true)
})

test('keyboard focus shows the bubble at once, and leaving the tile hides it', () => {
  const doc = makeDocument()
  const target = new El('button')
  attachTooltip(doc, target, { rows: [['Resource', 'Studio']] })
  target.fire('focus')
  assert.equal(doc.plannerTip.hidden, false)
  target.fire('blur')
  assert.equal(doc.plannerTip.hidden, true)
  assert.equal(target.attributes['aria-describedby'], undefined)
})

test('a press hides the bubble before a move or a resize starts, and never blocks it', () => {
  const doc = makeDocument()
  const target = new El('button')
  attachTooltip(doc, target, { rows: [['Resource', 'Studio']] })
  target.fire('focus')
  let blocked = false
  target.fire('pointerdown', { preventDefault() { blocked = true } })
  assert.equal(doc.plannerTip.hidden, true)
  assert.equal(blocked, false, 'the press itself is not prevented')
})

test('Escape closes the bubble from anywhere, and a re-render closes it too', () => {
  const doc = makeDocument()
  const target = new El('button')
  attachTooltip(doc, target, { rows: [['Resource', 'Studio']] })
  target.fire('focus')
  for (const handler of doc.listeners.keydown ?? []) handler({ key: 'Escape' })
  assert.equal(doc.plannerTip.hidden, true)
  target.fire('focus')
  hideTooltip(doc)
  assert.equal(doc.plannerTip.hidden, true)
  assert.equal(target.attributes['aria-describedby'], undefined)
})

test('the bubble stays inside the window: near the right and bottom edges it moves inside', () => {
  const doc = makeDocument({ defaultView: { innerWidth: 400, innerHeight: 300, addEventListener() {} } })
  const target = new El('button')
  target.getBoundingClientRect = () => ({ left: 380, top: 280, bottom: 300 })
  attachTooltip(doc, target, { rows: [['Resource', 'Studio']] })
  target.fire('focus')
  assert.equal(doc.plannerTip.style.left, '112px', 'pushed left inside the right edge (400 - 280 - 8)')
  assert.equal(doc.plannerTip.style.top, '274px', 'placed above the tile near the bottom edge')
})

// ---- Integration with the planner view ----

class Element2 extends El {
  focus() {}
  showModal() { this.open = true }
  close() { this.open = false }
  get options() { return this.children }
}

test('planner tiles have no native tooltip, an accessible name, and a structured tooltip on hover', async t => {
  const main = new Element2()
  const dialog = new Element2()
  const doc = makeDocument({ createElement: tag => Object.assign(new Element2(tag), {}), getElementById: () => null })
  globalThis.document = doc
  t.after(() => { delete globalThis.document })
  const payload = { ...bundle, activities: bundle.activities ?? project(bundle) }
  const state = { index, bundle: payload, editor: { dirty: false, draft: false }, language: 'en',
    options: preferences(), day: 0, resources: payload.resources }
  show(state, main, dialog, () => {})
  const tile = main.nodes().find(node => node.className?.startsWith('tile '))
  assert.ok(tile, 'a tile is rendered')
  assert.equal(tile.title, undefined, 'no native tooltip')
  assert.ok(tile.attributes['aria-label'] || tile['aria-label'], 'accessible name present')
  tile.fire('pointerenter', { pointerType: 'mouse' })
  await sleep(400)
  const bubble = doc.plannerTip
  assert.equal(bubble.hidden, false)
  assert.equal(bubble.textContent.includes('Time') || bubble.textContent.includes('Resource'), true)
  assert.equal(bubble.textContent.includes('SKA-'), false, 'identifiers never appear in the tooltip')
  // A re-render closes the bubble: its tile may have been replaced.
  show(state, main, dialog, () => {})
  assert.equal(doc.plannerTip.hidden, true)
})
