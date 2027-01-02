import { describe, expect, it } from "vitest";

import {
  buildAcceptedLines,
  buildOfferCard,
  buildRefusedText,
} from "@/app/account/subscription/_lib/offer-texts";
import type { SubscriptionDto } from "@/client/shared/api/types";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.json" with { type: "json" };

const t = createTranslator(messages, "account.subscription.discount");
const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });
const plain = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value).replaceAll(/\s/g, " "));

const offer = {
  price: rub(69_900),
  fullPrice: rub(99_900),
  totalCharges: 3,
  chargeDates: [
    "2027-01-15T09:00:00.000Z",
    "2027-02-15T09:00:00.000Z",
    "2027-03-15T09:00:00.000Z",
  ],
  fullPriceDate: "2027-04-15T09:00:00.000Z",
  billingPeriod: "monthly",
  minorUnits: 2,
};

describe("the texts of the offer window", () => {
  it("takes every amount and date of the card from the offer", () => {
    expect(plain(buildOfferCard(offer, t))).toEqual({
      title: "Остаться со скидкой 30%",
      lines: [
        "Сейчас с карты ничего не спишется",
        "15 января, 15 февраля и 15 марта спишется по 699 ₽ вместо 999 ₽",
        "На баланс каждый раз придут все 999 ₽",
        "С 15 апреля снова 999 ₽ в месяц",
        "Скидка даётся один раз на аккаунт",
      ],
    });
  });

  it("names the charges that were switched on", () => {
    expect(plain(buildAcceptedLines(offer, null, t))).toEqual([
      "15 января спишется 699 ₽ вместо 999 ₽, а на баланс придут все 999 ₽.",
      "Так же будет 15 февраля и 15 марта.",
      "С 15 апреля снова 999 ₽ в месяц.",
      "Отменить подписку можно и во время скидки.",
    ]);
  });

  it("speaks of one charge left as one", () => {
    const lines = buildAcceptedLines(
      offer,
      {
        status: "active",
        price: rub(69_900),
        chargesLeft: 1,
        totalCharges: 3,
        chargeDates: ["2027-03-15T09:00:00.000Z"],
        fullPriceDate: "2027-04-15T09:00:00.000Z",
      },
      t
    );

    expect(lines).toHaveLength(3);
  });

  const refusedWith = (nextPayment: SubscriptionDto["nextPayment"]) =>
    plain(
      buildRefusedText({
        subscription: { nextPayment } as SubscriptionDto,
        minorUnits: 2,
        now: new Date("2027-01-01T00:00:00.000Z"),
        t,
      })
    );
  const STALE =
    "Не удалось включить скидку. Закройте окно: страница покажет, что с подпиской сейчас.";

  it("names the next charge the server knows after a refusal", () => {
    expect(
      refusedWith({ date: "2027-02-15T09:00:00.000Z", amount: rub(99_900) })
    ).toBe(
      "Не удалось включить скидку. Ничего не изменилось: 15 февраля спишется 999 ₽."
    );
  });

  it.each([
    ["a cancelled subscription", null],
    ["a failed charge", { date: "2027-01-15T09:00:00.000Z", amount: null }],
    [
      "a date that has passed",
      { date: "2026-12-15T09:00:00.000Z", amount: rub(99_900) },
    ],
  ])("claims no charge for %s", (_case, nextPayment) => {
    expect(refusedWith(nextPayment)).toBe(STALE);
  });

  it("claims no charge when nothing is known", () => {
    expect(
      buildRefusedText({
        subscription: null,
        minorUnits: 2,
        now: new Date(),
        t,
      })
    ).toBe(STALE);
  });
});
