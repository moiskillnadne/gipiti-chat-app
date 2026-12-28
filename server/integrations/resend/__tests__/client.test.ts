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

describe("resend calls", () => {
  it("give up after a time limit and report it as their usual error", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://example.test");
    const { resend } = await import("@/server/integrations/resend/client");
    const limit = new AbortController();
    limit.abort(new DOMException("limit", "TimeoutError"));
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((_url, init) => Promise.reject(init?.signal?.reason));

    const response = await resend.emails.send({
      from: "a@example.test",
      to: "b@example.test",
      subject: "s",
      text: "t",
    });

    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(response.error).not.toBeNull();
    vi.restoreAllMocks();
  });
});
