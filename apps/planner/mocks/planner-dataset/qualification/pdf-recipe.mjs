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
    day: b.day, time: b.start + '–' + b.end, label, resource: b.resource_id,
    groups: (a.group_ids ?? []), coaches: a.coach_ids ?? [],
    groupsRecorded: Object.hasOwn(a, 'group_ids')
  }
}))

// The documented rules: a coach's own page does not repeat the coach (co-coaches stay listed); a group
// table or page is titled with its group and does not repeat it in the tiles (nor name another group);
// a missing assignment is not stated on the lane that already says "Sans groupe"; a CP never gains a group or a participant.
function expected(view, only) {
  const lanes = new Map()
  for (const a of activities) {
    const owners = (view === 'resources' ? [a.resource] : view === 'coaches' ? a.coaches : a.groups)
    for (const owner of owners.length ? owners : [null]) {
      if (only && !only.includes(owner)) continue
      const title = owner === null ? none[view]
        : (view === 'resources' ? resources : view === 'coaches' ? coachNames : groupNames).get(owner)
      // A source without any group entry states the gap: nothing is inferred for a private lesson.
      const gap = !a.groupsRecorded && !a.groups.length && !(view === 'groups' && owner === null) ? 'Affectation non renseignée' : ''
      const groups = view === 'groups' && owner !== null ? '' : a.groups.map(g => groupNames.get(g)).join(', ') || gap
      const coaches = a.coaches.filter(c => !(view === 'coaches' && c === owner)).map(c => coachNames.get(c)).join(', ')
      const line = groups && coaches ? groups + ' — ' + coaches : groups || coaches
      const seq = [view === 'resources' ? '' : resources.get(a.resource), line].filter(Boolean)
      if (!lanes.has(title)) lanes.set(title, [])
      lanes.get(title).push({ day: a.day, heading: [a.time, a.label].filter(Boolean).join(' · '), seq })
    }
  }
  return lanes
}

// ---------- Geometry: tiles rebuilt from word coordinates (pdftotext -tsv) ----------
// Sheet geometry fixed by the print CSS: A4 landscape, 10 mm side margins, seven equal day columns.
// Tile text is 7.25 pt; every title, header, legend and footer is 9 pt or more (a ratio of 1.24).
const MARGIN = 10 / 25.4 * 72
// Word boxes scale with the font, so the tile size is read from the page: its smallest text.
const LARGER_THAN_TILE = 1.15
const timeStart = /^\d{2}:\d{2}–\d{2}:\d{2}/
const norm = text => text.normalize('NFC').replace(/\s+/g, ' ').trim()

// Words -> lines (same column, same baseline band) -> tiles (a line starting with a time opens one).
// A lane is the last title line above a tile on its page. Wrapped lines are joined before comparison.
function tilesFromTsv(tsv, titles) {
  const rows = tsv.split('\n').slice(1).map(r => r.split('\t')).filter(r => r.length >= 12)
  const lanes = new Map()
  const pageFacts = []
  lanes.pages = pageFacts
  let page = null
  const pages = new Map()
  for (const r of rows) {
    const [level, number, , , , , left, top, width, height, , ...text] = r
    if (level === '1') { page = { n: Number(number), width: Number(width), height: Number(height), titles: [], words: [] }; pages.set(page.n, page) }
    else if (level === '5' && text.join('\t').trim()) page.words.push({ left: Number(left), top: Number(top), width: Number(width), height: Number(height), text: text.join('\t') })
  }
  for (const pg of pages.values()) {
    const tileHeight = Math.min(...pg.words.map(w => w.height))
    const column = w => Math.min(6, Math.max(0, Math.floor((w.left - MARGIN) / ((pg.width - 2 * MARGIN) / 7))))
    const bands = []
    for (const w of pg.words.sort((a, b) => a.top - b.top || a.left - b.left)) {
      const col = w.height > tileHeight * LARGER_THAN_TILE ? -1 : column(w)
      const band = bands.find(b => b.col === col && Math.abs(b.top - w.top) < 2)
      if (band) band.words.push(w); else bands.push({ col, top: w.top, words: [w] })
    }
    const lines = bands.map(b => ({ col: b.col, top: b.top, text: norm(b.words.sort((x, y) => x.left - y.left).map(x => x.text).join(' ')) }))
    const titleLines = lines.filter(l => l.col === -1 && titles.has(l.text)).sort((a, b) => a.top - b.top)
    pageFacts.push({ n: pg.n, width: pg.width, height: pg.height, titles: titleLines.map(l => l.text), words: pg.words })
    for (const day of [0, 1, 2, 3, 4, 5, 6]) {
      let tile = null
      for (const l of lines.filter(x => x.col === day).sort((a, b) => a.top - b.top)) {
        const lane = titleLines.filter(t => t.top < l.top).at(-1)?.text
        if (!lane) continue
        if (timeStart.test(l.text) || !tile || tile.lane !== lane) {
          tile = { day, lane, text: l.text }
          if (!lanes.has(lane)) lanes.set(lane, [])
          lanes.get(lane).push(tile)
        } else tile.text += ' ' + l.text
      }
    }
    for (const t of titleLines) if (!lanes.has(t.text)) lanes.set(t.text, [])
  }
  return lanes
}

