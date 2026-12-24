import test from 'node:test'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { createSession, buildPayloads, launchOptions, runtimeOptions } from '../server.mjs'
import { fixture } from '../synthetic.mjs'
import { SourceError } from '../contract.js'
import { writeFileSync, cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const FORBIDDEN = ['source_cell', 'alternate_yodli_column', 'scope_review', 'Unused', 'COA-9', 'GRP-9',
  'RES-X', 'SKA-9', 'Synthetic Skater', 'DIV-SYN', 'PKG-SYN', 'SLOT-SYN']

test('loopback session: assets open; data needs the code; per-week payloads are minimal and exact', async t => {
  const { server, secret, listen } = createSession()
  listen(0)
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const { address, port } = server.address()
  assert.equal(address, '127.0.0.1')
  const auth = { Authorization: 'Bearer ' + secret }
  function call(path, headers = auth, method = 'GET') {
    return new Promise((resolve, reject) => {
      request({ host: address, port, path, method, headers }, async response => {
        let body = ''
        for await (const chunk of response) body += chunk
        assert.equal(response.headers['cache-control'], 'no-store')
        assert.match(response.headers['content-security-policy'], /default-src 'none'/)
        assert.equal(response.headers['access-control-allow-origin'], undefined)
        assert.ok(!body.includes(secret))
        resolve({ status: response.statusCode, body })
      }).on('error', reject).end()
    })
  }
  for (const path of ['/', '/loader.js', '/adapter.js', '/app.js', '/styles.css', '/view.js', '/contract.js', '/i18n.js', '/consultation.js', '/print.js']) {
    assert.equal((await call(path, {})).status, 200, path)
  }
  assert.match((await call('/', {})).body, /Synthetic data · Read only/)
  const built = buildPayloads()
  const resources = await call('/api/resources')
  assert.equal(resources.status, 200)
  assert.deepEqual(JSON.parse(resources.body), fixture.reference.resources.map(({ id, name }) => ({ id, name })))
  const index = await call('/api/weeks')
  assert.equal(index.status, 200)
  assert.deepEqual(JSON.parse(index.body), JSON.parse(built.index))
  for (const code of ['SYN-A', 'SYN-B']) {
    const week = await call('/api/weeks/' + code)
    assert.equal(week.status, 200)
    assert.deepEqual(JSON.parse(week.body), JSON.parse(built.weeks.get(code)))
    for (const word of FORBIDDEN) assert.ok(!week.body.includes(word), code + ' leaked ' + word)
  }
  const a = await call('/api/weeks/SYN-A')
  assert.ok(!a.body.includes('W2-1'), 'week A must not contain a block of week B')
  const b = await call('/api/weeks/SYN-B')
  assert.ok(!b.body.includes('W1-1'), 'week B must not contain a block of week A')
  for (const path of ['/api/resources', '/api/weeks', '/api/weeks/SYN-A']) {
    assert.equal((await call(path, {})).status, 401, path)
  }
  for (const path of ['/api/resources/extra', '/api/weeks/SYN-Z', '/api/weeks/', '/api/weeks/SYN-A?x=1', '/api/weeks/%53YN-A',
    '/api/weeks/SYN-A/../SYN-B', '/api/weeks/__proto__', '/api/weeks/constructor']) {
    assert.equal((await call(path)).status, 404, path)
  }
  for (const path of ['/.git/config', '/../planner.html', '/%2e%2e/', '/synthetic.mjs', '/server.mjs', '/demo', '/tests/']) {
    assert.deepEqual(await call(path), { status: 404, body: 'Request refused' }, path)
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'HEAD']) {
    assert.equal((await call('/api/weeks/SYN-A', auth, method)).status, 405, method)
  }
  for (const headers of [{ Host: 'elsewhere.invalid' }, { Host: 'localhost' }, { Origin: 'https://elsewhere.invalid' },
    { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await call('/api/weeks/SYN-A', { ...auth, ...headers })).status, 403, JSON.stringify(headers))
  }
  for (const headers of [{}, { Authorization: 'Bearer ' + createSession().secret }, { Authorization: 'Basic x' }]) {
    assert.equal((await call('/api/weeks', headers)).status, 401)
  }
})

test('a structurally invalid source prevents the session from being created', () => {
  const broken = structuredClone(fixture)
  broken.schedules[0].blocks[0].day = 9
  assert.throws(() => createSession({ source: broken }), SourceError)
})

