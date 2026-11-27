import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import type Stripe from "stripe";
import * as billingSchema from "../../db/schema/billing";
import type { AppBindings } from "../../lib/types";
import { getBillingService } from "../../services/billing";
import { enqueueStripeWebhookWorkflow } from "../../services/stripe-webhook-inbox";

export function registerWebhookRoutes(app: Hono<AppBindings>) {
  app.post("/webhooks/stripe", async (c) => {
    const signature = c.req.header("stripe-signature");
    if (!signature) return c.json({ error: "Missing stripe-signature header" }, 400);
    const payload = await c.req.text();
    const billing = getBillingService(c.env.STRIPE_API_KEY);
    let event: Stripe.Event;
    try {
      event = await billing.constructWebhookEvent(payload, signature, c.env.STRIPE_WEBHOOK_SECRET);
    } catch {
      return c.json({ error: "Webhook signature verification failed" }, 400);
    }
    const object = event.data.object as { id?: string };
    const inserted = await c.get("db")
      .insert(billingSchema.webhookEvents)
      .values({
        id: event.id,
        type: event.type,
        objectId: typeof object.id === "string" ? object.id : null,
        payloadJson: JSON.stringify(event),
        status: "received",
        attemptCount: 0,
        updatedAt: new Date(),
      })
      .onConflictDoNothing()
      .returning({ id: billingSchema.webhookEvents.id });
    if (inserted.length === 0) return c.json({ received: true, duplicate: true });
    try {
      await enqueueStripeWebhookWorkflow(c.env.STRIPE_WEBHOOK_WORKFLOW, event.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Workflow dispatch failed";
      await c.get("db").update(billingSchema.webhookEvents)
        .set({ status: "failed", lastError: message.slice(0, 1000), updatedAt: new Date() })
        .where(eq(billingSchema.webhookEvents.id, event.id));
      return c.json({ error: "Webhook event stored but workflow dispatch failed" }, 503);
    }
    return c.json({ received: true, queued: true }, 202);
  });
}