// ---------- Checks ----------
function verify(name, fullText, found, lanes, { noOtherGroup = false } = {}) {
  for (const [title, want] of lanes) {
    const got = found.get(title)
    if (!got) { check(false, `${name}: lane "${title}" not found`); continue }
    const left = got.map(t => t.day + '|' + t.text)
    for (const w of want) {
      const key = w.day + '|' + norm([w.heading, ...w.seq].join(' '))
      const i = left.indexOf(key)
      if (i < 0) check(false, `${name}: lane "${title}", day ${w.day}: expected "${key.slice(2)}"`)
      else left.splice(i, 1)
    }
    for (const extra of left) check(false, `${name}: lane "${title}" has an unexpected tile (day ${extra.replace('|', '): ')}`)
    if (noOtherGroup) for (const other of groupNames.values())
      if (other !== title) check(!got.some(t => t.text.includes(other)), `${name}: lane "${title}" mentions another group "${other}"`)
  }
  for (const title of found.keys()) check(lanes.has(title), `${name}: unexpected lane "${title}"`)
  const all = norm(fullText)
  for (const word of ['Étoiles filantes', 'Zoé Étoile', 'Hélène Lune', 'Noël Brume', 'Studio Éclair', 'Élodie M.', 'Océane D.', 'Renée G.'])
    if ([...lanes.values()].flat().some(t => [t.heading, ...t.seq].some(s => s.includes(word))) || [...lanes.keys()].some(k => k.includes(word)))
      check(all.includes(word), `${name}: accented text "${word}" is missing or altered`)
  // Demonstration mentions, time zone, slot counter and generic warnings are gone; the brand and the edition date are there.
  for (const [pattern, what] of [[/démonstrateur|demonstrator|non officiel|unofficial|brouillon|draft|aperçu|imprimé|fuseau|time ?zone|Europe\/Zurich|affichées \d|\d+ \/ \d+ (créneaux|activités)/i, 'removed mention'],
    [/\b(GRP|COA|SKA|RES)-[A-Z0-9]+\b/, 'internal identifier'], [/CELL-/, 'source cell reference'],
    [/\b(Martin|Dubois|Gagné)\b/, 'family name'], [/undefined|\bnull\b|\[object|\uFFFD/, 'rendering artefact']])
    check(!pattern.test(all), `${name}: ${what} in the text layer`)
  check(/\bAxel\b/.test(all) && /Édité le \d/.test(all), `${name}: brand or edition date missing`)
}

const scenarios = [
  { name: 'groups, all pages', view: 'groups', run: 'view', noOtherGroup: true },
  { name: 'coaches view', view: 'coaches', run: 'view' },
  { name: 'general planning (resources)', view: 'resources', run: 'view' },
  { name: 'coach sheets, whole week', view: 'coaches', run: 'batch' }
]

// ---------- Page checks for the print options (orientation x pagination) ----------
// pdfinfo -f 1 -l 9999 lists "Page    1 size: 841.89 x 595.276 pts (A4)" for every page.
const pageSizes = info => [...info.matchAll(/^Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+) pts/gm)].map(m => ({ n: Number(m[1]), width: Number(m[2]), height: Number(m[3]) }))
const A4 = { short: 595.28, long: 841.89 }
const near = (a, b) => Math.abs(a - b) <= 1.5

