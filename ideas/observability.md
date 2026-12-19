# Lightweight observability and AI-assisted operations

**Status:** Proposal for discussion — Stefano Piazza, 18 December 2026 (revised 19 December 2026). Not an approved architecture or operational commitment.

## Goal

Detect actionable problems without requiring volunteers to watch dashboards or maintain monitoring servers. Initially, Stefano and Sébastien would be the proposed operational contacts, subject to agreement. The club should be able to take over the process later.

## Proposed approach

- Start with native Supabase Logs for application, API and database diagnostics. Confirm retention and access for the chosen deployment; the hosted free plan currently retains API and database logs for one day. Do not introduce a separate logging platform initially.
- Use UptimeRobot as the preferred candidate for availability monitoring of the Glisse and Planner frontends and a lightweight backend health endpoint. Verify the free plan limits, Telegram integration and suitability for the chosen deployment before enabling it. Keep health responses free of personal data and internal infrastructure details.
- Route actionable notifications and recovery notices to a shared, private Telegram channel for the operational contacts. Availability monitoring and application error detection are separate mechanisms but should use the same notification destination. Keep the implementation minimal, using native integrations where available.
- A healthy endpoint does not prove a planning publication succeeded. Add targeted alerts for unexpected publication failures, repeated errors, failed deployments and relevant backup failures. Decide the simplest detection and notification mechanism during implementation.
- Consider managed error tracking (e.g. Sentry) or centralized logging (e.g. Grafana Cloud) only if native logs and basic monitoring prove insufficient. Evaluate retention, integration effort, privacy and total cost before adding a service. Prefer free tiers when suitable; avoid self-hosted monitoring servers and enterprise-scale observability stacks for the POC.
- Use actionable alerts, deduplication, reasonable thresholds, severity levels and a short runbook. No expectation of continuous dashboard watching or 24/7 on-call coverage; agree on ownership, response expectations and escalation.

## AI-assisted incident handling

Axel is responsible for detecting incidents and delivering useful notifications, not for operating an AI agent. No resident agent, AI provider integration or autonomous remediation is required.

Design structured alerts so they can be consumed by humans or optionally delegated to their own coding agents:

- Component, environment, timestamp, severity, error category, a safe correlation reference and deployed revision, where available.
- A reference to authorized diagnostic logs and a concise description of the observed symptom.
- No athlete names, personal data, authentication tokens, secrets, request bodies or private operational identifiers in alerts sent outside the authorized system.

Proposed workflow:

1. Monitoring detects an actionable incident and sends a sanitized alert to the shared private Telegram channel.
2. An operational contact decides whether to investigate manually or delegate the incident to their personal AI agent (e.g. Codex or Claude), optionally through their own Telegram bot or integration.
3. An authorized agent can inspect the relevant code and appropriately scoped diagnostics, propose a root cause, add tests and prepare a pull request.
4. Human reviewers approve any production change. Do not grant the agent unrestricted production access or automatic deployment authority.

Personal agent integrations are optional, external to Axel, and provider-independent. The monitoring workflow must work even if no agent is connected. A sanitized GitHub issue can be created manually when useful; issue creation is not a prerequisite for incident handling.

The repository is public: no sensitive logs, private endpoints or raw incident payloads may be posted there. Keep sensitive diagnostics in access-controlled systems and use only sanitized summaries in public issues and Telegram notifications.

## Validation and follow-up

- Agree with the club on contacts, permissions, incident handling, privacy and notification routing; confirm the external monitoring service's terms.
- Test that an outage produces a useful Telegram notification and recovery notice, that a failed publication can be diagnosed, and that noisy or duplicate events do not overwhelm recipients.
- Confirm whether the native Supabase log retention and access are sufficient for volunteer support.
- If desired, test a manual handoff to a personal coding agent using a synthetic incident. No AI integration is required for initial rollout.
- Start with the minimum viable monitoring, then add tooling only when evidence justifies it. UptimeRobot is a preferred candidate, not a final provider or paid-plan commitment.

Related: [managed serverless architecture](managed-serverless.md).
