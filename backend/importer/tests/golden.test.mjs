// V-02: the plan of a small document, compared with a plan written by hand.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GOLDEN } from './support.mjs'
import { load, prepare, failed } from './pipeline.mjs'
import { expectedPlan } from './golden.mjs'

const M = await load()
const read = name => JSON.parse(readFileSync(join(GOLDEN, name), 'utf8'))

test('V-02 RC-IMP-04 the plan equals the hand-written plan, table by table', async t => {
  const context = await prepare(M, { document: read('working.json'), dataset: read('dataset.json'), profile: read('profile.json') })
  const expected = expectedPlan()
  assert.deepEqual(Object.keys(context.plan.tables).sort(), Object.keys(expected).sort())
  for (const [table, rows] of Object.entries(expected)) {
    await t.test(table, () => assert.deepEqual(JSON.parse(JSON.stringify(context.plan.tables[table])), rows))
  }
  assert.deepEqual(failed(M.verifyPlan(context)), [])
})

test('I-60 the canonical form agrees with a hash computed by another program', () => {
  // Python: json.dumps(source, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
  assert.equal(M.canonicalSha256(read('dataset.json')), expectedPlan().extraction[0].canonical_sha256)
})
