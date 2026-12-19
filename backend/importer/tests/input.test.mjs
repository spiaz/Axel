// Refused input: strict JSON, unknown keys, planner rules and content that the
// schema cannot store (cases X and C, RC-IMP-02).
import test from 'node:test'
import assert from 'node:assert/strict'
import { MARK, clean, defaultProfile, fixture, plannerDocument, richDocument } from './support.mjs'
import { failed, load, prepare } from './pipeline.mjs'

const M = await load()
const parse = (text, known = new Set(['a', 'b'])) => M.parseStrict(text, known)

// One refusal with this code, at this path. Nothing private may be in it.
function checked(refusal, code, path) {
  assert.equal(refusal?.name, 'Refusal', `${code}: not refused (${refusal?.message})`)
  assert.ok(!JSON.stringify(refusal.findings).includes(MARK) && !refusal.message.includes(MARK), `${code}: private text in the refusal`)
  assert.ok(refusal.findings.some(entry => entry.code === code && (path === undefined || entry.path === path)),
    `${code} ${path}: got ${JSON.stringify(refusal.findings.slice(0, 5))}`)
  return refusal
}
function refused(action, code, path) {
  let refusal
  try { action() } catch (error) { refusal = error }
  return checked(refusal, code, path)
}
async function refusedDocument(document, code, path) {
  let refusal
  try { await prepare(M, { document }) } catch (error) { refusal = error }
  return checked(refusal, code, path)
}

test('X-04 malformed JSON is refused without a quote', () => {
  const bad = ['', ' ', '{', '[1,', '[1,]', '{"a":1,}', '{a:1}', "{'a':1}", '[1] 2', 'nul', 'NaN', '[+1]', '[01]', '[.5]', '[1.]', '["\\x41"]', '["\\u12g4"]',
    '["tab\tinside"]', '["open', '{"a" 1}', '{"a":}', '[1 2]', '/* c */ 1', `{"a": ${MARK}}`, '\u00a0[]', '[-]', '[1e]']
  for (const text of bad) refused(() => parse(text), 'malformed-json')
})

test('X-04 X-05 byte order mark and invalid UTF-8', () => {
  refused(() => M.decodeUtf8(Buffer.from('\ufeff{}')), 'byte-order-mark')
  for (const bytes of [[0xff], [0xc0, 0x80], [0xed, 0xa0, 0x80], [0xf5, 0x80, 0x80, 0x80], [0xe2, 0x82]]) {
    refused(() => M.decodeUtf8(Buffer.from([0x22, ...bytes, 0x22])), 'invalid-utf8')
  }
  assert.equal(parse(M.decodeUtf8(Buffer.from('"\u{1f600}é"'))), '\u{1f600}é')
})

test('X-06 duplicate keys, also when one of them is escaped', () => {
  refused(() => parse('{"a":1,"a":1}'), 'duplicate-key', '')
  refused(() => parse('{"a":1,"\\u0061":2}'), 'duplicate-key', '')
  refused(() => parse('{"b":[{"a":{"\\u0062":1,"b":1}}]}'), 'duplicate-key', 'b[0].a')
  refused(() => parse('{"":1,"":2}'), 'duplicate-key')
  // Other characters are other keys: there is no normalisation.
  assert.equal(Object.keys(parse('{"\\u00e9":1,"e\\u0301":2}')).length, 2)
  const text = JSON.stringify(plannerDocument()).replace('"cancelled":false', '"cancelled":true,"c\\u0061ncelled":false')
  refused(() => M.readJson(Buffer.from(text), 'working'), 'duplicate-key', 'working:activities[0]')
})

test('X-19 RC-IMP-02 numbers are plain safe integers', () => {
  for (const text of ['1.0', '1e3', '0.1', '-0', '9007199254740992', '-9007199254740992', '1e400', '123456789012345678901234567890']) {
    refused(() => parse(`[${text}]`), 'number-not-safe-integer', '[0]')
  }
  assert.deepEqual([...parse('[0, -1, 9007199254740991, -9007199254740991]')], [0, -1, 9007199254740991, -9007199254740991])
})

