import { describe, expect, it } from "vitest";

import { buildFriendRows } from "@/app/account/invite/_lib/build-friend-rows";
import { buildShareLinks } from "@/app/account/invite/_lib/build-share-links";
import type { ReferralFriendDto } from "@/client/shared/api/types";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.json" with { type: "json" };

const t = createTranslator(messages, "account.invite");

const friend = (
  overrides: Partial<ReferralFriendDto> = {}
): ReferralFriendDto => ({
  joinedAt: "2026-12-26",
  status: "registered",
  bonus: null,
  payoutAt: null,
  ...overrides,
});

const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const plain = (text: string | null): string | null =>
  text?.replace(/\s/g, " ") ?? null;

const NOW = new Date("2026-12-28T09:00:00.000Z");

const rowOf = (overrides: Partial<ReferralFriendDto>, now = NOW) => {
  const [row] = buildFriendRows([friend(overrides)], { t, now });

  return { ...row, amountText: plain(row.amountText) };
};

describe("buildFriendRows", () => {
  it("names a friend by the day of joining", () => {
    const row = rowOf({});

    expect(row).toMatchObject({
      title: "Друг, 26 декабря",
      detail: "Зарегистрировался, ещё не платил",
      amountText: null,
    });
  });

  it("shows an expected bonus without a plus and says when", () => {
    const row = rowOf({
      status: "awaiting_payout",
      bonus: rub(15_000),
      payoutAt: "2027-01-02",
    });

    expect(row).toMatchObject({
      detail: "Оплатил. Бонус придёт 2 января",
      amountText: "150 ₽",
      isCredit: false,
    });
  });

  it("says the year of a friend from another year", () => {
    // Already 2027 in Moscow, still 2026 in UTC.
    const row = rowOf({}, new Date("2026-12-31T22:00:00.000Z"));

    expect(plain(row.title)).toBe("Друг, 26 декабря 2026 г.");
  });

  it("shows a paid bonus as a credit", () => {
    expect(rowOf({ status: "paid", bonus: rub(7500) })).toMatchObject({
      detail: "Оплатил",
      amountText: "+75 ₽",
      isCredit: true,
    });
  });

  it.each([
    ["refunded", "Оплату вернули, бонуса не будет"],
    ["limit", "Оплатил. Месячный лимит исчерпан, бонуса нет"],
    ["not_counted", "Бонус не положен по правилам программы"],
  ])("words %s", (status, detail) => {
    expect(rowOf({ status }).detail).toBe(detail);
  });

  it("shows only the date for a status it does not know", () => {
    expect(rowOf({ status: "a_new_state" }).detail).toBeNull();
  });

  it("keys friends who joined at the same moment apart", () => {
    const keys = buildFriendRows([friend(), friend()], { t, now: NOW }).map(
      ({ key }) => key
    );

    expect(new Set(keys).size).toBe(2);
  });
});

describe("buildShareLinks", () => {
  it("encodes the link and the text for every service", () => {
    const [telegram, vk, email] = buildShareLinks({
      link: "https://gipiti.ru/i/0123456789",
      text: "Привет & +15%",
      emailSubject: "Тема",
    });
    const encodedLink = "https%3A%2F%2Fgipiti.ru%2Fi%2F0123456789";

    expect(telegram.href).toBe(
      `https://t.me/share/url?url=${encodedLink}&text=${encodeURIComponent("Привет & +15%")}`
    );
    expect(vk.href).toBe(`https://vk.com/share.php?url=${encodedLink}`);
    expect(email.href).toBe(
      `mailto:?subject=${encodeURIComponent("Тема")}&body=${encodeURIComponent("Привет & +15% https://gipiti.ru/i/0123456789")}`
    );
  });
});
