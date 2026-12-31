/**
 * The code step of the app's attempt against a real database: its way back to
 * the app and what a new or taken-over account of the app is paid.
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
import { GET as appReturn } from "@/app/api/sign-in/app-return/callback/route";
import { db } from "@/server/db/connection";
import { signInAttempt } from "@/server/db/schema";
import { serializeAppReturn } from "@/server/modules/auth/external/app-return";
import {
  APP_RETURN_COOKIE_NAME,
  BROWSER_COOKIE_NAME,
} from "@/server/modules/auth/external/browser-cookie";
import { createSecret } from "@/server/modules/auth/external/secrets";
import { sendSignInCode } from "@/server/modules/auth/external/sign-in-code";
import { submitSignInCode } from "@/server/modules/auth/external/submit-sign-in-code";
import { hashToken } from "@/server/modules/auth/reset-token";
import { grantDeferredWelcomeBonus } from "@/server/modules/billing/balance";
import { closeDatabaseConnection } from "@/tests/integration/helpers";
import {
  codeOf,
  cookieOf,
  DEADLINE_MS,
  exchange,
  flagCookie,
  get,
  grantsOf,
  letters,
  locationOf,
  setUpYandex,
  walk,
} from "./app-sign-in-scenarios";
import {
  contextOf,
  readAccount,
  readAttempt,
  seedAccount,
  uniqueEmail,
} from "./sign-in-scenarios";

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

describe("the code step of the app's attempt", () => {
  /** An address that has an account needs our code. */
  const reachCodeStep = async (account: {
    emailVerified: boolean;
    signupPlatform?: string;
  }) => {
    const email = uniqueEmail();
    await seedAccount({ email, ...account });
    const trip = await walk(email);

    return { ...trip, email };
  };

  const enterCode = async (browser: string) => {
    const [attempt] = await db
      .select()
      .from(signInAttempt)
      .where(eq(signInAttempt.browserHash, hashToken(browser)));

    return await submitSignInCode({
      found: {
        attempt: await readAttempt(attempt.id),
        provider: "yandex",
        browserHash: hashToken(browser),
      },
      code: letters.at(-1) ?? "",
      isWipeAcknowledged: true,
      context: contextOf(),
    });
  };

  it("ends at app-return with the app's code, once", async () => {
    const trip = await reachCodeStep({ emailVerified: true });
    const browser = cookieOf(trip.returned, BROWSER_COOKIE_NAME);
    expect(locationOf(trip.returned).pathname).toBe("/login/confirm");

    const result = await enterCode(browser);
    if (result.status !== "signed_in") {
      throw new Error(`expected a sign-in, got ${result.status}`);
    }
    const cookies = {
      [BROWSER_COOKIE_NAME]: browser,
      [APP_RETURN_COOKIE_NAME]: serializeAppReturn({ code: result.ticket }),
    };
    const sent = await appReturn(
      get("/api/sign-in/app-return/callback", cookies)
    );

    expect(sent.status).toBe(303);
    expect(codeOf(sent)).toBe(result.ticket);
    expect(cookieOf(sent, APP_RETURN_COOKIE_NAME)).toBe("");
    expect((await exchange(result.ticket, trip.verifier)).status).toBe(200);
  });

  it("answers nobody but the app's own attempt", async () => {
    const trip = await reachCodeStep({ emailVerified: true });
    const browser = cookieOf(trip.returned, BROWSER_COOKIE_NAME);

    const foreignCode = await appReturn(
      get("/api/sign-in/app-return/callback", {
        [BROWSER_COOKIE_NAME]: browser,
        [APP_RETURN_COOKIE_NAME]: serializeAppReturn({ code: createSecret() }),
      })
    );
    const noAttempt = await appReturn(
      get("/api/sign-in/app-return/callback", {
        [BROWSER_COOKIE_NAME]: createSecret(),
        [APP_RETURN_COOKIE_NAME]: serializeAppReturn({ error: "expired" }),
      })
    );

    expect(locationOf(foreignCode).pathname).toBe("/login");
    expect(locationOf(noAttempt).pathname).toBe("/login");
  });

  it("pays an unverified account of the app once when it is taken over", async () => {
    const trip = await reachCodeStep({
      emailVerified: false,
      signupPlatform: "ios",
    });
    const [account] = await readAccount(trip.email);

    await enterCode(cookieOf(trip.returned, BROWSER_COOKIE_NAME));

    expect(await grantDeferredWelcomeBonus(account.id)).toBeNull();
    expect(
      (await grantsOf(account.id)).filter((type) => type === "welcome")
    ).toHaveLength(1);
  });

  /** A new account whose address our code proves: the service named none. */
  const signUpWithTypedAddress = async (email: string) => {
    const trip = await walk(null);
    const browser = cookieOf(trip.returned, BROWSER_COOKIE_NAME);
    const [attempt] = await db
      .select()
      .from(signInAttempt)
      .where(eq(signInAttempt.browserHash, hashToken(browser)));
    await sendSignInCode({ attempt, email, ip: null });

    return await enterCode(browser);
  };

  it("pays the grant with the account when our code proved the address", async () => {
    const email = uniqueEmail();

    expect(await signUpWithTypedAddress(email)).toMatchObject({
      status: "signed_in",
      isNewAccount: true,
    });

    const [account] = await readAccount(email);
    expect(account).toMatchObject({
      signupPlatform: "ios",
      emailVerified: true,
    });
    expect(await grantDeferredWelcomeBonus(account.id)).toBeNull();
    expect(await grantsOf(account.id)).toEqual(["email_bonus", "welcome"]);
  });

  it("pays a repeat sign-up nothing", async () => {
    const name = `repeat-${randomUUID()}`;
    await signUpWithTypedAddress(`${name}@example.test`);
    const again = `${name}+two@example.test`;

    await signUpWithTypedAddress(again);

    const [account] = await readAccount(again);
    expect(account.signupBonusWithheldReason).toBe("same_mailbox");
    expect(await grantDeferredWelcomeBonus(account.id)).toBeNull();
    expect(await grantsOf(account.id)).toEqual([]);
  });
});
