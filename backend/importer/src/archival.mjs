// What a future apply must archive and record besides the semantic plan (I-59).
// Kept apart, so that byte-level differences never change the semantic hash.
import { LOGICAL_PATHS, SNAPSHOT_PURPOSE } from './constants.mjs'

export function buildArchival({ files, document, purpose }) {
  const names = ['dataset', 'working']
  const roles = { dataset: 'planning_extraction', working: 'planning_working' }
  return {
    source_file: names.map(name => ({ sha256: files[name].sha256, byte_size: files[name].byteSize, media_type: 'application/json' })),
    import_batch_file: names.map(name => ({ source_file: files[name].sha256, role: roles[name], logical_path: LOGICAL_PATHS[name] })),
    operational_snapshot: [{
      source_file: files.working.sha256, format_version: document.version, embedded_equals_reference_file: true,
      row_count: document.activities.length, draft_count: document.drafts?.length ?? 0, template_count: document.templates?.length ?? 0,
      purpose: SNAPSHOT_PURPOSE[purpose]
    }],
    import_batch: [{ mode: 'applied', purpose }]
  }
}
