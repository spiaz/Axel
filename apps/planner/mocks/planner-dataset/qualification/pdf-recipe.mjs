// Optional qualification of the Planner PDFs. Not part of the Axel runtime or of its deployment.
//
//   node qualification/pdf-recipe.mjs --selfcheck   no browser: checks the oracle against print.js
//   node qualification/pdf-recipe.mjs               Chromium headless + Poppler (pdftotext, pdfinfo)
//
// Synthetic data only (pdf-source.mjs). The expectations are computed from the raw source below,
// never from sheetModel, so a defect in the renderer cannot hide in a comparison with itself.
// Environment: CHROMIUM (default "chromium"), CHROMIUM_FLAGS (extra flags, space separated),
// PDFTOTEXT, PDFINFO, AXEL_QUAL_KEEP=1 to keep the generated PDFs in their temporary directory.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { source } from './pdf-source.mjs'
import { createSession, buildPayloads } from '../server.mjs'

const failures = []
const check = (ok, message) => { if (!ok) failures.push(message) }

// ---------- Oracle, from the raw source ----------
const ref = key => new Map(source.reference[key].map(entry => [entry.id, entry.name ?? entry.label]))
const resources = ref('resources'), coachNames = ref('coaches'), groupNames = ref('groups'), skaters = ref('skaters')
const shortName = label => { const w = label.split(' '); return w.slice(0, -1).join(' ') + ' ' + w.at(-1)[0] + '.' }
const none = { resources: 'Sans ressource', coaches: 'Sans formateur', groups: 'Sans groupe' }

const activities = source.schedules[0].blocks.flatMap(b => b.activities.map(a => {
  const people = (a.participants ?? []).filter(p => p.skater_id).map(p => shortName(skaters.get(p.skater_id)))
  const free = (a.participants ?? []).some(p => !p.skater_id && p.status === 'free')
  const label = a.type === 'cp' ? 'CP · ' + (people.length ? people.join(', ') : free ? 'Libre' : '?')
    : a.type === 'autonomy' ? 'AUT' : ''
  return {
    time: b.start + '–' + b.end, label, resource: b.resource_id,
    groups: (a.group_ids ?? []), coaches: a.coach_ids ?? [],
    groupsRecorded: Object.hasOwn(a, 'group_ids')
  }
}))

// The documented rules: a lane's own entity is not repeated only for a coach working alone; a group
// page names only its own group; every coach stays listed; a CP never gains a group or a participant.
function expected(view, only) {
  const lanes = new Map()
  for (const a of activities) {
    const owners = (view === 'resources' ? [a.resource] : view === 'coaches' ? a.coaches : a.groups)
    for (const owner of owners.length ? owners : [null]) {
      if (only && !only.includes(owner)) continue
      const title = owner === null ? none[view]
        : (view === 'resources' ? resources : view === 'coaches' ? coachNames : groupNames).get(owner)
      // A source without any group entry states the gap: nothing is inferred for a private lesson.
      const gap = !a.groupsRecorded && !a.groups.length ? 'Affectation non renseignée' : ''
      const groups = view === 'groups' && owner !== null ? title : a.groups.map(g => groupNames.get(g)).join(', ') || gap
      const coaches = a.coaches.length === 1 && view === 'coaches' ? '' : a.coaches.map(c => coachNames.get(c)).join(', ')
      const line = groups && coaches ? groups + ' — ' + coaches : groups || coaches
      const seq = [view === 'resources' ? '' : resources.get(a.resource), line].filter(Boolean)
      if (!lanes.has(title)) lanes.set(title, [])
      lanes.get(title).push({ heading: [a.time, a.label].filter(Boolean).join(' · '), seq })
    }
  }
  return lanes
}

