import { describe, expect, it } from "vitest";

import { buildKeyRow } from "@/app/account/api-keys/_lib/build-key-row";
import type { ApiKeyDto } from "@/client/shared/api/types";
import { createTranslator } from "@/lib/i18n/format";
import messages from "@/messages/ru.json" with { type: "json" };

const t = createTranslator(messages, "account.apiKeys");

const keyWith = (overrides: Partial<ApiKeyDto>): ApiKeyDto => ({
  id: "key-1",
  name: "Cursor",
  displayKey: "sk-gipiti-Vt8e…4mRz",
  status: "active",
  spendLimit: null,
  spentThisMonth: { amountMinor: 796, currencyCode: "RUB" },
  expiresAt: null,
  createdAt: "2026-12-01T09:00:00.000Z",
  lastUsedAt: null,
  revokedAt: null,
  answerErrorsAsText: false,
  ...overrides,
});

const plain = (text: string): string => text.replaceAll(/\s/g, " ");

describe("buildKeyRow", () => {
  it("shows the spend with its kopecks and says there is no limit", () => {
    // Act
    const row = buildKeyRow(keyWith({}), 2, t);

    // Assert
    expect(plain(row.spentText)).toBe("7,96 ₽");
    expect(row.details).toBe("Без лимита");
  });

  it("names the limit, the expiry and the errors option", () => {
    // Arrange
    const apiKey = keyWith({
      spendLimit: { amountMinor: 30_000, currencyCode: "RUB" },
      expiresAt: "2027-01-03T09:00:00.000Z",
      answerErrorsAsText: true,
    });

    // Act
    const row = buildKeyRow(apiKey, 2, t);

    // Assert
    expect(plain(row.details)).toBe(
      "Лимит 300,00 ₽ в месяц · действует до 3 янв · ошибки как ответ"
    );
  });

  it.each([
    [
      { status: "revoked", revokedAt: "2026-12-03T09:00:00.000Z" },
      "Отозван 3 дек",
    ],
    [
      { status: "expired", expiresAt: "2026-12-03T09:00:00.000Z" },
      "Срок истёк 3 дек",
    ],
    [{ status: "a_new_status" }, "Недоступен"],
  ])("says why a key does not work", (overrides, details) => {
    // Act
    const row = buildKeyRow(keyWith(overrides), 2, t);

    // Assert
    expect(row.details).toBe(details);
  });

  it("puts a dash where the spend is unknown", () => {
    // Act
    const row = buildKeyRow(keyWith({ spentThisMonth: null }), 2, t);

    // Assert
    expect(row.spentText).toBe("—");
  });
});