test('a symbolic link among the served assets prevents startup', async () => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'preview-link-'))
  try {
    cpSync(new URL('../', import.meta.url), dir, { recursive: true })
    rmSync(join(dir, 'styles.css'))
    symlinkSync(join(dir, 'index.html'), join(dir, 'styles.css'))
    await assert.rejects(import(pathToFileURL(join(dir, 'server.mjs')).href + '?linked=1'), /non-regular file/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('external JSON uses a separate port and private banner even with synthetic content', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-input-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'input.json')
  writeFileSync(path, JSON.stringify(fixture), { mode: 0o600 })
  assert.equal(launchOptions([]).source, fixture)
  assert.equal(launchOptions([]).port, 18765)
  assert.equal(launchOptions(['19000']).port, 19000)
  const options = launchOptions(['--file', path])
  assert.equal(options.port, 18766)
  assert.deepEqual(options.source, fixture)
  assert.throws(() => launchOptions(['--file', path, '18765']))
  const { server, listen } = createSession(options)
  listen(0)
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port
  assert.match(await (await fetch(url)).text(), /Private data · Read only/)
  assert.equal((await fetch(url + '/api/weeks')).status, 401)
  assert.equal((await fetch(url + '/input.json')).status, 404)
})

test('external input fails closed without leaking file contents or paths', t => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-input-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'invalid.json')
  const link = join(dir, 'link.json')
  writeFileSync(path, 'invalid-synthetic-input', { mode: 0o600 })
  symlinkSync(path, link)
  for (const file of [path, link, dir, join(dir, 'missing')])
    assert.throws(() => launchOptions(['--file', file]), {
      message: 'Cannot read private JSON file. Check format and permissions.'
    })
  assert.throws(() => launchOptions(['--file']))
})

test('runtime defaults stay local and unattended startup fails closed', t => {
  const options = runtimeOptions([], {}, true)
  assert.equal(options.bind, '127.0.0.1')
  assert.equal(options.source, fixture)
  assert.equal(options.demo, false)
  assert.equal(runtimeOptions([], { PLANNER_DEMO: '1' }, true).demo, true)
  assert.throws(() => runtimeOptions([], {}, false))
  const dir = mkdtempSync(join(tmpdir(), 'demo-config-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'code')
  const env = { PLANNER_SECRET_FILE: file, PLANNER_ORIGIN: 'https://preview.example.org' }
  writeFileSync(file, 'invalid', { mode: 0o600 })
  assert.throws(() => runtimeOptions([], env, false))
  writeFileSync(file, createSession().secret)
  const link = join(dir, 'link')
  symlinkSync(file, link)
  for (const invalid of [{ PLANNER_SECRET_FILE: link }, { PLANNER_PORT: '0' }, { PLANNER_PORT: '65536' },
    { PLANNER_ORIGIN: 'http://preview.example.org' }, { PLANNER_ORIGIN: 'https://preview.example.org/path' },
    { PLANNER_BIND: '0.0.0.0' }, { PLANNER_BIND: '::' }, { PLANNER_BIND: '192.0.2.1' },
    { PLANNER_BIND: '10.0.0.2' }, { PLANNER_DEMO: 'maybe' }])
    assert.throws(() => runtimeOptions([], { ...env, ...invalid }, false))
  assert.equal(runtimeOptions([], { ...env, PLANNER_BIND: '10.0.0.2', PLANNER_PROXY_IP: '10.0.0.3' }, false).proxy,
    '10.0.0.3')
})

test('HTTPS demo checks actual peer, Host, Origin and credentials for reads and writes', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-proxy-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'code')
  const ref = join(dir, 'source.json')
  const code = createSession().secret
  writeFileSync(file, code + '\n', { mode: 0o600 })
  writeFileSync(ref, JSON.stringify(fixture), { mode: 0o600 })
  const host = 'preview.example.org'
  const origin = 'https://' + host
  const options = runtimeOptions(['--edit', ref], { PLANNER_ORIGIN: origin, PLANNER_PORT: '19010',
    PLANNER_SECRET_FILE: file, PLANNER_REVIEW_WEEK: 'SYN-B' }, false)
  assert.equal(options.port, 19010)
  const auth = { Authorization: 'Bearer ' + code }
  async function start(config) {
    const { server, listen } = createSession(config)
    listen(0)
    await once(server, 'listening')
    t.after(() => new Promise(resolve => server.close(resolve)))
    return (path, headers = {}, body) => new Promise((resolve, reject) => {
      request({ host: '127.0.0.1', port: server.address().port, path,
        method: body ? 'POST' : 'GET', headers: { Host: host, 'Content-Type': 'application/json', ...headers } },
      async response => {
        let text = ''
        for await (const chunk of response) text += chunk
        assert.ok(!text.includes(code))
        resolve({ status: response.statusCode, text })
      }).on('error', reject).end(JSON.stringify(body))
    })
  }
  const call = await start(options)
  const home = (await call('/')).text
  assert.doesNotMatch(home, /Démonstrateur|non officiel|Aperçu|id="demo"/)
  const fake = { 'X-Forwarded-Host': host, 'X-Forwarded-Proto': 'https', 'X-Forwarded-User': 'example' }
  for (const path of ['/api/resources', '/api/weeks', '/api/weeks/SYN-A']) {
    assert.equal((await call(path, fake)).status, 401)
    assert.equal((await call(path, auth)).status, 200)
    assert.equal((await call(path, { ...auth, ...fake, Host: 'other.example.org' })).status, 403)
    assert.equal((await call(path, { ...auth, Origin: 'null' })).status, 403)
  }
  assert.equal(JSON.parse((await call('/api/weeks/SYN-B', auth)).text).week.reviewPending, true)
  const week = JSON.parse((await call('/api/weeks/SYN-A', auth)).text)
  assert.equal(week.week.reviewPending, undefined)
  for (const [path, body] of [['/api/edit', { action: 'cancel', id: week.activities[0].id }], ['/api/save', { action: 'save' }]]) {
    body.currentWeek = 'SYN-A'
    assert.equal((await call(path, { Origin: origin, ...fake }, body)).status, 401)
    assert.equal((await call(path, auth, body)).status, 403)
    assert.equal((await call(path, { ...auth, Origin: 'https://other.example.org' }, body)).status, 403)
    assert.equal((await call(path, { ...auth, Origin: origin, 'Sec-Fetch-Site': 'cross-site' }, body)).status, 403)
    assert.equal((await call(path, { ...auth, Origin: origin }, body)).status, 200)
  }
  const restricted = await start({ ...options, proxy: '10.0.0.3' })
  assert.equal((await restricted('/api/weeks', { ...auth, 'X-Forwarded-For': '10.0.0.3' })).status, 403)
})

