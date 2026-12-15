import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, statSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { fixture } from '../synthetic.mjs'
import { createSession, launchOptions } from '../server.mjs'
import { openWorking } from '../working.mjs'
import { project } from '../adapter.js'
import { interval } from '../editor.js'
import { preferences, lanesFor, filterItems } from '../consultation.js'
import { visualTiles } from '../view.js'

const read = path => readFileSync(path, 'utf8')
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'planner-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const ref = join(dir, 'reference.json')
  const path = join(dir, 'planner-working.json')
  writeFileSync(ref, JSON.stringify(fixture), { mode: 0o600 })
  const work = openWorking(ref)
  const rows = JSON.parse(read(path)).activities
  return { ref, path, work, rows }
}

test('initialisation snapshots source once, preserves unique IDs and refuses broken schedules', t => {
  const { ref, path, rows } = setup(t)
  assert.equal(statSync(path).mode & 0o777, 0o600)
  assert.deepEqual(JSON.parse(read(path)).source, fixture)
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length)
  const bytes = read(path)
  openWorking(ref)
  assert.equal(read(path), bytes)
  rows[1].id = rows[0].id
  for (const bad of [JSON.stringify({ ...JSON.parse(bytes), activities: rows }), '{']) {
    writeFileSync(path, bad)
    assert.throws(() => openWorking(ref))
    assert.equal(read(path), bad)
  }
})

test('move a single shared activity across weeks, retain participants, history and source counts', t => {
  const { ref, path, work, rows } = setup(t)
  const before = read(path)
  const [first, second] = project(work.week('SYN-A'))
  const fields = { ...rows[1].fields, week: 'SYN-B', day: 6, resource: 'RES-X',
    span: interval('23:00', '24:00'), comment: 'Training' }
  work.apply({ action: 'update', id: second.id, fields })
  const a = work.week('SYN-A')
  assert.equal(a.week.summary.activities, 7)
  assert.equal(project(a).length, 6)
  assert.deepEqual(project(a)[0], first)
  const moved = project(work.week('SYN-B')).find(x => x.id === second.id)
  assert.deepEqual(moved, { ...second, ...fields, coaches: second.coaches, groups: second.groups,
    change: 'Modified', timeSource: 'activity' })
  assert.equal(read(path), before)
  work.save()
  assert.equal(read(path + '.bak'), before)
  assert.equal(statSync(path + '.bak').mode & 0o777, 0o600)
  assert.equal(read(ref), JSON.stringify(fixture))
  assert.deepEqual(openWorking(ref).week('SYN-B'), work.week('SYN-B'))
})

test('creation and duplication make independent IDs without historical claims', t => {
  const { work, rows } = setup(t)
  const { id, fields } = rows[1]
  const copy = work.apply({ action: 'duplicate', id, fields: { ...fields, day: 4 } })
  const added = work.apply({ action: 'create', fields })
  assert.equal(new Set([id, copy, added]).size, 3)
  const item = project(work.week('SYN-A')).find(x => x.id === copy)
  assert.equal(item.block.id, null)
  assert.equal(item.sourceStatus, undefined)
  assert.equal(item.participants.items[0].status, 'unconfirmed')
  assert.equal(item.day, 4)
  assert.equal(item.change, 'Created')
})

test('cancel and restore persist alternatives and recompute all views with active filters', t => {
  const { work, rows, ref } = setup(t)
  const { id, fields } = rows[0]
  const options = preferences()
  work.apply({ action: 'update', id, fields: { ...fields, coaches: ['COA-9'], groups: ['GRP-9'], resource: 'RES-X' } })
  const week = work.week('SYN-A')
  assert.equal(project(week)[0].timeSource, 'block')
  for (const [view, key] of Object.entries({ resources: 'RES-X', coaches: 'COA-9', groups: 'GRP-9' })) {
    options.view = view
    options.filters[view].add(key)
    const visible = filterItems(project(week), options.filters)
    assert.deepEqual(lanesFor(visible, options, week.resources)[0][1].map(a => a.id), [id])
    assert.equal(visualTiles(visible)[0].members.length, 1)
  }
  const alt = project(week).find(x => x.block.alternate)
  work.apply({ action: 'cancel', id: alt.id })
  work.save()
  const reopened = openWorking(ref)
  assert.equal(project(reopened.week('SYN-A')).length, 6)
  reopened.apply({ action: 'restore', id: alt.id })
  assert.deepEqual(project(reopened.week('SYN-A')).find(x => x.id === alt.id), alt)
})

