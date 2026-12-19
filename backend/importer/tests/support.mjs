// Shared helpers. Synthetic data only: every value here is invented.
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openWorking } from '../../../apps/planner/mocks/planner-dataset/working.mjs'
import { fixture } from '../../../apps/planner/mocks/planner-dataset/synthetic.mjs'

export { fixture }
export const CLI = fileURLToPath(new URL('../cli.mjs', import.meta.url))
export const GOLDEN = fileURLToPath(new URL('./fixtures/', import.meta.url))

// Private texts carry this mark; no output may ever contain it.
export const MARK = 'ZQMARK'

const created = []
process.on('exit', () => {
  for (const path of created) {
    try { spawnSync('chmod', ['-R', 'u+rwx', path]); rmSync(path, { recursive: true, force: true }) } catch { /* best effort */ }
  }
})
export function privateDirectory() {
  const path = realpathSync(mkdtempSync(join(tmpdir(), 'axel-importer-test-')))
  chmodSync(path, 0o700)
  created.push(path)
  return path
}

export const defaultProfile = () => ({
  profileVersion: 1,
  organisation: { code: 'SYN-ORG', name: `${MARK} Organisation` },
  section: { code: 'SYNTHETIC', name: `${MARK} Section` },
  season: { startsOn: null, endsOn: null },
  affiliationStart: { rule: 'earliest-week' },
  skaterLabelForm: 'planner-display'
})

const encode = value => (Buffer.isBuffer(value) || typeof value === 'string' ? value : JSON.stringify(value, null, 2))

// Writes the three private inputs in a new private directory.
export function inputs({ dataset, working, profile = defaultProfile() }) {
  const directory = privateDirectory()
  const path = name => join(directory, name)
  const write = (name, value) => { writeFileSync(path(name), encode(value), { mode: 0o600 }); return path(name) }
  mkdirSync(path('out'), { mode: 0o700 })
  return {
    directory, out: path('out'), write,
    dataset: write('dataset.json', dataset ?? working.source),
    working: write('working.json', working),
    profile: write('profile.json', profile),
    report: join(path('out'), 'report.json')
  }
}

// A working file produced by the planner itself. `edit(api, find)` runs planner
// commands; find(week, test) gives the first matching activity.
export function plannerDocument(edit = () => {}, source = fixture) {
  const directory = privateDirectory()
  const path = join(directory, 'planner-dataset.json')
  writeFileSync(path, JSON.stringify(source), { mode: 0o600 })
  const api = openWorking(path)
  edit(api, (week, test) => api.week(week).activities.find(test))
  api.save()
  return JSON.parse(readFileSync(join(directory, 'planner-working.json'), 'utf8'))
}

export const clean = { week: 'SYN-A', day: 2, resource: 'RES-N', type: 'cp', span: { start: 600, end: 660 }, coaches: [], groups: [], comment: '' }

// The fixture with marked labels, all source states and archive-only content.
export function richSource() {
  const source = structuredClone(fixture)
  for (const skater of source.reference.skaters) skater.label = `${MARK}${skater.id} Family`
  for (const coach of source.reference.coaches) coach.label = `${MARK} coach ${coach.id}`
  for (const group of source.reference.groups) group.name = `${MARK} group ${group.id}`
  for (const resource of source.reference.resources) resource.name = `${MARK} resource ${resource.id}`
  source.reference.skaters.push({ id: 'SKA-2', label: `${MARK}SKA-2 Other` }, { id: 'SKA-3', label: `${MARK}SKA-3` })
  const [first, second] = source.schedules
  first.week = 'SYN-A1'
  second.week = 'SYN-B2'
  const extra = [
    // Own interval known inside a block, and explicitly unknown in a timed block.
    { type: 'cp', start: '08:00', end: '08:20', coach_ids: ['COA-2'], group_ids: null, participants: null, subtype: 'hip_hop', status: null },
    { type: 'cp', start: null, end: null, coach_ids: ['COA-1'], group_ids: [], participants: [], assignment_granularity: 'shared_block' },
    { type: `${MARK}-type`, participants: [
      { skater_id: 'SKA-2', status: 'matched', label: `${MARK} printed` }, { status: 'free' },
      { status: 'ambiguous', label: `${MARK} unsure`, candidates: ['SKA-1', 'SKA-3'] }, { skater_id: 'SKA-3', status: `${MARK}-status` }] }
  ]
  first.blocks.push(
    { id: 'W1-7', day: 6, start: '22:30', end: '24:00', resource_id: 'RES-S', source_cell: `${MARK}-cell`, scope_review: `${MARK} review`,
      uncertain_source: true, alternate_yodli_column: false, activities: extra },
    { id: 'W1-8', day: 5, start: '10:00', end: '11:00', resource_id: 'RES-S', activities: [] })
  return source
}

