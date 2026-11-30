import type { DatabaseExecutor } from "@/server/db/connection";
import { type PaymentIntent, paymentIntent } from "@/server/db/schema";

export type NewPaymentIntent = {
  sessionId: string;
  userId: string;
  kind: PaymentIntent["kind"];
  subscriptionId: string | null;
  currencyCode: string;
  amountMinor: number;
  idempotencyKey: string;
  expiresAt: Date;
  metadata: PaymentIntent["metadata"];
};

export const insertPaymentIntent = async (
  input: NewPaymentIntent,
  executor: DatabaseExecutor
): Promise<PaymentIntent> => {
  const [created] = await executor
    .insert(paymentIntent)
    .values({
      sessionId: input.sessionId,
      userId: input.userId,
      kind: input.kind,
      subscriptionId: input.subscriptionId,
      currencyCode: input.currencyCode,
      amount: input.amountMinor,
      status: "pending",
      idempotencyKey: input.idempotencyKey,
      expiresAt: input.expiresAt,
      metadata: input.metadata,
    })
    .returning();

  return created;
};