// ---------- Checks on extracted text ----------
const known = new Set([resources, coachNames, groupNames].flatMap(m => [...m.values()]))
const headingRe = /^\d{2}:\d{2}–\d{2}:\d{2}/
function verify(name, text, lanes, { noOtherGroup = false } = {}) {
  const lines = text.normalize('NFC').split('\n').map(l => l.trim()).filter(Boolean)
  const segments = new Map()
  let current = null
  for (const line of lines) {
    if (lanes.has(line)) { current = line; if (!segments.has(line)) segments.set(line, []); continue }
    // The legend closes the last lane; its words are not tile lines.
    if (line.startsWith('Lignes :')) current = null
    else if (current) segments.get(current).push(line)
  }
  for (const [title, want] of lanes) {
    const got = segments.get(title)
    if (!got) { check(false, `${name}: lane "${title}" not found in the text layer`); continue }
    const tiles = []
    for (const line of got) headingRe.test(line) ? tiles.push({ heading: line, rest: [] }) : tiles.at(-1)?.rest.push(line)
    const used = new Set()
    for (const w of want) {
      const i = tiles.findIndex((t, k) => !used.has(k) && t.heading === w.heading && w.seq.every((s, n) => t.rest[n] === s))
      if (i < 0) check(false, `${name}: lane "${title}" lacks tile "${w.heading}" with ${JSON.stringify(w.seq)}`)
      else {
        used.add(i)
        const extra = tiles[i].rest[w.seq.length]
        check(extra === undefined || !(known.has(extra) || /Affectation|—/.test(extra)), `${name}: tile "${w.heading}" carries an extra line "${extra}"`)
      }
    }
    tiles.forEach((t, k) => check(used.has(k), `${name}: lane "${title}" has an unexpected tile "${t.heading}"`))
    if (noOtherGroup) for (const other of groupNames.values())
      if (other !== title) check(!got.some(l => l.includes(other)), `${name}: lane "${title}" mentions another group "${other}"`)
  }
  for (const title of segments.keys()) check(lanes.has(title), `${name}: unexpected lane "${title}"`)
  const all = lines.join('\n')
  for (const word of ['Étoiles filantes', 'Zoé Étoile', 'Hélène Lune', 'Noël Brume', 'Studio Éclair', 'Élodie M.', 'Océane D.', 'Renée G.'])
    if ([...lanes.values()].flat().some(t => t.seq.concat(t.heading).some(s => s.includes(word)) ) || [...lanes.keys()].some(k => k.includes(word)))
      check(all.includes(word), `${name}: accented text "${word}" is missing or altered`)
  for (const [pattern, what] of [[/\b(GRP|COA|SKA|RES)-[A-Z0-9]+\b/, 'internal identifier'], [/CELL-/, 'source cell reference'],
    [/\b(Martin|Dubois|Gagné)\b/, 'family name'], [/undefined|\bnull\b|\[object|\uFFFD/, 'rendering artefact']])
    check(!pattern.test(all), `${name}: ${what} in the text layer`)
  return lines.length
}

const scenarios = [
  { name: 'groups, all pages', view: 'groups', run: 'view', noOtherGroup: true },
  { name: 'coaches view', view: 'coaches', run: 'view' },
  { name: 'general planning (resources)', view: 'resources', run: 'view' },
  { name: 'coach sheets, whole week', view: 'coaches', run: 'batch' }
]

// ---------- Selfcheck: print.js through a DOM double, no browser ----------
async function selfcheck() {
  const { freezeSource, project } = await import('../adapter.js')
  const { choices, preferences } = await import('../consultation.js')
  const { sheetModel, renderSheet, coachSheets } = await import('../print.js')
  const { translate } = await import('../i18n.js')
  const t = key => translate('fr', key)
  const bundle = freezeSource(JSON.parse(buildPayloads(source).weeks.get('SYN-Q')))
  const all = project(bundle)
  class N { constructor(tag) { this.tag = tag; this.children = []; this.className = ''; this.textContent = '' }
    append(...n) { this.children.push(...n) } nodes() { return [this, ...this.children.flatMap(c => c.nodes())] } }
  const doc = { createElement: tag => new N(tag) }
  const textOf = sheets => sheets.map(s => s.nodes().map(n => n.textContent).filter(Boolean).join('\n')).join('\n')
  const input = view => ({ week: bundle.week, season: bundle.season, timezone: bundle.timezone, all,
    options: { ...preferences(), view },
    lists: { ...choices(all, bundle, bundle.resources), skaters: new Map((bundle.skaters ?? []).map(k => [k.id, k.name])) }, resources: bundle.resources,
    dirty: false, locale: 'fr-CH', printedAt: '20.12.2026 10:00' })
  for (const s of scenarios) {
    const sheets = s.run === 'batch'
      ? coachSheets(input('coaches'), t, d => 'D' + d).map(m => renderSheet(doc, m, t))
      : [renderSheet(doc, sheetModel(input(s.view), t, d => 'D' + d), t)]
    verify(s.name, textOf(sheets), expected(s.view), s)
  }
}

// ---------- Chromium over the DevTools protocol (Node only, no extra package) ----------
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function browser() {
  const dir = mkdtempSync(join(tmpdir(), 'axel-qual-'))
  const flags = (process.env.CHROMIUM_FLAGS ?? '').split(' ').filter(Boolean)
  const child = spawn(process.env.CHROMIUM ?? 'chromium', ['--headless=new', '--disable-gpu', '--remote-debugging-port=0',
    '--user-data-dir=' + join(dir, 'profile'), ...flags, 'about:blank'], { stdio: 'ignore' })
  let exited = false
  child.on('exit', () => { exited = true })
  const portFile = join(dir, 'profile', 'DevToolsActivePort')
  for (let i = 0; i < 100 && !existsSync(portFile) && !exited; i++) await sleep(100)
  if (!existsSync(portFile)) throw new Error('Chromium did not start (see CHROMIUM and CHROMIUM_FLAGS in the file header)')
  const port = readFileSync(portFile, 'utf8').split('\n')[0]
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(x => x.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no })
  let id = 0
  const waiting = new Map()
  // Browser-side problems, kept for the diagnosis. The access code is redacted from everything stored.
  const events = []
  const note = text => events.push(text.split(CODE).join('[code]').slice(0, 400))
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.id === undefined) {
      const p = m.params ?? {}
      if (m.method === 'Runtime.exceptionThrown') note('exception: ' + (p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text))
      else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(p.type)) note('console.' + p.type + ': ' + (p.args ?? []).map(a => a.value ?? a.description).join(' '))
      else if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(p.entry?.level)) note('log ' + p.entry.level + ': ' + p.entry.text + ' ' + (p.entry.url ?? ''))
      else if (m.method === 'Network.responseReceived' && p.response.status >= 400) note('http ' + p.response.status + ' ' + new URL(p.response.url).pathname)
      else if (m.method === 'Network.loadingFailed') note('network failure: ' + p.errorText)
      return
    }
    waiting.get(m.id)?.(m)
    waiting.delete(m.id)
  }
  const send = (method, params = {}) => new Promise((ok, no) => {
    waiting.set(++id, m => m.error ? no(new Error(method + ': ' + m.error.message)) : ok(m.result))
    ws.send(JSON.stringify({ id, method, params }))
  })
  for (const domain of ['Runtime', 'Log', 'Network', 'Page']) await send(domain + '.enable')
  const run = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error('Page script failed: ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text))
    return r.result.value
  }
  const until = async (expression, what) => { for (let i = 0; i < 150; i++) { if (await run(expression)) return; await sleep(100) } throw new Error('Timed out: ' + what) }
  // Screenshot, DOM without form values, page state and browser errors, written to the private directory.
  async function diagnose(reason) {
    const state = await run(`JSON.stringify({ url: location.pathname, login: document.querySelector('form')?.isConnected ?? false,
      alert: document.querySelector('form [role=alert]')?.textContent ?? null, status: document.querySelector('#status')?.textContent ?? null,
      menus: document.querySelectorAll('.print-menu').length, switchers: document.querySelectorAll('.switcher').length })`).catch(() => '{}')
    const dom = await run(`(() => { const c = document.documentElement.cloneNode(true); c.querySelectorAll('input').forEach(i => i.removeAttribute('value')); return c.outerHTML })()`).catch(() => '')
    writeFileSync(join(dir, 'diagnosis.txt'), [reason, state, ...events].join('\n') + '\n', { mode: 0o600 })
    writeFileSync(join(dir, 'dom.html'), dom.split(CODE).join('[code]'), { mode: 0o600 })
    const shot = await send('Page.captureScreenshot', { format: 'png' }).catch(() => null)
    if (shot) writeFileSync(join(dir, 'screen.png'), Buffer.from(shot.data, 'base64'), { mode: 0o600 })
    return { state, events }
  }
  return { dir, send, run, until, diagnose, close: () => { ws.close(); child.kill() } }
}

