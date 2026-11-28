# Cloudflare SaaS Boilerplate

A production-oriented SaaS starter built on **Hono + Cloudflare Workers**, **React 19**, **TanStack Router**, **D1 + Drizzle**, **Better Auth**, **Stripe**, **Cloudflare Workflows**, and **Cloudflare Email**. Optional integrations include Sentry and PostHog.

## Architecture

```mermaid
flowchart LR
  subgraph edge [Cloudflare Worker]
    W[Hono Worker]
    SPA[Workers Assets / React SPA]
    REST[REST /api/v1]
    RPC[tRPC /trpc]
    AUTH[Better Auth /api/auth]
    W --> REST
    W --> RPC
    W --> AUTH
    W --> SPA
  end
  REST --> D1[(D1)]
  RPC --> D1
  AUTH --> D1
  REST --> INBOX[Stripe webhook inbox]
  INBOX --> D1
  INBOX --> SW[Stripe Workflow]
  SW --> D1
  REST --> NFSE[NFSe Workflow]
  NFSE --> D1
  W --> R2[(R2 storage)]
  W --> EMAIL[Cloudflare Email]
```

- A single Worker serves API routes and the static client.
- Dashboard calls use tRPC; Stripe webhooks and external REST endpoints use versioned REST routes.
- Stripe webhook events are persisted in D1 before acknowledgement and processed through a durable Cloudflare Workflow.
- NFSe generation uses a Cloudflare Workflow with checkpointed steps and retries.
- D1 is the system of record; R2 stores invoice/NFSe artifacts.

## Included capabilities

| Area           | Included                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------- |
| Authentication | Email/password, email OTP, Google and GitHub OAuth, verification, password reset, Turnstile |
| Dashboard      | Profile, settings, admin area, responsive layouts, onboarding                               |
| Billing        | Stripe subscriptions, Checkout, Customer Portal, credit balance and ledger                  |
| Invoices       | Stripe invoice ingestion, internal invoice numbers, PDF and CSV flows                       |
| Fiscal         | Optional Fiscal Nacional NFSe integration with Workflow processing                          |
| Email          | Cloudflare Email binding and transactional templates                                        |
| API keys       | Create/revoke, hashed key storage, one-time secret display                                  |
| Observability  | Sentry, PostHog, Cloudflare Worker observability                                            |
| i18n           | English, Brazilian Portuguese, and Spanish locale resources                                 |
| Testing        | Vitest with Cloudflare Workers test pool                                                    |
| CI/CD          | Shared quality gate, D1 schema checks, and gated production deployment                      |

## Quick start

### 1. Install dependencies

```bash
bun install --frozen-lockfile
```

The repository pins Bun through `packageManager` in `package.json`. Use that version when running local tools and CI.

### 2. Provision local resources

```bash
bash scripts/setup.sh
```

The helper provisions Cloudflare resources and prints the required IDs. Update only the relevant resource IDs in `wrangler.jsonc`. Do not commit real secrets.

### 3. Configure local secrets

```bash
cp .dev.vars.example .dev.vars
```

At minimum, configure a private `BETTER_AUTH_SECRET` of at least 32 characters and Stripe test-mode API/webhook secrets. Turnstile is optional for explicit local development; it is required outside local development.

### 4. Apply migrations and seed local data

```bash
bun run db:migrate:local
bun run db:seed:local
```

The fixed sample accounts documented below are for local development only. Never reuse their passwords in staging or production.

| Email               | Password     | Plan         |
| ------------------- | ------------ | ------------ |
| `admin@example.com` | `Admin1234!` | Professional |
| `user@example.com`  | `User1234!`  | Free         |

### 5. Start the app

```bash
bun run dev
```

The Vite Cloudflare plugin runs the React client and Worker integration together at `http://localhost:5173`. For standalone Wrangler development, use `bun run cf:dev`.

### 6. Forward Stripe test webhooks

Install the Stripe CLI and run it in a second terminal:

```bash
stripe listen --forward-to http://localhost:5173/api/v1/webhooks/stripe
```

Copy the signing secret printed by the CLI into `.dev.vars` as `STRIPE_WEBHOOK_SECRET`. The versioned webhook endpoint is `/api/v1/webhooks/stripe`.

## Commands

### Quality

| Command                    | Purpose                                                     |
| -------------------------- | ----------------------------------------------------------- |
| `bun run check`            | Biome lint, format, and static checks                       |
| `bun run type-check`       | TypeScript project check                                    |
| `bun run test`             | Vitest unit/integration suite                               |
| `bun run docs:check`       | Check documented package commands and key integration paths |
| `bun run build:production` | Type-check and production Vite build                        |

### Database

