/**
 * The trip to a service against a real database: what `startSignIn` stores and
 * what `spendState` accepts. The flags are turned on the way a person does it,
 * with the override cookie.
 */
import { eq } from "drizzle-orm";
import { encryptOverrides } from "flags";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/server/db/connection";
import { signInAttempt } from "@/server/db/schema";
import { spendState } from "@/server/modules/auth/external/queries/sign-in-attempts";
import { resolveReturn } from "@/server/modules/auth/external/resolve-return";
import { createSecret } from "@/server/modules/auth/external/secrets";
import { sendSignInCode } from "@/server/modules/auth/external/sign-in-code";
import { startSignIn } from "@/server/modules/auth/external/start-sign-in";
import { hashToken } from "@/server/modules/auth/reset-token";
import { createUser } from "@/server/modules/users/queries/create-user";
import {
  closeDatabaseConnection,
  seedCurrency,
  settleWithinDeadline,
} from "@/tests/integration/helpers";
import {
  contextOf,
  readAccount,
  readAttempt,
  seedReturnedAttempt,
  stubMail,
  uniqueEmail,
} from "./sign-in-scenarios";

const flagCookie = vi.hoisted(() => ({ value: "" }));

// There is no request here: the flags read these two.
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

const DEADLINE_MS = 20_000;

// Above the deadline, so that hung work is reported as such and not as a slow
// test (vitest's own limit is 5 s).
vi.setConfig({ testTimeout: DEADLINE_MS + 10_000 });
const FLAGS_SECRET = Buffer.alloc(32, 3).toString("base64url");

beforeAll(async () => {
  await seedCurrency();
  vi.stubEnv("FLAGS_SECRET", FLAGS_SECRET);
  vi.stubEnv("YANDEX_ID_CLIENT_ID", "client");
  vi.stubEnv("YANDEX_ID_CLIENT_SECRET", "secret");
  vi.stubEnv(
    "INTEGRATIONS_ENCRYPTION_KEY",
    Buffer.alloc(32, 1).toString("base64")
  );
  flagCookie.value = await encryptOverrides(
    { isYandexSignInEnabled: true },
    FLAGS_SECRET
  );
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeDatabaseConnection();
});

const start = async (returnTo: string | null = null) => {
  const result = await startSignIn({ provider: "yandex", returnTo, ip: null });
  if (result.status !== "started") {
    throw new Error(`expected a trip, got ${result.status}`);
  }
  const state =
    new URL(result.authorizationUrl).searchParams.get("state") ?? "";

  return { ...result, state };
};

const readByState = async (state: string) => {
  const [row] = await db
    .select()
    .from(signInAttempt)
    .where(eq(signInAttempt.stateHash, hashToken(state)));

  return row;
};

const spend = async ({
  state,
  browserSecret,
  provider = "yandex",
}: {
  state: string;
  browserSecret: string;
  provider?: "yandex" | "vk";
}) =>
  await spendState({
    stateHash: hashToken(state),
    browserHash: hashToken(browserSecret),
    provider,
    newBrowserHash: hashToken(createSecret()),
    now: new Date(),
  });

describe("startSignIn", () => {
  it("stores hashes and a sealed verifier, never the secrets", async () => {
    const trip = await start("/projects?tab=1");

    const row = await readByState(trip.state);
    const stored = JSON.stringify(row);
    expect(row.browserHash).toBe(hashToken(trip.browserSecret));
    expect(stored).not.toContain(trip.state);
    expect(stored).not.toContain(trip.browserSecret);
    expect(row.sealedVerifier?.startsWith("v1.")).toBe(true);
    expect(row.returnTo).toBe("/projects?tab=1");
  });

  it.each([
    ["another site", "https://evil.test/x"],
    ["a route handler", "/api/sign-in/yandex/start?purpose=link"],
    ["a very long address", `/chat?prefill=${"a".repeat(5000)}`],
  ])("keeps the default in place of %s", async (_case, returnTo) => {
    const trip = await start(returnTo);

    expect((await readByState(trip.state)).returnTo).toBe("/chat");
  });
});

describe("spendState", () => {
  it.each([
    ["another browser", { browserSecret: createSecret() }],
    ["another service", { provider: "vk" as const }],
    ["another state", { state: createSecret() }],
  ])("touches nothing for %s", async (_case, override) => {
    const trip = await start();
    const before = await readByState(trip.state);

    expect(await spend({ ...trip, ...override })).toBeNull();
    expect(await readByState(trip.state)).toEqual(before);
  });

  it("works once, and the second time changes nothing", async () => {
    const trip = await start();
    expect(await spend(trip)).not.toBeNull();
    const spent = await readByState(trip.state);

    expect(await spend(trip)).toBeNull();
    expect(await readByState(trip.state)).toEqual(spent);
  });

  it("works for one of two returns at once", async () => {
    const trip = await start();

    const results = await settleWithinDeadline(
      Promise.all([spend(trip), spend(trip)]),
      DEADLINE_MS
    );

    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("refuses an expired attempt and leaves it", async () => {
    const trip = await start();
    await db
      .update(signInAttempt)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(signInAttempt.stateHash, hashToken(trip.state)));
    const before = await readByState(trip.state);

    expect(await spend(trip)).toBeNull();
    expect(await readByState(trip.state)).toEqual(before);
  });
});

describe("a letter sent late in an attempt", () => {
  it("keeps the attempt for as long as its code", async () => {
    const mail = stubMail();
    const email = uniqueEmail();
    const returned = await seedReturnedAttempt({ email });
    await db
      .update(signInAttempt)
      .set({ expiresAt: new Date(Date.now() + 60_000) })
      .where(eq(signInAttempt.id, returned.attempt.id));

    await sendSignInCode({ attempt: returned.attempt, email, ip: null });

    const stored = await readAttempt(returned.attempt.id);
    expect(mail.codes).toHaveLength(1);
    expect(stored.expiresAt).toEqual(stored.codeExpiresAt);
  });
});

describe("an address corrected within the minute", () => {
  it("gets its letter, while the same address still waits", async () => {
    const mail = stubMail();
    const returned = await seedReturnedAttempt({ email: null });
    const send = async (email: string) =>
      await sendSignInCode({
        attempt: await readAttempt(returned.attempt.id),
        email,
        ip: null,
      });
    const corrected = uniqueEmail();

    expect(await send(uniqueEmail())).toMatchObject({ status: "sent" });
    expect(await send(corrected)).toMatchObject({ status: "sent" });
    expect(await send(corrected)).toMatchObject({ status: "wait" });
    expect(mail.codes).toHaveLength(2);
    const stored = await readAttempt(returned.attempt.id);
    expect(stored).toMatchObject({ email: corrected, codesSent: 2 });
  });
});

describe("a return racing an ordinary sign-up", () => {
  it("ends with one account, and the return asks for a code", async () => {
    stubMail();
    const email = uniqueEmail();
    const returned = await seedReturnedAttempt({ email });

    const [resolution] = await settleWithinDeadline(
      Promise.all([
        resolveReturn({
          attempt: returned.attempt,
          key: returned.key,
          context: contextOf(),
        }),
        // The loser of the race is the sign-up, or nobody is.
        createUser(email, "Str0ng!Passw0rd", undefined, undefined, {
          ipKey: null,
          deviceId: null,
        }).catch(() => null),
      ]),
      DEADLINE_MS
    );

    expect(await readAccount(email)).toHaveLength(1);
    expect(["signed_in", "code_needed"]).toContain(resolution.status);
  });
});