test('X-19 RC-IMP-02 size, depth and collection limits', () => {
  const limits = M.LIMITS
  const nested = depth => '['.repeat(depth) + ']'.repeat(depth)
  parse(nested(limits.depth))
  refused(() => parse(nested(limits.depth + 1)), 'nesting-too-deep')
  refused(() => parse('['.repeat(1000000)), 'nesting-too-deep')
  parse(`[${Array(limits.arrayItems).fill(0)}]`)
  refused(() => parse(`[${Array(limits.arrayItems + 1).fill(0)}]`), 'array-too-long')
  const object = size => `{${Array.from({ length: size }, (_, i) => `"k${i}":0`)}}`
  parse(object(limits.objectKeys))
  refused(() => parse(object(limits.objectKeys + 1)), 'too-many-keys')
  parse(JSON.stringify('x'.repeat(limits.stringUnits)))
  refused(() => parse(JSON.stringify('x'.repeat(limits.stringUnits + 1))), 'string-too-long')
  refused(() => parse(`[${Array(60).fill(`[${Array(9000).fill(0)}]`)}]`), 'too-many-values')
})

test('X-19 RC-IMP-02 special key names cannot change any prototype', () => {
  const value = parse('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}')
  assert.equal(Object.getPrototypeOf(value), null)
  assert.equal({}.polluted, undefined)
  assert.deepEqual(Object.keys(value), ['__proto__', 'constructor'])
  for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    const text = JSON.stringify(plannerDocument()).replace('"activities":[{"id":"', `"activities":[{"${key}":{"polluted":true},"id":"`)
      .replace('"activities":[{"origin"', `"activities":[{"${key}":{"polluted":true},"origin"`)
    assert.ok(text.includes('polluted'))
    refused(() => M.checkWorking(M.readJson(Buffer.from(text), 'working')), 'unexpected-key', 'activities[0]')
    assert.equal({}.polluted, undefined)
  }
})

test('RC-IMP-02 unknown key names never appear in a path', () => {
  refused(() => parse(`{"${MARK}":{"a":[1.5]}}`), 'number-not-safe-integer', '<key>.a[0]')
})

test('the strict parser agrees with JSON.parse on valid input', () => {
  for (const value of [richDocument(), plannerDocument(), fixture, defaultProfile(), '\u2028\u2029\u007f/\\"\b\f\n\r\t', [[], {}, '', null, true, false]]) {
    for (const indent of [0, 1, '\t']) assert.equal(M.canonical(M.parseStrict(JSON.stringify(value, null, indent))), M.canonical(value))
  }
})

test('C-07 NUL and lone surrogates are refused, in keys and values', () => {
  for (const text of ['["a\\u0000b"]', '["\\ud800"]', '["\\udc00\\ud800"]', '{"\\ud83d":1}', '{"a\\u0000":1}']) refused(() => parse(text), 'unstorable-text')
  assert.equal(parse('["\\ud83d\\ude00"]')[0], '\u{1f600}')
})

const bracketed = place => place.replace(/\.(\d+)/g, '[$1]')
test('X-07 E-07 an unexpected key is refused at every level', () => {
  const base = richDocument()
  const places = [
    '', 'source', 'source.reference', 'source.reference.resources.0', 'source.reference.coaches.0', 'source.reference.groups.0', 'source.reference.skaters.0',
    'source.schedules.0', 'source.schedules.0.blocks.0', 'source.schedules.0.blocks.0.activities.0', 'source.schedules.0.blocks.0.activities.1.participants.0',
    'activities.0', 'activities.0.fields', 'activities.0.fields.span', 'drafts.0', 'templates.0', 'templates.0.items.0', 'templates.0.items.0.fields',
    'templates.0.items.0.copiedFrom',
    `activities.${base.activities.findIndex(row => row.participantItems?.length)}.participantItems.0`,
    `activities.${base.activities.findIndex(row => row.copiedFrom)}.copiedFrom`
  ]
  for (const place of places) {
    const document = structuredClone(base)
    const target = place.split('.').filter(Boolean).reduce((value, key) => value[key], document)
    target[`${MARK}key`] = `${MARK}value`
    refused(() => M.checkWorking(document), 'unexpected-key', bracketed(place))
  }
  for (const key of ['organisation', 'section', 'season', 'affiliationStart']) {
    const profile = defaultProfile()
    profile[key][`${MARK}key`] = 1
    refused(() => M.checkProfile(profile), 'unexpected-key', key)
  }
})

