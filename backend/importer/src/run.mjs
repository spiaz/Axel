// The dry run, step by step. No database code exists in this program.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  ACCEPTANCE_FORMAT, CANONICAL_FORM, LIMITS, PLANNER_MODULES, PURPOSES, REPORT_FORMAT, REPORT_LIMITS, RULE_VERSION, TOOL_VERSION
} from './constants.mjs'
import { EXIT, Interrupted, Refusal, refuse } from './errors.mjs'
import { buildArchival } from './archival.mjs'
import { compareDiagnostic } from './diagnostic.mjs'
import { checkOutput, publishReport, readPrivateFile, removeStage, stageWorkingFile } from './files.mjs'
import { canonical, canonicalSha256, decodeUtf8, differences, parseStrict, sha256 } from './json.mjs'
import { loadPlanner, openPlannerWorking, sourceActivities, validateSource } from './planner.mjs'
import { precheck } from './precheck.mjs'
import { compareProjection } from './project.mjs'
import { archiveOnly, compareArchival, compareDerivation, compareReconstruction, distinctions, keyOrderRows } from './reconcile.mjs'
import { planCounts, unicodeStatus } from './report.mjs'
import { KNOWN_KEYS, checkDataset, checkProfile, checkWorking } from './shape.mjs'
import { storageFailures } from './storage.mjs'
import { buildPlan } from './transform.mjs'

// Hash of the importer's own code, so that a report names the exact program.
function implementationSha256() {
  const here = new URL('./', import.meta.url)
  const names = readdirSync(fileURLToPath(here)).filter(name => name.endsWith('.mjs')).sort()
  return sha256(names.map(name => `${name} ${sha256(readFileSync(fileURLToPath(new URL(name, here))))}\n`).join(''))
}

// Strict parse, confirmed by a second, independent parser.
export function readJson(bytes, role, limits = LIMITS) {
  try {
    const text = decodeUtf8(bytes)
    const value = parseStrict(text, KNOWN_KEYS, limits)
    if (canonical(value) !== canonical(JSON.parse(text))) refuse('parsers-disagree')
    return value
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    throw located(error, role)
  }
}

// Adds the role of the file to the paths of a refusal.
function located(refusal, role) {
  const out = new Refusal(refusal.category, refusal.findings.map(({ code, path }) => ({ code, path: path ? `${role}:${path}` : role })))
  out.total = refusal.total
  return out
}
function within(role, action) {
  try { return action() } catch (error) {
    if (error instanceof Refusal) throw located(error, role)
    throw error
  }
}

// All checks on one plan. Exported for the tests, which damage plans on purpose.
export function verifyPlan({ plan, archival, dataset, document, buffers, profile, purpose, view, planner }) {
  const skaterName = label => (profile.skaterLabelForm === 'planner-display' ? planner.displayName(label) : label)
  const checks = []
  // A damaged plan may break a check itself. That is a failure, not a pass.
  const check = (name, run) => {
    let failures
    try { failures = run() } catch { failures = ['check-not-completed'] }
    checks.push({ name, pass: failures.length === 0, failures: failures.length, places: failures.slice(0, LIMITS.findings) })
  }
  check('V1 projection', () => {
    const result = compareProjection(plan, view, {
      contract: planner.CONTRACT, labels: planner.TYPE_LABELS, displayName: planner.displayName, skaterLabelForm: profile.skaterLabelForm
    })
    // The only excused difference is counted a second time from the raw file.
    return result.keyOrder === keyOrderRows(document) ? result.failures : [...result.failures, 'change marker (U11)']
  })
  check('V2 reconstruction', () => compareReconstruction(plan, dataset, document, skaterName))
  check('V3 derivation', () => compareDerivation(plan, document, profile))
  check('V4 archival', () => compareArchival(archival, buffers, document, purpose))
  check('V5 storage', () => [...storageFailures(plan)].map(([name, rows]) => `${name}: ${rows}`))
  return { checks, pass: checks.every(entry => entry.pass) }
}

