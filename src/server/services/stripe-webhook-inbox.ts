import { and, asc, eq, inArray, lt } from "drizzle-orm";
import type { DBInstance } from "../db";
import * as billingSchema from "../db/schema/billing";
import type { AppEnv } from "../lib/types";
import { ensureWorkflowInstance } from "./stripe-webhooks";

export async function enqueueStripeWebhookWorkflow(
	workflow: AppEnv["STRIPE_WEBHOOK_WORKFLOW"],
	eventId: string,
): Promise<"created" | "restarted" | "active" | "complete"> {
	return ensureWorkflowInstance(workflow, eventId, { eventId });
}

export async function retryFailedStripeWebhookEvents(
	db: DBInstance,
	workflow: AppEnv["STRIPE_WEBHOOK_WORKFLOW"],
): Promise<void> {
	const cutoff = new Date(Date.now() - 2 * 60 * 1000);
	const rows = await db
		.select({ id: billingSchema.webhookEvents.id })
		.from(billingSchema.webhookEvents)
		.where(
			and(
				inArray(billingSchema.webhookEvents.status, [
					"received",
					"processing",
					"failed",
				]),
				lt(billingSchema.webhookEvents.updatedAt, cutoff),
			),
		)
		.orderBy(asc(billingSchema.webhookEvents.createdAt))
		.limit(50)
		.all();

	for (const row of rows) {
		try {
			const state = await enqueueStripeWebhookWorkflow(workflow, row.id);
			const complete = state === "complete";
			await db
				.update(billingSchema.webhookEvents)
				.set({
					status: complete
						? "processed"
						: state === "active"
							? "processing"
							: "received",
					payloadJson: complete ? "{}" : undefined,
					processedAt: complete ? new Date() : undefined,
					lastError: null,
					updatedAt: new Date(),
				})
				.where(eq(billingSchema.webhookEvents.id, row.id));
		} catch (error) {
			const message =
				error instanceof Error ? error.message : "Workflow retry failed";
			await db
				.update(billingSchema.webhookEvents)
				.set({
					status: "failed",
					lastError: message.slice(0, 1000),
					updatedAt: new Date(),
				})
				.where(eq(billingSchema.webhookEvents.id, row.id));
		}
	}
}