test('X-08 drafts and templates belong to format 3 only', async () => {
  for (const version of [0, 4]) await refusedDocument({ ...plannerDocument(), version }, 'planner-working-rule')
  await refusedDocument({ ...plannerDocument(), drafts: [], templates: [] }, 'planner-working-rule')
  await refusedDocument({ ...plannerDocument(), version: 3 }, 'planner-working-rule')
})

test('X-09 X-10 X-11 X-15 the source contract reports its own codes and paths', async () => {
  const block = source => source.schedules[0].blocks[0]
  const cases = [
    ['missing-field', 'source.schedules[0].season', s => { delete s.schedules[0].season }],
    ['invalid-type', 'source.schedules[0].blocks', s => { s.schedules[0].blocks = null }],
    ['invalid-time', 'source.schedules[0].blocks[0]', s => { block(s).start = MARK }],
    ['incomplete-interval', 'source.schedules[0].blocks[0]', s => { block(s).end = null }],
    ['incomplete-interval', 'source.schedules[0].blocks[0].activities[0]', s => { block(s).activities[0].start = '09:00' }],
    ['inverted-interval', 'source.schedules[0].blocks[0]', s => { block(s).end = '08:00' }],
    ['duplicate-id', 'source.reference.coaches[1]', s => { s.reference.coaches[1].id = 'COA-1' }],
    ['duplicate-block-id', 'source.schedules[0].blocks[1].id', s => { s.schedules[0].blocks[1].id = 'W1-1' }],
    ['duplicate-week', 'source.schedules[1].week', s => { s.schedules[1].week = 'SYN-A' }],
    ['duplicate-assignment', undefined, s => { block(s).activities[0].coach_ids = ['COA-1', 'COA-1'] }],
    ['unknown-reference', 'source.schedules[0].blocks[0].resource_id', s => { block(s).resource_id = MARK }],
    ['unknown-reference', undefined, s => { block(s).activities[0].coach_ids = [MARK] }],
    ['unknown-reference', undefined, s => { block(s).activities[0].group_ids = [MARK] }],
    ['unknown-reference', undefined, s => { block(s).activities[1].participants[0].skater_id = MARK }],
    ['day-out-of-range', undefined, s => { block(s).day = 7 }],
    ['unsupported-day-index', undefined, s => { s.schedules[0].day_index = MARK }],
    ['invalid-schema-version', undefined, s => { s.schedules[0].schema_version = null }],
    ['invalid-date', undefined, s => { s.schedules[0].date_start = '2032-02-30' }],
    ['date-not-monday', undefined, s => { s.schedules[0].date_start = '2032-03-02' }],
    ['inconsistent-metadata', undefined, s => { s.schedules[1].season = '1999' }],
    ['unsupported-timezone', undefined, s => { for (const week of s.schedules) week.timezone = MARK }]
  ]
  for (const [code, path, change] of cases) {
    const document = plannerDocument()
    change(document.source)
    await refusedDocument(document, code, path)
  }
})

test('X-18 several errors are listed, up to a limit, with their total', async () => {
  const document = plannerDocument()
  document.source.schedules[0].blocks[0].day = 9
  document.source.schedules[0].blocks[1].end = '01:00'
  document.source.schedules[1].date_start = '2032-03-09'
  const refusal = await refusedDocument(document, 'day-out-of-range')
  assert.deepEqual([refusal.findings.length, refusal.total], [3, 3])
  const many = plannerDocument()
  many.activities = Array.from({ length: 150 }, () => ({}))
  const capped = refused(() => M.checkWorking(many), 'missing-key')
  assert.deepEqual([capped.findings.length, capped.total], [100, 750])
  // IR-07: the same limit for the errors of the planner's source contract.
  const faulty = plannerDocument()
  faulty.source.schedules[0].blocks[0].activities = Array.from({ length: 150 }, () => ({ type: 'cp', coach_ids: ['COA-X'] }))
  const source = await refusedDocument(faulty, 'unknown-reference')
  assert.equal(source.findings.length, 100)
  assert.ok(source.total >= 150)
})

