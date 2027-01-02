import { describe, expect, it } from "vitest";

import { buildBalanceView } from "@/app/account/_lib/build-balance-view";
import { buildBonusRows } from "@/app/account/_lib/build-bonus-rows";
import { buildCancelledNotice } from "@/app/account/_lib/build-cancelled-notice";
import { buildPastDue } from "@/app/account/_lib/build-past-due";
import type { BalanceDto, SubscriptionDto } from "@/client/shared/api/types";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.json" with { type: "json" };

const t = createTranslator(messages, "account");
const tDiscount = createTranslator(messages, "account.subscription.discount");
const tBalance = createTranslator(messages, "auth.subscription.balance");
const NBSP = /\u00A0/g;
const plain = (text: string | null | undefined): string =>
  (text ?? "").replace(NBSP, " ");

const NOW = new Date("2026-12-26T09:00:00.000Z");
const LATE_EVENING_UTC = new Date("2029-12-31T22:00:00.000Z");

const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const balanceOf = (subscription: number, topup: number): BalanceDto =>
  ({
    subscription: rub(subscription),
    topup: rub(topup),
    total: rub(subscription + topup),
  }) as BalanceDto;

const viewOf = (
  subscription: number,
  topup: number,
  state: "active" | "past_due" = "active",
  now = NOW
) =>
  buildBalanceView({
    balance: balanceOf(subscription, topup),
    currencyCode: "RUB",
    minorUnits: 2,
    state,
    periodEnd: new Date("2027-01-14T09:00:00.000Z"),
    now,
    t,
    tBalance,
  });

describe("buildBalanceView", () => {
  it("labels the pools and keeps both kopeck digits", () => {
    // Act
    const view = viewOf(52_880, 90_989);

    // Assert
    expect(view.pools.map(({ label }) => label)).toEqual([
      "подписка, сгорит 14 января",
      "бонусы без срока, пополнения 180 дней",
    ]);
    expect(view.pools.map(({ amountText }) => plain(amountText))).toEqual([
      "528,80 ₽",
      "909,89 ₽",
    ]);
    expect(view.notes).toEqual([]);
  });

  it("gives no burn date while the payment has failed", () => {
    // Act
    const view = viewOf(100, 0, "past_due");

    // Assert
    expect(view.pools[0]?.label).toBe("подписка");
  });

  it("gives no burn date that has passed", () => {
    // Act
    const view = viewOf(100, 0, "active", new Date("2027-01-15T00:00:00.000Z"));

    // Assert
    expect(view.pools[0]?.label).toBe("подписка");
  });

  it("explains a zero balance", () => {
    // Act
    const view = viewOf(0, 0);

    // Assert
    expect(view.notes).toEqual(["Сообщения, поиск и генерация недоступны."]);
  });

  it("explains an API debt and shows the minus", () => {
    // Act
    const view = viewOf(0, -12_500);

    // Assert
    expect(view.figure.sign).toBe("−");
    expect(view.notes[0]).toBe("Сообщения, поиск и генерация недоступны.");
    expect(plain(view.notes[1])).toContain("Долг по API: 125,00 ₽.");
  });

  it("says nothing works when a debt outweighs the subscription pool", () => {
    // Act
    const view = viewOf(100, -12_500);

    // Assert
    expect(view.figure.sign).toBe("−");
    expect(view.notes).toHaveLength(2);
  });

  it("keeps only the debt note while the total is positive", () => {
    // Act
    const view = viewOf(50_000, -12_500);

    // Assert
    expect(view.notes).toHaveLength(1);
    expect(view.notes[0]).toContain("Долг по API");
  });

  it("dates the burn in Moscow", () => {
    // Act
    const view = buildBalanceView({
      balance: balanceOf(100, 0),
      currencyCode: "RUB",
      minorUnits: 2,
      state: "active",
      periodEnd: LATE_EVENING_UTC,
      now: NOW,
      t,
      tBalance,
    });

    // Assert
    expect(view.pools[0]?.label).toBe("подписка, сгорит 1 января");
  });
});

describe("buildCancelledNotice", () => {
  it("dates the access in Moscow and writes both kopeck digits", () => {
    // Act
    const notice = buildCancelledNotice({
      periodEnd: LATE_EVENING_UTC,
      subscriptionMinor: 52_880,
      topupMinor: 100_000,
      currencyCode: "RUB",
      minorUnits: 2,
      tCancelled: createTranslator(
        messages,
        "auth.subscription.balance.banner.cancelled"
      ),
      discount: null,
      tDiscount,
    });

    // Assert
    expect(plain(notice.title)).toContain("1 января 2030");
    expect(plain(notice.body)).toContain("528,80 ₽");
    expect(plain(notice.body)).toContain("1 000,00 ₽");
  });
});

