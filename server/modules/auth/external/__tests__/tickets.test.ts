import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseExecutor } from "@/server/db/connection";
import {
  issueTicket,
  redeemTicket,
} from "@/server/modules/auth/external/tickets";

const { spendTicket, writeTicket } = vi.hoisted(() => ({
  spendTicket: vi.fn(),
  writeTicket: vi.fn(),
}));

vi.mock("@/server/modules/auth/external/queries/sign-in-tickets", () => ({
  spendTicket,
  writeTicket,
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

describe("issueTicket", () => {
  it("makes a code that lives two minutes", async () => {
    vi.useFakeTimers({ now: new Date("2027-01-01T10:00:00Z") });
    const executor = {} as DatabaseExecutor;

    await issueTicket(executor, {
      attemptId: "attempt",
      userId: "user",
      tokenVersion: 0,
    });

    expect(writeTicket).toHaveBeenCalledWith(
      executor,
      expect.objectContaining({
        ticketExpiresAt: new Date("2027-01-01T10:02:00Z"),
      })
    );
    vi.useRealTimers();
  });
});
