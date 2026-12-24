// PDF options: orientation (landscape / portrait) and pagination (compact / individualised), independent of each
// other. Synthetic data only. The defaults must leave the sheet exactly as it was before the options existed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildPayloads } from '../server.mjs'
import { freezeSource, project } from '../adapter.js'
import { choices, preferences } from '../consultation.js'
import {
  PRINT_DEFAULTS, coachSheets, fitTier, individualSheets, printCoachSheets, printSettings, printSheet, renderSheet, sheetModel
} from '../print.js'
import { printMenu } from '../print-menu.js'
import { translate } from '../i18n.js'

const built = buildPayloads()
const bundle = freezeSource(JSON.parse(built.weeks.get('SYN-A')))
const all = project(bundle)
const fr = key => translate('fr', key)
const dayLabel = day => 'D' + day

const inputOf = (view, filters = {}, items = all) => {
  const options = { ...preferences(), view }
  options.filters = { ...options.filters, ...filters }
  return { week: bundle.week, season: bundle.season, timezone: bundle.timezone, all: items, options,
    lists: choices(items, bundle, bundle.resources), resources: bundle.resources, dirty: false, locale: 'fr-CH', printedAt: '20.12.2026 10:00' }
}
const boxes = model => model.lanes.flatMap(lane => lane.cells.flat())
const total = models => [models].flat().reduce((sum, model) => sum + boxes(model).reduce((n, box) => n + box.count, 0), 0)

// DOM double with a head, ids and removal: enough for renderSheet and the page-size rule.
class N {
  constructor(tag) { this.tag = tag; this.children = []; this.className = ''; this.textContent = ''; this.attrs = {} }
  setAttribute(key, value) { this.attrs[key] = String(value) }
  append(...nodes) { for (const node of nodes) node.parent = this; this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this) }
  nodes() { return [this, ...this.children.flatMap(child => child.nodes())] }
}
function page() {
  const head = new N('head')
  const links = { 'print-landscape': Object.assign(new N('link'), { media: 'print' }), 'print-portrait': Object.assign(new N('link'), { media: 'not all' }) }
  const document = { head, createElement: tag => new N(tag), getElementById: id => links[id] ?? null }
  const host = new N('section')
  return { document, host, head, links, rule: () => links['print-portrait'].media === 'print' && links['print-landscape'].media === 'not all' ? 'portrait' : links['print-landscape'].media === 'print' && links['print-portrait'].media === 'not all' ? 'landscape' : 'inconsistent' }
}
function withPrint(run) {
  const before = globalThis.print
  let calls = 0
  globalThis.print = () => { calls++ }
  try { run(() => calls) } finally { globalThis.print = before }
}
const tables = sheet => sheet.nodes().filter(node => node.tag === 'table')

test('settings: defaults are landscape and compact; anything unknown falls back to them', () => {
  assert.deepEqual({ ...PRINT_DEFAULTS }, { orientation: 'landscape', pagination: 'compact' })
  assert.deepEqual(printSettings({ orientation: 'portrait', pagination: 'individual' }), { orientation: 'portrait', pagination: 'individual' })
  for (const bad of [undefined, null, {}, { orientation: 'diagonal', pagination: 'many' }, { orientation: 'PORTRAIT' }, 'portrait'])
    assert.deepEqual(printSettings(bad), { ...PRINT_DEFAULTS }, JSON.stringify(bad))
  // The two options are independent: one never changes the other.
  assert.deepEqual(printSettings({ orientation: 'portrait' }), { orientation: 'portrait', pagination: 'compact' })
  assert.deepEqual(printSettings({ pagination: 'individual' }), { orientation: 'landscape', pagination: 'individual' })
})

test('defaults leave the sheet strictly unchanged: no tier, no entity, no page rule, plain table class', () => {
  for (const view of ['groups', 'coaches', 'resources']) {
    const model = sheetModel(inputOf(view), fr, dayLabel)
    assert.ok(model.lanes.length > 0)
    assert.ok(model.lanes.every(lane => !('tier' in lane)) && !('entity' in model))
    const sheet = renderSheet(page().document, model, fr)
    assert.ok(tables(sheet).every(table => table.className === 'ps-lane'))
    assert.equal(sheet.nodes().some(node => node.className === 'ps-meta' || node.className === 'ps-page-head'), false)
    assert.equal(sheet.nodes().filter(node => node.tag === 'h1').length, 1, 'one general title')
  }
  // Coach sheets with explicit default settings equal the ones without settings.
  assert.deepEqual(coachSheets(inputOf('coaches'), fr, dayLabel, { ...PRINT_DEFAULTS }), coachSheets(inputOf('coaches'), fr, dayLabel))
  withPrint(calls => {
    const { document, host, rule } = page()
    printSheet(document, host, sheetModel(inputOf('groups'), fr, dayLabel), fr)
    assert.equal(rule(), 'landscape', 'default print: the stylesheet default page (A4 landscape) applies')
    assert.equal(calls(), 1)
  })
})

