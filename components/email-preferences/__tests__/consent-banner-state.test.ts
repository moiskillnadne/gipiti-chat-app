import { describe, expect, it } from "vitest";

import {
  type ConsentBannerFacts,
  isConsentBannerShown,
} from "@/components/email-preferences/consent-banner-state";

const FACTS: ConsentBannerFacts = {
  phase: "question",
  isEmptyNewChat: true,
  shouldOffer: true,
  isBalanceRead: true,
  isSpendBannerVisible: false,
  isPaywallOpen: false,
  isEditionNoticeShown: false,
};

describe("isConsentBannerShown", () => {
  it("asks in an empty new chat when the server says to", () => {
    expect(isConsentBannerShown(FACTS)).toBe(true);
  });

  it.each([
    ["the server says not to ask", { shouldOffer: false }],
    ["the chat is not an empty new one", { isEmptyNewChat: false }],
    ["the balance is not read yet", { isBalanceRead: false }],
    ["the spend banner is on screen", { isSpendBannerVisible: true }],
    ["the payment window is open", { isPaywallOpen: true }],
    ["the edition notice is on screen", { isEditionNoticeShown: true }],
    ["it was closed", { phase: "closed" as const }],
  ])("stays away when %s", (_reason, change) => {
    expect(isConsentBannerShown({ ...FACTS, ...change })).toBe(false);
  });

  it.each(["saving", "done", "error"] as const)(
    "keeps an answered question on screen (%s)",
    (phase) => {
      expect(
        isConsentBannerShown({ ...FACTS, phase, shouldOffer: false })
      ).toBe(true);
    }
  );

  it("takes an answer away with the first message", () => {
    expect(
      isConsentBannerShown({ ...FACTS, phase: "done", isEmptyNewChat: false })
    ).toBe(false);
  });
});
