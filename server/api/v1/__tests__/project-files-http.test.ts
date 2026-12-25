import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { scheduleProjectFileText } from "@/server/http/schedule-project-file-text";
import { getCookieSessionUserId } from "@/server/modules/auth/cookie-session";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { attachUploadToProject } from "@/server/modules/projects/attach-upload-to-project";
import { deleteProjectFileForUser } from "@/server/modules/projects/delete-project-file-for-user";
import { listProjectFiles } from "@/server/modules/projects/list-project-files";

// The handler, the router, the middlewares, the schemas and the mappers are
// real. The project file services and what reaches outside the process are
// replaced, as in `projects-http.test.ts`.
vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/email/send-api-key-created", () => ({
  sendApiKeyCreatedEmail: vi.fn(),
}));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn(),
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
vi.mock("@/server/http/schedule-project-file-text", () => ({
  scheduleProjectFileText: vi.fn(),
}));
vi.mock("@/server/modules/projects/attach-upload-to-project", () => ({
  attachUploadToProject: vi.fn(),
}));
vi.mock("@/server/modules/projects/delete-project-file-for-user", () => ({
  deleteProjectFileForUser: vi.fn(),
}));
vi.mock("@/server/modules/projects/list-project-files", () => ({
  listProjectFiles: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const SESSION_ID = "9d1b3f0c-1b7e-4a52-8c0a-6e5d4c3b2a1d";
const PROJECT_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const ACCESS_TOKEN = "header.payload.signature";

const BEARER = { authorization: `Bearer ${ACCESS_TOKEN}` };

const CREATED_AT = new Date("2026-03-04T05:06:07.123Z");

const UPLOAD_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5c";
const FILE_ID = "7b2f1a75-3c8d-4e4f-8b9c-1d2e3f4a5b6c";
const FILE_ROW = {
  id: FILE_ID,
  projectId: PROJECT_ID,
  userId: USER_ID,
  uploadId: UPLOAD_ID,
  name: "notes.pdf",
  size: 900,
  mimeType: "application/pdf",
  blobUrl: "https://teststore.public.blob.vercel-storage.com/x.pdf",
  pathname: "u/x/y/notes.pdf",
  createdAt: CREATED_AT,
};
const LISTED_ROW = { ...FILE_ROW, textStatus: null, charCount: null };
const FILE_DTO = {
  id: FILE_ID,
  name: "notes.pdf",
  sizeBytes: 900,
  mediaType: "application/pdf",
  url: "https://teststore.public.blob.vercel-storage.com/x.pdf",
  createdAt: "2026-03-04T05:06:07.123Z",
  textStatus: "pending",
  charCount: 0,
};
const FILES_PATH = `/projects/${PROJECT_ID}/files`;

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
  vi.mocked(listProjectFiles).mockResolvedValue({
    status: "ok",
    files: [LISTED_ROW],
  });
  vi.mocked(attachUploadToProject).mockResolvedValue({
    status: "attached",
    file: FILE_ROW,
  });
  vi.mocked(deleteProjectFileForUser).mockResolvedValue({ status: "deleted" });
});

describe("GET /projects/{projectId}/files", () => {
  it("lists the files without the owner, the project or the pathname", async () => {
    // Act
    const response = await call("GET", FILES_PATH, { headers: BEARER });

    // Assert
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [FILE_DTO] });
    expect(listProjectFiles).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      projectId: PROJECT_ID,
    });
  });

  it("answers an empty list for a project with no files", async () => {
    // Arrange
    vi.mocked(listProjectFiles).mockResolvedValue({ status: "ok", files: [] });

    // Act
    const response = await call("GET", FILES_PATH, { headers: BEARER });

    // Assert
    expect(await response.json()).toEqual({ items: [] });
  });

  it("answers 404 for a missing project or another user's", async () => {
    // Arrange
    vi.mocked(listProjectFiles).mockResolvedValue({
      status: "project_not_found",
    });

    // Act
    const response = await call("GET", FILES_PATH, { headers: BEARER });

    // Assert
    expect(response.status).toBe(404);
  });

  it("answers 400 for a project id that is not a UUID", async () => {
    // Act
    const response = await call("GET", "/projects/nope/files", {
      headers: BEARER,
    });

    // Assert
    expect(response.status).toBe(400);
  });

  it("answers 401 to an anonymous caller", async () => {
    // Act
    const response = await call("GET", FILES_PATH);

    // Assert
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject(NOT_AUTHENTICATED);
  });
});

