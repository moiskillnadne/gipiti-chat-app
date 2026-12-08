import { describe, expect, it } from "vitest";

import type { ApiKeyDto, ApiKeyListDto } from "@/client/shared/api/types";
import {
  countKeysByStatus,
  getLimitProgressPercent,
  hasReachedKeyLimit,
  isKeyEditable,
  resolveAccessView,
  resolveCreateBlock,
  resolveKeyStatus,
} from "../key-view";

const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const makeKey = (overrides: Partial<ApiKeyDto> = {}): ApiKeyDto => ({
  id: "6f1c1b0e-0000-4000-8000-000000000001",
  name: "Cursor",
  displayKey: "sk-gipiti-Xk3f…a91Q",
  status: "active",
  spendLimit: rub(100_000),
  spentThisMonth: rub(31_240),
  expiresAt: null,
  createdAt: "2026-12-02T10:00:00.000Z",
  lastUsedAt: null,
  revokedAt: null,
  ...overrides,
});

describe("resolveKeyStatus and isKeyEditable", () => {
  it.each(["active", "revoked", "expired"] as const)("knows %s", (status) => {
    expect(resolveKeyStatus({ status })).toBe(status);
  });

  it("treats a status from the future as unknown and read-only", () => {
    expect(resolveKeyStatus({ status: "paused" })).toBe("unknown");
    expect(isKeyEditable({ status: "paused" })).toBe(false);
  });

  it("lets only an active key be changed", () => {
    expect(isKeyEditable({ status: "active" })).toBe(true);
    expect(isKeyEditable({ status: "revoked" })).toBe(false);
    expect(isKeyEditable({ status: "expired" })).toBe(false);
  });
});

describe("resolveAccessView", () => {
  it.each([
    ["available", "available"],
    ["email_not_verified", "gate"],
    ["no_balance", "gate"],
    ["disabled", "unavailable"],
    ["something_new", "unavailable"],
  ] as const)("maps %s to %s", (state, expected) => {
    expect(resolveAccessView(state)).toBe(expected);
  });
});

describe("hasReachedKeyLimit", () => {
  const list = (
    activeCount: number
  ): Pick<ApiKeyListDto, "limits" | "summary"> => ({
    limits: { maxKeys: 10 },
    summary: { activeCount, spentThisMonth: null },
  });

  it("is false below the limit and true at it", () => {
    expect(hasReachedKeyLimit(list(9))).toBe(false);
    expect(hasReachedKeyLimit(list(10))).toBe(true);
  });
});

describe("getLimitProgressPercent", () => {
  it("is the share of the limit spent", () => {
    expect(getLimitProgressPercent(makeKey())).toBe(31);
  });

  it("is null for a key without a limit", () => {
    expect(getLimitProgressPercent(makeKey({ spendLimit: null }))).toBeNull();
  });

  it("caps an overspent key at 100", () => {
    expect(
      getLimitProgressPercent(makeKey({ spentThisMonth: rub(250_000) }))
    ).toBe(100);
  });

  it("counts a missing spend as zero", () => {
    expect(getLimitProgressPercent(makeKey({ spentThisMonth: null }))).toBe(0);
  });
});

describe("countKeysByStatus", () => {
  it("counts each status", () => {
    // Arrange
    const keys = [
      makeKey({ id: "1" }),
      makeKey({ id: "2" }),
      makeKey({ id: "3", status: "revoked" }),
      makeKey({ id: "4", status: "weird" }),
    ];

    // Act
    const counts = countKeysByStatus(keys);

    // Assert
    expect(counts).toEqual({ active: 2, revoked: 1, expired: 0, unknown: 1 });
  });
});

describe("resolveCreateBlock", () => {
  const list = (
    state: string,
    activeCount = 0
  ): Pick<ApiKeyListDto, "access" | "limits" | "summary"> => ({
    access: { state },
    limits: { maxKeys: 10 },
    summary: { activeCount, spentThisMonth: null },
  });

  it("allows an available account below the limit", () => {
    expect(resolveCreateBlock(list("available", 3))).toBe("none");
  });

  it("names the limit for an available account at it", () => {
    expect(resolveCreateBlock(list("available", 10))).toBe("limit");
  });

  it.each([
    ["email_not_verified", "email_not_verified"],
    ["no_balance", "no_balance"],
    ["disabled", "unavailable"],
    ["something_new", "unavailable"],
  ] as const)("blocks %s as %s, whatever the key count", (state, expected) => {
    expect(resolveCreateBlock(list(state, 10))).toBe(expected);
  });
});
