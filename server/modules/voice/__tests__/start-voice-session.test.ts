import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  checkVoiceSessionStartRateLimit,
  getRateLimitResetSeconds,
} from "@/server/http/rate-limit";
import { mintSttToken } from "@/server/integrations/gateway-stt/mint-token";
import { isUserEmailVerified } from "@/server/modules/billing/email-verification";
import { deleteVoiceSessionOfUser } from "@/server/modules/voice/queries/delete-voice-session";
import { getVoiceUsageOfDay } from "@/server/modules/voice/queries/get-voice-usage-of-day";
import { insertVoiceSession } from "@/server/modules/voice/queries/insert-voice-session";
import { startVoiceSession } from "@/server/modules/voice/start-voice-session";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({
  db: {
    transaction: vi.fn(async (callback: (transaction: object) => unknown) =>
      callback({})
    ),
  },
}));
vi.mock("@/server/http/rate-limit", () => ({
  checkVoiceSessionStartRateLimit: vi.fn(),
  getRateLimitResetSeconds: vi.fn(() => 42),
}));
vi.mock("@/server/integrations/gateway-stt/mint-token", () => ({
  mintSttToken: vi.fn(),
}));
vi.mock("@/server/modules/billing/email-verification", () => ({
  isUserEmailVerified: vi.fn(),
}));
vi.mock("@/server/modules/voice/queries/lock-voice-sessions-of-user", () => ({
  lockVoiceSessionsOfUser: vi.fn(),
}));
vi.mock("@/server/modules/voice/queries/get-voice-usage-of-day", () => ({
  getVoiceUsageOfDay: vi.fn(),
}));
vi.mock("@/server/modules/voice/queries/insert-voice-session", () => ({
  insertVoiceSession: vi.fn(),
}));
vi.mock("@/server/modules/voice/queries/delete-voice-session", () => ({
  deleteVoiceSessionOfUser: vi.fn(),
}));

const silence = (): void => {
  // intentionally empty
};

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SESSION_ID = "9a1d3c52-0b7e-4f55-8a54-6a2f8f1c7b10";
const NOW = new Date("2026-03-04T05:06:07.000Z");
const EXPIRES_AT = new Date("2026-03-04T05:07:07.000Z");

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(checkVoiceSessionStartRateLimit).mockResolvedValue({
    success: true,
  });
  vi.mocked(isUserEmailVerified).mockResolvedValue(true);
  vi.mocked(getVoiceUsageOfDay).mockResolvedValue({
    sessionCount: 0,
    secondsCounted: 0,
  });
  vi.mocked(insertVoiceSession).mockResolvedValue({
    id: SESSION_ID,
  } as Awaited<ReturnType<typeof insertVoiceSession>>);
  vi.mocked(mintSttToken).mockResolvedValue({
    status: "minted",
    token: "vcst_test",
    url: "wss://ai-gateway.example.test/v4/ai/transcription-model?ai-model-id=x",
    expiresAt: EXPIRES_AT,
  });
});

const start = ({ isBehindProxy = false }: { isBehindProxy?: boolean } = {}) =>
  startVoiceSession({
    userId: USER_ID,
    isVoiceInputEnabled: true,
    isBehindProxy,
    now: NOW,
  });