const other = '00000000-0000-4000-8000-0000000000aa'
const base = () => plannerDocument(w => w.apply({ action: 'create', fields: clean }))
test('X-10 to X-17 rows that the planner refuses', async t => {
  const draft = { code: 'D1', dateStart: '2032-03-15', isoWeek: 12, status: 'draft' }
  const last = change => d => change(d.activities.at(-1), d)
  const cases = {
    'duplicate row': d => d.activities.push(d.activities[0]),
    'missing primary row': d => d.activities.shift(),
    'second primary row': d => d.activities.push({ ...structuredClone(d.activities[0]), id: other }),
    'unknown origin': last(r => { r.origin = MARK }),
    'unknown resource': last(r => { r.fields.resource = MARK }),
    'unknown coach': last(r => { r.fields.coaches = [MARK] }),
    'unknown group': last(r => { r.fields.groups = [MARK] }),
    'unknown type': last(r => { r.fields.type = MARK }),
    'unknown week': last(r => { r.fields.week = MARK }),
    'unknown skater': last(r => { r.participantItems = [{ skaterId: MARK, status: 'listed' }] }),
    'unknown copied skater': last(r => { r.copiedParticipants = [MARK] }),
    'duplicate coach': last(r => { r.fields.coaches = ['COA-1', 'COA-1'] }),
    'duplicate skater': last(r => { r.participantItems = Array(2).fill({ skaterId: 'SKA-1', status: 'listed' }) }),
    'unknown parent': last(r => { r.splitFrom = other }),
    'parent of another origin': last((r, d) => { r.splitFrom = d.activities[0].id }),
    'replaced by itself': last(r => { r.replacedBy = r.id }),
    'replaced by an unknown row': last(r => { r.replacedBy = other }),
    'cancelled and replaced': last((r, d) => { r.cancelled = true; r.replacedBy = d.activities[0].id }),
    'replacement cycle': last((r, d) => { r.replacedBy = d.activities[0].id; d.activities[0].replacedBy = r.id }),
    'inherited interval changed': d => { d.activities[0].fields.span.end += 5 },
    'individual time without an interval': last(r => { r.fields.span = null }),
    'comment of 2001 units': last(r => { r.fields.comment = 'x'.repeat(2001) }),
    'changed extraction version': d => { d.source.extractionVersion = 'demo-2' },
    'draft on a used Monday': d => Object.assign(d, { version: 3, templates: [], drafts: [{ ...draft, dateStart: '2032-03-01', isoWeek: 10 }] }),
    'draft with a wrong week number': d => Object.assign(d, { version: 3, templates: [], drafts: [{ ...draft, isoWeek: 10 }] })
  }
  for (const [name, change] of Object.entries(cases)) {
    await t.test(name, async () => {
      const document = base()
      change(document)
      await refusedDocument(document, 'planner-working-rule', 'working')
    })
  }
})

test('X-12 X-15 values that the planner tests only for truth have an exact type and a path', () => {
  const cases = {
    id: r => { r.id = r.id.replace(/^./, 'G') }, replacedBy: r => { r.replacedBy = '' }, splitFrom: r => { r.splitFrom = null },
    copiedParticipants: r => { r.copiedParticipants = null }, participantItems: r => { r.participantItems = {} }, cancelled: r => { r.cancelled = 0 },
    'fields.comment': r => { r.fields.comment = null }, 'fields.day': r => { r.fields.day = '1' }
  }
  for (const [path, change] of Object.entries(cases)) {
    const document = base()
    change(document.activities.at(-1))
    refused(() => M.checkWorking(document), 'unexpected-type', `activities[10].${path}`)
  }
  for (const span of [{ start: 600, end: 600 }, { start: 700, end: 600 }, { start: 600, end: 1441 }, { start: -1, end: 5 }]) {
    const document = base()
    document.activities.at(-1).fields.span = span
    refused(() => M.checkWorking(document), 'invalid-interval', 'activities[10].fields.span')
  }
})

test('copy facts that the planner does not check completely', () => {
  const rich = richDocument()
  const index = rich.activities.findIndex(row => row.copiedFrom?.templateId)
  const change = edit => { const document = structuredClone(rich); edit(document.activities[index].copiedFrom); return document }
  const path = `activities[${index}].copiedFrom`
  refused(() => M.checkWorking(change(copy => { delete copy.templateId })), 'incomplete-template-provenance', path)
  refused(() => M.checkWorking(change(copy => { copy.span = { start: 5, end: 1 } })), 'invalid-interval', `${path}.span`)
  refused(() => M.checkWorking(change(copy => { copy.templateId = [copy.templateId] })), 'unexpected-type', `${path}.templateId`)
})

