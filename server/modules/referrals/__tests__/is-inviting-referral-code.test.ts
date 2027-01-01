import { beforeEach, describe, expect, it, vi } from "vitest";

import { isReferralProgramEnabled } from "@/server/flags";
import { isInvitingReferralCode } from "@/server/modules/referrals/is-inviting-referral-code";
import { findEligibleReferrer } from "@/server/modules/referrals/queries/find-eligible-referrer";

vi.mock("@/server/flags", () => ({
  isReferralProgramEnabled: { run: vi.fn() },
}));
vi.mock("@/server/modules/referrals/queries/find-eligible-referrer", () => ({
  findEligibleReferrer: vi.fn(),
}));

const CODE = "0123456789";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(findEligibleReferrer).mockResolvedValue({
    id: "referrer-1",
    deviceId: null,
  });
  vi.mocked(isReferralProgramEnabled.run).mockResolvedValue(true);
});

describe("isInvitingReferralCode", () => {
  it("invites when the owner may invite and the program is on for them", async () => {
    // Act
    const isInviting = await isInvitingReferralCode(CODE);

    // Assert
    expect(isInviting).toBe(true);
    expect(isReferralProgramEnabled.run).toHaveBeenCalledWith({
      identify: { user: { id: "referrer-1" } },
    });
  });

  it.each(["", "nope", "0123456789a", "ABCDEF0123", ` ${CODE}`])(
    "does not look up the wrong form %j",
    async (code) => {
      // Act / Assert
      expect(await isInvitingReferralCode(code)).toBe(false);
      expect(findEligibleReferrer).not.toHaveBeenCalled();
    }
  );

  it("does not invite with a code nobody may invite with", async () => {
    // Arrange
    vi.mocked(findEligibleReferrer).mockResolvedValue(null);

    // Act / Assert
    expect(await isInvitingReferralCode(CODE)).toBe(false);
    expect(isReferralProgramEnabled.run).not.toHaveBeenCalled();
  });

  it("does not invite while the program is off for the owner", async () => {
    // Arrange
    vi.mocked(isReferralProgramEnabled.run).mockResolvedValue(false);

    // Act / Assert
    expect(await isInvitingReferralCode(CODE)).toBe(false);
  });
});
