// Synthetic source for the optional PDF qualification. Every value is invented.
// Accents are deliberate: they must survive into the PDF text layer. Skater labels carry a
// family name on purpose, so the recipe can prove it never reaches a sheet.
// Every group session has at least one coach: in the group view a coach-less line would read
// exactly like the lane title and could not be told apart in the extracted text.
const block = (id, day, start, end, resource, activities) =>
  ({ id, day, start, end, resource_id: resource, source_cell: 'CELL-' + id, alternate_yodli_column: false, activities })
const lesson = (groups, coaches) => ({ type: 'group_or_off_ice', group_ids: groups, coach_ids: coaches, subtype: null })
const cp = (coaches, participants) => ({ type: 'cp', coach_ids: coaches, participants })

export const source = {
  classification: 'synthetic',
  extractionVersion: 'qual-1',
  reference: {
    resources: [
      { id: 'RES-N', name: 'Patinoire Nord', kind: 'ice' },
      { id: 'RES-S', name: 'Patinoire Sud', kind: 'ice' },
      { id: 'RES-T', name: 'Studio Éclair', kind: 'off_ice' }
    ],
    coaches: [
      { id: 'COA-1', label: 'Zoé Étoile' },
      { id: 'COA-2', label: 'Hélène Lune' },
      { id: 'COA-3', label: 'Noël Brume' }
    ],
    skaters: [
      { id: 'SKA-1', label: 'Élodie Martin' },
      { id: 'SKA-2', label: 'Océane Dubois' },
      { id: 'SKA-3', label: 'Renée Gagné' }
    ],
    groups: [
      { id: 'GRP-1', name: 'Étoiles filantes', division: 'DIV-Q', packages: [], slots: [] },
      { id: 'GRP-2', name: 'Comètes & Co', division: 'DIV-Q', packages: [], slots: [] },
      { id: 'GRP-3', name: 'Aurores', division: 'DIV-Q', packages: [], slots: [] }
    ]
  },
  schedules: [{
    schema_version: 1, season: '2032-2033', section: 'SYNTHETIC', classification: 'synthetic',
    timezone: 'Europe/Zurich', day_index: 'Monday=0 to Sunday=6', week: 'SYN-Q', date_start: '2032-03-01',
    blocks: [
      block('Q1', 0, '09:00', '10:00', 'RES-N', [lesson(['GRP-1', 'GRP-2'], ['COA-1', 'COA-2'])]),
      block('Q2', 0, '10:00', '11:00', 'RES-S', [lesson(['GRP-1'], ['COA-1'])]),
      block('Q3', 0, '11:00', '11:45', 'RES-T', [lesson(['GRP-2'], ['COA-3'])]),
      block('Q4', 1, '09:00', '09:45', 'RES-N', [lesson(['GRP-3'], ['COA-2'])]),
      // Individual, semi-private, unknown and free private lessons: nothing is inferred.
      block('Q5', 1, '14:00', '14:30', 'RES-S', [cp(['COA-1'], [{ skater_id: 'SKA-1', status: 'listed' }])]),
      block('Q6', 1, '15:00', '15:30', 'RES-S', [cp(['COA-2'], [{ skater_id: 'SKA-2', status: 'listed' }, { skater_id: 'SKA-3', status: 'listed' }])]),
      block('Q7', 2, '16:00', '16:30', 'RES-T', [cp(['COA-3'], [])]),
      block('Q8', 2, '17:00', '17:30', 'RES-T', [cp(['COA-1'], [{ skater_id: null, status: 'free' }])]),
      block('Q9', 3, '09:00', '10:00', 'RES-N', [lesson(['GRP-1', 'GRP-3'], ['COA-1'])]),
      block('Q10', 4, '12:00', '12:45', 'RES-T', [{ type: 'autonomy', group_ids: [], coach_ids: ['COA-3'] }])
    ]
  }]
}
