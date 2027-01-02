import { describe, expect, it } from "vitest";

import {
  buildOperationGroups,
  type OperationContext,
  toOperationRow,
} from "@/app/account/spending/operations/_lib/build-operation-groups";
import type { TransactionDto } from "@/client/shared/api/types";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.json" with { type: "json" };

const context: OperationContext = {
  isApiFilter: false,
  minorUnits: 2,
  now: new Date("2026-12-26T10:00:00.000Z"),
  t: createTranslator(messages, "account.operations"),
  tDays: createTranslator(messages, "account.spending"),
};

const transaction = (overrides: Partial<TransactionDto>): TransactionDto => ({
  id: "row-1",
  type: "usage_debit",
  pool: "topup",
  amount: { amountMinor: -412, currencyCode: "RUB" },
  modelId: "anthropic/claude-sonnet-5.6",
  chatTitle: "План тренировок",
  apiKeyName: null,
  description: "Chat completion",
  createdAt: "2026-12-26T09:05:00.000Z",
  modelName: "Sonnet 5.6",
  isSubscriptionEnd: false,
  chargedAmount: null,
  burnedAmount: null,
  refundedAmount: null,
  repaidAmount: null,
  ...overrides,
});

describe("toOperationRow", () => {
  it.each([
    [69_900, "списано 699 ₽, зачислено 999 ₽, 12:05"],
    [99_900, "12:05"],
  ])("words a renewal that charged %i", (chargedMinor, expected) => {
    const row = toOperationRow(
      transaction({
        type: "subscription_renewal",
        pool: "subscription",
        amount: { amountMinor: 99_900, currencyCode: "RUB" },
        modelId: null,
        chatTitle: null,
        description: null,
        chargedAmount: { amountMinor: chargedMinor, currencyCode: "RUB" },
      }),
      context
    );

    expect(row.details.replaceAll(/\s/g, " ")).toBe(expected);
  });

  it("shows a chat debit with its kind, model and time", () => {
    // Act
    const row = toOperationRow(transaction({}), context);

    // Assert
    expect(row).toMatchObject({
      title: "План тренировок",
      details: "Ответ в чате, Sonnet 5.6, 12:05",
      amountText: "−4,12 ₽",
      isCredit: false,
    });
  });

  it("shows a credit with a plus and no English description", () => {
    // Act
    const row = toOperationRow(
      transaction({
        type: "welcome",
        amount: { amountMinor: 5000, currencyCode: "RUB" },
        modelId: null,
        chatTitle: null,
        description: "Welcome grant",
      }),
      context
    );

    // Assert
    expect(row).toMatchObject({
      title: "Приветственный бонус",
      details: "12:05",
      amountText: "+50,00 ₽",
      isCredit: true,
    });
  });

  it.each([
    [15_000, "Бонус по приглашению", "за первую оплату, 12:05"],
    [-15_000, "Бонус списан из-за возврата", "12:05"],
  ])("words a friend bonus of %i kopecks", (amountMinor, title, details) => {
    // Act
    const row = toOperationRow(
      transaction({
        type: "referral_friend_bonus",
        amount: { amountMinor, currencyCode: "RUB" },
        modelId: null,
        chatTitle: null,
        description: "Referral friend bonus",
      }),
      context
    );

    // Assert
    expect(row).toMatchObject({ title, details });
  });

  it("names the inviter's bonus with its time only", () => {
    // Act
    const row = toOperationRow(
      transaction({
        type: "referral_bonus",
        amount: { amountMinor: 15_000, currencyCode: "RUB" },
        modelId: null,
        chatTitle: null,
        description: "Referral bonus",
      }),
      context
    );

    // Assert
    expect(row).toMatchObject({
      title: "Бонус за приглашение",
      details: "12:05",
    });
  });

  it("keeps what a person wrote", () => {
    // Act
    const row = toOperationRow(
      transaction({ type: "adjustment", description: "За сбой 20 декабря" }),
      context
    );

    // Assert
    expect(row.details).toBe("За сбой 20 декабря, 12:05");
  });

  it("names the key of an API debit, and a search without its model id", () => {
    // Act
    const apiRow = toOperationRow(
      transaction({ apiKeyName: "Бот", chatTitle: null, description: null }),
      context
    );
    const searchRow = toOperationRow(
      transaction({
        modelId: "tavily-search",
        chatTitle: null,
        description: "Web search",
      }),
      context
    );

    // Assert
    expect(apiRow.title).toBe("API · Бот");
    expect(searchRow).toMatchObject({
      title: "Поиск в интернете",
      details: "12:05",
    });
  });

  it.each([
    ["web-search", "Web search", "Поиск в интернете"],
    ["page-read", "URL extraction", null],
    ["tavily-extract", "URL extraction", null],
  ])("never shows the tool id %s", (modelId, description, title) => {
    const row = toOperationRow(
      transaction({
        modelId,
        modelName: modelId,
        chatTitle: null,
        description,
      }),
      context
    );

    expect(row.details).toBe("12:05");
    expect(row.title).not.toContain(modelId);
    expect(row.title).not.toBe("Списание");
    if (title) {
      expect(row.title).toBe(title);
    }
  });

  it("reads just «API» under the API filter when the key has no name", () => {
    // Act
    const row = toOperationRow(transaction({ chatTitle: null }), {
      ...context,
      isApiFilter: true,
    });

    // Assert
    expect(row.title).toBe("API");
  });

  it("calls a new type an operation", () => {
    expect(toOperationRow(transaction({ type: "gift" }), context).title).toBe(
      "Операция"
    );
  });
});

