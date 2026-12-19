import test from 'node:test'
import assert from 'node:assert/strict'
import { gestures, proposal } from '../gestures.js'
import { operationForm } from '../editor.js'
import { fixture } from '../synthetic.mjs'
import { buildPayloads } from '../server.mjs'
import { preferences, filterItems, lanesFor, resourceStyles, orderResources } from '../consultation.js'
import { freezeSource, project, tracks, overlaps } from '../adapter.js'
import { show, visualTiles } from '../view.js'

// Bundles are read exactly as the browser receives them: JSON from the server builder.
const built = buildPayloads()
const index = freezeSource(JSON.parse(built.index))
const bundleA = freezeSource(JSON.parse(built.weeks.get('SYN-A')))
const bundleB = freezeSource(JSON.parse(built.weeks.get('SYN-B')))
const a = project(bundleA)
const b = project(bundleB)
const find = (items, blockId, position = 0) => items.find(x => x.block.id === blockId && x.position === position)

test('one projection per activity, with block provenance and countable flag', () => {
  assert.equal(a.length, 7)
  assert.equal(a.filter(x => x.countable).length, 6)
  assert.equal(find(a, 'W1-3').countable, false)
  assert.equal(find(a, 'W1-3').block.alternate, true)
  assert.equal(find(a, 'W1-1').block.size, 2)
})

test('time sources: block, activity and unknown are distinct', () => {
  assert.equal(find(a, 'W1-1').timeSource, 'block')
  assert.equal(find(a, 'W1-6').timeSource, 'unknown')
  assert.equal(find(a, 'W1-6').span, null)
})

test('projection identifiers are unique and stable under filtering and reordering', () => {
  const ids = new Set([...a, ...b].map(x => x.id))
  assert.equal(ids.size, a.length + b.length)
  for (const item of [...project(bundleA)].reverse().filter(x => x.resource === 'RES-N')) {
    assert.equal(item.id, find(a, item.block.id, item.position).id)
  }
  assert.ok(b.every(x => x.week === 'SYN-B'))
})

test('duplicated projection identifiers are rejected before layout', () => {
  const broken = structuredClone(bundleA)
  broken.week.blocks.push(structuredClone(broken.week.blocks[0]))
  assert.throws(() => project(broken), /Duplicate projection identifier/)
})

test('unsupported contracts are rejected', () => {
  assert.throws(() => project({ ...bundleA, contract: 'other' }), /Unsupported payload contract/)
})

test('the same clock on different days does not overlap', () => {
  const monday = find(a, 'W1-1')
  const tuesday = find(a, 'W1-5')
  assert.deepEqual(monday.span, tuesday.span)
  assert.equal(overlaps(monday, tuesday), false)
  assert.equal(tracks([monday, tuesday]).length, 1)
})

test('back-to-back windows share a track; overlapping ones do not', () => {
  const first = find(a, 'W1-1')
  const next = find(a, 'W1-2')
  assert.equal(tracks([first, next]).length, 1)
  assert.equal(tracks([first, { ...next, span: { start: 570, end: 600 } }]).length, 2)
})

test('activities without a time never enter the layout', () => {
  assert.deepEqual(tracks([find(a, 'W1-6')]), [])
})

test('bundles are frozen: views cannot mutate shared data', () => {
  assert.ok(Object.isFrozen(bundleA.week.blocks[0].activities))
  assert.throws(() => bundleA.week.blocks[0].activities.push({}), TypeError)
})

// Minimal DOM double: text, structure and navigation only. Setting innerHTML fails the test.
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
  set innerHTML(value) { assert.fail('HTML parsing is forbidden: ' + String(value).slice(0, 20)) }
  nodes() { return [this, ...this.children.flatMap(child => child.nodes())] }
}

function domFixture(t) {
  // The print menu listens for outside clicks on the document; the double provides the hook.
  globalThis.document = { createElement: tag => Object.assign(new Element(), { tag }), addEventListener() {}, removeEventListener() {} }
  t.after(() => { delete globalThis.document })
  return { main: new Element(), dialog: new Element() }
}

const texts = main => main.nodes().map(n => n.textContent).filter(Boolean)
const record = () => { const calls = []; return { calls, navigate: (code, day) => calls.push([code, day]) } }

