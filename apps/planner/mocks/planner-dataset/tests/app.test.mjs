import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../synthetic.mjs'
import { normalizeSource, toIndex, toWeekPayload } from '../contract.js'

// Minimal DOM double for the page controller. Setting innerHTML fails the test.
class Node {
  children = []
  style = {}
  listeners = {}
  append(...nodes) {
    for (const node of nodes) if (typeof node === 'object') node.parentElement = this
    this.children.push(...nodes)
  }
  focus() {}
  replaceChildren(...nodes) { this.children = nodes }
  addEventListener(event, handler) { this.listeners[event] = handler; if (event !== 'close') this[event] = handler }
  setAttribute(key, value) { this[key] = value }
  getAttribute(key) { return this[key] ?? null }
  showModal() { this.open = true }
  removeEventListener(event) { delete this.listeners[event] }
  close() { this.open = false; this.listeners.close?.() }
  set innerHTML(value) { throw new Error('HTML parsing is forbidden: ' + value) }
  nodes() { return [this, ...this.children.flatMap(child => child.nodes())] }
}

const model = normalizeSource(fixture)
const responses = {
  '/api/resources': [...model.references.resources.values()],
  '/api/weeks': JSON.parse(JSON.stringify(toIndex(model))),
  '/api/weeks/SYN-A': JSON.parse(JSON.stringify(toWeekPayload(model, 'SYN-A'))),
  '/api/weeks/SYN-B': JSON.parse(JSON.stringify(toWeekPayload(model, 'SYN-B')))
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

// app.js reads the page when it is imported, so every case gets a fresh module instance.
let cases = 0
async function open(t, language = 'en', stored = null, prepare = () => {}) {
  const env = setup(t, stored)
  prepare(env)
  await import('../app.js?case=' + ++cases)
  if (language === 'en') env.en.click()
  return env
}

function setup(t, stored = null) {
  const form = new Node(), input = new Node(), message = new Node(), main = new Node()
  const dialog = new Node(), status = new Node()
  const en = new Node(), fr = new Node(), source = new Node()
  const logout = new Node(), meta = new Node()
  logout.hidden = true
  meta.setAttribute('content', '')
  source.textContent = 'Synthetic data · Read only'
  const fields = { input, p: message, h1: new Node(), '#prompt': new Node(), button: new Node() }
  form.querySelector = selector => fields[selector]
  const byQuery = { '#demo': new Node(), form, main, dialog, '#status': status, '#fr': fr, '#en': en, '#source': source,
    '#logout': logout, 'meta[name="planner-sign-out"]': meta }
  globalThis.document = {
    documentElement: {},
    querySelector: selector => byQuery[selector] ?? null,
    // The print menu listens for outside clicks on the document.
    addEventListener() {},
    removeEventListener() {},
    createElement: () => new Node()
  }
  const originalFetch = globalThis.fetch
  t.after(() => { delete globalThis.document; globalThis.fetch = originalFetch })
  const policy = { delay: {}, fail: new Set(), unauthorised: new Set(), network: new Set() }
  // Session memory: a per-test store stands in for sessionStorage.
  const store = new Map(stored ? [['planner-preview-code', stored]] : [])
  globalThis.sessionStorage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key)
  }
  t.after(() => { delete globalThis.sessionStorage })
  input.lastCode = stored ?? undefined
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer ' + input.lastCode)
    if (policy.network.has(url)) throw new TypeError('network unavailable')
    if (policy.unauthorised.has(url)) return new Response('refused', { status: 401 })
    if (policy.delay[url]) await wait(policy.delay[url])
    if (policy.fail.has(url)) return new Response('refused', { status: 500 })
    if (!(url in responses)) return new Response('refused', { status: 404 })
    return Response.json(responses[url])
  }
  return { form, input, message, main, status, policy, en, fr, source, fields, dialog, store, logout, meta }
}

async function submit(env, code) {
  env.input.lastCode = code
  env.input.value = code
  await env.form.listeners.submit({ preventDefault() {} })
}

