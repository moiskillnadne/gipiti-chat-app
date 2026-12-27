import { afterEach, describe, expect, it, vi } from "vitest";

const domainOf = (address: string): string =>
  address.slice(address.lastIndexOf("@") + 1).toLowerCase();

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("emailConfig", () => {
  it("never forwards inbound mail to the domain we receive it on", async () => {
    // Arrange
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://example.test");

    // Act
    const { emailConfig } = await import("@/server/integrations/resend/client");

    // Assert
    expect(domainOf(emailConfig.forwardTo)).not.toBe(
      domainOf(emailConfig.from)
    );
  });
});