describe("startVoiceSession", () => {
  it("reserves 180 seconds and mints a token for a fresh day", async () => {
    // Act
    const result = await start();

    // Assert
    expect(result).toEqual({
      status: "started",
      sessionId: SESSION_ID,
      token: "vcst_test",
      model: "microsoft/mai-transcribe-2-streaming",
      sampleRateHz: 24_000,
      maxDurationSeconds: 180,
      remainingSecondsToday: 3420,
      expiresAt: EXPIRES_AT,
      gatewayBaseUrl: null,
    });
    expect(insertVoiceSession).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID, reservedSeconds: 180 }),
      expect.anything()
    );
  });

  it("reserves only what is left when under 180 seconds remain", async () => {
    // Arrange
    vi.mocked(getVoiceUsageOfDay).mockResolvedValue({
      sessionCount: 20,
      secondsCounted: 3500,
    });

    // Act
    const result = await start();

    // Assert
    expect(result).toMatchObject({
      status: "started",
      maxDurationSeconds: 100,
      remainingSecondsToday: 0,
    });
  });

  it("refuses with the day's reset when fewer than 10 seconds remain", async () => {
    // Arrange
    vi.mocked(getVoiceUsageOfDay).mockResolvedValue({
      sessionCount: 5,
      secondsCounted: 3591,
    });

    // Act
    const result = await start();

    // Assert
    expect(result).toEqual({
      status: "daily_limit_reached",
      resetAt: new Date("2026-03-05T00:00:00.000Z"),
      limitSeconds: 3600,
    });
    expect(insertVoiceSession).not.toHaveBeenCalled();
    expect(mintSttToken).not.toHaveBeenCalled();
  });

  it("starts with exactly 10 seconds remaining", async () => {
    // Arrange
    vi.mocked(getVoiceUsageOfDay).mockResolvedValue({
      sessionCount: 5,
      secondsCounted: 3590,
    });

    // Act
    const result = await start();

    // Assert
    expect(result).toMatchObject({ status: "started", maxDurationSeconds: 10 });
  });

  it("refuses the 41st session of the day however little was used", async () => {
    // Arrange
    vi.mocked(getVoiceUsageOfDay).mockResolvedValue({
      sessionCount: 40,
      secondsCounted: 40,
    });

    // Act
    const result = await start();

    // Assert
    expect(result).toMatchObject({ status: "daily_limit_reached" });
  });

  it("asks the day's usage between UTC midnights", async () => {
    // Act
    await start();

    // Assert
    expect(getVoiceUsageOfDay).toHaveBeenCalledWith(
      {
        userId: USER_ID,
        dayStart: new Date("2026-03-04T00:00:00.000Z"),
        dayEnd: new Date("2026-03-05T00:00:00.000Z"),
      },
      expect.anything()
    );
  });

  it("answers rate_limited before anything else", async () => {
    // Arrange
    vi.mocked(checkVoiceSessionStartRateLimit).mockResolvedValue({
      success: false,
      reset: 1,
    });

    // Act
    const result = await start();

    // Assert
    expect(result).toEqual({ status: "rate_limited", retryAfterSeconds: 42 });
    expect(getRateLimitResetSeconds).toHaveBeenCalledWith(1);
    expect(isUserEmailVerified).not.toHaveBeenCalled();
  });

  it("refuses when the flag is off, before reading the database", async () => {
    // Act
    const result = await startVoiceSession({
      userId: USER_ID,
      isVoiceInputEnabled: false,
      isBehindProxy: false,
      now: NOW,
    });

    // Assert
    expect(result).toEqual({ status: "voice_unavailable" });
    expect(isUserEmailVerified).not.toHaveBeenCalled();
  });

  it("refuses an unverified email without reserving", async () => {
    // Arrange
    vi.mocked(isUserEmailVerified).mockResolvedValue(false);

    // Act
    const result = await start();

    // Assert
    expect(result).toEqual({ status: "email_not_verified" });
    expect(insertVoiceSession).not.toHaveBeenCalled();
  });

  it("deletes the reservation and answers upstream_failed when minting fails", async () => {
    // Arrange
    vi.mocked(mintSttToken).mockResolvedValue({ status: "failed" });

    // Act
    const result = await start();

    // Assert
    expect(result).toEqual({ status: "upstream_failed" });
    expect(deleteVoiceSessionOfUser).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      userId: USER_ID,
    });
  });

  it("deletes the reservation and answers voice_unavailable when no key is configured", async () => {
    // Arrange
    vi.mocked(mintSttToken).mockResolvedValue({ status: "not_configured" });

    // Act
    const result = await start();

    // Assert
    expect(result).toEqual({ status: "voice_unavailable" });
    expect(deleteVoiceSessionOfUser).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      userId: USER_ID,
    });
  });

  it("still answers upstream_failed, logging without the token, when the cleanup fails", async () => {
    // Arrange
    vi.spyOn(console, "error").mockReturnValue(undefined);
    vi.mocked(mintSttToken).mockResolvedValue({ status: "failed" });
    vi.mocked(deleteVoiceSessionOfUser).mockRejectedValue(
      new Error("connection lost")
    );

    // Act
    const result = await start();

    // Assert
    expect(result).toEqual({ status: "upstream_failed" });
    expect(console.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ userId: USER_ID, sessionId: SESSION_ID })
    );
  });

  describe("gatewayBaseUrl", () => {
    it("is the front's URL behind the proxy with the variable set", async () => {
      // Arrange
      vi.stubEnv("VOICE_GATEWAY_FRONT_URL", "https://gipiti.test/_ai-gateway");

      // Act
      const result = await start({ isBehindProxy: true });

      // Assert
      expect(result).toMatchObject({
        status: "started",
        gatewayBaseUrl: "https://gipiti.test/_ai-gateway/v4/ai",
      });
    });

    it("is null behind the proxy without the variable", async () => {
      // Arrange
      vi.stubEnv("VOICE_GATEWAY_FRONT_URL", "");

      // Act
      const result = await start({ isBehindProxy: true });

      // Assert
      expect(result).toMatchObject({ status: "started", gatewayBaseUrl: null });
    });

    it("is null when the request did not come through the proxy", async () => {
      // Arrange
      vi.stubEnv("VOICE_GATEWAY_FRONT_URL", "https://gipiti.test/_ai-gateway");

      // Act
      const result = await start({ isBehindProxy: false });

      // Assert
      expect(result).toMatchObject({ status: "started", gatewayBaseUrl: null });
    });

    it("is null when the minted URL cannot be converted", async () => {
      // Arrange
      vi.stubEnv("VOICE_GATEWAY_FRONT_URL", "https://gipiti.test/_ai-gateway");
      vi.spyOn(console, "warn").mockImplementation(silence);
      vi.mocked(mintSttToken).mockResolvedValue({
        status: "minted",
        token: "vcst_test",
        url: "wss://ai-gateway.example.test/other",
        expiresAt: EXPIRES_AT,
      });

      // Act
      const result = await start({ isBehindProxy: true });

      // Assert
      expect(result).toMatchObject({ status: "started", gatewayBaseUrl: null });
    });
  });
});