test('archive-only and raw source values have a known type', () => {
  const block = source => source.schedules[0].blocks[0]
  const cases = {
    'schedules[0].blocks[0].uncertain_source': s => { block(s).uncertain_source = 'yes' },
    'schedules[0].blocks[0].scope_review': s => { block(s).scope_review = {} },
    'schedules[0].blocks[0].activities[1].participants[0].candidates[0]': s => { block(s).activities[1].participants[0].candidates = [{ id: 1 }] },
    'reference.groups[0].slots[0]': s => { s.reference.groups[0].slots = [1] },
    'reference.resources[0].kind': s => { s.reference.resources[0].kind = 1 }
  }
  for (const [path, change] of Object.entries(cases)) {
    const source = structuredClone(fixture)
    change(source)
    refused(() => M.checkDataset(source), 'unexpected-type', path)
  }
})

test('C-01 to C-06 content that the planner accepts and the schema refuses', async t => {
  // The planner itself writes these files, so that it accepts each source.
  const source = change => () => { const s = structuredClone(fixture); change(s); return plannerDocument(() => {}, s) }
  const row = change => () => { const d = base(); change(d.activities.at(-1)); return d }
  const first = 'source.schedules[0].blocks[0]'
  const cases = [
    ['week-code-format', 'source.schedules[0].week', source(s => { s.schedules[0].week = 'SYN A' })],
    ['week-code-case', 'source.schedules[1].week', source(s => { s.schedules[1].week = 'syn-a' })],
    ['week-date-duplicate', 'source.schedules[1].date_start', source(s => { s.schedules[1].date_start = '2032-03-01' })],
    ['section-inconsistent', 'source.schedules[1].section', source(s => { s.schedules[1].section = 'OTHER' })],
    ['blank-text', 'source.reference.resources[0].name', source(s => { s.reference.resources[0].name = '  ' })],
    ['blank-text', 'source.reference.skaters[0].label', source(s => { s.reference.skaters[0].label = '\t' })],
    ['blank-text', 'source.extractionVersion', source(s => { s.extractionVersion = ' ' })],
    ['blank-text', `${first}.activities[0].type`, source(s => { s.schedules[0].blocks[0].activities[0].type = ' ' })],
    ['blank-text', `${first}.activities[1].participants[0].status`, source(s => { s.schedules[0].blocks[0].activities[1].participants[0].status = ' ' })],
    ['blank-text', 'activities[10].participantItems[0].status', row(r => { r.participantItems = [{ skaterId: 'SKA-1', status: ' ' }] })],
    ['copied-participant-duplicate', 'activities[10].copiedParticipants[2]', row(r => { r.copiedParticipants = ['SKA-1', null, 'SKA-1'] })]
  ]
  for (const [code, path, document] of cases) await t.test(`${code} ${path}`, () => refusedDocument(document(), code, path))
})

test('C-08 a position that smallint cannot hold is never reached: longer lists are refused', () => {
  const rows = plannerDocument().activities
  const document = { ...plannerDocument(), activities: Array.from({ length: 10001 }, () => ({ ...rows[0], fields: null })) }
  refused(() => M.readJson(Buffer.from(JSON.stringify(document)), 'working'), 'array-too-long')
  assert.ok(M.LIMITS.arrayItems - 1 <= 32767)
})

test('IR-06 values of unique indexes have a limit in bytes', async () => {
  const long = 'é'.repeat(251)
  const change = edit => { const document = plannerDocument(); edit(document.source, document); return document }
  const first = source => source.schedules[0]
  await refusedDocument(plannerDocument(() => {}, change(s => { first(s).blocks[0].id = long }).source), 'identifier-too-long')
  for (const [list, uses] of [['groups', 'group_ids'], ['coaches', 'coach_ids']]) {
    const { source } = change(s => {
      const old = s.reference[list][0].id
      s.reference[list][0].id = long
      for (const block of s.schedules.flatMap(week => week.blocks)) for (const activity of block.activities) if (activity[uses]) activity[uses] = activity[uses].map(id => (id === old ? long : id))
    })
    await refusedDocument(plannerDocument(() => {}, source), 'identifier-too-long')
  }
  const { source } = change(s => { s.extractionVersion = 'é'.repeat(250); first(s).blocks[0].id = 'b'.repeat(500) })
  await prepare(M, { document: plannerDocument(() => {}, source) })
  // Escapes make the combined key longer than its parts.
  const escaped = change(s => { first(s).blocks[0].id = '\u0001'.repeat(450) }).source
  await refusedDocument(plannerDocument(() => {}, escaped), 'source-key-too-long')
})