test('header and fidelity counts are rendered as text, with the four distinct counts', t => {
  const { main, dialog } = domFixture(t)
  const { navigate } = record()
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, navigate)
  const all = texts(main)
  assert.ok(all.some(text => text.endsWith('Seasonal week SYN-A') || text.includes('Seasonal week SYN-A')))
  assert.ok(all.some(text => text.includes('ISO week 10')))
  assert.ok(all.includes('6 source blocks · 1 flagged alternative'))
  assert.ok(all.includes('7 source activities · 1 in alternative blocks'))
  assert.ok(all.some(text => text.startsWith('5 retained for possible occupancy')))
  assert.ok(all.includes('Week SYN-B'))
})

test('group names with markup characters stay literal; details show source states', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, record().navigate)
  main.nodes().find(n => n.className?.startsWith('tile ')).click()
  assert.ok(dialog.open)
  const dialogTexts = dialog.nodes().map(n => n.textContent).filter(Boolean)
  assert.ok(dialogTexts.includes('Comets, Stars <b>&</b>'))
  assert.ok(dialogTexts.some(text => text.includes('Block window · 09:00–10:00')))
  assert.ok(dialogTexts.includes('Individual duration is not confirmed.'))
})

test('unknown time is shown as a button; unknown coaches are not invented', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: bundleA, day: 1 }, main, dialog, record().navigate)
  const unknown = main.nodes().find(n => n.textContent === 'Time unknown · Unspecified')
  assert.ok(unknown)
  unknown.click()
  const dialogTexts = dialog.nodes().map(n => n.textContent).filter(Boolean)
  assert.ok(dialogTexts.includes('Unknown'))
  assert.ok(!dialogTexts.includes('None assigned'))
})

test('weekly review is lazy, idempotent and opens details without write actions', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: { ...bundleA, activities: a }, options: preferences(),
    editor: { dirty: false }, day: 0 }, main, dialog, record().navigate)
  const panel = main.nodes().find(n => n.className === 'insights')
  assert.equal(panel.children.length, 1)
  panel.open = true
  panel.toggle()
  panel.toggle()
  assert.equal(panel.nodes().filter(n => n.tag === 'table').length, 1)
  panel.nodes().find(n => n.tag === 'button').click()
  assert.ok(dialog.open)
  assert.ok(!texts(dialog).includes('Edit'))
})

test('empty days and week and day navigation call the controller, not the network', t => {
  const { main, dialog } = domFixture(t)
  const nav = record()
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, nav.navigate)
  main.nodes().find(n => n.textContent?.startsWith('Sun')).click()
  assert.deepEqual(nav.calls.at(-1), ['SYN-A', 6])
  show({ language: 'en', index, bundle: bundleA, day: 6 }, main, dialog, nav.navigate)
  assert.ok(texts(main).includes('No activities on this day.'))
  main.nodes().find(n => n.textContent === 'Week SYN-B').click()
  assert.deepEqual(nav.calls.at(-1), ['SYN-B', 6])
})

test('projection identity depends on extraction version, independently of schema revision', () => {
  const source = structuredClone(fixture)
  const ids = () => project(JSON.parse(buildPayloads(source).weeks.get('SYN-A'))).map(item => item.id)
  const initial = ids()
  for (const schedule of source.schedules) schedule.schema_version = 2
  assert.deepEqual(ids(), initial)
  source.extractionVersion = 'demo-2'
  assert.ok(ids().every(id => !initial.includes(id)))
  assert.throws(() => project({ ...bundleA, extractionVersion: null }), /Missing extraction/)
})

test('day totals include alternatives and untimed items exactly once', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, record().navigate)
  const tabs = main.nodes().find(n => n.className === 'week').children
  assert.deepEqual(texts(tabs[0]).slice(1), ['5 activities', 'incl. 1 alternative'])
  assert.deepEqual(texts(tabs[1]).slice(1), ['2 activities'])
  assert.equal(tabs.reduce((sum, day) => sum + parseInt(day.children[0].textContent), 0), 7)
  assert.equal(main.nodes().filter(n => n.className?.includes(' alternate')).length, 1)
})

test('half-hour ticks, grid lines and adjacent tiles share a continuous scale', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, record().navigate)
  const axis = main.nodes().find(n => n.className === 'axis')
  const marks = axis.children.map(n => n.style.left)
  assert.deepEqual(marks, ['0px', '120px', '240px', '360px', '480px'])
  const tracks = main.nodes().filter(n => n.className === 'track')
  for (const row of tracks)
    assert.deepEqual(row.children.filter(n => n.className === 'grid-line').map(n => n.style.left), marks)
  const [first, next] = tracks[0].children.filter(n => n.className.startsWith('tile '))
  assert.equal(first.style.left, '0px')
  assert.equal(first.style.width, '240px')
  assert.equal(next.style.left, '240px')
  assert.equal(next.style.width, '180px')
  assert.equal(first.children[0].textContent, '≈ 09:00–10:00')
})

