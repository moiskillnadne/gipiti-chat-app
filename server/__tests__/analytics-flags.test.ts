import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAnalyticsFlags } from "@/server/analytics-flags";

const flagMocks = vi.hoisted(() => ({
  isAnswerStepsEnabled: vi.fn(),
  isApiKeysEnabled: vi.fn(),
  isClaudeThoughtTitlesEnabled: vi.fn(),
  isChatQuestionsEnabled: vi.fn(),
  isChatSearchEnabled: vi.fn(),
  isPaywallEnabled: vi.fn(),
  isReferralProgramEnabled: vi.fn(),
  isRetentionDiscountEnabled: vi.fn(),
  isSubscriptionAltPaymentsEnabled: vi.fn(),
  isTopupAltPaymentsEnabled: vi.fn(),
  gmail: vi.fn(),
  linear: vi.fn(),
}));

vi.mock("@/server/flags", () => ({
  isAnswerStepsEnabled: flagMocks.isAnswerStepsEnabled,
  isApiKeysEnabled: flagMocks.isApiKeysEnabled,
  isClaudeThoughtTitlesEnabled: flagMocks.isClaudeThoughtTitlesEnabled,
  isChatQuestionsEnabled: flagMocks.isChatQuestionsEnabled,
  isChatSearchEnabled: flagMocks.isChatSearchEnabled,
  isPaywallEnabled: flagMocks.isPaywallEnabled,
  isReferralProgramEnabled: flagMocks.isReferralProgramEnabled,
  isRetentionDiscountEnabled: flagMocks.isRetentionDiscountEnabled,
  isSubscriptionAltPaymentsEnabled: flagMocks.isSubscriptionAltPaymentsEnabled,
  isTopupAltPaymentsEnabled: flagMocks.isTopupAltPaymentsEnabled,
  INTEGRATION_FLAGS: {
    gmail: Object.assign(flagMocks.gmail, { key: "isGmailIntegrationEnabled" }),
    linear: Object.assign(flagMocks.linear, {
      key: "isLinearIntegrationEnabled",
    }),
  },
}));

describe("readAnalyticsFlags", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
    flagMocks.isAnswerStepsEnabled.mockResolvedValue(true);
    flagMocks.isApiKeysEnabled.mockResolvedValue(true);
    flagMocks.isClaudeThoughtTitlesEnabled.mockResolvedValue(false);
    flagMocks.isChatQuestionsEnabled.mockResolvedValue(true);
    flagMocks.isChatSearchEnabled.mockResolvedValue(false);
    flagMocks.isPaywallEnabled.mockResolvedValue(true);
    flagMocks.isReferralProgramEnabled.mockResolvedValue(false);
    flagMocks.isRetentionDiscountEnabled.mockResolvedValue(true);
    flagMocks.gmail.mockResolvedValue(false);
    flagMocks.linear.mockResolvedValue(true);
    flagMocks.isTopupAltPaymentsEnabled.mockResolvedValue(false);
    flagMocks.isSubscriptionAltPaymentsEnabled.mockResolvedValue(true);
  });

  it("returns every user-targeted flag by name", async () => {
    const flags = await readAnalyticsFlags();

    expect(flags).toEqual({
      isAnswerStepsEnabled: true,
      isApiKeysEnabled: true,
      isClaudeThoughtTitlesEnabled: false,
      isChatQuestionsEnabled: true,
      isChatSearchEnabled: false,
      isGmailIntegrationEnabled: false,
      isLinearIntegrationEnabled: true,
      isPaywallEnabled: true,
      isReferralProgramEnabled: false,
      isRetentionDiscountEnabled: true,
      isSubscriptionAltPaymentsEnabled: true,
      isTopupAltPaymentsEnabled: false,
    });
  });

  it("omits a flag that throws, logs it, and returns the others", async () => {
    flagMocks.isTopupAltPaymentsEnabled.mockRejectedValue(new Error("down"));

    const flags = await readAnalyticsFlags();

    expect(flags).toEqual({
      isAnswerStepsEnabled: true,
      isApiKeysEnabled: true,
      isClaudeThoughtTitlesEnabled: false,
      isChatQuestionsEnabled: true,
      isChatSearchEnabled: false,
      isGmailIntegrationEnabled: false,
      isLinearIntegrationEnabled: true,
      isPaywallEnabled: true,
      isReferralProgramEnabled: false,
      isRetentionDiscountEnabled: true,
      isSubscriptionAltPaymentsEnabled: true,
    });
    expect(console.error).toHaveBeenCalledWith(
      "[analytics] Could not evaluate the isTopupAltPaymentsEnabled flag",
      expect.any(Error)
    );
  });
});
