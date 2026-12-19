-- Reverse of M10: privileges, guards and views.
SET LOCAL ROLE axel_owner;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA axel FROM axel_app, axel_import;
REVOKE ALL ON ALL TABLES IN SCHEMA axel FROM axel_app, axel_import;
REVOKE SELECT (source_file_id, sha256, byte_size, media_type, first_seen_at) ON axel.source_file FROM axel_app;
REVOKE UPDATE (status, finished_at, report) ON axel.import_batch FROM axel_import;
REVOKE USAGE ON SCHEMA axel FROM axel_app, axel_import;

DROP TRIGGER access_grant_update_tg ON axel.access_grant;
DROP TRIGGER external_identity_update_tg ON axel.external_identity;
DROP FUNCTION axel.guard_revocation_update();
DROP TRIGGER template_update_tg ON axel.template;
DROP FUNCTION axel.guard_template_update();
DROP TRIGGER import_batch_update_tg ON axel.import_batch;
DROP FUNCTION axel.guard_import_batch_update();

DO $guards$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['source_file', 'import_batch_file', 'extraction', 'source_week', 'source_block', 'source_activity',
    'source_participant', 'operational_snapshot', 'legacy_identifier', 'activity', 'activity_copy_provenance',
    'planning_week', 'template_item', 'command_log'] LOOP
    EXECUTE format('DROP TRIGGER %I ON axel.%I', t || '_immutable_tg', t);
    EXECUTE format('DROP TRIGGER %I ON axel.%I', t || '_truncate_tg', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['import_batch', 'planning_revision', 'template', 'account', 'external_identity', 'access_grant'] LOOP
    EXECUTE format('DROP TRIGGER %I ON axel.%I', t || '_no_delete_tg', t);
    EXECUTE format('DROP TRIGGER %I ON axel.%I', t || '_truncate_tg', t);
  END LOOP;
END
$guards$;

DROP VIEW axel.week_projection;
DROP VIEW axel.source_week_summary;
DROP VIEW axel.source_uncertainty;
DROP VIEW axel.source_activity_window;
