import { beforeEach, describe, expect, it, vi } from "vitest";
import { useChatErrors } from "@/components/use-chat-errors";
import { EMAIL_BONUS_OFFER_CAUSE } from "@/lib/billing/email-bonus-offer";
import { ChatSDKError } from "@/lib/errors";

// No DOM here: the hook runs as a plain function, as in one render.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useCallback: <Callback>(callback: Callback): Callback => callback,
  useRef: <Value>(value: Value): { current: Value } => ({ current: value }),
  useState: <Value>(value: Value): [Value, () => void] => [value, vi.fn()],
}));
vi.mock("@/components/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), info: vi.fn() },
}));

const onQuotaExceeded = vi.fn();

const useHandler = (): ((error: unknown) => void) =>
  useChatErrors({
    chatId: "chat-1",
    hasStreamStartedRef: { current: false },
    controlsRef: { current: null },
    reconnectRef: { current: null },
    shouldCheckServer: () => false,
    getRequestStartedAt: () => 0,
    getPendingMessageId: () => null,
    holdPending: vi.fn(),
    releasePending: vi.fn(),
    recover: () => ({ shouldUndo: false }),
    onSendUndone: vi.fn(),
    onQuotaExceeded,
  }).handleError;

describe("useChatErrors on a quota refusal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    [EMAIL_BONUS_OFFER_CAUSE, true],
    [undefined, false],
  ])("passes the offer of the cause %s on", (cause, isEmailBonusOffered) => {
    const handleError = useHandler();

    handleError(new ChatSDKError("quota_exceeded:chat", cause));

    expect(onQuotaExceeded).toHaveBeenCalledWith({ isEmailBonusOffered });
  });
});
