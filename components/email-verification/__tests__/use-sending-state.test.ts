import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSendingState } from "@/components/email-verification/use-sending-state";
import {
  sendVerificationCodeAndOpen,
  type VerifyEmailOutcome,
} from "@/components/email-verification/verify-email-action";

const react = vi.hoisted(() => ({
  isSending: false,
  leave: undefined as (() => void) | undefined,
}));

// No DOM here: the hook runs as a plain function, as in one render. The state
// is kept outside, and the effect's cleanup is what leaving the screen runs.
vi.mock("react", () => ({
  useState: (): [boolean, (value: boolean) => void] => [
    react.isSending,
    (value: boolean): void => {
      react.isSending = value;
    },
  ],
  useRef: <Value>(value: Value): { current: Value } => ({ current: value }),
  useEffect: (effect: () => () => void): void => {
    react.leave = effect();
  },
}));
vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), info: vi.fn() },
}));

/** The real send behind the button, with a server that answers `status`. */
const buildSend = (status: "success" | "failed") => {
  const sendCode = vi.fn(async () => ({ status }));
  const isSendingRef = { current: false };
  const verifyEmail = (): Promise<VerifyEmailOutcome> =>
    sendVerificationCodeAndOpen({
      getEmail: async () => "user@example.com",
      isSendingRef,
      sendCode,
      openPage: vi.fn(),
      showSendError: vi.fn(),
    });
  return { sendCode, verifyEmail };
};

describe("useSendingState", () => {
  beforeEach(() => {
    react.isSending = false;
    react.leave = undefined;
  });

  it("keeps waiting after a sent code until the screen is left", async () => {
    const onLeave = vi.fn();
    const { send } = useSendingState(buildSend("success").verifyEmail, onLeave);

    await send();

    expect(react.isSending).toBe(true);
    expect(onLeave).not.toHaveBeenCalled();

    react.leave?.();

    expect(react.isSending).toBe(false);
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("makes the button active again after a failed send", async () => {
    const onLeave = vi.fn();
    const { send } = useSendingState(buildSend("failed").verifyEmail, onLeave);

    const sending = send();
    expect(react.isSending).toBe(true);
    await sending;
    react.leave?.();

    expect(react.isSending).toBe(false);
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("sends one code for a double click and stays waiting", async () => {
    const { sendCode, verifyEmail } = buildSend("success");
    const { send } = useSendingState(verifyEmail, vi.fn());

    await Promise.all([send(), send()]);

    expect(sendCode).toHaveBeenCalledOnce();
    expect(react.isSending).toBe(true);
  });
});
