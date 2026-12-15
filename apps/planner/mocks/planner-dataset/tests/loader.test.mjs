import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../synthetic.mjs'
import { normalizeSource, toIndex, toWeekPayload } from '../contract.js'
import { loadIndex, loadWeek } from '../loader.js'

const model = normalizeSource(fixture)
const index = toIndex(model)
const week = toWeekPayload(model, 'SYN-A')

test('loader sends the access code only in the header, with no caching or redirects', async t => {
  const seen = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    seen.push([url, options])
    return Response.json(url === '/api/weeks' ? index : week)
  })
  const loadedIndex = await loadIndex('test-code')
  const loadedWeek = await loadWeek('test-code', 'SYN-A')
  assert.deepEqual(loadedIndex, index)
  assert.deepEqual(loadedWeek, JSON.parse(JSON.stringify(week)))
  for (const [url, options] of seen) {
    assert.ok(!url.includes('test-code'))
    assert.equal(options.headers.Authorization, 'Bearer test-code')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.redirect, 'error')
  }
  assert.equal(seen[1][0], '/api/weeks/SYN-A')
  assert.ok(Object.isFrozen(loadedWeek.week.blocks[0].activities))
})

test('a refused response rejects without exposing its body', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('secret body', { status: 401 }))
  await assert.rejects(loadIndex('wrong'), /Request refused/)
  await assert.rejects(loadWeek('wrong', 'SYN-A'), err => !String(err.message).includes('secret body'))
})