test('reject invalid fields before changing memory, allow historical unknown times', t => {
  const { work, rows } = setup(t)
  const { id, fields } = rows[0]
  for (const invalid of [{ week: 'missing' }, { day: 7 }, { day: -1 }, { span: null },
    { span: { start: 15, end: 14 } }, { coaches: ['missing'] }, { groups: ['missing'] },
    { groups: ['GRP-1', 'GRP-1'] }, { resource: 'missing' }, { type: 'invalid' }])
    assert.throws(() => work.apply({ action: 'update', id, fields: { ...fields, ...invalid } }))
  assert.throws(() => interval('08:00', '08:00'))
  assert.throws(() => interval('08:00', '', true))
  assert.equal(work.dirty, false)
  const unknown = rows.find(r => !r.fields.span)
  work.apply({ action: 'update', id: unknown.id, fields: { ...unknown.fields, span: interval('', '', true) } })
})

test('failed backup leaves disk intact and pending changes available for retry', t => {
  const { work, path, rows } = setup(t)
  const before = read(path)
  work.apply({ action: 'cancel', id: rows[0].id })
  mkdirSync(path + '.bak')
  assert.throws(() => work.save())
  assert.equal(work.dirty, true)
  assert.equal(read(path), before)
  assert.equal(work.week('SYN-A').activities[0].cancelled, true)
  rmSync(path + '.bak', { recursive: true })
  work.save()
  assert.equal(work.dirty, false)
})

test('only authenticated edit sessions can change and save a schedule', async t => {
  const { ref, rows, path } = setup(t)
  for (const args of [[], ['--file', ref], ['--edit', ref]]) {
    const options = launchOptions(args)
    const { server, listen, secret } = createSession(options)
    listen(0)
    await once(server, 'listening')
    try {
      const base = 'http://127.0.0.1:' + server.address().port
      const post = (route, token = secret, extra = {}) => fetch(base + '/api/' + route, {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentWeek: 'SYN-A', ...(route === 'save' ? { action: 'save' }
          : { action: 'cancel', id: rows[0].id }), ...extra })
      })
      for (const route of ['edit', 'save']) {
        if (!options.working) assert.equal((await post(route)).status, 405)
        else {
          assert.equal(options.port, 18766)
          assert.equal((await post(route, 'wrong')).status, 401)
          assert.equal((await post(route, secret, { path: ref })).status, 400)
          const response = await post(route)
          assert.equal(response.status, 200)
          assert.equal((await response.json()).dirty, route === 'edit')
        }
      }
    } finally {
      await new Promise(resolve => server.close(resolve))
    }
  }
  assert.equal(JSON.parse(read(path)).activities[0].cancelled, true)
})

test('merge keeps chosen identity, unions assignments, archives other rows and survives reopening', t => {
  const { work, rows, ref, path } = setup(t)
  const { id, fields } = rows[1]
  const copy = work.apply({ action: 'duplicate', id, fields: { ...fields, coaches: ['COA-2', 'COA-1'], groups: ['GRP-1'] } })
  const span = interval('08:33', '11:07')
  const merge = ids => work.apply({ action: 'merge', id, fields: { ids, span } })
  assert.throws(() => merge([id, rows[0].id]))
  assert.throws(() => merge([id, id]))
  assert.equal(merge([copy, id]), id)
  assert.throws(() => work.apply({ action: 'cancel', id: copy }))
  work.save()
  assert.equal(JSON.parse(read(path + '.bak')).version, 1)
  assert.equal(JSON.parse(read(path)).version, 2)
  assert.equal(JSON.parse(read(path)).activities.find(a => a.id === copy).replacedBy, id)
  const active = project(openWorking(ref).week('SYN-A'))
  assert.equal(active.length, 7)
  const merged = active.find(a => a.id === id)
  assert.deepEqual(merged.span, span)
  assert.deepEqual(merged.coaches.ids, ['COA-1', 'COA-2'])
  assert.deepEqual(merged.groups.ids, ['GRP-1'])
  assert.equal(merged.participants.items.filter(p => p.skaterId).length, 1)
  assert.equal(merged.participants.items.filter(p => !p.skaterId).length, 2)
  assert.equal(merged.block.id, 'W1-1')
})