describe("POST /projects/{projectId}/files", () => {
  const attach = (
    body: unknown = { uploadId: UPLOAD_ID },
    headers: Record<string, string> = BEARER
  ) => call("POST", FILES_PATH, { headers, body });

  it("answers 201 with the file", async () => {
    // Act
    const response = await attach();

    // Assert
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(FILE_DTO);
    expect(attachUploadToProject).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      projectId: PROJECT_ID,
      uploadId: UPLOAD_ID,
    });
  });

  it("answers 404 for a missing project or another user's", async () => {
    // Arrange
    vi.mocked(attachUploadToProject).mockResolvedValue({
      status: "project_not_found",
    });

    // Act
    const response = await attach();

    // Assert
    expect(response.status).toBe(404);
  });

  it("reads the text of the attached file after the response", async () => {
    // Act
    await attach();

    // Assert
    expect(scheduleProjectFileText).toHaveBeenCalledExactlyOnceWith(FILE_ROW);
  });

  it("answers 409 with the limit for a file too many", async () => {
    // Arrange
    vi.mocked(attachUploadToProject).mockResolvedValue({
      status: "file_limit_reached",
      limit: 50,
    });

    // Act
    const response = await attach();

    // Assert
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "CONFLICT",
      data: { reason: "project_file_limit_reached", limit: 50 },
    });
  });

  it("answers 409 upload_not_found for an upload that cannot be used", async () => {
    // Arrange
    vi.mocked(attachUploadToProject).mockResolvedValue({
      status: "upload_unavailable",
    });

    // Act
    const response = await attach();

    // Assert
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      defined: true,
      code: "CONFLICT",
      data: { reason: "upload_not_found" },
    });
  });

  it.each([
    ["empty_file", 400, "BAD_REQUEST"],
    ["file_too_large", 413, "PAYLOAD_TOO_LARGE"],
    ["unsupported_type", 415, "UNSUPPORTED_MEDIA_TYPE"],
  ] as const)(
    "repeats the refusal of a rejected upload (%s)",
    async (reason, status, code) => {
      // Arrange
      vi.mocked(attachUploadToProject).mockResolvedValue({
        status: "upload_rejected",
        reason,
        maxSizeBytes: 26_214_400,
      });

      // Act
      const response = await attach();

      // Assert
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({
        code,
        data: { reason },
      });
    }
  );

  it("answers 400 when the upload id is missing or not a UUID", async () => {
    // Act
    const missing = await attach({});
    const malformed = await attach({ uploadId: "nope" });

    // Assert
    expect(missing.status).toBe(400);
    expect(malformed.status).toBe(400);
    expect(attachUploadToProject).not.toHaveBeenCalled();
  });

  it("answers 401 to an anonymous caller", async () => {
    // Act
    const response = await attach({ uploadId: UPLOAD_ID }, {});

    // Assert
    expect(response.status).toBe(401);
    expect(attachUploadToProject).not.toHaveBeenCalled();
  });

  it("answers 403 to a browser session without a same-origin proof", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    const response = await attach({ uploadId: UPLOAD_ID }, {});

    // Assert
    expect(response.status).toBe(403);
  });
});

describe("DELETE /projects/{projectId}/files/{fileId}", () => {
  const remove = (headers: Record<string, string> = BEARER) =>
    call("DELETE", `${FILES_PATH}/${FILE_ID}`, { headers });

  it("answers 204 with no body", async () => {
    // Act
    const response = await remove();

    // Assert
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(deleteProjectFileForUser).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      projectId: PROJECT_ID,
      fileId: FILE_ID,
    });
  });

  it("answers 404 for a file that is not in the caller's project", async () => {
    // Arrange
    vi.mocked(deleteProjectFileForUser).mockResolvedValue({
      status: "file_not_found",
    });

    // Act
    const response = await remove();

    // Assert
    expect(response.status).toBe(404);
  });

  it("answers 401 to an anonymous caller", async () => {
    // Act
    const response = await remove({});

    // Assert
    expect(response.status).toBe(401);
    expect(deleteProjectFileForUser).not.toHaveBeenCalled();
  });

  it("answers 403 to a browser session without a same-origin proof", async () => {
    // Arrange
    vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

    // Act
    const response = await remove({});

    // Assert
    expect(response.status).toBe(403);
  });
});
