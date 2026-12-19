// The importer's steps on in-memory documents, so that tests can look at the
// plan. The command line never exposes it. `base` selects a copy of the sources
// (deliberate faults).
import { chmodSync, rmSync } from 'node:fs'
import { defaultProfile, privateDirectory } from './support.mjs'

export async function load(base = new URL('../src/', import.meta.url)) {
  const names = ['run', 'json', 'shape', 'planner', 'precheck', 'transform', 'archival', 'files', 'errors', 'constants']
  return Object.assign({}, ...await Promise.all(names.map(name => import(new URL(`${name}.mjs`, base)))))
}

// Returns everything that verifyPlan needs, and the plan. Throws a Refusal as
// the command line would.
export async function prepare(M, { document, dataset = document.source, profile = defaultProfile(), purpose = 'initial' }) {
  const planner = await M.loadPlanner()
  const bytes = value => Buffer.from(JSON.stringify(value), 'utf8')
  const buffers = { dataset: bytes(dataset), working: bytes(document) }
  const working = M.readJson(buffers.working, 'working')
  const source = M.readJson(buffers.dataset, 'dataset')
  M.checkProfile(profile)
  M.checkDataset(source)
  M.checkWorking(working)
  const model = M.validateSource(planner, working.source)
  const directory = privateDirectory()
  const staged = M.stageWorkingFile(directory, buffers.working)
  let view
  try { view = M.openPlannerWorking(planner, staged.referencePath) } finally {
    chmodSync(staged.stage, 0o700)
    rmSync(directory, { recursive: true, force: true })
  }
  M.precheck(working)
  const plan = M.buildPlan({ document: working, model, originals: M.sourceActivities(planner, model), profile, planner })
  const files = Object.fromEntries(Object.entries(buffers).map(([name, content]) => [name, { sha256: M.sha256(content), byteSize: content.length }]))
  return { plan, archival: M.buildArchival({ files, document: working, purpose }), dataset: source, document: working, buffers, profile, purpose, view, planner }
}

export const failed = result => result.checks.filter(check => !check.pass).map(check => check.name)
