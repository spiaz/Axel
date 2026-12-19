-- Reverse of M09.
SET LOCAL ROLE axel_owner;
DROP FUNCTION axel.save_attempt_outcome(uuid, uuid, uuid);
DROP TABLE axel.command_log;
DROP TABLE axel.workspace_command;
DROP TABLE axel.edit_workspace;
DROP TABLE axel.retention_policy;
DROP FUNCTION axel.check_command_log_attempt();
DROP FUNCTION axel.set_outcome_section();
DROP FUNCTION axel.guard_workspace_command();
DROP FUNCTION axel.check_workspace_saved();
DROP FUNCTION axel.guard_edit_workspace();
DROP FUNCTION axel.workspace_purge_allowed(uuid);
DROP FUNCTION axel.lock_workspace_status(uuid);