const find = (env, text) => env.main.nodes().find(n => n.textContent === text)
const titleOf = env => env.main.nodes().map(n => n.textContent).find(text => text?.includes(' · Seasonal week '))

test('opening a schedule shows the first week; the access code is cleared from the field', async t => {
  const env = await open(t)
  await submit(env, 'code-1')
  assert.ok(titleOf(env).endsWith('Seasonal week SYN-A'))
  assert.equal(env.input.value, '')
})

test('a refused code leaves the form in place with a message', async t => {
  const env = await open(t)
  env.policy.fail.add('/api/weeks')
  await submit(env, 'wrong')
  assert.match(env.message.textContent, /Unable to open schedule/)
})

test('a slow week response cannot overwrite a newer choice', async t => {
  const env = await open(t)
  await submit(env, 'code-2')
  env.policy.delay['/api/weeks/SYN-B'] = 40
  find(env, 'Week SYN-B').click()
  find(env, 'Tue 2 Mar').click()
  await wait(80)
  assert.ok(titleOf(env).endsWith('Seasonal week SYN-A'), titleOf(env))
  assert.ok(titleOf(env).startsWith('Tue'))
})

test('a failed week load keeps the previous week and reports the failure in the status line', async t => {
  const env = await open(t)
  await submit(env, 'code-3')
  env.policy.fail.add('/api/weeks/SYN-B')
  find(env, 'Week SYN-B').click()
  await wait(20)
  assert.ok(titleOf(env).endsWith('Seasonal week SYN-A'))
  assert.match(env.status.textContent, /could not be loaded/)
  env.policy.fail.clear()
  find(env, 'Week SYN-B').click()
  await wait(20)
  assert.ok(titleOf(env).endsWith('Seasonal week SYN-B'))
  assert.equal(env.status.textContent, '')
})

test('French is the initial language and proper names survive switching languages and views', async t => {
  const env = await open(t, 'fr')
  assert.equal(env.fields.button.textContent, 'Ouvrir le planning')
  assert.equal(env.source.textContent, 'Données fictives · Lecture seule')
  await submit(env, 'demo')
  assert.ok(find(env, 'lun. 1 mars'))
  assert.ok(find(env, 'Rink North'))
  find(env, 'Formateurs').click()
  assert.ok(find(env, 'Coach Sun'))
  find(env, 'Semaine').click()
  await find(env, 'Semaine SYN-B').click()
  assert.ok(find(env, 'mer. 10 mars'))
  env.en.click()
  assert.ok(find(env, 'Wed 10 Mar'))
  assert.ok(find(env, 'Coach Moon'))
  assert.equal(find(env, 'Week')['aria-pressed'], 'true')
  await find(env, 'Wed 10 Mar').click()
  assert.equal(find(env, 'Day')['aria-pressed'], 'true')
  assert.ok(titleOf(env).startsWith('Wed'))
})

test('multiple filter selections persist across week and language changes and reset together', async t => {
  const env = await open(t)
  await submit(env, 'demo')
  find(env, 'Filters ▾').click()
  function select(label) {
    const field = env.main.nodes().find(n => n.children[0]?.type === 'checkbox' && n.children[1].textContent === label)
    field.children[0].checked = true
    field.children[0].change()
  }
  select('Rink North')
  select('Rink South')
  select('Private lesson')
  assert.ok(find(env, 'Shown · 1 activity'))
  assert.ok(!env.main.nodes().some(n => n.className?.includes('aggregate')))
  await find(env, 'Week SYN-B').click()
  env.fr.click()
  assert.ok(find(env, 'Types · Cours privé ×'))
  assert.ok(find(env, 'Aucune activité correspondante.'))
  find(env, 'Réinitialiser').click()
  assert.ok(find(env, 'Affichées · 2 activités'))
  assert.ok(find(env, 'Motion Lab'))
})

test('French login and week errors remain localised', async t => {
  const env = await open(t, 'fr')
  env.policy.fail.add('/api/resources')
  await submit(env, 'demo')
  assert.match(env.message.textContent, /Ouverture impossible/)
  env.policy.fail.clear()
  await submit(env, 'demo')
  env.policy.fail.add('/api/weeks/SYN-B')
  await find(env, 'Semaine SYN-B').click()
  assert.match(env.status.textContent, /Chargement impossible/)
})

