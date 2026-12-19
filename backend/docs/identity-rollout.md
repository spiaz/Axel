# Linking identities after M10

M11 introduces a stable person ID per organisation. A coach can also be a
skater. One human login can link to one person per organisation. A person
can start with just a profile or just a human account. Provider identifiers
remain on external_identity. Display labels stay with the profiles.

Start empty. Resolve links only with verified evidence, never by matching
names. Adding a link leaves existing IDs, schedules and historical references
intact. The importer has no identity evidence and creates no links. There is
no new people directory, membership inference or family model. Group
membership stays deferred. Reverting M11 locally loses the links only.

## Supabase compatibility

Run [the read-only checks](../checks/hosting.sql) as the intended migration
role on a disposable integration database. Use a direct connection. Successful
PostgreSQL tests alone do not qualify a hosted target.

- The existing bootstrap requires pg_control_system() and the runner expects
  a cluster superuser for role setup. Supabase's managed postgres role has
  restricted privileges. A false result for either prerequisite blocks using
  this runner unchanged. Qualify a provider-specific bootstrap separately.
  Do not weaken the installation marker or grant superuser to a runtime.
- Check PostgreSQL 16 or 17 and ICU. btree_gist is optional because M03
  has a tested trigger fallback. Verify extension schema and search path.
- Keep axel and axel_migration outside exposed Data API schemas. M11 enables
  RLS with no policies and gives neither runtime role access to identity links.
  Verify default grants and API role isolation before using any real records.
  No change here authorizes consumers to read or write planning tables.
- Rehearse a forward upgrade on a copy and check profile counts, zero initial
  links, historical references and restoration before any cutover.

See [Supabase roles](https://supabase.com/docs/guides/database/postgres/roles)
and [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).
