/**
 * What keeps a trip in its own world, against a real database: the app's flag,
 * the forced consent, and a return that must not cross between the website and
 * the app.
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
import { ANDROID_SIGN_IN_URL } from "@/lib/app-links/android-app";
import { db } from "@/server/db/connection";
import { signInAttempt } from "@/server/db/schema";
import { BROWSER_COOKIE_NAME } from "@/server/modules/auth/external/browser-cookie";
import { createSecret } from "@/server/modules/auth/external/secrets";
import { loadSignInStep } from "@/server/modules/auth/external/sign-in-step";
import { hashToken } from "@/server/modules/auth/reset-token";
import { closeDatabaseConnection } from "@/tests/integration/helpers";
import {
  appFlagOffCookie,
  appFlagsCookie,
  codeOf,
  cookieOf,
  DEADLINE_MS,
  exchange,
  flagCookie,
  get,
  locationOf,
  ORIGIN,
  service,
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

const WEB_START = "/api/sign-in/yandex/start";

/** A started trip: what its return needs. */
const begin = async (path: string) => {
  const response = await start(get(path), yandex);

  return {
    response,
    browser: cookieOf(response, BROWSER_COOKIE_NAME),
    state: locationOf(response).searchParams.get("state") ?? "",
  };
};

const comeBack = async (state: string, browser: string) =>
  await callback(
    get(`/api/sign-in/yandex/callback?state=${state}&code=c`, {
      [BROWSER_COOKIE_NAME]: browser,
    }),
    yandex
  );

const whereTo = (response: Response): string => {
  const { protocol, pathname, search } = locationOf(response);

  return protocol === "gipiti:" ? `app${search}` : `web:${pathname}`;
};

describe("the flag of the app's sign-in", () => {
  it("answers the app at the start and makes no attempt", async () => {
    flagCookie.value = await appFlagOffCookie();

    const trip = await begin(startPath(createSecret()));

    expect(whereTo(trip.response)).toBe("app?error=unavailable");
    expect(trip.response.headers.getSetCookie()).toEqual([]);
  });

  it.each([
    ["ios", "gipiti://sign-in", { isAndroidOn: true, isIosOn: false }],
    ["android", ANDROID_SIGN_IN_URL, { isAndroidOn: false, isIosOn: true }],
  ])(
    "of the other platform does not open a trip of %s",
    async (platform, redirect, flags) => {
      flagCookie.value = await appFlagsCookie(flags);

      const response = await start(
        get(startPath(createSecret(), redirect, platform)),
        yandex
      );

      // Android is told by the page with the button, iOS by its scheme.
      const told =
        platform === "android"
          ? await response.text()
          : response.headers.get("location");
      expect(told).toContain("?error=unavailable");
      expect(response.headers.getSetCookie()).toEqual([]);
    }
  );

  it("is asked again at the return, and leaves the website alone", async () => {
    stubOutside();
    Object.assign(service, { id: randomUUID(), email: uniqueEmail() });
    const app = await begin(startPath(createSecret()));
    flagCookie.value = await appFlagOffCookie();

    const returned = await comeBack(app.state, app.browser);
    const web = await begin(WEB_START);

    expect(whereTo(returned)).toBe("app?error=unavailable");
    expect(await readAccount(service.email ?? "")).toEqual([]);
    expect(locationOf(web.response).host).toBe("oauth.yandex.ru");
  });

  it("closes the code step too", async () => {
    const email = uniqueEmail();
    await seedAccount({ email, emailVerified: true });
    const trip = await walk(email);
    const browser = cookieOf(trip.returned, BROWSER_COOKIE_NAME);
    expect(await loadSignInStep(browser)).toMatchObject({ isApp: true });
    flagCookie.value = await appFlagOffCookie();

    const step = await loadSignInStep(browser);
    const sent = await appReturn(
      get("/api/sign-in/app-return/callback", {
        [BROWSER_COOKIE_NAME]: browser,
      })
    );

    expect(step).toEqual({ status: "none" });
    expect(whereTo(sent)).toBe("app?error=unavailable");
  });

  it("is not asked at the exchange, where no browser says who it is", async () => {
    const trip = await walk(uniqueEmail());
    flagCookie.value = "";

    expect((await exchange(codeOf(trip.returned), trip.verifier)).status).toBe(
      200
    );
  });
});

describe("what a trip asks of the service", () => {
  it("makes the person agree again for the app only", async () => {
    const app = await begin(startPath(createSecret()));
    const web = await begin(WEB_START);

    const asked = [app, web].map((trip) =>
      locationOf(trip.response).searchParams.get("force_confirm")
    );

    expect(asked).toEqual(["yes", null]);
  });
});

describe("a return that is not this browser's latest trip", () => {
  it("stays on the website for a website's trip the app's one replaced", async () => {
    const web = await begin(WEB_START);
    const app = await begin(startPath(createSecret()));

    const returned = await comeBack(web.state, app.browser);

    expect(whereTo(returned)).toBe("web:/login");
  });

  it("ends in the app for the app's trip a website's one replaced", async () => {
    const app = await begin(startPath(createSecret()));
    const web = await begin(WEB_START);

    const returned = await comeBack(app.state, web.browser);

    expect(whereTo(returned)).toBe("app?error=expired");
  });

  it("sends nobody to the app for a made-up state", async () => {
    const app = await begin(startPath(createSecret()));

    const returned = await comeBack(createSecret(), app.browser);

    expect(whereTo(returned)).toBe("web:/login");
  });

  it("tells the app its attempt expired on the code page", async () => {
    const email = uniqueEmail();
    await seedAccount({ email, emailVerified: true });
    const trip = await walk(email);
    const browser = cookieOf(trip.returned, BROWSER_COOKIE_NAME);
    const cookies = { [BROWSER_COOKIE_NAME]: browser };
    const open = await appReturn(
      get("/api/sign-in/app-return/callback", cookies)
    );
    await db
      .update(signInAttempt)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(signInAttempt.browserHash, hashToken(browser)));

    const expired = await appReturn(
      get("/api/sign-in/app-return/callback", cookies)
    );

    // A trip that can still go on is left alone.
    expect(locationOf(open).origin).toBe(ORIGIN);
    expect(whereTo(expired)).toBe("app?error=expired");
  });
});

describe("the app's start", () => {
  const request = (headers: Record<string, string>) => {
    const plain = get(startPath(createSecret()));

    return new (plain.constructor as typeof import("next/server").NextRequest)(
      plain.url,
      { headers }
    );
  };

  it("goes on when the browser calls the navigation cross-site", async () => {
    const response = await start(
      request({
        "sec-fetch-site": "cross-site",
        "sec-fetch-mode": "navigate",
        "sec-fetch-dest": "document",
      }),
      yandex
    );

    expect(locationOf(response).host).toBe("oauth.yandex.ru");
  });

  it.each<Record<string, string>>([
    { "sec-fetch-mode": "no-cors" },
    { "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" },
    { "sec-purpose": "prefetch" },
  ])("refuses %o", async (headers) => {
    expect((await start(request(headers), yandex)).status).toBe(400);
  });
});
