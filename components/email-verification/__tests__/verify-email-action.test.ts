import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResendVerificationActionState } from "@/app/(auth)/actions";
import { sendVerificationCodeAndOpen } from "@/components/email-verification/verify-email-action";
import { clientLog } from "@/lib/client-logger";

vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), info: vi.fn() },
}));

const EMAIL = "user@example.com";
const PAGE = "/subscription/verify-email";

const makeOptions = (
  status: ResendVerificationActionState["status"] = "success"
) => ({
  getEmail: vi.fn(
    (): Promise<string | null | undefined> => Promise.resolve(EMAIL)
  ),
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

      expect(await sendVerificationCodeAndOpen(options)).toBe("opened");

      expect(options.sendCode).toHaveBeenCalledWith(EMAIL);
      expect(options.openPage).toHaveBeenCalledWith(PAGE);
      expect(options.showSendError).not.toHaveBeenCalled();
    }
  );

  it.each(["failed", "invalid_data"] as const)(
    "stays and shows an error on %s",
    async (status) => {
      const options = makeOptions(status);

      expect(await sendVerificationCodeAndOpen(options)).toBe("failed");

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

  it("never opens the page without a sent code when there is no email", async () => {
    const options = makeOptions();
    options.getEmail.mockResolvedValue(null);

    await sendVerificationCodeAndOpen(options);

    expect(options.sendCode).not.toHaveBeenCalled();
    expect(options.openPage).not.toHaveBeenCalled();
    expect(options.showSendError).toHaveBeenCalledOnce();
    expect(options.isSendingRef.current).toBe(false);
  });

  it("sends once for a double click", async () => {
    const options = makeOptions();

    const outcomes = await Promise.all([
      sendVerificationCodeAndOpen(options),
      sendVerificationCodeAndOpen(options),
    ]);

    expect(outcomes).toEqual(["opened", "busy"]);

    expect(options.sendCode).toHaveBeenCalledOnce();
    expect(options.openPage).toHaveBeenCalledOnce();
  });
});