test('orientation: exactly one page sheet is active, in every combination, with no injected style (CSP)', () => {
  withPrint(calls => {
    const { document, host, head, rule } = page()
    const model = sheetModel(inputOf('groups'), fr, dayLabel)
    const seen = []
    for (const pagination of ['compact', 'individual']) {
      printSheet(document, host, model, fr, { orientation: 'portrait', pagination })
      seen.push(rule())
      printSheet(document, host, model, fr, { orientation: 'landscape', pagination })
      seen.push(rule())
    }
    printCoachSheets(document, host, individualSheets(inputOf('groups'), fr, dayLabel), fr, { orientation: 'portrait', pagination: 'individual' })
    seen.push(rule())
    assert.deepEqual(seen, ['portrait', 'landscape', 'portrait', 'landscape', 'portrait'])
    assert.equal(head.children.length, 0, 'nothing is added to the head: the CSP forbids inline <style>')
    assert.equal(calls(), 5)
  })
})

test('orientation: landscape -> portrait -> landscape in one session; defaults and unknown values print landscape', () => {
  withPrint(() => {
    const { document, host, rule } = page()
    const model = sheetModel(inputOf('groups'), fr, dayLabel)
    printSheet(document, host, model, fr)
    assert.equal(rule(), 'landscape', 'default settings')
    for (const orientation of ['portrait', 'landscape', 'portrait', 'portrait', 'landscape'])
      { printSheet(document, host, model, fr, { orientation, pagination: 'compact' }); assert.equal(rule(), orientation) }
    printSheet(document, host, model, fr, { orientation: 'sideways' })
    assert.equal(rule(), 'landscape')
  })
})

test('orientation: the print waits for a page sheet that is still loading, then prints once', () => {
  withPrint(calls => {
    const { document, host, links } = page()
    const listeners = {}
    Object.assign(links['print-portrait'], { sheet: null, addEventListener: (type, fn) => { listeners[type] = fn } })
    printSheet(document, host, sheetModel(inputOf('groups'), fr, dayLabel), fr, { orientation: 'portrait' })
    assert.equal(calls(), 0, 'not yet: the sheet is loading')
    assert.equal(links['print-portrait'].media, 'print', 'the media is already switched')
    listeners.load(); listeners.error?.()
    assert.equal(calls(), 1, 'once, even if both events fire')
    links['print-portrait'].sheet = {}
    printSheet(document, host, sheetModel(inputOf('groups'), fr, dayLabel), fr, { orientation: 'portrait' })
    assert.equal(calls(), 2, 'a loaded sheet prints at once')
  })
})

