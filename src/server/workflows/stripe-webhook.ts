import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import { WorkflowEntrypoint } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { eq, sql } from "drizzle-orm";
import type Stripe from "stripe";
import { initDb } from "../db";
import * as billingSchema from "../db/schema/billing";
import type { AppEnv } from "../lib/types";
import { processStripeWebhookEvent } from "../services/stripe-webhooks";

export type StripeWebhookWorkflowParams = { eventId: string };
const errorMessage = (error: unknown) =>
	error instanceof Error ? error.message : "Stripe webhook processing failed";

export class StripeWebhookWorkflow extends WorkflowEntrypoint<
	AppEnv,
	StripeWebhookWorkflowParams
> {
	async run(
		event: WorkflowEvent<StripeWebhookWorkflowParams>,
		step: WorkflowStep,
	) {
		const { eventId } = event.payload;
		const db = initDb(this.env);
		const record = await step.do("load durable Stripe event", async () => {
			const row = await db
				.select()
				.from(billingSchema.webhookEvents)
				.where(eq(billingSchema.webhookEvents.id, eventId))
				.get();
			if (!row)
				throw new NonRetryableError(
					`Stripe event ${eventId} is missing from the inbox`,
				);
			if (row.status === "processed")
				return { payloadJson: "{}", processed: true };
			await db
				.update(billingSchema.webhookEvents)
				.set({
					status: "processing",
					attemptCount: sql`${billingSchema.webhookEvents.attemptCount} + 1`,
					lastError: null,
					updatedAt: new Date(),
				})
				.where(eq(billingSchema.webhookEvents.id, eventId));
			return { payloadJson: row.payloadJson, processed: false };
		});
		if (record.processed) return { eventId, processed: true, duplicate: true };
		try {
			await step.do(
				"apply Stripe business effects",
				{
					retries: { limit: 3, delay: "5 seconds", backoff: "exponential" },
					timeout: "2 minutes",
				},
				async () => {
					await processStripeWebhookEvent(
						JSON.parse(record.payloadJson) as Stripe.Event,
						db,
						this.env,
					);
					return { applied: true };
				},
			);
			await step.do("mark Stripe event processed", async () => {
				await db
					.update(billingSchema.webhookEvents)
					.set({
						status: "processed",
						payloadJson: "{}",
						lastError: null,
						processedAt: new Date(),
						updatedAt: new Date(),
					})
					.where(eq(billingSchema.webhookEvents.id, eventId));
			});
			return { eventId, processed: true };
		} catch (error) {
			await db
				.update(billingSchema.webhookEvents)
				.set({
					status: "failed",
					lastError: errorMessage(error).slice(0, 1000),
					updatedAt: new Date(),
				})
				.where(eq(billingSchema.webhookEvents.id, eventId));
			throw error;
		}
	}
}
