import { vercelAdapter } from "@flags-sdk/vercel";
import type { ReadonlyHeaders } from "flags";
import { dedupe, flag } from "flags/next";
import { getToken } from "next-auth/jwt";
import { isDevelopmentEnvironment } from "@/server/env";
import { getAuthSecret } from "@/server/modules/auth/secret";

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

export const isVoiceInputEnabled = flag<boolean, UserEntities>({
  key: "isVoiceInputEnabled",
  description:
    "Controls whether live voice dictation is available in the composer",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

export const isIntegrationsEnabled = flag<boolean, UserEntities>({
  key: "isIntegrationsEnabled",
  description:
    "Controls whether Gmail, Google Calendar and Linear can be connected",
  // Fail closed: allowlist the owner first, then roll out.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

export const isAccountRedesignEnabled = flag<boolean, UserEntities>({
  key: "isAccountRedesignEnabled",
  description: "Controls whether the new account area at /account is available",
  // Fail closed: the old pages stay the only account until the owner allowlists a user.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});

export const isMemoryEnabled = flag<boolean, UserEntities>({
  key: "isMemoryEnabled",
  description:
    "Controls whether GIPITI reads ordinary and project chats into memory",
  // Fail closed: nothing is read until the owner allowlists a user.
  defaultValue: false,
  options: [
    { value: false, label: "Off" },
    { value: true, label: "On" },
  ],
  identify: identifyUser,
  adapter: vercelAdapter(),
});
