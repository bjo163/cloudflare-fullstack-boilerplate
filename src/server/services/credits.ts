import { and, eq, gte, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { DBInstance } from "../db";
import * as userSchema from "../db/schema/auth";
import * as schema from "../db/schema/billing";
import type { AppConfig } from "../lib/config";
import type { AppEnv } from "../lib/types";
import { sendLowBalanceEmail } from "./email";
import { getNotificationPrefs } from "./notification-prefs";
import { getUserLocale } from "./user-locale";

export const LOW_CREDIT_NOTIFY_THRESHOLD = 10;

export async function getBalance(
  db: DBInstance,
  userId: string,
): Promise<number> {
  const sub = await db
    .select({ balance: schema.subscriptions.creditBalance })
    .from(schema.subscriptions)
    .where(eq(schema.subscriptions.userId, userId))
    .get();
  return sub?.balance ?? 0;
}

export async function hasEnoughCredits(
  db: DBInstance,
  userId: string,
  required: number,
): Promise<boolean> {
  const balance = await getBalance(db, userId);
  return balance >= required;
}

/**
 * D1 does not support interactive BEGIN/COMMIT transactions. The D1 batch API
 * is the atomic boundary. An idempotency claim is inserted with is_applied=0,
 * then the balance and ledger row are updated in the same batch. A duplicate
 * key sees is_applied=1 and therefore cannot apply the balance twice.
 */
export async function addCredits(
  db: DBInstance,
  userId: string,
  amount: number,
  type: schema.NewCreditTransaction["type"],
  description: string,
  stripePaymentIntentId?: string,
  idempotencyKey?: string,
): Promise<void> {
  const id = nanoid();
  const key = idempotencyKey ?? `credit-grant:${id}`;
  const now = new Date();

  // Ensure a zero-balance row exists. This is idempotent and intentionally
  // outside the D1 batch so the batch itself only contains ordered DML.
  await db
    .insert(schema.subscriptions)
    .values({
      id: nanoid(),
      userId,
      stripeCustomerId: "",
      creditBalance: 0,
    })
    .onConflictDoNothing();

  await db.batch([
    db
      .insert(schema.creditTransactions)
      .values({
        id,
        userId,
        amount,
        type,
        description,
        stripePaymentIntentId: stripePaymentIntentId ?? null,
        idempotencyKey: key,
        isApplied: false,
        balanceAfter: 0,
      })
      .onConflictDoNothing(),
    db
      .update(schema.subscriptions)
      .set({
        creditBalance: sql`credit_balance + ${amount}`,
        updatedAt: now,
      })
      .where(
        and(
          eq(schema.subscriptions.userId, userId),
          sql`EXISTS (
            SELECT 1 FROM credit_transactions
            WHERE idempotency_key = ${key} AND is_applied = 0
          )`,
        ),
      ),
    db
      .update(schema.creditTransactions)
      .set({
        balanceAfter: sql`(
          SELECT credit_balance FROM subscriptions WHERE user_id = ${userId}
        )`,
        isApplied: true,
      })
      .where(
        and(
          eq(schema.creditTransactions.idempotencyKey, key),
          eq(schema.creditTransactions.isApplied, false),
        ),
      ),
  ]);
}

export async function deductCredits(
  db: DBInstance,
  userId: string,
  amount: number,
  description: string,
  notify?: { env: AppEnv; config: AppConfig },
): Promise<{ success: boolean; balanceAfter: number }> {
  // Debit atomically with a guarded UPDATE so concurrent deductions cannot
  // both read the same balance and overwrite each other (lost update). The
  // credit_balance >= amount predicate ensures we never go negative.
  const balanceBefore = await getBalance(db, userId);

  const { newBalance, applied } = await db.batch([
    db
      .update(schema.subscriptions)
      .set({
        creditBalance: sql`credit_balance - ${amount}`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(schema.subscriptions.userId, userId),
          gte(schema.subscriptions.creditBalance, amount),
        ),
      )
      .returning({ creditBalance: schema.subscriptions.creditBalance }),
    db
      .insert(schema.creditTransactions)
      .values({
        id: nanoid(),
        userId,
        amount: -amount,
        type: "usage",
        description,
        balanceAfter: sql`(
          SELECT credit_balance FROM subscriptions WHERE user_id = ${userId}
        )`,
      })
      .select(),
  ]).then(([updated]) => ({
    newBalance: updated[0]?.creditBalance ?? balanceBefore,
    applied: updated.length > 0,
  }));

  if (!applied) {
    return { success: false, balanceAfter: balanceBefore };
  }

  if (notify && newBalance <= LOW_CREDIT_NOTIFY_THRESHOLD && balanceBefore > LOW_CREDIT_NOTIFY_THRESHOLD) {
    const [prefs, owner, locale] = await Promise.all([
      getNotificationPrefs(db, userId),
      db
        .select({ email: userSchema.user.email })
        .from(userSchema.user)
        .where(eq(userSchema.user.id, userId))
        .get(),
      getUserLocale(db, userId),
    ]);
    if (prefs.notifyLowBalance && owner?.email) {
      try {
        await sendLowBalanceEmail(
          notify.env,
          notify.config,
          owner.email,
          newBalance,
          LOW_CREDIT_NOTIFY_THRESHOLD,
          locale,
        );
      } catch (error) {
        console.error("[credits] low balance email failed", error);
      }
    }
  }

  return { success: true, balanceAfter: newBalance };
}
