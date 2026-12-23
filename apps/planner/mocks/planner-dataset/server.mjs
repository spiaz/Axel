import { isIPv4 } from 'node:net'
import { isAbsolute } from 'node:path'
import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { normalizeSource, toIndex, toWeekPayload, SourceError } from './contract.js'
import { openWorking } from './working.mjs'
import { fixture } from './synthetic.mjs'

const files = ['index.html', 'styles.css', 'print-landscape.css', 'print-portrait.css', 'app.js', 'adapter.js', 'loader.js', 'view.js', 'contract.js', 'i18n.js', 'consultation.js', 'editor.js', 'gestures.js', 'print.js', 'print-menu.js', 'notice.js', 'tooltip.js', 'insights.js']
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }

// Fails closed: a symbolic link or a non-regular file prevents startup.
function loadAssets() {
  return new Map(files.map(file => {
    const url = new URL(file, import.meta.url)
    if (!lstatSync(url).isFile()) throw new Error('Refusing to serve a non-regular file')
    return [file === 'index.html' ? '/' : '/' + file, {
      body: readFileSync(url),
      type: types['.' + file.split('.').pop()]
    }]
  }))
}

const assets = loadAssets()

// External files use a separate loopback port. Proxy configuration is external.
export function launchOptions(args) {
  if (args[0] === '--edit') {
    if (args.length !== 2 || !args[1]) throw new Error('Expected a reference file')
    const working = openWorking(args[1])
    return { source: working.source, working, port: 18766 }
  }
  if (args[0] === '--file') {
    if (args.length !== 2 || !args[1]) throw new Error('Expected one local file')
    try {
      const stat = lstatSync(args[1])
      if (!stat.isFile() || (stat.mode & 0o077)) throw new Error()
      const source = JSON.parse(readFileSync(args[1], 'utf8'))
      if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error()
      return { source, port: 18766 }
    } catch {
      throw new Error('Cannot read private JSON file. Check format and permissions.')
    }
  }
  const port = Number(args[0] ?? 18765)
  if (args.length > 1 || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Invalid port')
  return { source: fixture, port }
}

// Validates the source before anything is served; throws SourceError otherwise.
// Every payload is built once here, so a failed validation serves nothing.
export function buildPayloads(source = fixture) {
  const model = normalizeSource(source)
  const weeks = new Map(model.weeks.map(week => [week.code, JSON.stringify(toWeekPayload(model, week.code))]))
  return { index: JSON.stringify(toIndex(model)), weeks, resources: JSON.stringify([...model.references.resources.values()]) }
}

// Direct socket addresses only. Forwarded headers are never trust signals.
function internal(address) {
  return isIPv4(address) && /^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)/.test(address)
}

export function runtimeOptions(args, env, interactive) {
  const { PLANNER_BIND: bind = '127.0.0.1', PLANNER_PROXY_IP: proxy,
    PLANNER_ORIGIN: origin, PLANNER_SECRET_FILE: file, PLANNER_PORT: port,
    PLANNER_DEMO: demo = '0', PLANNER_REVIEW_WEEK: reviewWeek, PLANNER_SIGN_OUT_PATH: signOut } = env
  const invalid = () => { throw new Error('Invalid runtime configuration') }
  if (!['0', '1'].includes(demo)) invalid()
  // Optional same-origin path, for example an identity provider's application sign-out.
  if (signOut !== undefined && !/^\/(?!\/)[A-Za-z0-9._~/-]{1,200}$/.test(signOut)) invalid()
  if (origin !== undefined) {
    const url = new URL(origin)
    if (url.protocol !== 'https:' || url.origin !== origin || !file) invalid()
  }
  if (bind !== '127.0.0.1' && !(origin && internal(bind) && internal(proxy))) invalid()
  if (proxy !== undefined && bind === '127.0.0.1') invalid()
  if (port !== undefined && (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535 ||
    (args.length && !args[0].startsWith('--')))) invalid()
  let credential
  if (file !== undefined) {
    if (!isAbsolute(file)) invalid()
    const stat = lstatSync(file)
    if (!stat.isFile() || (stat.mode & 0o777) !== 0o600 || stat.size > 66) invalid()
    credential = readFileSync(file, 'utf8').trim()
    if (!/^[a-f0-9]{64}$/.test(credential)) invalid()
  } else if (!interactive) invalid()
  const options = launchOptions(args)
  return { ...options, bind, proxy, origin, credential, reviewWeek, signOut, demo: !!origin || demo === '1',
    port: port === undefined ? options.port : Number(port) }
}