test('ten-minute inherited and individual tiles have equal width but distinct labels and details', t => {
  const { main, dialog } = domFixture(t)
  for (const [day, label, rule, left] of [[0, '≈', /Block window/, '240px'], [2, '10′', /Activity · 12:05/, '20px']]) {
    show({ language: 'en', index, bundle: bundleB, day }, main, dialog, record().navigate)
    const tile = main.nodes().find(n => n.className?.includes(' short'))
    assert.equal(tile.style.left, left)
    assert.equal(tile.style.width, '40px')
    assert.equal(tile.textContent, label)
    // The native tooltip is replaced by the structured one: the accessible name carries the text.
    assert.equal(tile.title, undefined)
    assert.match(tile['aria-label'], rule)
    tile.click()
    assert.ok(texts(dialog).some(text => rule.test(text)))
    assert.equal(texts(dialog).includes('Individual duration is not confirmed.'), day === 0)
    dialog.close()
  }
})

test('visual grouping requires the same week, day, resource and exact endpoints', () => {
  const base = a[0]
  const other = { ...base, id: 'other', block: { ...base.block, id: 'another' } }
  const items = [base, other, { ...base, week: 'different' }, { ...base, day: 1 },
    { ...base, resource: 'other' }, { ...base, span: { ...base.span, start: base.span.start + 1 } },
    { ...base, span: { ...base.span, end: base.span.end - 1 } }]
  const tiles = visualTiles(items)
  assert.deepEqual(tiles.map(t => t.members.length), [2, 1, 1, 1, 1, 1])
  assert.deepEqual(tiles.flatMap(t => t.members), items)
  assert.deepEqual(visualTiles([other])[0].members, [other])
  assert.deepEqual(visualTiles([find(a, 'W1-6')]), [])
})

test('alternatives remain separate from ordinary tiles and from other alternative blocks', () => {
  const alternate = id => ({ ...a[0], id, block: { id, alternate: true } })
  const items = [a[0], alternate('alt-1'), alternate('alt-2')]
  assert.deepEqual(visualTiles(items).map(t => t.members), items.map(item => [item]))
})

test('aggregate click exposes the original assignments and preserves all source counts', t => {
  const { main, dialog } = domFixture(t)
  const before = JSON.stringify(bundleA)
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, record().navigate)
  const tiles = main.nodes().filter(n => n.className?.startsWith('tile '))
  assert.equal(tiles.length, 4)
  const tile = tiles.find(n => n.className.includes('aggregate'))
  assert.ok(texts(tile).includes('? ×2'))
  assert.ok(texts(tile).includes('CP · Comets, Stars <b>&</b>'))
  assert.ok(texts(tile).includes('Coaches: Coach Sun, Coach Moon'))
  assert.equal(tile.title, undefined)
  assert.match(tile['aria-label'], /Block window/)
  assert.match(tile['aria-label'], /scope-review/)
  tile.click()
  const sections = dialog.children.filter(n => n.className === 'activity-detail')
  assert.equal(sections.length, 2)
  assert.ok(texts(sections[0]).includes('Coach Sun, Coach Moon'))
  assert.ok(texts(sections[1]).includes('Coach Sun'))
  assert.ok(!texts(sections[1]).some(s => s.includes('Comets')))
  assert.ok(texts(sections[1]).some(s => s.includes('ambiguous')))
  assert.ok(texts(main).includes('5 activities'))
  assert.ok(texts(main).includes('7 source activities · 1 in alternative blocks'))
  assert.equal(JSON.stringify(bundleA), before)
})

test('mixed timing and activity types remain distinguishable on a shared tile', t => {
  const { main, dialog } = domFixture(t)
  const source = structuredClone(fixture)
  const blocks = source.schedules[0].blocks
  const extra = structuredClone(blocks[0])
  extra.id = 'additional'
  extra.activities = [{ type: 'autonomy', group_ids: ['GRP-1'], start: extra.start, end: extra.end }]
  blocks.push(extra)
  const bundle = JSON.parse(buildPayloads(source).weeks.get('SYN-A'))
  show({ language: 'en', index, bundle, day: 0 }, main, dialog, record().navigate)
  const tile = main.nodes().find(n => n.className?.includes('aggregate'))
  assert.ok(texts(tile).includes('Mixed 09:00–10:00'))
  assert.ok(texts(tile).includes('CP, AUT · Comets, Stars <b>&</b>'))
  tile.click()
  assert.equal(texts(dialog).filter(s => s.includes('09:00–10:00')).length, 1)
  const rows = dialog.children.filter(n => n.className === 'activity-detail')
  assert.ok(texts(rows[0]).includes('Block window'))
  assert.ok(texts(rows[1]).includes('Block window'))
  assert.ok(texts(rows[2]).includes('Activity times'))
  assert.ok(texts(rows[2]).includes('AUT'))
})

