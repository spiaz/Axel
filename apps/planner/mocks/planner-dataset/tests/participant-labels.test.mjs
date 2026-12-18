import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fixture } from '../synthetic.mjs'
import { normalizeSource, toWeekPayload, displayName } from '../contract.js'
import { interval } from '../editor.js'
import { cpAssociations, cpHeading, cpLabel, participantLabel, participantsSummary, resultCount, searchRoster } from '../consultation.js'
import { assignmentText } from '../view.js'
import { openForm } from '../editor.js'
import { project } from '../adapter.js'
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

test('printing reads no planning comment and no skater identifier', () => {
  const source = readFileSync(new URL('../print.js', import.meta.url), 'utf8')
  // Participants reach the PDF only as display labels, through the roster names.
  assert.ok(!/\.(comment|skaterId)\b/.test(source))
})

test('French labels for the new display states, English keys unchanged', () => {
  assert.equal(fr('Free'), 'Libre')
  assert.equal(en('Free'), 'Free')
})

test('edit payloads carry the eligible roster as display names, never family names', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'planner-labels-'))
  try {
    const source = clone()
    skaterOf(source, 'SKA-1').label = 'Emma Dupont'
    skaterOf(source, 'SKA-9').label = 'Louise Martin'
    const ref = join(dir, 'reference.json')
    writeFileSync(ref, JSON.stringify(source), { mode: 0o600 })
    const work = openWorking(ref)
    const week = work.week(payloadOf(source).week.code)
    // The whole eligible roster is offered for selection, so an unused skater is included.
    assert.deepEqual(week.skaters, [{ id: 'SKA-1', name: 'Emma D.' }, { id: 'SKA-9', name: 'Louise M.' }])
    assert.ok(!JSON.stringify(week).includes('Martin'))
    assert.ok(!JSON.stringify(week).includes('Dupont'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// Fictitious names as the editor receives them: display forms only.
const roster = () => new Map([['SKA-1', 'Synthetic S.'], ['SKA-9', 'Unused S.']])

function workingFor(t) {
  const dir = mkdtempSync(join(tmpdir(), 'planner-select-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const ref = join(dir, 'reference.json')
  writeFileSync(ref, JSON.stringify(clone()), { mode: 0o600 })
  return { ref, work: openWorking(ref) }
}

test('CP participants are chosen from the roster by identifier, kept apart from the comment, and saved', t => {
  const { ref, work } = workingFor(t)
  const before = new Set(work.week('SYN-A').activities.map(a => a.id))
  const resource = work.week('SYN-A').resources[0].id
  const fields = { week: 'SYN-A', day: 2, resource, type: 'cp', span: interval('09:00', '10:00'),
    coaches: [], groups: [], comment: 'Texte libre', participants: ['SKA-9', 'SKA-1'] }
  work.apply({ action: 'create', fields })
  const created = work.week('SYN-A').activities.find(a => !before.has(a.id))
  assert.deepEqual(created.participants, { state: 'listed', items: [
    { skaterId: 'SKA-9', status: 'listed' }, { skaterId: 'SKA-1', status: 'listed' }] })
  assert.equal(created.comment, 'Texte libre')
  assert.equal(cpLabel(created, roster(), fr), 'Unused S., Synthetic S.')

  // Refusals leave the working state unchanged.
  const dirty = work.dirty
  for (const participants of [['SKA-MISSING'], ['SKA-1', 'SKA-1']]) {
    assert.throws(() => work.apply({ action: 'update', id: created.id, fields: { ...fields, participants } }))
  }
  assert.throws(() => work.apply({ action: 'create', fields: { ...fields, type: 'group_or_off_ice' } }))
  assert.equal(work.dirty, dirty)

  // An update keeps the status of a participant still selected, and removes the others.
  work.apply({ action: 'update', id: created.id, fields: { ...fields, participants: ['SKA-1'] } })
  const updated = work.week('SYN-A').activities.find(a => a.id === created.id)
  assert.deepEqual(updated.participants.items, [{ skaterId: 'SKA-1', status: 'listed' }])
  assert.equal(updated.comment, 'Texte libre')

  // An empty selection means no identified participant, shown as "?" and never as a free slot.
  work.apply({ action: 'update', id: created.id, fields: { ...fields, participants: [] } })
  const cleared = work.week('SYN-A').activities.find(a => a.id === created.id)
  assert.equal(cleared.participants.state, 'none')
  assert.equal(cpLabel(cleared, roster(), fr), '« Texte libre »')

  // Saved selections survive reopening, and the comment stays as typed.
  work.apply({ action: 'update', id: created.id, fields: { ...fields, participants: ['SKA-9'] } })
  work.save()
  const reopened = openWorking(ref).week('SYN-A').activities.find(a => a.id === created.id)
  assert.deepEqual(reopened.participants.items, [{ skaterId: 'SKA-9', status: 'listed' }])
  assert.equal(reopened.comment, 'Texte libre')
})

test('detailed aggregate lines pair each private lesson coach with its own participant', () => {
  const coachNames = new Map([['COA-1', 'Noémie'], ['COA-2', 'Bade']])
  const members = [
    { type: 'cp', coaches: { ids: ['COA-1'] }, participants: { state: 'listed', items: [{ skaterId: 'SKA-1', status: 'listed' }] }, comment: '' },
    { type: 'cp', coaches: { ids: ['COA-2'] }, participants: { state: 'none', items: [] }, comment: 'Texte libre' },
    { type: 'group_or_off_ice', coaches: { ids: ['COA-1'] }, participants: { state: 'absent', items: [] }, comment: '' }
  ]
  const lines = cpAssociations(members, a => coachNames.get(a.coaches.ids[0]), roster(), fr)
  assert.deepEqual(lines, ['Noémie : Synthetic S.', 'Bade : « Texte libre »'])
})

// Fictitious roster, display forms only.
const picker = [
  { id: 'SKA-10', name: 'Léa D.' }, { id: 'SKA-11', name: 'Léna M.' }, { id: 'SKA-12', name: 'Léo B.' },
  { id: 'SKA-13', name: 'Emma D.' }, { id: 'SKA-14', name: 'Émilie R.' }, { id: 'SKA-15', name: 'Anne-Sophie B.' },
  { id: 'SKA-16', name: 'Sophie M.' }, { id: 'SKA-17', name: 'Louise M.' }
]
const found = (query, list = picker) => searchRoster(list, query).map(entry => entry.name)

test('roster search starts from the first letter and ranks given-name starts first', () => {
  assert.deepEqual(found('le'), ['Léa D.', 'Léna M.', 'Léo B.'])
  assert.deepEqual(found('EM'), ['Émilie R.', 'Emma D.'])
  assert.deepEqual(found('anne'), ['Anne-Sophie B.'])
  assert.deepEqual(found('e'), found('e'), 'stable order')
  // A given name starting with the query comes before a word inside a compound name.
  assert.deepEqual(found('sophie'), ['Sophie M.', 'Anne-Sophie B.'])
  assert.deepEqual(found('   '), [])
  assert.deepEqual(found(''), [])
})

test('roster search ignores case and accents, and keeps accents in the names shown', () => {
  assert.deepEqual(found('emilie'), ['Émilie R.'])
  assert.deepEqual(found('LÉ'), ['Léa D.', 'Léna M.', 'Léo B.'])
  assert.equal(searchRoster(picker, 'emilie')[0].name, 'Émilie R.')
})

test('homonyms are told apart by their technical identifiers', () => {
  const twins = [{ id: 'SKA-20', name: 'Emma D.' }, { id: 'SKA-21', name: 'Emma D.' }, { id: 'SKA-22', name: 'Louise M.' }]
  const results = searchRoster(twins, 'emma')
  assert.deepEqual(results.map(r => r.id), ['SKA-20', 'SKA-21'])
  assert.ok(results.every(r => r.homonym === true))
  assert.equal(searchRoster(twins, 'louise')[0].homonym, false)
})

// Minimal element double, as used by the other preview tests.
class FormNode {
  get options() { return this.children }
  showModal() { this.open = true }
  close() { this.open = false }
  focus() {}
  children = []
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.children = nodes }
  setAttribute(key, value) { this[key] = value }
  addEventListener(event, handler) { this[event] = handler }
  nodes() { return [this, ...this.children.flatMap(child => child.nodes())] }
}

test('the picker filters as you type, keeps selections across searches and removes them one by one', t => {
  globalThis.document = { createElement: tag => Object.assign(new FormNode(), { tag }) }
  t.after(() => { delete globalThis.document })
  const source = clone()
  source.reference.skaters.push(...picker.map(entry => ({ id: entry.id, label: entry.name })))
  const bundle = payloadOf(source)
  bundle.skaters = picker
  const cp = project(bundle).find(a => a.type === 'cp')
  const dialog = new FormNode()
  const state = { index: { weeks: [{ code: bundle.week.code, dateStart: bundle.week.dateStart }] }, bundle,
    resources: bundle.resources, language: 'en', day: 0, editor: { dirty: false } }
  openForm(dialog, state, 'update', cp)
  const search = dialog.nodes().find(n => n.type === 'search')
  const chosen = () => dialog.nodes().filter(n => n.className === 'roster-chosen').flatMap(n => n.children).map(n => n.textContent)
  const results = () => dialog.nodes().filter(n => n.className === 'roster-results').flatMap(n => n.children)
  // A selected result reads "name · Sélectionné": compare the name part.
  const labelOf = n => n.textContent.split(' · ')[0]
  const pressed = name => results().find(n => labelOf(n) === name)?.['aria-pressed']

  search.value = 'e'
  search.input()
  assert.ok(results().some(n => labelOf(n) === 'Léa D.'), 'a first letter already filters')
  search.value = 'em'
  search.input()
  assert.deepEqual(results().map(labelOf), ['Émilie R.', 'Emma D.'])
  results().find(n => labelOf(n) === 'Emma D.').click()
  assert.equal(pressed('Emma D.'), 'true')
  // The selection is also said in words: the group title counts it, the result says "Selected".
  // The activity already had one participant, so the count is two after this choice.
  assert.ok(dialog.nodes().some(n => n.textContent === 'Selected participants (2)'))
  assert.ok(results().some(n => n.textContent.endsWith(' · Selected')))
  search.value = 'le'
  search.input()
  results().find(n => labelOf(n) === 'Léa D.').click()
  search.value = 'anne'
  search.input()
  // The participant already assigned to this activity stays selected, shown as unknown since it is not in this roster.
  assert.deepEqual(chosen().map(text => text.replace(/ ×$/, '')), ['Unknown skater', 'Emma D.', 'Léa D.'],
    'selections survive new searches')
  // Enter adds the first result of the current search without submitting the form.
  search.value = 'louise'
  search.keydown({ key: 'Enter', preventDefault() {} })
  assert.ok(chosen().some(text => text.startsWith('Louise M.')))
  // One chip removes one participant only.
  const removeEmma = dialog.nodes().filter(n => n.className === 'roster-chosen').flatMap(n => n.children)
    .find(n => n.textContent.startsWith('Emma D.'))
  removeEmma.click()
  assert.deepEqual(chosen().map(text => text.replace(/ ×$/, '')).sort(), ['Léa D.', 'Louise M.', 'Unknown skater'].sort())
  assert.equal(pressed('Emma D.'), undefined, 'a removed participant is no longer among the results')
})

test('result counts agree in number: none, one, several', () => {
  assert.equal(resultCount(0, fr), 'Aucun résultat')
  assert.equal(resultCount(1, fr), '1 résultat')
  assert.equal(resultCount(2, fr), '2 résultats')
  assert.equal(resultCount(0, en), 'No result')
  assert.equal(resultCount(1, en), 'One result')
  assert.equal(resultCount(2, en), '2 results')
})

test('single tiles omit a group that is not relevant to a private lesson, without repeating a text', () => {
  const cp = { type: 'cp', groups: { state: 'none', ids: [] } }
  assert.equal(assignmentText(cp, 'Aucune affectation', 'Mérovée'), 'Mérovée')
  assert.equal(assignmentText({ type: 'cp', groups: { state: 'absent', ids: [] } }, 'Non renseigné', 'Mérovée'), 'Mérovée')
  assert.equal(assignmentText({ type: 'cp', groups: { state: 'listed', ids: ['GRP-1'] } }, 'Comets', 'Mérovée'), 'Comets · Mérovée')
  // Other types keep their states, and an identical pair is shown once.
  assert.equal(assignmentText({ type: 'group_or_off_ice', groups: { state: 'none', ids: [] } }, 'Aucune affectation', 'Aucune affectation'), 'Aucune affectation')
  assert.equal(assignmentText({ type: 'group_or_off_ice', groups: { state: 'absent', ids: [] } }, 'Non renseigné', 'Mérovée'), 'Non renseigné · Mérovée')
})

test('the participant picker spans the panel, and only its result list scrolls', t => {
  globalThis.document = { createElement: tag => Object.assign(new FormNode(), { tag }) }
  t.after(() => { delete globalThis.document })
  const source = clone()
  source.reference.skaters.push(...picker.map(entry => ({ id: entry.id, label: entry.name })))
  const bundle = payloadOf(source)
  bundle.skaters = picker
  const cp = project(bundle).find(a => a.type === 'cp')
  const dialog = new FormNode()
  openForm(dialog, { index: { weeks: [{ code: bundle.week.code, dateStart: bundle.week.dateStart }] }, bundle,
    resources: bundle.resources, language: 'en', day: 0, editor: { dirty: false } }, 'update', cp)
  const box = dialog.nodes().find(n => n.className === 'wide roster')
  assert.ok(box, 'the picker is a full-width fieldset with the roster class')
  assert.equal(box.children.find(n => n.type === 'search').tag, 'input')
})
