import {
  createExecutionContext,
  waitOnExecutionContext,
} from "cloudflare:test";
import { subscriptions, webhookEvents } from "@server/db/schema/billing";
import type { AppBindings, AppEnv } from "@server/lib/types";
import { restApiRouter } from "@server/routers/rest";
import { processStripeWebhookEvent } from "@server/services/stripe-webhooks";
import { addCredits } from "@server/services/credits";
import { createInvoiceFromStripe } from "@server/services/invoices";
import type Stripe from "stripe";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  STRIPE_API_VERSION,
  signStripePayload,
  WEBHOOK_SECRET,
} from "../fixtures/stripe";

vi.mock("@server/services/credits", () => ({
  addCredits: vi.fn(async () => {}),
}));
vi.mock("@server/services/invoices", () => ({
  createInvoiceFromStripe: vi.fn(async () => ({
    id: "invoice_local",
    amountTotal: 499,
    currency: "brl",
    customerEmail: null,
  })),
}));

const subscriptionRow = {
  userId: "user_local",
  stripeCustomerId: "cus_local",
  stripeSubscriptionId: null,
  plan: "starter",
};

const workflowCreate = vi.fn(async ({ id }: { id: string }) => ({ id }));
const env = {
  ENVIRONMENT: "production",
  STRIPE_API_KEY: "local-fixture-key",
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  STRIPE_PRICE_STARTER: "price_local",
  STRIPE_WEBHOOK_WORKFLOW: { create: workflowCreate },
} as AppEnv;

function createRouteFixture() {
  const inserted: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const updated: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const eventIds = new Set<string>();
  const eventObjects = new Set<string>();
  const db = {
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserted.push({ table, values });
        return {
          onConflictDoNothing: () => ({
            returning: async () => {
              if (table !== webhookEvents) return [{ id: values.id }];
              const id = String(values.id);
              const objectId = values.objectId == null ? "" : String(values.objectId);
              const objectKey = objectId ? `${String(values.type)}:${objectId}` : "";
              if (eventIds.has(id) || (objectKey && eventObjects.has(objectKey))) return [];
              eventIds.add(id);
              if (objectKey) eventObjects.add(objectKey);
              return [{ id }];
            },
          }),
          onConflictDoUpdate: async () => {},
        };
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        updated.push({ table, values });
        return { where: async () => {} };
      },
    }),
    select: () => ({
      from: () => ({ where: () => ({ get: async () => subscriptionRow }) }),
    }),
  };
  const app = new Hono<AppBindings>();
  app.use("*", async (c, next) => {
    c.set("db", db as never);
    await next();
  });
  app.route("/api/v1", restApiRouter);
  return { app, db, inserted, updated };
}

async function dispatch(db: object, type: string, object: object, eventId = "evt_local") {
  const event = {
    id: eventId,
    object: "event",
    api_version: STRIPE_API_VERSION,
    type,
    data: { object },
  } as Stripe.Event;
  await processStripeWebhookEvent(event, db as never, env);
}

