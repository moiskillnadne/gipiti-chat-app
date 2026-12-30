import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  EMAIL_BONUS_OFFER_CAUSE,
  formatEmailBonusAmount,
} from "@/lib/billing/email-bonus-offer";
import type { TurnBalanceCheck } from "@/server/modules/billing/turn-balance";
import type { ChatTurnContext } from "../context";

const { saveMessagesMock, canGetEmailBonusMock } = vi.hoisted(() => ({
  saveMessagesMock: vi.fn(),
  canGetEmailBonusMock: vi.fn(),
}));

vi.mock("@/server/modules/billing/can-get-email-bonus", () => ({
  canGetEmailBonus: canGetEmailBonusMock,
}));

vi.mock("@/server/modules/chat/queries/save-messages", () => ({
  saveMessages: saveMessagesMock,
}));

import { enforceBalance } from "../enforce-balance";

const buildContext = (balanceCheck: TurnBalanceCheck): ChatTurnContext =>
  ({
    chatId: "chat-1",
    userId: "user-1",
    balanceCheck,
  }) as unknown as ChatTurnContext;

describe("enforceBalance", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("returns quota_exceeded and saves the notice below the turn minimum", async () => {
    // Arrange
    const ctx = buildContext({
      isSufficient: false,
      requiredMinor: 2000,
      availableMinor: 1999,
    });

    // Act
    const response = await enforceBalance(ctx);

    // Assert
    expect(response?.status).toBe(429);
    const body = (await response?.json()) as { code: string };
    expect(body.code).toBe("quota_exceeded:chat");
    expect(saveMessagesMock).toHaveBeenCalledTimes(1);
    const [{ messages }] = saveMessagesMock.mock.calls[0];
    expect(messages[0]).toMatchObject({ chatId: "chat-1", role: "assistant" });
  });

  it.each([
    [false, undefined, "[пополните баланс](/account)"],
    [true, EMAIL_BONUS_OFFER_CAUSE, "[Подтвердите почту](/account)"],
  ])(
    "with the email bonus offered: %s, picks the notice and the cause",
    async (isOffered, cause, textPart) => {
      // Arrange
      canGetEmailBonusMock.mockResolvedValue(isOffered);
      const ctx = buildContext({
        isSufficient: false,
        requiredMinor: 100,
        availableMinor: 0,
      });

      // Act
      const response = await enforceBalance(ctx);

      // Assert
      expect(canGetEmailBonusMock).toHaveBeenCalledWith("user-1");
      expect(response?.status).toBe(429);
      expect(await response?.json()).toEqual({
        code: "quota_exceeded:chat",
        message: "Insufficient balance. Please top up to continue.",
        ...(cause && { cause }),
      });
      const [{ messages }] = saveMessagesMock.mock.calls[0];
      expect(messages[0].parts[0].text).toContain(textPart);
      expect(messages[0].parts[0].text.includes(formatEmailBonusAmount())).toBe(
        isOffered
      );
    }
  );

  it("proceeds at or above the turn minimum", async () => {
    const ctx = buildContext({
      isSufficient: true,
      requiredMinor: 2000,
      availableMinor: 2000,
    });

    const response = await enforceBalance(ctx);

    expect(response).toBeNull();
    expect(saveMessagesMock).not.toHaveBeenCalled();
  });
});
