-- Verify that the configured test role can connect and write.
BEGIN;
CREATE TEMP TABLE axel_smoke (id integer PRIMARY KEY);
INSERT INTO axel_smoke (id) VALUES (1);
ROLLBACK;
