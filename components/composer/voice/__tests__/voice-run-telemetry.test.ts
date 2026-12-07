import { afterEach, describe, expect, it, vi } from "vitest";

import { VoiceDictationError } from "@/components/composer/voice/voice-dictation-error";
import {
  describeVoiceRunForLog,
  type VoiceRunLogSnapshot,
} from "@/components/composer/voice/voice-run-telemetry";

vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), info: vi.fn() },
}));

const NOW_MS = 10_000;

const makeRunSnapshot = (
  overrides: Partial<VoiceRunLogSnapshot> = {}
): VoiceRunLogSnapshot => ({
  hasOpened: true,
  connectedAtMs: 7000,
  attempts: 1,
  startedAtMs: 6000,
  retriedAfter: null,
  didFinalizeTimeOut: false,
  model: "voice-model",
  ...overrides,
});

const stubNow = () => vi.spyOn(performance, "now").mockReturnValue(NOW_MS);

describe("describeVoiceRunForLog", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("describes a completed dictation without a failure", () => {
    stubNow();

    const log = describeVoiceRunForLog(makeRunSnapshot(), {
      failure: null,
      outcome: "completed",
      hadText: true,
    });

    expect(log).toEqual({
      outcome: "completed",
      attempts: 1,
      retriedAfter: undefined,
      streamedMs: 3000,
      totalMs: 4000,
      didFinalizeTimeOut: false,
      hadText: true,
      model: "voice-model",
    });
  });

  it("describes a cancelled dictation", () => {
    stubNow();

    const log = describeVoiceRunForLog(makeRunSnapshot(), {
      failure: null,
      outcome: "cancelled",
      hadText: false,
    });

    expect(log.outcome).toBe("cancelled");
    expect(log.failureStage).toBeUndefined();
    expect(log.hadText).toBe(false);
  });

  it("classifies a stream that never opened as a connect failure", () => {
    stubNow();
    const failure = new VoiceDictationError("stream", new TypeError("net"));

    const log = describeVoiceRunForLog(
      makeRunSnapshot({ hasOpened: false, connectedAtMs: 7000 }),
      { failure, outcome: "failed", hadText: false }
    );

    expect(log.failureKind).toBe("stream");
    expect(log.failureStage).toBe("connect");
    expect(log.errorName).toBe("TypeError");
    expect(log.streamedMs).toBe(0);
  });

  it("classifies a drop after the gateway answered as mid_stream and keeps hadText", () => {
    stubNow();
    const failure = new VoiceDictationError("stream", new Error("dropped"));

    const log = describeVoiceRunForLog(makeRunSnapshot(), {
      failure,
      outcome: "failed",
      hadText: true,
    });

    expect(log.failureStage).toBe("mid_stream");
    expect(log.hadText).toBe(true);
    expect(log.streamedMs).toBe(3000);
  });

  it("classifies session and microphone failures by their step", () => {
    stubNow();
    const sessionFailure = new VoiceDictationError(
      "session",
      Object.assign(new Error("x"), { code: "rate_limited", statusCode: 429 })
    );
    const microphoneFailure = new VoiceDictationError(
      "microphone",
      new Error("denied")
    );

    const sessionLog = describeVoiceRunForLog(makeRunSnapshot(), {
      failure: sessionFailure,
      outcome: "failed",
      hadText: false,
    });
    const microphoneLog = describeVoiceRunForLog(makeRunSnapshot(), {
      failure: microphoneFailure,
      outcome: "failed",
      hadText: false,
    });

    expect(sessionLog.failureStage).toBe("start");
    expect(sessionLog.errorCode).toBe("rate_limited");
    expect(sessionLog.statusCode).toBe(429);
    expect(microphoneLog.failureStage).toBe("microphone");
  });

  it("records a retried first attempt", () => {
    stubNow();

    const log = describeVoiceRunForLog(
      makeRunSnapshot({ attempts: 2, retriedAfter: "connect" }),
      { failure: null, outcome: "completed", hadText: true }
    );

    expect(log.attempts).toBe(2);
    expect(log.retriedAfter).toBe("connect");
  });

  it("never carries the transcript or its length", () => {
    stubNow();
    const failure = new VoiceDictationError(
      "stream",
      new Error("secret words")
    );

    const log = describeVoiceRunForLog(makeRunSnapshot(), {
      failure,
      outcome: "failed",
      hadText: true,
    });

    const keys = Object.keys(log);
    expect(keys).not.toContain("text");
    expect(keys).not.toContain("transcript");
    expect(keys).not.toContain("textLength");
    expect(JSON.stringify(log)).not.toContain("secret words");
  });
});
