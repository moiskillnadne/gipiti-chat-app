import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it } from "vitest";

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
const createdUserIds: string[] = [];

const newUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

const createKey = async (userId: string): Promise<string> => {
  const result = await createApiKey({
    userId,
    name: "key",
    spendLimitMinor: null,
    expiresAt: null,
  });
  if (result.kind !== "created") {
    throw new Error(`expected created, got ${result.kind}`);
  }

  return result.apiKey.id;
};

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

afterEach(async () => {
  await db.execute(
    sql.raw(`DROP TRIGGER IF EXISTS ${TRIGGER_NAME} ON "ApiKey"`)
  );
  await deleteUsers(createdUserIds.splice(0));
});

afterAll(async () => {
  await db.execute(sql.raw(`DROP FUNCTION IF EXISTS ${TRIGGER_NAME}()`));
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
    await db.execute(
      sql.raw(`
        CREATE OR REPLACE FUNCTION ${TRIGGER_NAME}() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'refused'; END; $$ LANGUAGE plpgsql`)
    );
    await db.execute(
      sql.raw(`
        CREATE TRIGGER ${TRIGGER_NAME} BEFORE UPDATE ON "ApiKey"
        FOR EACH ROW EXECUTE FUNCTION ${TRIGGER_NAME}()`)
    );

    await expect(
      updateUserPassword({ userId, hashedPassword: NEW_HASH })
    ).rejects.toThrow();

    expect((await readKey(keyId)).revokedAt).toBeNull();
    expect(await getUserTokenVersion(userId)).toBe(0);
    const [stored] = await db.select().from(user).where(eq(user.id, userId));
    expect(stored.password).not.toBe(NEW_HASH);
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
    await db.execute(
      sql.raw(`
        CREATE OR REPLACE FUNCTION ${TRIGGER_NAME}() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'refused'; END; $$ LANGUAGE plpgsql`)
    );
    await db.execute(
      sql.raw(`
        CREATE TRIGGER ${TRIGGER_NAME} BEFORE UPDATE ON "ApiKey"
        FOR EACH ROW EXECUTE FUNCTION ${TRIGGER_NAME}()`)
    );

    await expect(endAllSessions(userId)).rejects.toThrow();

    expect((await readKey(keyId)).revokedAt).toBeNull();
    expect(await getUserTokenVersion(userId)).toBe(0);
    const [session] = await db
      .select()
      .from(authSession)
      .where(eq(authSession.id, sessionId));
    expect(session.revokedAt).toBeNull();
  });
});
