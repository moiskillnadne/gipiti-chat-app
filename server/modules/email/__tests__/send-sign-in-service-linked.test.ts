import { afterEach, describe, expect, it, vi } from "vitest";

import { resend } from "@/server/integrations/resend/client";
import { sendSignInServiceLinkedEmail } from "@/server/modules/email/send-sign-in-service-linked";

vi.mock("@/server/integrations/resend/client", () => ({
  emailConfig: {
    appUrl: "https://gipiti.test",
    from: "support@example.test",
    supportEmail: "support@example.test",
  },
  resend: { emails: { send: vi.fn() } },
}));

const params = { email: "user@example.test", service: "VK ID" };

const send = vi.mocked(resend.emails.send);

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("sendSignInServiceLinkedEmail", () => {
  it("names the service and says what to do if it was someone else", async () => {
    send.mockResolvedValue({ error: null } as never);

    expect(await sendSignInServiceLinkedEmail(params)).toEqual({
      success: true,
    });

    const [letter] = send.mock.calls[0] as unknown as [
      { to: string; subject: string; text: string },
    ];
    expect(letter.to).toBe("user@example.test");
    expect(letter.subject).toBe("К аккаунту GIPITI подключён VK ID");
    expect(letter.text).toContain("отключите этот способ");
    expect(letter.text).toContain("https://gipiti.test/account/security");
    expect(letter.text).toContain("https://gipiti.test/forgot-password");
  });

  it("answers a refusal without the service's message in the log", async () => {
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    send.mockResolvedValue({
      error: { name: "validation_error", message: "user@example.test" },
    } as never);

    expect(await sendSignInServiceLinkedEmail(params)).toEqual({
      success: false,
    });
    expect(JSON.stringify(logged.mock.calls)).not.toContain("user@");
  });

  it("gives up after 10 seconds when the mail service hangs", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockReturnValue(undefined);
    send.mockReturnValue(
      new Promise(() => {
        // never settles
      }) as never
    );

    const pending = sendSignInServiceLinkedEmail(params);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await pending).toEqual({ success: false });
  });
});
