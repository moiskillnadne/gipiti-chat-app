/**
 * The Android app's trip, which names the verified https link: every return
 * step, and that nothing of a result is ever sent to an https address.
 */
import { randomUUID } from "node:crypto";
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
import {
  APP_RETURN_COOKIE_NAME,
  BROWSER_COOKIE_NAME,
} from "@/server/modules/auth/external/browser-cookie";
import { createSecret } from "@/server/modules/auth/external/secrets";
import { closeDatabaseConnection } from "@/tests/integration/helpers";
import {
  appFlagOffCookie,
  cookieOf,
  DEADLINE_MS,
  exchange,
  flagCookie,
  get,
  locationOf,
  service,
  setUpYandex,
  startPath,
  stubOutside,
  walk,
  yandex,
} from "./app-sign-in-scenarios";
import { seedAccount, uniqueEmail } from "./sign-in-scenarios";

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

/** Every step of an app's trip that tells the app something. */
const walkEveryStep = async (hints: Record<string, string>) => {
  const answers: Record<string, Response> = {};

  flagCookie.value = await appFlagOffCookie();
  answers.refusedStart = await start(
    get(linkStart(createSecret()), {}, hints),
    yandex
  );
  flagCookie.value = flagsOn;

  const trip = await walk(uniqueEmail(), randomUUID(), linkStart, hints);
  answers.success = trip.returned;
  const state = new URL(
    (
      await start(get(linkStart(createSecret()), {}, hints), yandex)
    ).headers.get("location") ?? ""
  ).searchParams.get("state");
  // A return with another browser's cookie: the `state` alone finds the trip.
  answers.stray = await callback(
    get(returnPath(state ?? ""), {}, hints),
    yandex
  );

  stubOutside();
  Object.assign(service, { id: randomUUID(), email: uniqueEmail() });
  const started = await start(
    get(linkStart(createSecret()), {}, hints),
    yandex
  );
  const cookies = {
    [BROWSER_COOKIE_NAME]: cookieOf(started, BROWSER_COOKIE_NAME),
  };
  const refusedState = locationOf(started).searchParams.get("state") ?? "";
  answers.cancelled = await callback(
    get(
      `/api/sign-in/yandex/callback?state=${refusedState}&error=access_denied`,
      cookies,
      hints
    ),
    yandex
  );

  const email = uniqueEmail();
  await seedAccount({ email, emailVerified: true });
  const codeStep = await walk(email, randomUUID(), linkStart, hints);
  answers.codePage = await appReturn(
    get(
      APP_RETURN,
      {
        [BROWSER_COOKIE_NAME]: cookieOf(codeStep.returned, BROWSER_COOKIE_NAME),
        [APP_RETURN_COOKIE_NAME]: "error.expired",
      },
      hints
    )
  );

  return { answers, verifier: trip.verifier };
};

const EXPECTED: Record<string, string> = {
  refusedStart: "error=unavailable",
  stray: "error=expired",
  cancelled: "error=cancelled",
  codePage: "error=expired",
};

describe("a sign-in from the Android app", () => {
  it.each(BROWSERS)(
    "answers every step in %s with no https address of a result",
    async (browser, hints) => {
      const status = browser === "Google Chrome" ? 303 : 200;

      const { answers, verifier } = await walkEveryStep(hints);

      for (const [step, response] of Object.entries(answers)) {
        const answer = await readAnswer(response);
        expect(answer, step).toMatchObject({
          status,
          cacheControl: "no-store",
          referrerPolicy: "no-referrer",
        });
        expect(answer.everything, step).not.toMatch(LEAK_PATTERN);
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
