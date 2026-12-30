import { and, eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { type SignInAttempt, user, userIdentity } from "@/server/db/schema";
import { notifyServiceLinked } from "@/server/modules/auth/external/notify-service-linked";
import {
  findIdentityOwner,
  insertIdentity,
  lockServiceAccount,
  type ServiceAccountKey,
} from "@/server/modules/auth/external/queries/user-identities";

export type LinkServiceResult =
  | { status: "linked" }
  | {
      status: "link_failed";
      code: "taken" | "already_connected" | "unavailable";
    };

/**
 * Adds a service account to the signed-in account that asked for it, under a
 * lock on the account's row and only while its token version is the one the
 * attempt was made under: whoever was thrown out by a takeover or a reset
 * cannot finish a link.
 */
export const linkService = async ({
  attempt,
  key,
  email,
}: {
  attempt: SignInAttempt;
  key: ServiceAccountKey;
  email: string | null;
}): Promise<LinkServiceResult> => {
  const { userId, accountTokenVersion } = attempt;
  /** Set only when this call added the identity. */
  let noticeTo: string | null = null;

  const result = await db.transaction(
    async (tx): Promise<LinkServiceResult> => {
      const [account] = userId
        ? await tx
            .select({
              id: user.id,
              email: user.email,
              emailVerified: user.emailVerified,
              tokenVersion: user.tokenVersion,
            })
            .from(user)
            .where(eq(user.id, userId))
            .for("no key update")
        : [];
      if (!account || account.tokenVersion !== accountTokenVersion) {
        return { status: "link_failed", code: "unavailable" };
      }

      await lockServiceAccount(tx, key);
      const owner = await findIdentityOwner(key, tx);
      if (owner) {
        return owner.userId === account.id
          ? { status: "linked" }
          : { status: "link_failed", code: "taken" };
      }
      const [other] = await tx
        .select({ id: userIdentity.id })
        .from(userIdentity)
        .where(
          and(
            eq(userIdentity.userId, account.id),
            eq(userIdentity.provider, key.provider)
          )
        );
      if (other) {
        return { status: "link_failed", code: "already_connected" };
      }
      await insertIdentity(tx, { ...key, userId: account.id, email });
      noticeTo = account.emailVerified ? account.email : null;

      return { status: "linked" };
    }
  );
  if (noticeTo) {
    await notifyServiceLinked(noticeTo, key.provider);
  }

  return result;
};
