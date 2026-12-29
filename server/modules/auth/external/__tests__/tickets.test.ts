import { beforeEach, describe, expect, it, vi } from "vitest";

import { redeemTicket } from "@/server/modules/auth/external/tickets";

const { spendTicket } = vi.hoisted(() => ({ spendTicket: vi.fn() }));

vi.mock("@/server/modules/auth/external/queries/sign-in-tickets", () => ({
  spendTicket,
  writeTicket: vi.fn(),
}));

beforeEach(() => vi.clearAllMocks());

describe("redeemTicket", () => {
  it.each([
    undefined,
    null,
    "",
    "short",
    `${"a".repeat(43)}a`,
    `${"a".repeat(42)}%`,
    42,
  ])("refuses %s before any query", async (ticket) => {
    expect(await redeemTicket(ticket)).toBeNull();
    expect(spendTicket).not.toHaveBeenCalled();
  });
});
