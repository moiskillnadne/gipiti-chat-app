/**
 * The Android app's trip, which names the verified https link: every return
 * step, and that nothing of a result is ever sent to an https address.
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
import { GET as appReturn } from "@/app/api/sign-in/app-return/callback/route";
import { GET as page } from "@/app/app/sign-in/route";
import { ANDROID_SIGN_IN_URL } from "@/lib/app-links/android-app";
import { db } from "@/server/db/connection";
import { signInAttempt } from "@/server/db/schema";
import {
  APP_RETURN_COOKIE_NAME,
  BROWSER_COOKIE_NAME,
} from "@/server/modules/auth/external/browser-cookie";
import { createSecret } from "@/server/modules/auth/external/secrets";
import { hashToken } from "@/server/modules/auth/reset-token";
import { closeDatabaseConnection } from "@/tests/integration/helpers";
import {
  appFlagOffCookie,
  cookieOf,
  DEADLINE_MS,
  exchange,
  flagCookie,
  get,
  locationOf,
  ORIGIN,
  service,
  serviceOffCookie,
  setUpYandex,
  startPath,
  stubOutside,
  walk,
  yandex,
} from "./app-sign-in-scenarios";
import { readAccount, seedAccount, uniqueEmail } from "./sign-in-scenarios";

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

let flagsOn = "";

beforeAll(async () => {
  await setUpYandex();
  flagsOn = flagCookie.value;
});
afterEach(() => {
  flagCookie.value = flagsOn;
  vi.restoreAllMocks();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeDatabaseConnection();
});

const linkStart = (verifier: string): string =>
  startPath(verifier, ANDROID_SIGN_IN_URL, "android");

const CHROME_ON_ANDROID = {
  "sec-ch-ua": '"Chromium";v="131", "Google Chrome";v="131"',
  "sec-ch-ua-platform": '"Android"',
};
const BROWSERS: [string, Record<string, string>][] = [
  ["Google Chrome", CHROME_ON_ANDROID],
  [
    "another browser",
    {
      "sec-ch-ua": '"Chromium";v="128", "YaBrowser";v="24"',
      "sec-ch-ua-platform": '"Android"',
    },
  ],
  ["a browser with no hints", {}],
];
const INTENT_PATTERN =
  /intent:\/\/gipiti\.ru\/app\/sign-in\?([^#"]+)#Intent;scheme=https;package=ru\.gipiti\.app;end/;
/** An https address of ours that carries a result of ours. */
const LEAK_PATTERN =
  /https?:\/\/[^\s"]*(app\/sign-in\?|[?&]error=|[?&]code=[\w-]{43})/;

/**
 * The same of the address that was asked for, which also holds the service's
 * own `code` and `error`: no code of ours and no return address with a result.
 */
const ADDRESS_LEAK_PATTERN = /app\/sign-in\?|[?&]code=[\w-]{43}/;

/** The `state` of a return address must be dead once it was answered. */
const isStateAlive = async (address: string): Promise<boolean> => {
  const state = new URL(address).searchParams.get("state");
  if (!state) {
    return false;
  }
  const [attempt] = await db
    .select()
    .from(signInAttempt)
    .where(eq(signInAttempt.stateHash, hashToken(state)));

  return attempt !== undefined && attempt.stateUsedAt === null;
};

/** What a step told the app, and everything it wrote. */
const readAnswer = async (response: Response) => {
  const location = response.headers.get("location") ?? "";
  const body = await response.text();
  const everything = [
    ...[...response.headers].map(([name, value]) => `${name}: ${value}`),
    body,
  ].join("\n");
  const query = (location || body).match(INTENT_PATTERN)?.[1];

  return {
    status: response.status,
    everything,
    result: new URLSearchParams(query),
    cacheControl: response.headers.get("cache-control"),
    referrerPolicy: response.headers.get("referrer-policy"),
  };
};

const returnPath = (state: string): string =>
  `/api/sign-in/yandex/callback?state=${state}&code=c`;

const APP_RETURN = "/api/sign-in/app-return/callback";

type Step = { address: string; response: Response };

/** Every step of an app's trip that tells the app something. */
const walkEveryStep = async (hints: Record<string, string>) => {
  const answers: Record<string, Step> = {};
  /** Calls a route and keeps the address it was asked at. */
  const ask = async (
    step: string,
    path: string,
    route: (request: ReturnType<typeof get>) => Promise<Response>,
    cookies: Record<string, string> = {}
  ): Promise<void> => {
    const request = get(path, cookies, hints);
    answers[step] = { address: request.url, response: await route(request) };
  };
  const startRoute = (request: ReturnType<typeof get>) =>
    start(request, yandex);
  const callbackRoute = (request: ReturnType<typeof get>) =>
    callback(request, yandex);
  /** A trip as far as the service: what its return needs. */
  const begin = async () => {
    stubOutside();
    Object.assign(service, { id: randomUUID(), email: uniqueEmail() });
    const started = await start(
      get(linkStart(createSecret()), {}, hints),
      yandex
    );

    return {
      state: locationOf(started).searchParams.get("state") ?? "",
      cookies: {
        [BROWSER_COOKIE_NAME]: cookieOf(started, BROWSER_COOKIE_NAME),
      },
    };
  };

  flagCookie.value = await appFlagOffCookie();
  await ask("refusedStart", linkStart(createSecret()), startRoute);
  flagCookie.value = flagsOn;

  const trip = await walk(uniqueEmail(), randomUUID(), linkStart, hints);
  answers.success = {
    address: `${ORIGIN}${returnPath("")}`,
    response: trip.returned,
  };

  // A return with no cookie: the `state` alone finds the trip.
  await ask("stray", returnPath((await begin()).state), callbackRoute);

  const refused = await begin();
  await ask(
    "cancelled",
    `/api/sign-in/yandex/callback?state=${refused.state}&error=access_denied`,
    callbackRoute,
    refused.cookies
  );

  const switchedOff = await begin();
  flagCookie.value = await appFlagOffCookie();
  await ask(
    "switchedOff",
    returnPath(switchedOff.state),
    callbackRoute,
    switchedOff.cookies
  );
  flagCookie.value = flagsOn;

  const email = uniqueEmail();
  await seedAccount({ email, emailVerified: true });
  const codeStep = await walk(email, randomUUID(), linkStart, hints);
  await ask("codePage", APP_RETURN, appReturn, {
    [BROWSER_COOKIE_NAME]: cookieOf(codeStep.returned, BROWSER_COOKIE_NAME),
    [APP_RETURN_COOKIE_NAME]: "error.expired",
  });

  return { answers, verifier: trip.verifier };
};

const EXPECTED: Record<string, string> = {
  refusedStart: "error=unavailable",
  stray: "error=expired",
  cancelled: "error=cancelled",
  switchedOff: "error=unavailable",
  codePage: "error=expired",
};

/** The steps at the service's callback, where Chrome is redirected. */
const AT_SERVICE_RETURN = ["success", "stray", "cancelled", "switchedOff"];

describe("a sign-in from the Android app", () => {
  it.each(BROWSERS)(
    "answers every step in %s with no https address of a result",
    async (browser, hints) => {
      const { answers, verifier } = await walkEveryStep(hints);

      for (const [step, { address, response }] of Object.entries(answers)) {
        const answer = await readAnswer(response);
        const isRedirect =
          browser === "Google Chrome" && AT_SERVICE_RETURN.includes(step);
        expect(answer, step).toMatchObject({
          status: isRedirect ? 303 : 200,
          cacheControl: "no-store",
          referrerPolicy: "no-referrer",
        });
        expect(answer.everything, step).not.toMatch(LEAK_PATTERN);
        expect(address, step).not.toMatch(ADDRESS_LEAK_PATTERN);
        expect(await isStateAlive(address), step).toBe(false);
        if (step === "success") {
          const code = answer.result.get("code") ?? "";
          expect(await exchange(code, verifier).then((r) => r.status)).toBe(
            200
          );
        } else {
          expect(answer.result.toString(), step).toBe(EXPECTED[step]);
        }
      }
    }
  );

  it.each<[string, () => Promise<string> | null]>([
    ["in a browser without its cookie", () => null],
    ["while the app's flag is off", appFlagOffCookie],
    ["while the service is off", serviceOffCookie],
  ])(
    "opens nothing with the right cookie after a return %s",
    async (_case, switchOff) => {
      stubOutside();
      const email = uniqueEmail();
      Object.assign(service, { id: randomUUID(), email });
      const started = await start(get(linkStart(createSecret())), yandex);
      const cookies = {
        [BROWSER_COOKIE_NAME]: cookieOf(started, BROWSER_COOKIE_NAME),
      };
      const state = locationOf(started).searchParams.get("state") ?? "";
      // A switch is tried in the trip's own browser: only it can refuse then.
      const offCookie = await switchOff();
      flagCookie.value = offCookie ?? flagsOn;
      await callback(get(returnPath(state), offCookie ? cookies : {}), yandex);
      flagCookie.value = flagsOn;
      vi.mocked(globalThis.fetch).mockClear();

      const replayed = await readAnswer(
        await callback(get(returnPath(state), cookies), yandex)
      );

      expect(replayed.result.toString()).toBe("error=expired");
      expect(globalThis.fetch).not.toHaveBeenCalled();
      const [attempt] = await db
        .select()
        .from(signInAttempt)
        .where(eq(signInAttempt.stateHash, hashToken(state)));
      expect(attempt.ticketHash).toBeNull();
      expect(await readAccount(email)).toEqual([]);
    }
  );

  it("leaves a website's trip alone after a stray return", async () => {
    stubOutside();
    const started = await start(get("/api/sign-in/yandex/start"), yandex);
    const state = locationOf(started).searchParams.get("state") ?? "";

    await callback(get(returnPath(state)), yandex);

    expect(await isStateAlive(`${ORIGIN}${returnPath(state)}`)).toBe(true);
  });

  it("shows no second code when the return or the code page is reloaded", async () => {
    stubOutside();
    Object.assign(service, { id: randomUUID(), email: uniqueEmail() });
    const started = await start(get(linkStart(createSecret())), yandex);
    const cookies = {
      [BROWSER_COOKIE_NAME]: cookieOf(started, BROWSER_COOKIE_NAME),
    };
    const state = locationOf(started).searchParams.get("state") ?? "";
    await callback(get(returnPath(state), cookies), yandex);

    const reloaded = await readAnswer(
      await callback(get(returnPath(state), cookies), yandex)
    );
    const withoutAttempt = await appReturn(get(APP_RETURN));

    expect(reloaded.result.toString()).toBe("error=expired");
    expect(withoutAttempt.status).toBe(200);
    expect(await withoutAttempt.text()).toContain(
      "Начните вход в самом приложении."
    );
  });

  it("sends nothing to the fallback page, which still answers", async () => {
    const html = await page(get("/app/sign-in?error=expired")).text();

    expect(html).toContain(`${"intent:"}//gipiti.ru/app/sign-in?error=expired`);
  });

  it("refuses the link for iOS with no trip", async () => {
    const response = await start(
      get(startPath(createSecret(), ANDROID_SIGN_IN_URL)),
      yandex
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
  });
});
