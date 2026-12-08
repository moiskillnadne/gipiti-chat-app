import { describe, expect, it, vi } from "vitest";

import {
  getApiKeyCreatedEmailHtml,
  getApiKeyCreatedEmailText,
} from "@/server/modules/email/templates/api-key-created";

vi.mock("@/server/integrations/resend/client", () => ({
  emailConfig: { supportEmail: "support@example.test" },
}));

const props = {
  keyName: "Cursor",
  displayKey: "sk-gipiti-Xk3f…a91Q",
  timestamp: new Date("2026-12-07T11:32:00.000Z"),
  keysUrl: "https://gipiti.test/api-keys",
  resetUrl: "https://gipiti.test/forgot-password",
};

describe("the API key created email", () => {
  it("names the key by its masked form and shows Moscow time", () => {
    // Act
    const text = getApiKeyCreatedEmailText(props);

    // Assert
    expect(text).toContain("Cursor (sk-gipiti-Xk3f…a91Q)");
    expect(text).toContain("14:32");
    expect(text).toContain("МСК");
    expect(text).toContain("https://gipiti.test/forgot-password");
    expect(text).toContain("Открыть API-ключи: https://gipiti.test/api-keys");
    expect(text).toContain("Сброс пароля отзывает все API-ключи аккаунта.");
  });

  it("links the button to the keys page and the reset sentence to the reset page", () => {
    // Act
    const html = getApiKeyCreatedEmailHtml(props);

    // Assert
    expect(html).toContain('href="https://gipiti.test/api-keys"');
    expect(html).toContain('href="https://gipiti.test/forgot-password"');
  });

  it("does not let a key name become markup", () => {
    // Act
    const html = getApiKeyCreatedEmailHtml({
      ...props,
      keyName: '<img src=x onerror="alert(1)">',
    });

    // Assert
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});