test('merge rejects other days, resources, weeks and cancelled activities without changing the retained row', t => {
  const { work, rows } = setup(t)
  const { id, fields } = rows[0]
  for (const diff of [{ week: 'SYN-B' }, { day: 2 }, { resource: 'RES-X' }, {}]) {
    const other = work.apply({ action: 'create', fields: { ...fields, ...diff } })
    if (!Object.keys(diff).length) work.apply({ action: 'cancel', id: other })
    const before = work.week('SYN-A')
    assert.throws(() => work.apply({ action: 'merge', id, fields: { ids: [id, other], span: fields.span } }))
    assert.deepEqual(work.week('SYN-A'), before)
  }
})

test('split requires complete exclusive participant distribution and validates both parts atomically', t => {
  const { work, rows, ref } = setup(t)
  const { id } = rows[1]
  const original = project(work.week('SYN-A'))[1]
  const first = { span: interval('09:00', '09:13'), resource: 'RES-N', coaches: ['COA-1'], groups: [], participants: [1] }
  const second = { span: interval('10:15', '11:00'), resource: 'RES-X', coaches: [], groups: ['GRP-2'], participants: [0] }
  const split = b => work.apply({ action: 'split', id, fields: { parts: [first, b] } })
  for (const invalid of [{ participants: [] }, { participants: [0, 1] }, { resource: 'missing' }, { span: null }])
    assert.throws(() => split({ ...second, ...invalid }))
  assert.equal(work.dirty, false)
  assert.equal(split(second), id)
  work.save()
  const active = project(openWorking(ref).week('SYN-A'))
  const a = active.find(x => x.id === id)
  const b = active.find(x => x.splitFrom === id)
  assert.equal(active.length, 8)
  assert.notEqual(b.id, id)
  assert.deepEqual(a.sourceWindow, original.sourceWindow)
  assert.deepEqual(b.block, original.block)
  assert.deepEqual(b.groups.ids, second.groups)
  assert.deepEqual(b.coaches.ids, [])
  assert.deepEqual([...b.participants.items, ...a.participants.items], original.participants.items)
})

const newWeek = (work, fields = {}) => work.apply({ action: 'createWeek', fields: {
  code: 'D-1', dateStart: '2032-03-15', mode: 'blank', ...fields
} })
const template = (work, name, includeCP = false) => work.apply({ action: 'createTemplate',
  fields: { week: 'SYN-A', name, includeCP } })

test('blank draft has its own seasonal code, handles ISO year rollover and rejects collisions', t => {
  const { work, path, ref } = setup(t)
  const before = read(path)
  for (const fields of [{ dateStart: '2032-03-16' }, { dateStart: '2032-02-30' },
    { dateStart: '2032-03-08' }, { code: 'syn-a' }, { code: 'bad/path' }, { mode: 'other' }])
    assert.throws(() => newWeek(work, fields))
  assert.equal(work.dirty, false)
  newWeek(work, { code: 'Season-42', dateStart: '2032-12-27' })
  assert.equal(work.week('Season-42').week.isoWeek, 53)
  newWeek(work, { dateStart: '2033-01-03' })
  const draft = work.week('D-1')
  assert.deepEqual(draft.week, { code: 'D-1', dateStart: '2033-01-03', status: 'draft', isoWeek: 1 })
  assert.deepEqual(project(draft), [])
  assert.equal(work.week('SYN-A').week.status, undefined)
  assert.throws(() => newWeek(work))
  assert.throws(() => newWeek(work, { code: 'D-2', dateStart: draft.week.dateStart }))
  assert.equal(read(path), before)
  work.save()
  assert.equal(JSON.parse(read(path)).version, 3)
  assert.equal(read(path + '.bak'), before)
  assert.deepEqual(openWorking(ref).index(), work.index())
})

