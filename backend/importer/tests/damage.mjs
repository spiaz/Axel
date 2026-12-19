// Damages every value, row and order of a correct plan, one at a time, and asks
// the importer's checks to find it (RC-IMP-04). Used by damage-*.test.mjs, which
// share the tables so that the files run in parallel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GOLDEN, richDocument } from './support.mjs'
import { load, prepare, failed } from './pipeline.mjs'

const M = await load()
const read = name => JSON.parse(readFileSync(join(GOLDEN, name), 'utf8'))
const contexts = {
  rich: await prepare(M, { document: richDocument() }),
  golden: await prepare(M, { document: read('working.json'), dataset: read('dataset.json'), profile: read('profile.json') })
}

// Other values for one place: impossible ones, and values that are plausible
// because the same column holds them in another row.
function alternatives(value, siblings) {
  const out = []
  if (typeof value === 'string') out.push(`${value}x`, null)
  else if (typeof value === 'number') out.push(value + 1, null)
  else if (typeof value === 'boolean') out.push(!value)
  else if (value === null) out.push('x', 0)
  else if (Array.isArray(value)) out.push([...value, 'x'], value.slice(1), [...value].reverse())
  const own = JSON.stringify(value)
  const other = siblings.find(entry => entry !== null && typeof entry !== 'object' && JSON.stringify(entry) !== own)
  if (other !== undefined) out.push(other)
  return out.filter(entry => JSON.stringify(entry) !== own)
}

// All single changes of one object: [description, changed copy].
function* changes(value, siblings, path) {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of Object.keys(value)) {
      const peers = siblings.map(entry => entry?.[key]).filter(entry => entry !== undefined)
      for (const [name, changed] of changes(value[key], peers, `${path}.${key}`)) yield [name, { ...value, [key]: changed }]
    }
    return
  }
  // Lists of objects, such as the groups of a template item (IR-02).
  if (Array.isArray(value) && value.some(entry => entry !== null && typeof entry === 'object')) {
    for (const [index, entry] of value.entries()) {
      for (const [name, changed] of changes(entry, value, `${path}[${index}]`)) yield [name, value.with(index, changed)]
    }
  }
  for (const changed of alternatives(value, siblings)) yield [path, changed]
}

// Changes of form: an added key in each object, and a known group written as an
// unresolved one, which changes two values together (IR-02).
function* forms(value, path) {
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) for (const [name, changed] of forms(entry, `${path}[${index}]`)) yield [name, value.with(index, changed)]
  } else if (value !== null && typeof value === 'object') {
    yield [`${path} added key`, { ...value, added: 'x' }]
    if (value.training_group) yield [`${path} group as unresolved`, { ...value, training_group: null, unresolved_group_ref: value.training_group }]
    for (const key of Object.keys(value)) for (const [name, changed] of forms(value[key], `${path}.${key}`)) yield [name, { ...value, [key]: changed }]
  }
}

// Returns the number of damages by the checks that find them; asserts that the
// planner-independent checks V2 to V4 find each one, whatever V1 and V5 say.
function damageTable(context, part, table) {
  const rows = part === 'archival' ? context.archival[table] : context.plan.tables[table]
  const verify = changed => M.verifyPlan(part === 'archival'
    ? { ...context, archival: { ...context.archival, [table]: changed } }
    : { ...context, plan: { ...context.plan, tables: { ...context.plan.tables, [table]: changed } } })
  const result = { damages: 0, V1: 0, V2: 0, V3: 0, V4: 0, V5: 0 }
  const missed = []
  const attempt = (name, changed) => {
    const found = failed(verify(changed)).map(check => check.slice(0, 2))
    result.damages++
    for (const check of found) result[check]++
    if (!found.some(check => ['V2', 'V3', 'V4'].includes(check))) missed.push(`${table} ${name} (found by: ${found.join(' ') || 'nothing'})`)
  }
  rows.forEach((row, index) => {
    for (const [name, changed] of forms(row, `[${index}]`)) {
      result.damages++
      const found = failed(verify(rows.with(index, changed))).map(check => check.slice(0, 2))
      for (const check of found) result[check]++
      // An unknown column is a rule of form: V5 finds it.
      if (!found.length) missed.push(`${table} ${name}`)
    }
    for (const [name, changed] of changes(row, rows, `[${index}]`)) attempt(name, rows.with(index, changed))
    attempt(`[${index}] removed`, rows.toSpliced(index, 1))
    attempt(`[${index}] repeated`, rows.toSpliced(index, 0, row))
    if (index && JSON.stringify(row) !== JSON.stringify(rows[index - 1])) attempt(`[${index}] moved up`, rows.with(index, rows[index - 1]).with(index - 1, row))
  })
  assert.deepEqual(missed, [])
  return result
}

export const planTables = Object.keys(contexts.rich.plan.tables)
export const archivalTables = Object.keys(contexts.rich.archival)

// One test for each table and document; the counts go to the test log.
export function damageTests(part, tables) {
  for (const [name, context] of Object.entries(contexts)) {
    test(`IR-02 the ${name} plan has no other top-level content`, () => {
      const { plan } = context
      for (const changed of [{ ...plan, format: 'other' }, { ...plan, added: [] }, { tables: plan.tables }, { ...plan, tables: { ...plan.tables, added: [] } }]) {
        assert.ok(failed(M.verifyPlan({ ...context, plan: changed })).includes('V5 storage'))
      }
    })
    test(`RC-IMP-04 the undamaged ${name} plan passes`, () => assert.deepEqual(failed(M.verifyPlan(context)), []))
    for (const table of tables) {
      test(`RC-IMP-04 every damage to ${table} is found (${name})`, t => {
        const { damages, ...found } = damageTable(context, part, table)
        assert.ok(damages > 0)
        t.diagnostic(`damage ${name} ${table}: ${damages} damages; found by ${Object.entries(found).map(([check, count]) => `${check} ${count}`).join(', ')}`)
      })
    }
  }
}
