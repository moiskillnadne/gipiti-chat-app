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
  resolveModelName: () => "Sonnet 5.6",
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
  ...overrides,
});

describe("toOperationRow", () => {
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

  it("calls a new type an operation", () => {
    expect(toOperationRow(transaction({ type: "gift" }), context).title).toBe(
      "Операция"
    );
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
