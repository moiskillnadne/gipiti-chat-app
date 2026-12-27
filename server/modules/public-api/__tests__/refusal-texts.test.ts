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

  it("names the needed and the available amount, a negative one with its sign", () => {
    // Act
    const text = buildInsufficientBalanceText({
      availableMinor: -1240,
      requiredMinor: 5000,
      format: RUB,
    });

    // Assert
    const available = formatCurrency(-1240, "RUB");
    const required = formatCurrency(5000, "RUB");
    expect(text.ru).toContain(
      `запросу нужно не меньше ${required}, доступно ${available}`
    );
    expect(text.en).toContain(
      `needs at least ${required}, available ${available}`
    );
    expect(text.ru).toContain("https://gipiti.ru/account");
  });

  it("names only the available amount when the need is not known", () => {
    // Act
    const text = buildInsufficientBalanceText({
      availableMinor: 300,
      requiredMinor: null,
      format: RUB,
    });

    // Assert
    expect(text.ru).toContain(`: доступно ${formatCurrency(300, "RUB")}.`);
    expect(text.ru).not.toContain("нужно");
  });

  it("leaves the figures out when nothing is known", () => {
    // Act
    const text = buildInsufficientBalanceText({
      availableMinor: null,
      requiredMinor: null,
      format: RUB,
    });

    // Assert
    expect(text.ru).not.toContain("доступно");
    expect(text.en).not.toContain("available");
  });

  it("formats an amount with the exponent of its currency", () => {
    // Act
    const text = buildKeySpendLimitText({
      limitMinor: 5000,
      spentMinor: 5000,
      requiredMinor: null,
      format: { currencyCode: "JPY", minorUnits: 0 },
    });

    // Assert
    expect(text.ru).toContain(formatCurrency(5000, "JPY", 0));
  });

  it("gives what the key spent of its limit, the reset and the link", () => {
    // Act
    const text = buildKeySpendLimitText({
      limitMinor: 50_000,
      spentMinor: 49_900,
      requiredMinor: null,
      format: RUB,
    });

    // Assert
    expect(text.ru).toContain(
      `Израсходовано ${formatCurrency(49_900, "RUB")} из месячного лимита ${formatCurrency(50_000, "RUB")} этого ключа.`
    );
    expect(text.ru).not.toContain("нужно ещё");
    expect(text.ru).toContain("1-го числа по московскому времени");
    expect(text.en).toContain("Moscow time");
    expect(text.ru).toContain("https://gipiti.ru/account/api-keys");
  });

  it("says what the request needs more when that is known", () => {
    // Act
    const text = buildKeySpendLimitText({
      limitMinor: 50_000,
      spentMinor: 49_900,
      requiredMinor: 700,
      format: RUB,
    });

    // Assert
    expect(text.ru).toContain(
      `запросу нужно ещё ${formatCurrency(700, "RUB")}`
    );
    expect(text.en).toContain(`needs ${formatCurrency(700, "RUB")} more`);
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
      "Создайте новый ключ: https://gipiti.ru/account/api-keys"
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
