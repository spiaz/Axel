// Synthetic fixture. Every value is invented. Keys and types mirror the
// documented private schedule and reference layout, so the same
// normaliser handles the private dataset without a separate code path.
// Times are "HH:MM" strings, as in the source. Reference lists are arrays.
export const fixture = {
  classification: 'synthetic',
  extractionVersion: 'demo-1',
  reference: {
    resources: [
      { id: 'RES-N', name: 'Rink North', kind: 'ice' },
      { id: 'RES-S', name: 'Rink South', kind: 'ice' },
      { id: 'RES-T', name: 'Studio', kind: 'off_ice' },
      { id: 'RES-L', name: 'Motion Lab', kind: 'off_ice' },
      { id: 'RES-X', name: 'Unused room', kind: 'off_ice' }
    ],
    coaches: [
      { id: 'COA-1', label: 'Coach Sun' },
      { id: 'COA-2', label: 'Coach Moon' },
      { id: 'COA-9', label: 'Coach Unused' }
    ],
    skaters: [
      { id: 'SKA-1', label: 'Synthetic Skater' },
      { id: 'SKA-9', label: 'Unused Skater' }
    ],
    groups: [
      { id: 'GRP-1', name: 'Comets', division: 'DIV-SYN', packages: ['PKG-SYN'], slots: ['SLOT-SYN'] },
      { id: 'GRP-2', name: 'Stars <b>&</b>', division: 'DIV-SYN', packages: [], slots: [] },
      { id: 'GRP-9', name: 'Unused group', division: 'DIV-SYN', packages: [], slots: [] }
    ]
  },
  schedules: [
    {
      schema_version: 1,
      season: '2032-2033',
      section: 'SYNTHETIC',
      classification: 'synthetic',
      timezone: 'Europe/Zurich',
      day_index: 'Monday=0 to Sunday=6',
      week: 'SYN-A',
      date_start: '2032-03-01',
      blocks: [
        { id: 'W1-1', day: 0, start: '09:00', end: '10:00', resource_id: 'RES-N', source_cell: 'A1',
          alternate_yodli_column: false, scope_review: true,
          activities: [
            { type: 'group_or_off_ice', group_ids: ['GRP-1', 'GRP-2'], coach_ids: ['COA-1', 'COA-2'],
              assignment_granularity: 'shared_block', subtype: null, status: 'listed' },
            { type: 'cp', coach_ids: ['COA-1'], participants: [{ skater_id: 'SKA-1', status: 'listed' }, { skater_id: null, status: 'ambiguous' }], status: 'unspecified' }
          ] },
        { id: 'W1-2', day: 0, start: '10:00', end: '10:45', resource_id: 'RES-N', source_cell: 'A2',
          alternate_yodli_column: false,
          activities: [
            { type: 'group_or_off_ice', group_ids: ['GRP-2'], coach_ids: ['COA-1'], subtype: 'hip_hop' }
          ] },
        { id: 'W1-3', day: 0, start: '09:30', end: '10:30', resource_id: 'RES-S', source_cell: 'B1',
          alternate_yodli_column: true,
          activities: [
            { type: 'group_or_off_ice', group_ids: ['GRP-1'], coach_ids: ['COA-2'], subtype: 'gym' }
          ] },
        { id: 'W1-4', day: 0, start: '09:00', end: '09:30', resource_id: 'RES-T', source_cell: 'C1',
          alternate_yodli_column: false,
          activities: [
            { type: 'autonomy', group_ids: ['GRP-1'], coach_ids: [] }
          ] },
        { id: 'W1-5', day: 1, start: '09:00', end: '10:00', resource_id: 'RES-N', source_cell: 'A3',
          alternate_yodli_column: false,
          activities: [
            { type: 'group_or_off_ice', group_ids: ['GRP-1'], coach_ids: ['COA-1'], subtype: null }
          ] },
        { id: 'W1-6', day: 1, start: null, end: null, resource_id: 'RES-T', source_cell: 'C2',
          alternate_yodli_column: false,
          activities: [
            { type: 'unspecified', coach_ids: null, group_ids: null, participants: [] }
          ] }
      ]
    },
    {
      schema_version: 1,
      section: 'SYNTHETIC',
      day_index: '0=Monday, 6=Sunday',
      season: '2032-2033',
      timezone: 'Europe/Zurich',
      classification: 'synthetic',
      week: 'SYN-B',
      date_start: '2032-03-08',
      blocks: [
        { id: 'W2-1', day: 0, start: '09:00', end: '10:00', resource_id: 'RES-L', source_cell: 'D1',
          alternate_yodli_column: false,
          activities: [
            { type: 'group_or_off_ice', group_ids: ['GRP-2'], coach_ids: ['COA-2'], subtype: null }
          ] },
        { id: 'W2-2', day: 0, start: '10:00', end: '10:10', resource_id: 'RES-L', source_cell: 'D2',
          alternate_yodli_column: false,
          activities: [
            { type: 'group_or_off_ice', group_ids: ['GRP-7'], coach_ids: [], group_reference_unresolved: true }
          ] },
        { id: 'W2-3', day: 2, start: '12:00', end: '13:00', resource_id: 'RES-S', source_cell: 'E1',
          alternate_yodli_column: false,
          activities: [
            { type: 'group_or_off_ice', start: '12:05', end: '12:15', group_ids: ['GRP-1', 'GRP-2'], coach_ids: ['COA-1', 'COA-2'] }
          ] }
      ]
    }
  ]
}
