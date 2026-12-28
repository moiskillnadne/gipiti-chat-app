import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  INITIAL_TOPUP_BONUS,
  quoteTopupBonus,
  reduceTopupBonus,
} from "@/app/account/_components/top-up-bonus";
import {
  TopupAmountStage,
  TopupSuccess,
} from "@/app/account/_components/top-up-stages";
import type { TopupAmount } from "@/app/account/_components/use-topup-amount";

const amount: TopupAmount = {
  value: 1000,
  display: "1 000",
  error: null,
  isValid: true,
  set: vi.fn(),
};

const render = (bonusMinor: number): string =>
  renderToStaticMarkup(
    createElement(TopupAmountStage, {
      amount,
      minAmountMajor: 500,
      isSubmitting: false,
      bonusMinor,
      submitError: null,
      onSubmit: vi.fn(),
      onClose: vi.fn(),
    })
  ).replace(/\s/g, " ");

describe("the invite bonus in the top-up dialog", () => {
  it("shows the bonus, what arrives and its own fine print", () => {
    const html = render(15_000);

    expect(html).toContain("Бонус по приглашению");
    expect(html).toContain("+150 ₽");
    expect(html).toContain("1 150 ₽");
    expect(html).toContain("Пополнение хранится 180 дней, бонус не сгорает");
    expect(html).not.toContain("Срок хранения");
  });

  it("changes nothing without a bonus", () => {
    const html = render(0);

    expect(html).not.toContain("Бонус по приглашению");
    expect(html).toContain("Срок хранения");
    expect(html).toContain("Откроется защищённое окно платёжного сервиса");
  });
});

const offered = { isOffered: true, amountMajor: 1000 };

describe("the promise of the invite bonus", () => {
  const promised = reduceTopupBonus(INITIAL_TOPUP_BONUS, {
    type: "promise",
    ...offered,
  });

  it("is taken at submit from the amount", () => {
    expect(promised.promisedMinor).toBe(15_000);
    expect(quoteTopupBonus(INITIAL_TOPUP_BONUS, offered)).toBe(15_000);
  });

  it("is nothing without the offer or below the minimum", () => {
    expect(
      quoteTopupBonus(INITIAL_TOPUP_BONUS, { ...offered, isOffered: false })
    ).toBe(0);
    expect(
      quoteTopupBonus(INITIAL_TOPUP_BONUS, { ...offered, amountMajor: 499 })
    ).toBe(0);
  });

  it("stands after a success, and nothing new is quoted", () => {
    const paid = reduceTopupBonus(promised, { type: "paid" });

    expect(paid.promisedMinor).toBe(15_000);
    expect(quoteTopupBonus(paid, offered)).toBe(0);
    expect(
      reduceTopupBonus(paid, { type: "promise", ...offered }).promisedMinor
    ).toBe(0);
  });

  it("is forgotten when the flow is reset, the payment is not", () => {
    const paid = reduceTopupBonus(promised, { type: "paid" });

    expect(reduceTopupBonus(paid, { type: "forget" })).toEqual({
      hasPaid: true,
      promisedMinor: 0,
    });
  });
});

describe("the success screen", () => {
  const renderSuccess = (bonusMinor: number): string =>
    renderToStaticMarkup(
      createElement(TopupSuccess, {
        amountMajor: 1000,
        balanceTotalMinor: 116_420,
        bonusMinor,
        onDone: vi.fn(),
      })
    ).replace(/\s/g, " ");

  it("adds the promised bonus beside the total, not into it", () => {
    const html = renderSuccess(15_000);

    expect(html).toContain("И ещё +150 ₽ по приглашению");
    expect(html).toContain("1 164,2 ₽");
  });

  it("adds no line without a promise", () => {
    expect(renderSuccess(0)).not.toContain("по приглашению");
  });
});
