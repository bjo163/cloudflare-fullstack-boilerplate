import { applyD1Migrations, type D1Migration, env } from "cloudflare:test";
import { creditTransactions, subscriptions } from "@server/db/schema/billing";
import { addCredits } from "@server/services/credits";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const bindings = env as unknown as {
	AUTH_TEST_DB: D1Database;
	AUTH_TEST_MIGRATIONS: D1Migration[];
};
const database = drizzle(bindings.AUTH_TEST_DB);

beforeAll(async () => {
	await applyD1Migrations(bindings.AUTH_TEST_DB, bindings.AUTH_TEST_MIGRATIONS);
});

beforeEach(async () => {
	await bindings.AUTH_TEST_DB.batch(
		["credit_transactions", "subscriptions", "user"].map((table) =>
			bindings.AUTH_TEST_DB.prepare(`DELETE FROM ${table}`),
		),
	);
	await bindings.AUTH_TEST_DB.prepare(
		"INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)",
	)
		.bind(
			"credit-owner",
			"Credit Owner",
			"credits@example.test",
			Date.now() / 1000,
			Date.now() / 1000,
		)
		.run();
});

describe("credit grant idempotency", () => {
	it("applies only one grant for concurrent retries with the same key", async () => {
		await Promise.all(
			Array.from({ length: 12 }, () =>
				addCredits(
					database,
					"credit-owner",
					75,
					"subscription_grant",
					"Webhook retry fixture",
					undefined,
					"stripe:checkout-session:cs_fixture:grant",
				),
			),
		);

		const subscription = await database
			.select({ balance: subscriptions.creditBalance })
			.from(subscriptions)
			.where(eq(subscriptions.userId, "credit-owner"))
			.get();
		const entries = await database
			.select()
			.from(creditTransactions)
			.where(
				eq(
					creditTransactions.idempotencyKey,
					"stripe:checkout-session:cs_fixture:grant",
				),
			)
			.all();

		expect(subscription?.balance).toBe(75);
		expect(entries).toHaveLength(1);
		expect(entries[0].balanceAfter).toBe(75);
	});

	it("records the real opening balance when creating a subscription row", async () => {
		await addCredits(database, "credit-owner", 35, "purchase", "First grant");
		const subscription = await database
			.select({ balance: subscriptions.creditBalance })
			.from(subscriptions)
			.where(eq(subscriptions.userId, "credit-owner"))
			.get();
		const entry = await database
			.select()
			.from(creditTransactions)
			.where(
				and(
					eq(creditTransactions.userId, "credit-owner"),
					eq(creditTransactions.type, "purchase"),
				),
			)
			.get();

		expect(subscription?.balance).toBe(35);
		expect(entry?.balanceAfter).toBe(35);
	});
});