// Physical size of every page, the number of pages, blank pages, text beyond the side margins, and (individualised)
// exactly one lane per page. `found` is the result of tilesFromTsv.
function pageChecks(name, info, found, { orientation, pagination }, laneCount) {
  const sizes = pageSizes(info)
  const [width, height] = orientation === 'portrait' ? [A4.short, A4.long] : [A4.long, A4.short]
  check(sizes.length > 0, `${name}: pdfinfo lists no page size`)
  for (const size of sizes) check(near(size.width, width) && near(size.height, height), `${name}: page ${size.n} is ${size.width} x ${size.height} pt, expected ${width} x ${height} (A4 ${orientation})`)
  check(found.pages.length === sizes.length, `${name}: ${found.pages.length} page(s) with text, ${sizes.length} page(s) in the file (blank page?)`)
  for (const pg of found.pages) {
    check(pg.titles.length > 0, `${name}: page ${pg.n} shows no lane title (blank or lost header)`)
    for (const w of pg.words) check(w.left >= MARGIN - 2 && w.left + w.width <= pg.width - MARGIN + 2, `${name}: page ${pg.n}, "${w.text}" crosses the side margin`)
    if (pagination === 'individual') check(new Set(pg.titles).size === 1, `${name}: page ${pg.n} mixes lanes (${[...new Set(pg.titles)].join(', ')})`)
  }
  if (pagination === 'individual') check(sizes.length >= laneCount, `${name}: ${sizes.length} page(s) for ${laneCount} lane(s)`)
}

const poppler = (tool, args) => execFileSync(process.env[tool.toUpperCase()] ?? tool, args, { encoding: 'utf8', maxBuffer: 1 << 26 })