test('IR-05 IR-10 names and dates that only one side can handle', async () => {
  const source = change => { const copy = structuredClone(fixture); change(copy); return copy }
  const type = source(s => { s.schedules[0].blocks[0].activities[0].type = 'constructor' })
  await refusedDocument(plannerDocument(() => {}, type), 'reserved-type-name')
  const early = source(s => { s.schedules[0].date_start = '0050-01-03' })
  await refusedDocument(plannerDocument(() => {}, early), 'date-out-of-range')
  const blank = source(s => { s.reference.skaters[0].label = '\u00a0' })
  await refusedDocument(plannerDocument(() => {}, blank), 'blank-text')
  // PostgreSQL's btrim removes spaces only: these two names are storable.
  const odd = source(s => { s.reference.resources[0].name = '\t'; s.reference.coaches[0].label = '\u00a0' })
  assert.deepEqual(failed(M.verifyPlan(await prepare(M, { document: plannerDocument(() => {}, odd) }))), [])
})

test('C-09 RC-IMP-05 template names follow the planner, with no claim about the database', async () => {
  const { unicodeStatus } = await import('../src/report.mjs')
  const named = names => plannerDocument(w => { for (const name of names) w.apply({ action: 'createTemplate', fields: { name, week: 'SYN-A' } }) })
  const status = async names => unicodeStatus((await prepare(M, { document: named(names) })).plan)
  assert.throws(() => named(['Équipe', 'éQUIPE']), 'the planner folds with toLowerCase')
  assert.deepEqual(await status(['Base', 'Équipe']), { templateNames: 2, outsideAscii: 1, withUnicode16Letters: 0, databaseCompatibility: 'database-check-pending' })
  assert.equal((await status(['\u0264 x'])).withUnicode16Letters, 1)
  // No normalisation and no trimming of our own.
  const context = await prepare(M, { document: named(['e\u0301', '\u00e9', '\u200bx']) })
  assert.deepEqual(context.plan.tables.template.map(entry => entry.name), ['e\u0301', '\u00e9', '\u200bx'])
})

test('profile values are explicit and checked', () => {
  const cases = [
    ['unexpected-type', 'profileVersion', p => { p.profileVersion = 2 }], ['missing-key', 'season', p => { delete p.season }],
    ['unexpected-value', 'affiliationStart.rule', p => { p.affiliationStart.rule = MARK }],
    ['missing-key', 'affiliationStart.date', p => { p.affiliationStart = { rule: 'date' } }],
    ['unexpected-type', 'skaterLabelForm', p => { p.skaterLabelForm = 'full' }], ['blank-text', 'organisation.code', p => { p.organisation.code = '' }],
    // IR-05: an error of the operator is a refusal, not a failed check.
    ['unexpected-type', 'organisation.name', p => { p.organisation.name = 1 }], ['blank-text', 'section.name', p => { p.section.name = '  ' }],
    ['identifier-too-long', 'section.code', p => { p.section.code = 'é'.repeat(251) }],
    ['invalid-date', 'season.startsOn', p => { p.season.startsOn = '2031-02-30' }], ['invalid-date', 'season.endsOn', p => { p.season.endsOn = '0000-01-01' }],
    ['season-period', 'season', p => { p.season = { startsOn: '2032-07-31', endsOn: '2031-08-01' } }],
    ['season-period', 'season', p => { p.season = { startsOn: '2032-07-31', endsOn: '2032-07-31' } }],
    ['invalid-date', 'affiliationStart.date', p => { p.affiliationStart = { rule: 'date', date: '2031-13-01' } }]
  ]
  for (const [code, path, change] of cases) {
    const profile = defaultProfile()
    change(profile)
    refused(() => M.checkProfile(profile), code, path)
  }
  const leap = { ...defaultProfile(), season: { startsOn: '2032-02-29', endsOn: null }, section: { code: 'é'.repeat(250), name: 'x' } }
  assert.doesNotThrow(() => M.checkProfile(leap))
})
