# Deployment baseline — Q11

Status: Supabase integration environment qualified on 2026-12-13. This document records observed results and proposed deployment choices, not an approved production architecture. Operational identifiers, private addresses, credentials and backup locations are deliberately omitted from this public repository.

## Architecture

- Glisse and Planner frontends: use Cloudflare for POC hosting. Frontend deployment configuration and authentication integration remain open.
- Shared Axel API: self-hosted alongside Supabase; runtime, container layout and release process remain open.
- Supabase: dedicated Linux VM running the self-hosted Docker Compose stack. Access currently restricted to a private encrypted overlay network and localhost. No public application endpoint has been qualified.
- Development: a separate Linux VM is proposed for remote development, local Compose projects and disposable tests. Do not use the qualified integration database as a resettable development database.

## Qualified integration baseline

| Component | Observed baseline |
| --- | --- |
| OS | Debian 13.8 (initial installation baseline) |
| Docker Engine | 29.10.1 (initial installation baseline) |
| Compose | Docker Compose, upstream stack plus local deployment override |
| VM | x86-64, 80 GiB virtual disk; CPU and memory allocation to be reconfirmed |
| PostgreSQL | 17.6 |
| Supabase Auth / GoTrue | v2.199.0 |
| Gateway | Envoy, RBAC enabled |
| Supavisor | Session and transaction pooling |
| Studio | Self-hosted dashboard |
| Storage / PostgREST / Realtime / Edge Runtime | Included; exact image tags to be captured in a sanitised version manifest |

The stack contained 11 running containers during qualification.

## Software version parity

Run the same versions of shared software in local development, test/CI
and deployment wherever that software is used. Use the qualified
PostgreSQL 17.6 build as the initial target for the current integration
baseline. Apply the same rule to Supabase services, application runtimes,
and other shared service dependencies. Record versions in a sanitised
manifest and pin container image tags or digests and application
dependencies in their respective configuration and lockfiles.

The repository's local Compose stack still uses PostgreSQL 16. Capture
the deployment image manifest and apply the approved pins to local and
CI configuration. Test upgrades before rolling the new versions out.

## Connection contract

| Interface | Port | Current scope |
| --- | --- | --- |
| Gateway HTTP (Studio and Supabase APIs) | 8000 | Localhost and private overlay |
| Supavisor session | 5432 | Localhost and private overlay |
| Supavisor transaction | 6543 | Host loopback only; also reachable within the Docker network |
| PostgreSQL native | 5432 | Internal Docker network |

Use configurable endpoint URLs and runtime-injected credentials. For remote SQL use the session pooler with the configured tenant-qualified database username. Do not assume the transaction pooler is externally reachable. Restrict privileged database and service-role credentials to trusted backend/maintenance tasks. Never embed privileged keys in frontends. Both legacy JWT API keys and newer publishable/secret API keys are configured; the supplied Edge Function example requires the newer key format.

The private HTTP access path is protected by the encrypted overlay, not public HTTPS. A production or externally hosted frontend requires an agreed HTTPS API endpoint, authentication redirect URLs, CORS policy and access controls. Studio and database maintenance ports should remain private. Do not publish the current gateway wholesale without reviewing route exposure.

## Qualification evidence — A13

| Check | Result |
| --- | --- |
| PostgreSQL native and Supavisor session | PASS, including remote authenticated read-only SQL |
| Supavisor transaction | PASS inside Docker; remote port deliberately not exposed |
| Studio | PASS, remote login and SQL/Table/Auth/Storage views |
| Gateway RBAC | PASS for tested routes: anonymous OpenAPI root denied; service-role OpenAPI allowed; application REST routed correctly |
| Auth | PASS, two synthetic users; password login returned access and refresh tokens |
| PostgREST and RLS | PASS, each user saw only own row; anonymous read denied; all seven write/negative tests passed (own insert/update/delete, foreign insert, ownership transfer, foreign update/delete) |
| Storage | PASS, private bucket, privileged upload/download/delete, matching SHA-256, anonymous retrieval denied in test |
| Realtime | PASS, remote WebSocket join and broadcast between independent clients |
| Edge Functions | PASS, example hello returned HTTP 200 with publishable key |
| Cleanup | PASS, zero auth users, storage buckets, storage objects and public tables/views after removing synthetic fixtures |

Remaining tests: actual Axel role and family access policies, Storage user-level policies, private Realtime channels and PostgreSQL change subscriptions, production HTTPS/browser integration, account recovery and real mail delivery. The example tests do not certify the security of future application code.

## Recovery — A14

- Pre-installation, pre-functional-test and qualified post-cleanup VM snapshots exist.
- Final qualified VM backup completed successfully on 2026-12-13, with guest filesystem freeze/thaw. Backup archive presence was checked; VM remained running.
- Snapshots are not included in the VM backup. Backup completion and inventory checks do not establish recoverability: an isolated restore exercise remains open.
- Before real data: define database-aware backups, off-host protection, retention, recovery objectives, migration rollback and responsible operators. Keep credentials and personal records out of Git.
- Do not reset the integration database through local development Make targets.

## Proposed development workflow

A separate Debian 13 development VM (initial proposal: 4 vCPU, 8 GiB RAM, 60 GiB disk, subject to host capacity) accessed through VS Code Remote SSH over the private overlay. Git, Docker Compose, Make and optional Codex/Claude Code CLI run on that VM; the editor UI runs on the workstation. Use separate branches/worktrees when agents work concurrently. Keep dev and test Compose projects isolated, synthetic fixtures only, and migrations under version control. Test locally before applying reviewed migrations to the integration environment. Production remains a separate future environment.

## Open decisions

- Capture the installed image versions/digests and runtime resource allocations. Apply the shared version baseline to local development and CI.
- Choose API runtime, application dependencies, deployment layout, endpoint URLs and release/migration workflow.
- Define public HTTPS routing and frontend integration without exposing administration surfaces.
- Confirm backup/restore procedure, support ownership, capacity, maintenance and transfer to the club.
- Validate the proposed development VM and confirm host resource availability before provisioning.

This document supplements Q11 in the decision register and the deployment section of the root README. It does not modify the runtime stack or supersede the functional review.
