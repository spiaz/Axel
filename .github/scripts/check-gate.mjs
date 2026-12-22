// Verdict of the `CI gate` job: the results of the jobs against the selection.
// Every input is validated strictly; anything unexpected fails the gate.
// Usage (environment): SELECT DATABASE PLANNER IMPORTER QUALIFICATION (job results),
//                      WANT_DATABASE WANT_PLANNER WANT_IMPORTER WANT_QUALIFICATION (selection outputs).
import { pathToFileURL } from 'node:url'

const RESULTS = ['success', 'failure', 'cancelled', 'skipped']

export function gate(env) {
  const lines = []
  let ok = true
  const fail = text => { ok = false; lines.push(`FAIL ${text}`) }
  const result = name => {
    const value = env[name]
    if (!RESULTS.includes(value)) { fail(`${name} result is ${JSON.stringify(value)}, not one of ${RESULTS.join('/')}`); return null }
    return value
  }
  const want = name => {
    const value = env[name]
    if (value !== 'true' && value !== 'false') { fail(`${name} is ${JSON.stringify(value)}, it must be exactly true or false`); return null }
    return value === 'true'
  }
  if (result('SELECT') !== 'success') { if (RESULTS.includes(env.SELECT)) fail(`select: ${env.SELECT}`) } else lines.push('ok   select: success')
  // Selected jobs must succeed, unselected ones must be skipped.
  for (const [job, resultName, wantName] of [['database', 'DATABASE', 'WANT_DATABASE'], ['planner', 'PLANNER', 'WANT_PLANNER'], ['importer', 'IMPORTER', 'WANT_IMPORTER']]) {
    const wanted = want(wantName)
    const actual = result(resultName)
    if (wanted === null || actual === null) continue
    const expected = wanted ? 'success' : 'skipped'
    if (actual === expected) lines.push(`ok   ${job}: ${actual}`); else fail(`${job}: ${actual}, expected ${expected}`)
  }
  // The matrix job always runs (its steps are what the selection guards), so it must succeed.
  // Its selection output is validated too: an invalid value means the steps may have been skipped by mistake.
  const wanted = want('WANT_QUALIFICATION')
  const actual = result('QUALIFICATION')
  if (actual !== null) { if (actual === 'success') lines.push(`ok   database-qualification: success (steps selected: ${wanted})`); else fail(`database-qualification: ${actual}, expected success`) }
  return { ok, lines }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ok, lines } = gate(process.env)
  console.log(lines.join('\n'))
  process.exitCode = ok ? 0 : 1
}
