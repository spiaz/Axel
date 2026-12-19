// V6: comparison with a report of the separate read-only structure diagnostic
// (I-47). Our side is counted from the plan, the other side from the files by
// another program. Only figures and fixed names leave this module.
import { refuse } from './errors.mjs'
import { canonical } from './json.mjs'

const tally = values => {
  const out = {}
  for (const value of values) out[value] = (out[value] ?? 0) + 1
  return out
}
const count = (rows, test) => rows.filter(test).length

// name -> [our figure, how to read it in the diagnostic]
function figures(plan, formatVersion) {
  const t = plan.tables
  const source = report => report.embeddedSource
  const working = report => report.working
  const sources = new Map(t.source_activity.map(row => [row.source_key, row]))
  const copies = new Map(t.activity_copy_provenance.map(row => [row.activity_id, row]))
  const blocks = new Map(t.source_block.map(row => [JSON.stringify([row.source_week, row.block_key]), row]))
  const blockOf = row => blocks.get(JSON.stringify([row.source_week, row.source_block]))
  const placed = new Map(t.activity_version.map(row => [row.activity_id, row.planning_week]))
  const copied = (test, ...args) => count(t.activity, row => row.origin_source_activity === null && test(copies.get(row.activity_id), ...args))
  const states = column => tally(t.source_activity.map(row => row[column]))
  const effective = column => tally(t.activity_version.map(row => row[column]))
  const origins = { operational: 'participantItems', source: 'source', copied: 'copiedParticipants', none: 'none-available' }
  const list = {
    'format version': [formatVersion, r => working(r).version],
    'source weeks': [t.source_week.length, r => source(r).weeks.length],
    'source list states, coaches': [states('coach_list_state'), r => source(r).listStates.coaches],
    'source list states, groups': [states('group_list_state'), r => source(r).listStates.groups],
    'source list states, participants': [states('participant_list_state'), r => source(r).listStates.participants],
    'own interval absent': [count(t.source_activity, row => row.own_time_state === 'absent'), r => source(r).ownTimeStates.absent],
    'own interval unknown': [count(t.source_activity, row => row.own_time_state === 'unknown'), r => source(r).ownTimeStates.explicitUnknown],
    'own interval known': [count(t.source_activity, row => row.own_time_state === 'known'), r => source(r).ownTimeStates.known],
    'source participants with skater': [count(t.source_participant, row => row.skater !== null), r => source(r).participantShape.withSkaterId],
    'source participants without skater': [count(t.source_participant, row => row.skater === null), r => source(r).participantShape.withoutSkaterId],
    'candidate entries': [t.source_participant.reduce((n, row) => n + row.candidate_count, 0), r => source(r).participantShape.candidateEntries],
    'reference resources': [t.resource.length, r => source(r).reference.resources],
    'reference coaches': [t.coach.length, r => source(r).reference.coaches],
    'reference groups': [t.training_group.length, r => source(r).reference.groups],
    'reference skaters': [t.skater.length, r => source(r).reference.skaters],
    rows: [t.activity.length, r => working(r).rows],
    'primary rows': [count(t.activity, row => row.creation_kind === 'source'), r => working(r).provenance.sourcePrimary],
    'split parts': [count(t.activity, row => row.creation_kind === 'split_part'), r => working(r).provenance.splitParts],
    'week copies': [copied(copy => copy && copy.template_legacy_id === null), r => working(r).provenance.weekCopies],
    'template copies': [copied(copy => copy && copy.template_legacy_id !== null), r => working(r).provenance.templateCopies],
    'created or duplicated': [copied(copy => !copy), r => working(r).provenance.createdOrDuplicated],
    'copies with a deleted template': [count(t.activity_copy_provenance, row => row.template_legacy_id !== null && row.template === null),
      r => working(r).provenance.copiesWithDeletedTemplate],
    'rows moved from their origin week': [
      count(t.activity, row => row.origin_source_activity !== null && sources.get(row.origin_source_activity)?.source_week !== placed.get(row.activity_id)),
      r => working(r).provenance.rowsMovedFromTheirOriginWeek],
    cancelled: [count(t.activity_version, row => row.is_cancelled), r => working(r).lifecycle.cancelled],
    'individual time': [count(t.activity_version, row => row.time_mode === 'individual'), r => working(r).lifecycle.explicit],
    replaced: [count(t.activity_version, row => row.replaced_by !== null), r => working(r).lifecycle.replaced],
    'time sources': [effective('time_source'), r => working(r).times.derivedTimeSource],
    comments: [count(t.activity_version, row => row.comment !== ''), r => working(r).comments.nonEmpty],
    'list states, coaches': [effective('coach_list_state'), r => working(r).effectiveListStates.coaches],
    'list states, groups': [effective('group_list_state'), r => working(r).effectiveListStates.groups],
    'list states, participants': [effective('participant_list_state'), r => working(r).participants.effectiveState],
    'participant origins': [
      tally(t.activity_version.map(row => (row.participant_origin === 'copied' && row.participant_list_state === 'absent' ? 'none-available' : origins[row.participant_origin]))),
      r => working(r).participants.effectiveSource],
    drafts: [count(t.planning_week, row => row.week_origin === 'planner_draft'), r => working(r).drafts.length],
    templates: [t.template.length, r => working(r).templates.count],
    'template items': [t.template.map(row => count(t.template_item, item => item.template_id === row.template_id)), r => working(r).templates.itemsPerTemplate]
  }
  t.source_week.forEach((week, w) => {
    const own = t.source_block.filter(row => row.source_week === week.week_code)
    const held = t.source_activity.filter(row => row.source_week === week.week_code)
    const at = read => r => read(source(r).weeks[w] ?? {})
    list[`week ${w + 1}, start`] = [week.date_start, at(entry => entry.dateStart)]
    list[`week ${w + 1}, blocks`] = [own.length, at(entry => entry.blocks)]
    list[`week ${w + 1}, activities`] = [held.length, at(entry => entry.activities)]
    list[`week ${w + 1}, alternate blocks`] = [count(own, row => row.is_alternate), at(entry => entry.alternateBlocks)]
    list[`week ${w + 1}, activities in alternate blocks`] = [count(held, row => blockOf(row)?.is_alternate), at(entry => entry.activitiesInAlternateBlocks)]
    list[`week ${w + 1}, blocks with unknown time`] = [count(own, row => row.start_min === null), at(entry => entry.blocksWithUnknownTime)]
  })
  t.planning_week.filter(row => row.week_origin === 'planner_draft').forEach((week, d) => {
    const at = read => r => read(working(r).drafts[d] ?? {})
    list[`draft ${d + 1}, start`] = [week.date_start, at(entry => entry.dateStart)]
    list[`draft ${d + 1}, rows`] = [count(t.activity_version, row => row.planning_week === week.week_code), at(entry => entry.rowsInWeek)]
  })
  return list
}

// Returns { compared, differences: names, sameFiles }.
export function compareDiagnostic(report, plan, formatVersion, files) {
  const list = figures(plan, formatVersion)
  let sameFiles
  const differing = []
  try {
    if (!/^axel-remote-structure-check\/[0-9.]+$/.test(report.tool)) refuse('diagnostic-not-recognised', 'diagnostic')
    sameFiles = report.files.source.sha256 === files.dataset.sha256 && report.files.working.sha256 === files.working.sha256
    for (const [name, [ours, read]] of Object.entries(list)) {
      if (canonical(read(report) ?? null) !== canonical(ours)) differing.push(name)
    }
    return { compared: Object.keys(list).length, differences: differing, sameFiles, passed: report.integrity.allPass === true }
  } catch (error) {
    if (error.name === 'Refusal') throw error
    return refuse('diagnostic-not-recognised', 'diagnostic')
  }
}