test('one heading per panel, with visible assignments and warnings outside native disclosures', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, record().navigate)
  main.nodes().find(n => n.className?.includes('aggregate')).click()
  const [header, group, lesson] = dialog.children
  assert.equal(texts(dialog).filter(s => s === 'Rink North').length, 1)
  assert.ok(texts(header).includes('2 activities'))
  assert.equal(texts(dialog).filter(s => s.includes('Mon 1 Mar')).length, 1)
  assert.equal(texts(dialog).filter(s => s.includes('09:00–10:00')).length, 1)
  for (const row of [group, lesson]) {
    const info = row.children.find(n => n.tag === 'details')
    assert.equal(info.children[0].tag, 'summary')
    assert.ok(!info.open)
    assert.ok(texts(info).includes('Block W1-1'))
    assert.ok(texts(info).some(s => s.startsWith('Source status:')))
    assert.ok(row.children.some(n => n.className === 'detail-warning'))
  }
  assert.ok(texts(group.children[0]).includes('Coach Sun, Coach Moon'))
  assert.ok(texts(group.children[0]).includes('Comets, Stars <b>&</b>'))
  assert.ok(texts(lesson.children[0]).includes('CP'))
  assert.ok(lesson.children.some(n => n.textContent.includes('ambiguous')))
})

test('single activity reuses the compact panel and shows the alternative flag without expanding', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, record().navigate)
  main.nodes().find(n => n.className?.includes(' alternate')).click()
  const [header, row] = dialog.children
  assert.ok(texts(header).includes('1 activity'))
  assert.ok(texts(header).includes('Alternative'))
  assert.equal(row.children[0].className, 'assignments')
  assert.equal(row.children.at(-1).tag, 'details')
  assert.ok(texts(row.children.at(-1)).includes('Subtype: gym'))
  header.nodes().find(n => n.textContent === 'Close').click()
  assert.equal(dialog.open, false)
})

const catalogue = orderResources(JSON.parse(built.resources))

test('resource order and colours depend on the full catalogue, including entirely unused resources', () => {
  const options = preferences()
  const styles = resourceStyles(catalogue)
  for (const items of [a, [...a].reverse(), b, []]) {
    const lanes = lanesFor(items, options, catalogue)
    assert.deepEqual(lanes.map(([id]) => id), catalogue.map(r => r.id))
    assert.deepEqual(lanes.map(([id]) => styles.get(id)), [...styles.values()])
  }
  options.hideEmpty = true
  assert.deepEqual(lanesFor(b, options, catalogue).map(([id]) => id), ['RES-S', 'RES-L'])
  assert.deepEqual(lanesFor([], options, catalogue), [])
})

test('OR inside each filter, AND across categories, then visual aggregation', () => {
  const { filters } = preferences()
  assert.deepEqual(filterItems(a, filters), a)
  filters.resources = new Set(['RES-N', 'RES-S'])
  filters.coaches = new Set(['COA-1', 'COA-2'])
  filters.groups.add('GRP-1')
  filters.types.add('group_or_off_ice')
  const matches = filterItems(a, filters)
  assert.deepEqual(matches.map(item => item.block.id), ['W1-1', 'W1-3', 'W1-5'])
  assert.equal(visualTiles(matches)[0].members.length, 1)
  assert.equal(matches[0], a[0])
  assert.deepEqual(matches[0].coaches.ids, ['COA-1', 'COA-2'])
})

test('unassigned rows keep null, absent and empty states without inventing assignments', () => {
  const options = preferences()
  for (const key of ['groups', 'coaches']) {
    options.view = key
    options.filters[key].add(null)
    const matches = filterItems(a, options.filters)
    assert.ok(matches.length)
    assert.deepEqual(lanesFor(matches, options, catalogue), [[null, matches]])
    assert.ok(matches.every(item => !item[key].ids.length))
    options.filters[key].clear()
  }
})