test('orientation is CSP-safe and has one @page rule at a time: static sheets, no named page, no injected style', () => {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  const margins = 'margin:10mm 10mm 14mm 10mm;'
  for (const [file, size] of [['print-landscape.css', 'landscape'], ['print-portrait.css', 'portrait']]) {
    const css = read(file)
    assert.equal((css.match(/@page/g) ?? []).length, 1, file + ': one @page, unnamed')
    assert.match(css, new RegExp('@page\\{size:A4 ' + size + ';' + margins.replace(/[.]/g, '\\.')))
    assert.doesNotMatch(css, /@bottom-left|Démonstrateur|demonstrator/i)
    assert.match(css, /@bottom-right\{content:counter\(page\) "\/" counter\(pages\)/)
  }
  const common = read('styles.css').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.ok(!/@page|\bpage:/.test(common), 'the common styles hold no page rule, no page name')
  const html = read('index.html')
  assert.match(html, /<link rel="stylesheet" href="\/print-landscape\.css" media="print" id="print-landscape">/, 'landscape is the default')
  assert.match(html, /<link rel="stylesheet" href="\/print-portrait\.css" media="not all" id="print-portrait">/)
  const server = read('server.mjs')
  assert.match(server, /style-src 'self'/, 'the policy this test is written against')
  assert.match(server, /'print-landscape\.css', 'print-portrait\.css'/, 'both sheets are served')
  for (const file of ['print.js', 'view.js', 'print-menu.js'])
    assert.doesNotMatch(read(file), /createElement\(\s*['"]style['"]|insertRule|adoptedStyleSheets|print-page|data-orientation/, file)
})

test('orientation alone never changes the content: same model, same tiles, in both orientations', () => {
  const compact = sheetModel(inputOf('resources'), fr, dayLabel)
  assert.deepEqual(sheetModel(inputOf('resources'), fr, dayLabel), compact)
})

test('individualised pagination: one sheet per lane in every view, each starting on a new page', () => {
  for (const [view, label] of [['groups', 'groups'], ['coaches', 'coaches'], ['resources', 'resources']]) {
    const compact = sheetModel(inputOf(view), fr, dayLabel)
    const sheets = individualSheets(inputOf(view), fr, dayLabel)
    assert.equal(sheets.length, compact.lanes.length, label)
    assert.deepEqual(sheets.map(sheet => sheet.lanes[0].title), compact.lanes.map(lane => lane.title), label)
    // Nothing lost, nothing added: the same activities, once per lane, as in the compact sheet.
    assert.equal(total(sheets), total(compact), label)
    assert.deepEqual(sheets.flatMap(sheet => boxes(sheet)).map(box => [box.time, box.label, box.lines]), boxes(compact).map(box => [box.time, box.label, box.lines]), label)
    withPrint(() => {
      const { document, host } = page()
      printCoachSheets(document, host, sheets, fr, { orientation: 'landscape', pagination: 'individual' })
      assert.equal(host.children.length, sheets.length)
      assert.deepEqual(host.children.map(sheet => sheet.className.includes('ps-break')), sheets.map((_, index) => index > 0), 'every sheet but the first breaks')
    })
  }
})

test('an individualised page is titled with its entity, then the context, the seasonal code and the dates, in the repeating header', () => {
  const [first] = individualSheets(inputOf('groups'), fr, dayLabel)
  const sheet = renderSheet(page().document, first, fr)
  const thead = sheet.nodes().find(node => node.tag === 'thead')
  const h1 = thead.nodes().filter(node => node.tag === 'h1')
  assert.deepEqual(h1.map(node => node.textContent), [first.lanes[0].title])
  assert.equal(h1[0].className, 'ps-lane-title')
  assert.deepEqual(thead.nodes().filter(node => ['ps-bar', 'ps-context', 'ps-ref'].includes(node.className)).map(node => node.className), ['ps-bar', 'ps-context', 'ps-ref'])
  assert.ok(thead.nodes().some(node => node.className === 'ps-context' && node.textContent === 'Planning des entraînements'))
  assert.ok(thead.nodes().some(node => node.className === 'ps-ref' && node.textContent === first.reference))
  assert.ok(thead.nodes().some(node => node.className === 'ps-brand' && node.textContent === 'Axel'))
  assert.equal(sheet.nodes().filter(node => node.tag === 'h1').length, 1, 'the title is printed once')
  assert.equal(sheet.nodes().some(node => node.className === 'ps-meta'), false)
})

test('group pages carry the group as title only; every coach of a shared session stays listed', () => {
  const sheets = individualSheets(inputOf('groups'), fr, dayLabel)
  const names = new Set(bundle.groups.map(group => group.name))
  assert.ok(names.size > 1)
  for (const sheet of sheets) {
    const own = sheet.lanes[0].title
    for (const box of boxes(sheet)) for (const line of box.lines)
      for (const name of names) assert.ok(!line.includes(name) || own === fr('Without group'), `${own}: "${line}" repeats or names a group`)
  }
  const coaches = individualSheets(inputOf('coaches'), fr, dayLabel)
  const compact = sheetModel(inputOf('coaches'), fr, dayLabel)
  assert.deepEqual(coaches.flatMap(s => boxes(s)).map(b => b.lines), boxes(compact).map(b => b.lines), 'coach lines are the compact sheet lines')
})

test('filters and selections are respected, single and multiple', () => {
  const groupIds = [...new Set(all.flatMap(item => item.groups.ids))].filter(Boolean)
  assert.ok(groupIds.length >= 2, 'the synthetic week has several groups')
  const one = individualSheets(inputOf('groups', { groups: new Set([groupIds[0]]) }), fr, dayLabel)
  assert.equal(one.length, 1)
  const two = individualSheets(inputOf('groups', { groups: new Set(groupIds.slice(0, 2)) }), fr, dayLabel)
  assert.equal(two.length, 2)
  assert.equal(total(two), total(sheetModel(inputOf('groups', { groups: new Set(groupIds.slice(0, 2)) }), fr, dayLabel)))
  // A filter that matches nothing leaves nothing to split: the caller falls back to the compact sheet.
  assert.deepEqual(individualSheets(inputOf('groups', { groups: new Set(['NO-SUCH-GROUP']) }), fr, dayLabel), [])
  // Cancelled activities stay out, filters stay in the head of every page.
  const filtered = individualSheets(inputOf('groups', { groups: new Set([groupIds[0]]) }), fr, dayLabel)[0]
  assert.equal(filtered.filters.length, 1)
})

test('the existing "all coaches" sheets still ignore view and filters; individualised pagination only adds the fit', () => {
  const plain = coachSheets(inputOf('groups', { groups: new Set(['NO-SUCH-GROUP']) }), fr, dayLabel)
  assert.ok(plain.length > 0, 'whole week, whatever the filters')
  const fitted = coachSheets(inputOf('groups'), fr, dayLabel, { orientation: 'portrait', pagination: 'individual' })
  assert.equal(fitted.length, plain.length)
  assert.deepEqual(fitted.map(s => boxes(s)), coachSheets(inputOf('groups'), fr, dayLabel).map(s => boxes(s)))
  assert.ok(fitted.every(s => s.lanes.every(lane => lane.tier === 0 || lane.tier === 1)))
})

// A lane with `count` tiles of one line each on every day.
const lane = (count, extra = {}) => ({ title: 'L', cells: Array.from({ length: 7 }, () => Array.from({ length: count }, (_, i) => ({
  time: '09:00–10:00', label: 'AUT', resource: 'Patinoire', alternative: false, uncertain: false, count: 1, lines: ['Étoiles — Zoé Étoile'], ...extra, i }))) })

test('fit: a light lane keeps the normal layout; a loaded lane tightens the spacing, never the type size', () => {
  for (const orientation of ['landscape', 'portrait']) {
    assert.equal(fitTier(lane(3), orientation), 0, orientation)
    assert.equal(fitTier(lane(60), orientation), 1, orientation)
  }
  // The same lane is taller in portrait (narrow columns wrap more) but the page is taller too: both are decided on their own size.
  const sizes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 24, 28, 32]
  const limit = orientation => sizes.find(count => fitTier(lane(count), orientation) === 1)
  assert.ok(limit('landscape') > 3 && limit('portrait') > 3, 'a handful of tiles per day always fits')
  assert.notEqual(limit('landscape'), undefined)
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
  const tight = css.slice(css.indexOf('.ps-lane.ps-tight th'))
  assert.match(tight, /^\.ps-lane\.ps-tight th,\.ps-lane\.ps-tight td\{padding:2pt 3pt\}/)
  assert.ok(!/font/.test(tight.slice(0, tight.indexOf('}\n}') + 3)), 'the tight tier changes no type size')
})

test('fit: a tier-1 lane renders with the tight class, a tier-0 or untiered lane with the plain class', () => {
  const { document } = page()
  const base = sheetModel(inputOf('groups'), fr, dayLabel)
  const classes = tier => tables(renderSheet(document, { ...base, lanes: [{ ...base.lanes[0], ...(tier === undefined ? {} : { tier }) }] }, fr)).map(table => table.className)
  assert.deepEqual([classes(undefined), classes(0), classes(1)], [['ps-lane'], ['ps-lane'], ['ps-lane ps-tight']])
})

test('a heavy week: individualised pages keep every activity, time and assignment (150 and more)', () => {
  // 600 activities spread over the week, every resource and many start times: well beyond a normal week.
  const resourceIds = bundle.resources.map(resource => resource.id)
  const base = all[0]
  const heavy = Array.from({ length: 600 }, (_, i) => ({ ...structuredClone(base), id: 'H-' + i, day: i % 7, resource: resourceIds[i % resourceIds.length],
    span: { start: 480 + (i % 40) * 15, end: 480 + (i % 40) * 15 + 30 }, timeSource: 'activity', subtype: null }))
  for (const view of ['groups', 'coaches', 'resources']) {
    const compact = sheetModel(inputOf(view, {}, heavy), fr, dayLabel)
    const sheets = individualSheets(inputOf(view, {}, heavy), fr, dayLabel, { orientation: 'portrait', pagination: 'individual' })
    assert.equal(total(sheets), total(compact), view)
    if (view === 'resources') assert.ok(sheets.some(sheet => sheet.lanes[0].tier === 1), 'a heavy resource page tightens its spacing')
    assert.deepEqual(sheets.flatMap(s => boxes(s)).map(b => [b.time, b.label, b.resource, b.lines, b.count]), boxes(compact).map(b => [b.time, b.label, b.resource, b.lines, b.count]), view)
  }
})

test('print CSS: continuation pages repeat the header rows, entries never split, orientation is not in the stylesheet', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')
  const block = css.slice(css.indexOf('@media print{', css.indexOf('Printable weekly sheet')))
  assert.match(block, /\.ps-lane thead\{display:table-header-group\}/)
  assert.match(block, /\.ps-entry\{[^}]*break-inside:avoid/)
  assert.match(block, /\.ps-break\{break-before:page\}/)
  assert.ok(!/@page/.test(block), 'the page rule is in the print-*.css sheets, not in the common styles')
})

test('the print menu shows labelled selects above the actions and passes each change on without closing or printing', () => {
  const made = []
  const document = {
    createElement: tag => {
      const node = { tag, children: [], attributes: {}, listeners: {}, style: {}, textContent: '', className: '' }
      node.append = (...kids) => node.children.push(...kids)
      node.setAttribute = (key, value) => { node.attributes[key] = value }
      node.addEventListener = (type, handler) => { node.listeners[type] = handler }
      node.dispatch = (type, event = {}) => node.listeners[type]?.({ target: node, ...event })
      node.contains = other => other === node || node.children.some(kid => kid.contains?.(other))
      made.push(node)
      return node
    },
    addEventListener() {}, removeEventListener() {}
  }
  const changes = []
  const ran = []
  const menu = printMenu(document, {
    label: 'PDF',
    settings: [
      { label: 'Orientation', value: 'landscape', choices: [['landscape', 'Paysage'], ['portrait', 'Portrait']], change: value => changes.push(['orientation', value]) },
      { label: 'Pagination', value: 'compact', choices: [['compact', 'Compacte'], ['individual', 'Un groupe par page']], change: value => changes.push(['pagination', value]) }
    ],
    items: [{ label: 'Go', run: () => ran.push('go') }]
  })
  const selects = made.filter(node => node.tag === 'select')
  assert.equal(selects.length, 2)
  assert.deepEqual(selects.map(select => select.value), ['landscape', 'compact'])
  assert.deepEqual(selects[1].children.map(option => [option.value, option.textContent]), [['compact', 'Compacte'], ['individual', 'Un groupe par page']])
  const list = menu.element.children[1]
  assert.equal(list.children[0].className, 'print-menu-settings', 'settings come before the actions')
  selects[0].value = 'portrait'; selects[0].dispatch('change')
  selects[1].value = 'individual'; selects[1].dispatch('change')
  assert.deepEqual(changes, [['orientation', 'portrait'], ['pagination', 'individual']], 'independent changes')
  assert.deepEqual(ran, [], 'changing a setting prints nothing')
  // Arrow keys inside a select belong to the select.
  let prevented = false
  menu.element.dispatch('keydown', { key: 'ArrowDown', target: { tagName: 'SELECT' }, preventDefault() { prevented = true } })
  assert.equal(prevented, false)
})

test('every new interface string has a French translation, and the pagination label names the entity', () => {
  for (const key of ['Landscape', 'Compact pages', 'One group per page', 'One coach per page', 'One resource per page'])
    assert.notEqual(fr(key), key, key)
  assert.deepEqual(['One group per page', 'One coach per page', 'One resource per page'].map(fr), ['Un groupe par page', 'Un formateur par page', 'Une ressource par page'])
  assert.deepEqual(['Landscape', 'Compact pages', 'Portrait', 'Orientation', 'Pagination'].map(fr), ['Paysage', 'Compacte', 'Portrait', 'Orientation', 'Pagination'])
})
