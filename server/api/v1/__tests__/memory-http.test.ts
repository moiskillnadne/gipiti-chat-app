import { beforeEach, describe, expect, it, vi } from "vitest";

import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { readChatSearchFlag } from "@/server/http/read-chat-search-flag";
import { getCookieSessionUserId } from "@/server/modules/auth/cookie-session";
import { resolveBearerSession } from "@/server/modules/auth/sessions";
import { addFact } from "@/server/modules/memory/add-fact";
import {
  isChatSearchEnabledForUser,
  setChatSearchEnabled,
} from "@/server/modules/memory/chat-search-setting";
import { clearMemory } from "@/server/modules/memory/clear-memory";
import { deleteFact } from "@/server/modules/memory/delete-fact";
import { getMemory } from "@/server/modules/memory/get-memory";
import { listMemories } from "@/server/modules/memory/list-memories";
import { setMemoryEnabledForUser } from "@/server/modules/memory/set-memory-enabled-for-user";
import { updateFact } from "@/server/modules/memory/update-fact";

// The handler, the router, the middlewares, the schemas and the mappers are
// real. The memory services and what reaches outside the process are replaced.

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/flags", () => ({ isSignupEnabled: vi.fn() }));
vi.mock("@/server/modules/email/send-api-key-created", () => ({
  sendApiKeyCreatedEmail: vi.fn(),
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
vi.mock("@/server/http/read-chat-search-flag", () => ({
  readChatSearchFlag: vi.fn(),
}));
vi.mock("@/server/modules/memory/chat-search-setting", () => ({
  isChatSearchEnabledForUser: vi.fn(),
  setChatSearchEnabled: vi.fn(),
}));
vi.mock("@/server/modules/memory/add-fact", () => ({ addFact: vi.fn() }));
vi.mock("@/server/modules/memory/clear-memory", () => ({
  clearMemory: vi.fn(),
}));
vi.mock("@/server/modules/memory/delete-fact", () => ({
  deleteFact: vi.fn(),
}));
vi.mock("@/server/modules/memory/get-memory", () => ({ getMemory: vi.fn() }));
vi.mock("@/server/modules/memory/list-memories", () => ({
  listMemories: vi.fn(),
}));
vi.mock("@/server/modules/memory/set-memory-enabled-for-user", () => ({
  setMemoryEnabledForUser: vi.fn(),
}));
vi.mock("@/server/modules/memory/update-fact", () => ({
  updateFact: vi.fn(),
}));

const ORIGIN = "https://gipiti.test";
const PREFIX = "/api/v1";
const USER_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";
const PROJECT_ID = "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b";
const FACT_ID = "0d9f2a1c-8b7e-4c5d-a1b2-c3d4e5f60718";
const CHAT_ID = "1e2d3c4b-5a69-4788-9675-a4b3c2d1e0f9";
const ACCESS_TOKEN = "header.payload.signature";
const BEARER = { authorization: `Bearer ${ACCESS_TOKEN}` };

const FACT = {
  id: FACT_ID,
  text: "The draft is due on 20 January",
  kind: "goal" as const,
  origin: "chat" as const,
  sourceChat: { id: CHAT_ID, title: "Thesis" },
  createdAt: new Date("2026-03-04T05:06:07.123Z"),
  updatedAt: new Date("2026-03-05T06:07:08.456Z"),
};

const FACT_DTO = {
  ...FACT,
  createdAt: "2026-03-04T05:06:07.123Z",
  updatedAt: "2026-03-05T06:07:08.456Z",
};

const MEMORY = { isEnabled: true, items: [FACT], limit: 40 };

const handlers = createHandler(v1Router, { prefix: PREFIX });

type Method = "GET" | "POST" | "PATCH" | "DELETE";

const call = (
  method: Method,
  path: string,
  {
    headers = BEARER,
    body,
  }: { headers?: Record<string, string>; body?: unknown } = {}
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

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCookieSessionUserId).mockResolvedValue(null);
  vi.mocked(resolveBearerSession).mockImplementation(async (token) =>
    token === ACCESS_TOKEN ? { userId: USER_ID, sessionId: "session" } : null
  );
  vi.mocked(listMemories).mockResolvedValue({
    account: { isEnabled: true, factCount: 2 },
    projects: [{ projectId: PROJECT_ID, isEnabled: false, factCount: 0 }],
  });
  vi.mocked(getMemory).mockResolvedValue({ status: "ok", memory: MEMORY });
  vi.mocked(setMemoryEnabledForUser).mockResolvedValue({
    status: "ok",
    memory: { ...MEMORY, isEnabled: false },
  });
  vi.mocked(addFact).mockResolvedValue({ status: "ok", fact: FACT });
  vi.mocked(updateFact).mockResolvedValue({ status: "ok", fact: FACT });
  vi.mocked(deleteFact).mockResolvedValue({ status: "deleted" });
  vi.mocked(clearMemory).mockResolvedValue({ status: "cleared" });
});

type Endpoint = [name: string, method: Method, path: string, body?: unknown];

const ENDPOINTS: Endpoint[] = [
  ["list", "GET", "/memories"],
  ["get", "GET", "/memory"],
  ["switch", "PATCH", "/memory", { isEnabled: false }],
  ["add", "POST", "/memory/facts", { text: "Likes short answers" }],
  ["change", "PATCH", `/memory/facts/${FACT_ID}`, { text: "New" }],
  ["delete", "DELETE", `/memory/facts/${FACT_ID}`],
  ["clear", "DELETE", "/memory/facts?confirm=true"],
];

describe("every memory endpoint", () => {
  it.each(ENDPOINTS)(
    "%s answers 401 to an anonymous caller",
    async (_name, method, path, body) => {
      const response = await call(method, path, { headers: {}, body });

      expect(response.status).toBe(401);
    }
  );

  it.each(ENDPOINTS.filter(([, method]) => method !== "GET"))(
    "%s refuses a cookie caller from another site",
    async (_name, method, path, body) => {
      vi.mocked(getCookieSessionUserId).mockResolvedValue(USER_ID);

      const response = await call(method, path, { headers: {}, body });

      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        data: { reason: "cross_site_request" },
      });
    }
  );
});

