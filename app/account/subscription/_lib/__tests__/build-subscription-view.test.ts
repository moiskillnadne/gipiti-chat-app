import { describe, expect, it } from "vitest";

import {
  buildSubscriptionView,
  type ManagedState,
} from "@/app/account/subscription/_lib/build-subscription-view";
import type { BalanceDto, SubscriptionDto } from "@/client/shared/api/types";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.json" with { type: "json" };

const NOW = new Date("2026-12-26T09:00:00.000Z");
const PERIOD_END = "2027-01-14T09:30:00.000Z";

const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const balance: BalanceDto = {
  subscription: rub(52_880),
  topup: rub(90_989),
  total: rub(143_869),
};

const subscriptionWith = (
  overrides: Partial<SubscriptionDto>
): SubscriptionDto =>
  ({
    planCode: "basic_monthly",
    displayName: "Standard",
    billingPeriod: "monthly",
    currentPeriodStart: "2026-12-14T09:30:00.000Z",
    currentPeriodEnd: PERIOD_END,
    price: rub(99_900),
    nextPayment: { date: PERIOD_END, amount: rub(99_900) },
    cardMask: "Мир ****4417",
    ...overrides,
  }) as SubscriptionDto;

const viewOf = (
  state: ManagedState,
  overrides: Partial<SubscriptionDto> = {},
  now = NOW,
  pools: BalanceDto | null = balance
) => {
  const view = buildSubscriptionView({
    subscription: subscriptionWith(overrides),
    state,
    balance: pools,
    currencyCode: "RUB",
    minorUnits: 2,
    now,
    t: createTranslator(messages, "account.subscription"),
    tManage: createTranslator(messages, "auth.subscription.manage"),
  });

  // ru-RU separates thousands and the currency with non-breaking spaces.
  return JSON.parse(JSON.stringify(view).replaceAll(/\s/g, " "));
};

describe("buildSubscriptionView", () => {
  it("announces the next charge and the equal grant", () => {
    // Act
    const view = viewOf("active");

    // Assert
    expect(view.headline).toEqual({
      title: "Продлится 14 января",
      body: "В этот день в 12:30 МСК спишется 999,00 ₽, и столько же придёт на баланс.",
    });
    expect(view.pool).toEqual({
      amountText: "528,80 ₽",
      description: "Сгорит 14 января",
    });
    expect(view.action).toBe("cancel");
    expect(view.note).toContain("До 14 января всё будет работать как сейчас.");
    expect(view.note).toContain("не возвращаются");
  });

  it("announces no charge for a subscription without a card", () => {
    // Act
    const view = viewOf("active", { cardMask: null });

    // Assert
    expect(view.headline.body).not.toContain("спишется");
    expect(view.headline.body).toBe(
      "Следующий период стоит 999,00 ₽, и столько же придёт на баланс."
    );
    expect(view.cardText).toBe("не указана");
  });

  it("names no renewal date in the past", () => {
    // Act
    const view = viewOf("active", {}, new Date("2027-01-15T00:00:00.000Z"));

    // Assert
    expect(view.headline.title).toBe("Ждём продления");
    expect(view.headline.body).not.toContain("спишется");
    expect(view.pool.description).toBe("Сгорит при продлении");
    expect(view.note).not.toContain("всё будет работать как сейчас");
  });

  it("says what burns and what stays once cancelled", () => {
    // Act
    const view = viewOf("cancelled", { nextPayment: null });

    // Assert
    expect(view.headline.title).toBe("Доступ до 14 января");
    expect(view.headline.body).toContain("14 января 2027 г.");
    expect(view.headline.body).toContain("528,80 ₽ сгорит");
    expect(view.headline.body).toContain("909,89 ₽ останутся");
    expect(view.action).toBe("resume");
  });

  it("leaves a failed payment to its own block and still offers to cancel", () => {
    // Act
    const view = viewOf("past_due");

    // Assert
    expect(view.headline).toBeNull();
    expect(view.pool.description).toBeNull();
    expect(view.action).toBe("cancel");
    expect(view.note).toContain("Доступ сохранится до 14 января 2027 г.");
  });

  it("warns that the paid period of a failed payment is over", () => {
    // Act
    const view = viewOf("past_due", {}, new Date("2027-01-20T00:00:00.000Z"));

    // Assert
    expect(view.note).toContain("Оплаченный период закончился");
  });

  it.each([0, -12_550])(
    "promises nothing to stay with a top-up pool of %i",
    (topupMinor) => {
      // Act
      const view = viewOf("cancelled", { nextPayment: null }, NOW, {
        ...balance,
        topup: rub(topupMinor),
      });

      // Assert
      expect(view.headline.body).toContain("528,80 ₽ сгорит");
      expect(view.headline.body).not.toContain("останутся");
    }
  );

  it("reads a missing balance as zero", () => {
    // Act
    const view = viewOf("cancelled", { nextPayment: null }, NOW, null);

    // Assert
    expect(view.pool.amountText).toBe("0,00 ₽");
    expect(view.headline.body).not.toContain("останутся");
  });
});
