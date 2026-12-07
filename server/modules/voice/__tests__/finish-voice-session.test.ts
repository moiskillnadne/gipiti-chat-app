import { beforeEach, describe, expect, it, vi } from "vitest";

import { finishVoiceSession } from "@/server/modules/voice/finish-voice-session";
import { getVoiceSessionOfUser } from "@/server/modules/voice/queries/get-voice-session-of-user";
import { getVoiceUsageOfDay } from "@/server/modules/voice/queries/get-voice-usage-of-day";
import { markVoiceSessionFinished } from "@/server/modules/voice/queries/mark-voice-session-finished";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/voice/queries/get-voice-session-of-user", () => ({
  getVoiceSessionOfUser: vi.fn(),
}));
vi.mock("@/server/modules/voice/queries/get-voice-usage-of-day", () => ({
  getVoiceUsageOfDay: vi.fn(),
}));
vi.mock("@/server/modules/voice/queries/mark-voice-session-finished", () => ({
  markVoiceSessionFinished: vi.fn(),
}));

const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SESSION_ID = "9a1d3c52-0b7e-4f55-8a54-6a2f8f1c7b10";
const NOW = new Date("2026-03-04T05:06:07.000Z");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getVoiceSessionOfUser).mockResolvedValue({
    id: SESSION_ID,
  } as Awaited<ReturnType<typeof getVoiceSessionOfUser>>);
  vi.mocked(markVoiceSessionFinished).mockResolvedValue(true);
  vi.mocked(getVoiceUsageOfDay).mockResolvedValue({
    sessionCount: 1,
    secondsCounted: 600,
  });
});

describe("finishVoiceSession", () => {
  it("records the duration and answers what is left of the day", async () => {
    // Act
    const result = await finishVoiceSession({
      userId: USER_ID,
      sessionId: SESSION_ID,
      durationMs: 12_345,
      now: NOW,
    });

    // Assert
    expect(markVoiceSessionFinished).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      userId: USER_ID,
      durationMs: 12_345,
    });
    expect(result).toEqual({ status: "finished", remainingSecondsToday: 3000 });
  });

  it("answers the same when the session was already finished", async () => {
    // Arrange
    vi.mocked(markVoiceSessionFinished).mockResolvedValue(false);

    // Act
    const result = await finishVoiceSession({
      userId: USER_ID,
      sessionId: SESSION_ID,
      durationMs: 1000,
      now: NOW,
    });

    // Assert
    expect(result).toEqual({ status: "finished", remainingSecondsToday: 3000 });
  });

  it("answers not_found for a missing or foreign session and writes nothing", async () => {
    // Arrange
    vi.mocked(getVoiceSessionOfUser).mockResolvedValue(null);

    // Act
    const result = await finishVoiceSession({
      userId: USER_ID,
      sessionId: SESSION_ID,
      durationMs: 1000,
      now: NOW,
    });

    // Assert
    expect(result).toEqual({ status: "not_found" });
    expect(markVoiceSessionFinished).not.toHaveBeenCalled();
  });

  it("never reports a negative remainder", async () => {
    // Arrange
    vi.mocked(getVoiceUsageOfDay).mockResolvedValue({
      sessionCount: 40,
      secondsCounted: 4000,
    });

    // Act
    const result = await finishVoiceSession({
      userId: USER_ID,
      sessionId: SESSION_ID,
      durationMs: 0,
      now: NOW,
    });

    // Assert
    expect(result).toEqual({ status: "finished", remainingSecondsToday: 0 });
  });
});