async function deliver(
  app: Hono<AppBindings>,
  type: string,
  object: object,
  eventId = "evt_local",
  signature?: string,
) {
  const payload = JSON.stringify({
    id: eventId,
    object: "event",
    api_version: STRIPE_API_VERSION,
    type,
    data: { object },
  });
  const ctx = createExecutionContext();
  const response = await app.fetch(
    new Request("https://example.com/api/v1/webhooks/stripe", {
      method: "POST",
      headers: {
        "stripe-signature": signature ?? await signStripePayload(payload),
      },
      body: payload,
    }),
    env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return response;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new Error("Unexpected external request in webhook fixture");
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("Stripe webhook HTTP intake", () => {
  it("mounts the signed endpoint below /api/v1 and durably queues the workflow", async () => {
    const { app, inserted } = createRouteFixture();
    const response = await deliver(app, "customer.subscription.updated", {
      id: "sub_local",
      metadata: { userId: "user_local" },
      status: "active",
      cancel_at_period_end: false,
      items: { data: [{ current_period_end: 1_802_592_000 }] },
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ received: true, queued: true });
    expect(inserted.find((entry) => entry.table === webhookEvents)?.values).toMatchObject({
      id: "evt_local",
      objectId: "sub_local",
      status: "received",
    });
    expect(workflowCreate).toHaveBeenCalledWith({
      id: "evt_local",
      params: { eventId: "evt_local" },
    });
  });

  it("rejects invalid signatures before storing or queuing", async () => {
    const { app, inserted } = createRouteFixture();
    const response = await deliver(app, "customer.subscription.updated", { id: "sub_local" }, "evt_bad", "invalid");
    expect(response.status).toBe(400);
    expect(inserted).toHaveLength(0);
    expect(workflowCreate).not.toHaveBeenCalled();
  });

  it("deduplicates both the Stripe event ID and the event type/object pair", async () => {
    const { app } = createRouteFixture();
    const object = { id: "sub_local", metadata: { userId: "user_local" }, status: "active" };
    expect((await deliver(app, "customer.subscription.updated", object, "evt_same")).status).toBe(202);
    expect((await deliver(app, "customer.subscription.updated", object, "evt_same")).status).toBe(200);
    expect((await deliver(app, "customer.subscription.updated", object, "evt_different")).status).toBe(200);
    expect(workflowCreate).toHaveBeenCalledTimes(1);
  });
});

describe("Stripe webhook business processing", () => {
  it("reads subscription-item periods and grants checkout credits", async () => {
    const { db, inserted } = createRouteFixture();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      id: "sub_local",
      object: "subscription",
      items: {
        data: [{
          price: { id: "price_local" },
          current_period_start: 1_800_000_000,
          current_period_end: 1_802_592_000,
        }],
      },
    })));
    await dispatch(db, "checkout.session.completed", {
      id: "cs_local",
      metadata: { userId: "user_local" },
      mode: "subscription",
      subscription: "sub_local",
      customer: "cus_local",
    });
    expect(inserted.find((write) => write.table === subscriptions)?.values).toMatchObject({
      userId: "user_local",
      stripeSubscriptionId: "sub_local",
      plan: "starter",
      currentPeriodEnd: new Date(1_802_592_000_000),
    });
    expect(addCredits).toHaveBeenCalledWith(
      expect.anything(), "user_local", 200, "subscription_grant", expect.any(String),
      undefined, "stripe:checkout-session:cs_local:subscription-credit",
    );
  });

  it("updates subscription cancellation state and item period end", async () => {
    const { db, updated } = createRouteFixture();
    await dispatch(db, "customer.subscription.updated", {
      id: "sub_local",
      metadata: { userId: "user_local" },
      status: "active",
      cancel_at_period_end: true,
      items: { data: [{ current_period_end: 1_802_592_000 }] },
    });
    expect(updated[0].values).toMatchObject({
      status: "active",
      cancelAtPeriodEnd: true,
      currentPeriodEnd: new Date(1_802_592_000_000),
    });
  });

  it("downgrades a deleted subscription", async () => {
    const { db, updated } = createRouteFixture();
    await dispatch(db, "customer.subscription.deleted", {
      id: "sub_local",
      metadata: { userId: "user_local" },
    });
    expect(updated[0].values).toMatchObject({
      plan: "free", status: "inactive", stripeSubscriptionId: null,
    });
  });

  it("maps renewal invoice line pricing and grants credits idempotently", async () => {
    const { db } = createRouteFixture();
    await dispatch(db, "invoice.payment_succeeded", {
      id: "in_local",
      customer: "cus_local",
      billing_reason: "subscription_cycle",
      amount_paid: 499,
      subtotal: 450,
      total: 499,
      total_excluding_tax: 450,
      currency: "brl",
      lines: { data: [{
        description: "Starter",
        quantity: 1,
        amount: 450,
        pricing: { unit_amount_decimal: "450" },
      }] },
    });
    expect(addCredits).toHaveBeenCalledWith(
      expect.anything(), "user_local", 200, "subscription_grant", expect.any(String),
      undefined, "stripe:invoice:in_local:renewal-credit",
    );
    expect(createInvoiceFromStripe).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      stripeInvoiceId: "in_local",
      amountTax: 49,
      amountTotal: 499,
      lines: [{ description: "Starter", quantity: 1, unitAmount: 450, total: 450 }],
    }));
  });
});
