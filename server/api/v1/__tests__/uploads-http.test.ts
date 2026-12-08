import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { getCookieSessionUserId } from "@/server/modules/auth/cookie-session";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { completeUpload } from "@/server/modules/uploads/complete-upload";
import { initiateUpload } from "@/server/modules/uploads/initiate-upload";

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
  isTopupEnabled: { run: vi.fn() },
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
vi.mock("@/server/modules/uploads/complete-upload", () => ({
  completeUpload: vi.fn(),
}));
vi.mock("@/server/modules/uploads/initiate-upload", () => ({
  initiateUpload: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SESSION_ID = "9d1b3f0c-1b7e-4a52-8c0a-6e5d4c3b2a1d";
const ACCESS_TOKEN = "header.payload.signature";

const BEARER = { authorization: `Bearer ${ACCESS_TOKEN}` };
const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };

const UPLOAD_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const EXPIRES_AT = new Date("2026-03-04T05:21:07.000Z");
const REQUEST = {
  method: "PUT" as const,
  url: `https://blob.example.test/u/${USER_ID}/${UPLOAD_ID}/file.pdf`,
  headers: {
    authorization: "Bearer vercel_blob_client_x",
    "x-api-version": "7",
    "x-content-type": "application/pdf",
  },
};
const START_BODY = {
  purpose: "chat_attachment",
  filename: "Отчёт.pdf",
  sizeBytes: 1000,
  mediaType: "application/pdf",
};
const READY = {
  id: UPLOAD_ID,
  url: "https://teststore.public.blob.vercel-storage.com/x.pdf",
  name: "Отчёт.pdf",
  mediaType: "application/pdf",
  sizeBytes: 1000,
  isTruncated: false,
};

const handlers = createHandler(v1Router, { prefix: PREFIX });

type CallInit = { headers?: Record<string, string>; body?: unknown };

const call = (
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  { headers = {}, body }: CallInit = {}
): Promise<Response> =>
  handlers[method](
    new Request(`${ORIGIN}${PREFIX}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  );

const NOT_AUTHENTICATED = {
  code: "UNAUTHORIZED",
  data: { reason: "not_authenticated" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCookieSessionUserId).mockResolvedValue(null);
  vi.mocked(resolveBearerSession).mockImplementation(async (token) =>
    token === ACCESS_TOKEN ? { userId: USER_ID, sessionId: SESSION_ID } : null
  );
  vi.mocked(initiateUpload).mockResolvedValue({
    status: "started",
    uploadId: UPLOAD_ID,
    mediaType: "application/pdf",
    maxSizeBytes: 10_485_760,
    expiresAt: EXPIRES_AT,
    request: REQUEST,
  });
  vi.mocked(completeUpload).mockResolvedValue({
    status: "ready",
    upload: READY,
  });
});

describe("POST /uploads", () => {
  it("answers 201 with the request the client has to make", async () => {
    // Act
    const response = await call("POST", "/uploads", {
      headers: BEARER,
      body: START_BODY,
    });

    // Assert
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      id: UPLOAD_ID,
      status: "pending",
      mediaType: "application/pdf",
      maxSizeBytes: 10_485_760,
      expiresAt: "2026-03-04T05:21:07.000Z",
      upload: REQUEST,
    });
    expect(initiateUpload).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      ...START_BODY,
      isBehindUploadFront: false,
    });
  });

  it("tells the service the request came through our proxy", async () => {
    // Act
    await call("POST", "/uploads", {
      headers: { ...BEARER, "x-forwarded-for": "193.233.231.180" },
      body: START_BODY,
    });

    // Assert
    expect(initiateUpload).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      ...START_BODY,
      isBehindUploadFront: true,
    });
  });

  it("does not take a visitor's own address for the proxy", async () => {
    // Act
    await call("POST", "/uploads", {
      headers: { ...BEARER, "x-forwarded-for": "203.0.113.7" },
      body: START_BODY,
    });

    // Assert
    expect(initiateUpload).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      ...START_BODY,
      isBehindUploadFront: false,
    });
  });

  it("does not need a media type", async () => {
    // Arrange
    const { mediaType: _omitted, ...body } = START_BODY;

    // Act
    const response = await call("POST", "/uploads", { headers: BEARER, body });

    // Assert
    expect(response.status).toBe(201);
  });

  it("answers 400 empty_file for an empty file", async () => {
    // Arrange
    vi.mocked(initiateUpload).mockResolvedValue({ status: "empty_file" });

    // Act
    const response = await call("POST", "/uploads", {
      headers: BEARER,
      body: { ...START_BODY, sizeBytes: 0 },
    });

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "BAD_REQUEST",
      data: { reason: "empty_file" },
    });
  });

  it("answers 429 when the user has too many uploads waiting for their bytes", async () => {
    // Arrange
    vi.mocked(initiateUpload).mockResolvedValue({ status: "too_many_pending" });

    // Act
    const response = await call("POST", "/uploads", {
      headers: BEARER,
      body: START_BODY,
    });

    // Assert
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "TOO_MANY_REQUESTS",
      data: { reason: "too_many_pending" },
    });
  });

  it("answers 413 file_too_large with the cap", async () => {
    // Arrange
    vi.mocked(initiateUpload).mockResolvedValue({
      status: "file_too_large",
      maxSizeBytes: 10_485_760,
    });

    // Act
    const response = await call("POST", "/uploads", {
      headers: BEARER,
      body: START_BODY,
    });

    // Assert
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "PAYLOAD_TOO_LARGE",
      status: 413,
      data: { reason: "file_too_large", maxSizeBytes: 10_485_760 },
    });
  });

  it("answers 415 unsupported_type", async () => {
    // Arrange
    vi.mocked(initiateUpload).mockResolvedValue({ status: "unsupported_type" });

    // Act
    const response = await call("POST", "/uploads", {
      headers: BEARER,
      body: START_BODY,
    });

    // Assert
    expect(response.status).toBe(415);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "UNSUPPORTED_MEDIA_TYPE",
      data: { reason: "unsupported_type" },
    });
  });

  it("answers 429 when the user started too many uploads", async () => {
    // Arrange
    vi.mocked(initiateUpload).mockResolvedValue({
      status: "rate_limited",
      retryAfterSeconds: 30,
    });

    // Act
    const response = await call("POST", "/uploads", {
      headers: BEARER,
      body: START_BODY,
    });

    // Assert
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "TOO_MANY_REQUESTS",
      data: { reason: "rate_limited" },
    });
  });

  it.each([
    ["an unknown purpose", { ...START_BODY, purpose: "avatar" }],
    ["a negative size", { ...START_BODY, sizeBytes: -1 }],
    ["a fractional size", { ...START_BODY, sizeBytes: 1.5 }],
    ["no file name", { ...START_BODY, filename: "" }],
    [
      "a file name of 256 characters",
      { ...START_BODY, filename: "a".repeat(256) },
    ],
    ["a NUL in the file name", { ...START_BODY, filename: "a\u0000b.pdf" }],
  ])("answers 400 for %s", async (_scenario, body) => {
    // Act
    const response = await call("POST", "/uploads", { headers: BEARER, body });

    // Assert
    expect(response.status).toBe(400);
    expect(initiateUpload).not.toHaveBeenCalled();
  });

  it("answers 401 to an anonymous caller", async () => {
    // Act
    const response = await call("POST", "/uploads", { body: START_BODY });

    // Assert
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject(NOT_AUTHENTICATED);
    expect(initiateUpload).not.toHaveBeenCalled();
  });

  it("answers 403 to a browser session without a same-origin proof", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    const response = await call("POST", "/uploads", { body: START_BODY });

    // Assert
    expect(response.status).toBe(403);
    expect(initiateUpload).not.toHaveBeenCalled();
  });

  it("serves a browser session that shows a same-origin proof", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    const response = await call("POST", "/uploads", {
      headers: SAME_ORIGIN,
      body: START_BODY,
    });

    // Assert
    expect(response.status).toBe(201);
  });
});

describe("POST /uploads/{uploadId}/complete", () => {
  const complete = (headers: Record<string, string> = BEARER) =>
    call("POST", `/uploads/${UPLOAD_ID}/complete`, { headers });

  it("answers 200 with the stored file", async () => {
    // Act
    const response = await complete();

    // Assert
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...READY, status: "ready" });
    expect(completeUpload).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      uploadId: UPLOAD_ID,
    });
  });

  it("answers 404 for an unknown upload or another user's", async () => {
    // Arrange
    vi.mocked(completeUpload).mockResolvedValue({ status: "not_found" });

    // Act
    const response = await complete();

    // Assert
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "NOT_FOUND" });
  });

  it("answers 409 upload_not_found while the bytes are not there", async () => {
    // Arrange
    vi.mocked(completeUpload).mockResolvedValue({ status: "bytes_not_there" });

    // Act
    const response = await complete();

    // Assert
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "CONFLICT",
      data: { reason: "upload_not_found" },
    });
  });

  it("answers 413 for a stored file over the cap", async () => {
    // Arrange
    vi.mocked(completeUpload).mockResolvedValue({
      status: "rejected",
      reason: "file_too_large",
      maxSizeBytes: 10_485_760,
    });

    // Act
    const response = await complete();

    // Assert
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({
      data: { reason: "file_too_large", maxSizeBytes: 10_485_760 },
    });
  });

  it("answers 415 for a stored file of another type", async () => {
    // Arrange
    vi.mocked(completeUpload).mockResolvedValue({
      status: "rejected",
      reason: "unsupported_type",
      maxSizeBytes: 10_485_760,
    });

    // Act
    const response = await complete();

    // Assert
    expect(response.status).toBe(415);
    expect(await response.json()).toMatchObject({
      data: { reason: "unsupported_type" },
    });
  });

  it("answers 400 empty_file for a stored file with no bytes", async () => {
    // Arrange
    vi.mocked(completeUpload).mockResolvedValue({
      status: "rejected",
      reason: "empty_file",
      maxSizeBytes: 10_485_760,
    });

    // Act
    const response = await complete();

    // Assert
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      defined: true,
      data: { reason: "empty_file" },
    });
  });

  it("answers 502 when the file store failed", async () => {
    // Arrange
    vi.mocked(completeUpload).mockResolvedValue({
      status: "store_unavailable",
    });

    // Act
    const response = await complete();

    // Assert
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "UPSTREAM_ERROR",
      status: 502,
    });
  });

  it("answers 400 for an upload id that is not a UUID", async () => {
    // Act
    const response = await call("POST", "/uploads/nope/complete", {
      headers: BEARER,
    });

    // Assert
    expect(response.status).toBe(400);
    expect(completeUpload).not.toHaveBeenCalled();
  });

  it("answers 401 to an anonymous caller", async () => {
    // Act
    const response = await complete({});

    // Assert
    expect(response.status).toBe(401);
    expect(completeUpload).not.toHaveBeenCalled();
  });

  it("answers 403 to a browser session without a same-origin proof", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    const response = await complete({});

    // Assert
    expect(response.status).toBe(403);
  });
});
