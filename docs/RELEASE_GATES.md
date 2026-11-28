# Release gates and repository controls

## Automated gate

Both the main-branch CI workflow and production deploy workflow call `.github/workflows/quality-gate.yml` at the caller's commit SHA. Production deployment depends on the reusable workflow completing successfully. It includes formatting/lint, TypeScript, unit/integration tests, D1 migration/schema checks, production build, and repository secret/docs checks.

The deploy workflow captures a D1 Time Travel bookmark before applying production migrations. It never runs a Time Travel restore automatically.

## Required GitHub repository settings

The GitHub API connection used for this task cannot read or change the branch-protection configuration. The inspected `main` branch was reported as unprotected. An owner with repository Settings access must apply these controls:

1. Protect `main`; require a pull request and at least one approval.
2. Require the Quality Gate check from the production quality workflow before merge.
3. Require branches to be up to date; dismiss stale approvals when new commits are pushed.
4. Block force pushes and branch deletion.
5. Restrict direct pushes to a small maintainer set.
6. Enable the `production` GitHub Environment and configure required reviewers if production release approval is desired.

Until these settings are applied in GitHub, a workflow gate does not prevent a user with direct push access from bypassing PR review. Do not describe `main` as protected until the settings have been verified in repository Settings/API.
