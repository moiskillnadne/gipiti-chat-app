import { beforeEach, describe, expect, it, vi } from "vitest";
import { canGetEmailBonus } from "@/server/modules/billing/can-get-email-bonus";

const mocks = vi.hoisted(() => ({
  getUserById: vi.fn(),
  getBalance: vi.fn(),
}));

vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: mocks.getUserById,
}));
vi.mock("@/server/modules/billing/balance", () => ({
  getBalance: mocks.getBalance,
}));

const ACCOUNT = {
  email: "user@example.com",
  emailVerified: false,
  signupBonusWithheldReason: null,
};

describe("canGetEmailBonus", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    mocks.getUserById.mockResolvedValue(ACCOUNT);
    mocks.getBalance.mockResolvedValue({ currencyCode: "RUB" });
  });

  it("offers the bonus to an unconfirmed email with a RUB balance", async () => {
    expect(await canGetEmailBonus("user-1")).toBe(true);
    expect(mocks.getUserById).toHaveBeenCalledWith("user-1");
  });

  it("offers it to an account with no balance row yet", async () => {
    mocks.getBalance.mockResolvedValue(null);

    expect(await canGetEmailBonus("user-1")).toBe(true);
  });

  it.each([
    ["a confirmed email", { ...ACCOUNT, emailVerified: true }],
    ["withheld bonuses", { ...ACCOUNT, signupBonusWithheldReason: "device" }],
    ["no email", { ...ACCOUNT, email: "" }],
    ["no user", null],
  ])("does not offer it with %s", async (_case, account) => {
    mocks.getUserById.mockResolvedValue(account);

    expect(await canGetEmailBonus("user-1")).toBe(false);
  });

  it("does not offer it on a balance in another currency", async () => {
    mocks.getBalance.mockResolvedValue({ currencyCode: "USD" });

    expect(await canGetEmailBonus("user-1")).toBe(false);
  });

  it("answers false after the deadline when the read hangs", async () => {
    vi.useFakeTimers();
    mocks.getUserById.mockReturnValue(
      new Promise(() => {
        // Never settles.
      })
    );

    const result = canGetEmailBonus("user-1");
    await vi.advanceTimersByTimeAsync(1500);

    expect(await result).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(
      "[email-bonus] offer not checked",
      expect.objectContaining({ isTimeout: true })
    );
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it.each(["getUserById", "getBalance"] as const)(
    "answers false and warns when %s fails",
    async (read) => {
      mocks[read].mockRejectedValue(new Error("db down"));

      expect(await canGetEmailBonus("user-1")).toBe(false);
      expect(console.warn).toHaveBeenCalledOnce();
    }
  );
});
