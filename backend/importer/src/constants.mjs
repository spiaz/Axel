// Versions, limits and pinned rules, in one place.

export const TOOL_VERSION = '0.2.0'
// Version of the mapping and verification rules. Change it with any rule.
export const RULE_VERSION = 'axel-import-rules-2'
export const PLAN_FORMAT = 'axel-plan-1'
export const ACCEPTANCE_FORMAT = 'axel-acceptance-1'
export const REPORT_FORMAT = 'axel-import-report-1'
export const CANONICAL_FORM = 'axel-canonical-1'
export const TEMPLATE_ITEM_FORMAT = 'axel-template-item-1'

// The importer's rules are qualified with exactly these planner modules.
export const PLANNER_MODULES = {
  'contract.js': '708423a491f8df9fc9e3d00b375cd8e590bed8dc6f2822942d0d99d3609a9034',
  'adapter.js': 'ebe2d1366047e023407771596b9283d43f5af81d1bc006d4cb1c1adebdf2b5b6',
  'working.mjs': '20eedbe79e0c0b5e874be9559eaa4d4ab7d0df62c24504cd583d7ed75943c6b4'
}

export const LIMITS = {
  fileBytes: 16 * 1024 * 1024,
  depth: 16,
  arrayItems: 10000,
  objectKeys: 32,
  stringUnits: 20000,
  values: 500000,
  findings: 100,
  // The planner's view repeats every reference entity in every week.
  weekReferences: 500000,
  // PostgreSQL refuses B-tree entries above about 2 700 bytes. Both limits stay
  // below it, also where an index joins several columns.
  identifierBytes: 500,
  sourceKeyBytes: 2500
}
// Reports are written by this tool or by the structure diagnostic.
export const REPORT_LIMITS = { ...LIMITS, objectKeys: 512 }

export const PURPOSES = ['initial', 'final']
// The schema has no `initial` snapshot purpose (S-04).
export const SNAPSHOT_PURPOSE = { initial: 'shadow', final: 'final' }

export const SYSTEM_ACCOUNT = '00000000-0000-4000-8000-000000000001'
export const LOGICAL_PATHS = { dataset: 'planner-dataset.json', working: 'planner-working.json' }

// T-12: letters whose case mapping was added in Unicode 16 (D29d INFO cases).
export const UNICODE_16_LETTERS = ['\ua7cb', '\u0264', '\u1c89', '\u1c8a']
