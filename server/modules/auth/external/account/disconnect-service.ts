import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { user, userIdentity } from "@/server/db/schema";
import { parseProviderId } from "@/server/modules/auth/external/parse-provider-id";
import { deleteIdentities } from "@/server/modules/auth/external/queries/user-identities";

export type DisconnectServiceResult =
  /** Also when it was not connected. */
  | { status: "disconnected" }
  /** There would be no way left to sign in. */
  | { status: "last_method" }
  | { status: "unknown_service" };

/**
 * Removes a service from an account. The ways in are counted under a lock on
 * the account's row, so two parallel requests leave one.
 */
export const disconnectService = async (
  userId: string,
  requested: string
): Promise<DisconnectServiceResult> => {
  const provider = parseProviderId(requested);
  if (!provider) {
    return { status: "unknown_service" };
  }

  return await db.transaction(async (tx): Promise<DisconnectServiceResult> => {
    const [account] = await tx
      .select({ password: user.password })
      .from(user)
      .where(eq(user.id, userId))
      .for("no key update");
    const connected = await tx
      .select({ provider: userIdentity.provider })
      .from(userIdentity)
      .where(eq(userIdentity.userId, userId));
    if (!(account && connected.some((one) => one.provider === provider))) {
      return { status: "disconnected" };
    }

    const waysIn = connected.length + (account.password === null ? 0 : 1);
    if (waysIn <= 1) {
      return { status: "last_method" };
    }
    await deleteIdentities(tx, userId, provider);

    return { status: "disconnected" };
  });
};
