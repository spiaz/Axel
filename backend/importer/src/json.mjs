// Strict JSON (RFC 8259) for private input, and the canonical form.
//
// JSON.parse keeps the last of two equal keys, rounds numbers and quotes the
// input in its error messages. This parser refuses duplicate decoded keys,
// numbers that are not plain safe integers, U+0000 and lone surrogates, bounds
// every dimension, and reports codes with structural paths only.
import { createHash } from 'node:crypto'
import { LIMITS } from './constants.mjs'
import { refuse } from './errors.mjs'

const ESCAPES = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }

export function decodeUtf8(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) refuse('byte-order-mark')
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return refuse('invalid-utf8')
  }
}

// `known` holds the key names that may appear in a path; others show as <key>.
export function parseStrict(text, known = new Set(), limits = LIMITS) {
  let at = 0
  let values = 0
  const segments = []
  const path = () => segments.map((part, index) =>
    typeof part === 'number' ? `[${part}]` : (index ? '.' : '') + part).join('')
  const fail = code => refuse(code, path())

  function space() {
    for (;;) {
      const c = text.charCodeAt(at)
      if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09) at++
      else return
    }
  }

  function string() {
    at++ // opening quote
    let out = ''
    let from = at
    for (;;) {
      if (at >= text.length) fail('malformed-json')
      const c = text.charCodeAt(at)
      if (c === 0x22) break
      if (c < 0x20) fail('malformed-json')
      if (c !== 0x5c) { at++; continue }
      out += text.slice(from, at)
      const kind = text[at + 1]
      if (kind === 'u') {
        const hex = text.slice(at + 2, at + 6)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('malformed-json')
        out += String.fromCharCode(parseInt(hex, 16))
        at += 6
      } else if (kind !== undefined && Object.hasOwn(ESCAPES, kind)) {
        out += ESCAPES[kind]
        at += 2
      } else fail('malformed-json')
      from = at
    }
    out += text.slice(from, at)
    at++
    if (out.length > limits.stringUnits) fail('string-too-long')
    if (out.includes('\0') || !out.isWellFormed()) fail('unstorable-text')
    return out
  }

  function number() {
    const from = at
    while (at < text.length && '+-.0123456789eE'.includes(text[at])) at++
    const lexeme = text.slice(from, at)
    if (!/^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/.test(lexeme)) fail('malformed-json')
    const value = Number(lexeme)
    if (!/^-?[0-9]+$/.test(lexeme) || !Number.isSafeInteger(value) || Object.is(value, -0)) fail('number-not-safe-integer')
    return value
  }

  function literal(word, value) {
    if (!text.startsWith(word, at)) fail('malformed-json')
    at += word.length
    return value
  }

  function value(depth) {
    if (++values > limits.values) fail('too-many-values')
    space()
    const c = text[at]
    if (c === '{' || c === '[') {
      if (depth >= limits.depth) fail('nesting-too-deep')
      return c === '{' ? object(depth + 1) : array(depth + 1)
    }
    if (c === '"') return string()
    if (c === 't') return literal('true', true)
    if (c === 'f') return literal('false', false)
    if (c === 'n') return literal('null', null)
    if (c === '-' || (c >= '0' && c <= '9')) return number()
    return fail('malformed-json')
  }

  function array(depth) {
    const out = []
    at++
    space()
    if (text[at] === ']') { at++; return out }
    for (;;) {
      if (out.length >= limits.arrayItems) fail('array-too-long')
      segments.push(out.length)
      out.push(value(depth))
      segments.pop()
      space()
      const c = text[at++]
      if (c === ']') return out
      if (c !== ',') fail('malformed-json')
    }
  }

  function object(depth) {
    const out = Object.create(null)
    let keys = 0
    at++
    space()
    if (text[at] === '}') { at++; return out }
    for (;;) {
      space()
      if (text[at] !== '"') fail('malformed-json')
      const key = string()
      if (key in out) fail('duplicate-key')
      if (++keys > limits.objectKeys) fail('too-many-keys')
      space()
      if (text[at++] !== ':') fail('malformed-json')
      segments.push(known.has(key) ? key : '<key>')
      out[key] = value(depth)
      segments.pop()
      space()
      const c = text[at++]
      if (c === '}') return out
      if (c !== ',') fail('malformed-json')
    }
  }

  const root = value(0)
  space()
  if (at !== text.length) fail('malformed-json')
  return root
}

// axel-canonical-1: keys sorted by UTF-16 code unit, arrays in order, no spaces.
// Undefined members are omitted, as JSON.stringify does.
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(entry => canonical(entry ?? null)).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).filter(key => value[key] !== undefined).sort()
      .map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) throw new Error('not canonical')
  const text = JSON.stringify(value)
  if (text === undefined) throw new Error('not canonical')
  return text
}

export const sha256 = data => createHash('sha256').update(data).digest('hex')
export const canonicalSha256 = value => sha256(Buffer.from(canonical(value), 'utf8'))

const isObject = value => value !== null && typeof value === 'object'

// Structural paths of the differences between two values. Values are not shown.
// Use it only where all key names come from this code or from the allowlist.
export function differences(a, b, path = '', out = []) {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${path}.length`)
    for (let i = 0; i < Math.min(a.length, b.length); i++) differences(a[i], b[i], `${path}[${i}]`, out)
  } else if (isObject(a) && isObject(b) && Array.isArray(a) === Array.isArray(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      differences(a[key], b[key], path ? `${path}.${key}` : key, out)
    }
  } else if (!Object.is(a, b)) out.push(path)
  return out
}
