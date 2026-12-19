import test from 'node:test'
import assert from 'node:assert/strict'
import { weeklyInsights } from '../insights.js'

const activity = (start, end, extra = {}) => ({
  day: 0, type: 'cp', resource: 'ice', block: { alternate: false },
  span: start === null ? null : { start, end }, timeSource: 'activity',
  coaches: { ids: ['c'] }, participants: { items: [] }, ...extra
})

test('measure the union per coach per day, preferring individual times over estimates', () => {
  const input = Object.freeze([
    activity(60, 120), activity(90, 135, { timeSource: 'block' }),
    activity(135, 150), activity(60, 120, { day: 1 }),
    activity(null, null), activity(0, 100, { cancelled: true }),
    activity(0, 100, { block: { alternate: true } })
  ])
  const result = weeklyInsights(input)
  assert.deepEqual(result.daily, [4, 1, 0, 0, 0, 0, 0])
  assert.deepEqual(result.workloads, [{ id: 'c', individual: 135, estimated: 15, unknown: 1 }])
  assert.deepEqual(result.uncertain, [input[1], input[4]])
  assert.equal(result.conflicts.length, 1)
  assert.equal(result.conflicts[0].kind, 'coach')
})

test('sharing a rink alone is valid, check known private skaters independently', () => {
  const lesson = (id, status) => activity(0, 15, { coaches: { ids: [id] },
    participants: { items: [{ skaterId: 's', status }] } })
  const result = weeklyInsights([lesson('c', 'matched'), lesson('d', 'listed'),
    lesson('e', 'unconfirmed'), lesson('f', 'ambiguous')])
  assert.deepEqual(result.conflicts.map(c => [c.kind, c.id]), [['skater', 's']])
  assert.equal(result.workloads.length, 4)
})

test('flag missing coaches for lessons only', () => {
  const input = ['cp', 'group_or_off_ice', 'autonomy', 'resurface'].map(type =>
    activity(0, 15, { type, coaches: { ids: [] } }))
  assert.deepEqual(weeklyInsights(input).unassigned, input.slice(0, 2))
})