test('each period remembers its own density; zoom and hide-empty survive switching days', async t => {
  const env = await open(t)
  await submit(env, 'demo')
  assert.ok(find(env, 'Unused room'))
  find(env, 'Compact').click()
  find(env, '75%').click()
  const hide = env.main.nodes().find(n => n.type === 'checkbox')
  hide.checked = true
  hide.change()
  assert.equal(find(env, 'Unused room'), undefined)
  find(env, 'Week').click()
  assert.equal(find(env, 'Compact')['aria-pressed'], 'true')
  find(env, 'Detailed').click()
  await find(env, 'Tue 2 Mar').click()
  assert.equal(find(env, 'Compact')['aria-pressed'], 'true')
  assert.equal(find(env, '75%')['aria-pressed'], 'true')
  assert.equal(find(env, 'Unused room'), undefined)
  find(env, 'Week').click()
  assert.equal(find(env, 'Detailed')['aria-pressed'], 'true')
})

test('the login page is titled Planning in both languages, with no demonstration mention', async t => {
  const env = await open(t, 'fr')
  assert.equal(document.title, 'Axel · Planning')
  const heading = () => document.querySelector('form').querySelector('h1').textContent
  assert.equal(heading(), 'Planning')
  env.en.click()
  assert.equal(heading(), 'Schedule')
  assert.doesNotMatch(document.title + heading(), /Aperçu|preview|démonstrateur|demonstrator|non officiel/i)
})

test('New week defaults to the latest Monday plus seven days and opens a bilingual empty draft', async t => {
  globalThis.window = new Node()
  t.after(() => { delete globalThis.window })
  const env = await open(t)
  const index = { ...toIndex(model), editable: true, templates: [] }
  index.weeks.reverse()
  const base = responses['/api/weeks/SYN-B']
  let command
  const draft = { code: 'NEXT', dateStart: '2032-03-15', isoWeek: 12, status: 'draft' }
  globalThis.fetch = async (url, options) => {
    if (url === '/api/weeks') return Response.json(index)
    if (url === '/api/weeks/SYN-B') return Response.json({ ...base, activities: [] })
    if (url === '/api/edit') {
      command = JSON.parse(options.body)
      return Response.json({ ...base, week: draft, dirty: true, activities: [],
        index: { ...index, weeks: [...index.weeks, draft] } })
    }
    return Response.json(responses[url])
  }
  await submit(env, 'sample')
  find(env, 'New week').click()
  const form = env.dialog.children[0]
  const date = form.nodes().find(n => n.type === 'date')
  assert.equal(date.value, draft.dateStart)
  const code = form.nodes().find(n => n.maxLength === 100)
  code.value = draft.code
  date.value = '2032-03-16'
  await form.submit({ preventDefault() {} })
  assert.equal(command, undefined)
  date.value = draft.dateStart
  await form.submit({ preventDefault() {} })
  assert.equal(command.action, 'createWeek')
  assert.equal(command.fields.mode, 'blank')
  assert.equal(command.fields.includeCP, false)
  assert.ok(titleOf(env).endsWith('NEXT'))
  assert.ok(find(env, 'Working week'))
  assert.ok(!find(env, 'Draft'))
  assert.ok(find(env, 'No imported source for this week.'))
  assert.ok(!find(env, 'Source fidelity'))
  assert.ok(find(env, 'New activity'))
  assert.ok(find(env, 'Unsaved changes'))
  assert.equal(env.main.nodes().find(n => n['aria-label'] === 'Week' && n.children.length === 3).value, 'NEXT')
  env.fr.click()
  assert.ok(find(env, 'Semaine de travail'))
  assert.ok(!find(env, 'Brouillon'))
  assert.ok(find(env, 'Nouvelle semaine'))
})

const KEY = 'planner-preview-code'
const settle = () => wait(30)

