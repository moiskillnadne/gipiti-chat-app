import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { apiKey, authSession, user } from "@/server/db/schema";
import { createApiKey } from "@/server/modules/api-keys/create-api-key";
import { API_KEY_REVOCATION_REASONS } from "@/server/modules/api-keys/policy";
import { revokeApiKey } from "@/server/modules/api-keys/revoke-api-key";
import { endAllSessions } from "@/server/modules/auth/sessions";
import {
  deleteUsers,
  seedUser,
} from "@/server/modules/projects/__integration__/seed-project-data";
import { getUserTokenVersion } from "@/server/modules/users/queries/get-token-version";
import { updateUserPassword } from "@/server/modules/users/queries/update-user-password";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const NEW_HASH = "new-password-hash";
const TRIGGER_NAME = "test_refuse_api_key_revocation";
const COMMIT_TRIGGER_NAME = "test_refuse_user_commit";
const FUNCTION_NAME = "test_refuse_statement";
const createdUserIds: string[] = [];

const newUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

const createKey = async (userId: string): Promise<string> => {
  const result = await createApiKey({
    userId,
    expectedTokenVersion: (await getUserTokenVersion(userId)) ?? 0,
    name: "key",
    spendLimitMinor: null,
    expiresAt: null,
  });
  if (result.kind !== "created") {
    throw new Error(`expected created, got ${result.kind}`);
  }

  return result.apiKey.id;
};

const NEW_KEY = {
  name: "late key",
  spendLimitMinor: null,
  expiresAt: null,
} as const;

const countKeys = async (userId: string): Promise<number> =>
  (await db.select().from(apiKey).where(eq(apiKey.userId, userId))).length;

const countActiveKeys = async (userId: string): Promise<number> =>
  (await db.select().from(apiKey).where(eq(apiKey.userId, userId))).filter(
    (row) => row.revokedAt === null
  ).length;

const readKey = async (keyId: string) => {
  const [row] = await db.select().from(apiKey).where(eq(apiKey.id, keyId));

  return row;
};

const seedLiveSession = async (userId: string): Promise<string> => {
  const [created] = await db
    .insert(authSession)
    .values({
      userId,
      clientKind: "mobile",
      absoluteExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    })
    .returning({ id: authSession.id });

  return created.id;
};

const dropTestTriggers = async (): Promise<void> => {
  await db.execute(
    sql.raw(`DROP TRIGGER IF EXISTS ${TRIGGER_NAME} ON "ApiKey"`)
  );
  await db.execute(
    sql.raw(`DROP TRIGGER IF EXISTS ${COMMIT_TRIGGER_NAME} ON "User"`)
  );
  await db.execute(sql.raw(`DROP FUNCTION IF EXISTS ${FUNCTION_NAME}()`));
};

const createRefusingFunction = async (): Promise<void> => {
  await db.execute(
    sql.raw(`
      CREATE OR REPLACE FUNCTION ${FUNCTION_NAME}() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'integration test: refused'; END; $$ LANGUAGE plpgsql`)
  );
};

/** Makes the revoke statement itself fail. */
const refuseApiKeyUpdates = async (): Promise<void> => {
  await createRefusingFunction();
  await db.execute(
    sql.raw(`
      CREATE TRIGGER ${TRIGGER_NAME} BEFORE UPDATE ON "ApiKey"
      FOR EACH ROW EXECUTE FUNCTION ${FUNCTION_NAME}()`)
  );
};

/**
 * Makes the outer transaction fail at commit, after every statement of it,
 * the key revocation included, has run.
 */
const refuseCommitOfUserUpdates = async (userId: string): Promise<void> => {
  await createRefusingFunction();
  await db.execute(
    sql.raw(`
      CREATE CONSTRAINT TRIGGER ${COMMIT_TRIGGER_NAME}
      AFTER UPDATE ON "User" DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW WHEN (NEW.id = '${userId}')
      EXECUTE FUNCTION ${FUNCTION_NAME}()`)
  );
};

beforeAll(async () => {
  // A run that was killed leaves its triggers behind.
  await dropTestTriggers();
});

afterEach(async () => {
  await dropTestTriggers();
  await deleteUsers(createdUserIds.splice(0));
});

afterAll(async () => {
  await dropTestTriggers();
  await closeDatabaseConnection();
});

