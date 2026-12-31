import { and, asc, eq, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/server/db/connection";
import {
  type IntegrationConnection,
  type IntegrationTool,
  integrationConnection,
  user,
} from "@/server/db/schema";
import type { IntegrationProviderId } from "@/server/modules/integrations/catalog";
import { TOOL_RULES_VERSION } from "@/server/modules/integrations/tool-definitions";

/** What a list needs; the sealed tokens stay in the database. */
export type ConnectionSummary = Pick<
  IntegrationConnection,
  "id" | "provider" | "status" | "accountLabel" | "createdAt"
>;

export const listConnectionsOfUser = (
  userId: string
): Promise<ConnectionSummary[]> =>
  db
    .select({
      id: integrationConnection.id,
      provider: integrationConnection.provider,
      status: integrationConnection.status,
      accountLabel: integrationConnection.accountLabel,
      createdAt: integrationConnection.createdAt,
    })
    .from(integrationConnection)
    .where(eq(integrationConnection.userId, userId))
    .orderBy(asc(integrationConnection.provider));

export const getConnectionOfUser = async (
  userId: string,
  provider: IntegrationProviderId
): Promise<IntegrationConnection | null> => {
  const [row] = await db
    .select()
    .from(integrationConnection)
    .where(
      and(
        eq(integrationConnection.userId, userId),
        eq(integrationConnection.provider, provider)
      )
    )
    .limit(1);

  return row ?? null;
};

/** The account's `token_version` now; null when there is no such account. */
export const readAccountTokenVersion = async (
  userId: string
): Promise<number | null> => {
  const [account] = await db
    .select({ tokenVersion: user.tokenVersion })
    .from(user)
    .where(eq(user.id, userId));

  return account?.tokenVersion ?? null;
};

/**
 * Stores a new connection in place of the old one. The old row is deleted, not
 * updated: the user may have picked another account, and what waited for an
 * approval on the old one must not run on it (`connection_id` becomes null).
 *
 * `tokenVersion` is what `readAccountTokenVersion` answered when the request
 * started. When it has moved since (a takeover, a reset, "log out
 * everywhere"), nothing is stored: whoever was thrown out must not leave a
 * service on the account.
 */
export const replaceConnection = (
  tokenVersion: number | null,
  values: Pick<
    IntegrationConnection,
    | "userId"
    | "provider"
    | "accountLabel"
    | "sealedCredentials"
    | "accessTokenExpiresAt"
    | "tools"
    | "toolsReadAt"
  >
): Promise<"stored" | "account_changed"> =>
  db.transaction(async (tx) => {
    // The lock a takeover holds while it deletes the connections, so this
    // waits for it and then sees the new version.
    const [account] = await tx
      .select({
        tokenVersion: user.tokenVersion,
        deletedAt: user.deletedAt,
      })
      .from(user)
      .where(eq(user.id, values.userId))
      .for("no key update");
    if (account?.tokenVersion !== tokenVersion || account.deletedAt) {
      return "account_changed";
    }
    // Two tabs may finish at once: without the lock both would insert.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`integration:${values.userId}:${values.provider}`}, 0))`
    );
    await tx
      .delete(integrationConnection)
      .where(
        and(
          eq(integrationConnection.userId, values.userId),
          eq(integrationConnection.provider, values.provider)
        )
      );
    await tx
      .insert(integrationConnection)
      .values({ ...values, toolsRulesVersion: TOOL_RULES_VERSION });

    return "stored";
  });

export const deleteConnection = async (
  userId: string,
  connectionId: string
): Promise<void> => {
  await db
    .delete(integrationConnection)
    .where(
      and(
        eq(integrationConnection.id, connectionId),
        eq(integrationConnection.userId, userId)
      )
    );
};

/**
 * Only over the token version that was refused, so a fresh token survives.
 * True for the caller that changed the status, not for those after it.
 */
export const markNeedsReauth = async (
  connectionId: string,
  tokenVersion: number
): Promise<boolean> => {
  const rows = await db
    .update(integrationConnection)
    .set({
      status: "needs_reauth",
      refreshLeaseUntil: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(integrationConnection.id, connectionId),
        eq(integrationConnection.tokenVersion, tokenVersion),
        ne(integrationConnection.status, "needs_reauth")
      )
    )
    .returning({ id: integrationConnection.id });

  return rows.length > 0;
};

export const saveTools = async (
  connectionId: string,
  tools: IntegrationTool[]
): Promise<void> => {
  const now = new Date();
  await db
    .update(integrationConnection)
    .set({
      tools,
      toolsReadAt: now,
      toolsRulesVersion: TOOL_RULES_VERSION,
      updatedAt: now,
    })
    .where(eq(integrationConnection.id, connectionId));
};

/** One refresh at a time: true for the caller that may do it. */
export const takeRefreshLease = async ({
  connectionId,
  tokenVersion,
  leaseMs,
}: {
  connectionId: string;
  tokenVersion: number;
  leaseMs: number;
}): Promise<boolean> => {
  const now = new Date();
  const rows = await db
    .update(integrationConnection)
    .set({ refreshLeaseUntil: new Date(now.getTime() + leaseMs) })
    .where(
      and(
        eq(integrationConnection.id, connectionId),
        eq(integrationConnection.tokenVersion, tokenVersion),
        or(
          isNull(integrationConnection.refreshLeaseUntil),
          lt(integrationConnection.refreshLeaseUntil, now)
        )
      )
    )
    .returning({ id: integrationConnection.id });

  return rows.length > 0;
};

export const releaseRefreshLease = async (
  connectionId: string
): Promise<void> => {
  await db
    .update(integrationConnection)
    .set({ refreshLeaseUntil: null })
    .where(eq(integrationConnection.id, connectionId));
};

/** Commits refreshed tokens, unless another refresh got there first. */
export const commitRefreshedTokens = async ({
  connectionId,
  tokenVersion,
  sealedCredentials,
  accessTokenExpiresAt,
}: {
  connectionId: string;
  tokenVersion: number;
  sealedCredentials: string;
  accessTokenExpiresAt: Date | null;
}): Promise<boolean> => {
  const rows = await db
    .update(integrationConnection)
    .set({
      sealedCredentials,
      accessTokenExpiresAt,
      tokenVersion: tokenVersion + 1,
      refreshLeaseUntil: null,
      status: "active",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(integrationConnection.id, connectionId),
        eq(integrationConnection.tokenVersion, tokenVersion)
      )
    )
    .returning({ id: integrationConnection.id });

  return rows.length > 0;
};
