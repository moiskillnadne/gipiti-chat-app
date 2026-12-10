import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { API_USAGE_MARKUP } from "@/lib/billing/constants";
import { toApiKeyListDto } from "@/server/api/v1/_mappers/api-key";
import { db } from "@/server/db/connection";
import { apiKey, balance, fxRate, user } from "@/server/db/schema";
import { generateHashedPassword } from "@/server/db/utils";
import { getApiKeyAccess } from "@/server/modules/api-keys/get-api-key-access";
import { getApiKeySpendThisMonth } from "@/server/modules/api-keys/get-api-key-spend";
import {
  type IssueApiKeyResult,
  issueApiKey,
} from "@/server/modules/api-keys/issue-api-key";
import { listApiKeys } from "@/server/modules/api-keys/list-api-keys";
import { MAX_ACTIVE_API_KEYS } from "@/server/modules/api-keys/policy";
import { revokeApiKey } from "@/server/modules/api-keys/revoke-api-key";
import { updateApiKey } from "@/server/modules/api-keys/update-api-key";
import { chargeUsage } from "@/server/modules/billing/balance";
import { deleteUsers } from "@/server/modules/projects/__integration__/seed-project-data";
import {
  closeDatabaseConnection,
  seedCardPayment,
  seedCurrency,
} from "@/tests/integration/helpers";

// The flag needs the Next.js runtime, so these tests drive the same services
// the router calls, with the flag value passed in, as the router does.

const PASSWORD = "Str0ng!Passw0rd";
const createdUserIds: string[] = [];
const CLIENT_IP = "203.0.113.7";

type SeedUserInput = {
  isVerified?: boolean;
  topupAmount?: number | null;
  /** Paid the threshold by card (a 500 RUB top-up). */
  hasPaid?: boolean;
};

const seedUser = async ({
  isVerified = true,
  topupAmount = 5000,
  hasPaid = true,
}: SeedUserInput = {}): Promise<{ id: string; email: string }> => {
  const email = `api-keys-it-${randomUUID()}@example.test`;
  const [created] = await db
    .insert(user)
    .values({
      email,
      password: generateHashedPassword(PASSWORD),
      emailVerified: isVerified,
    })
    .returning({ id: user.id });
  createdUserIds.push(created.id);

  if (topupAmount !== null) {
    await db
      .insert(balance)
      .values({ userId: created.id, currencyCode: "RUB", topupAmount });
  }

  if (hasPaid) {
    await seedCardPayment(created.id);
  }

  return { id: created.id, email };
};

const issue = (
  userId: string,
  overrides: Partial<Parameters<typeof issueApiKey>[0]> = {}
): Promise<IssueApiKeyResult> =>
  issueApiKey({
    userId,
    isEnabled: true,
    ip: CLIENT_IP,
    password: PASSWORD,
    name: "Cursor",
    spendLimitMinor: null,
    expiresAt: null,
    ...overrides,
  });

const issueExpectingKey = async (
  userId: string,
  name = "key"
): Promise<{ id: string; secret: string }> => {
  const result = await issue(userId, { name });
  if (result.kind !== "issued") {
    throw new Error(`expected issued, got ${result.kind}`);
  }

  return { id: result.apiKey.id, secret: result.secret };
};

const countKeysOf = async (userId: string): Promise<number> =>
  (await db.select().from(apiKey).where(eq(apiKey.userId, userId))).length;

let fetchSpy: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  await seedCurrency();
});

