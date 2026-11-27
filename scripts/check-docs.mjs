import { existsSync, readFileSync } from "node:fs";

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
const wrangler = readFileSync("wrangler.jsonc", "utf8");
const documentation = [
  "README.md",
  "docs/DEPLOYMENT.md",
  "docs/DATABASE_MIGRATIONS.md",
  "docs/FINANCIAL_DATA_RETENTION.md",
  "docs/E2E_STAGING_RUNBOOK.md",
  "docs/RELEASE_GATES.md",
  ".specs/project/STATE.md",
  ".specs/project/ROADMAP.md",
];
const errors = [];

for (const path of documentation) {
  if (!existsSync(path)) {
    errors.push(`Missing documentation file: ${path}`);
    continue;
  }
  const content = readFileSync(path, "utf8");
  for (const match of content.matchAll(/\bbun run ([A-Za-z0-9:_-]+)/g)) {
    const script = match[1];
    if (!packageJson.scripts?.[script]) {
      errors.push(`${path}: references unknown package script "bun run ${script}"`);
    }
  }
  if (/Trigger\.dev|TRIGGER_API_KEY|INTERNAL_API_KEY/.test(content)) {
    errors.push(`${path}: contains a removed Trigger.dev integration reference.`);
  }
}

if (existsSync("trigger.config.ts") || existsSync("trigger")) {
  errors.push("Obsolete Trigger.dev config/tasks remain in the repository.");
}
const workflowBindingCount = (wrangler.match(/"binding": "STRIPE_WEBHOOK_WORKFLOW"/g) ?? []).length;
if (workflowBindingCount !== 3) {
  errors.push(`Expected STRIPE_WEBHOOK_WORKFLOW in root, staging, and local config; found ${workflowBindingCount}.`);
}

const readme = readFileSync("README.md", "utf8");
if (!readme.includes("/api/v1/webhooks/stripe")) {
  errors.push("README must document the versioned Stripe webhook endpoint.");
}
if (/Trigger\.dev|trigger\/\s+#/.test(readme)) {
  errors.push("README still describes the removed Trigger.dev integration.");
}

if (errors.length > 0) {
  for (const error of errors) console.error(`ERROR: ${error}`);
  process.exitCode = 1;
} else {
  console.log(`Documentation and package commands are consistent across ${documentation.length} files.`);
}
