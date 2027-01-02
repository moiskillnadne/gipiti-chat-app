import { vercelAdapter } from "@flags-sdk/vercel";
import type { ReadonlyHeaders, ReadonlyRequestCookies } from "flags";
import { dedupe, flag } from "flags/next";
import { getToken } from "next-auth/jwt";
import {
  ANONYMOUS_ID_COOKIE_NAME,
  parseAnonymousId,
} from "@/lib/analytics/anonymous-id-cookie";
import { isDevelopmentEnvironment } from "@/server/env";
import { landingFlagAdapter } from "@/server/experiments/landing-flag-adapter";
import { getAuthSecret } from "@/server/modules/auth/secret";
import type { IntegrationProviderId } from "@/server/modules/integrations/catalog";

export const isSignupEnabled = flag<boolean>({
  key: "isSignupEnabled",
  description: "Controls whether new user signup is available",
  // Fail open: an SDK/env misconfiguration must not silently disable signup
  defaultValue: true,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  adapter: vercelAdapter(),
});

type UserEntities = {
  user?: { id: string };
};

type LandingEntities = UserEntities & {
  /** The `gipiti_aid` cookie: home page visitors are anonymous. */
  visitor?: { id: string };
};

// Resolve the current user from the session JWT for flag targeting rules
// (e.g. "user.id is <id>"). Uses the lightweight `getToken` instead of the
// full `auth()` chain so this file stays safe to import from proxy.ts.
const identifyUser = dedupe(
  async ({ headers }: { headers: ReadonlyHeaders }): Promise<UserEntities> => {
    const token = await getToken({
      req: { headers },
      secret: getAuthSecret(),
      secureCookie: !isDevelopmentEnvironment,
    });

    return token?.id ? { user: { id: token.id } } : {};
  }
);

