import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fixture } from '../synthetic.mjs'
import { normalizeSource, toWeekPayload, displayName } from '../contract.js'
import { cpHeading, participantLabel, participantsSummary } from '../consultation.js'
import { translate } from '../i18n.js'
import { openWorking } from '../working.mjs'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// All names are fictitious. Participant labels are shown as "Prénom N." only.
const fr = key => translate('fr', key)
const en = key => translate('en', key)
const clone = () => structuredClone(fixture)
const cpOf = source => source.schedules[0].blocks.find(b => b.id === 'W1-1').activities[1]
const payloadOf = source => {
  const model = normalizeSource(source)
  return toWeekPayload(model, model.weeks[0].code)
}
const skaterOf = (source, id) => source.reference.skaters.find(s => s.id === id)
const names = new Map([['SKA-1', 'Emma D.'], ['SKA-2', 'Louise M.']])

test('display names keep only the given names and the family initial', () => {
  assert.equal(displayName('Emma Dupont'), 'Emma D.')
  assert.equal(displayName('Louise Martin'), 'Louise M.')
  assert.equal(displayName('Anne-Sophie Bernard'), 'Anne-Sophie B.')
  assert.equal(displayName('Léa Dubois'), 'Léa D.')
  assert.equal(displayName('Émilie d’Amato'), 'Émilie D.')
  assert.equal(displayName('Marie Claire Dupont'), 'Marie Claire D.')
  assert.equal(displayName('Maximilien-Alexandre Fontaine-Montgomery'), 'Maximilien-Alexandre F.')
  assert.equal(displayName('emma dupont'), 'Emma D.')
  // Labels already in display form, or single words, are kept.
  assert.equal(displayName('Emma D.'), 'Emma D.')
  assert.equal(displayName('Emma'), 'Emma')
  // Fragment labels from earlier pseudonymised data still render without error.
  assert.equal(displayName('Em Du'), 'Em D.')
})

test('the week payload carries display names of the skaters it uses, never family names', () => {
  const source = clone()
  skaterOf(source, 'SKA-1').label = 'Emma Dupont'
  const payload = payloadOf(source)
  assert.deepEqual(payload.skaters, [{ id: 'SKA-1', name: 'Emma D.' }])
  const text = JSON.stringify(payload)
  assert.ok(!text.includes('Dupont'))
  assert.ok(!text.includes('SKA-9'), 'unused skaters are not transmitted')
})

test('renaming a skater label changes only the display name, not any assignment', () => {
  const before = payloadOf(clone())
  const source = clone()
  skaterOf(source, 'SKA-1').label = 'Emma Dupont'
  const after = payloadOf(source)
  assert.deepEqual(after.week.blocks, before.week.blocks)
  assert.equal(after.skaters[0].id, 'SKA-1')
  assert.notEqual(after.skaters[0].name, before.skaters[0].name)
})

test('homonyms with distinct identifiers stay distinct in the payload and in the block', () => {
  const source = clone()
  skaterOf(source, 'SKA-1').label = 'Emma Dupont'
  source.reference.skaters.push({ id: 'SKA-2', label: 'Emma Dupont' })
  cpOf(source).participants.push({ skater_id: 'SKA-2', status: 'listed' })
  const payload = payloadOf(source)
  assert.deepEqual(payload.skaters.map(s => s.id), ['SKA-1', 'SKA-2'])
  const named = new Map(payload.skaters.map(s => [s.id, s.name]))
  const cp = payload.week.blocks.flatMap(b => b.activities).find(a => a.type === 'cp' && a.participants.items.length > 2)
  assert.deepEqual(cp.participants.items.map(p => p.skaterId).filter(Boolean), ['SKA-1', 'SKA-2'])
  assert.equal(participantsSummary(cp.participants, named, fr), 'Emma D., ?, Emma D.')
})

test('a participant is shown with its status; an uncertain one keeps a question mark', () => {
  assert.equal(participantLabel({ skaterId: 'SKA-1', status: 'listed' }, names, fr), 'Emma D.')
  assert.equal(participantLabel({ skaterId: 'SKA-2', status: 'unconfirmed' }, names, fr), 'Louise M. ?')
  assert.equal(participantLabel({ skaterId: null, status: 'free' }, names, fr), 'Libre')
  assert.equal(participantLabel({ skaterId: null, status: 'free' }, names, en), 'Free')
  assert.equal(participantLabel({ skaterId: null, status: 'ambiguous' }, names, fr), '?')
  assert.equal(participantLabel({ skaterId: 'SKA-MISSING', status: 'listed' }, names, en), 'Unknown skater')
})

test('missing or empty participant data is "?", never a free slot', () => {
  assert.equal(participantsSummary({ state: 'absent', items: [] }, names, fr), '?')
  assert.equal(participantsSummary({ state: 'none', items: [] }, names, fr), '?')
  assert.equal(participantsSummary({ state: 'unknown', items: [] }, names, fr), '?')
  assert.equal(participantsSummary({ state: 'listed', items: [{ skaterId: null, status: 'free' }] }, names, fr), 'Libre')
})

test('CP heading: an associated participant comes first, the planning comment only without one', () => {
  const listed = { state: 'listed', items: [{ skaterId: 'SKA-1', status: 'listed' }] }
  const free = { state: 'listed', items: [{ skaterId: null, status: 'free' }] }
  const unnamed = { state: 'listed', items: [{ skaterId: null, status: 'ambiguous' }] }
  assert.equal(cpHeading({ participants: listed, comment: 'Texte libre' }, names, fr), 'CP · Emma D.')
  assert.equal(cpHeading({ participants: free, comment: '' }, names, fr), 'CP · Libre')
  assert.equal(cpHeading({ participants: unnamed, comment: 'Texte libre' }, names, fr), 'CP · « Texte libre »')
  assert.equal(cpHeading({ participants: unnamed, comment: '' }, names, fr), 'CP · ?')
  assert.equal(cpHeading({ participants: { state: 'absent', items: [] }, comment: '' }, names, fr), 'CP · ?')
})

test('a comment is shown as typed: it is never matched to a skater or parsed as an identity', () => {
  const item = { participants: { state: 'absent', items: [] }, comment: 'Emma Dupont, SKA-1' }
  assert.equal(cpHeading(item, names, fr), 'CP · « Emma Dupont, SKA-1 »')
  // The comment never becomes a participant entry and the item itself is not changed.
  assert.deepEqual(item.participants, { state: 'absent', items: [] })
  assert.equal(item.comment, 'Emma Dupont, SKA-1')
})

test('comments are not propagated into PDF exports at this stage', () => {
  const source = readFileSync(new URL('../print.js', import.meta.url), 'utf8')
  // Printing reads no participant, skater or planning-comment field.
  assert.ok(!/\.(comment|participants|skaterId|skaters)\b/.test(source))
})

test('French labels for the new display states, English keys unchanged', () => {
  assert.equal(fr('Free'), 'Libre')
  assert.equal(en('Free'), 'Free')
})

test('edit payloads carry display names only for the skaters of the current activities', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'planner-labels-'))
  try {
    const source = clone()
    skaterOf(source, 'SKA-1').label = 'Emma Dupont'
    skaterOf(source, 'SKA-9').label = 'Louise Martin'
    const ref = join(dir, 'reference.json')
    writeFileSync(ref, JSON.stringify(source), { mode: 0o600 })
    const work = openWorking(ref)
    const week = work.week(payloadOf(source).week.code)
    assert.deepEqual(week.skaters, [{ id: 'SKA-1', name: 'Emma D.' }])
    assert.ok(!JSON.stringify(week).includes('Louise'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