test('copy retains useful fields and timing provenance, excluding alternatives, cancellations, merged rows and CP', t => {
  const { work, rows, ref } = setup(t)
  const [first, , third] = rows
  work.apply({ action: 'update', id: first.id, fields: { ...first.fields, comment: 'Keep this' } })
  work.apply({ action: 'merge', id: first.id, fields: { ids: [third.id, first.id], span: first.fields.span } })
  work.apply({ action: 'cancel', id: rows[4].id })
  const source = work.week('SYN-A').activities
  newWeek(work, { mode: 'week', source: 'SYN-A' })
  const copied = project(work.week('D-1'))
  assert.equal(copied.length, 3)
  assert.equal(copied[0].comment, 'Keep this')
  assert.ok(copied.some(a => a.timeSource === 'unknown' && a.span === null))
  assert.ok(copied.some(a => a.timeSource === 'block'))
  for (const item of copied) {
    const origin = source.find(a => a.id === item.copiedFrom.activityId)
    assert.ok(origin && !origin.cancelled && !origin.block.alternate && origin.type !== 'cp')
    assert.equal(item.copiedFrom.week, 'SYN-A')
    assert.equal(item.sourceStatus, undefined)
    for (const key of ['day', 'resource', 'type', 'span', 'comment', 'timeSource'])
      assert.deepEqual(item[key], origin[key])
    for (const key of ['groups', 'coaches']) assert.deepEqual(item[key].ids, origin[key].ids)
  }
  newWeek(work, { code: 'D-2', dateStart: '2032-03-22', mode: 'week', source: 'SYN-B' })
  assert.equal(project(work.week('D-2')).length, 3)
  assert.deepEqual(work.week('SYN-A').activities, source)
  work.save()
  const reopened = openWorking(ref)
  assert.deepEqual(reopened.week('D-1'), work.week('D-1'))
  const all = reopened.index().weeks.flatMap(w => reopened.week(w.code).activities)
  assert.equal(new Set(all.map(a => a.id)).size, all.length)
})

test('named snapshots are independent, require CP opt-in and can be deleted without affecting drafts', t => {
  const { work, rows, path, ref } = setup(t)
  const initial = read(path)
  const plain = template(work, 'Regular')
  const id = template(work, 'With slots', true)
  assert.throws(() => template(work, ' REGULAR '))
  assert.throws(() => template(work, ' '))
  assert.equal(initial, read(path))
  const before = project(work.week('SYN-A'))
  work.apply({ action: 'cancel', id: rows[0].id })
  work.save()
  const saved = JSON.parse(read(path))
  assert.equal(saved.templates[0].items.length, 5)
  assert.ok(!JSON.stringify(saved.templates).includes('SKA-1'))
  const active = openWorking(ref)
  assert.deepEqual(active.index().templates, [{ id: plain, name: 'Regular' }, { id, name: 'With slots' }])
  newWeek(active, { mode: 'template', source: id })
  assert.equal(project(active.week('D-1')).length, 5)
  newWeek(active, { mode: 'template', source: id, includeCP: true, code: 'D-2', dateStart: '2032-03-22' })
  const copy = project(active.week('D-2'))
  assert.equal(copy.length, 6)
  const cp = copy.find(a => a.type === 'cp')
  assert.deepEqual(cp.participants.items, [])
  assert.deepEqual(cp.span, before[1].span)
  assert.deepEqual(cp.coaches.ids, before[1].coaches.ids)
  assert.equal(cp.copiedFrom.templateId, id)
  assert.equal(cp.copiedFrom.activityId, rows[1].id)
  assert.throws(() => active.apply({ action: 'deleteTemplate', id, fields: { confirmed: false } }))
  active.apply({ action: 'deleteTemplate', id, fields: { confirmed: true } })
  assert.throws(() => newWeek(active, { mode: 'template', source: id, dateStart: '2032-03-29', code: 'D-3' }))
  active.save()
  const reopened = openWorking(ref)
  assert.equal(reopened.index().templates.length, 1)
  assert.deepEqual(project(reopened.week('D-2')), copy)
})

