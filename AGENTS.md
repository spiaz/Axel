# Working on Axel

- Look in `specs/` for the feature specification and acceptance criteria.
  Keep a single specification for a feature that crosses applications.
- Place changes in `apps/glisse/`, `apps/planner/` or `backend/` according to
  ownership. Keep each application's Dockerfile and deployment configuration
  with that application. Put cross-service checks in `tests/integration/`.
- Run `make dev` to start local dependencies, `make test` to verify the local
  test stack, and `make reset-test` if the disposable test volume needs to be
  recreated. See the root README for ports and prerequisites.
- Keep tests runnable from a clean checkout with local services and synthetic
  data. Use the dedicated test project for integration tests and resets.
- Keep migrations under `backend/` and verify them against the local test
  database before applying them to a hosted environment.
- If a service uses Python, create its virtual environment as `.venv` inside
  the service directory and keep its dependency manifest and lockfile there.