describe("GET /memories", () => {
  it("answers the caller's memories", async () => {
    const response = await call("GET", "/memories");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      account: { isEnabled: true, factCount: 2 },
      projects: [{ projectId: PROJECT_ID, isEnabled: false, factCount: 0 }],
    });
    expect(listMemories).toHaveBeenCalledExactlyOnceWith(USER_ID);
  });
});

describe("GET and PATCH /memory", () => {
  it("reads the account memory without projectId", async () => {
    const response = await call("GET", "/memory");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      isEnabled: true,
      items: [FACT_DTO],
      limit: 40,
    });
    expect(getMemory).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      projectId: null,
    });
  });

  it("reads a project memory and answers 404 for a foreign project", async () => {
    vi.mocked(getMemory).mockResolvedValue({ status: "project_not_found" });

    const response = await call("GET", `/memory?projectId=${PROJECT_ID}`);

    expect(response.status).toBe(404);
    expect(getMemory).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      projectId: PROJECT_ID,
    });
  });

  it("refuses a malformed projectId", async () => {
    const response = await call("GET", "/memory?projectId=nope");

    expect(response.status).toBe(400);
  });

  it("switches a project memory named in the query", async () => {
    const response = await call("PATCH", `/memory?projectId=${PROJECT_ID}`, {
      body: { isEnabled: false },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ isEnabled: false });
    expect(setMemoryEnabledForUser).toHaveBeenCalledExactlyOnceWith(
      { userId: USER_ID, projectId: PROJECT_ID },
      false
    );
  });

  it("switches the account memory without a query", async () => {
    await call("PATCH", "/memory", { body: { isEnabled: true } });

    expect(setMemoryEnabledForUser).toHaveBeenCalledExactlyOnceWith(
      { userId: USER_ID, projectId: null },
      true
    );
  });

  it("answers 404 for a switch of a foreign project", async () => {
    vi.mocked(setMemoryEnabledForUser).mockResolvedValue({
      status: "project_not_found",
    });

    const response = await call("PATCH", `/memory?projectId=${PROJECT_ID}`, {
      body: { isEnabled: false },
    });

    expect(response.status).toBe(404);
  });
});

