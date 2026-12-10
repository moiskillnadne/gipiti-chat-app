import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiKey, User } from "@/server/db/schema";
import { hashApiKey } from "@/server/modules/api-keys/hash-key";
import { generateApiKey } from "@/server/modules/api-keys/key-format";
import { getApiKeyByHash } from "@/server/modules/api-keys/queries/get-api-key-by-hash";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

import {
  authenticateApiKey,
  countsAgainstLookupBudget,
  type LookupPermission,
} from "../authenticate-key";
import { createDeadKeyCache, type DeadKeyCache } from "../dead-key-cache";

vi.mock("@/server/modules/api-keys/queries/get-api-key-by-hash", () => ({
  getApiKeyByHash: vi.fn(),
}));
vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const KEY_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const NOW = new Date("2026-12-08T10:00:00.000Z");
const { secret: SECRET } = generateApiKey();

const keyRow = (overrides: Partial<ApiKey> = {}): ApiKey => ({
  id: KEY_ID,
  userId: USER_ID,
  name: "Cursor",
  keyHash: hashApiKey(SECRET),
  keyPrefix: SECRET.slice(0, 14),
  keyLast4: SECRET.slice(-4),
  spendLimitMinor: 100_000,
  expiresAt: null,
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
  lastUsedAt: null,
  revokedAt: null,
  revokedReason: null,
  shouldAnswerErrorsAsText: false,
  ...overrides,
});

const owner = (emailVerified: boolean): User =>
  ({ id: USER_ID, emailVerified }) as User;

const isEnabledForUser = vi.fn<(userId: string) => Promise<boolean>>();
const checkLookupAllowed = vi.fn<() => Promise<LookupPermission>>();
let deadKeys: DeadKeyCache = createDeadKeyCache();

const KNOWN_KEY = { apiKeyId: KEY_ID, userId: USER_ID };

const authenticate = (authorizationHeader: string | null) =>
  authenticateApiKey({
    authorizationHeader,
    isEnabledForUser,
    checkLookupAllowed,
    deadKeys,
    now: NOW,
  });

beforeEach(() => {
  vi.clearAllMocks();
  deadKeys = createDeadKeyCache();
  vi.mocked(getApiKeyByHash).mockResolvedValue(keyRow());
  vi.mocked(getUserById).mockResolvedValue(owner(true));
  isEnabledForUser.mockResolvedValue(true);
  checkLookupAllowed.mockResolvedValue({ isAllowed: true });
});

