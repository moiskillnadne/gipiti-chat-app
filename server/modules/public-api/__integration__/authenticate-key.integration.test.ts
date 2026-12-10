import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { apiKey, user } from "@/server/db/schema";
import { createApiKey } from "@/server/modules/api-keys/create-api-key";
import { LAST_USED_WRITE_INTERVAL_MS } from "@/server/modules/api-keys/policy";
import { revokeApiKey } from "@/server/modules/api-keys/revoke-api-key";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import { authenticateApiKey } from "@/server/modules/public-api/authenticate-key";
import { createDeadKeyCache } from "@/server/modules/public-api/dead-key-cache";
import { recordApiKeyUse } from "@/server/modules/public-api/record-key-use";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const createdUserIds: string[] = [];
const NOW = new Date();

const seedOwner = async (isVerified = true): Promise<string> => {
  const [created] = await db
    .insert(user)
    .values({
      email: `public-api-it-${randomUUID()}@example.test`,
      emailVerified: isVerified,
    })
    .returning({ id: user.id });
  createdUserIds.push(created.id);

  return created.id;
};

const issueKey = async (
  userId: string
): Promise<{ secret: string; keyId: string }> => {
  const result = await createApiKey({
    expectedTokenVersion: 0,
    userId,
    name: "integration",
    spendLimitMinor: 50_000,
    expiresAt: null,
  });
  if (result.kind !== "created") {
    throw new Error(`expected created, got ${result.kind}`);
  }

  return { secret: result.secret, keyId: result.apiKey.id };
};

const authenticate = (secret: string, isEnabled = true) =>
  authenticateApiKey({
    authorizationHeader: `Bearer ${secret}`,
    isEnabledForUser: () => Promise.resolve(isEnabled),
    checkLookupAllowed: () => Promise.resolve({ isAllowed: true }),
    deadKeys: createDeadKeyCache(),
    now: NOW,
  });

const readLastUsedAt = async (keyId: string): Promise<Date | null> => {
  const [row] = await db
    .select({ lastUsedAt: apiKey.lastUsedAt })
    .from(apiKey)
    .where(eq(apiKey.id, keyId));

  return row?.lastUsedAt ?? null;
};

afterEach(async () => {
  vi.restoreAllMocks();
  await deleteUsers(createdUserIds.splice(0));
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("authenticateApiKey against real rows", () => {
  it("authenticates an active key of a verified owner", async () => {
    // Arrange
    const userId = await seedOwner();
    const { secret, keyId } = await issueKey(userId);

    // Act
    const result = await authenticate(secret);

    // Assert
    expect(result).toEqual({
      kind: "authenticated",
      userId,
      apiKey: {
        id: keyId,
        userId,
        name: "integration",
        spendLimitMinor: 50_000,
        shouldAnswerErrorsAsText: false,
      },
    });
  });

  it("refuses a key that was never issued, though it is well formed", async () => {
    const userId = await seedOwner();
    const { secret } = await issueKey(userId);
    const lastChars = secret.slice(-6);
    // Same shape and checksum rules, different random part: not a real key.
    const other = await issueKey(await seedOwner());
    await db.delete(apiKey).where(eq(apiKey.id, other.keyId));

    expect((await authenticate(other.secret)).kind).toBe("unknown");
    expect(lastChars).toHaveLength(6);
  });

  it("refuses a revoked key", async () => {
    const userId = await seedOwner();
    const { secret, keyId } = await issueKey(userId);
    await revokeApiKey({ userId, keyId, reason: "user" });

    expect((await authenticate(secret)).kind).toBe("revoked");
  });

  it("refuses an expired key", async () => {
    const userId = await seedOwner();
    const { secret, keyId } = await issueKey(userId);
    await db
      .update(apiKey)
      .set({ expiresAt: new Date(NOW.getTime() - 1000) })
      .where(eq(apiKey.id, keyId));

    expect((await authenticate(secret)).kind).toBe("expired");
  });

  it("refuses a key whose owner has not verified the email", async () => {
    const userId = await seedOwner(false);
    const { secret } = await issueKey(userId);

    expect((await authenticate(secret)).kind).toBe("email_not_verified");
  });

  it("refuses a key while the feature is off for its owner", async () => {
    const userId = await seedOwner();
    const { secret } = await issueKey(userId);

    expect((await authenticate(secret, false)).kind).toBe("disabled");
  });
});

describe("recordApiKeyUse against a real row", () => {
  it("writes last_used_at the first time and not again within the interval", async () => {
    // Arrange
    const userId = await seedOwner();
    const { keyId } = await issueKey(userId);
    const firstUse = new Date("2026-12-08T10:00:00.000Z");

    // Act
    await recordApiKeyUse(keyId, firstUse);
    await recordApiKeyUse(
      keyId,
      new Date(firstUse.getTime() + LAST_USED_WRITE_INTERVAL_MS - 1000)
    );

    // Assert
    expect(await readLastUsedAt(keyId)).toEqual(firstUse);
  });

  it("writes again once the interval has passed", async () => {
    // Arrange
    const userId = await seedOwner();
    const { keyId } = await issueKey(userId);
    const firstUse = new Date("2026-12-08T10:00:00.000Z");
    const laterUse = new Date(
      firstUse.getTime() + LAST_USED_WRITE_INTERVAL_MS + 1000
    );
    await recordApiKeyUse(keyId, firstUse);

    // Act
    await recordApiKeyUse(keyId, laterUse);

    // Assert
    expect(await readLastUsedAt(keyId)).toEqual(laterUse);
  });
});
