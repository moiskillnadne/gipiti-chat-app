import { describe, expect, it } from "vitest";

import type { TransactionDto } from "@/client/shared/api/types";
import { toHistoryRow } from "@/components/token-history-row";

const DATE_LABEL_PATTERN = /^Nov 20, 2026 \d{2}:\d{2}$/;

const baseTransaction: TransactionDto = {
  id: "tx-1",
  type: "usage_debit",
  pool: "topup",
  amount: { amountMinor: -13_722, currencyCode: "RUB" },
  createdAt: "2026-11-20T12:10:00.000Z",
  modelId: "openai/gpt-5",
  chatTitle: "Бумажный кораблик",
  apiKeyName: null,
  description: "ignored when a chat title exists",
  modelName: "GPT-5",
  isSubscriptionEnd: false,
  chargedAmount: null,
  burnedAmount: null,
  refundedAmount: null,
  repaidAmount: null,
};

describe("toHistoryRow", () => {
  it("formats a debit with a U+2212 minus sign, the currency and the debit colour", () => {
    const row = toHistoryRow(baseTransaction);

    expect(row.amountLabel).toBe("\u2212137,22 ₽");
    expect(row.amountClassName).toBe("text-ink");
  });

  it("formats a credit with a plus sign and the credit colour", () => {
    const row = toHistoryRow({
      ...baseTransaction,
      type: "topup_purchase",
      amount: { amountMinor: 50_000, currencyCode: "RUB" },
    });

    expect(row.amountLabel).toBe("+500 ₽");
    expect(row.amountClassName).toBe("text-success-ink");
  });

  it("formats a zero amount without a sign in the neutral colour", () => {
    const row = toHistoryRow({
      ...baseTransaction,
      amount: { amountMinor: 0, currencyCode: "RUB" },
    });

    expect(row.amountLabel).toBe("0 ₽");
    expect(row.amountClassName).toBe("text-ink");
  });

  it("uses the chat title, then the description, then nothing as the row title", () => {
    expect(toHistoryRow(baseTransaction).title).toBe("Бумажный кораблик");
    expect(toHistoryRow({ ...baseTransaction, chatTitle: null }).title).toBe(
      "ignored when a chat title exists"
    );
    expect(
      toHistoryRow({ ...baseTransaction, chatTitle: null, description: null })
        .title
    ).toBe(null);
  });

  it("keeps the raw timestamp for <time> next to the display label", () => {
    const row = toHistoryRow(baseTransaction);

    expect(row.createdAt).toBe(baseTransaction.createdAt);
    expect(row.dateLabel).toMatch(DATE_LABEL_PATTERN);
  });

  it("shows a type a newer server sends as an adjustment, not as a missing label", () => {
    // Arrange
    const unknownType: TransactionDto = {
      ...baseTransaction,
      type: "gift_from_the_future",
    };

    // Act
    const row = toHistoryRow(unknownType);

    // Assert
    expect(row.type).toBe("adjustment");
  });
});

describe("the title of a row made through an API key", () => {
  const keyRow: TransactionDto = {
    ...baseTransaction,
    chatTitle: null,
    apiKeyName: "Cursor",
  };

  it("reads «API · key name» with the model line kept", () => {
    // Act
    const row = toHistoryRow(keyRow);

    // Assert
    expect(row.title).toBe("API \u00b7 Cursor");
    expect(row.modelId).toBe("openai/gpt-5");
  });

  it("reads just «API» under the API filter when the key has no name", () => {
    // Act
    const row = toHistoryRow({ ...keyRow, apiKeyName: null }, true);

    // Assert
    expect(row.title).toBe("API");
  });

  it("keeps the chat title of a chat row, filter or not", () => {
    // Act
    const row = toHistoryRow(baseTransaction, false);

    // Assert
    expect(row.title).toBe("Бумажный кораблик");
  });
});