test('unattended synthetic CLI starts with a private credential file and logs nothing', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'demo-cli-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'code')
  const { server, listen, secret } = createSession()
  writeFileSync(file, secret, { mode: 0o600 })
  listen(0)
  await once(server, 'listening')
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    cwd: dir, env: { PLANNER_SECRET_FILE: file, PLANNER_PORT: String(port), PLANNER_DEMO: '1' }
  })
  let bytes = 0
  for (const pipe of [child.stdout, child.stderr]) pipe.on('data', chunk => { bytes += chunk.length })
  const closed = once(child, 'close')
  try {
    const url = 'http://127.0.0.1:' + port
    let page
    for (let attempt = 0; attempt < 80 && child.exitCode === null; attempt++) {
      try { page = await fetch(url); break } catch { await wait(25) }
    }
    assert.ok(page?.ok)
    assert.match(await page.text(), /Synthetic data · Read only/)
    const res = await fetch(url + '/api/weeks', { headers: { Authorization: 'Bearer ' + secret } })
    assert.deepEqual(await res.json(), JSON.parse(buildPayloads().index))
  } finally {
    child.kill()
    await closed
  }
  assert.equal(bytes, 0)
})

test('V-56: only top-level navigation to the home page may be cross-site or same-site', async t => {
  const local = createSession()
  local.listen(0)
  await once(local.server, 'listening')
  t.after(() => new Promise(resolve => local.server.close(resolve)))
  const port = local.server.address().port
  const auth = { Authorization: 'Bearer ' + local.secret }
  const nav = { 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' }
  const call = (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, method, headers }, res => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    }).on('error', reject).end()
  })
  // Allowed: the page itself, with exact navigation metadata.
  for (const site of ['cross-site', 'same-site'])
    assert.equal(await call('/', { ...nav, 'Sec-Fetch-Site': site }), 200, 'navigation ' + site)
  // Unchanged: same-origin, none and no metadata.
  assert.equal(await call('/', { ...nav, 'Sec-Fetch-Site': 'same-origin' }), 200)
  assert.equal(await call('/', { ...nav, 'Sec-Fetch-Site': 'none' }), 200)
  assert.equal(await call('/'), 200)
  // Refused: cross-site or same-site without the exact navigation headers.
  for (const headers of [
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Mode': 'navigate' },
    { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'document' },
    { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'iframe' },
    { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'empty' },
    { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate' }
  ]) assert.equal(await call('/', headers), 403, JSON.stringify(headers))
  // Refused: other paths, with valid navigation metadata and a valid secret.
  for (const path of ['/?x=1', '/styles.css', '/app.js', '/api/weeks', '/api/weeks/SYN-A', '/api/resources', '/index.html']) {
    assert.equal(await call(path, { ...auth, ...nav, 'Sec-Fetch-Site': 'cross-site' }), 403, path)
    assert.equal(await call(path, { ...auth, ...nav, 'Sec-Fetch-Site': 'same-site' }), 403, path)
  }
  // Refused: API requests from another site, even with a valid secret.
  assert.equal(await call('/api/weeks', { ...auth, 'Sec-Fetch-Site': 'cross-site' }), 403)
  // Refused: write methods are never a navigation.
  assert.equal(await call('/', { ...nav, 'Sec-Fetch-Site': 'cross-site' }, 'POST'), 403)
  // Refused: wrong Host, Origin or proxy peer, even for a valid navigation.
  assert.equal(await call('/', { ...nav, 'Sec-Fetch-Site': 'cross-site', Host: 'elsewhere.invalid' }), 403)
  assert.equal(await call('/', { ...nav, 'Sec-Fetch-Site': 'cross-site', Origin: 'https://elsewhere.invalid' }), 403)
  const proxied = createSession({ proxy: '10.0.0.3' })
  proxied.listen(0)
  await once(proxied.server, 'listening')
  t.after(() => new Promise(resolve => proxied.server.close(resolve)))
  assert.equal(await new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port: proxied.server.address().port, path: '/',
      headers: { ...nav, 'Sec-Fetch-Site': 'cross-site' } }, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode))
    }).on('error', reject).end()
  }), 403)
})