describe("POST /memory/facts", () => {
  it("answers 201 with the fact", async () => {
    const response = await call("POST", "/memory/facts", {
      body: { text: "Likes short answers", projectId: PROJECT_ID },
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(FACT_DTO);
    expect(addFact).toHaveBeenCalledExactlyOnceWith(
      { userId: USER_ID, projectId: PROJECT_ID },
      "Likes short answers"
    );
  });

  it.each([
    [{ status: "project_not_found" as const }, 404, undefined],
    [{ status: "invalid_text" as const }, 400, { reason: "invalid_text" }],
    [{ status: "fact_exists" as const }, 409, { reason: "fact_exists" }],
    [
      { status: "memory_full" as const, limit: 40 },
      409,
      { reason: "memory_full", limit: 40 },
    ],
  ])("maps %o to %i", async (result, status, data) => {
    vi.mocked(addFact).mockResolvedValue(result);

    const response = await call("POST", "/memory/facts", {
      body: { text: "Likes short answers" },
    });

    expect(response.status).toBe(status);
    expect((await response.json()).data).toEqual(data);
  });

  it("answers 400 for a field it does not know", async () => {
    const response = await call("POST", "/memory/facts", {
      body: { text: "Likes short answers", projectID: PROJECT_ID },
    });

    expect(response.status).toBe(400);
    expect(addFact).not.toHaveBeenCalled();
  });

  it("answers 400 for a project named in the query", async () => {
    const response = await call(
      "POST",
      `/memory/facts?projectId=${PROJECT_ID}`,
      { body: { text: "Likes short answers" } }
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      data: { reason: "unexpected_query" },
    });
    expect(addFact).not.toHaveBeenCalled();
  });
});

describe("a project id in upper case", () => {
  const UPPER = PROJECT_ID.toUpperCase();

  it("is the same project on every endpoint", async () => {
    await call("GET", `/memory?projectId=${UPPER}`);
    await call("PATCH", `/memory?projectId=${UPPER}`, {
      body: { isEnabled: false },
    });
    await call("POST", "/memory/facts", {
      body: { text: "Text", projectId: UPPER },
    });
    await call("PATCH", `/memory/facts/${FACT_ID}`, {
      body: { projectId: UPPER },
    });
    await call("DELETE", `/memory/facts?projectId=${UPPER}&confirm=true`);

    const scope = { userId: USER_ID, projectId: PROJECT_ID };
    expect(getMemory).toHaveBeenCalledWith(scope);
    expect(setMemoryEnabledForUser).toHaveBeenCalledWith(scope, false);
    expect(addFact).toHaveBeenCalledWith(scope, "Text");
    expect(updateFact).toHaveBeenCalledWith({
      userId: USER_ID,
      factId: FACT_ID,
      projectId: PROJECT_ID,
    });
    expect(clearMemory).toHaveBeenCalledWith(scope);
  });
});

describe("PATCH /memory/facts/{factId}", () => {
  it("passes a move to the account memory as null", async () => {
    const response = await call("PATCH", `/memory/facts/${FACT_ID}`, {
      body: { projectId: null },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(FACT_DTO);
    expect(updateFact).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      factId: FACT_ID,
      projectId: null,
    });
  });

  it("refuses a body with no field", async () => {
    const response = await call("PATCH", `/memory/facts/${FACT_ID}`, {
      body: {},
    });

    expect(response.status).toBe(400);
    expect(updateFact).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: "fact_not_found" as const }, 404, { reason: "fact_not_found" }],
    [
      { status: "project_not_found" as const },
      404,
      { reason: "project_not_found" },
    ],
    [{ status: "invalid_text" as const }, 400, { reason: "invalid_text" }],
    [{ status: "fact_exists" as const }, 409, { reason: "fact_exists" }],
    [
      { status: "memory_full" as const, limit: 40 },
      409,
      { reason: "memory_full", limit: 40 },
    ],
  ])("maps %o to %i", async (result, status, data) => {
    vi.mocked(updateFact).mockResolvedValue(result);

    const response = await call("PATCH", `/memory/facts/${FACT_ID}`, {
      body: { text: "New" },
    });

    expect(response.status).toBe(status);
    expect((await response.json()).data).toEqual(data);
  });
});

