/**
 * A connection started by the mobile app, through the real route handlers
 * against a real database: start with an access token, the callback in a
 * browser without our session, completion with an access token. Google and
 * MPStats are replaced at `fetch`, the flags at their `run`, and the website's session at
 * `auth`, which needs a request scope.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { GET as callbackRoute } from "@/app/api/integrations/callback/route";
import { createHandler } from "@/server/api/_kit/create-handler";
import { v1Router } from "@/server/api/v1/router";
import { db } from "@/server/db/connection";
import {
  integrationConnection,
  integrationOAuthState,
  user,
} from "@/server/db/schema";
import { generateHashedPassword } from "@/server/db/utils";
import {
  INTEGRATION_FLAGS,
  isAppIntegrationReturnEnabled,
} from "@/server/flags";
import { buildAppReturnUrl } from "@/server/modules/integrations/app-return";
import {
  closeDatabaseConnection,
  resetMoneyTables,
} from "@/tests/integration/helpers";

const mocks = vi.hoisted(() => ({ auth: vi.fn() }));

vi.mock("@/server/modules/auth/next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/modules/auth/next-auth")>()),
  auth: mocks.auth,
}));

const ORIGIN = "http://localhost:3000";
const PASSWORD = "Str0ng!Passw0rd";
const APP_REDIRECT = "gipiti://integration";
/** The service's one-time code; long enough not to appear by chance. */
const SERVICE_CODE = "service-code-7f3a9c";
const MCP_URL = "https://gmailmcp.googleapis.com/mcp/v1";
const MPSTATS_URL = "https://mcp.mpstats.io/mcp";
const SCOPES =
  "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose openid";

const handlers = createHandler(v1Router, { prefix: "/api/v1" });

type FakeGoogle = {
  grantedScopes: string;
  isDown: boolean;
  tokenRequests: URLSearchParams[];
};

let google: FakeGoogle;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const answerMcp = (request: Request, body: string): Response => {
  if (request.method !== "POST") {
    return new Response(null, { status: 405 });
  }
  const message = JSON.parse(body);
  const reply = (result: unknown): Response =>
    json({ jsonrpc: "2.0", id: message.id, result });
  if (message.method === "initialize") {
    return reply({
      protocolVersion: message.params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "gmail", version: "1" },
    });
  }
  if (message.method === "tools/list") {
    return reply({
      tools: [{ name: "search_threads", inputSchema: { type: "object" } }],
    });
  }

  return message.id === undefined
    ? new Response(null, { status: 202 })
    : json({
        jsonrpc: "2.0",
        id: message.id,
        error: { code: -32_601, message: "Method not found" },
      });
};

const fakeFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const body = await request.text();
  if (request.url === MCP_URL || request.url === MPSTATS_URL) {
    return answerMcp(request, body);
  }
  if (request.url === "https://oauth2.googleapis.com/token") {
    google.tokenRequests.push(new URLSearchParams(body));
    return google.isDown
      ? json({ error: "temporarily_unavailable" }, 503)
      : json({
          access_token: "access-1",
          refresh_token: "refresh-1",
          expires_in: 3600,
          scope: google.grantedScopes,
        });
  }
  throw new Error(`Unexpected request to ${request.url}`);
};

type Account = { userId: string; token: string };

type Answer = {
  status: number;
  body: { data?: { reason?: string }; [key: string]: unknown };
};

