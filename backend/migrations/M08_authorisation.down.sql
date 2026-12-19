-- Reverse of M08.
SET LOCAL ROLE axel_owner;
DROP TABLE axel.access_grant;
DROP TABLE axel.role_permission;
DROP TABLE axel.permission;
DROP TABLE axel.role;
DROP FUNCTION axel.check_role_permission();
DROP FUNCTION axel.check_access_grant();
