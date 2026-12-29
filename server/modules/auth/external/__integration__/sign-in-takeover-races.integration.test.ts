import { afterAll, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { takeOverUnverifiedAccount } from "@/server/modules/auth/external/take-over-unverified-account";
import { updateUserPassword } from "@/server/modules/users/queries/update-user-password";
import { closeDatabaseConnection } from "@/tests/integration/helpers";
import { readAccount, seedAccount, uniqueEmail } from "./sign-in-scenarios";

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
