import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  checkSignInCodeMailboxSendRateLimit,
  peekSignInCodeMailboxSendRateLimit,
} from "@/server/http/rate-limit";
import {
  dropUnsentDeletionCode,
  reserveDeletionCode,
} from "@/server/modules/account-deletion/queries/deletion-attempts";
import { requestDeletionCode } from "@/server/modules/account-deletion/request-deletion-code";
import { sendAccountDeletionCodeEmail } from "@/server/modules/email/send-account-deletion";

const MAILBOX_LIMIT = 5;

const account = vi.hoisted(() => ({
  id: "user-1",
  email: "a@example.com",
  password: null,
  tokenVersion: 0,
  deletedAt: null,
}));

vi.mock("@/server/db/connection", () => ({
  db: {
    transaction: (run: (tx: unknown) => unknown) =>
      run({
        select: () => ({
          from: () => ({
            where: () => ({ for: () => Promise.resolve([account]) }),
          }),
        }),
      }),
  },
}));
vi.mock("@/server/modules/account-deletion/queries/deletion-attempts", () => ({
  openDeletionAttempt: vi.fn(async () => ({
    id: "attempt-1",
    codesSent: 0,
    codeExpiresAt: null,
  })),
  reserveDeletionCode: vi.fn(),
  dropUnsentDeletionCode: vi.fn(),
}));
vi.mock("@/server/http/rate-limit", () => ({
  checkSignInCodeSendRateLimit: vi.fn(async () => ({ success: true })),
  takeSignInCodeMailboxPause: vi.fn(async () => ({ success: true })),
  peekSignInCodeMailboxSendRateLimit: vi.fn(),
  checkSignInCodeMailboxSendRateLimit: vi.fn(),
}));
vi.mock("@/server/modules/email/send-account-deletion", () => ({
  sendAccountDeletionCodeEmail: vi.fn(),
}));

const request = () => requestDeletionCode({ userId: account.id, ip: null });

describe("the mailbox's hour of deletion letters", () => {
  let counted = 0;

  beforeEach(() => {
    vi.clearAllMocks();
    counted = 0;
    vi.mocked(peekSignInCodeMailboxSendRateLimit).mockImplementation(
      async () => ({ success: counted < MAILBOX_LIMIT })
    );
    vi.mocked(checkSignInCodeMailboxSendRateLimit).mockImplementation(() => {
      counted += 1;
      return Promise.resolve({ success: true });
    });
    vi.mocked(reserveDeletionCode).mockResolvedValue(true);
    vi.mocked(sendAccountDeletionCodeEmail).mockResolvedValue({
      success: true,
    });
  });

  it("refuses a full mailbox before it touches the earlier code", async () => {
    counted = MAILBOX_LIMIT;

    expect(await request()).toEqual({ status: "too_many_letters" });
    expect(reserveDeletionCode).not.toHaveBeenCalled();
    expect(dropUnsentDeletionCode).not.toHaveBeenCalled();
    expect(sendAccountDeletionCodeEmail).not.toHaveBeenCalled();
  });

  it("keeps the earlier code when the limiter cannot be asked", async () => {
    vi.mocked(peekSignInCodeMailboxSendRateLimit).mockResolvedValue({
      success: false,
      isUnavailable: true,
    });

    expect(await request()).toEqual({ status: "send_failed" });
    expect(reserveDeletionCode).not.toHaveBeenCalled();
  });

  it("does not count failed letters, so one is delivered after five", async () => {
    // Arrange
    vi.mocked(sendAccountDeletionCodeEmail).mockResolvedValue({
      success: false,
    });
    for (let index = 0; index < MAILBOX_LIMIT; index += 1) {
      expect(await request()).toEqual({ status: "send_failed" });
    }
    vi.mocked(sendAccountDeletionCodeEmail).mockResolvedValue({
      success: true,
    });

    // Act
    const result = await request();

    // Assert
    expect(result).toEqual({ status: "sent" });
    expect(counted).toBe(1);
  });
});