// Steps 2 to 8 on bytes already read. `step` runs before each step.
async function evaluate(inputs, options, directory, step) {
  const { files, diagnostics } = inputs
  await step('decode')
  const profile = readJson(files.profile.bytes, 'profile')
  within('profile', () => checkProfile(profile))
  const dataset = readJson(files.dataset.bytes, 'dataset')
  const document = readJson(files.working.bytes, 'working')
  within('dataset', () => checkDataset(dataset))
  within('working', () => checkWorking(document))

  await step('bind')
  if (![1, 2, 3].includes(document.version)) refuse('format-version', 'working:version')
  if (canonical(dataset) !== canonical(document.source)) refuse('source-mismatch', 'dataset')

  await step('planner')
  const planner = await loadPlanner()
  const model = within('working', () => validateSource(planner, document.source))
  if (model.weeks[0].qualification.section !== profile.section.code) refuse('section-differs-from-profile', 'profile:section.code')
  // Before the private copy exists: a lack of memory would leave it behind.
  const entities = Object.values(document.source.reference).reduce((n, list) => n + list.length, 0)
  if ((document.source.schedules.length + (document.drafts ?? []).length) * entities > LIMITS.weekReferences) refuse('too-many-week-references', 'working')
  const staged = stageWorkingFile(directory, files.working.bytes)
  let view
  try {
    await step('planner-working')
    view = openPlannerWorking(planner, staged.referencePath)
    // The planner read a file: it must have read the bytes that were hashed.
    if (readPrivateFile(staged.workingPath, 'stage').sha256 !== files.working.sha256) refuse('stage-changed', 'stage', 'environment')
    if (canonical(view.source) !== canonical(document.source)) refuse('stage-changed', 'stage', 'environment')
  } finally {
    try { removeStage(staged.stage) } catch { inputs.cleanupFailed = true }
  }

  await step('precheck')
  within('working', () => precheck(document))

  await step('transform')
  const originals = sourceActivities(planner, model)
  const plan = buildPlan({ document, model, originals, profile, planner })
  const archival = buildArchival({ files, document, purpose: options.purpose })

  await step('verify')
  const buffers = { dataset: files.dataset.bytes, working: files.working.bytes }
  const verification = verifyPlan({ plan, archival, dataset, document, buffers, profile, purpose: options.purpose, view, planner })
  let structure = { status: 'not-supplied' }
  let historical = { status: 'not-supplied' }
  if (diagnostics.structure) {
    const { passed, sameFiles, ...result } = compareDiagnostic(diagnostics.structure.value, plan, document.version, files)
    if (!sameFiles) refuse('structure-report-of-other-files', 'structure-report')
    if (!passed) refuse('structure-report-not-passing', 'structure-report')
    structure = { status: result.differences.length ? 'different' : 'equal', ...result }
    verification.checks.push({ name: 'V6 structure diagnostic', pass: !result.differences.length, failures: result.differences.length, places: result.differences })
    verification.pass &&= !result.differences.length
  }
  if (diagnostics.historical) {
    // Information only: the file in use has changed since (design 8, V6).
    const { passed: _passed, ...result } = compareDiagnostic(diagnostics.historical.value, plan, document.version, files)
    historical = { status: 'informational', ...result }
  }

  const binding = {
    format: ACCEPTANCE_FORMAT,
    dataset: { sha256: files.dataset.sha256, byteSize: files.dataset.byteSize },
    working: { sha256: files.working.sha256, byteSize: files.working.byteSize },
    profileSha256: canonicalSha256(profile),
    purpose: options.purpose,
    toolVersion: TOOL_VERSION,
    implementationSha256: implementationSha256(),
    ruleVersion: RULE_VERSION,
    plannerModules: PLANNER_MODULES,
    planSha256: canonicalSha256(plan),
    archivalSha256: canonicalSha256(archival),
    structureReportSha256: diagnostics.structure?.sha256 ?? null,
    verified: verification.pass
  }
  return {
    outcome: verification.pass ? 'accepted' : 'verification-failed',
    binding,
    acceptanceSha256: canonicalSha256(binding),
    extraction: { canonicalSha256: plan.tables.extraction[0].canonical_sha256, canonicalForm: CANONICAL_FORM },
    counts: planCounts(plan),
    archival: { formatVersion: document.version, files: archival.source_file.length, snapshotPurpose: archival.operational_snapshot[0].purpose },
    choices: { affiliationStart: profile.affiliationStart.rule, skaterLabelForm: profile.skaterLabelForm },
    checks: verification.checks,
    structureDiagnostic: structure,
    historicalDiagnostic: historical,
    distinctions: distinctions(document),
    archiveOnly: archiveOnly(document.source),
    unicode: unicodeStatus(plan)
  }
}

// An accepted report is evidence only if the same files give the same result.
// The run's times, versions and warnings cannot be repeated: not verified.
function compareAccepted(accepted, result, files) {
  const keys = value => (value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).sort().join() : '')
  const outcome = { 'dry-run': 'accepted', verify: 'accepted-report-confirmed' }
  if (keys(accepted) !== 'files,findings,findingsTotal,format,result,run,warnings' || accepted.format !== REPORT_FORMAT ||
      keys(accepted.run) !== 'command,finishedAt,icu,node,outcome,startedAt,status,unicode' || accepted.run.status !== EXIT.ok ||
      !Object.hasOwn(outcome, accepted.run.command) || accepted.run.outcome !== outcome[accepted.run.command] ||
      canonical(accepted.findings) !== '[]' || accepted.findingsTotal !== 0 || !Array.isArray(accepted.warnings) ||
      keys(accepted.result) === '' || accepted.result.outcome !== 'accepted') refuse('not-an-accepted-report', 'accepted-report')
  if (canonicalSha256(accepted.result.binding ?? null) !== accepted.result.acceptanceSha256) refuse('acceptance-digest-wrong', 'accepted-report', 'mismatch')
  // Key names of an edited report are not trusted: keep the known part only.
  const known = new Set(Object.keys(result))
  const places = new Set(differences(accepted.result, result).map(path => {
    const [first, second] = path.split(/[.[]/)
    if (!known.has(first)) return '<other>'
    return first === 'binding' && Object.hasOwn(result.binding, second) ? `binding.${second}` : first
  }))
  if (differences(accepted.files, fileFacts(files)).length) places.add('files')
  if (places.size) throw new Refusal('mismatch', [...places].sort().map(path => ({ code: 'accepted-report-differs', path })))
}

