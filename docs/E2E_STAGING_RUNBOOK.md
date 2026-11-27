# Staging end-to-end verification runbook

## Current status

The code-level test suite covers the local signed Stripe intake route and credit-idempotency regressions. **Real staging verification has not been performed.** It requires owner-provisioned Cloudflare resources, secrets, Stripe test-mode products, and (when NFSe is enabled) Fiscal Nacional staging credentials.

## Preconditions

- A Cloudflare staging Worker, D1 database, KV namespaces, R2 bucket, email binding, and Workflow bindings are provisioned.
- `wrangler.jsonc` contains the actual staging resource IDs; no placeholder IDs remain for the staging environment.
- `.env.staging` contains staging-only secrets. Never reuse production Stripe or Fiscal Nacional credentials in staging.
- Turnstile staging secret and client site key are configured.
- Stripe test-mode product/price IDs and webhook signing secret are configured.
- Fiscal Nacional staging credentials and company configuration are available if the NFSe path is being tested.

## Deploy staging

```bash
bun install --frozen-lockfile
bun run db:migrate:staging
bun run db:seed:staging
bun run cf:deploy:staging
```

The staging seed requires operator-supplied, distinct passwords through `STAGING_SEED_PASSWORDS`. Review `docs/security-audit/AUTH-REMEDIATION.md` before running it.

## Critical journeys

1. **Authentication:** register a new test user, complete Turnstile and email verification, sign out, sign in, and verify password-reset session revocation.
2. **Billing:** start a Stripe test-mode Checkout session; complete a test payment; verify the subscription and credit balance match the selected configured price.
3. **Webhook delivery:** point Stripe test-mode webhooks to `https://<staging-app-host>/api/v1/webhooks/stripe`; verify the signed event is stored in `webhook_events`, receives a Workflow instance, and eventually reaches `processed`.
4. **Duplicate/retry:** resend the same Stripe event ID and verify no second credit-ledger grant is created. Deliver a distinct subscription update for the same subscription and verify it is not incorrectly discarded.
5. **Invoice:** verify one internal invoice per Stripe invoice ID, correct line items/tax/total, PDF access, and receipt/invoice notifications.
6. **NFSe:** with Fiscal Nacional staging enabled, verify the Workflow creates one NFSe record per invoice, records the provider reference, stores available XML/PDF artifacts, and reaches a terminal state. Also test retry/recovery after a deliberately failed staging operation.
7. **Deletion guard:** for an account with invoice/NFSe/credit-ledger records, verify deletion is blocked and the records remain. An account with no retained records may follow the normal deletion flow.

## Evidence to record

For each journey capture the staging commit SHA, deployment URL, time, synthetic test IDs, Stripe event IDs, Workflow IDs/statuses, D1 migration status, observed outcome, and any failure. Do not include passwords, tokens, API secrets, or full customer PII in the evidence.

Use test data only. Delete or anonymize staging test accounts and provider-side test objects after evidence is recorded. Never run this runbook against production data.
