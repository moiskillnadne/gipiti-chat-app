import { afterEach, describe, expect, it, vi } from "vitest";

import { resend } from "@/server/integrations/resend/client";
import { sendApiKeyCreatedEmail } from "@/server/modules/email/send-api-key-created";

vi.mock("@/server/integrations/resend/client", () => ({
  emailConfig: {
    appUrl: "https://gipiti.test",
    from: "support@example.test",
    supportEmail: "support@example.test",
  },
  resend: { emails: { send: vi.fn() } },
}));

const params = {
  email: "user@example.test",
  keyName: "Cursor",
  displayKey: "sk-gipiti-Xk3f…a91Q",
  createdAt: new Date("2026-12-07T11:32:00.000Z"),
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("sendApiKeyCreatedEmail", () => {
  it("gives up after 10 seconds when the mail service hangs, without throwing", async () => {
    // Arrange
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.mocked(resend.emails.send).mockReturnValue(
      new Promise(() => {
        // never settles
      }) as never
    );

    // Act
    const pending = sendApiKeyCreatedEmail(params);
    await vi.advanceTimersByTimeAsync(10_000);

    // Assert
    expect(await pending).toMatchObject({ success: false });
  });
});
