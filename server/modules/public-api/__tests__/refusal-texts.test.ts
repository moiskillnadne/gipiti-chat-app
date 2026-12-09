import { describe, expect, it } from "vitest";

import { formatCurrency } from "@/lib/billing/money";
import {
  buildInsufficientBalanceText,
  buildKeySpendLimitText,
  buildRevokedKeyText,
  toAnswerText,
  toErrorMessage,
} from "@/server/modules/public-api/refusal-texts";

const RUB = { currencyCode: "RUB", minorUnits: 2 };

describe("refusal texts", () => {
  it("joins a text with a slash for an error and a blank line for an answer", () => {
    // Arrange
    const text = { ru: "Привет", en: "Hello" };

    // Act and assert
    expect(toErrorMessage(text)).toBe("Привет / Hello");
    expect(toAnswerText(text)).toBe("Привет\n\nHello");
  });

  it("names a negative balance with its sign in both languages", () => {
    // Act
    const text = buildInsufficientBalanceText({
      balanceMinor: -1240,
      format: RUB,
    });

    // Assert
    const balance = formatCurrency(-1240, "RUB");
    expect(text.ru).toContain(`сейчас: ${balance}`);
    expect(text.en).toContain(`now: ${balance}`);
    expect(text.ru).toContain("https://gipiti.ru/subscription");
  });

  it("leaves the balance out when it is not known", () => {
    // Act
    const text = buildInsufficientBalanceText({
      balanceMinor: null,
      format: RUB,
    });

    // Assert
    expect(text.ru).not.toContain("сейчас");
    expect(text.en).not.toContain("now:");
  });

  it("formats an amount with the exponent of its currency", () => {
    // Act
    const text = buildKeySpendLimitText({
      limitMinor: 5000,
      format: { currencyCode: "JPY", minorUnits: 0 },
    });

    // Assert
    expect(text.ru).toContain(formatCurrency(5000, "JPY", 0));
  });

  it("gives the key's limit, the reset and the link", () => {
    // Act
    const text = buildKeySpendLimitText({ limitMinor: 50_000, format: RUB });

    // Assert
    expect(text.ru).toContain(`(${formatCurrency(50_000, "RUB")})`);
    expect(text.ru).toContain("1-го числа по московскому времени");
    expect(text.en).toContain("Moscow time");
    expect(text.ru).toContain("https://gipiti.ru/api-keys");
  });

  it.each([
    ["user", "вручную", "manually"],
    ["password_reset", "после сброса пароля", "after a password reset"],
    ["logout_all", "«выйти на всех устройствах»", "log out everywhere"],
    ["admin", "администратором", "administrator"],
  ])("explains a key revoked with reason %s", (reason, russian, english) => {
    // Act
    const text = buildRevokedKeyText(reason);

    // Assert
    expect(text.ru).toContain(russian);
    expect(text.en).toContain(english);
    expect(text.ru).toContain(
      "Создайте новый ключ: https://gipiti.ru/api-keys"
    );
  });

  it.each([null, "something_new"])("leaves the reason out for %s", (reason) => {
    // Act
    const text = buildRevokedKeyText(reason);

    // Assert
    expect(text.ru.startsWith("API-ключ отозван.")).toBe(true);
    expect(text.en.startsWith("The API key has been revoked.")).toBe(true);
  });
});
