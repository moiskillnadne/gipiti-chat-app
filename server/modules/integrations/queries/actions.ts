import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/server/db/connection";
import { type IntegrationAction, integrationAction } from "@/server/db/schema";
import type { ServicePrompt } from "@/server/modules/integrations/service-prompt";

export const insertAction = async (
  values: Pick<
    IntegrationAction,
    | "userId"
    | "chatId"
    | "connectionId"
    | "provider"
    | "toolName"
    | "toolArguments"
    | "targetLabels"
    | "expiresAt"
  >
): Promise<string> => {
  const [row] = await db
    .insert(integrationAction)
    .values(values)
    .returning({ id: integrationAction.id });
  if (!row) {
    throw new Error("The integration action was not stored");
  }

  return row.id;
};

export const getActionOfUser = async (
  userId: string,
  actionId: string
): Promise<IntegrationAction | null> => {
  const [row] = await db
    .select()
    .from(integrationAction)
    .where(
      and(
        eq(integrationAction.id, actionId),
        eq(integrationAction.userId, userId)
      )
    )
    .limit(1);

  return row ?? null;
};

export const listActionsOfUser = (
  userId: string,
  actionIds: string[]
): Promise<IntegrationAction[]> =>
  db
    .select()
    .from(integrationAction)
    .where(
      and(
        inArray(integrationAction.id, actionIds),
        eq(integrationAction.userId, userId)
      )
    );

/**
 * The user's answer. One statement, so of two clicks (or two tabs) only one
 * gets the row back, and an approved change runs once.
 */
export const decideAction = async ({
  userId,
  actionId,
  status,
  servicePrompt,
}: {
  userId: string;
  actionId: string;
  status: "running" | "denied";
  /** The question as it was read: a newer one is not decided by this answer. */
  servicePrompt: ServicePrompt | null;
}): Promise<IntegrationAction | null> => {
  const question = servicePrompt ? JSON.stringify(servicePrompt) : null;
  const now = new Date();
  const [row] = await db
    .update(integrationAction)
    .set({ status, decidedAt: now })
    .where(
      and(
        eq(integrationAction.id, actionId),
        eq(integrationAction.userId, userId),
        eq(integrationAction.status, "pending"),
        gt(integrationAction.expiresAt, now),
        sql`${integrationAction.servicePrompt} IS NOT DISTINCT FROM ${question}::jsonb`
      )
    )
    .returning();

  return row ?? null;
};

export const finishAction = async (
  actionId: string,
  status: "succeeded" | "failed" | "denied" | "unknown",
  resultSummary: string | null,
  servicePrompt?: ServicePrompt
): Promise<void> => {
  await db
    .update(integrationAction)
    .set({ status, resultSummary, servicePrompt, finishedAt: new Date() })
    .where(
      and(
        eq(integrationAction.id, actionId),
        eq(integrationAction.status, "running")
      )
    );
};

/**
 * A claimed action goes back to waiting, with the question the service asked.
 * The wait starts anew, so the question does not expire as it is shown.
 */
export const askUser = async (
  actionId: string,
  servicePrompt: ServicePrompt,
  expiresAt: Date
): Promise<void> => {
  await db
    .update(integrationAction)
    .set({ status: "pending", decidedAt: null, servicePrompt, expiresAt })
    .where(
      and(
        eq(integrationAction.id, actionId),
        eq(integrationAction.status, "running")
      )
    );
};