test('multiple lanes retain one identity per source activity and count it only once', t => {
  const { main, dialog } = domFixture(t)
  const options = preferences()
  for (options.view of ['groups', 'coaches']) {
    const rows = lanesFor(a, options, catalogue)
    assert.equal(rows.flatMap(([, items]) => items).filter(item => item === a[0]).length, 2)
    assert.equal(new Set(rows.flatMap(([, items]) => items.map(item => item.id))).size, a.length)
    options.period = 'week'
    show({ index, bundle: bundleA, options, resources: catalogue, day: 0 }, main, dialog, () => {})
    assert.ok(texts(main).includes('Affichées · 7 activités'))
    assert.ok(texts(main).includes('Sans affectation'))
    const header = main.nodes().find(n => n.className === 'week-row')
    assert.equal(header.children.length, 8)
    main.nodes().find(n => n.className?.startsWith('entry ')).click()
    assert.ok(texts(dialog).includes('Fermer'))
    assert.ok(texts(dialog).includes('Comets, Stars <b>&</b>'))
    dialog.close()
  }
})

test('zoom scales marks, grid and tile widths together, preserving short uncertainty markers', t => {
  const { main, dialog } = domFixture(t)
  const options = preferences()
  for (options.zoom of [2, 3, 4, 6]) {
    show({ index, bundle: bundleB, options, day: 0 }, main, dialog, () => {})
    const nodes = main.nodes()
    const tick = nodes.find(n => n.className === 'axis').children[1]
    assert.equal(tick.style.left, 30 * options.zoom + 'px')
    assert.equal(nodes.filter(n => n.className === 'grid-line')[1].style.left, tick.style.left)
    const short = nodes.find(n => n.className?.includes(' short'))
    assert.equal(short.style.width, 10 * options.zoom + 'px')
    assert.ok(texts(short).includes('?'))
    short.click()
    assert.ok(texts(dialog).includes('groupe non identifié'))
    dialog.close()
  }
})

test('the second-sheet caveat is scoped to its week and follows the language', t => {
  const { main, dialog } = domFixture(t)
  const bundle = structuredClone(bundleA)
  bundle.week.reviewPending = true
  for (const language of ['fr', 'en']) {
    show({ index, bundle, language, day: 0 }, main, dialog, () => {})
    const notice = main.nodes().find(n => n.className === 'notice')
    assert.match(notice.textContent, language === 'fr' ? /seconde feuille/ : /second source sheet/)
    show({ index, bundle: bundleB, language, day: 0 }, main, dialog, () => {})
    assert.ok(!main.nodes().some(n => n.className === 'notice'))
  }
})

test('resource colour survives a different lane position and a week change', t => {
  const { main, dialog } = domFixture(t)
  const options = preferences()
  const colours = resourceStyles(catalogue)
  options.hideEmpty = true
  for (const [bundle, day] of [[bundleA, 0], [bundleB, 2]]) {
    show({ index, bundle, resources: catalogue, options, day }, main, dialog, () => {})
    const lane = main.nodes().find(n => n.className === 'lane' && texts(n).includes('Rink South'))
    const tile = lane.nodes().find(n => n.className?.startsWith('tile '))
    assert.ok(tile.className.split(' ').includes(colours.get('RES-S')))
  }
})

test('aggregate editor applies only to the chosen member and group view stays read-only', async t => {
  const { main, dialog } = domFixture(t)
  const commands = []
  const state = { index, language: 'en', day: 0, bundle: { ...bundleA, activities: a },
    options: preferences(), resources: bundleA.resources,
    editor: { submit: async command => { commands.push(command); return true } } }
  show(state, main, dialog, record().navigate)
  main.nodes().find(n => n.className?.includes('aggregate')).click()
  const actions = dialog.nodes().filter(n => n.textContent === 'Edit')
  assert.equal(actions.length, 2)
  actions[1].click()
  const form = dialog.children[0]
  form.nodes().find(n => n.name === 'comment').value = 'Individual note'
  await form.submit({ preventDefault() {} })
  assert.equal(commands.length, 1)
  assert.equal(commands[0].id, a[1].id)
  assert.equal(commands[0].fields.comment, 'Individual note')
  assert.deepEqual(commands[0].fields.coaches, a[1].coaches.ids)
  state.options.view = 'groups'
  show(state, main, dialog, record().navigate)
  main.nodes().find(n => n.className?.startsWith('tile ')).click()
  assert.ok(!texts(dialog).includes('Edit'))
  assert.ok(!texts(main).includes('New activity'))
})



