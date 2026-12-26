import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResendVerificationActionState } from "@/app/(auth)/actions";
import { sendVerificationCodeAndOpen } from "@/components/composer/voice/verify-email-action";
import { clientLog } from "@/lib/client-logger";

vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), info: vi.fn() },
}));

const EMAIL = "user@example.com";
const PAGE = "/subscription/verify-email";

const makeOptions = (
  status: ResendVerificationActionState["status"] = "success"
) => ({
  email: EMAIL as string | null,
  isSendingRef: { current: false },
  sendCode: vi.fn(
    (_email: string): Promise<ResendVerificationActionState> =>
      Promise.resolve({ status })
  ),
  openPage: vi.fn(),
  showSendError: vi.fn(),
});

describe("sendVerificationCodeAndOpen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(["success", "rate_limited"] as const)(
    "sends the code and opens the page on %s",
    async (status) => {
      const options = makeOptions(status);

      await sendVerificationCodeAndOpen(options);

      expect(options.sendCode).toHaveBeenCalledWith(EMAIL);
      expect(options.openPage).toHaveBeenCalledWith(PAGE);
      expect(options.showSendError).not.toHaveBeenCalled();
    }
  );

  it.each(["failed", "invalid_data"] as const)(
    "stays and shows an error on %s",
    async (status) => {
      const options = makeOptions(status);

      await sendVerificationCodeAndOpen(options);

      expect(options.openPage).not.toHaveBeenCalled();
      expect(options.showSendError).toHaveBeenCalledOnce();
    }
  );

  it("shows an error and logs no email when the call throws", async () => {
    const options = makeOptions();
    options.sendCode.mockRejectedValue(new TypeError(`failed for ${EMAIL}`));

    await sendVerificationCodeAndOpen(options);

    expect(options.openPage).not.toHaveBeenCalled();
    expect(options.showSendError).toHaveBeenCalledOnce();
    expect(clientLog.error).toHaveBeenCalledOnce();
    expect(JSON.stringify(vi.mocked(clientLog.error).mock.calls)).not.toContain(
      EMAIL
    );
    expect(options.isSendingRef.current).toBe(false);
  });

  it("only opens the page when the session has no email", async () => {
    const options = { ...makeOptions(), email: null };

    await sendVerificationCodeAndOpen(options);

    expect(options.sendCode).not.toHaveBeenCalled();
    expect(options.openPage).toHaveBeenCalledWith(PAGE);
  });

  it("sends once for a double click", async () => {
    const options = makeOptions();

    await Promise.all([
      sendVerificationCodeAndOpen(options),
      sendVerificationCodeAndOpen(options),
    ]);

    expect(options.sendCode).toHaveBeenCalledOnce();
    expect(options.openPage).toHaveBeenCalledOnce();
  });
});
