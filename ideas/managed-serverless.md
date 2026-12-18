# Managed serverless architecture

**Status:** Proposal for discussion — Stefano Piazza, 18 December 2026. Not an approved architecture decision; the [current deployment baseline](../specs/deployment-baseline.md) remains unchanged.

## Motivation

Optimize Axel for long-term maintainability and handover to the club. The goal is to eliminate infrastructure that club volunteers must patch, restart, back up or recover themselves, rather than to optimize for large-scale traffic. A predictable managed-service bill may be preferable to ongoing operational effort.

## Proposed direction

- Keep Glisse and Planner as statically hosted frontends on Cloudflare.
- Evaluate Supabase Cloud for managed PostgreSQL, authentication, data APIs and Edge Functions. The POC may first exercise the same function-based design on the existing self-hosted integration stack; that would not eliminate server maintenance.
- Use native Supabase capabilities for straightforward authenticated data access; enforce row-level and operation-level permissions, especially for family and skater data.
- Use independent, cohesive TypeScript Edge Functions for business operations (e.g. validating and publishing a planning revision). There is no need for a continuously running custom application server if these functions cover the requirements.
- Prefer small, testable modules and clear contracts. Do not split one atomic business operation into distributed calls. Keep transactional writes, concurrency control, integrity constraints and idempotent publication in PostgreSQL.
- Use GitHub for code, migrations, tests and automated deployments. Preserve version parity and isolated synthetic test environments.

## Impact on the current prototype

The Planner dataset mock currently uses a Node HTTP server (`server.mjs`), file-based working data (`working.mjs`), a fetch boundary (`loader.js`) and temporary access codes. Replace these infrastructure boundaries in the real application with Edge Functions and/or Supabase APIs, PostgreSQL persistence and Supabase Auth. Reuse applicable domain validation and UI behavior; keep the mock available as a reference. The final backend runtime has not yet been selected.

## Trade-offs discussed

- Multiple functions are manageable with strong contracts and automation, including AI-assisted maintenance. Runtime coupling and failure modes still matter.
- Transactions and authorization are essential in either architecture; serverless does not remove the need for concurrency, RLS and negative authorization tests.
- Accept reasonable Supabase dependence in exchange for simplicity; avoid speculative portability layers. PostgreSQL and the self-hosted Supabase option provide potential exit paths. Moving accounts and data would still require work.
- Managed service limits, costs, outages, data residency and privacy obligations remain relevant. Validate them before using real club data.

## Next steps / open questions

- Compare managed and self-hosted costs, support, backup/restore, data location and ownership; confirm the club's requirements.
- Prototype one authenticated read and one transactional publication operation with synthetic data; validate local, CI and deployment workflows.
- Test function resource limits, race conditions, duplicate retries, RLS and role boundaries. The hosted free tier is a plausible POC option, not a production commitment.
- Agree on the production plan, access policy, migration/release approach and operational ownership with the team before changing the deployment baseline.
- Treat [observability and AI-assisted operations](observability.md) as a complementary proposal.

No code or deployment changes are authorized by this proposal.