test('five-minute movement preserves duration, replaces only the origin coach and removes duplicates', () => {
  const item = { ...a[0], span: { start: 541, end: 599 } }
  const move = (to, delta) => proposal(item, 'coaches', 'COA-1', to, null, delta, 4).fields
  assert.deepEqual(move('COA-9', 21).coaches, ['COA-2', 'COA-9'])
  assert.deepEqual(move('COA-2', 0).coaches, ['COA-2'])
  assert.deepEqual(move('COA-1', 21).span, { start: 546, end: 604 })
  assert.deepEqual(move('COA-9', 0).groups, item.groups.ids)
  assert.equal(proposal(item, 'resources', 'RES-N', 'RES-X', null, 0, 4).fields.resource, 'RES-X')
})

test('resize at each zoom changes just one endpoint and rejects inverted or out-of-day intervals', () => {
  for (const zoom of [2, 3, 4, 6]) {
    const resize = (edge, minutes) => proposal(a[0], 'resources', 'RES-N', 'RES-N', edge, minutes * zoom, zoom)
    assert.deepEqual(resize('start', 9).fields.span, { start: 550, end: 600 })
    assert.deepEqual(resize('end', -6).fields.span, { start: 540, end: 595 })
    assert.equal(resize('end', -60), null)
    assert.equal(resize('start', -550), null)
    assert.equal(resize('end', 900), null)
  }
})

test('pointer capture accounts for horizontal scrolling, Escape, cancellation and click threshold', t => {
  domFixture(t)
  const panel = new Element()
  const tile = new Element()
  const rows = new Element()
  let left = 180
  rows.getBoundingClientRect = () => ({ left, top: 10, height: 60 })
  tile.closest = () => tile
  tile.dataset = {}
  tile.setPointerCapture = () => {}
  tile.hasPointerCapture = () => false
  rows.closest = () => rows
  globalThis.window = new Element()
  globalThis.innerWidth = 1200
  t.after(() => { delete globalThis.window; delete globalThis.innerWidth })
  document.elementFromPoint = () => rows
  document.body = new Element()
  Element.prototype.remove = () => {}
  t.after(() => { delete Element.prototype.remove })
  const changes = []
  gestures(panel, new Map([[tile, { item: a[0], id: 'RES-N', rows }]]),
    new Map([[rows, { id: 'RES-X', rows, start: 540, title: 'Room' }]]),
    preferences(), { submit: change => changes.push(change) })
  const down = { target: tile, clientX: 200, clientY: 20, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 }
  const end = { ...down, clientX: 220 }
  panel.pointerdown(down)
  panel.pointerup(down)
  for (const cancel of [() => window.keydown({ key: 'Escape' }), () => panel.pointercancel(end)]) {
    panel.pointerdown(down)
    panel.pointermove(end)
    cancel()
    panel.pointerup(end)
  }
  assert.equal(changes.length, 0)
  panel.pointerdown(down)
  left -= 40
  panel.pointerup(end)
  assert.equal(changes.length, 1)
  assert.equal(changes[0].id, a[0].id)
  assert.equal(changes[0].fields.resource, 'RES-X')
  assert.equal(changes[0].fields.span.start, 555)
})

test('mouse resize still submits an edge change in the same lane', t => {
  domFixture(t)
  const panel = new Element()
  const tile = new Element()
  const rows = new Element()
  rows.getBoundingClientRect = () => ({ left: 180, top: 10, height: 60 })
  tile.closest = () => tile
  tile.dataset = { edge: 'end' }
  tile.setPointerCapture = () => {}
  tile.hasPointerCapture = () => false
  rows.closest = () => rows
  globalThis.window = new Element()
  globalThis.innerWidth = 1200
  t.after(() => { delete globalThis.window; delete globalThis.innerWidth })
  document.elementFromPoint = () => rows
  document.body = new Element()
  Element.prototype.remove = () => {}
  t.after(() => { delete Element.prototype.remove })
  const changes = []
  gestures(panel, new Map([[tile, { item: a[0], id: 'RES-N', rows }]]),
    new Map([[rows, { id: 'RES-N', rows, start: 540, title: 'Room' }]]),
    preferences(), { submit: change => changes.push(change) })
  const down = { target: tile, clientX: 200, clientY: 20, pointerId: 4, pointerType: 'mouse', isPrimary: true, button: 0 }
  panel.pointerdown(down)
  panel.pointermove({ ...down, clientX: 260 })
  panel.pointerup({ ...down, clientX: 260 })
  assert.equal(changes.length, 1)
  assert.equal(changes[0].id, a[0].id)
  assert.equal(changes[0].fields.span.start, a[0].span.start)
  assert.notEqual(changes[0].fields.span.end, a[0].span.end)
})

