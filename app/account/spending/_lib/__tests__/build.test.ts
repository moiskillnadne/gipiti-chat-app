import { describe, expect, it } from "vitest";

import {
  buildDayGroups,
  filterDays,
} from "@/app/account/spending/_lib/build-day-groups";
import { buildTypeBars } from "@/app/account/spending/_lib/build-type-bars";
import type {
  SpendingDayDto,
  SpendingItemDto,
} from "@/client/shared/api/types";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.json" with { type: "json" };

const t = createTranslator(messages, "account.spending");

const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

const item = (overrides: Partial<SpendingItemDto>): SpendingItemDto => ({
  kind: "chat",
  id: "chat-1",
  title: "Договор",
  modelName: "Sonnet 5.6",
  amount: rub(8620),
  counts: { messages: 14, images: 0, videos: 0, searches: 0, requests: 0 },
  lastAt: "2026-12-22T10:00:00.000Z",
  ...overrides,
});

const rowsOf = (items: SpendingItemDto[]) =>
  buildDayGroups({
    days: [{ date: "2026-12-22", items }],
    now: new Date("2026-12-26T10:00:00.000Z"),
    minorUnits: 2,
    t,
  })[0].rows;

const noCounts = {
  messages: 0,
  images: 0,
  videos: 0,
  searches: 0,
  requests: 0,
};

describe("buildDayGroups", () => {
  it("links a chat and lists its model and the counts that are not zero", () => {
    // Act
    const [row] = rowsOf([item({})]);

    // Assert
    expect(row).toMatchObject({
      title: "Договор",
      details: "Sonnet 5.6, 14 сообщений",
      amountText: "−86,20 ₽",
      href: "/chat/chat-1",
    });
  });

  it.each([
    [{ images: 6 }, "6 картинок"],
    [{ videos: 1 }, "1 видео"],
    [{ searches: 3 }, "3 поиска"],
    [{ messages: 21 }, "21 сообщение"],
  ])("words the counts %o", (counts, details) => {
    // Act
    const [row] = rowsOf([
      item({ modelName: null, counts: { ...noCounts, ...counts } }),
    ]);

    // Assert
    expect(row.details).toBe(details);
  });

  it("names deleted chats, keys and deleted keys, without links", () => {
    // Arrange
    const requests = { ...noCounts, requests: 31 };

    // Act
    const rows = rowsOf([
      item({ id: null, title: null }),
      item({
        kind: "api_key",
        id: "key-1",
        title: "Телеграм-бот",
        counts: requests,
      }),
      item({ kind: "api_key", id: null, title: null, counts: requests }),
    ]);

    // Assert
    expect(rows.map(({ title, href }) => [title, href])).toEqual([
      ["Удалённые чаты", undefined],
      ["API, ключ «Телеграм-бот»", undefined],
      ["API, удалённый ключ", undefined],
    ]);
    expect(rows[0].details).toBe("14 сообщений");
    expect(rows[1].details).toBe("31 запрос");
  });

  it("gives an untitled chat the sidebar's words", () => {
    expect(rowsOf([item({ title: "" })])[0].title).toBe("Новый чат");
  });
});

describe("filterDays", () => {
  const days: SpendingDayDto[] = [
    { date: "2026-12-22", items: [item({}), item({ kind: "api_key" })] },
    { date: "2026-12-21", items: [item({})] },
  ];

  it("drops a day with nothing left", () => {
    // Act
    const filtered = filterDays(days, "api");

    // Assert
    expect(filtered.map(({ date }) => date)).toEqual(["2026-12-22"]);
    expect(filtered[0].items).toHaveLength(1);
  });

  it("leaves everything under «Все»", () => {
    expect(filterDays(days, "all")).toBe(days);
  });
});

describe("buildTypeBars", () => {
  it("keeps the order, scales to the largest and names a new type «Другое»", () => {
    // Act
    const bars = buildTypeBars(
      [
        { type: "video", amount: rub(20_000) },
        { type: "music", amount: rub(5000) },
      ],
      2,
      t
    );

    // Assert
    expect(bars.map((bar) => [bar.label, bar.widthPercent])).toEqual([
      ["Видео", 100],
      ["Другое", 25],
    ]);
    expect(bars[0].amountText).toBe("200,00 ₽");
  });
});