describe("authenticateApiKey", () => {
  it("authenticates a live key of a verified owner with the feature on", async () => {
    // Act
    const result = await authenticate(`Bearer ${SECRET}`);

    // Assert
    expect(result).toEqual({
      kind: "authenticated",
      userId: USER_ID,
      apiKey: {
        id: KEY_ID,
        userId: USER_ID,
        name: "Cursor",
        spendLimitMinor: 100_000,
        shouldAnswerErrorsAsText: false,
      },
    });
    expect(getApiKeyByHash).toHaveBeenCalledWith(hashApiKey(SECRET));
    expect(isEnabledForUser).toHaveBeenCalledWith(USER_ID);
  });

  it("never returns the hash of the key", async () => {
    const result = await authenticate(`Bearer ${SECRET}`);

    expect(JSON.stringify(result)).not.toContain(hashApiKey(SECRET));
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it("accepts the scheme in any case and ignores surrounding spaces", async () => {
    expect((await authenticate(`  bEaReR   ${SECRET}  `)).kind).toBe(
      "authenticated"
    );
  });

  it.each([
    ["no header", null],
    ["an empty header", ""],
    ["another scheme", `Basic ${SECRET}`],
    ["a scheme without a token", "Bearer"],
    ["a key without a scheme", SECRET],
    ["two tokens", `Bearer ${SECRET} extra`],
  ])("says missing for %s, with no database call", async (_name, header) => {
    // Act
    const result = await authenticate(header);

    // Assert
    expect(result).toEqual({ kind: "missing" });
    expect(getApiKeyByHash).not.toHaveBeenCalled();
    expect(checkLookupAllowed).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a wrong prefix",
      "sk-other-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    ],
    ["a key of the wrong length", `${SECRET}A`],
    [
      "a bad checksum",
      `${SECRET.slice(0, -1)}${SECRET.endsWith("0") ? "1" : "0"}`,
    ],
    ["a very long token", `sk-gipiti-${"a".repeat(10_000)}`],
  ])(
    "says malformed for %s, before any database work",
    async (_name, token) => {
      // Act
      const result = await authenticate(`Bearer ${token}`);

      // Assert
      expect(result).toEqual({ kind: "malformed" });
      expect(checkLookupAllowed).not.toHaveBeenCalled();
      expect(getApiKeyByHash).not.toHaveBeenCalled();
      expect(getUserById).not.toHaveBeenCalled();
    }
  );

  it("asks the lookup step before the lookup by hash", async () => {
    // Act
    await authenticate(`Bearer ${SECRET}`);

    // Assert
    expect(checkLookupAllowed).toHaveBeenCalledOnce();
    expect(checkLookupAllowed.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(getApiKeyByHash).mock.invocationCallOrder[0]
    );
  });

  it("refuses a valid key from an address over its lookup budget, with no database call", async () => {
    // The accepted cost of the limiter: it bounds lookups of unknown hashes.
    checkLookupAllowed.mockResolvedValue({
      isAllowed: false,
      retryAfterSeconds: 90,
    });

    expect(await authenticate(`Bearer ${SECRET}`)).toEqual({
      kind: "lookup_limited",
      retryAfterSeconds: 90,
    });
    expect(getApiKeyByHash).not.toHaveBeenCalled();
  });

  it("says unknown for a well-formed key that has no row", async () => {
    vi.mocked(getApiKeyByHash).mockResolvedValue(null);

    expect(await authenticate(`Bearer ${SECRET}`)).toEqual({ kind: "unknown" });
    expect(getUserById).not.toHaveBeenCalled();
  });

  it("says revoked for a revoked key, before the owner or the flag is read", async () => {
    vi.mocked(getApiKeyByHash).mockResolvedValue(
      keyRow({ revokedAt: new Date("2026-12-02T00:00:00.000Z") })
    );

    expect(await authenticate(`Bearer ${SECRET}`)).toEqual({
      kind: "revoked",
      ...KNOWN_KEY,
      shouldAnswerErrorsAsText: false,
      revokedReason: null,
    });
    expect(getUserById).not.toHaveBeenCalled();
    expect(isEnabledForUser).not.toHaveBeenCalled();
  });

  it("says revoked, not expired, for a key that is both", async () => {
    vi.mocked(getApiKeyByHash).mockResolvedValue(
      keyRow({
        revokedAt: new Date("2026-12-02T00:00:00.000Z"),
        expiresAt: new Date("2026-12-03T00:00:00.000Z"),
      })
    );

    expect((await authenticate(`Bearer ${SECRET}`)).kind).toBe("revoked");
  });

  it("says expired once the expiry has passed", async () => {
    vi.mocked(getApiKeyByHash).mockResolvedValue(
      keyRow({ expiresAt: new Date("2026-12-08T10:00:00.000Z") })
    );

    expect(await authenticate(`Bearer ${SECRET}`)).toEqual({
      kind: "expired",
      ...KNOWN_KEY,
      shouldAnswerErrorsAsText: false,
      revokedReason: null,
    });
  });

  it("says email_not_verified when the owner's email is not verified", async () => {
    vi.mocked(getUserById).mockResolvedValue(owner(false));

    expect(await authenticate(`Bearer ${SECRET}`)).toEqual({
      kind: "email_not_verified",
      ...KNOWN_KEY,
      shouldAnswerErrorsAsText: false,
      revokedReason: null,
    });
    expect(isEnabledForUser).not.toHaveBeenCalled();
  });

  it("says disabled when the flag is off for the owner", async () => {
    isEnabledForUser.mockResolvedValue(false);

    expect(await authenticate(`Bearer ${SECRET}`)).toEqual({
      kind: "disabled",
      ...KNOWN_KEY,
      shouldAnswerErrorsAsText: false,
      revokedReason: null,
    });
  });

  it("carries the key's option and the revocation reason on a revoked key", async () => {
    vi.mocked(getApiKeyByHash).mockResolvedValue(
      keyRow({
        revokedAt: new Date("2026-12-02T00:00:00.000Z"),
        revokedReason: "password_reset",
        shouldAnswerErrorsAsText: true,
      })
    );

    expect(await authenticate(`Bearer ${SECRET}`)).toEqual({
      kind: "revoked",
      ...KNOWN_KEY,
      shouldAnswerErrorsAsText: true,
      revokedReason: "password_reset",
    });
  });

  it.each([
    ["an expired key", { expiresAt: new Date("2026-12-08T10:00:00.000Z") }],
    ["a live key", {}],
  ])("carries the option of %s", async (_name, overrides) => {
    vi.mocked(getApiKeyByHash).mockResolvedValue(
      keyRow({ ...overrides, shouldAnswerErrorsAsText: true })
    );
    vi.mocked(getUserById).mockResolvedValue(owner(false));

    const result = await authenticate(`Bearer ${SECRET}`);

    expect(result).toMatchObject({ shouldAnswerErrorsAsText: true });
  });

  it("carries the option on a disabled key and on an unverified one", async () => {
    vi.mocked(getApiKeyByHash).mockResolvedValue(
      keyRow({ shouldAnswerErrorsAsText: true })
    );
    isEnabledForUser.mockResolvedValue(false);

    expect(await authenticate(`Bearer ${SECRET}`)).toMatchObject({
      kind: "disabled",
      shouldAnswerErrorsAsText: true,
    });

    isEnabledForUser.mockResolvedValue(true);
    vi.mocked(getUserById).mockResolvedValue(owner(false));
    expect(await authenticate(`Bearer ${SECRET}`)).toMatchObject({
      kind: "email_not_verified",
      shouldAnswerErrorsAsText: true,
    });
  });

  it("never carries the option on a missing, malformed or unknown key", async () => {
    vi.mocked(getApiKeyByHash).mockResolvedValue(null);

    expect(await authenticate(`Bearer ${SECRET}`)).toEqual({ kind: "unknown" });
    expect(await authenticate(null)).toEqual({ kind: "missing" });
    expect(await authenticate("Bearer nope")).toEqual({ kind: "malformed" });
  });

  it("says unknown when the owner no longer exists", async () => {
    vi.mocked(getUserById).mockResolvedValue(null);

    expect(await authenticate(`Bearer ${SECRET}`)).toEqual({ kind: "unknown" });
  });
});

describe("authenticateApiKey, dead keys", () => {
  it.each([
    ["revoked", { revokedAt: new Date("2026-12-02T00:00:00.000Z") }],
    ["expired", { expiresAt: new Date("2026-12-08T09:00:00.000Z") }],
  ] as const)(
    "answers a repeated %s key without the lookup step or the database",
    async (kind, overrides) => {
      // Arrange
      vi.mocked(getApiKeyByHash).mockResolvedValue(keyRow(overrides));
      await authenticate(`Bearer ${SECRET}`);
      vi.clearAllMocks();

      // Act
      const result = await authenticate(`Bearer ${SECRET}`);

      // Assert
      expect(result).toEqual({
        kind,
        ...KNOWN_KEY,
        shouldAnswerErrorsAsText: false,
        revokedReason: null,
      });
      expect(checkLookupAllowed).not.toHaveBeenCalled();
      expect(getApiKeyByHash).not.toHaveBeenCalled();
    }
  );

  it("keeps a repeated revoked key's option and revocation reason", async () => {
    // Arrange
    vi.mocked(getApiKeyByHash).mockResolvedValue(
      keyRow({
        revokedAt: new Date("2026-12-02T00:00:00.000Z"),
        revokedReason: "logout_all",
        shouldAnswerErrorsAsText: true,
      })
    );
    await authenticate(`Bearer ${SECRET}`);
    vi.clearAllMocks();

    // Act
    const result = await authenticate(`Bearer ${SECRET}`);

    // Assert
    expect(result).toEqual({
      kind: "revoked",
      ...KNOWN_KEY,
      shouldAnswerErrorsAsText: true,
      revokedReason: "logout_all",
    });
    expect(getApiKeyByHash).not.toHaveBeenCalled();
  });

  it("answers a known dead key even from an address over its lookup budget", async () => {
    // Arrange
    vi.mocked(getApiKeyByHash).mockResolvedValue(
      keyRow({ revokedAt: new Date("2026-12-02T00:00:00.000Z") })
    );
    await authenticate(`Bearer ${SECRET}`);
    checkLookupAllowed.mockResolvedValue({
      isAllowed: false,
      retryAfterSeconds: 90,
    });

    // Act
    const result = await authenticate(`Bearer ${SECRET}`);

    // Assert
    expect(result.kind).toBe("revoked");
  });

  it.each([
    ["unknown", () => vi.mocked(getApiKeyByHash).mockResolvedValue(null)],
    [
      "email_not_verified",
      () => vi.mocked(getUserById).mockResolvedValue(owner(false)),
    ],
    ["disabled", () => isEnabledForUser.mockResolvedValue(false)],
  ] as const)(
    "does not remember a %s key: it may work later",
    async (_kind, arrange) => {
      // Arrange
      arrange();
      await authenticate(`Bearer ${SECRET}`);
      vi.mocked(getApiKeyByHash).mockResolvedValue(keyRow());
      vi.mocked(getUserById).mockResolvedValue(owner(true));
      isEnabledForUser.mockResolvedValue(true);

      // Act
      const result = await authenticate(`Bearer ${SECRET}`);

      // Assert
      expect(result.kind).toBe("authenticated");
      expect(getApiKeyByHash).toHaveBeenCalledTimes(2);
    }
  );

  it("keeps the key and its hash out of what it remembers", async () => {
    // Arrange
    const remember = vi.spyOn(deadKeys, "remember");
    vi.mocked(getApiKeyByHash).mockResolvedValue(
      keyRow({ revokedAt: new Date("2026-12-02T00:00:00.000Z") })
    );

    // Act
    await authenticate(`Bearer ${SECRET}`);

    // Assert
    expect(remember).toHaveBeenCalledWith(hashApiKey(SECRET), {
      kind: "revoked",
      ...KNOWN_KEY,
      shouldAnswerErrorsAsText: false,
      revokedReason: null,
    });
    expect(JSON.stringify(remember.mock.calls[0][1])).not.toContain(SECRET);
  });
});

describe("countsAgainstLookupBudget", () => {
  it("counts an unknown key against the address", () => {
    expect(countsAgainstLookupBudget("unknown")).toBe(true);
  });

  it.each([
    "missing",
    "malformed",
    "authenticated",
    "lookup_limited",
    "revoked",
    "expired",
    "disabled",
    "email_not_verified",
  ] as const)("does not count %s", (kind) => {
    expect(countsAgainstLookupBudget(kind)).toBe(false);
  });
});
