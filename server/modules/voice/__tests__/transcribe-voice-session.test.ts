import { beforeEach, describe, expect, it, vi } from "vitest";

import { checkVoiceTranscriptionRateLimit } from "@/server/http/rate-limit";
import { transcribeRecording } from "@/server/integrations/gateway-stt/transcribe";
import { countVoiceSessionSeconds } from "@/server/modules/voice/queries/count-voice-session-seconds";
import { getVoiceSessionOfUser } from "@/server/modules/voice/queries/get-voice-session-of-user";
import { transcribeVoiceSession } from "@/server/modules/voice/transcribe-voice-session";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/http/rate-limit", () => ({
  checkVoiceTranscriptionRateLimit: vi.fn(),
  getRateLimitResetSeconds: () => 42,
}));
vi.mock("@/server/integrations/gateway-stt/transcribe", () => ({
  transcribeRecording: vi.fn(),
}));
vi.mock("@/server/modules/voice/queries/get-voice-session-of-user", () => ({
  getVoiceSessionOfUser: vi.fn(),
}));
vi.mock("@/server/modules/voice/queries/count-voice-session-seconds", () => ({
  countVoiceSessionSeconds: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SESSION_ID = "9a1d3c52-0b7e-4f55-8a54-6a2f8f1c7b10";
const NOW = new Date("2026-03-04T05:06:07.000Z");
const RATE_HZ = 24_000;

const givenSession = (ageMs = 1000, reservedSeconds = 20): void => {
  vi.mocked(getVoiceSessionOfUser).mockResolvedValue({
    id: SESSION_ID,
    reservedSeconds,
    createdAt: new Date(NOW.getTime() - ageMs),
  } as Awaited<ReturnType<typeof getVoiceSessionOfUser>>);
};

const transcribe = (seconds: number) =>
  transcribeVoiceSession({
    userId: USER_ID,
    sessionId: SESSION_ID,
    audio: new Uint8Array(Math.round(seconds * RATE_HZ)).fill(0xff),
    now: NOW,
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(checkVoiceTranscriptionRateLimit).mockResolvedValue({
    success: true,
  });
  vi.mocked(transcribeRecording).mockResolvedValue({
    status: "transcribed",
    text: "привет",
  });
  givenSession();
});

describe("transcribeVoiceSession", () => {
  it("answers the text and records the recording's length", async () => {
    const result = await transcribe(2.5);

    expect(result).toEqual({
      status: "transcribed",
      text: "привет",
      seconds: 2.5,
    });
    expect(transcribeRecording).toHaveBeenCalledWith({
      modelId: "microsoft/mai-transcribe-2",
      wav: expect.any(Uint8Array),
    });
    expect(countVoiceSessionSeconds).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      userId: USER_ID,
      durationMs: 2500,
    });
  });

  it("may be repeated for the same session", async () => {
    await transcribe(2);

    const repeated = await transcribe(2);

    expect(repeated.status).toBe("transcribed");
    expect(transcribeRecording).toHaveBeenCalledTimes(2);
  });

  it("finds no session for another user's, a missing one and an old one", async () => {
    vi.mocked(getVoiceSessionOfUser).mockResolvedValueOnce(null);
    const missing = await transcribe(2);
    givenSession(10 * 60 * 1000 + 1);
    const old = await transcribe(2);

    expect([missing.status, old.status]).toEqual(["not_found", "not_found"]);
    expect(transcribeRecording).not.toHaveBeenCalled();
  });

  it.each([
    [0.29, "audio_too_short"],
    [25.01, "audio_too_long"],
  ])("refuses %s seconds as %s", async (seconds, status) => {
    const result = await transcribe(seconds);

    expect(result.status).toBe(status);
    expect(transcribeRecording).not.toHaveBeenCalled();
    expect(countVoiceSessionSeconds).not.toHaveBeenCalled();
  });

  it.each([0.3, 25])("takes %s seconds of a 20 s session", async (seconds) => {
    const result = await transcribe(seconds);

    expect(result.status).toBe("transcribed");
  });

  it("counts the recording before the model is called, whatever it answers", async () => {
    vi.mocked(transcribeRecording).mockResolvedValue({ status: "failed" });

    const result = await transcribe(2);

    expect(result.status).toBe("upstream_failed");
    expect(
      vi.mocked(countVoiceSessionSeconds).mock.invocationCallOrder[0]
    ).toBeLessThan(vi.mocked(transcribeRecording).mock.invocationCallOrder[0]);
  });

  it("refuses over its rate limit before reading the session", async () => {
    vi.mocked(checkVoiceTranscriptionRateLimit).mockResolvedValue({
      success: false,
    });

    const result = await transcribe(2);

    expect(result).toEqual({ status: "rate_limited", retryAfterSeconds: 42 });
    expect(getVoiceSessionOfUser).not.toHaveBeenCalled();
  });
});