beforeEach(() => {
  // The "new API key" email goes out through Resend's HTTP API.
  fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(JSON.stringify({ id: "email_1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
  );
});

afterEach(async () => {
  fetchSpy.mockRestore();
  await deleteUsers(createdUserIds.splice(0));
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("issuing and listing keys against a real database", () => {
  it("creates a key for a verified user with a balance and lists it", async () => {
    // Arrange
    const owner = await seedUser();

    // Act
    const result = await issue(owner.id, { spendLimitMinor: 100_000 });
    const keys = await listApiKeys(owner.id);
    const access = await getApiKeyAccess({ userId: owner.id, isEnabled: true });
    const list = toApiKeyListDto({
      state: access?.state ?? "disabled",
      payments: access?.payments ?? null,
      currencyCode: access?.currencyCode ?? null,
      keys,
      spentByKeyId: await getApiKeySpendThisMonth(keys.map((key) => key.id)),
      maxKeys: MAX_ACTIVE_API_KEYS,
      baseUrl: "https://example.test/api/public/v1",
      now: new Date(),
    });

    // Assert
    expect(result.kind).toBe("issued");
    expect(list).toMatchObject({
      access: { state: "available" },
      limits: { maxKeys: 10 },
      summary: {
        activeCount: 1,
        spentThisMonth: { amountMinor: 0, currencyCode: "RUB" },
      },
      items: [
        {
          name: "Cursor",
          status: "active",
          spendLimit: { amountMinor: 100_000, currencyCode: "RUB" },
          spentThisMonth: { amountMinor: 0, currencyCode: "RUB" },
        },
      ],
    });
    expect(JSON.stringify(list)).not.toContain("keyHash");
    if (result.kind === "issued") {
      expect(JSON.stringify(list)).not.toContain(result.secret);
    }
  });

  it("returns the notice data for the caller to send, and sends nothing itself", async () => {
    // Arrange
    const owner = await seedUser();

    // Act
    const result = await issue(owner.id);

    // Assert
    expect(fetchSpy).not.toHaveBeenCalled();
    if (result.kind !== "issued") {
      throw new Error(`expected issued, got ${result.kind}`);
    }
    expect(result.notice).toMatchObject({
      email: owner.email,
      keyName: "Cursor",
    });
    expect(JSON.stringify(result.notice)).not.toContain(result.secret);
  });

  it("stores a name trimmed", async () => {
    // Arrange
    const owner = await seedUser();

    // Act
    const result = await issue(owner.id, { name: "  Cursor  " });

    // Assert
    expect(result.kind === "issued" && result.apiKey.name).toBe("Cursor");
  });

  it("refuses an unverified email and creates nothing", async () => {
    // Arrange
    const owner = await seedUser({ isVerified: false });

    // Act
    const result = await issue(owner.id);

    // Assert
    expect(result).toEqual({ kind: "email_not_verified" });
    expect(await countKeysOf(owner.id)).toBe(0);
  });

  it("refuses an account that has not paid the threshold and creates nothing", async () => {
    // Arrange
    const owner = await seedUser({ hasPaid: false });

    // Act
    const result = await issue(owner.id);

    // Assert
    expect(result).toEqual({
      kind: "purchase_required",
      paid: { amountMinor: 0, currencyCode: "RUB" },
      required: { amountMinor: 50_000, currencyCode: "RUB" },
    });
    expect(await countKeysOf(owner.id)).toBe(0);
  });

  it.each([
    ["a zero balance", 0],
    ["no balance row", null],
  ])("refuses %s and creates nothing", async (_label, topupAmount) => {
    // Arrange
    const owner = await seedUser({ topupAmount });

    // Act
    const result = await issue(owner.id);

    // Assert
    expect(result).toEqual({ kind: "no_balance" });
    expect(await countKeysOf(owner.id)).toBe(0);
  });

  it("refuses a wrong password and creates no key row", async () => {
    // Arrange
    const owner = await seedUser();

    // Act
    const result = await issue(owner.id, { password: "Wr0ng!Passw0rd" });

    // Assert
    expect(result).toEqual({ kind: "invalid_password" });
    expect(await countKeysOf(owner.id)).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses while the flag is off and shows no access", async () => {
    // Arrange
    const owner = await seedUser();

    // Act
    const result = await issue(owner.id, { isEnabled: false });
    const access = await getApiKeyAccess({
      userId: owner.id,
      isEnabled: false,
    });

    // Assert
    expect(result).toEqual({ kind: "unavailable" });
    expect(access?.state).toBe("disabled");
    expect(await countKeysOf(owner.id)).toBe(0);
  });

  it("refuses the 11th active key with the limit", async () => {
    // Arrange
    const owner = await seedUser();
    for (let index = 0; index < MAX_ACTIVE_API_KEYS; index += 1) {
      await issueExpectingKey(owner.id, `key ${index}`);
    }

    // Act
    const result = await issue(owner.id, { name: "one too many" });

    // Assert
    expect(result).toEqual({ kind: "limit_reached", limit: 10 });
    expect(await countKeysOf(owner.id)).toBe(MAX_ACTIVE_API_KEYS);
  });

  it("refuses an invalid name before creating anything", async () => {
    // Arrange
    const owner = await seedUser();

    // Act
    const result = await issue(owner.id, { name: "   " });

    // Assert
    expect(result).toEqual({ kind: "invalid_input", error: "invalid_name" });
    expect(await countKeysOf(owner.id)).toBe(0);
  });
});

describe("changing and revoking keys is scoped to the owner", () => {
  it("lets the owner rename a key and clear its limit", async () => {
    // Arrange
    const owner = await seedUser();
    const created = await issue(owner.id, { spendLimitMinor: 5000 });
    if (created.kind !== "issued") {
      throw new Error("expected issued");
    }

    // Act
    const result = await updateApiKey({
      userId: owner.id,
      keyId: created.apiKey.id,
      name: "Renamed",
      spendLimitMinor: null,
    });

    // Assert
    expect(result).toMatchObject({
      kind: "updated",
      apiKey: { name: "Renamed", spendLimitMinor: null },
    });
  });

  it("answers not_found to another user's PATCH and changes nothing", async () => {
    // Arrange
    const owner = await seedUser();
    const stranger = await seedUser();
    const key = await issueExpectingKey(owner.id);

    // Act
    const result = await updateApiKey({
      userId: stranger.id,
      keyId: key.id,
      name: "Hijacked",
    });

    // Assert
    expect(result).toEqual({ kind: "not_found" });
    const [row] = await db.select().from(apiKey).where(eq(apiKey.id, key.id));
    expect(row.name).toBe("key");
  });

  it("answers not_found to another user's DELETE and leaves the key live", async () => {
    // Arrange
    const owner = await seedUser();
    const stranger = await seedUser();
    const key = await issueExpectingKey(owner.id);

    // Act
    const result = await revokeApiKey({
      userId: stranger.id,
      keyId: key.id,
      reason: "user",
    });

    // Assert
    expect(result).toEqual({ kind: "not_found" });
    const [row] = await db.select().from(apiKey).where(eq(apiKey.id, key.id));
    expect(row.revokedAt).toBeNull();
  });

  it("answers not_found for a malformed id", async () => {
    // Arrange
    const owner = await seedUser();

    // Act
    const updated = await updateApiKey({
      userId: owner.id,
      keyId: "not-a-uuid",
      name: "x",
    });
    const revoked = await revokeApiKey({
      userId: owner.id,
      keyId: "not-a-uuid",
      reason: "user",
    });

    // Assert
    expect(updated).toEqual({ kind: "not_found" });
    expect(revoked).toEqual({ kind: "not_found" });
  });

  it("revokes with the reason user, twice without an error, and then refuses edits", async () => {
    // Arrange
    const owner = await seedUser();
    const key = await issueExpectingKey(owner.id);

    // Act
    const first = await revokeApiKey({
      userId: owner.id,
      keyId: key.id,
      reason: "user",
    });
    const second = await revokeApiKey({
      userId: owner.id,
      keyId: key.id,
      reason: "user",
    });
    const edit = await updateApiKey({
      userId: owner.id,
      keyId: key.id,
      name: "late",
    });

    // Assert
    expect(first).toEqual({ kind: "revoked" });
    expect(second).toEqual({ kind: "revoked" });
    expect(edit).toEqual({ kind: "not_found" });
    const [row] = await db.select().from(apiKey).where(eq(apiKey.id, key.id));
    expect(row.revokedReason).toBe("user");
  });

  it("revokes a key while the feature is off: revoking takes no flag", async () => {
    // Arrange
    const owner = await seedUser();
    const key = await issueExpectingKey(owner.id);

    // Act: the revoke service has no flag parameter; the router never reads it.
    const result = await revokeApiKey({
      userId: owner.id,
      keyId: key.id,
      reason: "user",
    });
    const access = await getApiKeyAccess({
      userId: owner.id,
      isEnabled: false,
    });

    // Assert
    expect(result).toEqual({ kind: "revoked" });
    expect(access?.state).toBe("disabled");
  });
});

describe("the spend of a key on the list", () => {
  const RUB_PER_USD = 100;

  const listFor = async (userId: string) => {
    const keys = await listApiKeys(userId);
    const access = await getApiKeyAccess({ userId, isEnabled: true });
    return toApiKeyListDto({
      state: access?.state ?? "disabled",
      payments: access?.payments ?? null,
      currencyCode: access?.currencyCode ?? null,
      keys,
      spentByKeyId: await getApiKeySpendThisMonth(keys.map((key) => key.id)),
      maxKeys: MAX_ACTIVE_API_KEYS,
      baseUrl: "https://example.test/api/public/v1",
      now: new Date(),
    });
  };

  let seededFxRateId: string;

  beforeEach(async () => {
    const [row] = await db
      .insert(fxRate)
      .values({
        quoteCurrency: "RUB",
        rate: String(RUB_PER_USD),
        source: "api-keys-integration-test",
      })
      .returning({ id: fxRate.id });
    seededFxRateId = row.id;
  });

  afterEach(async () => {
    await db.delete(fxRate).where(eq(fxRate.id, seededFxRateId));
  });

  it("shows what a key was charged this month, and zero for a key without charges", async () => {
    // Arrange
    const owner = await seedUser({ topupAmount: 1_000_000 });
    const usedKey = await issueExpectingKey(owner.id, "used");
    const idleKey = await issueExpectingKey(owner.id, "idle");

    // Act: $1 × 100 RUB × 1.5 = 15 000 kopecks.
    await chargeUsage({
      userId: owner.id,
      usdCost: 1,
      apiKeyId: usedKey.id,
      markup: API_USAGE_MARKUP,
    });
    const list = await listFor(owner.id);

    // Assert
    const byName = Object.fromEntries(
      list.items.map((item) => [item.name, item.spentThisMonth])
    );
    expect(byName.used).toEqual({ amountMinor: 15_000, currencyCode: "RUB" });
    expect(byName.idle).toEqual({ amountMinor: 0, currencyCode: "RUB" });
    expect(list.summary.spentThisMonth).toEqual({
      amountMinor: 15_000,
      currencyCode: "RUB",
    });
    expect(idleKey.id).not.toBe(usedKey.id);
  });
});
