import { afterEach, describe, expect, it, vi } from "vitest";
import { hashToken } from "@/server/modules/auth/reset-token";
import { sendVerificationEmail } from "@/server/modules/email/send-verification-email";
import { setEmailVerificationCode } from "@/server/modules/users/queries/set-email-verification-code";

const send = vi.hoisted(() => vi.fn());

vi.mock("@/server/integrations/resend/client", () => ({
  resend: { emails: { send } },
  emailConfig: {
    from: "support@email.example.test",
    supportEmail: "support@example.test",
    appName: "GIPITI",
    appUrl: "https://example.test",
  },
}));
vi.mock("@/server/modules/users/queries/set-email-verification-code", () => ({
  setEmailVerificationCode: vi.fn(),
}));

const TO = "reader@example.test";
const CODE_LINE = /^\d{6}$/m;

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("sendVerificationEmail", () => {
  it("sends the code whose hash it stored, from GIPITI", async () => {
    vi.spyOn(console, "info").mockImplementation(vi.fn());
    send.mockResolvedValue({ data: { id: "sent-1" }, error: null });

    const result = await sendVerificationEmail({ email: TO });

    expect(result).toEqual({ success: true });
    const [letter] = send.mock.calls[0];
    expect(letter).toMatchObject({
      from: "GIPITI <support@email.example.test>",
      replyTo: "support@example.test",
      to: TO,
      subject: "Код для подтверждения почты в GIPITI",
    });
    const code = CODE_LINE.exec(letter.text)?.[0] ?? "";
    expect(setEmailVerificationCode).toHaveBeenCalledWith(
      expect.objectContaining({ email: TO, hashedCode: hashToken(code) })
    );
  });
});
