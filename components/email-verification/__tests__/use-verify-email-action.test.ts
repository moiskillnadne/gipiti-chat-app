import { beforeEach, describe, expect, it, vi } from "vitest";
import { resendVerificationCode } from "@/app/(auth)/actions";
import { useVerifyEmailAction } from "@/components/email-verification/use-verify-email-action";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  getSession: vi.fn(),
}));

// No DOM here: the hook runs as a plain function, as in one render.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useCallback: <Callback>(callback: Callback): Callback => callback,
  useRef: <Value>(value: Value): { current: Value } => ({ current: value }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("next-auth/react", () => ({ getSession: mocks.getSession }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/app/(auth)/actions", () => ({ resendVerificationCode: vi.fn() }));
vi.mock("@/lib/i18n/translate", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), info: vi.fn() },
}));

describe("useVerifyEmailAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends the code when the session loaded only after the callback was made", async () => {
    // Arrange: the toast keeps a callback made before the session is known.
    mocks.getSession.mockResolvedValue(null);
    const verifyEmail = useVerifyEmailAction();
    mocks.getSession.mockResolvedValue({ user: { email: "user@example.com" } });
    vi.mocked(resendVerificationCode).mockResolvedValue({ status: "success" });

    // Act
    verifyEmail();

    // Assert
    await vi.waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith("/subscription/verify-email")
    );
    const formData = vi.mocked(resendVerificationCode).mock.calls[0][1];
    expect(formData.get("email")).toBe("user@example.com");
  });
});