const fileFacts = files => Object.fromEntries(Object.entries(files).map(([role, { sha256: hash, byteSize }]) => [role, { sha256: hash, byteSize }]))
const environmentOf = () => ({ node: process.versions.node, icu: process.versions.icu, unicode: process.versions.unicode })

// options: command, dataset, working, profile, purpose, report, and optional
// expectDataset, expectWorking, structureReport, historicalReport,
// acceptedReport. onStep(name): called before each step; may throw.
// Returns { status, outcome, findings, total, result, warnings }.
export async function run(options, { onStep = () => {} } = {}) {
  const startedAt = new Date().toISOString()
  const warnings = []
  let current = 'start'
  let output
  let result
  let failure
  const inputs = { files: {}, diagnostics: {}, cleanupFailed: false }
  const step = async name => {
    current = name
    // Two turns of the event loop, so that a pending signal is delivered.
    for (let i = 0; i < 2; i++) await new Promise(done => { setImmediate(done) })
    await onStep(name)
  }
  try {
    output = checkOutput(options.report)
    if (output.stale) warnings.push({ code: 'stale-private-files', count: output.stale })
    await step('read')
    if (!PURPOSES.includes(options.purpose)) refuse('purpose-not-supported', 'purpose', 'environment')
    for (const role of ['profile', 'dataset', 'working']) inputs.files[role] = readPrivateFile(options[role], role)
    const { files, diagnostics } = inputs
    if (files.dataset.inode === files.working.inode) refuse('same-file-twice', 'dataset', 'environment')
    for (const [role, expected] of [['dataset', options.expectDataset], ['working', options.expectWorking]]) {
      if (expected !== undefined && expected !== files[role].sha256) refuse('file-hash-differs', role)
    }
    for (const [name, role] of [['structure', 'structure-report'], ['historical', 'historical-report']]) {
      const path = options[`${name}Report`]
      if (path === undefined) continue
      const file = readPrivateFile(path, role)
      diagnostics[name] = { sha256: file.sha256, value: readJson(file.bytes, role, REPORT_LIMITS) }
    }
    const accepted = options.command === 'verify'
      ? readJson(readPrivateFile(options.acceptedReport, 'accepted-report').bytes, 'accepted-report', REPORT_LIMITS) : null
    result = await evaluate(inputs, options, output.directory, step)
    if (result.outcome !== 'accepted') {
      failure = new Refusal('mismatch', result.checks.filter(check => !check.pass).map(({ name }) => ({ code: 'check-failed', path: name })))
    } else if (options.command === 'verify') compareAccepted(accepted, result, files)
    await step('report')
  } catch (error) {
    failure = error
  }
  if (inputs.cleanupFailed) warnings.push({ code: 'stage-not-removed', count: 1 })

  if (failure instanceof Interrupted) return { status: 128 + failure.signal, outcome: 'interrupted', findings: [], total: 0, warnings }
  let status = EXIT.ok
  let outcome = options.command === 'verify' ? 'accepted-report-confirmed' : 'accepted'
  let findings = []
  if (failure instanceof Refusal) {
    status = EXIT[failure.category]
    outcome = { environment: 'not-run', refused: 'refused', mismatch: 'mismatch' }[failure.category]
    findings = failure.findings
  } else if (failure) {
    // The message and the stack could quote private content.
    status = EXIT.internal
    outcome = 'internal-error'
    findings = [{ code: 'internal-error', path: current }]
  }
  const total = failure?.total ?? findings.length
  if (inputs.cleanupFailed && status === EXIT.ok) { status = EXIT.environment; outcome = 'cleanup-failed' }

  if (output) {
    const files = fileFacts(inputs.files)
    const report = {
      format: REPORT_FORMAT,
      run: { command: options.command, startedAt, finishedAt: new Date().toISOString(), ...environmentOf(), status, outcome },
      files, findings, findingsTotal: total, warnings, result: result ?? null
    }
    try {
      publishReport(options.report, Buffer.from(JSON.stringify(report, null, 2) + '\n', 'utf8'))
    } catch (error) {
      if (status === EXIT.ok) { status = EXIT.environment; outcome = 'report-not-written' }
      warnings.push({ code: error.findings?.[0]?.code ?? 'report-not-written', count: 1 })
    }
  }
  return { status, outcome, findings, total, result, warnings }
}
