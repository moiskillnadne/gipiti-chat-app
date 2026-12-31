import { and, eq, gt, lt, lte } from "drizzle-orm";
import { db } from "@/server/db/connection";
import { integrationOAuthState } from "@/server/db/schema";
import type { IntegrationProviderId } from "@/server/modules/integrations/catalog";

export type OAuthStateRow = {
  provider: IntegrationProviderId;
  sealedPayload: string;
};

/** Also clears the user's expired rows, so no cron is needed for them. */
export const insertOAuthState = async (values: {
  stateHash: string;
  userId: string;
  provider: IntegrationProviderId;
  sealedPayload: string;
  expiresAt: Date;
}): Promise<void> => {
  await db
    .delete(integrationOAuthState)
    .where(
      and(
        eq(integrationOAuthState.userId, values.userId),
        lt(integrationOAuthState.expiresAt, new Date())
      )
    );
  await db.insert(integrationOAuthState).values(values);
};

/** Takes the state out: it works once, and only for the user who started. */
export const consumeOAuthState = async (
  stateHash: string,
  userId: string
): Promise<OAuthStateRow | null> => {
  const [row] = await db
    .delete(integrationOAuthState)
    .where(
      and(
        eq(integrationOAuthState.stateHash, stateHash),
        eq(integrationOAuthState.userId, userId),
        gt(integrationOAuthState.expiresAt, new Date())
      )
    )
    .returning({
      provider: integrationOAuthState.provider,
      sealedPayload: integrationOAuthState.sealedPayload,
    });

  return row ?? null;
};

/** Whether this user's attempt is still stored but its time is over. */
export const isOAuthStateExpired = async (
  stateHash: string,
  userId: string
): Promise<boolean> => {
  const [row] = await db
    .select({ stateHash: integrationOAuthState.stateHash })
    .from(integrationOAuthState)
    .where(
      and(
        eq(integrationOAuthState.stateHash, stateHash),
        eq(integrationOAuthState.userId, userId),
        lte(integrationOAuthState.expiresAt, new Date())
      )
    );

  return row !== undefined;
};
