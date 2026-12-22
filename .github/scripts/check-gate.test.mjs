// Behavioural tests of the gate verdict (check-gate.mjs), including the command line as the job runs it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { gate } from './check-gate.mjs'

const GOOD = {
  SELECT: 'success', DATABASE: 'skipped', PLANNER: 'skipped', IMPORTER: 'success', QUALIFICATION: 'success',
  WANT_DATABASE: 'false', WANT_PLANNER: 'false', WANT_IMPORTER: 'true', WANT_QUALIFICATION: 'false'
}
const verdict = change => gate({ ...GOOD, ...change }).ok

test('valid selections pass', () => {
  assert.equal(verdict({}), true)
  assert.equal(verdict({ DATABASE: 'success', PLANNER: 'success', IMPORTER: 'success', WANT_DATABASE: 'true', WANT_PLANNER: 'true', WANT_QUALIFICATION: 'true' }), true)
  assert.equal(verdict({ DATABASE: 'skipped', PLANNER: 'skipped', IMPORTER: 'skipped', WANT_IMPORTER: 'false' }), true) // documentation only
})

test('WANT_QUALIFICATION must be exactly true or false, even when every job succeeded', () => {
  for (const value of [undefined, '', 'TRUE', 'True', 'yes', '1', 'null', ' true', 'true ', 'false\n', 'maybe']) {
    assert.equal(verdict({ WANT_QUALIFICATION: value }), false, JSON.stringify(value))
  }
  assert.equal(verdict({ WANT_QUALIFICATION: 'true' }), true)
  assert.equal(verdict({ WANT_QUALIFICATION: 'false' }), true)
})

test('the other selection outputs are validated the same way (absent output = selector never ran)', () => {
  for (const name of ['WANT_DATABASE', 'WANT_PLANNER', 'WANT_IMPORTER']) {
    for (const value of [undefined, '', 'TRUE', 'null', '0']) assert.equal(verdict({ [name]: value }), false, `${name}=${JSON.stringify(value)}`)
  }
  const missing = { ...GOOD }; for (const name of Object.keys(GOOD).filter(name => name.startsWith('WANT_'))) delete missing[name]
  assert.equal(gate(missing).ok, false)
})

test('failed, cancelled, skipped-when-selected and never-started jobs fail the gate', () => {
  for (const result of ['failure', 'cancelled', 'skipped', undefined, '', 'unknown']) {
    assert.equal(verdict({ IMPORTER: result }), false, `importer ${result}`)
    assert.equal(verdict({ QUALIFICATION: result }), result === 'success', `qualification ${result}`)
    assert.equal(verdict({ SELECT: result }), false, `select ${result}`)
  }
})

test('a job that ran although it was not selected fails the gate', () => {
  assert.equal(verdict({ PLANNER: 'success' }), false)
  assert.equal(verdict({ DATABASE: 'failure' }), false)
  assert.equal(verdict({ DATABASE: 'cancelled' }), false)
})

test('the matrix job must succeed whatever the selection says', () => {
  assert.equal(verdict({ QUALIFICATION: 'failure', WANT_QUALIFICATION: 'true' }), false)
  assert.equal(verdict({ QUALIFICATION: 'skipped', WANT_QUALIFICATION: 'false' }), false)
  assert.equal(verdict({ QUALIFICATION: 'cancelled', WANT_QUALIFICATION: 'true' }), false)
})

test('a failed select job fails the gate even if the rest looks fine', () => {
  assert.equal(verdict({ SELECT: 'failure' }), false)
  assert.equal(verdict({ SELECT: 'cancelled' }), false)
})

test('the command line exits 0 on a valid selection and 1 otherwise, reading the environment', () => {
  const script = fileURLToPath(new URL('./check-gate.mjs', import.meta.url))
  const run = env => spawnSync(process.execPath, [script], { env, encoding: 'utf8' })
  const good = run(GOOD)
  assert.deepEqual([good.status, good.stdout.includes('FAIL')], [0, false])
  const bad = run({ ...GOOD, WANT_QUALIFICATION: 'TRUE' })
  assert.deepEqual([bad.status, bad.stdout.includes('WANT_QUALIFICATION')], [1, true])
  assert.equal(run({}).status, 1)
})