export const isApiKeysEnabled = flag<boolean, UserEntities>({
  key: "isApiKeysEnabled",
  description: "Controls whether API keys and the public API are available",
  // Fail closed: nothing about API keys is reachable until the owner turns
  // the flag on for allowlisted users.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

export const isTopupAltPaymentsEnabled = flag<boolean, UserEntities>({
  key: "isTopupAltPaymentsEnabled",
  description:
    "Controls whether the top-up widget offers SBP, T-Pay and SberPay",
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

export const isAccountDeletionEnabled = flag<boolean, UserEntities>({
  key: "isAccountDeletionEnabled",
  description: "Controls whether a user can delete their account",
  // Fail closed: the deletion destroys data for good.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

export const isReferralProgramEnabled = flag<boolean, UserEntities>({
  key: "isReferralProgramEnabled",
  description: "Controls whether a user can invite friends for a bonus",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

type VisitorEntities = UserEntities & {
  /** The `gipiti_aid` cookie: whoever signs in is not known yet. */
  visitor?: { id: string };
};

const identifyVisitorAndUser = dedupe(
  async ({
    headers,
    cookies,
  }: {
    headers: ReadonlyHeaders;
    cookies: ReadonlyRequestCookies;
  }): Promise<VisitorEntities> => {
    const entities: VisitorEntities = await identifyUser({ headers });
    const visitorId = parseAnonymousId(
      cookies.get(ANONYMOUS_ID_COOKIE_NAME)?.value
    );

    return visitorId ? { ...entities, visitor: { id: visitorId } } : entities;
  }
);

const defineSignInFlag = (key: string, serviceName: string) =>
  flag<boolean, VisitorEntities>({
    key,
    description: `Controls whether a visitor can sign in with ${serviceName}`,
    // Fail closed: allowlist the owner's browser first, then roll out.
    defaultValue: false,
    options: [
      { value: false, label: "Off" },
      { value: true, label: "On" },
    ],
    identify: identifyVisitorAndUser,
    adapter: vercelAdapter(),
  });

export const isYandexSignInEnabled = defineSignInFlag(
  "isYandexSignInEnabled",
  "Yandex ID"
);

export const isVkSignInEnabled = defineSignInFlag("isVkSignInEnabled", "VK ID");

// The Android app's trip through the two above. Its result reaches the app only
// as an `intent://` link to its package. The app reads `/config` without our
// cookies, so a rule for one visitor or account shows it nothing: the flag is on
// for everyone or nobody, and only after the trip has been tried on a phone.
export const isAppExternalSignInEnabled = defineSignInFlag(
  "isAppExternalSignInEnabled",
  "Yandex ID or VK ID from the Android app"
);

// The same for the iOS app. It stays off until Universal Links exist: iOS has
// only a custom scheme, which any app can claim (`server/modules/auth/CLAUDE.md`).
export const isIosAppExternalSignInEnabled = defineSignInFlag(
  "isIosAppExternalSignInEnabled",
  "Yandex ID or VK ID from the iOS app"
);

// Connecting a service from the mobile app. It stays off for everyone but
// listed accounts until verified links replace the custom scheme the app is
// returned to (`server/modules/integrations/CLAUDE.md`).
export const isAppIntegrationReturnEnabled = flag<boolean, UserEntities>({
  key: "isAppIntegrationReturnEnabled",
  description:
    "Controls whether a service can be connected from the mobile app",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

// The A/B test of the public site, split by `visitor.id`. It has no `identify`:
// the proxy passes the entities with `.run`
// (`server/experiments/evaluate-landing-flag.ts`).
//
// No `defaultValue`, unlike the other flags, on purpose: with one the library
// swallows a failed read and answers it, and the test has to tell a failure
// from "old". The evaluator serves the old page for both.
export const isNewLandingEnabled = flag<boolean, LandingEntities>({
  key: "isNewLandingEnabled",
  description: "Serves the new public site",
  options: [
    { value: false, label: "Old page" },
    { value: true, label: "New page" },
  ],
  adapter: landingFlagAdapter(),
});

export const isChatQuestionsEnabled = flag<boolean, UserEntities>({
  key: "isChatQuestionsEnabled",
  description:
    "Controls whether the chat model can ask clarifying questions as a card",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

export const isChatSearchEnabled = flag<boolean, UserEntities>({
  key: "isChatSearchEnabled",
  description:
    "Controls whether the chat model can search and read the user's past chats",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

export const isAnswerStepsEnabled = flag<boolean, UserEntities>({
  key: "isAnswerStepsEnabled",
  description:
    "Shows thoughts and steps of an answer as one compact line with a window",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

// Stays after the launch as an emergency switch: the titles are a beta.
export const isClaudeThoughtTitlesEnabled = flag<boolean, UserEntities>({
  key: "isClaudeThoughtTitlesEnabled",
  description: "Asks Claude for short titles of its thoughts",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

// The window in the chat that offers a subscription or a top-up with its price.
export const isPaywallEnabled = flag<boolean, UserEntities>({
  key: "isPaywallEnabled",
  description: "Shows the payment window with prices in the chat",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

// The offer of a discount in the window that cancels a subscription. It hides
// the offer and refuses a new acceptance, and nothing else: a discount already
// taken is shown and charged whatever the value.
export const isRetentionDiscountEnabled = flag<boolean, UserEntities>({
  key: "isRetentionDiscountEnabled",
  description: "Offers a discount to a user who is cancelling a subscription",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

// GIPITI's letters after an address is confirmed: sending them, the consent
// checkbox, the chat banner and the row in the account. Unsubscribing works
// whatever the value.
//
// No `defaultValue`, on purpose, as at `isNewLandingEnabled`: the job that sends
// the letters has to tell a failed read from "off". Read it through
// `server/http/read-lifecycle-emails-flag.ts`, which counts a failure as off
// for the screens.
export const isLifecycleEmailsEnabled = flag<boolean, UserEntities>({
  key: "isLifecycleEmailsEnabled",
  description: "Sends GIPITI's letters and shows the consent to them",
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

// The page of the Android app (`/app`), its downloads and the links to them.
export const isAppPageEnabled = flag<boolean, UserEntities>({
  key: "isAppPageEnabled",
  description: "Shows the page of the Android app and gives out its file",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

/** For the visitor of this request. A flag that cannot be read counts as off. */
export const readAppPageFlag = async (): Promise<boolean> => {
  try {
    return await isAppPageEnabled();
  } catch (error) {
    console.error(
      "[app-page] Could not evaluate the isAppPageEnabled flag",
      error
    );

    return false;
  }
};

/**
 * For what no particular user asks: `/config`, the sitemap, the Markdown view.
 * It is given a request of its own, without headers, so that a cached answer
 * stays cached: without one the library reads `next/headers`.
 */
export const isAppPageOnForEveryone = async (): Promise<boolean> => {
  try {
    return await isAppPageEnabled.run({
      identify: {},
      request: { headers: {}, cookies: {} } as NonNullable<
        Parameters<typeof isAppPageEnabled.run>[0]["request"]
      >,
    });
  } catch (error) {
    console.error(
      "[app-page] Could not evaluate the isAppPageEnabled flag",
      error
    );

    return false;
  }
};

const defineIntegrationFlag = (key: string, serviceName: string) =>
  flag<boolean, UserEntities>({
    key,
    description: `Controls whether ${serviceName} can be connected and used`,
    // Fail closed: allowlist the owner first, then roll out.
    defaultValue: false,
    options: [
      { value: false, label: "Off" },
      { value: true, label: "On" },
    ],
    identify: identifyUser,
    adapter: vercelAdapter(),
  });

/** One switch per service: a provider without a flag does not typecheck. */
export const INTEGRATION_FLAGS = {
  gmail: defineIntegrationFlag("isGmailIntegrationEnabled", "Gmail"),
  google_calendar: defineIntegrationFlag(
    "isGoogleCalendarIntegrationEnabled",
    "Google Calendar"
  ),
  linear: defineIntegrationFlag("isLinearIntegrationEnabled", "Linear"),
  yougile: defineIntegrationFlag("isYougileIntegrationEnabled", "YouGile"),
  kaiten: defineIntegrationFlag("isKaitenIntegrationEnabled", "Kaiten"),
  planfix: defineIntegrationFlag("isPlanfixIntegrationEnabled", "Planfix"),
  bitrix24: defineIntegrationFlag("isBitrix24IntegrationEnabled", "Bitrix24"),
  mpstats: defineIntegrationFlag("isMpstatsIntegrationEnabled", "MPStats"),
  yandex_disk: defineIntegrationFlag(
    "isYandexDiskIntegrationEnabled",
    "Yandex Disk"
  ),
} satisfies Record<
  IntegrationProviderId,
  ReturnType<typeof defineIntegrationFlag>
>;