test('draft edits use existing commands, preserve v2 backup and reject unsupported formats', t => {
  const { work, path, rows, ref } = setup(t)
  const { id, fields } = rows[0]
  const part = { ...fields, participants: [] }
  work.apply({ action: 'split', id, fields: { parts: [part, part] } })
  work.save()
  const v2 = read(path)
  assert.equal(JSON.parse(v2).version, 2)
  const editor = openWorking(ref)
  newWeek(editor)
  const draft = { ...fields, week: 'D-1' }
  const first = editor.apply({ action: 'create', fields: draft })
  const second = editor.apply({ action: 'duplicate', id: first, fields: draft })
  editor.apply({ action: 'cancel', id: second })
  editor.apply({ action: 'restore', id: second })
  editor.apply({ action: 'merge', id: first, fields: { ids: [first, second], span: draft.span } })
  editor.apply({ action: 'update', id: first, fields: { ...draft, day: 4 } })
  editor.apply({ action: 'split', id: first, fields: { parts: [part, part] } })
  assert.equal(read(path), v2)
  editor.save()
  assert.equal(read(path + '.bak'), v2)
  const reopened = openWorking(ref)
  assert.equal(project(reopened.week('D-1')).length, 2)
  assert.equal(project(reopened.week('D-1'))[0].day, 4)
  for (const version of [1, 2, 4]) {
    const bad = JSON.stringify({ ...JSON.parse(read(path)), version })
    writeFileSync(path, bad)
    assert.throws(() => openWorking(ref))
    assert.equal(read(path), bad)
  }
})

test('week and template commands use authenticated edit routes and refresh navigation', async t => {
  const { ref } = setup(t)
  for (const args of [[], ['--file', ref], ['--edit', ref]]) {
    const { server, listen, secret } = createSession(launchOptions(args))
    listen(0)
    await once(server, 'listening')
    try {
      const base = 'http://127.0.0.1:' + server.address().port
      const headers = { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' }
      const post = (action, fields, auth = true, currentWeek = 'SYN-A') => fetch(base + '/api/edit', {
        method: 'POST', headers: auth ? headers : {}, body: JSON.stringify({ currentWeek, action, fields })
      })
      for (const [action, fields] of [
        ['createTemplate', { week: 'SYN-A', name: 'Schedule' }],
        ['createWeek', { code: 'NEW', dateStart: '2032-03-15', mode: 'blank' }]]) {
        if (args[0] !== '--edit') {
          assert.equal((await post(action, fields)).status, 405)
          continue
        }
        assert.equal((await post(action, fields, false)).status, 401)
        const response = await post(action, fields)
        assert.equal(response.status, 200)
        const body = await response.json()
        assert.equal(body.index.templates.length, 1)
        assert.equal(body.week.code, action === 'createWeek' ? 'NEW' : 'SYN-A')
      }
      if (args[0] === '--edit') {
        const get = async path => (await fetch(base + path, { headers })).json()
        const index = await get('/api/weeks')
        assert.equal(index.weeks.length, 3)
        assert.deepEqual(Object.keys(index.templates[0]).sort(), ['id', 'name'])
        assert.equal((await get('/api/weeks/NEW')).week.status, 'draft')
        assert.equal((await post('createTemplate', { name: 'Empty', week: 'NEW' }, true, 'NEW')).status, 200)
      }
    } finally { await new Promise(resolve => server.close(resolve)) }
  }
})
