// The plan against the text of the qualified migrations, read only. No
// database is used: this shows that names and fixed vocabularies agree, not
// that PostgreSQL accepts the rows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { richDocument } from './support.mjs'
import { load, prepare } from './pipeline.mjs'
import { TABLES } from '../src/storage.mjs'

const base = new URL('../../migrations/', import.meta.url)
const sql = readdirSync(base).filter(name => name.endsWith('.up.sql')).sort().map(name => readFileSync(new URL(name, base), 'utf8')).join('\n')
const schema = new Map([...sql.matchAll(/CREATE TABLE (?:axel\.)?([a-z_]+) \(([\s\S]*?)\n\);/g)].map(([, name, body]) => {
  const columns = [...body.matchAll(/^ {2,4}([a-z0-9_]+) (?:uuid|text|date|timestamptz|smallint|integer|bigint|boolean|jsonb|bytea|char)\b.*$/gm)].map(match => match[1])
  return [name, { columns, body }]
}))

// Plan columns that name another row, and the schema column they become.
const ALIAS = {
  training_group: 'group_id', origin_source_activity: 'origin_source_activity_id', split_from: 'split_from_activity_id',
  replaced_by: 'replaced_by_activity_id', based_on_revision: 'based_on_revision_id', copied_from_activity: 'copied_from_activity_id'
}
// Plan-only key columns: they become a legacy_identifier row or a parent row.
const KEYS = {
  resource: ['legacy_value'], coach: ['legacy_value'], training_group: ['legacy_value'], skater: ['legacy_value'],
  source_activity: ['source_week'], extraction: ['canonical_sha256'],
  activity_coach: ['activity_id'], activity_group: ['activity_id'], activity_participant: ['activity_id'], source_file: [], operational_snapshot: []
}
// Schema columns without a plan value: generated, or known only at apply time.
const AT_APPLY = new Set(['created_at', 'updated_at', 'retired_at', 'opened_at', 'first_seen_at', 'started_at', 'finished_at', 'file_modified_at',
  'creation_seq', 'row_version', 'created_by_account_id', 'updated_by_account_id', 'deleted_by_account_id', 'actor_account_id', 'created_in_revision_id',
  'import_batch_id', 'imported_in_batch_id', 'first_batch_id', 'embedded_extraction_id', 'planning_revision_id', 'activity_version_id', 'extraction_id',
  'tool_version', 'backup_reference', 'report', 'content'])
const OWN_KEY = new Set(['organisation', 'season', 'section', 'resource', 'coach', 'training_group', 'skater', 'legacy_identifier', 'source_week',
  'source_block', 'source_activity', 'source_participant', 'planning_week', 'source_file', 'operational_snapshot'])

const M = await load()
const context = await prepare(M, { document: richDocument() })
const planned = { ...Object.fromEntries(Object.entries(TABLES).map(([name, columns]) => [name, Object.keys(columns)])),
  ...Object.fromEntries(Object.entries(context.archival).map(([name, rows]) => [name, Object.keys(rows[0])])) }

test('every planned table and column exists in the qualified schema', () => {
  assert.equal(schema.size, 42)
  assert.ok(schema.has('person') && !Object.hasOwn(planned, 'person'))
  assert.equal(Object.keys(TABLES).length, 27)
  assert.deepEqual(Object.keys(context.plan.tables).sort(), Object.keys(TABLES).sort())
  for (const [table, columns] of Object.entries(planned)) {
    const known = schema.get(table)?.columns
    assert.ok(known, table)
    for (const column of columns) {
      const found = [column, `${column}_id`, ALIAS[column]].some(name => known.includes(name)) || KEYS[table]?.includes(column)
      assert.ok(found, `${table}.${column}`)
    }
  }
})

test('every schema column has a plan value or is named as a value of the apply step', t => {
  const open = []
  for (const [table, columns] of Object.entries(planned)) {
    const covered = new Set(columns.flatMap(column => [column, `${column}_id`, ALIAS[column]]))
    for (const column of schema.get(table).columns) {
      if (covered.has(column) || AT_APPLY.has(column)) continue
      if (OWN_KEY.has(table) && column === `${table === 'training_group' ? 'group' : table}_id`) continue
      open.push(`${table}.${column}`)
    }
  }
  // Derivable at apply time: the target by id_kind, the file by its role, the
  // block by week and block_key. The batch status needs an apply.
  assert.deepEqual(open, ['legacy_identifier.resource_id', 'legacy_identifier.coach_id', 'legacy_identifier.group_id', 'legacy_identifier.skater_id',
    'legacy_identifier.activity_id', 'legacy_identifier.template_id', 'extraction.source_file_id', 'import_batch.status'])
  t.diagnostic(`open columns: ${open.join(', ')}`)
})

test('planned values are in the fixed vocabularies of the CHECK clauses', () => {
  let compared = 0
  for (const [table, rows] of [...Object.entries(context.plan.tables), ...Object.entries(context.archival)]) {
    for (const [, column, list] of [
      ...schema.get(table).body.matchAll(/CHECK \(\s*([a-z_]+) IN \(((?:\s*'[^']*',?)+)\s*\)\s*\)/g),
      ...schema.get(table).body.matchAll(/([a-z_]+_list_state) IN \(('absent', 'unknown', 'none', 'listed')\)/g)]) {
      if (!planned[table].includes(column)) continue
      const allowed = [...list.matchAll(/'([^']*)'/g)].map(match => match[1])
      compared++
      for (const row of rows) assert.ok(row[column] === null || allowed.includes(row[column]), `${table}.${column}`)
    }
  }
  assert.equal(compared, 20)
})
