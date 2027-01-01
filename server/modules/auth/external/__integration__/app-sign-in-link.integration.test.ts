/** The Android app's trip that returns to the verified https link. */
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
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
  codeOf,
  cookieOf,
  DEADLINE_MS,
  exchange,
  flagCookie,
  get,
  locationOf,
  setUpYandex,
  startPath,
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

/** Where an answer leads and what it lets be kept of that address. */
const traceOf = (response: Response) => {
  const { origin, pathname } = locationOf(response);

  return {
    status: response.status,
    address: `${origin}${pathname}`,
    cacheControl: response.headers.get("cache-control"),
    referrerPolicy: response.headers.get("referrer-policy"),
  };
};

const LINK_WITHOUT_TRACE = {
  status: 303,
  address: ANDROID_SIGN_IN_URL,
  cacheControl: "no-store",
  referrerPolicy: "no-referrer",
};

describe("a sign-in from the Android app over the verified link", () => {
  it("returns a code that the page hands on and the app exchanges", async () => {
    const trip = await walk(uniqueEmail(), undefined, linkStart);

    expect(traceOf(trip.returned)).toEqual(LINK_WITHOUT_TRACE);
    const code = codeOf(trip.returned);
    const html = await page(get(`/app/sign-in?code=${code}`)).text();
    expect(html).toContain(`?code=${code}#Intent;`);
    expect((await exchange(code, trip.verifier)).status).toBe(200);
  });

  it("tells a refused start over the link", async () => {
    flagCookie.value = await appFlagOffCookie();

    const response = await start(get(linkStart(createSecret())), yandex);

    expect(traceOf(response)).toEqual(LINK_WITHOUT_TRACE);
    expect(locationOf(response).search).toBe("?error=unavailable");
  });

  it("returns over the link from the code page", async () => {
    const email = uniqueEmail();
    await seedAccount({ email, emailVerified: true });
    const trip = await walk(email, undefined, linkStart);

    const response = await appReturn(
      get("/api/sign-in/app-return/callback", {
        [BROWSER_COOKIE_NAME]: cookieOf(trip.returned, BROWSER_COOKIE_NAME),
        [APP_RETURN_COOKIE_NAME]: "error.expired",
      })
    );

    expect(traceOf(response)).toEqual(LINK_WITHOUT_TRACE);
    expect(locationOf(response).search).toBe("?error=expired");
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
