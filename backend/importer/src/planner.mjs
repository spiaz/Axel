// The only place that touches the planner. Its modules are used as they are
// (E-06) and pinned by hash: another version is another, unqualified rule set.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { LIMITS, PLANNER_MODULES } from './constants.mjs'
import { Refusal, refuse } from './errors.mjs'
import { sha256 } from './json.mjs'

const BASE = new URL('../../../apps/planner/mocks/planner-dataset/', import.meta.url)

export async function loadPlanner() {
  for (const [name, expected] of Object.entries(PLANNER_MODULES)) {
    let actual
    try { actual = sha256(readFileSync(fileURLToPath(new URL(name, BASE)))) } catch { /* reported below */ }
    if (actual !== expected) refuse('planner-rules-changed', name, 'environment')
  }
  const contract = await import(new URL('contract.js', BASE))
  const adapter = await import(new URL('adapter.js', BASE))
  const working = await import(new URL('working.mjs', BASE))
  return { ...contract, project: adapter.project, openWorking: working.openWorking }
}

// The planner's source contract: codes and paths, never values.
export function validateSource(planner, source) {
  try {
    return planner.normalizeSource(source)
  } catch (error) {
    if (error instanceof planner.SourceError) {
      const refusal = new Refusal('refused', error.errors.slice(0, LIMITS.findings).map(({ code, path }) => ({ code, path: `source.${path}`.replace('source.source', 'source') })))
      refusal.total = error.errors.length
      throw refusal
    }
    return refuse('planner-source-rule', 'source')
  }
}

// Every week and the index, as the planner serves them.
export function openPlannerWorking(planner, referencePath) {
  let opened
  try { opened = planner.openWorking(referencePath) } catch { refuse('planner-working-rule', 'working') }
  const index = opened.index()
  return { source: opened.source, index, weeks: new Map(index.weeks.map(({ code }) => [code, opened.week(code)])) }
}

// Source activities with the planner's own identifiers (source_key).
export function sourceActivities(planner, model) {
  const out = new Map()
  for (const week of model.weeks) {
    for (const item of planner.project(planner.toWeekPayload(model, week.code))) out.set(item.id, item)
  }
  return out
}
