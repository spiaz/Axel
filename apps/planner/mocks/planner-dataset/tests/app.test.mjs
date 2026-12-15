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
async function open(t, language = 'en') {
  const env = setup(t)
  await import('../app.js?case=' + ++cases)
  if (language === 'en') env.en.click()
  return env
}

function setup(t) {
  const form = new Node(), input = new Node(), message = new Node(), main = new Node()
  const dialog = new Node(), status = new Node()
  const en = new Node(), fr = new Node(), source = new Node()
  source.textContent = 'Synthetic data · Read only'
  const fields = { input, p: message, h1: new Node(), '#prompt': new Node(), button: new Node() }
  form.querySelector = selector => fields[selector]
  const byQuery = { '#demo': new Node(), form, main, dialog, '#status': status, '#fr': fr, '#en': en, '#source': source }
  globalThis.document = {
    documentElement: {},
    querySelector: selector => byQuery[selector] ?? null,
    createElement: () => new Node()
  }
  const originalFetch = globalThis.fetch
  t.after(() => { delete globalThis.document; globalThis.fetch = originalFetch })
  const policy = { delay: {}, fail: new Set() }
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer ' + input.lastCode)
    if (policy.delay[url]) await wait(policy.delay[url])
    if (policy.fail.has(url)) return new Response('refused', { status: 500 })
    if (!(url in responses)) return new Response('refused', { status: 404 })
    return Response.json(responses[url])
  }
  return { form, input, message, main, status, policy, en, fr, source, fields, dialog }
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

test('demo warning remains explicit before authentication in both languages', async t => {
  const env = await open(t, 'fr')
  const banner = document.querySelector('#demo')
  assert.equal(banner.textContent, 'Démonstrateur — Planning non officiel.')
  env.en.click()
  assert.equal(banner.textContent, 'Demonstrator — Unofficial schedule.')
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
  assert.ok(find(env, 'Draft'))
  assert.ok(find(env, 'No imported source for this week.'))
  assert.ok(!find(env, 'Source fidelity'))
  assert.ok(find(env, 'New activity'))
  assert.ok(find(env, 'Unsaved changes'))
  assert.equal(env.main.nodes().find(n => n['aria-label'] === 'Week' && n.children.length === 3).value, 'NEXT')
  env.fr.click()
  assert.ok(find(env, 'Brouillon'))
  assert.ok(find(env, 'Nouvelle semaine'))
})