describe("a retention discount on the account home", () => {
  const discount = (status: "pending" | "active") => ({
    status,
    price: rub(69_900),
    chargesLeft: 2,
    totalCharges: 3,
    chargeDates: ["2027-01-15T09:00:00.000Z", "2027-02-15T09:00:00.000Z"],
    fullPriceDate: "2027-03-15T09:00:00.000Z",
  });

  const pastDueWith = (status: "pending" | "active") =>
    buildPastDue({
      subscription: {
        cardMask: null,
        price: rub(99_900),
        nextPayment: null,
        discount: discount(status),
      } as unknown as SubscriptionDto,
      minorUnits: 2,
      now: NOW,
      t,
    });

  it("says in the cancelled notice what a resume keeps", () => {
    const notice = buildCancelledNotice({
      periodEnd: new Date("2027-01-14T09:00:00.000Z"),
      subscriptionMinor: 0,
      topupMinor: 0,
      currencyCode: "RUB",
      minorUnits: 2,
      tCancelled: createTranslator(
        messages,
        "auth.subscription.balance.banner.cancelled"
      ),
      discount: discount("active"),
      tDiscount,
    });

    expect(plain(notice.body)).toContain(
      "Возобновите до 14 января, и оставшиеся 2 списания будут по 699 ₽."
    );
  });

  it("names the discounted charge that failed", () => {
    const text = pastDueWith("active");

    expect(plain(text.title)).toBe("Не удалось списать 699 ₽");
    expect(plain(text.body)).toContain(
      "по полной цене 999 ₽, и скидка на этом закончится."
    );
  });

  it("claims neither price while the discount is pending", () => {
    expect(plain(pastDueWith("pending").title)).toBe(
      "Не удалось списать 699 или 999 ₽"
    );
  });
});

describe("buildBonusRows", () => {
  const rowsFor = (notices: Parameters<typeof buildBonusRows>[0]["notices"]) =>
    buildBonusRows({
      notices,
      currencyCode: "RUB",
      minorUnits: 2,
      t,
    });

  it("adds up what a new user can still get", () => {
    // Act
    const rows = rowsFor({ emailRow: { hasBonus: true }, quizRow: "locked" });

    // Assert
    expect(plain(rows?.heading)).toBe("Можно получить ещё 150 ₽");
    expect(plain(rows?.email?.amountText)).toBe("+100 ₽");
    expect(plain(rows?.quiz?.amountText)).toBe("+50 ₽");
    expect(rows?.quiz?.isLocked).toBe(true);
  });

  it("promises nothing to a withheld account", () => {
    // Act
    const rows = rowsFor({ emailRow: { hasBonus: false }, quizRow: null });

    // Assert
    expect(rows).toEqual({
      heading: null,
      email: { amountText: null },
      quiz: null,
    });
  });

  it("has no section when there is nothing to do", () => {
    // Assert
    expect(rowsFor({ emailRow: null, quizRow: null })).toBeNull();
  });
});

describe("buildPastDue", () => {
  const textFor = (cardMask: string | null, retry: string | null) =>
    buildPastDue({
      subscription: {
        cardMask,
        price: rub(99_900),
        nextPayment: retry ? { date: retry } : null,
      } as SubscriptionDto,
      minorUnits: 2,
      now: new Date("2027-01-01T00:00:00.000Z"),
      t,
    });

  it("names the amount, the card and the retry date", () => {
    // Act
    const text = textFor("Visa ****4417", "2027-01-15T09:00:00.000Z");

    // Assert
    expect(plain(text.title)).toBe("Не удалось списать 999 ₽");
    expect(text.body).toBe("Карта заканчивается на 4417. Повторим 15 января.");
  });

  it("dates the retry in Moscow", () => {
    // Act
    const text = textFor(null, LATE_EVENING_UTC.toISOString());

    // Assert
    expect(text.body).toBe("Повторим 1 января.");
  });

  it("does without an unknown card or a date that has passed", () => {
    // Act
    const text = textFor(null, "2026-12-01T09:00:00.000Z");

    // Assert
    expect(text.body).toBe("Скоро повторим.");
  });
});
