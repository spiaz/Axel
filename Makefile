TEST_DB_PORT ?= 55433

test_compose = AXEL_DB_PORT=$(TEST_DB_PORT) docker compose -p axel-test

.PHONY: dev test reset-test

dev:
	docker compose -p axel-dev up -d --wait --wait-timeout 60

test:
	$(test_compose) up -d --wait --wait-timeout 60
	$(test_compose) exec -T db psql -X -v ON_ERROR_STOP=1 -U axel -d axel < tests/integration/smoke.sql

reset-test:
	$(test_compose) down --volumes
	$(test_compose) up -d --wait --wait-timeout 60
