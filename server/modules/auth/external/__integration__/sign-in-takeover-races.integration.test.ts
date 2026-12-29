import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { user } from "@/server/db/schema";
import { finishWithCode } from "@/server/modules/auth/external/finish-with-code";
import { sendSignInCode } from "@/server/modules/auth/external/sign-in-code";
import { submitSignInCode } from "@/server/modules/auth/external/submit-sign-in-code";
import { takeOverUnverifiedAccount } from "@/server/modules/auth/external/take-over-unverified-account";
import { updateUserPassword } from "@/server/modules/users/queries/update-user-password";
import { closeDatabaseConnection } from "@/tests/integration/helpers";
import {
  contextOf,
  type ReturnedAttempt,
  readAccount,
  readAttempt,
  readIdentities,
  seedAccount,
  seedReturnedAttempt,
  stubMail,
  uniqueEmail,
} from "./sign-in-scenarios";

afterEach(() => vi.restoreAllMocks());
afterAll(closeDatabaseConnection);

describe("a password change in flight during a takeover", () => {
  it("does not write the earlier holder's password back", async () => {
    // What `changePassword` read before the takeover committed.
    const read = await seedAccount({ email: uniqueEmail(), password: "old" });
    await db.transaction((tx) => takeOverUnverifiedAccount(tx, read));

    const updated = await updateUserPassword({
      userId: read.id,
      hashedPassword: "written-back",
      shouldKeepApiKeys: true,
      expectedTokenVersion: read.tokenVersion,
    });

    const [account] = await readAccount(read.email);
    expect(updated).toHaveLength(0);
    expect(account.password).toBeNull();
    expect(account.tokenVersion).toBe(read.tokenVersion + 1);
  });
});

describe("a code mailed before the account's sessions were ended", () => {
  const endSessions = async (userId: string): Promise<void> => {
    await db
      .update(user)
      .set({ tokenVersion: sql`${user.tokenVersion} + 1` })
      .where(eq(user.id, userId));
  };

  const mailCodeTo = async (email: string) => {
    const mail = stubMail();
    const returned = await seedReturnedAttempt({ email });
    await sendSignInCode({ attempt: returned.attempt, email, ip: null });

    return { ...returned, code: mail.codes[0] };
  };

  const enter = async (
    { attempt, browserHash }: ReturnedAttempt,
    code: string
  ) =>
    await submitSignInCode({
      found: {
        attempt: await readAttempt(attempt.id),
        provider: "yandex",
        browserHash,
      },
      code,
      isWipeAcknowledged: false,
      context: contextOf(),
    });

  it("links nothing after a reset", async () => {
    const account = await seedAccount({
      email: uniqueEmail(),
      password: "hash",
      emailVerified: true,
    });
    const sent = await mailCodeTo(account.email);
    await endSessions(account.id);

    expect(await enter(sent, sent.code)).toEqual({ status: "expired" });
    expect(await readIdentities(account.id)).toHaveLength(0);
  });

  it("takes nothing over for an attempt that waits for the confirmation", async () => {
    const account = await seedAccount({
      email: uniqueEmail(),
      password: "hash",
    });
    const sent = await mailCodeTo(account.email);
    expect(await enter(sent, sent.code)).toEqual({
      status: "needs_confirmation",
    });
    await endSessions(account.id);

    const result = await finishWithCode({
      browserHash: sent.browserHash,
      isWipeAcknowledged: true,
      context: contextOf(),
    });

    expect(result).toEqual({ status: "expired" });
    const [unchanged] = await readAccount(account.email);
    expect(unchanged.password).toBe("hash");
  });

  it("links nothing to an account that appeared after the code", async () => {
    const email = uniqueEmail();
    const sent = await mailCodeTo(email);
    const account = await seedAccount({ email, emailVerified: true });

    expect(await enter(sent, sent.code)).toEqual({ status: "expired" });
    expect(await readIdentities(account.id)).toHaveLength(0);
  });
});
