# Project State — Cloudflare SaaS Boilerplate

**Last reconciled:** 2026-11-28  
**Reference baseline audited:** `main` at `5e04069047f252b03fb8c80b21f052130e4856f3`  
**Implementation branch:** `codex/p0-p2-webhook-release-hardening`  
**Release status:** Not production-verified. All remote staging/production checks remain owner-operated.

## Product vision

A reusable SaaS starter built on Cloudflare Workers. It extracts the recurring infrastructure needed by a new SaaS product: authentication, dashboard, subscriptions, credit ledger, invoices, email, API keys, observability, i18n, and optional Brazilian NFSe generation.

## Current repository status

The source tree contains the core implementations for Phases 1–8. This means the code and route/service structure are present; it does **not** certify production configuration, provider credentials, remote migrations, or end-to-end behavior.

| Area                                  | Source status                             | Remaining proof                                                  |
| ------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------- |
| Worker/API and SPA foundation         | Implemented                               | Validate local and deployed routes                               |
| Authentication and account lifecycle  | Implemented                               | Staging Turnstile/OAuth/email/session tests                      |
| Stripe subscription and credit ledger | Implemented                               | End-to-end test-mode Checkout and webhook replay                 |
| Invoice management                    | Implemented                               | Verify PDF, email, export, and duplicate delivery                |
| NFSe                                  | Implemented with Cloudflare Workflows     | Fiscal Nacional staging verification                             |
| Transactional email                   | Implemented with Cloudflare Email binding | Verify sender domain, delivery, SPF/DKIM/DMARC                   |
| API keys and observability            | Source present                            | Verify real secrets, dashboards, and alert routes                |
| Internationalization                  | Locale files and i18n tooling present     | Coverage and language-switcher acceptance                        |
| Staging/production                    | Wrangler environment blocks present       | Actual resource IDs, secrets, custom domains, and provider setup |

## Architecture decisions

- **Runtime:** one Cloudflare Worker serves Hono routes and the React SPA through Workers Assets.
- **Database:** D1 with Drizzle and versioned SQL migrations.
- **Authentication:** Better Auth with D1-backed identity/session lifecycle.
- **Internal dashboard API:** tRPC; external/webhook endpoints: REST.
- **Long-running work:** Cloudflare Workflows. NFSe generation already uses a Workflow; the P0–P2 branch adds a durable Stripe webhook Workflow with a D1 inbox.
- **Frontend:** React 19, TanStack Router, TanStack Query, i18next, Tailwind CSS.
- **Billing:** Stripe subscriptions and a credit ledger. All externally retried grants must use stable idempotency keys.
- **Fiscal records:** invoice and NFSe data are retained pending an approved retention/anonymization policy.

## Active implementation branch

The branch `codex/p0-p2-webhook-release-hardening` contains the P0–P2 remediation proposal:

- Correct Stripe route under `/api/v1/webhooks/stripe`.
- Durable webhook inbox states: received, processing, processed, failed.
- Workflow retries and scheduled recovery for abandoned inbox records.
- Stable credit-grant idempotency keys and invoice duplicate recovery.
- NFSe workflow dispatch is awaited and can restart an existing failed Workflow instance.
- Account deletion is blocked when invoice, NFSe, or credit-ledger records exist.
- Shared CI/PR/deploy Quality Gate and D1 Time Travel pre-migration bookmark capture.
- Documentation, migration safety, retention, and staging E2E runbooks.

This branch is not merged. Its GitHub Actions results must be inspected before merge.

## Open owner decisions and blockers

1. **GitHub repository controls:** `main` was observed as unprotected. An owner with Settings access must require PR review, up-to-date branches, and the Quality Gate check; see [RELEASE_GATES.md](../../docs/RELEASE_GATES.md).
2. **Financial/fiscal retention:** legal retention periods and anonymization policy require owner approval and Brazilian counsel. Until then, the deletion guard remains fail-closed; see [FINANCIAL_DATA_RETENTION.md](../../docs/FINANCIAL_DATA_RETENTION.md).
3. **Staging credentials/resources:** Cloudflare resource IDs, Turnstile, Stripe test-mode keys/prices, email sender, and Fiscal Nacional staging credentials require owner provisioning.
4. **Production proof:** do not claim release readiness until staging journeys, migration preflight, actual deploy, health checks, and monitoring have evidence.

## Next continuation point

After this branch's CI completes, review all failed checks and fix them before merge. Then apply GitHub branch protection manually, provision staging resources/secrets, execute [E2E_STAGING_RUNBOOK.md](../../docs/E2E_STAGING_RUNBOOK.md), and only then schedule a production release.
