import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resend } from "@/server/integrations/resend/client";
import { sendLifecycleEmail } from "@/server/modules/email/send-lifecycle-email";

vi.mock("@/server/integrations/resend/client", () => ({
  resend: { emails: { send: vi.fn() } },
  emailConfig: {
    from: "support@email.example.test",
    supportEmail: "support@example.test",
    appName: "GIPITI",
  },
}));

type SendResponse = Awaited<ReturnType<typeof resend.emails.send>>;
type ErrorName = NonNullable<SendResponse["error"]>["name"];

const EMAIL = {
  subject: "Тема",
  preheader: "Прехедер",
  html: "<p>Письмо</p>",
  text: "Письмо",
};
const TO = "reader@example.test";

const PARAMS = { to: TO, email: EMAIL, idempotencyKey: "key-1" };
const ONE_CLICK_URL = "https://example.test/api/email/unsubscribe?token=t";

const answer = (response: Partial<SendResponse>): void => {
  vi.mocked(resend.emails.send).mockResolvedValue(response as SendResponse);
};

beforeEach(() => {
  answer({ data: { id: "sent-1" }, error: null });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("sendLifecycleEmail", () => {
  it("sends from GIPITI with the reply address and the caller's key", async () => {
    const result = await sendLifecycleEmail({ ...PARAMS, kind: "welcome" });

    expect(result).toEqual({ status: "sent", id: "sent-1" });
    expect(resend.emails.send).toHaveBeenCalledWith(
      {
        from: "GIPITI <support@email.example.test>",
        replyTo: "support@example.test",
        to: TO,
        subject: EMAIL.subject,
        html: EMAIL.html,
        text: EMAIL.text,
        headers: undefined,
      },
      { idempotencyKey: "key-1" }
    );
  });

  it.each(["models", "saving", "low_balance", "win_back"] as const)(
    "lets %s be unsubscribed in one click",
    async (kind) => {
      await sendLifecycleEmail({
        ...PARAMS,
        kind,
        oneClickUnsubscribeUrl: ONE_CLICK_URL,
      });

      expect(vi.mocked(resend.emails.send).mock.calls[0][0].headers).toEqual({
        "List-Unsubscribe": `<${ONE_CLICK_URL}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      });
    }
  );

  it.each([
    ["rate_limit_exceeded", 429, true, false],
    ["daily_quota_exceeded", 429, true, false],
    ["internal_server_error", 500, true, false],
    ["application_error", null, true, false],
    ["application_error", 502, true, false],
    ["application_error", 400, false, false],
    ["concurrent_idempotent_requests", 409, true, false],
    ["invalid_idempotent_request", 409, false, true],
    ["validation_error", 422, false, false],
    ["invalid_parameter", 422, false, false],
  ] as const)(
    "reports %s (%s)",
    async (name, statusCode, isRetryable, isSentBefore) => {
      vi.spyOn(console, "error").mockImplementation(vi.fn());
      answer({
        data: null,
        error: { name: name as ErrorName, statusCode, message: TO },
      });

      const result = await sendLifecycleEmail({ ...PARAMS, kind: "welcome" });

      expect(result).toEqual({
        status: "failed",
        errorName: name,
        isRetryable,
        isSentBefore,
      });
    }
  );

  it("does not throw and does not log the address", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(vi.fn());
    vi.mocked(resend.emails.send).mockRejectedValue(new TypeError(TO));

    const result = await sendLifecycleEmail({ ...PARAMS, kind: "welcome" });

    expect(result).toMatchObject({ status: "failed", errorName: "TypeError" });
    expect(log.mock.calls.flat().join(" ")).not.toContain(TO);
    expect(log.mock.calls.flat().join(" ")).toContain("r***@example.test");
  });
});