test('touch and pen never start a drag or resize, and taps still open the activity', t => {
  domFixture(t)
  const panel = new Element()
  const tile = new Element()
  const rows = new Element()
  rows.getBoundingClientRect = () => ({ left: 180, top: 10, height: 60 })
  tile.closest = () => tile
  tile.setPointerCapture = () => {}
  tile.hasPointerCapture = () => false
  rows.closest = () => rows
  globalThis.window = new Element()
  globalThis.innerWidth = 1200
  t.after(() => { delete globalThis.window; delete globalThis.innerWidth })
  document.elementFromPoint = () => rows
  document.body = new Element()
  Element.prototype.remove = () => {}
  t.after(() => { delete Element.prototype.remove })
  const changes = []
  // Same lane, so the only reason to refuse is the pointer type.
  gestures(panel, new Map([[tile, { item: a[0], id: 'RES-N', rows }]]),
    new Map([[rows, { id: 'RES-N', rows, start: 540, title: 'Room' }]]),
    preferences(), { submit: change => changes.push(change) })
  for (const edge of [undefined, 'end'])
    for (const pointerType of ['touch', 'pen']) {
      tile.dataset = edge ? { edge } : {}
      const down = { target: tile, clientX: 200, clientY: 20, pointerId: 2, pointerType, isPrimary: true, button: 0 }
      const end = { ...down, clientX: 260 }
      panel.pointerdown(down)
      panel.pointermove(end)
      panel.pointerup(end)
      assert.equal(document.body.children.length, 0, `${pointerType} ${edge ?? 'move'} must not show a destination`)
    }
  assert.equal(changes.length, 0)
  // A tap (no drag) must not be swallowed, so the activity opens normally.
  let prevented = false
  const tap = { detail: 1, preventDefault: () => { prevented = true }, stopPropagation() {} }
  panel.pointerdown({ target: tile, clientX: 200, clientY: 20, pointerId: 3, pointerType: 'touch', isPrimary: true, button: 0 })
  panel.pointerup({ target: tile, clientX: 200, clientY: 20, pointerId: 3, pointerType: 'touch', isPrimary: true, button: 0 })
  panel.click(tap)
  assert.equal(prevented, false)
})

test('only explicit aggregate selection enables handles, restricted to editable daily views', t => {
  const { main, dialog } = domFixture(t)
  const state = { index, bundle: { ...bundleA, activities: a }, editor: {}, language: 'en',
    options: preferences(), day: 0, resources: bundleA.resources }
  const redraw = () => show(state, main, dialog, record().navigate, redraw)
  const aggregate = () => main.nodes().find(n => n.className?.includes('aggregate'))
  redraw()
  assert.ok(!aggregate().className.includes('movable'))
  aggregate().click()
  dialog.nodes().filter(n => n.textContent === 'Select for dragging')[1].click()
  assert.equal(state.editor.selected, a[1].id)
  assert.equal(aggregate().children.filter(n => n['data-edge']).length, 2)
  for (const [view, period, editor] of [['groups', 'day', {}], ['resources', 'week', {}], ['resources', 'day', null]]) {
    Object.assign(state.options, { view, period })
    state.editor = editor
    redraw()
    assert.equal(main.nodes().some(n => n['data-edge']), false)
  }
})

test('merge form requires a second explicit choice and allows a different survivor', async t => {
  const { dialog } = domFixture(t)
  const commands = []
  const state = { bundle: { ...bundleA, activities: a }, resources: bundleA.resources,
    language: 'en', editor: { submit: async command => { commands.push(command); return true } } }
  operationForm(dialog, state, a[0], 'merge')
  const form = dialog.children[0]
  const submit = () => form.submit({ preventDefault() {} })
  await submit()
  assert.equal(commands.length, 0)
  const picks = form.nodes().filter(n => n.type === 'checkbox')
  picks[1].checked = true
  picks[1].change()
  const keep = form.nodes().find(n => n.tag === 'select')
  keep.value = keep.options[1].value
  await submit()
  assert.deepEqual(commands[0].fields.ids, [a[0].id, a[2].id])
  assert.equal(commands[0].id, a[2].id)
})