// One document with every row state that the planner can produce.
export function richDocument() {
  return plannerDocument((w, find) => {
    const A = 'SYN-A1'
    const B = 'SYN-B2'
    const base = { ...clean, week: A }
    const fields = item => ({ week: item.week, day: item.day, resource: item.resource, type: item.type, span: item.span,
      coaches: item.coaches.ids, groups: item.groups.ids, comment: item.comment })
    const update = (item, change) => w.apply({ action: 'update', id: item.id, fields: { ...fields(item), ...change } })
    const part = (change = {}) => ({ resource: 'RES-N', span: { start: 600, end: 630 }, coaches: [], groups: [], participants: [], ...change })

    // Source rows: comment, participants, explicit empty selection, lists.
    const private1 = find(A, item => item.type === 'cp' && item.participants.items.length === 2)
    update(private1, { comment: `${MARK} "quoted"\n<b>'; DROP` })
    w.apply({ action: 'update', id: private1.id, fields: { ...fields(private1), comment: `${MARK} kept`, participants: ['SKA-1', 'SKA-2'] } })
    const private2 = find(A, item => item.type === 'cp' && item.timeSource === 'activity')
    w.apply({ action: 'update', id: private2.id, fields: { ...fields(private2), participants: [] } })
    update(find(A, item => item.type === 'autonomy'), { groups: [] })
    const pair = find(A, item => item.coaches.ids.length === 2)
    update(pair, { coaches: [...pair.coaches.ids].reverse() })
    // Drag away and back: equal values in the key order of gestures.js (U11).
    const dragged = find(A, item => item.day === 1 && item.resource === 'RES-N')
    const { week, day, type, comment, span, groups, coaches, resource } = fields(dragged)
    w.apply({ action: 'update', id: dragged.id, fields: { week, day, type, comment, span, groups, coaches, resource } })

    // Created, duplicated with and without participants, cancelled, restored.
    const made = w.apply({ action: 'create', fields: { ...base, coaches: ['COA-1'], groups: ['GRP-1'], participants: ['SKA-3'], comment: '  spaces  ' } })
    const twin = w.apply({ action: 'duplicate', id: private1.id, fields: { ...base, day: 3 } })
    const unnamed = find(A, item => item.participants.items.some(entry => entry.skaterId === null))
    w.apply({ action: 'duplicate', id: unnamed.id, fields: { ...base, day: 4 } })
    w.apply({ action: 'duplicate', id: find(A, item => item.type === 'autonomy').id, fields: { ...base, day: 5 } })
    const gone = w.apply({ action: 'create', fields: { ...base, day: 4 } })
    w.apply({ action: 'cancel', id: gone })
    const back = w.apply({ action: 'create', fields: { ...base, day: 5, span: { start: 1380, end: 1440 } } })
    w.apply({ action: 'cancel', id: back })
    w.apply({ action: 'restore', id: back })
    // Stale copied participants next to chosen ones (U1).
    const edited = find(A, item => item.id === twin)
    w.apply({ action: 'update', id: twin, fields: { ...fields(edited), participants: ['SKA-2'] } })

    // Templates and weeks. The second template is deleted after use.
    const kept = w.apply({ action: 'createTemplate', fields: { name: `${MARK} Équipe`, week: A, includeCP: true } })
    const dropped = w.apply({ action: 'createTemplate', fields: { name: `${MARK} Old`, week: B, includeCP: true } })
    w.apply({ action: 'createWeek', fields: { code: 'SYN-COPY3', dateStart: '2032-03-15', mode: 'week', source: A, includeCP: true } })
    w.apply({ action: 'createWeek', fields: { code: 'SYN-AGAIN4', dateStart: '2032-03-22', mode: 'week', source: 'SYN-COPY3', includeCP: true } })
    w.apply({ action: 'createWeek', fields: { code: 'SYN-TPL5', dateStart: '2032-03-29', mode: 'template', source: kept, includeCP: true } })
    w.apply({ action: 'createWeek', fields: { code: 'SYN-OLD6', dateStart: '2032-04-05', mode: 'template', source: dropped, includeCP: true } })
    w.apply({ action: 'createWeek', fields: { code: 'SYN-EMPTY7', dateStart: '2032-12-27', mode: 'blank' } })
    w.apply({ action: 'deleteTemplate', id: dropped, fields: { confirmed: true } })

    // Moves, one of them with an inherited interval, one to a draft week.
    update(find(B, item => item.sourceWindow.timeSource === 'activity'), { week: A, day: 3 })
    update(find(B, item => item.groups.ids.includes('GRP-2') && item.coaches.ids.length === 1), { week: 'SYN-EMPTY7', day: 6 })

    // Splits of a source row, a created row, a copy, and a part of a part.
    const halves = [part({ coaches: ['COA-1'], participants: [0] }), part({ span: { start: 630, end: 660 }, coaches: ['COA-2'], participants: [1] })]
    w.apply({ action: 'split', id: private1.id, fields: { parts: halves } })
    const second = find(A, item => item.splitFrom === private1.id)
    w.apply({ action: 'split', id: second.id, fields: { parts: [part({ participants: [0] }), part({ resource: 'RES-T' })] } })
    w.apply({ action: 'split', id: made, fields: { parts: [part({ participants: [0] }), part()] } })
    w.apply({ action: 'split', id: find('SYN-TPL5', item => item.type === 'cp').id, fields: { parts: [part(), part({ groups: ['GRP-1'] })] } })

    // Merges with assignments, in a chain, then a move and a cancellation.
    const one = w.apply({ action: 'create', fields: { ...base, day: 6, coaches: ['COA-1'], groups: ['GRP-1'], participants: ['SKA-1'] } })
    const two = w.apply({ action: 'create', fields: { ...base, day: 6, coaches: ['COA-2'], groups: ['GRP-2'], participants: ['SKA-2'], comment: `${MARK} hidden` } })
    const three = w.apply({ action: 'create', fields: { ...base, day: 6, coaches: ['COA-9'], participants: ['SKA-3', 'SKA-1'] } })
    w.apply({ action: 'merge', id: two, fields: { ids: [two, three], span: { start: 600, end: 660 } } })
    w.apply({ action: 'merge', id: one, fields: { ids: [one, two], span: { start: 540, end: 660 } } })
    update(find(A, item => item.id === one), { week: 'SYN-COPY3' })
    const four = w.apply({ action: 'create', fields: { ...base, day: 0, resource: 'RES-X' } })
    const five = w.apply({ action: 'create', fields: { ...base, day: 0, resource: 'RES-X' } })
    w.apply({ action: 'merge', id: four, fields: { ids: [four, five], span: { start: 600, end: 660 } } })
    w.apply({ action: 'cancel', id: four })
  }, richSource())
}

export function cliArguments(paths, command = 'dry-run', extra = []) {
  return [command, '--dataset', paths.dataset, '--working', paths.working, '--profile', paths.profile, '--purpose', 'initial', '--report', paths.report, ...extra]
}

// Runs the real command line in its own process.
export function cli(args, { env = {}, cwd, node = [], wrapper = [] } = {}) {
  const [program, ...rest] = [...wrapper, process.execPath, ...node, CLI, ...args]
  const done = spawnSync(program, rest, { cwd, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26 })
  return { status: done.status, signal: done.signal, stdout: done.stdout, stderr: done.stderr }
}

export function start(args, node = []) {
  return spawn(process.execPath, [...node, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
}

export const readReport = path => JSON.parse(readFileSync(path, 'utf8'))
export const leftovers = directory => readdirSync(directory).filter(name => name.startsWith('.axel'))
