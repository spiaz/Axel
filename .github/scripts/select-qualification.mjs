// Selects the qualification jobs of a pull request from its changed files.
// Conservative by construction: anything that is not positively recognised
// selects the full qualification. See .github/QUALIFICATION.md.
//
// Input (stdin): `git diff --name-status` lines (`M\tpath`, `R100\told\tnew`, `D\tpath`)
// or one path per line. Output (stdout): `key=value` lines for $GITHUB_OUTPUT.
// Usage: node select-qualification.mjs [--event <github event name>] < changes
import { pathToFileURL } from 'node:url'

export const JOBS = ['planner', 'importer', 'database', 'database_qualification']

const NONE = []
const PLANNER_AND_IMPORTER = ['planner', 'importer']
const IMPORTER = ['importer']
const MIGRATIONS = ['importer', 'database', 'database_qualification']
const DATABASE = ['database', 'database_qualification']

// First match wins. `dir/` is a prefix, anything else is an exact path.
// Documentation that no suite reads (verified, see the report) selects nothing: the
// root files below, and Markdown (`.md`, lower case, a real name) under the documentation directories.
// Any other format there (data, SQL, scripts, images, links) is not documentation and selects everything.
const DOCUMENTATION_FILES = ['README.md', 'AGENTS.md', 'backend/README.md']
const DOCUMENTATION_DIRECTORIES = ['specs/', 'ideas/', 'backend/docs/']
const markdown = path => path.length > 3 && path.endsWith('.md') && !path.endsWith('/.md')
const RULES = [
  [path => DOCUMENTATION_FILES.includes(path) || (DOCUMENTATION_DIRECTORIES.some(directory => path.startsWith(directory)) && markdown(path)), NONE, 'documentation'],
  // The Planner suite is also run by `make importer-qualify`, which pins Planner modules.
  [['apps/'], PLANNER_AND_IMPORTER, 'planner'],
  [['backend/importer/'], IMPORTER, 'importer'],
  // schema.test.mjs of the importer reads the migrations.
  [['backend/migrations/', 'backend/checks/'], MIGRATIONS, 'migrations'],
  [['tests/integration/', 'compose.yaml'], DATABASE, 'database']
]

// T (type change: a file becomes a symbolic link or the reverse) is deliberately not accepted.
const STATUS = /^[ACDMR]\d{0,3}$/

// A path that is not plain, relative and normalised is not trusted.
export function plain(path) {
  return typeof path === 'string' && path.length > 0 && path.length < 1024
    && !/[\u0000-\u001f\u007f"\\]/.test(path) && !path.startsWith('/')
    && path.split('/').every(part => part !== '' && part !== '.' && part !== '..')
}

export function classify(path) {
  if (!plain(path)) return null
  for (const [match, jobs, name] of RULES) {
    if (typeof match === 'function' ? match(path) : match.some(pattern => (pattern.endsWith('/') ? path.startsWith(pattern) : path === pattern))) return { jobs, name }
  }
  return null
}

// `lines` come from `git diff --name-status` (both paths of a rename are checked) or are bare paths.
export function parse(lines) {
  const paths = []
  for (const line of lines) {
    if (line === '') continue
    const fields = line.split('\t')
    if (fields.length === 1) { paths.push(line); continue }
    if (!STATUS.test(fields[0]) || fields.length !== (/^[RC]/.test(fields[0]) ? 3 : 2)) return { error: `unreadable change line` }
    paths.push(...fields.slice(1))
  }
  return { paths }
}

const full = reason => ({ full: true, reason, planner: true, importer: true, database: true, database_qualification: true })

export function select(lines, event = 'pull_request') {
  if (event !== 'pull_request') return full(`event ${event} always qualifies in full`)
  const parsed = parse(lines)
  if (parsed.error) return full(parsed.error)
  if (parsed.paths.length === 0) return full('no changed file listed')
  const selected = new Set()
  const names = new Set()
  for (const path of parsed.paths) {
    const hit = classify(path)
    if (!hit) return full('uncategorised path')
    names.add(hit.name)
    for (const job of hit.jobs) selected.add(job)
  }
  return {
    full: false, reason: [...names].sort().join('+'),
    ...Object.fromEntries(JOBS.map(job => [job, selected.has(job)]))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--event')
  const event = at >= 0 ? args[at + 1] : 'pull_request'
  let input = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) input += chunk
  const result = select(input.split('\n'), event)
  for (const key of ['full', ...JOBS, 'reason']) console.log(`${key}=${result[key]}`)
}
