# Lightweight observability and AI-assisted operations

**Status:** Proposal for discussion — Stefano Piazza, 18 December 2026. Not an approved architecture or operational commitment.

## Goal

Detect actionable problems without requiring volunteers to watch dashboards or maintain monitoring servers. Initially, Stefano and Sébastien would be the proposed operational contacts, subject to agreement. The club should be able to take over the process later.

## Proposed approach

- Start with native Supabase Logs for application, API and database diagnostics. Check the chosen plan's log retention; a short retention window may be inadequate for volunteer support.
- Evaluate an external managed uptime monitor such as UptimeRobot for the Glisse and Planner frontends and a lightweight backend health endpoint. Start with email alerts and optionally push notifications; verify plan limits and recipient support. Keep health responses free of personal data and internal infrastructure details.
- Distinguish availability failures from application failures. A healthy endpoint does not prove a planning publication succeeded. Add alerts for unexpected publication failures, repeated errors, failed deployments and relevant backup failures.
- Consider managed error tracking (e.g. Sentry) only if built-in logs and basic monitoring prove insufficient. Avoid self-hosted monitoring services and enterprise-scale observability stacks for the POC.
- Use actionable alerts, deduplication, reasonable thresholds, severity levels and a short runbook. No expectation of continuous dashboard watching or 24/7 on-call coverage; agree on ownership, response expectations and escalation.

## AI-assisted incident handling

Design structured alerts so they can be consumed by humans or delegated to a coding agent:

- Component, environment, timestamp, severity, error category, request/correlation ID and deployed revision.
- A reference to authorized diagnostic logs and a concise description of the observed symptom.
- No athlete names, personal data, authentication tokens, secrets, request bodies or private operational identifiers in alerts sent outside the authorized system.

Potential future workflow:

1. Monitor detects an actionable incident and notifies the responsible contacts.
2. A structured, sanitized incident may be routed into a GitHub issue (or another approved incident destination).
3. An authorized AI agent can inspect the relevant code and appropriately scoped diagnostics, propose a root cause, add tests and prepare a pull request.
4. Human reviewers approve any production change. Do not grant the agent unrestricted production access or automatic deployment authority.

The repository is public: no sensitive logs, private endpoints or raw incident payloads may be posted there. Keep sensitive diagnostics in access-controlled systems and use only sanitized summaries in public issues.

## Validation and follow-up

- Agree with the club on contacts, permissions, incident handling, privacy and notification routing; confirm the external monitoring service's terms.
- Test that an outage produces a useful notification and recovery notice, that a failed publication can be diagnosed, and that noisy or duplicate events do not overwhelm recipients.
- Test the AI handoff using a synthetic incident before automating it.
- Start with the minimum viable monitoring, then add tooling only when evidence justifies it. No monitoring provider or paid plan is selected yet.

Related: [managed serverless architecture](managed-serverless.md).
