import { eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { apiKey, user } from "@/server/db/schema";
import {
  type CreateApiKeyResult,
  createApiKey,
} from "@/server/modules/api-keys/create-api-key";
import { hashApiKey } from "@/server/modules/api-keys/hash-key";
import { isWellFormedApiKey } from "@/server/modules/api-keys/key-format";
import { listApiKeys } from "@/server/modules/api-keys/list-api-keys";
import {
  LAST_USED_WRITE_INTERVAL_MS,
  MAX_ACTIVE_API_KEYS,
} from "@/server/modules/api-keys/policy";
import { countActiveApiKeysOfUser } from "@/server/modules/api-keys/queries/count-active-api-keys";
import { getApiKeyByHash } from "@/server/modules/api-keys/queries/get-api-key-by-hash";
import { touchApiKeyLastUsed } from "@/server/modules/api-keys/queries/touch-api-key-last-used";
import {
  revokeAllApiKeys,
  revokeApiKey,
} from "@/server/modules/api-keys/revoke-api-key";
import { updateApiKey } from "@/server/modules/api-keys/update-api-key";
import {
  deleteUsers,
  seedUser,
} from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const createdUserIds: string[] = [];
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

const newUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

const createKey = async (
  userId: string,
  name = "key"
): Promise<Extract<CreateApiKeyResult, { kind: "created" }>> => {
  const result = await createApiKey({
    expectedTokenVersion: 0,
    userId,
    name,
    spendLimitMinor: null,
    expiresAt: null,
  });
  if (result.kind !== "created") {
    throw new Error(`expected created, got ${result.kind}`);
  }

  return result;
};

afterEach(async () => {
  await deleteUsers(createdUserIds.splice(0));
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("createApiKey", () => {
  it("stores the errors-as-answer option, off unless asked", async () => {
    const userId = await newUser();

    const plain = await createKey(userId);
    const asked = await createApiKey({
      expectedTokenVersion: 0,
      userId,
      name: "asked",
      spendLimitMinor: null,
      expiresAt: null,
      shouldAnswerErrorsAsText: true,
    });

    expect(plain.apiKey.shouldAnswerErrorsAsText).toBe(false);
    expect(asked).toMatchObject({
      kind: "created",
      apiKey: { shouldAnswerErrorsAsText: true },
    });
  });

  it("stores only the hash of the secret and finds the key by it", async () => {
    const userId = await newUser();

    const created = await createKey(userId, "  CI key  ");

    expect(isWellFormedApiKey(created.secret)).toBe(true);
    expect(created.apiKey.keyHash).toBe(hashApiKey(created.secret));
    expect(created.apiKey.name).toBe("CI key");
    expect(created.apiKey.keyLast4).toBe(created.secret.slice(-4));
    expect(created.secret.startsWith(created.apiKey.keyPrefix)).toBe(true);

    const found = await getApiKeyByHash(hashApiKey(created.secret));
    expect(found?.id).toBe(created.apiKey.id);
    expect(JSON.stringify(found)).not.toContain(created.secret);
    expect(await getApiKeyByHash(hashApiKey("sk-gipiti-unknown"))).toBeNull();
  });

  it("refuses the 11th active key", async () => {
    const userId = await newUser();
    for (let index = 0; index < MAX_ACTIVE_API_KEYS; index += 1) {
      await createKey(userId, `key ${index}`);
    }

    const eleventh = await createApiKey({
      expectedTokenVersion: 0,
      userId,
      name: "one too many",
      spendLimitMinor: null,
      expiresAt: null,
    });

    expect(eleventh).toEqual({
      kind: "limit_reached",
      limit: MAX_ACTIVE_API_KEYS,
    });
    expect(await listApiKeys(userId)).toHaveLength(MAX_ACTIVE_API_KEYS);
  });

  it("frees a place when a key is revoked or has expired", async () => {
    const userId = await newUser();
    const keys: Awaited<ReturnType<typeof createKey>>[] = [];
    for (let index = 0; index < MAX_ACTIVE_API_KEYS; index += 1) {
      keys.push(await createKey(userId, `key ${index}`));
    }

    await revokeApiKey({
      userId,
      keyId: keys[0].apiKey.id,
      reason: "user",
    });
    await db
      .update(apiKey)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(apiKey.id, keys[1].apiKey.id));

    const first = await createApiKey({
      expectedTokenVersion: 0,
      userId,
      name: "after revoke",
      spendLimitMinor: null,
      expiresAt: null,
    });
    const second = await createApiKey({
      expectedTokenVersion: 0,
      userId,
      name: "after expiry",
      spendLimitMinor: null,
      expiresAt: null,
    });
    const third = await createApiKey({
      expectedTokenVersion: 0,
      userId,
      name: "full again",
      spendLimitMinor: null,
      expiresAt: null,
    });

    expect(first.kind).toBe("created");
    expect(second.kind).toBe("created");
    expect(third.kind).toBe("limit_reached");
  });

  it("lets two parallel creates at 9 keys end with exactly 10", async () => {
    const userId = await newUser();
    for (let index = 0; index < MAX_ACTIVE_API_KEYS - 1; index += 1) {
      await createKey(userId, `key ${index}`);
    }

    const results = await Promise.all(
      [1, 2, 3].map((attempt) =>
        createApiKey({
          expectedTokenVersion: 0,
          userId,
          name: `parallel ${attempt}`,
          spendLimitMinor: null,
          expiresAt: null,
        })
      )
    );

    expect(results.filter((result) => result.kind === "created")).toHaveLength(
      1
    );
    expect(
      results.filter((result) => result.kind === "limit_reached")
    ).toHaveLength(2);
    expect(await listApiKeys(userId)).toHaveLength(MAX_ACTIVE_API_KEYS);
  });

  it("refuses invalid input without writing", async () => {
    const userId = await newUser();

    const result = await createApiKey({
      expectedTokenVersion: 0,
      userId,
      name: "   ",
      spendLimitMinor: null,
      expiresAt: null,
    });

    expect(result).toEqual({ kind: "invalid_input", error: "invalid_name" });
    expect(await listApiKeys(userId)).toHaveLength(0);
  });

  it("answers user_not_found for an unknown account", async () => {
    const result = await createApiKey({
      expectedTokenVersion: 0,
      userId: "00000000-0000-4000-8000-000000000000",
      name: "ghost",
      spendLimitMinor: null,
      expiresAt: null,
    });

    expect(result).toEqual({ kind: "user_not_found" });
  });
});

describe("listApiKeys", () => {
  it("lists all keys of the user newest first, revoked ones included", async () => {
    const userId = await newUser();
    const other = await newUser();
    const first = await createKey(userId, "first");
    const second = await createKey(userId, "second");
    await createKey(other, "not mine");
    await revokeApiKey({ userId, keyId: first.apiKey.id, reason: "user" });

    const keys = await listApiKeys(userId);

    expect(keys.map((key) => key.id)).toEqual([
      second.apiKey.id,
      first.apiKey.id,
    ]);
  });
});

describe("revokeApiKey", () => {
  it("is idempotent and keeps the first reason", async () => {
    const userId = await newUser();
    const { apiKey: created } = await createKey(userId);

    const firstResult = await revokeApiKey({
      userId,
      keyId: created.id,
      reason: "user",
    });
    const secondResult = await revokeApiKey({
      userId,
      keyId: created.id,
      reason: "admin",
    });

    expect(firstResult).toEqual({ kind: "revoked" });
    expect(secondResult).toEqual({ kind: "revoked" });
    const [row] = await db
      .select()
      .from(apiKey)
      .where(eq(apiKey.id, created.id));
    expect(row.revokedReason).toBe("user");
    expect(row.revokedAt).not.toBeNull();
  });

  it("does not revoke or reveal another user's key", async () => {
    const owner = await newUser();
    const stranger = await newUser();
    const { apiKey: created } = await createKey(owner);

    const result = await revokeApiKey({
      userId: stranger,
      keyId: created.id,
      reason: "user",
    });

    expect(result).toEqual({ kind: "not_found" });
    const [row] = await db
      .select()
      .from(apiKey)
      .where(eq(apiKey.id, created.id));
    expect(row.revokedAt).toBeNull();
  });
});

describe("revokeAllApiKeys", () => {
  it("revokes every live key of the user only, and counts them", async () => {
    const userId = await newUser();
    const other = await newUser();
    const alreadyRevoked = await createKey(userId, "old");
    await createKey(userId, "live 1");
    await createKey(userId, "live 2");
    const othersKey = await createKey(other, "other");
    await revokeApiKey({
      userId,
      keyId: alreadyRevoked.apiKey.id,
      reason: "user",
    });

    const revokedCount = await revokeAllApiKeys({
      userId,
      reason: "password_reset",
    });

    expect(revokedCount).toBe(2);
    const keys = await listApiKeys(userId);
    expect(keys.every((key) => key.revokedAt !== null)).toBe(true);
    expect(
      keys.filter((key) => key.revokedReason === "password_reset")
    ).toHaveLength(2);
    const [untouched] = await db
      .select()
      .from(apiKey)
      .where(eq(apiKey.id, othersKey.apiKey.id));
    expect(untouched.revokedAt).toBeNull();
  });

  it("runs inside the caller's transaction and rolls back with it", async () => {
    const userId = await newUser();
    await createKey(userId);

    const rolledBack = db.transaction(async (tx) => {
      const revokedCount = await revokeAllApiKeys({
        userId,
        reason: "logout_all",
        tx,
      });
      expect(revokedCount).toBe(1);
      throw new Error("rollback");
    });

    await expect(rolledBack).rejects.toThrow("rollback");

    const [row] = await listApiKeys(userId);
    expect(row.revokedAt).toBeNull();
  });
});

describe("updateApiKey", () => {
  it("changes name, limit and expiry, and null clears limit and expiry", async () => {
    const userId = await newUser();
    const { apiKey: created } = await createKey(userId);

    const changed = await updateApiKey({
      userId,
      keyId: created.id,
      name: "  renamed ",
      spendLimitMinor: 100_000,
      expiresAt: FUTURE,
    });
    const cleared = await updateApiKey({
      userId,
      keyId: created.id,
      spendLimitMinor: null,
      expiresAt: null,
    });

    expect(changed.kind).toBe("updated");
    if (changed.kind === "updated") {
      expect(changed.apiKey.name).toBe("renamed");
      expect(changed.apiKey.spendLimitMinor).toBe(100_000);
      expect(changed.apiKey.expiresAt?.getTime()).toBe(FUTURE.getTime());
    }
    expect(cleared.kind).toBe("updated");
    if (cleared.kind === "updated") {
      expect(cleared.apiKey.name).toBe("renamed");
      expect(cleared.apiKey.spendLimitMinor).toBeNull();
      expect(cleared.apiKey.expiresAt).toBeNull();
    }
  });

  it("turns the errors-as-answer option on and off without touching the rest", async () => {
    const userId = await newUser();
    const { apiKey: created } = await createKey(userId);

    const turnedOn = await updateApiKey({
      userId,
      keyId: created.id,
      shouldAnswerErrorsAsText: true,
    });
    const renamed = await updateApiKey({
      userId,
      keyId: created.id,
      name: "renamed",
    });
    const turnedOff = await updateApiKey({
      userId,
      keyId: created.id,
      shouldAnswerErrorsAsText: false,
    });

    expect(created.shouldAnswerErrorsAsText).toBe(false);
    expect(turnedOn).toMatchObject({
      kind: "updated",
      apiKey: { shouldAnswerErrorsAsText: true },
    });
    expect(renamed).toMatchObject({
      kind: "updated",
      apiKey: { shouldAnswerErrorsAsText: true, name: "renamed" },
    });
    expect(turnedOff).toMatchObject({
      kind: "updated",
      apiKey: { shouldAnswerErrorsAsText: false },
    });
  });

  it("is not_found for a revoked key and for another user's key", async () => {
    const owner = await newUser();
    const stranger = await newUser();
    const { apiKey: created } = await createKey(owner);

    const byStranger = await updateApiKey({
      userId: stranger,
      keyId: created.id,
      name: "mine now",
    });
    await revokeApiKey({ userId: owner, keyId: created.id, reason: "user" });
    const afterRevoke = await updateApiKey({
      userId: owner,
      keyId: created.id,
      name: "too late",
    });

    expect(byStranger).toEqual({ kind: "not_found" });
    expect(afterRevoke).toEqual({ kind: "not_found" });
  });

  it("refuses invalid input", async () => {
    const userId = await newUser();
    const { apiKey: created } = await createKey(userId);

    const result = await updateApiKey({
      userId,
      keyId: created.id,
      spendLimitMinor: 0,
    });

    expect(result).toEqual({
      kind: "invalid_input",
      error: "invalid_spend_limit",
    });
  });
});

describe("editing expired keys and malformed ids", () => {
  it("cannot reactivate an expired key past the limit", async () => {
    const userId = await newUser();
    for (let index = 0; index < MAX_ACTIVE_API_KEYS; index += 1) {
      await createKey(userId, `key ${index}`);
    }
    // The 11th create would be refused, so insert the expired key directly.
    const [spare] = await db
      .insert(apiKey)
      .values({
        userId,
        name: "expired",
        keyHash: hashApiKey("expired-key-for-test"),
        keyPrefix: "sk-gipiti-xxxx",
        keyLast4: "test",
        expiresAt: new Date(Date.now() - 1000),
      })
      .returning();

    const toFuture = await updateApiKey({
      userId,
      keyId: spare.id,
      expiresAt: FUTURE,
    });
    const toNull = await updateApiKey({
      userId,
      keyId: spare.id,
      expiresAt: null,
    });

    expect(toFuture).toEqual({ kind: "not_found" });
    expect(toNull).toEqual({ kind: "not_found" });
    expect(await countActiveApiKeysOfUser({ userId, now: new Date() })).toBe(
      MAX_ACTIVE_API_KEYS
    );
  });

  it("extends the expiry of a still-active key", async () => {
    const userId = await newUser();
    const soon = new Date(Date.now() + 60_000);
    const created = await createApiKey({
      expectedTokenVersion: 0,
      userId,
      name: "short lived",
      spendLimitMinor: null,
      expiresAt: soon,
    });
    if (created.kind !== "created") {
      throw new Error("expected created");
    }

    const result = await updateApiKey({
      userId,
      keyId: created.apiKey.id,
      expiresAt: FUTURE,
    });

    expect(result.kind).toBe("updated");
    if (result.kind === "updated") {
      expect(result.apiKey.expiresAt?.getTime()).toBe(FUTURE.getTime());
    }
  });

  it("answers not_found for a malformed key id", async () => {
    const userId = await newUser();

    expect(await updateApiKey({ userId, keyId: "abc", name: "x" })).toEqual({
      kind: "not_found",
    });
    expect(
      await revokeApiKey({ userId, keyId: "abc", reason: "user" })
    ).toEqual({ kind: "not_found" });
  });
});

describe("touchApiKeyLastUsed", () => {
  it("writes once inside the interval and again after it", async () => {
    const userId = await newUser();
    const { apiKey: created } = await createKey(userId);
    const start = new Date();

    const first = await touchApiKeyLastUsed({ keyId: created.id, now: start });
    const insideInterval = await touchApiKeyLastUsed({
      keyId: created.id,
      now: new Date(start.getTime() + LAST_USED_WRITE_INTERVAL_MS - 1000),
    });
    const afterInterval = await touchApiKeyLastUsed({
      keyId: created.id,
      now: new Date(start.getTime() + LAST_USED_WRITE_INTERVAL_MS + 1000),
    });

    expect(first).toBe(true);
    expect(insideInterval).toBe(false);
    expect(afterInterval).toBe(true);
  });
});

describe("deleting the user", () => {
  it("deletes the keys with it", async () => {
    const userId = await newUser();
    const { apiKey: created } = await createKey(userId);

    await db.delete(user).where(eq(user.id, userId));

    const rows = await db
      .select()
      .from(apiKey)
      .where(eq(apiKey.id, created.id));
    expect(rows).toHaveLength(0);
  });
});
