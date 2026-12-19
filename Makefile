TEST_DB_PORT ?= 55433

test_compose = AXEL_DB_PORT=$(TEST_DB_PORT) docker compose -p axel-test

.PHONY: dev test reset-test db-qualify db-qualify-pg17

dev:
	docker compose -p axel-dev up -d --wait --wait-timeout 60

test:
	$(test_compose) up -d --wait --wait-timeout 60
	$(test_compose) exec -T db psql -X -v ON_ERROR_STOP=1 -U axel -d axel < tests/integration/smoke.sql

reset-test:
	$(test_compose) down --volumes
	$(test_compose) up -d --wait --wait-timeout 60

# D29d schema qualification on the disposable axel-test database (synthetic
# data only). Applies, checks and reverts every migration; see
# backend/migrations/README.md. Leaves the schema reverted.
db-qualify:
	$(test_compose) up -d --wait --wait-timeout 60
	TEST_DB_PORT=$(TEST_DB_PORT) tests/integration/db/run.sh pg16

# Same qualification on a throwaway PostgreSQL 17 container, only if a
# postgres:17 image is already present locally (nothing is pulled).
db-qualify-pg17:
	tests/integration/db/run.sh pg17