export function createSession({ source = fixture, working, bind = '127.0.0.1', proxy,
  origin: external, credential, demo, reviewWeek, signOut } = {}) {
  const payloads = buildPayloads(source)
  const page = assets.get('/').body.toString().replace('{{source}} · Read only',
    working ? 'Working schedule · Edit' : source === fixture ? 'Synthetic data · Read only' : 'Private data · Read only')
    .replace('{{banner}}', demo ? '<div id="demo" class="demo">Démonstrateur — Planning non officiel.</div>' : '')
    // Allow-list again at render time: the value can only ever be a plain path.
    .replace('{{signOut}}', (signOut ?? '').replace(/[^A-Za-z0-9._~/-]/g, ''))
  const weekly = (code, refresh = false) => {
    const raw = payloads.weeks.get(code)
    if (!working && code !== reviewWeek) return raw
    const bundle = working ? working.week(code) : JSON.parse(raw)
    if (refresh) bundle.index = working.index()
    if (code === reviewWeek && !bundle.week.status) bundle.week.reviewPending = true
    return JSON.stringify(bundle)
  }
  const secret = credential ?? randomBytes(32).toString('hex')
  const expected = Buffer.from('Bearer ' + secret)
  const server = createServer(async (req, res) => {
    const host = external ? new URL(external).host : '127.0.0.1:' + server.address().port
    const send = (status, content = 'Request refused', type = 'text/plain') => {
      res.writeHead(status, {
        'Content-Type': type + '; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
      })
      res.end(content)
    }
    const { origin, 'sec-fetch-site': site, 'sec-fetch-mode': mode, 'sec-fetch-dest': dest } = req.headers
    // Only a top-level document navigation to the home page may arrive cross-site or same-site
    // (for example, the return from the identity provider). Every other request keeps the strict rule.
    const navigation = req.method === 'GET' && req.url === '/' && mode === 'navigate' && dest === 'document' &&
      (site === 'cross-site' || site === 'same-site')
    if ((proxy && req.socket.remoteAddress !== proxy) || req.headers.host !== host ||
        (origin !== undefined && origin !== (external ?? 'http://' + host)) ||
        (external && req.method === 'POST' && !origin) ||
        (site && !['none', 'same-origin'].includes(site) && !navigation)) return send(403)
    const write = working && req.method === 'POST' && ['/api/edit', '/api/save'].includes(req.url)
    if (req.method !== 'GET' && !write) return send(405)
    if (req.url.startsWith('/api/')) {
      const token = Buffer.from(req.headers.authorization ?? '')
      if (token.length !== expected.length || !timingSafeEqual(token, expected)) return send(401)
      if (write) {
        if (req.headers['content-type'] !== 'application/json') return send(415)
        let body = ''
        try {
          req.setEncoding('utf8')
          for await (const chunk of req) {
            body += chunk
            if (body.length > 65536) return send(413)
          }
          const command = JSON.parse(body)
          const keys = req.url === '/api/save' ? ['action', 'currentWeek'] : ['action', 'currentWeek', 'id', 'fields']
          if (Object.keys(command).some(k => !keys.includes(k)) || !working.hasWeek(command.currentWeek)) return send(400)
          if (req.url === '/api/save' && command.action !== 'save') return send(400)
          let code = command.currentWeek
          if (req.url === '/api/edit') {
            const result = working.apply(command)
            if (command.action === 'createWeek') code = result
          } else {
            try { working.save() } catch { return send(500) }
          }
          return send(200, weekly(code, ['createWeek', 'createTemplate', 'deleteTemplate'].includes(command.action)), 'application/json')
        } catch { return send(400) }
      }
      if (req.url === '/api/resources') return send(200, payloads.resources, 'application/json')
      if (req.url === '/api/weeks') return send(200, working ? JSON.stringify(working.index()) : payloads.index, 'application/json')
      // Exact lookup in a Map of known codes: any other text, query or escape is a 404.
      if (!req.url.startsWith('/api/weeks/')) return send(404)
      const code = req.url.slice('/api/weeks/'.length)
      if (!(working ? working.hasWeek(code) : payloads.weeks.has(code))) return send(404)
      const result = weekly(code)
      return send(200, result, 'application/json')
    }
    const asset = assets.get(req.url)
    if (!asset) return send(404)
    send(200, req.url === '/' ? page : asset.body, asset.type)
  })
  return { secret, server, listen: port => server.listen(port, bind) }
}

if (import.meta.main) {
  let session, port, managed
  try {
    const options = runtimeOptions(process.argv.slice(2), process.env, process.stdout.isTTY)
    managed = !!options.credential
    port = options.port
    session = createSession(options)
  } catch (error) {
    if (!process.env.PLANNER_SECRET_FILE && error instanceof SourceError) {
      // Codes and paths only: never the source values.
      console.error(`Source rejected with ${error.errors.length} structural error(s):`)
      for (const { code, path } of error.errors.slice(0, 20)) console.error(`  ${code} at ${path}`)
      process.exit(1)
    }
    console.error('Cannot start preview. Check the port, --edit or --file argument, JSON and file permissions.')
    process.exit(1)
  }
  session.server.on('error', () => {
    console.error('Cannot start local server.')
    process.exitCode = 1
  })
  session.server.once('listening', () => {
    if (managed) return
    console.log('http://127.0.0.1:' + port + '/')
    console.log('Temporary access code:', session.secret)
    console.log('Do not paste this code or this terminal output into shared logs or chats.')
  })
  session.listen(port)
}
