import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { transcribeVoiceRecording } from "@/client/shared/api/voice-session";
import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { getCookieSessionUserId } from "@/server/modules/auth/cookie-session";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { startVoiceSession } from "@/server/modules/voice/start-voice-session";
import { transcribeVoiceSession } from "@/server/modules/voice/transcribe-voice-session";

// The handler, the router, the middlewares, the schemas and the mappers are
// real. The upload services and what reaches outside the process are
// replaced, as in `projects-http.test.ts`.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/email/send-api-key-created", () => ({
  sendApiKeyCreatedEmail: vi.fn(),
}));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn(),
  isVoiceInputEnabled: { run: vi.fn(async () => true) },
}));
vi.mock("@/server/modules/auth/cookie-session", () => ({
  getCookieSessionUserId: vi.fn(),
}));
vi.mock("@/server/modules/auth/sessions", () => ({
  resolveBearerSession: vi.fn(),
}));
vi.mock("@/server/modules/auth/authenticate-credentials", () => ({
  authenticateCredentials: vi.fn(),
}));
vi.mock("@/server/modules/auth/change-password", () => ({
  changePassword: vi.fn(),
}));
vi.mock("@/server/modules/auth/register-user", () => ({
  registerUser: vi.fn(),
}));
vi.mock("@/server/modules/auth/request-password-reset", () => ({
  requestPasswordReset: vi.fn(),
}));
vi.mock("@/server/modules/auth/reset-password", () => ({
  resetPassword: vi.fn(),
}));
vi.mock("@/server/modules/auth/send-verification-code", () => ({
  sendVerificationCode: vi.fn(),
}));
vi.mock("@/server/modules/auth/verify-email-code", () => ({
  verifyEmailCode: vi.fn(),
}));
vi.mock("@/server/modules/billing/currencies", () => ({
  getMinorUnits: vi.fn(),
}));
vi.mock("@/server/modules/billing/subscriptions", () => ({
  listActiveSubscriptionsWithPrices: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({ getBalance: vi.fn() }));
vi.mock("@/server/modules/users/queries/get-by-id", () => ({
  getUserById: vi.fn(),
}));
vi.mock(
  "@/server/modules/subscription/queries/get-active-user-subscription",
  () => ({
    getActiveUserSubscription: vi.fn(),
  })
);
vi.mock("@/server/modules/voice/start-voice-session", () => ({
  startVoiceSession: vi.fn(),
}));
vi.mock("@/server/modules/voice/finish-voice-session", () => ({
  finishVoiceSession: vi.fn(),
}));
vi.mock("@/server/modules/voice/transcribe-voice-session", () => ({
  transcribeVoiceSession: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SESSION_ID = "9d1b3f0c-1b7e-4a52-8c0a-6e5d4c3b2a1d";
const VOICE_SESSION_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const ACCESS_TOKEN = "header.payload.signature";
const BEARER = { authorization: `Bearer ${ACCESS_TOKEN}` };
const FRONT_BASE_URL = "https://gipiti.test/_ai-gateway/v4/ai";
const EXPIRES_AT = new Date("2026-03-04T05:07:07.000Z");

const startedResult = (gatewayBaseUrl: string | null) =>
  ({
    status: "started",
    sessionId: VOICE_SESSION_ID,
    token: "vcst_test",
    model: "model",
    sampleRateHz: 24_000,
    maxDurationSeconds: 180,
    remainingSecondsToday: 3420,
    expiresAt: EXPIRES_AT,
    gatewayBaseUrl,
  }) as const;

const handlers = createHandler(v1Router, { prefix: PREFIX });

const start = (headers: Record<string, string> = {}): Promise<Response> =>
  handlers.POST(
    new Request(`${ORIGIN}${PREFIX}/voice-sessions`, {
      method: "POST",
      headers: { ...BEARER, ...headers },
    })
  );

const silence = (): void => {
  // intentionally empty
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(silence);
  vi.mocked(getCookieSessionUserId).mockResolvedValue(null);
  vi.mocked(resolveBearerSession).mockImplementation(async (token) =>
    token === ACCESS_TOKEN ? { userId: USER_ID, sessionId: SESSION_ID } : null
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /voice-sessions", () => {
  it("omits gatewayBaseUrl and logs via direct when there is none", async () => {
    // Arrange
    vi.mocked(startVoiceSession).mockResolvedValue(startedResult(null));

    // Act
    const response = await start();

    // Assert
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).not.toHaveProperty("gatewayBaseUrl");
    expect(body.id).toBe(VOICE_SESSION_ID);
    expect(startVoiceSession).toHaveBeenCalledWith(
      expect.objectContaining({ isBehindProxy: false })
    );
    expect(console.log).toHaveBeenCalledWith(
      "[voice] start",
      expect.objectContaining({ via: "direct" })
    );
  });

  it("answers with gatewayBaseUrl and logs via front when there is one", async () => {
    // Arrange
    vi.mocked(startVoiceSession).mockResolvedValue(
      startedResult(FRONT_BASE_URL)
    );

    // Act
    const response = await start({ "x-forwarded-for": "193.233.231.180" });

    // Assert
    expect(response.status).toBe(201);
    expect((await response.json()).gatewayBaseUrl).toBe(FRONT_BASE_URL);
    expect(startVoiceSession).toHaveBeenCalledWith(
      expect.objectContaining({ isBehindProxy: true })
    );
    expect(console.log).toHaveBeenCalledWith(
      "[voice] start",
      expect.objectContaining({ via: "front" })
    );
  });
});

const transcribe = (body: Uint8Array): Promise<Response> =>
  handlers.POST(
    new Request(
      `${ORIGIN}${PREFIX}/voice-sessions/${VOICE_SESSION_ID}/transcription`,
      {
        method: "POST",
        headers: { ...BEARER, "content-type": "application/octet-stream" },
        body,
      }
    )
  );

describe("POST /voice-sessions/{sessionId}/transcription", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(silence);
  });

  it("hands the raw bytes to the service and answers the text", async () => {
    vi.mocked(transcribeVoiceSession).mockResolvedValue({
      status: "transcribed",
      text: "привет",
      seconds: 1,
    });

    const response = await transcribe(new Uint8Array([0, 127, 255]));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "привет" });
    expect(transcribeVoiceSession).toHaveBeenCalledWith({
      userId: USER_ID,
      sessionId: VOICE_SESSION_ID,
      audio: new Uint8Array([0, 127, 255]),
    });
    expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain(
      "привет"
    );
  });

  it("answers 413 with a reason for a body over the cap", async () => {
    const response = await transcribe(new Uint8Array(4_400_001));

    expect(response.status).toBe(413);
    expect((await response.json()).data).toEqual({
      reason: "audio_too_large",
      maxSizeBytes: 4_400_000,
    });
    expect(transcribeVoiceSession).not.toHaveBeenCalled();
  });

  it.each([
    ["audio_too_long", 400],
    ["not_found", 404],
    ["upstream_failed", 502],
  ] as const)("answers %s with %i", async (status, httpStatus) => {
    vi.mocked(transcribeVoiceSession).mockResolvedValue({
      status,
      seconds: 1,
    } as Awaited<ReturnType<typeof transcribeVoiceSession>>);

    const response = await transcribe(new Uint8Array(3));

    expect(response.status).toBe(httpStatus);
  });
});

describe("the web client's transcription call", () => {
  it("sends the recording's bytes as the server reads them", async () => {
    vi.spyOn(console, "warn").mockImplementation(silence);
    vi.mocked(transcribeVoiceSession).mockResolvedValue({
      status: "transcribed",
      text: "привет",
      seconds: 1,
    });
    vi.stubGlobal("location", { origin: ORIGIN });
    vi.stubGlobal("fetch", (request: Request) => {
      const headers = new Headers(request.headers);
      headers.set("authorization", BEARER.authorization);

      return handlers.POST(new Request(request, { headers }));
    });
    const audio = new Uint8Array([0, 1, 127, 255]);

    const answer = await transcribeVoiceRecording(
      VOICE_SESSION_ID,
      audio,
      new AbortController().signal
    );

    vi.unstubAllGlobals();
    expect(answer).toEqual({ text: "привет" });
    expect(transcribeVoiceSession).toHaveBeenCalledWith(
      expect.objectContaining({ audio })
    );
  });
});
