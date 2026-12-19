-- Read-only prerequisite report. Run as the prospective migration role.
SELECT current_setting('server_version_num')::int BETWEEN 160000 AND 179999 AS tested_version,
       EXISTS (SELECT FROM pg_collation WHERE collname = 'und-x-icu' AND collprovider = 'i') AS has_icu,
       has_function_privilege(current_user, 'pg_catalog.pg_control_system()', 'EXECUTE') AS can_check_cluster,
       (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS runner_superuser,
       EXISTS (SELECT FROM pg_available_extensions WHERE name = 'btree_gist') AS optional_btree_gist;
