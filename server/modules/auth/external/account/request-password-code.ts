import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import { ATTEMPT_TTL_MS } from "@/server/modules/auth/external/attempt-policy";
import { openPasswordAttempt } from "@/server/modules/auth/external/queries/password-attempts";
import {
  type SendSignInCodeResult,
  sendSignInCode,
} from "@/server/modules/auth/external/sign-in-code";

export type RequestPasswordCodeResult =
  | SendSignInCodeResult
  | { status: "password_already_set" }
  | { status: "no_account" };

/** Mails a code to the account's address, for setting the first password. */
export const requestPasswordCode = async ({
  userId,
  ip,
}: {
  userId: string;
  ip: string | null;
}): Promise<RequestPasswordCodeResult> => {
  const opened = await db.transaction(async (tx) => {
    const [account] = await tx
      .select({
        email: user.email,
        password: user.password,
        tokenVersion: user.tokenVersion,
        deletedAt: user.deletedAt,
      })
      .from(user)
      .where(eq(user.id, userId))
      .for("no key update");
    // A request in flight must not mail a code to a deleted account's stub.
    if (!account || account.deletedAt) {
      return { status: "no_account" } as const;
    }
    if (account.password !== null) {
      return { status: "password_already_set" } as const;
    }
    const attempt = await openPasswordAttempt(tx, {
      userId,
      accountTokenVersion: account.tokenVersion,
      expiresAt: new Date(Date.now() + ATTEMPT_TTL_MS),
    });

    return { status: "opened", attempt, email: account.email } as const;
  });

  return opened.status === "opened"
    ? await sendSignInCode({
        attempt: opened.attempt,
        email: opened.email,
        ip,
      })
    : opened;
};
