import { describe, expect, it, vi } from "vitest";

import {
  getReferralBonusEmailHtml,
  getReferralBonusEmailSubject,
  getReferralBonusEmailText,
} from "@/server/modules/email/templates/referral-bonus";

vi.mock("@/server/integrations/resend/client", () => ({
  emailConfig: { supportEmail: "support@gipiti.ru" },
}));

const PROPS = {
  amount: "150 ₽",
  accountUrl: "https://gipiti.ru/account",
};

describe("referral bonus email", () => {
  it("names the amount in the subject", () => {
    expect(getReferralBonusEmailSubject(PROPS.amount)).toBe(
      "150 ₽ за приглашение друга"
    );
  });

  it.each([
    ["HTML", getReferralBonusEmailHtml],
    ["text", getReferralBonusEmailText],
  ])("says what was paid and links the account in %s", (_name, build) => {
    const body = build(PROPS);

    expect(body).toContain("150 ₽ уже на балансе");
    expect(body).toContain("Друг, которого вы пригласили, оплатил GIPITI.");
    expect(body).toContain("Открыть кабинет");
    expect(body).toContain("https://gipiti.ru/account");
  });
});