// ---------- Selfcheck: print.js through a DOM double, then a hand-built PDF, then Poppler ----------
// The PDF is laid out from the DOM double with the same sheet geometry, so the coordinate analysis
// (and not only the oracle) is exercised without a browser. It needs pdftotext.
const winAnsi = text => [...text].map(c => ({ '–': '\\226', '—': '\\227' })[c] ?? (c.charCodeAt(0) > 127 ? '\\' + c.charCodeAt(0).toString(8) : c.replace(/[()\\]/g, '\\$&'))).join('')
function pdfOf(pages) {
  const W = 841.89, H = 595.28
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']
  for (const items of pages) {
    const stream = items.map(({ x, top, size, text }) => `BT /F1 ${size} Tf ${x.toFixed(2)} ${(H - top - size).toFixed(2)} Td (${winAnsi(text)}) Tj ET`).join('\n')
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
  }
  let out = '%PDF-1.4\n'
  const at = []
  objects.forEach((o, i) => { at.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n` })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')
  return Buffer.from(out + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1')
}

async function selfcheck() {
  const { freezeSource, project } = await import('../adapter.js')
  const { choices, preferences } = await import('../consultation.js')
  const { sheetModel, renderSheet, coachSheets, individualSheets } = await import('../print.js')
  const { translate } = await import('../i18n.js')
  const t = key => translate('fr', key)
  const bundle = freezeSource(JSON.parse(buildPayloads(source).weeks.get('SYN-Q')))
  const all = project(bundle)
  class N { constructor(tag) { this.tag = tag; this.children = []; this.className = ''; this.textContent = '' }
    append(...n) { this.children.push(...n) } nodes() { return [this, ...this.children.flatMap(c => c.nodes())] } }
  const doc = { createElement: tag => new N(tag) }
  const input = view => ({ week: bundle.week, season: bundle.season, timezone: bundle.timezone, all,
    options: { ...preferences(), view },
    lists: { ...choices(all, bundle, bundle.resources), skaters: new Map((bundle.skaters ?? []).map(k => [k.id, k.name])) },
    resources: bundle.resources, dirty: false, locale: 'fr-CH', printedAt: '20.12.2026 10:00' })
  const W = 841.89, colW = (W - 2 * MARGIN) / 7
  const dir = mkdtempSync(join(tmpdir(), 'axel-selfcheck-'))
  try {
    // The individualised pages carry the same tiles as the compact sheet: same oracle, one lane per page.
    for (const s of [...scenarios, ...['groups', 'coaches', 'resources'].map(view => ({ name: view + ', individualised pages', view, run: 'individual', noOtherGroup: view === 'groups' }))]) {
      const sheets = s.run === 'batch'
        ? coachSheets(input('coaches'), t, d => 'D' + d).map(m => renderSheet(doc, m, t))
        : s.run === 'individual'
          ? individualSheets(input(s.view), t, d => 'D' + d).map(m => renderSheet(doc, m, t))
          : [renderSheet(doc, sheetModel(input(s.view), t, d => 'D' + d), t)]
      const pages = []
      for (const table of sheets.flatMap(sh => sh.nodes().filter(n => n.className.split(' ').includes('ps-lane')))) {
        const items = []
        const text = (x, top, size, value) => items.push({ x, top, size, text: value })
        text(MARGIN, 60, 10, table.nodes().find(n => n.className === 'ps-lane-title').textContent)
        for (let d = 0; d < 7; d++) text(MARGIN + d * colW + 4, 78, 9, 'D' + d)
        const row = table.nodes().find(n => n.tag === 'tbody').children[0]
        row.children.forEach((cell, d) => {
          let top = 98
          for (const entry of cell.children) {
            for (const line of entry.children.map(c => c.textContent)) {
              let current = ''
              for (const word of line.split(' ')) {
                if ((current + ' ' + word).trim().length > 26) { text(MARGIN + d * colW + 6, top, 7.25, current); top += 8.7; current = word }
                else current = (current + ' ' + word).trim()
              }
              text(MARGIN + d * colW + 6, top, 7.25, current); top += 8.7
            }
            top += 2
          }
        })
        text(MARGIN, 540, 9, 'Lignes : groupes — formateurs. · Sans mention : cours collectif.')
        text(MARGIN, 560, 9, 'Axel')
        text(MARGIN + 60, 560, 9, 'Édité le 20.12.2026')
        pages.push(items)
      }
      const file = join(dir, 'sheet.pdf')
      writeFileSync(file, pdfOf(pages))
      const lanes = expected(s.view)
      verify(s.name, poppler('pdftotext', ['-raw', '-enc', 'UTF-8', file, '-']),
        tilesFromTsv(poppler('pdftotext', ['-tsv', file, '-']), new Set(lanes.keys())), lanes, s)
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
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
      // Tile text is black whatever the tone: computed under print media, for every text element of a tile.
      await b.send('Emulation.setEmulatedMedia', { media: 'print' })
      const off = await b.run(`[...document.querySelectorAll('#print-sheet .ps-entry, #print-sheet .ps-entry *')].filter(n => getComputedStyle(n).color !== 'rgb(0, 0, 0)').length`)
      const tiles = await b.run(`document.querySelectorAll('#print-sheet .ps-entry').length`)
      await b.send('Emulation.setEmulatedMedia', { media: '' })
      check(tiles > 0, `${s.name}: no tile printed`)
      check(off === 0, `${s.name}: ${off} tile element(s) with non-black text in print`)
      const pdf = Buffer.from((await b.send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true })).data, 'base64')
      const file = join(b.dir, s.name.replace(/\W+/g, '-') + '.pdf')
      writeFileSync(file, pdf, { mode: 0o600 })
      const info = execFileSync(process.env.PDFINFO ?? 'pdfinfo', [file], { encoding: 'utf8' })
      check(/Pages:\s+[1-9]/.test(info), `${s.name}: no page`)
      const text = execFileSync(process.env.PDFTOTEXT ?? 'pdftotext', ['-raw', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8' })
      check(text.length > 200, `${s.name}: no native text layer`)
      const lanes = expected(s.view)
      verify(s.name, text, tilesFromTsv(execFileSync(process.env.PDFTOTEXT ?? 'pdftotext', ['-tsv', file, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }), new Set(lanes.keys())), lanes, s)
      console.log(`${s.name}: ${info.match(/Pages:\s+(\d+)/)?.[1]} page(s), ${text.length} characters of text`)
    }
    // The print options. Each view in the four combinations of orientation and pagination, and the whole-week
    // coach sheets in portrait. The expectations are the same as above; the page checks are the new part.
    const setOptions = (orientation, pagination) => b.run(`(() => { const [o, p] = document.querySelectorAll('.print-menu-settings select')
      for (const [select, value] of [[o, ${JSON.stringify(orientation)}], [p, ${JSON.stringify(pagination)}]]) { select.value = value; select.dispatchEvent(new Event('change')) } })()`)
    const variants = [...['groups', 'coaches', 'resources'].flatMap(v => ['landscape', 'portrait'].flatMap(o => ['compact', 'individual'].map(p => ({ view: v, run: 'view', orientation: o, pagination: p })))),
      ...['compact', 'individual'].map(p => ({ view: 'coaches', run: 'batch', orientation: 'portrait', pagination: p }))]
    for (const v of variants) {
      const s = { name: `${v.view} ${v.run === 'batch' ? 'coach sheets' : 'view'} ${v.orientation} ${v.pagination}`, view: v.view, run: v.run, noOtherGroup: v.view === 'groups' }
      await b.run(`[...document.querySelectorAll('.switcher button')].find(x => x.textContent === ${JSON.stringify(view[v.view])})?.click()`)
      await b.until(`[...document.querySelectorAll('.switcher button')].some(x => x.textContent === ${JSON.stringify(view[v.view])} && x.getAttribute('aria-pressed') === 'true')`, 'view ' + v.view)
      await setOptions(v.orientation, v.pagination)
      const item = v.run === 'batch' ? 'Tous les formateurs de la semaine' : 'Vue et filtres actuels'
      await b.run(`document.querySelector('.print-menu > button').click()`)
      await b.run(`[...document.querySelectorAll('.print-menu [role=menuitem]')].find(x => x.textContent === ${JSON.stringify(item)}).click()`)
      await b.until(`document.querySelector('#print-sheet .ps-sheet')`, 'print sheet')
      const pdf = Buffer.from((await b.send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true })).data, 'base64')
      const file = join(b.dir, s.name.replace(/\W+/g, '-') + '.pdf')
      writeFileSync(file, pdf, { mode: 0o600 })
      const tool = name => process.env[name.toUpperCase()] ?? name
      const info = execFileSync(tool('pdfinfo'), ['-f', '1', '-l', '9999', file], { encoding: 'utf8' })
      const text = execFileSync(tool('pdftotext'), ['-raw', '-enc', 'UTF-8', file, '-'], { encoding: 'utf8' })
      const lanes = expected(s.view)
      const found = tilesFromTsv(execFileSync(tool('pdftotext'), ['-tsv', file, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }), new Set(lanes.keys()))
      verify(s.name, text, found, lanes, s)
      pageChecks(s.name, info, found, v, lanes.size)
      console.log(`${s.name}: ${pageSizes(info).length} page(s), ${lanes.size} lane(s)`)
    }
    await setOptions('landscape', 'compact')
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
console.log(process.argv.includes('--selfcheck') ? 'selfcheck passed (oracle, coordinate analysis and print.js agree; no browser used)' : 'PDF qualification passed')
process.exit(0)
