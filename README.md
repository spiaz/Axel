# Axel

Axel is the monorepo for the Glisse v2 proof of concept.

| Path | Purpose |
| --- | --- |
| `apps/glisse/` | Frontend for families and skaters to view the published schedule |
| `apps/planner/` | Frontend for staff to prepare and publish the schedule |
| `backend/` | Shared Axel API and its database migrations |
| `specs/` | Functional specifications organized by feature |
| `tests/integration/` | Tests that exercise the local stack |
| `compose.yaml` | Entry point for local development and testing |

The [standalone Planner demonstrator](apps/planner/mocks/planner-dataset/README.md#local-synthetic-quick-start) has its own synthetic quick start.

## Local development

From the repository root, with Docker running, Docker Compose V2 and Make installed:

```sh
make dev          # Start the development database and wait until it is ready
make test         # Start the isolated test database and run the SQL smoke test
make reset-test   # Delete and recreate only the local test database volume
```

The initial Compose stack runs PostgreSQL 16 as a provisional local baseline.
Supabase Auth and the application services will be added as their implementation begins.
The first run pulls the PostgreSQL image if it is missing. The local stack then
runs with only local configuration and synthetic test data.

| Compose project | Host address | Database |
| --- | --- | --- |
| `axel-dev` | `127.0.0.1:55432` | `axel` |
| `axel-test` | `127.0.0.1:55433` | `axel` |

Both databases use the local-only credentials `axel` / `axel-local` and have
separate volumes. From another service in the same Compose project, use
`db:5432`. To change the development port, copy `.env.example` to `.env` and
edit it. To change the test port, pass `TEST_DB_PORT=<port>` to either Make target
that starts the test database.

To stop the containers and keep their data:

```sh
docker compose -p axel-dev down
docker compose -p axel-test down
```

## Deployment layout

Each application directory is the home for its own deployment configuration.
Glisse and Planner will run on Cloudflare for the POC. Axel's backend is
planned for the club's infrastructure alongside its self-hosted Supabase
environment. See the [deployment baseline](specs/deployment-baseline.md) for
the qualified integration environment and open deployment decisions. The
root Compose file is for local development and tests.
