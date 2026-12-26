import { ORPCError } from "@orpc/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceDictationError } from "@/components/composer/voice/voice-dictation-error";
import {
  decideVoiceRunOutcome,
  describeVoiceRunForLog,
  logVoiceRun,
  type VoiceRunLogSnapshot,
} from "@/components/composer/voice/voice-run-telemetry";
import { clientLog } from "@/lib/client-logger";

vi.mock("@/lib/client-logger", () => ({
  clientLog: { error: vi.fn(), info: vi.fn() },
}));

const NOW_MS = 10_000;

const makeRunSnapshot = (
  overrides: Partial<VoiceRunLogSnapshot> = {}
): VoiceRunLogSnapshot => ({
  hasOpened: true,
  hasSocketOpened: true,
  sessionId: "session-1",
  stopReason: "user",
  connectedAtMs: 7000,
  attempts: 1,
  startedAtMs: 6000,
  retriedAfter: null,
  didFinalizeTimeOut: false,
  model: "voice-model",
  fallback: null,
  session: null,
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
      hasSocketOpened: true,
      sessionId: "session-1",
      stopReason: "user",
      retriedAfter: undefined,
      streamedMs: 3000,
      totalMs: 4000,
      didFinalizeTimeOut: false,
      hadText: true,
      model: "voice-model",
      usedFallback: false,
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
      makeRunSnapshot({
        hasOpened: false,
        hasSocketOpened: false,
        connectedAtMs: 7000,
      }),
      { failure, outcome: "failed", hadText: false }
    );

    expect(log.failureKind).toBe("stream");
    expect(log.failureStage).toBe("connect");
    expect(log.errorName).toBe("TypeError");
    expect(log.streamedMs).toBe(0);
  });

  it("classifies an open socket with no part yet as mid_stream", () => {
    stubNow();
    const failure = new VoiceDictationError("stream", new Error("dropped"));

    const log = describeVoiceRunForLog(
      makeRunSnapshot({ hasOpened: false, hasSocketOpened: true }),
      { failure, outcome: "failed", hadText: false }
    );

    expect(log.failureStage).toBe("mid_stream");
    expect(log.hasSocketOpened).toBe(true);
  });

  it("carries the session id, stop reason and socket flag", () => {
    stubNow();

    const log = describeVoiceRunForLog(
      makeRunSnapshot({ hasSocketOpened: false, stopReason: "device" }),
      { failure: null, outcome: "cancelled", hadText: false }
    );

    expect(log.sessionId).toBe("session-1");
    expect(log.stopReason).toBe("device");
    expect(log.hasSocketOpened).toBe(false);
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

describe("decideVoiceRunOutcome", () => {
  const failure = new VoiceDictationError("stream", new Error("x"));

  it("lets a failure win over a cancel", () => {
    expect(
      decideVoiceRunOutcome({ failure, isCancelled: true, hadText: true })
    ).toBe("failed");
  });

  it("reports a cancel without a failure", () => {
    expect(
      decideVoiceRunOutcome({ failure: null, isCancelled: true, hadText: true })
    ).toBe("cancelled");
  });

  it("reports nothing heard when there is no text", () => {
    expect(
      decideVoiceRunOutcome({
        failure: null,
        isCancelled: false,
        hadText: false,
      })
    ).toBe("nothing_heard");
  });

  it("reports completed with text, also after a finalize timeout", () => {
    expect(
      decideVoiceRunOutcome({
        failure: null,
        isCancelled: false,
        hadText: true,
      })
    ).toBe("completed");
  });
});

describe("logVoiceRun", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("sends an error event for a failure", () => {
    logVoiceRun(makeRunSnapshot(), {
      failure: new VoiceDictationError("stream", new Error("x")),
      outcome: "failed",
      hadText: false,
    });

    expect(clientLog.error).toHaveBeenCalledWith(
      "Voice dictation failed",
      expect.objectContaining({ outcome: "failed" })
    );
    expect(clientLog.info).not.toHaveBeenCalled();
  });

  it("sends an info event otherwise", () => {
    logVoiceRun(makeRunSnapshot(), {
      failure: null,
      outcome: "completed",
      hadText: true,
    });

    expect(clientLog.info).toHaveBeenCalledWith(
      "Voice dictation ended",
      expect.objectContaining({ outcome: "completed" })
    );
    expect(clientLog.error).not.toHaveBeenCalled();
  });
});

describe("a refused start", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  const logSessionFailure = (code: string, reason: string) => {
    const failure = new VoiceDictationError(
      "session",
      new ORPCError(code, { data: { reason } })
    );
    const outcome = decideVoiceRunOutcome({
      failure,
      isCancelled: false,
      hadText: false,
    });
    logVoiceRun(makeRunSnapshot(), { failure, outcome, hadText: false });
  };

  it("is an info event for an unverified email", () => {
    logSessionFailure("FORBIDDEN", "email_not_verified");

    expect(clientLog.info).toHaveBeenCalledWith(
      "Voice dictation refused",
      expect.objectContaining({
        outcome: "refused",
        refusalReason: "email_not_verified",
      })
    );
    expect(clientLog.error).not.toHaveBeenCalled();
  });

  it.each([
    ["FORBIDDEN", "voice_unavailable"],
    ["TOO_MANY_REQUESTS", "daily_limit_reached"],
  ])("stays an error for %s %s", (code, reason) => {
    logSessionFailure(code, reason);

    expect(clientLog.error).toHaveBeenCalledWith(
      "Voice dictation failed",
      expect.objectContaining({ outcome: "failed" })
    );
    expect(clientLog.info).not.toHaveBeenCalled();
  });
});

describe("a dictation that used the fallback", () => {
  it("logs why, and how the fallback ended", () => {
    const log = describeVoiceRunForLog(
      makeRunSnapshot({
        fallback: { cause: "mid_stream", outcome: "completed" },
      }),
      { failure: null, outcome: "completed", hadText: true }
    );

    expect(log).toMatchObject({
      usedFallback: true,
      fallbackCause: "mid_stream",
      fallbackOutcome: "completed",
    });
  });
});

describe("the failure stage through our front", () => {
  const failure = new VoiceDictationError("stream", new Error("closed"));
  const session = {
    gatewayBaseUrl: "https://gipiti.ru/_ai-gateway/v4/ai",
  } as VoiceRunLogSnapshot["session"];

  it.each([
    [false, "connect"],
    [true, "mid_stream"],
  ])(
    "goes by the gateway's answer (%s), not by the open socket",
    (hasOpened, stage) => {
      const log = describeVoiceRunForLog(
        makeRunSnapshot({ session, hasOpened, hasSocketOpened: true }),
        { failure, outcome: "failed", hadText: false }
      );

      expect(log.failureStage).toBe(stage);
    }
  );
});
