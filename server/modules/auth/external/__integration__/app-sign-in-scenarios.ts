/** The mobile app's trip through the real routes; the service and mail stubbed. */
import { randomUUID } from "node:crypto";
import { encryptOverrides } from "flags";
import { NextRequest } from "next/server";
import { vi } from "vitest";

import { GET as callback } from "@/app/api/sign-in/[provider]/callback/route";
import { GET as start } from "@/app/api/sign-in/[provider]/start/route";
import { POST as apiPost } from "@/app/api/v1/[[...rest]]/route";
import { BROWSER_COOKIE_NAME } from "@/server/modules/auth/external/browser-cookie";
import {
  createSecret,
  toCodeChallenge,
} from "@/server/modules/auth/external/secrets";
import { readTransactions, seedCurrency } from "@/tests/integration/helpers";
import { uniqueEmail } from "./sign-in-scenarios";

/** The flag override cookie; each test file's `next/headers` mock reads it. */
export const flagCookie = { value: "" };

export const DEADLINE_MS = 30_000;
const FLAGS_SECRET = Buffer.alloc(32, 3).toString("base64url");
export const ORIGIN = "http://localhost:3000";
const APP_URL = "gipiti://sign-in";
const CODE_PATTERN = /\n(\d{6})\n/;
export const yandex = { params: Promise.resolve({ provider: "yandex" }) };

/** What the stubbed Yandex answers, and the codes of the letters sent. */
export const service = { id: "", email: null as string | null };
export const letters: string[] = [];

/** The override cookie with these app flags; the service stays on. */
export const appFlagsCookie = async ({
  isAndroidOn,
  isIosOn,
}: {
  isAndroidOn: boolean;
  isIosOn: boolean;
}): Promise<string> =>
  await encryptOverrides(
    {
      isYandexSignInEnabled: true,
      isAppExternalSignInEnabled: isAndroidOn,
      isIosAppExternalSignInEnabled: isIosOn,
    },
    FLAGS_SECRET
  );

/** The override cookie with the service off and the app's flags on. */
export const serviceOffCookie = async (): Promise<string> =>
  await encryptOverrides(
    {
      isYandexSignInEnabled: false,
      isAppExternalSignInEnabled: true,
      isIosAppExternalSignInEnabled: true,
    },
    FLAGS_SECRET
  );

export const appFlagOffCookie = async (): Promise<string> =>
  await appFlagsCookie({ isAndroidOn: false, isIosOn: false });

export const setUpYandex = async (): Promise<void> => {
  await seedCurrency();
  vi.stubEnv("FLAGS_SECRET", FLAGS_SECRET);
  vi.stubEnv("YANDEX_ID_CLIENT_ID", "client");
  vi.stubEnv("YANDEX_ID_CLIENT_SECRET", "secret");
  vi.stubEnv(
    "INTEGRATIONS_ENCRYPTION_KEY",
    Buffer.alloc(32, 1).toString("base64")
  );
  flagCookie.value = await appFlagsCookie({
    isAndroidOn: true,
    isIosOn: true,
  });
};

export const stubOutside = (): void => {
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = String(input);
    if (url.includes("oauth.yandex")) {
      return Promise.resolve(Response.json({ access_token: "token" }));
    }
    if (url.includes("login.yandex")) {
      return Promise.resolve(
        Response.json({
          id: service.id,
          default_email: service.email ?? undefined,
        })
      );
    }
    const { text } = JSON.parse(String(init?.body)) as { text?: string };
    const code = text?.match(CODE_PATTERN)?.[1];
    if (code) {
      letters.push(code);
    }

    return Promise.resolve(Response.json({ id: randomUUID() }));
  });
};

export const get = (
  path: string,
  cookies: Record<string, string> = {},
  headers: Record<string, string> = {}
) =>
  new NextRequest(`${ORIGIN}${path}`, {
    headers: {
      ...headers,
      cookie: Object.entries(cookies)
        .map(([name, value]) => `${name}=${value}`)
        .join("; "),
    },
  });

export const cookieOf = (response: Response, name: string): string =>
  response.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.split(";")[0]
    .slice(name.length + 1) ?? "";

export const locationOf = (response: Response): URL =>
  new URL(response.headers.get("location") ?? "");

export const startPath = (
  verifier: string,
  redirect = APP_URL,
  platform = "ios"
): string =>
  `/api/sign-in/yandex/start?${new URLSearchParams({
    purpose: "app",
    app_redirect: redirect,
    app_challenge: toCodeChallenge(verifier),
    platform,
  })}`;

/** Start, consent, return. */
export const walk = async (
  email: string | null,
  id = randomUUID(),
  toStartPath: (verifier: string) => string = startPath,
  browserHeaders: Record<string, string> = {}
) => {
  stubOutside();
  Object.assign(service, { id, email });
  const verifier = createSecret();
  const started = await start(get(toStartPath(verifier)), yandex);
  const browser = cookieOf(started, BROWSER_COOKIE_NAME);
  const state = locationOf(started).searchParams.get("state") ?? "";
  const returned = await callback(
    get(
      `/api/sign-in/yandex/callback?state=${state}&code=c`,
      { [BROWSER_COOKIE_NAME]: browser },
      browserHeaders
    ),
    yandex
  );

  return { verifier, browser, returned, id };
};

export const exchange = async (code: string, codeVerifier: string) =>
  await apiPost(
    new Request(`${ORIGIN}/api/v1/auth/external/exchange`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code,
        codeVerifier,
        client: { platform: "ios" },
      }),
    })
  );

export const codeOf = (response: Response): string =>
  locationOf(response).searchParams.get("code") ?? "";

/** How a refused exchange looks: one answer for every bad code. */
export const REFUSED = { status: 401, reason: "invalid_code" };

export const answerOf = async (
  response: Response
): Promise<{ status: number; reason: string | undefined }> => {
  const body = (await response.json()) as { data?: { reason?: string } };

  return { status: response.status, reason: body.data?.reason };
};

/** A known identity: a first trip that made the account. */
export const knownAccount = async () => {
  const email = uniqueEmail();
  const first = await walk(email);

  return { email, id: first.id };
};

export const grantsOf = async (userId: string): Promise<string[]> =>
  (await readTransactions(userId)).map((row) => row.type).sort();