// Ephemeral access code of this run only, for the throw-away synthetic server.
const CODE = 'a'.repeat(64)

async function recipe() {
  const session = createSession({ source, credential: CODE })
  await new Promise(r => session.server.listen(0, '127.0.0.1', r))
  const url = 'http://127.0.0.1:' + session.server.address().port + '/'
  const b = await browser()
  let failed = false
  try {
    await b.send('Page.navigate', { url })
    // The form is in the HTML before app.js (a module) has run. Submitting earlier would be a native
    // form submission, which the page's CSP refuses (form-action 'none'). Module scripts have run by 'complete'.
    await b.until(`document.readyState === 'complete' && !!document.querySelector('form input')`, 'page fully loaded')
    await b.run(`(() => { const f = document.querySelector('form'); f.querySelector('input').value = ${JSON.stringify(CODE)}; f.querySelector('button').click() })()`)
    // Fail early with the page's own message if the access code is refused.
    await b.until(`!!document.querySelector('.print-menu') || (() => { const m = document.querySelector('form [role=alert]')?.textContent; if (m) throw new Error('Login refused: ' + m); return false })()`,
      'planning (a .print-menu element after login)')
    await b.run(`window.print = () => {}`)
    const view = { groups: 'Groupes', coaches: 'Formateurs', resources: 'Ressources' }
    for (const s of scenarios) {
      await b.run(`[...document.querySelectorAll('.switcher button')].find(x => x.textContent === ${JSON.stringify(view[s.view])})?.click()`)
      await b.until(`[...document.querySelectorAll('.switcher button')].some(x => x.textContent === ${JSON.stringify(view[s.view])} && x.getAttribute('aria-pressed') === 'true')`, 'view ' + s.view)
      const item = s.run === 'batch' ? 'Tous les formateurs de la semaine' : 'Vue et filtres actuels'
      await b.run(`document.querySelector('.print-menu > button').click()`)
      await b.run(`[...document.querySelectorAll('.print-menu [role=menuitem]')].find(x => x.textContent === ${JSON.stringify(item)}).click()`)
      await b.until(`document.querySelector('#print-sheet .ps-sheet')`, 'print sheet')
      const pdf = Buffer.from((await b.send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true })).data, 'base64')
      const file = join(b.dir, s.name.replace(/\W+/g, '-') + '.pdf')
      writeFileSync(file, pdf, { mode: 0o600 })
      const info = execFileSync(process.env.PDFINFO ?? 'pdfinfo', [file], { encoding: 'utf8' })
      check(/Pages:\s+[1-9]/.test(info), `${s.name}: no page`)
      const text = execFileSync(process.env.PDFTOTEXT ?? 'pdftotext', ['-raw', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8' })
      check(text.length > 200, `${s.name}: no native text layer`)
      verify(s.name, text, expected(s.view), s)
      console.log(`${s.name}: ${info.match(/Pages:\s+(\d+)/)?.[1]} page(s), ${text.length} characters of text`)
    }
  } catch (error) {
    failed = true
    const { state, events } = await b.diagnose(String(error.message)).catch(() => ({}))
    console.error('Page state:', state ?? 'unavailable')
    for (const line of events ?? []) console.error('  browser:', line)
    throw error
  } finally {
    b.close()
    session.server.close()
    if (failed) console.log('Diagnosis kept in', b.dir, '(diagnosis.txt, dom.html, screen.png)')
    else if (process.env.AXEL_QUAL_KEEP === '1') console.log('PDF kept in', b.dir)
    else rmSync(b.dir, { recursive: true, force: true })
  }
}

try {
  if (process.argv.includes('--selfcheck')) await selfcheck()
  else await recipe()
} catch (error) {
  failures.push(String(error.message ?? error))
}
if (failures.length) {
  console.error(failures.length + ' failure(s):\n- ' + failures.join('\n- '))
  process.exit(1)
}
console.log(process.argv.includes('--selfcheck') ? 'selfcheck passed (oracle and print.js agree; no browser used)' : 'PDF qualification passed')
process.exit(0)