test('V-52: the code is remembered only after a protected API accepts it', async t => {
  const env = await open(t)
  env.policy.unauthorised.add('/api/weeks')
  await submit(env, 'bad-code')
  assert.equal(env.store.has(KEY), false)
  env.policy.unauthorised.clear()
  await submit(env, 'good-code')
  assert.equal(env.store.get(KEY), 'good-code')
  assert.ok(titleOf(env).endsWith('Seasonal week SYN-A'))
})

test('V-52: a reload reuses the validated code without typing it', async t => {
  const env = await open(t, 'en', 'code-r')
  await settle()
  assert.ok(titleOf(env).endsWith('Seasonal week SYN-A'))
  assert.ok(!env.input.value, 'the form field is not used on reload')
  assert.equal(env.store.get(KEY), 'code-r')
})

test('V-52: a 401 on reload forgets the code and shows the form instead of a schedule', async t => {
  const env = await open(t, 'en', 'code-u', e => e.policy.unauthorised.add('/api/weeks'))
  await settle()
  assert.equal(env.store.has(KEY), false)
  assert.equal(titleOf(env), undefined)
  assert.match(env.message.textContent, /Unable to open schedule/)
})

test('V-52: a 401 during navigation forgets the code and returns to the form', async t => {
  const env = await open(t)
  await submit(env, 'code-n')
  env.policy.unauthorised.add('/api/weeks/SYN-B')
  find(env, 'Week SYN-B').click()
  await settle()
  assert.equal(env.store.has(KEY), false)
  assert.ok(env.main.children.includes(env.form))
  assert.match(env.message.textContent, /Session ended/)
})

test('V-52: a server error on reload keeps the remembered code for a later attempt', async t => {
  const env = await open(t, 'en', 'code-t', e => e.policy.fail.add('/api/weeks'))
  await settle()
  assert.equal(env.store.get(KEY), 'code-t')
  assert.match(env.message.textContent, /Unable to open schedule/)
})

test('V-52: a network failure on reload keeps the remembered code', async t => {
  const env = await open(t, 'en', 'code-w', e => e.policy.network.add('/api/weeks'))
  await settle()
  assert.equal(env.store.get(KEY), 'code-w')
  assert.equal(titleOf(env), undefined)
})

test('V-52: without sessionStorage the code stays in memory and the page still works', async t => {
  const env = await open(t)
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw new Error('storage denied') } })
  await submit(env, 'code-m')
  assert.ok(titleOf(env).endsWith('Seasonal week SYN-A'))
  find(env, 'Week SYN-B').click()
  await settle()
  assert.ok(titleOf(env).endsWith('Seasonal week SYN-B'))
})

test('V-53: the sign-out button is hidden without a session and visible in every view with one', async t => {
  const env = await open(t)
  assert.equal(env.logout.hidden, true)
  await submit(env, 'code-o')
  assert.equal(env.logout.hidden, false)
  assert.equal(env.logout.textContent, 'Sign out')
  find(env, 'Week SYN-B').click()
  await settle()
  assert.equal(env.logout.hidden, false)
})

test('V-53: local sign-out forgets the code, shows the form and calls no endpoint', async t => {
  const calls = []
  globalThis.location = { assign: url => calls.push(url) }
  t.after(() => { delete globalThis.location })
  const env = await open(t)
  await submit(env, 'code-l')
  env.logout.click()
  assert.equal(env.store.has(KEY), false)
  assert.equal(env.logout.hidden, true)
  assert.ok(env.main.children.includes(env.form))
  assert.equal(env.message.textContent, 'Signed out.')
  assert.deepEqual(calls, [])
  await submit(env, 'code-l2')
  assert.ok(titleOf(env).endsWith('Seasonal week SYN-A'))
})