const api = async (
  method: "GET" | "POST" | "DELETE",
  path: string,
  { token, body }: { token?: string; body?: unknown } = {}
): Promise<Answer> => {
  const response = await handlers[method](
    new Request(`${ORIGIN}/api/v1${path}`, {
      method,
      headers: {
        ...(token
          ? { authorization: `Bearer ${token}` }
          : { origin: ORIGIN, "sec-fetch-site": "same-origin" }),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  );
  const text = await response.text();

  return { status: response.status, body: text ? JSON.parse(text) : {} };
};

/** A paying account (a tester counts as one) signed in from the app. */
const signIn = async (): Promise<Account> => {
  const email = `app-${randomUUID()}@example.test`;
  const [{ id }] = await db
    .insert(user)
    .values({
      email,
      password: generateHashedPassword(PASSWORD),
      emailVerified: true,
      isTester: true,
    })
    .returning({ id: user.id });
  const login = await api("POST", "/auth/login", {
    body: { email, password: PASSWORD, client: { platform: "ios" } },
  });
  const { tokens } = login.body as unknown as {
    tokens: { accessToken: string };
  };

  return { userId: id, token: tokens.accessToken };
};

const AUTHORIZATION_PATH = "/me/integrations/gmail/authorization";

/** The `state` in the address of the consent screen. */
const stateOf = ({ body }: Answer): string =>
  new URL(body.authorizationUrl as string).searchParams.get("state") ?? "";

const startFromApp = async (token: string): Promise<string> =>
  stateOf(
    await api("POST", AUTHORIZATION_PATH, {
      token,
      body: { appRedirect: APP_REDIRECT },
    })
  );

const openCallback = (query: Record<string, string>): Promise<Response> =>
  callbackRoute(
    new NextRequest(
      `${ORIGIN}/api/integrations/callback?${new URLSearchParams(query)}`
    )
  );

const locationOf = (response: Response): string =>
  response.headers.get("location") ?? "";

/** What the browser hands the app after the consent screen. */
const consent = async (
  state: string,
  query: Record<string, string> = { code: SERVICE_CODE }
): Promise<string> => {
  const location = locationOf(await openCallback({ state, ...query }));
  const code = location.startsWith(`${APP_REDIRECT}?`)
    ? new URL(location).searchParams.get("code")
    : null;
  if (!code) {
    throw new Error("The callback did not return to the app with a code");
  }

  return code;
};

const complete = (token: string | undefined, code: string): Promise<Answer> =>
  api("POST", "/me/integration-authorizations/completion", {
    token,
    body: { code },
  });

/** Everything warned and logged as an error so far, as one text. */
const readLog = (): string =>
  inspect(
    [
      ...vi.mocked(console.warn).mock.calls,
      ...vi.mocked(console.error).mock.calls,
    ],
    { depth: 10, breakLength: Number.POSITIVE_INFINITY }
  );

/** What must never be logged: the state, its random part, the code, the seal. */
const secretsOf = (state: string, sealed: string): string[] => [
  state,
  state.split(".").at(-1) ?? state,
  SERVICE_CODE,
  sealed,
];

const readConnections = () => db.select().from(integrationConnection);
const readAttempts = () => db.select().from(integrationOAuthState);

const signInToWebsite = (userId: string): void => {
  mocks.auth.mockResolvedValue({ user: { id: userId } });
};

let account: Account;
/** The accounts that may connect a service from the app. */
let appAccounts: Set<string>;

/** Answers the app's flag as Vercel does with accounts listed in it. */
const spyOnAppFlag = () =>
  vi
    .spyOn(isAppIntegrationReturnEnabled, "run")
    .mockImplementation(({ identify }) => {
      const { user: named } = identify as { user: { id: string } };

      return Promise.resolve(appAccounts.has(named.id));
    });
let appFlag: ReturnType<typeof spyOnAppFlag>;

beforeEach(async () => {
  await resetMoneyTables();
  google = { grantedScopes: SCOPES, isDown: false, tokenRequests: [] };
  mocks.auth.mockReset().mockResolvedValue(null);
  vi.spyOn(globalThis, "fetch").mockImplementation(fakeFetch);
  vi.spyOn(console, "warn").mockReturnValue(undefined);
  vi.spyOn(console, "error").mockReturnValue(undefined);
  for (const [provider, integrationFlag] of Object.entries(INTEGRATION_FLAGS)) {
    vi.spyOn(integrationFlag, "run").mockResolvedValue(provider === "gmail");
  }
  vi.stubEnv("INTEGRATIONS_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("GOOGLE_MCP_CLIENT_ID", "client");
  vi.stubEnv("GOOGLE_MCP_CLIENT_SECRET", "secret");
  account = await signIn();
  appAccounts = new Set([account.userId]);
  appFlag = spyOnAppFlag();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(closeDatabaseConnection);

describe("a connection started by the app", () => {
  it("is made only by the completion with the access token", async () => {
    const state = await startFromApp(account.token);
    const response = await openCallback({ state, code: "code-1" });
    const returned = new URL(locationOf(response));
    const code = returned.searchParams.get("code") ?? "";

    expect(response.status).toBe(303);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(returned.href.startsWith(`${APP_REDIRECT}?code=`)).toBe(true);
    expect(state.startsWith("app.integration.")).toBe(true);
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(google.tokenRequests).toHaveLength(0);
    expect(await readConnections()).toEqual([]);
    expect(await readAttempts()).toHaveLength(1);

    const answer = await complete(account.token, code);

    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ provider: "gmail", status: "active" });
    expect(await readConnections()).toMatchObject([
      { userId: account.userId, provider: "gmail" },
    ]);
    expect(await readAttempts()).toEqual([]);
  });

  it("is not finished for another account and stays the owner's", async () => {
    const stranger = await signIn();
    appAccounts.add(stranger.userId);
    const code = await consent(await startFromApp(account.token));

    const refused = await complete(stranger.token, code);

    expect(refused.status).toBe(400);
    expect(refused.body.data).toEqual({ reason: "invalid_return" });
    expect(google.tokenRequests).toHaveLength(0);
    expect(await readConnections()).toEqual([]);
    expect((await complete(account.token, code)).status).toBe(200);
    expect(await readConnections()).toMatchObject([{ userId: account.userId }]);
  });

  it("waits while the account has lost its access", async () => {
    const code = await consent(await startFromApp(account.token));
    vi.mocked(INTEGRATION_FLAGS.gmail.run).mockResolvedValue(false);

    const refused = await complete(account.token, code);

    expect(refused.status).toBe(403);
    expect(refused.body.data).toEqual({ reason: "integrations_unavailable" });
    expect(await readAttempts()).toHaveLength(1);
    expect(await readConnections()).toEqual([]);
    vi.mocked(INTEGRATION_FLAGS.gmail.run).mockResolvedValue(true);
    expect((await complete(account.token, code)).status).toBe(200);
  });

  it("is finished once", async () => {
    const state = await startFromApp(account.token);
    const code = await consent(state);
    await complete(account.token, code);
    const connected = await readConnections();

    const repeated = await complete(account.token, code);

    expect(repeated.status).toBe(400);
    expect(repeated.body.data).toEqual({ reason: "invalid_return" });
    expect(google.tokenRequests).toHaveLength(1);
    expect(await readConnections()).toEqual(connected);
    const log = readLog();
    expect(log).toContain("unknown_state");
    for (const secret of secretsOf(state, code)) {
      expect(log).not.toContain(secret);
    }
  });

  it("takes a repeated opening of the callback, and connects once", async () => {
    const state = await startFromApp(account.token);
    const first = await consent(state);
    const second = await consent(state);

    expect((await complete(account.token, second)).status).toBe(200);
    expect((await complete(account.token, first)).body.data).toEqual({
      reason: "invalid_return",
    });
  });

  it("only goes back to the app when the website's user opens it", async () => {
    const state = await startFromApp(account.token);
    signInToWebsite(account.userId);

    await consent(state);

    expect(mocks.auth).not.toHaveBeenCalled();
    expect(google.tokenRequests).toHaveLength(0);
    expect(await readConnections()).toEqual([]);
    expect(await readAttempts()).toHaveLength(1);
  });

  it.each([
    [
      "declined",
      "service_error",
      { code: SERVICE_CODE, error: "access_denied" },
      SCOPES,
    ],
    ["missing_permissions", "missing_scopes", { code: SERVICE_CODE }, "openid"],
  ])("answers %s", async (reason, cause, query, grantedScopes) => {
    google.grantedScopes = grantedScopes;
    const state = await startFromApp(account.token);
    const code = await consent(state, query);

    const answer = await complete(account.token, code);

    expect(answer.status).toBe(400);
    expect(answer.body.data).toEqual({ reason });
    expect(await readConnections()).toEqual([]);
    const log = readLog();
    expect(log).toContain(cause);
    for (const secret of secretsOf(state, code)) {
      expect(log).not.toContain(secret);
    }
  });

  it("answers 502 when the service does not answer", async () => {
    google.isDown = true;
    const code = await consent(await startFromApp(account.token));

    const answer = await complete(account.token, code);

    expect(answer.status).toBe(502);
    expect(await readConnections()).toEqual([]);
  });

  it("answers expired after the 10 minutes", async () => {
    const code = await consent(await startFromApp(account.token));
    await db
      .update(integrationOAuthState)
      .set({ expiresAt: new Date(Date.now() - 1) })
      .where(eq(integrationOAuthState.userId, account.userId));
    const stranger = await signIn();
    appAccounts.add(stranger.userId);

    expect((await complete(stranger.token, code)).body.data).toEqual({
      reason: "invalid_return",
    });
    const answer = await complete(account.token, code);

    expect(answer.status).toBe(400);
    expect(answer.body.data).toEqual({ reason: "expired" });
    expect(google.tokenRequests).toHaveLength(0);
  });

  it("refuses a made up and a damaged code", async () => {
    const state = await startFromApp(account.token);
    const code = await consent(state);
    const damaged = `${code.slice(0, 40)}${code[40] === "A" ? "B" : "A"}${code.slice(41)}`;

    for (const forged of ["made-up", damaged]) {
      const answer = await complete(account.token, forged);

      expect(answer.body.data).toEqual({ reason: "invalid_return" });
    }
    expect(await readAttempts()).toHaveLength(1);
    expect(await readConnections()).toEqual([]);
    const log = readLog();
    expect(log).toContain("unreadable_return");
    for (const secret of [...secretsOf(state, code), damaged, "made-up"]) {
      expect(log).not.toContain(secret);
    }
  });
});

describe("a website's attempt", () => {
  it("is not finished by the app, and the website still can", async () => {
    signInToWebsite(account.userId);
    // No body, as the website sends it.
    const started = await api("POST", AUTHORIZATION_PATH);
    const state = stateOf(started);
    expect(state).not.toContain(".");

    // Our callback never seals a website's state, so the value is made here.
    const sealed = new URL(
      buildAppReturnUrl(APP_REDIRECT, {
        state,
        code: SERVICE_CODE,
        error: null,
        issuer: null,
      })
    ).searchParams.get("code");

    const refused = await complete(account.token, sealed ?? "");

    expect(refused.body.data).toEqual({ reason: "invalid_return" });
    expect(google.tokenRequests).toHaveLength(0);
    expect(await readAttempts()).toHaveLength(1);
    const log = readLog();
    expect(log).toContain("wrong_kind");
    for (const secret of secretsOf(state, sealed ?? "")) {
      expect(log).not.toContain(secret);
    }
    const finished = await openCallback({ state, code: "code-1" });
    expect(locationOf(finished)).toBe(
      `${ORIGIN}/account/integrations?connected=gmail`
    );
  });
});

describe("who may use the app's address", () => {
  it.each([
    "gipiti://integration/",
    "gipiti://integration-evil",
    "GIPITI://integration",
    "https://gipiti.ru/integration",
  ])("answers 400 to %s", async (appRedirect) => {
    const answer = await api("POST", AUTHORIZATION_PATH, {
      token: account.token,
      body: { appRedirect },
    });

    expect(answer.status).toBe(400);
    expect(answer.body.data).toEqual({ reason: "invalid_app_redirect" });
    expect(await readAttempts()).toEqual([]);
  });

  it("answers 401 bearer_required to a browser session", async () => {
    signInToWebsite(account.userId);
    const code = await consent(await startFromApp(account.token));

    const started = await api("POST", AUTHORIZATION_PATH, {
      body: { appRedirect: APP_REDIRECT },
    });
    const completed = await complete(undefined, code);

    for (const answer of [started, completed]) {
      expect(answer.status).toBe(401);
      expect(answer.body.data).toEqual({ reason: "bearer_required" });
    }
    expect(await readAttempts()).toHaveLength(1);
    expect(await readConnections()).toEqual([]);
  });
});

const UNAVAILABLE = { reason: "app_return_unavailable" };

const startRaw = (token: string): Promise<Answer> =>
  api("POST", AUTHORIZATION_PATH, {
    token,
    body: { appRedirect: APP_REDIRECT },
  });

describe("the flag of connecting from the app", () => {
  it("is off where the flag cannot run, and nothing is stored or asked", async () => {
    appFlag.mockRestore();
    vi.mocked(globalThis.fetch).mockClear();

    const started = await startRaw(account.token);
    const completed = await complete(account.token, "any");

    for (const answer of [started, completed]) {
      expect(answer.status).toBe(403);
      expect(answer.body.data).toEqual(UNAVAILABLE);
    }
    expect(await readAttempts()).toEqual([]);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("lets only a listed account connect", async () => {
    const other = await signIn();
    const code = await consent(await startFromApp(account.token));

    const started = await startRaw(other.token);
    const completed = await complete(other.token, code);

    for (const answer of [started, completed]) {
      expect(answer.status).toBe(403);
      expect(answer.body.data).toEqual(UNAVAILABLE);
    }
    expect(await readAttempts()).toHaveLength(1);
    expect((await complete(account.token, code)).status).toBe(200);
  });

  it("keeps the attempt while it is off again", async () => {
    const code = await consent(await startFromApp(account.token));
    appAccounts.clear();

    const refused = await complete(account.token, code);

    expect(refused.status).toBe(403);
    expect(refused.body.data).toEqual(UNAVAILABLE);
    expect(google.tokenRequests).toHaveLength(0);
    expect(await readAttempts()).toHaveLength(1);
    appAccounts.add(account.userId);
    expect((await complete(account.token, code)).status).toBe(200);
  });

  it("is off when it cannot be read", async () => {
    appFlag.mockRejectedValue(new Error("no flags"));

    const started = await startRaw(account.token);
    const completed = await complete(account.token, "any");

    for (const answer of [started, completed]) {
      expect(answer.status).toBe(403);
      expect(answer.body.data).toEqual(UNAVAILABLE);
    }
    expect(await readAttempts()).toEqual([]);
  });

  it("is never asked on the website", async () => {
    appAccounts.clear();
    vi.mocked(INTEGRATION_FLAGS.mpstats.run).mockResolvedValue(true);
    signInToWebsite(account.userId);

    const listed = await api("GET", "/me/integrations");
    const state = stateOf(await api("POST", AUTHORIZATION_PATH));
    const returned = await openCallback({ state, code: SERVICE_CODE });
    const byToken = await api("POST", "/me/integrations/mpstats/token", {
      body: { token: "access-1" },
    });
    const disconnected = await api("DELETE", "/me/integrations/gmail");

    expect(listed.status).toBe(200);
    expect(locationOf(returned)).toBe(
      `${ORIGIN}/account/integrations?connected=gmail`
    );
    expect(byToken.status).toBe(200);
    expect(disconnected.status).toBe(204);
    expect(appFlag).not.toHaveBeenCalled();
  });
});