test('split form keeps participant choices blank until assigned and submits separate parts', async t => {
  const { dialog } = domFixture(t)
  const commands = []
  const state = { bundle: bundleA, resources: bundleA.resources, language: 'en',
    editor: { submit: async command => { commands.push(command); return true } } }
  operationForm(dialog, state, a[1], 'split')
  const form = dialog.children[0]
  const people = form.nodes().filter(n => n.tag === 'select' && n.required)
  assert.equal(people.length, 2)
  for (const person of people) assert.equal(person.options[0].value, '')
  people[0].value = '1'
  people[1].value = '0'
  form.nodes().find(n => n.type === 'checkbox').checked = true
  await form.submit({ preventDefault() {} })
  const { parts } = commands[0].fields
  assert.deepEqual(parts.map(p => p.participants), [[1], [0]])
  assert.deepEqual(parts.map(p => p.coaches), [['COA-1'], []])
})

test('the print menu renders the current view into the print host and opens the print dialog once', t => {
  const { main, dialog } = domFixture(t)
  const host = new Element()
  const doc = document
  doc.getElementById = id => (id === 'print-sheet' ? host : null)
  let printed = 0
  globalThis.print = () => { printed += 1 }
  t.after(() => { delete doc.getElementById; delete globalThis.print })
  const state = { index, bundle: { ...bundleA, activities: a }, editor: { dirty: true, draft: false }, language: 'en',
    options: preferences(), day: 0, resources: bundleA.resources }
  show(state, main, dialog, record().navigate)
  const trigger = main.nodes().find(n => n.textContent === 'PDF')
  assert.ok(trigger, 'print button is shown in the week header')
  assert.equal(printed, 0)
  trigger.click()
  assert.equal(printed, 0, 'the button opens the menu first; nothing prints yet')
  const current = main.nodes().find(n => n.textContent === 'Current view and filters')
  assert.ok(current, 'the menu offers the current view and filters')
  current.click()
  assert.equal(printed, 1)
  assert.ok(host.nodes().some(n => n.className === 'ps-sheet'))
  assert.ok(host.nodes().some(n => typeof n.textContent === 'string' && n.textContent.includes('Unsaved changes')))
})

test('detailed aggregate tiles grow with their associations; only their track grows', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, record().navigate)
  const tile = main.nodes().find(n => n.className?.includes('aggregate'))
  assert.ok(tile.children.some(n => n.className === 'assoc'), 'associations are shown in detailed mode')
  const height = parseFloat(tile.style.height)
  assert.ok(height > 68, 'the tile grows to its content')
  const track = main.nodes().find(n => n.className === 'track' && n.children.includes(tile))
  assert.ok(parseFloat(track.style.height) >= height + 6, 'the track holds the tile')
  for (const other of main.nodes().filter(n => n.className === 'track' && n !== track)) {
    assert.equal(other.style.height, undefined, 'other tracks keep their height')
  }
})

test('secondary actions and fidelity start collapsed while save stays accessible', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: { ...bundleA, activities: a }, day: 0, options: preferences(),
    editor: { dirty: true } }, main, dialog, record().navigate)
  const section = name => main.nodes().find(n => n.className === name)
  assert.ok(!section('source-info').open)
  assert.ok(texts(section('source-info')).includes('Source fidelity'))
  assert.ok(!section('secondary-actions').open)
  assert.ok(texts(section('secondary-actions')).includes('New week'))
  assert.ok(section('row planner-actions').children.some(n => n.textContent === 'Save' && !n.disabled))
  assert.ok(texts(main).includes('Unsaved changes'))
})

test('the inspector pairs private lessons independently and pages through visible slots', t => {
  const { main, dialog } = domFixture(t)
  show({ language: 'en', index, bundle: bundleA, day: 0 }, main, dialog, record().navigate)
  main.nodes().find(n => n.className?.includes('aggregate')).click()
  const pairs = dialog.nodes().find(n => n.className === 'lesson-pairs')
  assert.equal(pairs.children.length, 4)
  assert.equal(pairs.children[2].textContent, 'Coach Sun')
  assert.ok(!texts(pairs).includes('Coach Moon'))
  const page = label => dialog.nodes().find(n => n.textContent === label)
  assert.ok(page('Previous slot').disabled)
  page('Next slot').click()
  assert.ok(texts(dialog).some(s => s.includes('10:00–10:45')))
  page('Previous slot').click()
  assert.ok(texts(dialog).includes('2 activities'))
})