test('V-53: unsaved changes ask first; cancelling keeps the session, confirming ends it without saving', async t => {
  globalThis.window = new Node()
  t.after(() => { delete globalThis.window })
  const asked = []
  let answer = false
  globalThis.confirm = message => { asked.push(message); return answer }
  t.after(() => { delete globalThis.confirm })
  const env = await open(t)
  const base = globalThis.fetch
  const sent = []
  globalThis.fetch = async (url, options) => {
    sent.push(url)
    if (url === '/api/weeks') return Response.json({ ...toIndex(model), editable: true, templates: [] })
    if (url === '/api/weeks/SYN-A') return Response.json({ ...responses[url], dirty: true })
    return base(url, options)
  }
  await submit(env, 'code-d')
  answer = false
  env.logout.click()
  assert.equal(asked.length, 1)
  assert.equal(env.store.get(KEY), 'code-d')
  assert.equal(env.logout.hidden, false)
  answer = true
  env.logout.click()
  assert.equal(env.store.has(KEY), false)
  assert.equal(env.logout.hidden, true)
  assert.ok(!sent.some(url => url === '/api/save' || url === '/api/edit'), 'sign-out must not send changes')
})

test('V-53: a configured same-origin sign-out path is the only navigation after sign-out', async t => {
  const calls = []
  globalThis.location = { assign: url => calls.push(url) }
  t.after(() => { delete globalThis.location })
  const env = await open(t, 'en', null, e => e.meta.setAttribute('content', '/outpost.goauthentik.io/sign_out'))
  await submit(env, 'code-g')
  env.logout.click()
  assert.deepEqual(calls, ['/outpost.goauthentik.io/sign_out'])
  assert.equal(env.store.has(KEY), false)
})

test('PDF menu: the pagination label follows the view, both options persist and reach the print', async t => {
  const env = await open(t, 'fr')
  await submit(env, 'demo')
  const head = new Node(), host = new Node()
  Node.prototype.remove = function remove() { head.children = head.children.filter(child => child !== this) }
  t.after(() => { delete Node.prototype.remove; delete globalThis.print })
  document.head = head
  const links = { 'print-landscape': { media: 'print' }, 'print-portrait': { media: 'not all' } }
  const orientationNow = () => (links['print-portrait'].media === 'print' ? 'portrait' : 'landscape')
  document.getElementById = id => (id === 'print-sheet' ? host : links[id] ?? head.children.find(node => node.id === id) ?? null)
  let printed = 0
  globalThis.print = () => { printed++ }
  const view = name => { find(env, name).click() }
  const selects = () => env.main.nodes().filter(node => typeof node.change === 'function')
  const labels = () => env.main.nodes().map(node => node.textContent).filter(text => /par page$/.test(text ?? ''))

  view('Groupes')
  assert.deepEqual(labels(), ['Un groupe par page'])
  view('Formateurs')
  assert.deepEqual(labels(), ['Un formateur par page'])
  view('Ressources')
  assert.deepEqual(labels(), ['Une ressource par page'])
  assert.ok(find(env, 'Paysage') && find(env, 'Portrait') && find(env, 'Compacte') && find(env, 'Orientation') && find(env, 'Pagination'))

  // Independent options, kept when the view changes.
  const [orientation, pagination] = selects()
  orientation.value = 'portrait'; orientation.change()
  view('Groupes')
  assert.deepEqual(selects().map(select => select.value), ['portrait', 'compact'])
  const run = name => { find(env, name).click() }
  const open_ = () => find(env, 'PDF').click()

  open_(); run('Vue et filtres actuels')
  assert.equal(printed, 1)
  assert.equal(orientationNow(), 'portrait')
  assert.equal(host.children.length, 1, 'compact: one sheet for the whole view')

  selects()[1].value = 'individual'; selects()[1].change()
  assert.deepEqual(selects().map(select => select.value), ['portrait', 'individual'])
  open_(); run('Vue et filtres actuels')
  assert.equal(printed, 2)
  assert.ok(host.children.length > 1, 'individualised: one sheet per group')
  assert.ok(host.children.slice(1).every(sheet => sheet.className.includes('ps-break')))

  selects()[0].value = 'landscape'; selects()[0].change()
  open_(); run('Vue et filtres actuels')
  assert.equal(orientationNow(), 'landscape', 'landscape restores the stylesheet size')
  assert.ok(host.children.length > 1, 'pagination did not change with the orientation')
})
