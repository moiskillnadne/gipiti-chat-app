/**
 * Sign-in from the mobile app against a real database: the start and callback
 * routes, the exchange and `GET /me`; who may spend which ticket.
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { GET as callback } from "@/app/api/sign-in/[provider]/callback/route";
import { GET as start } from "@/app/api/sign-in/[provider]/start/route";
import { GET as apiGet } from "@/app/api/v1/[[...rest]]/route";
import { db } from "@/server/db/connection";
import { signInAttempt, user } from "@/server/db/schema";
import { BROWSER_COOKIE_NAME } from "@/server/modules/auth/external/browser-cookie";
import { createSecret } from "@/server/modules/auth/external/secrets";
import {
  redeemAppTicket,
  redeemTicket,
} from "@/server/modules/auth/external/tickets";
import { hashToken } from "@/server/modules/auth/reset-token";
import { verifyEmailCode } from "@/server/modules/auth/verify-email-code";
import { grantDeferredWelcomeBonus } from "@/server/modules/billing/balance";
import {
  closeDatabaseConnection,
  settleWithinDeadline,
} from "@/tests/integration/helpers";
import {
  answerOf,
  codeOf,
  cookieOf,
  DEADLINE_MS,
  exchange,
  flagCookie,
  get,
  grantsOf,
  knownAccount,
  locationOf,
  ORIGIN,
  REFUSED,
  service,
  setUpYandex,
  startPath,
  stubOutside,
  walk,
  yandex,
} from "./app-sign-in-scenarios";
import { readAccount, uniqueEmail } from "./sign-in-scenarios";

vi.mock("server-only", () => ({}));
// There is no request scope here: the flags read these two.
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === "vercel-flag-overrides" && flagCookie.value
          ? { name, value: flagCookie.value }
          : null,
      getAll: () => [],
    }),
}));

vi.setConfig({ testTimeout: DEADLINE_MS + 10_000 });

beforeAll(setUpYandex);
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeDatabaseConnection();
});

describe("a sign-in from the app", () => {
  it("creates an account of the app, and pays nothing before the address is proven", async () => {
    const email = uniqueEmail();

    const trip = await walk(email);

    const location = locationOf(trip.returned);
    expect(trip.returned.status).toBe(303);
    expect(location.protocol).toBe("gipiti:");
    expect(trip.returned.headers.get("referrer-policy")).toBe("no-referrer");
    expect(trip.returned.headers.getSetCookie().join()).not.toContain(
      "session-token"
    );
    const [account] = await readAccount(email);
    expect(account).toMatchObject({
      signupPlatform: "ios",
      emailVerified: false,
    });
    expect(await grantsOf(account.id)).toEqual([]);

    const response = await exchange(codeOf(trip.returned), trip.verifier);
    const body = await response.json();
    expect(response.status).toBe(200);
    const me = await apiGet(
      new Request(`${ORIGIN}/api/v1/me`, {
        headers: { authorization: `Bearer ${body.tokens.accessToken}` },
      })
    );
    expect(me.status).toBe(200);

    // Proven later, by the ordinary verification: one grant in total.
    await db
      .update(user)
      .set({
        emailVerificationCode: hashToken("123456"),
        emailVerificationCodeExpiry: new Date(Date.now() + 60_000),
      })
      .where(eq(user.id, account.id));
    expect(await verifyEmailCode({ email, code: "123456" })).toMatchObject({
      isWelcomeGrantCredited: true,
    });
    expect(await grantDeferredWelcomeBonus(account.id)).toBeNull();
    expect(await grantsOf(account.id)).toEqual(["email_bonus", "welcome"]);
  });

  it("signs a known account in", async () => {
    const known = await knownAccount();

    const trip = await walk(known.email, known.id);

    expect((await exchange(codeOf(trip.returned), trip.verifier)).status).toBe(
      200
    );
  });

  it("spends the code on a wrong verifier", async () => {
    const trip = await walk(uniqueEmail());
    const code = codeOf(trip.returned);

    expect(await answerOf(await exchange(code, createSecret()))).toEqual(
      REFUSED
    );
    expect(await answerOf(await exchange(code, trip.verifier))).toEqual(
      REFUSED
    );
  });

  it("gives one session to two exchanges at once", async () => {
    const trip = await walk(uniqueEmail());
    const code = codeOf(trip.returned);

    const answers = await settleWithinDeadline(
      Promise.all([
        exchange(code, trip.verifier),
        exchange(code, trip.verifier),
      ]),
      DEADLINE_MS
    );

    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 401]);
    expect(await answerOf(await exchange(code, trip.verifier))).toEqual(
      REFUSED
    );
  });

  it.each([
    ["an expired code", { ticketExpiresAt: new Date(Date.now() - 1000) }],
    ["an expired attempt", { expiresAt: new Date(Date.now() - 1000) }],
  ])("refuses %s", async (_case, change) => {
    const trip = await walk(uniqueEmail());
    const code = codeOf(trip.returned);
    await db
      .update(signInAttempt)
      .set(change)
      .where(eq(signInAttempt.ticketHash, hashToken(code)));

    expect(await answerOf(await exchange(code, trip.verifier))).toEqual(
      REFUSED
    );
  });

  it("refuses a code made before the token version changed", async () => {
    const email = uniqueEmail();
    const trip = await walk(email);
    await db.update(user).set({ tokenVersion: 1 }).where(eq(user.email, email));

    expect(
      await answerOf(await exchange(codeOf(trip.returned), trip.verifier))
    ).toEqual(REFUSED);
  });

  it("keeps the app's ticket away from the website", async () => {
    const trip = await walk(uniqueEmail());
    const code = codeOf(trip.returned);

    expect(await redeemTicket(code)).toBeNull();
    // Refused, not spent.
    expect(await redeemAppTicket(code, trip.verifier)).not.toBeNull();
  });

  it("keeps a website's ticket away from the exchange", async () => {
    const known = await knownAccount();
    const [account] = await readAccount(known.email);
    const ticket = createSecret();
    await db.insert(signInAttempt).values({
      purpose: "sign_in",
      userId: account.id,
      accountTokenVersion: account.tokenVersion,
      ticketHash: hashToken(ticket),
      ticketExpiresAt: new Date(Date.now() + 60_000),
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(await answerOf(await exchange(ticket, createSecret()))).toEqual(
      REFUSED
    );
    expect(await redeemTicket(ticket)).not.toBeNull();
  });

  it.each([
    "gipiti://sign-in/x",
    "gipiti://sign-in?a=1",
    "https://evil.test/",
    "",
  ])("refuses the app_redirect %j with no trip", async (redirect) => {
    const response = await start(
      get(startPath(createSecret(), redirect)),
      yandex
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("does not return to an address that is no longer allowed", async () => {
    stubOutside();
    Object.assign(service, { id: randomUUID(), email: uniqueEmail() });
    const started = await start(get(startPath(createSecret())), yandex);
    const browser = cookieOf(started, BROWSER_COOKIE_NAME);
    const state = locationOf(started).searchParams.get("state") ?? "";
    await db
      .update(signInAttempt)
      .set({ appRedirect: "https://evil.test/" })
      .where(eq(signInAttempt.stateHash, hashToken(state)));

    const returned = await callback(
      get(`/api/sign-in/yandex/callback?state=${state}&code=c`, {
        [BROWSER_COOKIE_NAME]: browser,
      }),
      yandex
    );

    expect(locationOf(returned).origin).toBe(ORIGIN);
    expect(locationOf(returned).pathname).toBe("/login");
    expect(await readAccount(service.email ?? "")).toEqual([]);
  });
});