describe("DELETE /memory/facts", () => {
  it("deletes one fact", async () => {
    const response = await call("DELETE", `/memory/facts/${FACT_ID}`);

    expect(response.status).toBe(204);
    expect(deleteFact).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      factId: FACT_ID,
    });
  });

  it("answers 404 for an unknown, foreign or already deleted fact", async () => {
    vi.mocked(deleteFact).mockResolvedValue({ status: "fact_not_found" });

    const response = await call("DELETE", `/memory/facts/${FACT_ID}`);

    expect(response.status).toBe(404);
  });

  it("clears the memory named in the query", async () => {
    const response = await call(
      "DELETE",
      `/memory/facts?projectId=${PROJECT_ID}&confirm=true`
    );

    expect(response.status).toBe(204);
    expect(clearMemory).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      projectId: PROJECT_ID,
    });
  });

  it("answers 404 for clearing a foreign project", async () => {
    vi.mocked(clearMemory).mockResolvedValue({ status: "project_not_found" });

    const response = await call(
      "DELETE",
      `/memory/facts?projectId=${PROJECT_ID}&confirm=true`
    );

    expect(response.status).toBe(404);
  });

  it.each(["", "?confirm=false", `?projectId=${PROJECT_ID}`])(
    "answers 400 without confirm (%s)",
    async (query) => {
      const response = await call("DELETE", `/memory/facts${query}`);

      expect(response.status).toBe(400);
      expect(clearMemory).not.toHaveBeenCalled();
    }
  );
});

describe("the account's search of past chats on /memory", () => {
  beforeEach(() => {
    vi.mocked(readChatSearchFlag).mockResolvedValue(true);
    vi.mocked(isChatSearchEnabledForUser).mockResolvedValue(false);
  });

  it.each(["/memory", `/memory?projectId=${PROJECT_ID}`])(
    "reports the account's setting on GET %s",
    async (path) => {
      const response = await call("GET", path);

      expect(await response.json()).toMatchObject({
        isChatSearchEnabled: false,
      });
      expect(isChatSearchEnabledForUser).toHaveBeenCalledWith(USER_ID);
    }
  );

  it("writes the setting alone, leaving remembering as it is", async () => {
    const response = await call("PATCH", "/memory", {
      body: { isChatSearchEnabled: false },
    });

    expect(response.status).toBe(200);
    expect(setChatSearchEnabled).toHaveBeenCalledExactlyOnceWith(
      USER_ID,
      false
    );
    expect(setMemoryEnabledForUser).not.toHaveBeenCalled();
  });

  it.each([
    ["with a projectId", `/memory?projectId=${PROJECT_ID}`, true],
    ["with the flag off", "/memory", false],
  ])("refuses the setting %s and writes nothing", async (_name, path, isOn) => {
    vi.mocked(readChatSearchFlag).mockResolvedValue(isOn);

    const response = await call("PATCH", path, {
      body: { isEnabled: false, isChatSearchEnabled: false },
    });

    expect(response.status).toBe(400);
    expect(setChatSearchEnabled).not.toHaveBeenCalled();
    expect(setMemoryEnabledForUser).not.toHaveBeenCalled();
  });

  it("refuses a body with neither setting", async () => {
    const response = await call("PATCH", "/memory", { body: {} });

    expect(response.status).toBe(400);
  });
});
