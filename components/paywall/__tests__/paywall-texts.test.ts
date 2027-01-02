import { describe, expect, it } from "vitest";
import type { PlanOffer } from "@/app/(auth)/manage-subscription/_lib/pick-offered-plan";
import messages from "@/messages/ru.json" with { type: "json" };
import { buildHeading, buildOfferTexts } from "../paywall-texts";

const NBSP_REGEX = /\u00A0/g;

const spaced = (text: string): string => text.replace(NBSP_REGEX, " ");

const offer = (
  billingPeriod: string,
  amountMinor = 99_900,
  billingPeriodCount = 1
): PlanOffer => ({
  code: "plan",
  displayName: "Standard",
  billingPeriod,
  billingPeriodCount,
  price: { amountMinor, currencyCode: "RUB" },
});

describe("the texts of the offered plan", () => {
  it("says the approved words of the monthly plan", () => {
    const texts = buildOfferTexts(offer("monthly"));
    const { legal } = messages.paywall;

    const block = [
      texts.charge,
      texts.carryOver,
      `${legal.lead} ${legal.offer} ${legal.middle} ${legal.privacy}, ${legal.requisites}.`,
    ];

    expect(spaced(block.join(" "))).toBe(
      "Каждый месяц с карты спишется 999 ₽. Отменить можно в любой момент. Остаток подписки не переносится на следующий месяц. Бонусы не сгорят. Оформляя подписку, вы принимаете оферту и соглашаетесь на эти списания до отмены. Карты банков РФ, оплата через CloudPayments. Политика конфиденциальности, реквизиты."
    );
    expect(texts.per).toBe("в месяц");
    expect(texts.figure).toBe("999");
  });

  it("follows a daily plan in every sentence", () => {
    const texts = buildOfferTexts(offer("daily", 500));

    expect(texts.per).toBe("в день");
    expect(spaced(texts.charge)).toBe(
      "Каждый день с карты спишется 5 ₽. Отменить можно в любой момент."
    );
    expect(texts.carryOver).toBe(
      "Остаток подписки не переносится на следующий день. Бонусы не сгорят."
    );
  });

  it.each([
    ["weekly", "в неделю"],
    ["annual", "в год"],
    ["hourly", "за период"],
  ])("has words for a %s plan", (period, per) => {
    expect(buildOfferTexts(offer(period)).per).toBe(per);
  });

  it("calls every second month a period", () => {
    expect(buildOfferTexts(offer("monthly", 100, 2)).per).toBe("за период");
  });
});

describe("the heading", () => {
  const heading = (
    kind: Parameters<typeof buildHeading>[0]["kind"],
    hasQuestion = true
  ) => {
    const { title, subtitle } = buildHeading({
      kind,
      percent: 63,
      totalMinor: 1840,
      hasQuestion,
    });

    return [spaced(title), subtitle && spaced(subtitle)];
  };

  it("says what each state says", () => {
    expect(heading("spent")).toEqual([
      "Потрачено 63% баланса",
      "Осталось 18,40 ₽",
    ]);
    expect(heading("visit")).toEqual([
      "На балансе 18,40 ₽",
      "Больше половины уже потрачено",
    ]);
    expect(heading("over")).toEqual([
      "Баланс закончился",
      "Ваш вопрос сохранён в чате",
    ]);
    expect(heading("short")).toEqual([
      "Не хватает на этот запрос",
      "Осталось 18,40 ₽. Вопрос сохранён в чате.",
    ]);
  });

  it("promises no saved question when there is none", () => {
    expect(heading("over", false)).toEqual(["Баланс закончился", null]);
  });
});