describe("password reset and API keys", () => {
  it("revokes every active key of the account with reason password_reset", async () => {
    const userId = await newUser();
    const otherUserId = await newUser();
    const keyIds = [await createKey(userId), await createKey(userId)];
    const otherKeyId = await createKey(otherUserId);

    await updateUserPassword({ userId, hashedPassword: NEW_HASH });

    for (const keyId of keyIds) {
      const row = await readKey(keyId);
      expect(row.revokedAt).not.toBeNull();
      expect(row.revokedReason).toBe(API_KEY_REVOCATION_REASONS.passwordReset);
    }
    expect((await readKey(otherKeyId)).revokedAt).toBeNull();
  });

  it("keeps the reason and time of a key that was already revoked", async () => {
    const userId = await newUser();
    const keyId = await createKey(userId);
    await revokeApiKey({
      userId,
      keyId,
      reason: API_KEY_REVOCATION_REASONS.user,
    });
    const before = await readKey(keyId);

    await updateUserPassword({ userId, hashedPassword: NEW_HASH });

    const after = await readKey(keyId);
    expect(after.revokedReason).toBe(API_KEY_REVOCATION_REASONS.user);
    expect(after.revokedAt).toEqual(before.revokedAt);
  });

  it("leaves the keys active for a plain password change", async () => {
    const userId = await newUser();
    const keyId = await createKey(userId);

    await updateUserPassword({
      userId,
      hashedPassword: NEW_HASH,
      shouldKeepApiKeys: true,
    });

    expect((await readKey(keyId)).revokedAt).toBeNull();
    expect(await getUserTokenVersion(userId)).toBe(1);
  });

  it("rolls the whole reset back when revoking the keys fails", async () => {
    const userId = await newUser();
    const keyId = await createKey(userId);
    await refuseApiKeyUpdates();

    await expect(
      updateUserPassword({ userId, hashedPassword: NEW_HASH })
    ).rejects.toThrow();

    expect((await readKey(keyId)).revokedAt).toBeNull();
    expect(await getUserTokenVersion(userId)).toBe(0);
    const [stored] = await db.select().from(user).where(eq(user.id, userId));
    expect(stored.password).not.toBe(NEW_HASH);
  });

  it("rolls the key revocation back when the transaction fails after it", async () => {
    const userId = await newUser();
    const keyId = await createKey(userId);
    await refuseCommitOfUserUpdates(userId);

    await expect(
      updateUserPassword({ userId, hashedPassword: NEW_HASH })
    ).rejects.toThrow();

    expect((await readKey(keyId)).revokedAt).toBeNull();
    expect(await getUserTokenVersion(userId)).toBe(0);
  });

  it("refuses a key created with the version read before the reset", async () => {
    const userId = await newUser();
    const expectedTokenVersion = (await getUserTokenVersion(userId)) ?? 0;
    await updateUserPassword({ userId, hashedPassword: NEW_HASH });

    const result = await createApiKey({
      ...NEW_KEY,
      userId,
      expectedTokenVersion,
    });

    expect(result).toEqual({ kind: "credentials_changed" });
    expect(await countKeys(userId)).toBe(0);
  });

  it("refuses such a key after a plain change too, and leaves the existing keys active", async () => {
    const userId = await newUser();
    const keyId = await createKey(userId);
    const expectedTokenVersion = (await getUserTokenVersion(userId)) ?? 0;
    await updateUserPassword({
      userId,
      hashedPassword: NEW_HASH,
      shouldKeepApiKeys: true,
    });

    const result = await createApiKey({
      ...NEW_KEY,
      userId,
      expectedTokenVersion,
    });

    expect(result).toEqual({ kind: "credentials_changed" });
    expect(await countKeys(userId)).toBe(1);
    expect((await readKey(keyId)).revokedAt).toBeNull();
  });

  it("leaves no live key when a reset and a create with the old version run together", async () => {
    const userIds = await Promise.all(Array.from({ length: 6 }, newUser));

    await Promise.all(
      userIds.map(async (userId, index) => {
        const create = createApiKey({
          ...NEW_KEY,
          userId,
          expectedTokenVersion: 0,
        });
        const reset = updateUserPassword({ userId, hashedPassword: NEW_HASH });
        await (index % 2 === 0
          ? Promise.all([create, reset])
          : Promise.all([reset, create]));
      })
    );

    for (const userId of userIds) {
      expect(await countActiveKeys(userId)).toBe(0);
    }
  });
});

describe("log out everywhere and API keys", () => {
  it("revokes the account's keys with reason logout_all, and only theirs", async () => {
    const userId = await newUser();
    const otherUserId = await newUser();
    const keyId = await createKey(userId);
    const otherKeyId = await createKey(otherUserId);

    await endAllSessions(userId);

    const row = await readKey(keyId);
    expect(row.revokedAt).not.toBeNull();
    expect(row.revokedReason).toBe(API_KEY_REVOCATION_REASONS.logoutAll);
    expect((await readKey(otherKeyId)).revokedAt).toBeNull();
  });

  it("rolls the sessions and the token version back when revoking the keys fails", async () => {
    const userId = await newUser();
    const keyId = await createKey(userId);
    const sessionId = await seedLiveSession(userId);
    await refuseApiKeyUpdates();

    await expect(endAllSessions(userId)).rejects.toThrow();

    expect((await readKey(keyId)).revokedAt).toBeNull();
    expect(await getUserTokenVersion(userId)).toBe(0);
    const [session] = await db
      .select()
      .from(authSession)
      .where(eq(authSession.id, sessionId));
    expect(session.revokedAt).toBeNull();
  });

  it("rolls the key revocation back when the transaction fails after it", async () => {
    const userId = await newUser();
    const keyId = await createKey(userId);
    await refuseCommitOfUserUpdates(userId);

    await expect(endAllSessions(userId)).rejects.toThrow();

    expect((await readKey(keyId)).revokedAt).toBeNull();
    expect(await getUserTokenVersion(userId)).toBe(0);
  });

  it("refuses a key created with the version read before the logout", async () => {
    const userId = await newUser();
    const expectedTokenVersion = (await getUserTokenVersion(userId)) ?? 0;
    await endAllSessions(userId);

    const result = await createApiKey({
      ...NEW_KEY,
      userId,
      expectedTokenVersion,
    });

    expect(result).toEqual({ kind: "credentials_changed" });
    expect(await countKeys(userId)).toBe(0);
  });
});
