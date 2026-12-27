import { describe, expect, it } from "vitest";

import { buildManageDialogData } from "@/app/account/subscription/_lib/build-manage-dialog-data";
import { pickCancelDoneKeys } from "@/app/account/subscription/_lib/cancel-texts";
import type { BalanceDto, SubscriptionDto } from "@/client/shared/api/types";
import messages from "@/messages/ru.json" with { type: "json" };

const NOW = new Date("2026-12-26T09:00:00.000Z");
const PAST = "2026-12-20T09:00:00.000Z";
const FUTURE = "2027-01-14T09:00:00.000Z";

const PROMISES = /доступ|возобнов|\{date\}/i;

const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const balanceWith = (topupMinor: number): BalanceDto => ({
  subscription: rub(500),
  topup: rub(topupMinor),
  total: rub(500 + topupMinor),
});

const dialogDataFor = ({
  state = "active",
  periodEnd = FUTURE,
  balance = balanceWith(900),
}: {
  state?: string;
  periodEnd?: string;
  balance?: BalanceDto | null;
}) =>
  buildManageDialogData({
    subscription: {
      state,
      currentPeriodEnd: periodEnd,
      cardMask: null,
    } as SubscriptionDto,
    balance,
    priceText: "999 ₽",
    formatAmount: (amountMinor) => `${amountMinor}`,
    now: NOW,
  });

describe("buildManageDialogData", () => {
  it.each([
    [900, "900"],
    [0, null],
    [-12_550, null],
  ])("offers a top-up pool of %i as %s to keep", (topupMinor, expected) => {
    // Act
    const { cancelData } = dialogDataFor({ balance: balanceWith(topupMinor) });

    // Assert
    expect(cancelData.topupAmount).toBe(expected);
  });

  it("reads a missing balance as zero", () => {
    // Act
    const { cancelData } = dialogDataFor({ balance: null });

    // Assert
    expect(cancelData.subAmount).toBe("0");
    expect(cancelData.topupAmount).toBeNull();
  });
});

// Which text the last step of a cancel shows: every state, period and outcome.
describe("cancel done text", () => {
  it.each([
    ["active", FUTURE, "scheduled", "doneBody"],
    ["active", FUTURE, "closed", "doneBodyEnded"],
    ["active", FUTURE, null, "doneBody"],
    ["active", PAST, "scheduled", "doneBodyOverdue"],
    ["active", PAST, "closed", "doneBodyEnded"],
    ["active", PAST, null, "doneBodyOverdue"],
    ["past_due", FUTURE, "scheduled", "doneBody"],
    ["past_due", FUTURE, "closed", "doneBodyEnded"],
    ["past_due", FUTURE, null, "doneBody"],
    ["past_due", PAST, "scheduled", "doneBodyScheduledLate"],
    ["past_due", PAST, "closed", "doneBodyEnded"],
    ["past_due", PAST, null, "doneBodyEnded"],
  ] as const)(
    "%s ending %s with outcome %s shows %s",
    (state, periodEnd, outcome, bodyKey) => {
      // Arrange
      const { cancelData } = dialogDataFor({ state, periodEnd });

      // Act
      const keys = pickCancelDoneKeys({
        outcome,
        isPeriodOver: cancelData.isPeriodOver,
        isRenewalOverdue: cancelData.isRenewalOverdue,
        hasTopup: cancelData.topupAmount !== null,
      });

      // Assert
      expect(keys.bodyKey).toBe(bodyKey);
    }
  );

  it("promises neither access nor a resume for a late renewal", () => {
    // Arrange
    const { cancel } = messages.auth.subscription.manage;

    // Act
    const texts = [
      cancel.doneBodyOverdue,
      cancel.doneBodyOverdueNoTopup,
      cancel.doneFineEnded,
    ].join(" ");

    // Assert
    expect(texts).not.toMatch(PROMISES);
  });
});
