# Deployment guide

This guide describes deployment of the Hono API and React SPA to Cloudflare Workers. Use separate resource IDs, secrets, and provider credentials for local, staging, and production.

## Prerequisites

- Cloudflare account with Wrangler access.
- Stripe test-mode and production products/prices as appropriate.
- Turnstile site key and secret for non-local environments.
- Cloudflare Email sender domain configured for transactional mail.
- Optional Sentry and PostHog projects.
- Optional Fiscal Nacional staging/production credentials for NFSe.

## 1. Provision resources

From the repository root:

```bash
bash scripts/setup.sh
```

Copy the returned D1 database and KV namespace IDs into the correct root/staging blocks in `wrangler.jsonc`. Provision the Workflow bindings and R2 buckets described by the same file. Do not deploy while any environment still contains a `<TO_BE_PROVISIONED>` placeholder.

## 2. Configure environment-specific secrets

Local development:

```bash
cp .dev.vars.example .dev.vars
```

Staging and production:

```bash
cp .env.staging.example .env.staging
cp .env.production.example .env.production
bash scripts/upload-secrets.sh staging
bash scripts/upload-secrets.sh production
```

The upload script reads only `.env.staging` or `.env.production` for the selected target. It does not read a generic `.env`. Review each file before upload. Never commit real environment files.

Server secrets include `BETTER_AUTH_SECRET`, the required OAuth client secrets, `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET`, and `TURNSTILE_SECRET_KEY`. `FISCAL_NACIONAL_API_KEY` is required only when NFSe is enabled. `SENTRY_DSN` is optional.

The following are build-time client settings, not Worker secrets: `VITE_SENTRY_DSN`, `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`, and `VITE_TURNSTILE_SITE_KEY`.

## 3. Non-secret configuration

In `wrangler.jsonc`, configure:

- `routes` and custom domains for the app and API hosts;
- `APP_URL`, `BETTER_AUTH_URL`, `TRUSTED_ORIGINS`, and sender address;
- Stripe product/price IDs for each environment;
- D1, KV, R2, Email, NFSe Workflow, and Stripe webhook Workflow bindings.

## 4. Apply migrations

Local:

```bash
bun run db:migrate:local
```

Staging:

```bash
bun run db:migrate:staging
```

Production:

```bash
bun run db:migrate:production
```

For production, the normal release path is the GitHub Actions deploy workflow. It waits for the reusable Quality Gate, captures a D1 Time Travel bookmark, applies the reviewed migration, and deploys the same commit SHA. See [DATABASE_MIGRATIONS.md](./DATABASE_MIGRATIONS.md) for the required expand/contract and recovery procedure.

## 5. Build and deploy staging

```bash
bun run build:staging
bun run cf:deploy:staging
```

The deploy script already runs the staging build; the separate build command is useful when validating assets before deployment. Seed staging only with operator-supplied unique passwords:

```bash
STAGING_SEED_PASSWORDS='{"admin@example.com":"<unique-password-1>","user@example.com":"<unique-password-2>","pro@example.com":"<unique-password-3>","business@example.com":"<unique-password-4>","agency@example.com":"<unique-password-5>"}' bun run db:seed:staging
```

Use distinct strong values and do not paste real passwords into shell history or CI logs. Review [AUTH-REMEDIATION.md](./security-audit/AUTH-REMEDIATION.md) before running the staging seed.

## 6. Stripe webhook endpoint

Configure Stripe to send events to:

```text
https://api.yourdomain.com/api/v1/webhooks/stripe
```

For local Stripe CLI testing:

```bash
stripe listen --forward-to http://localhost:5173/api/v1/webhooks/stripe
```

The webhook is signature-verified and stored in the D1 inbox before it is queued to the Stripe Workflow. The NFSe Workflow is dispatched from the successful-invoice processing path when the Fiscal Nacional key is configured.

## 7. Verify deployment

- App host loads the React SPA and login/register routes.
- `/api/v1/health` returns an `ok` status.
- `/api/v1/webhooks/stripe` accepts a valid test-mode webhook and rejects an invalid signature.
- A Stripe test payment creates one subscription/credit grant and one internal invoice.
- D1 `webhook_events` records progress to `processed`.
- If enabled, NFSe Workflow reaches the expected terminal status and available XML/PDF artifacts are stored.
- Transactional email and observability events arrive in their configured providers.

Use [E2E_STAGING_RUNBOOK.md](./E2E_STAGING_RUNBOOK.md) for the full test journey. Do not use production customer data for staging verification.

## 8. Scheduled maintenance

Wrangler configures two cron triggers:

- `0 6 * * *` UTC: remove expired Better Auth verification/session rows and expired auth rate limits.
- `*/15 * * * *`: retry stale Stripe webhook inbox records.

## Troubleshooting

- **Empty Worker or 500 on first deploy:** verify `dist/client` exists and the Worker assets directory matches Wrangler configuration.
- **OAuth redirect mismatch:** `BETTER_AUTH_URL` must match the origin used by the browser.
- **tRPC 404 on the API host:** tRPC is app-origin only by design; use the app host for dashboard calls.
- **Webhook signature failure:** use the signing secret for the exact Stripe endpoint/environment and preserve the raw request body.
- **Workflow dispatch failure:** check the D1 inbox status and Workflow instance; the scheduled recovery path retries stale failures.
