# Project Roadmap — Cloudflare SaaS Boilerplate

**Reconciled:** 2026-11-28  
**Scope:** current repository evidence plus the P0–P2 audit backlog.  
**Rule:** implemented source code is not equivalent to verified staging or production behavior.

## Phase status

| Phase | Scope                                         | Repository status                                                                    |
| ----- | --------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1     | Foundation, Worker, Hono, D1, Drizzle, Vite   | Implemented in source                                                                |
| 2     | Better Auth pages and dashboard shell         | Implemented in source                                                                |
| 3     | Stripe billing, subscription, credits         | Implemented in source; webhook idempotency hardening on branch                       |
| 4     | Invoice management and export                 | Implemented in source; duplicate invoice recovery on branch                          |
| 5     | NFSe integration                              | Implemented with Cloudflare Workflows; staging provider proof pending                |
| 6     | Transactional email                           | Implemented with Cloudflare Email binding; sender-domain proof pending               |
| 7     | API keys, monitoring, tests, release controls | Implemented in source; shared release gate on branch                                 |
| 8     | i18n                                          | Locale resources/tooling present; translation coverage acceptance pending            |
| 9     | Staging and production verification           | Partially configured; real resource IDs and provider secrets are owner prerequisites |

## NOW — P0 reliability and correctness

- [x] Mount Stripe webhook at `/api/v1/webhooks/stripe`.
- [x] Persist verified Stripe events before acknowledging delivery.
- [x] Retry/recover failed or abandoned webhook Workflow instances.
- [x] Add stable idempotency keys for credit grants and invoice creation.
- [x] Ensure NFSe Workflow dispatch failures propagate to retry/recovery.
- [x] Add regression tests for route mounting, invalid signatures, duplicate event IDs, and credit-ledger retries.
- [ ] Obtain passing GitHub Quality Gate results on the implementation branch.

## NEXT — P1 release, migration, data, and documentation controls

- [x] Reuse the same Quality Gate in PR, main CI, and production deployment.
- [x] Capture a D1 Time Travel bookmark before production migrations.
- [x] Document expand/contract migration and restore precautions.
- [x] Block account deletion when financial/fiscal ledger records exist.
- [x] Document the unresolved legal retention/anonymization decision.
- [x] Replace obsolete background-job provider assumptions with Cloudflare Workflows.
- [x] Add a documentation command checker and correct package script references.
- [ ] Apply branch protection and required reviewers in GitHub Settings.
- [ ] Run the staging E2E journey with real staging-only resources and secrets.

## LATER — P2 operational acceptance

- [x] Add a repeatable staging runbook for auth, billing, webhook replay, invoices, NFSe, and deletion guard.
- [ ] Execute and attach real staging evidence for every critical journey.
- [ ] Verify production D1 Time Travel availability and the actual retention window for the account plan.
- [ ] Verify production email, Stripe webhook, Workflow, alerting, and health checks after deployment.

## Future product capabilities (not release blockers)

- Organization/multi-tenant accounts and team RBAC.
- Durable Objects for interactive real-time features.
- White-label theming and PWA.
- Additional admin and usage analytics features.

## Explicitly deferred

Do not add another background-job runtime unless a concrete requirement cannot be met by the existing Cloudflare Workflows. Do not delete financial/fiscal data or invent a retention period before the owner approves a policy with qualified counsel.
