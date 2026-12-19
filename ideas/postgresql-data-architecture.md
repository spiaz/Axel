# PostgreSQL data architecture and migration approach

**Status:** Proposal for discussion and explicit approval — Sébastien Edmé, 18 December 2026.

## Context

The Planner demonstrator is now being evaluated by a club user under real working conditions.

While continuing to improve its usability, preparatory work has started to transition from JSON-based persistence to a relational PostgreSQL database.

This proposal complements the [managed serverless architecture](managed-serverless.md) and [observability](observability.md) proposals submitted by Stefano in PR #17.

## Proposed architectural principles

- PostgreSQL as the authoritative source of planning data.
- Clear separation between imported source data and operational planning data.
- Stable identifiers, explicit data relationships and traceable changes.
- Explicit planning lifecycle: draft, validated, published and archived.
- Preservation of previously published revisions, subject to an agreed retention policy.
- Transactional business operations and optimistic concurrency control.
- Server-side authorization, with appropriate access boundaries for coaches, staff and, eventually, skaters and families.
- A documented, versioned interface allowing Glisse to retrieve relevant planning information without depending directly on the database schema.
- Progressive migration, with qualified backups, integrity checks and explicit rollback procedures.
- Versioned SQL migrations and reproducible integration tests using synthetic data.

## Current development status

- An initial audit of the existing data structures and persistence mechanisms has been completed.
- A logical relational model has been developed and subjected to several independent review iterations.
- Initial SQL migrations have been drafted but have not yet been executed or qualified.
- Qualification will initially take place exclusively in a disposable local PostgreSQL environment using synthetic data.

The operational Planner demonstrator remains unchanged by this database development work.

## Compatibility with the managed serverless proposal

The intention is to establish a data architecture that does not unnecessarily constrain subsequent deployment decisions.

The following choices remain open:

- Managed versus self-hosted Supabase.
- Backend runtime and execution model.
- Authentication provider.
- Implementation of the application API.
- Monitoring and operational responsibilities.

The proposed relational model, transactional guarantees and migration procedures are intended to remain applicable regardless of these choices.

## Requested approval

Before proceeding beyond local schema qualification, explicit agreement is requested on the architectural principles and migration approach described above.

This approval would not constitute acceptance of the detailed relational schema, a production deployment decision or authorization to migrate real club data.

The detailed database model and its qualification results can be submitted separately for technical review.

Comments, concerns and alternative recommendations are welcome.