describe("rows where the amount is not the story", () => {
  const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });
  const rowOf = (overrides: Partial<TransactionDto>) => {
    const row = toOperationRow(
      transaction({
        modelId: null,
        modelName: null,
        chatTitle: null,
        description: null,
        ...overrides,
      }),
      context
    );

    return [row.title, row.details, row.amountText.replace(/\s/g, " ")];
  };

  it.each([
    [
      "a renewal over a leftover",
      {
        type: "subscription_renewal",
        amount: rub(39_000),
        burnedAmount: rub(10_000),
      },
      ["Продление подписки", "остаток 100,00 ₽ сгорел, 12:05", "+490,00 ₽"],
    ],
    [
      "a renewal that left the balance as it was",
      {
        type: "subscription_renewal",
        amount: rub(0),
        burnedAmount: rub(49_000),
      },
      ["Продление подписки", "остаток 490,00 ₽ сгорел, 12:05", "+490,00 ₽"],
    ],
    [
      "a first purchase",
      { type: "subscription_purchase", amount: rub(49_000) },
      ["Покупка подписки", "12:05", "+490,00 ₽"],
    ],
    [
      "the end of a subscription",
      {
        type: "subscription_renewal",
        amount: rub(-52_880),
        isSubscriptionEnd: true,
        burnedAmount: rub(52_880),
      },
      ["Подписка закончилась", "остаток сгорел, 12:05", "−528,80 ₽"],
    ],
    [
      "an end with an empty pool",
      {
        type: "subscription_renewal",
        amount: rub(0),
        isSubscriptionEnd: true,
      },
      ["Подписка закончилась", "12:05", ""],
    ],
    [
      "a refund",
      {
        type: "refund",
        amount: rub(-30_000),
        refundedAmount: rub(100_000),
        description: "CloudPayments refund",
      },
      ["Возврат на карту", "на карту 1 000,00 ₽, 12:05", "−300,00 ₽"],
    ],
    [
      "a refund of money already spent",
      { type: "refund", amount: rub(0), refundedAmount: rub(100_000) },
      ["Возврат на карту", "на карту 1 000,00 ₽, 12:05", ""],
    ],
    [
      "a debt repayment",
      { type: "debt_repayment", amount: rub(0), repaidAmount: rub(23_000) },
      ["Погашение долга по API", "230,00 ₽ из подписки, 12:05", ""],
    ],
    [
      "a manual credit of the script",
      {
        type: "adjustment",
        amount: rub(5000),
        description: "Manual balance credit (+50 RUB)",
      },
      ["Корректировка", "12:05", "+50,00 ₽"],
    ],
    [
      "a pool cleared by the script",
      {
        type: "adjustment",
        amount: rub(-5000),
        description: "Free plan assignment (subscription pool cleared)",
      },
      ["Корректировка", "12:05", "−50,00 ₽"],
    ],
    [
      "a charge floored to nothing",
      { amount: rub(0) },
      ["Списание", "12:05", ""],
    ],
  ])("words %s", (_name, overrides, expected) => {
    // Act
    const row = rowOf(overrides);

    // Assert
    expect(row.map((text) => text.replace(/\s/g, " "))).toEqual(expected);
  });
});

describe("buildOperationGroups", () => {
  it("splits the rows by Moscow day", () => {
    // Act
    const groups = buildOperationGroups(
      [
        transaction({ id: "a" }),
        transaction({ id: "b", createdAt: "2026-12-25T21:30:00.000Z" }),
        transaction({ id: "c", createdAt: "2026-12-25T20:30:00.000Z" }),
      ],
      context
    );

    // Assert
    expect(groups.map((group) => [group.label, group.rows.length])).toEqual([
      ["Сегодня", 2],
      ["Вчера", 1],
    ]);
  });
});
