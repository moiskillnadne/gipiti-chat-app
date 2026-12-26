import { describe, expect, it } from "vitest";
import {
  appendPayments,
  toPaymentRow,
} from "@/app/account/subscription/_lib/payment-rows";
import { pickBuyableOffer } from "@/app/account/subscription/_lib/pick-buyable-offer";
import type { CardPaymentDto } from "@/client/shared/api/types";

const labels = {
  subscription: "Подписка",
  topup: "Пополнение",
  other: "Платёж",
};

const payment = (
  id: string,
  type: string,
  createdAt = "2026-12-14T09:00:00.000Z"
): CardPaymentDto =>
  ({
    id,
    type,
    charged: { amountMinor: 99_900, currencyCode: "RUB" },
    createdAt,
  }) as CardPaymentDto;

const rowOf = (item: CardPaymentDto) =>
  toPaymentRow({
    payment: item,
    minorUnits: 2,
    labels,
    now: new Date("2026-12-26T09:00:00.000Z"),
  });

describe("toPaymentRow", () => {
  it.each([
    ["subscription_purchase", "Подписка"],
    ["subscription_renewal", "Подписка"],
    ["topup_purchase", "Пополнение"],
    ["a_new_type", "Платёж"],
  ])("names a %s charge", (type, title) => {
    // Act
    const row = rowOf(payment("a", type));

    // Assert
    expect(row.title).toBe(title);
    expect(row.amountText.replaceAll(/\s/g, " ")).toBe("999,00 ₽");
  });

  it("adds the year only to a date of another year", () => {
    // Act
    const current = rowOf(payment("a", "topup_purchase"));
    const old = rowOf(
      payment("b", "topup_purchase", "2025-11-14T09:00:00.000Z")
    );

    // Assert
    expect(current.dateText).toBe("14 декабря");
    expect(old.dateText).toBe("14 ноября 2025 г.");
  });
});

describe("appendPayments", () => {
  it("does not repeat a row", () => {
    // Arrange
    const shown = [payment("a", "topup_purchase")];
    const next = [...shown, payment("b", "topup_purchase")];

    // Act
    const ids = appendPayments(shown, next).map(({ id }) => id);

    // Assert
    expect(ids).toEqual(["a", "b"]);
  });
});

describe("pickBuyableOffer", () => {
  it("offers nothing to a balance not in RUB", () => {
    // Arrange
    const offer = {
      code: "basic_monthly",
      displayName: "Standard",
      billingPeriod: "monthly",
      billingPeriodCount: 1,
      price: { amountMinor: 99_900, currencyCode: "RUB" },
    };

    // Assert
    expect(pickBuyableOffer(offer, "XTS")).toBeNull();
    expect(pickBuyableOffer(offer, "RUB")).toBe(offer);
  });
});