test('V-56: the cross-site navigation exception keeps HTTPS host, origin and proxy checks', async t => {
  const code = createSession().secret
  const origin = 'https://preview.example.org'
  const session = createSession({ origin, credential: code, proxy: '127.0.0.1', bind: '127.0.0.1' })
  session.listen(0)
  await once(session.server, 'listening')
  t.after(() => new Promise(resolve => session.server.close(resolve)))
  const port = session.server.address().port
  const nav = { 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Site': 'cross-site' }
  const call = (headers, path = '/') => new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, headers }, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode))
    }).on('error', reject).end()
  })
  // The loopback peer is the configured proxy here; the public host is the external origin.
  assert.equal(await call({ ...nav, Host: 'preview.example.org' }), 200)
  assert.equal(await call({ ...nav, Host: '127.0.0.1:' + port }), 403)
  assert.equal(await call({ ...nav, Host: 'preview.example.org', Origin: 'https://elsewhere.invalid' }), 403)
  assert.equal(await call({ ...nav, Host: 'preview.example.org', Authorization: 'Bearer ' + code }, '/api/weeks'), 403)
})

test('V-53: the sign-out path is an optional same-origin path, rendered as a plain value only', async t => {
  assert.equal(runtimeOptions([], {}, true).signOut, undefined)
  assert.equal(runtimeOptions([], { PLANNER_SIGN_OUT_PATH: '/outpost.goauthentik.io/sign_out' }, true).signOut,
    '/outpost.goauthentik.io/sign_out')
  for (const value of ['//evil.example/x', 'https://evil.example/x', 'relative', '/a"><script>', '/a b', '', '/' + 'x'.repeat(201)])
    assert.throws(() => runtimeOptions([], { PLANNER_SIGN_OUT_PATH: value }, true), undefined, JSON.stringify(value))
  async function page(signOut) {
    const { server, listen } = createSession(signOut === undefined ? {} : { signOut })
    listen(0)
    await once(server, 'listening')
    t.after(() => new Promise(resolve => server.close(resolve)))
    return (await fetch('http://127.0.0.1:' + server.address().port + '/')).text()
  }
  assert.ok((await page('/outpost.goauthentik.io/sign_out')).includes('<meta name="planner-sign-out" content="/outpost.goauthentik.io/sign_out">'))
  assert.ok((await page()).includes('<meta name="planner-sign-out" content="">'))
  // Direct callers are filtered too: markup characters never reach the attribute.
  const filtered = await page('/a"><script>')
  assert.ok(filtered.includes('<meta name="planner-sign-out" content="/ascript">'))
})
