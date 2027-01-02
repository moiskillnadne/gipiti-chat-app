import { describe, expect, it } from "vitest";

import { buildManageDialogData } from "@/app/account/subscription/_lib/build-manage-dialog-data";
import { pickCancelDoneKeys } from "@/app/account/subscription/_lib/cancel-texts";
import type { BalanceDto, SubscriptionDto } from "@/client/shared/api/types";
import { createTranslator } from "@/lib/i18n/format";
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
  extra = {},
}: {
  state?: string;
  periodEnd?: string;
  balance?: BalanceDto | null;
  extra?: Partial<SubscriptionDto>;
}) =>
  buildManageDialogData({
    subscription: {
      state,
      currentPeriodEnd: periodEnd,
      cardMask: null,
      billingPeriod: "monthly",
      price: rub(99_900),
      ...extra,
    } as SubscriptionDto,
    balance,
    priceText: "999 ₽",
    formatAmount: (amountMinor) => `${amountMinor}`,
    minorUnits: 2,
    now: NOW,
    t: createTranslator(messages, "account.subscription.discount"),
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

describe("buildManageDialogData with a discount", () => {
  const plain = (value: string | null): string =>
    (value ?? "").replaceAll(/\s/g, " ");
  const discount = {
    status: "active",
    price: rub(69_900),
    chargesLeft: 2,
    totalCharges: 3,
    chargeDates: ["2027-01-14T09:00:00.000Z", "2027-02-14T09:00:00.000Z"],
    fullPriceDate: "2027-03-14T09:00:00.000Z",
  };
  const discountOffer = {
    price: rub(69_900),
    fullPrice: rub(99_900),
    totalCharges: 3,
    chargeDates: discount.chargeDates,
    fullPriceDate: discount.fullPriceDate,
  };

  it("says what a cancel and a resume keep", () => {
    const { cancelData, resumeData } = dialogDataFor({ extra: { discount } });

    expect(plain(cancelData.discountText)).toBe(
      "Скидка: осталось 2 списания по 699 ₽. Она сохранится, если возобновить подписку до 14 января"
    );
    expect(plain(resumeData.priceText)).toBe("699 ₽");
    expect(plain(resumeData.discountText)).toBe(
      "Скидка сохранится на 2 списания: 14 января и 14 февраля. С 14 марта снова 999 ₽ в месяц."
    );
  });

  it("keeps nothing once the period is over", () => {
    const { cancelData } = dialogDataFor({
      state: "past_due",
      periodEnd: PAST,
      extra: { discount, discountOffer },
    });

    expect(cancelData.discountText).toBeNull();
    expect(cancelData.offer).toBeNull();
  });

  it("hands the offer to the window, and none without one", () => {
    const offered = dialogDataFor({ extra: { discountOffer } });
    const plainData = dialogDataFor({});

    expect(offered.cancelData.offer).toEqual({
      ...discountOffer,
      billingPeriod: "monthly",
      minorUnits: 2,
    });
    expect(plainData.cancelData.offer).toBeNull();
    expect(plainData.cancelData.discountText).toBeNull();
    expect(plainData.resumeData.priceText).toBe("999 ₽");
  });
});
