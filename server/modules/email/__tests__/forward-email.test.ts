import { afterEach, describe, expect, it, vi } from "vitest";

import { resend } from "@/server/integrations/resend/client";
import { forwardEmail } from "@/server/modules/email/forward-email";

vi.mock("@/server/integrations/resend/client", () => ({
  emailConfig: {
    from: "noreply@mail.example.test",
    forwardTo: "support@example.test",
  },
  resend: { emails: { send: vi.fn() } },
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("forwardEmail", () => {
  it("sends to the support mailbox with a reply going to the original sender", async () => {
    // Arrange
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.mocked(resend.emails.send).mockResolvedValue({ error: null } as never);

    // Act
    const result = await forwardEmail({
      receivedEmailId: "email-1",
      originalFrom: "Jane <jane@sender.test>",
      originalTo: ["support@mail.example.test"],
      subject: "Hello",
      text: "Hello",
    });

    // Assert
    expect(result).toEqual({ success: true });
    expect(resend.emails.send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "noreply@mail.example.test",
        to: "support@example.test",
        replyTo: "Jane <jane@sender.test>",
      }),
      { idempotencyKey: "forward-email/email-1" }
    );
  });
});