| Command                         | Purpose                                             |
| ------------------------------- | --------------------------------------------------- |
| `bun run db:generate`           | Generate Drizzle SQL migration and snapshot         |
| `bun run db:migrate:local`      | Apply migrations to local D1                        |
| `bun run db:migrate:staging`    | Apply migrations to staging D1                      |
| `bun run db:migrate:production` | Apply migrations to production D1                   |
| `bun run db:seed:local`         | Seed local development data                         |
| `bun run db:seed:staging`       | Seed staging with operator-supplied password values |

### Build and deploy

| Command                        | Purpose                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| `bun run build:staging`        | Build staging assets                                                                   |
| `bun run build:production`     | Build production assets                                                                |
| `bun run cf:deploy:staging`    | Build and deploy staging                                                               |
| `bun run cf:deploy:production` | Build and deploy production locally; use the gated GitHub workflow for normal releases |

### Secret management

Use environment-specific files. The upload script refuses to reuse a generic `.env`:

```bash
cp .env.staging.example .env.staging
cp .env.production.example .env.production
bash scripts/upload-secrets.sh staging
bash scripts/upload-secrets.sh production
```

Never commit `.env.staging`, `.env.production`, `.dev.vars`, or real secret values.

## Stripe webhook behavior

The Worker verifies the Stripe signature, inserts the event into the D1 `webhook_events` inbox, then queues the `STRIPE_WEBHOOK_WORKFLOW`. A duplicate Stripe event ID is acknowledged without queuing another Workflow. Business side effects use stable idempotency keys for credit grants and Stripe invoice records.

The scheduled recovery job revisits stale `received`, `processing`, and `failed` inbox rows. A new event with a distinct Stripe event ID is not discarded just because the same subscription object emitted another update of the same type.

## Documentation

| Document                                                       | Purpose                                                          |
| -------------------------------------------------------------- | ---------------------------------------------------------------- |
| [Deployment](./docs/DEPLOYMENT.md)                             | Local, staging, production, secrets, and release sequence        |
| [Database migrations](./docs/DATABASE_MIGRATIONS.md)           | D1 migration strategy and Time Travel recovery                   |
| [Financial data retention](./docs/FINANCIAL_DATA_RETENTION.md) | Account deletion guard and pending policy decisions              |
| [Staging E2E runbook](./docs/E2E_STAGING_RUNBOOK.md)           | Authentication, billing, webhook, invoice, and NFSe verification |
| [Release gates](./docs/RELEASE_GATES.md)                       | Quality gate and required GitHub repository settings             |
| [Stripe setup](./docs/STRIPE_SETUP.md)                         | Products, prices, webhooks, and test mode                        |
| [Email setup](./docs/EMAIL_SETUP.md)                           | Cloudflare Email, DNS, SPF/DKIM/DMARC                            |
| [NFSe setup](./docs/NFSE_SETUP.md)                             | Fiscal Nacional integration                                      |

## CI/CD

| Workflow                | Trigger                                     | Behavior                                                                                  |
| ----------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `ci.yml`                | Push to `main`                              | Calls the reusable Quality Gate                                                           |
| `pr-checks.yml`         | Pull request to `main`                      | Calls the same Quality Gate                                                               |
| `quality-gate.yml`      | Reusable                                    | Lint/format, TypeScript, build, tests, D1 schema drift, docs, secret hygiene              |
| `deploy-production.yml` | Push to `main` or manual dispatch on `main` | Requires Quality Gate, records D1 bookmark, applies migrations, deploys the same revision |

Production deployment needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Optional observability secrets include `VITE_SENTRY_DSN`, `VITE_POSTHOG_KEY`, `VITE_POSTHOG_HOST`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, and `SENTRY_PROJECT`.

Protect `main` with PR reviews and require the Quality Gate before merge. The settings must be applied by a repository owner; see [Release Gates](./docs/RELEASE_GATES.md).

## Cron

- Daily at **06:00 UTC**: remove expired Better Auth verification/session records and expired auth rate-limit rows.
- Every **15 minutes**: retry stale Stripe webhook inbox records whose Workflow dispatch or processing did not complete.

## Project layout

```
src/
├── client/          # React SPA, TanStack Router, tRPC client, locale resources
├── server/
│   ├── db/          # Drizzle schemas, SQL migrations, seeds
│   ├── lib/         # Auth, tRPC, config, bindings
│   ├── routers/     # REST and tRPC route handlers
│   ├── services/    # Billing, credits, invoices, email, webhook processing
│   └── workflows/   # Stripe webhook and NFSe durable workflows
└── shared/          # Types and shared domain constants
test/                # Vitest integration tests
docs/                # Setup, migration, retention, and E2E runbooks
scripts/             # Provisioning, secret upload, documentation checks
```

## License

MIT — see `LICENSE`.
