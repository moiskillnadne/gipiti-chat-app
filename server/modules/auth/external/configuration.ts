import {
  isAppExternalSignInEnabled,
  isVkSignInEnabled,
  isYandexSignInEnabled,
} from "@/server/flags";
import type { ServiceCredentials } from "@/server/modules/auth/external/external-service";
import {
  EXTERNAL_PROVIDER_IDS,
  type ExternalProviderId,
} from "@/server/modules/auth/external/provider-id";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";
import { isSealingConfigured } from "@/server/modules/integrations/sealed-secret";

const FLAGS: Record<ExternalProviderId, () => Promise<boolean>> = {
  yandex: () => isYandexSignInEnabled(),
  vk: () => isVkSignInEnabled(),
};

export const getSignInRedirectUri = (provider: ExternalProviderId): string =>
  `${getAppOrigin()}/api/sign-in/${provider}/callback`;

const reportedVariables = new Set<string>();

/** Names the variable that is missing, once per server instance. */
const reportMissing = (variable: string): null => {
  if (!reportedVariables.has(variable)) {
    reportedVariables.add(variable);
    console.error(`[external-sign-in] ${variable} is not set`);
  }

  return null;
};

const readVariable = (name: string): string | null =>
  process.env[name]?.trim() || reportMissing(name);

/** The application's keys at the service, or null when one is missing. */
export const getServiceCredentials = (
  provider: ExternalProviderId
): ServiceCredentials | null => {
  if (provider === "vk") {
    const clientId = readVariable("VK_ID_CLIENT_ID");

    return clientId ? { clientId } : null;
  }

  const clientId = readVariable("YANDEX_ID_CLIENT_ID");
  const clientSecret = readVariable("YANDEX_ID_CLIENT_SECRET");

  return clientId && clientSecret ? { clientId, clientSecret } : null;
};

/**
 * Whether a visitor may use the service now: its flag is on, its keys are set
 * and the verifier can be sealed. Never throws; a flag that cannot be read is
 * off.
 */
export const isExternalSignInAvailable = async (
  provider: ExternalProviderId
): Promise<boolean> => {
  try {
    if (!(await FLAGS[provider]())) {
      return false;
    }
  } catch (error) {
    console.error("[external-sign-in] flag read failed", {
      provider,
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }

  if (!getServiceCredentials(provider)) {
    return false;
  }
  if (!isSealingConfigured()) {
    reportMissing("INTEGRATIONS_ENCRYPTION_KEY");

    return false;
  }

  return true;
};

/**
 * Whether the mobile app may sign in through a service, besides the service's
 * own switch. Never throws; a flag that cannot be read is off.
 */
export const isAppSignInAvailable = async (): Promise<boolean> => {
  try {
    return await isAppExternalSignInEnabled();
  } catch (error) {
    console.error("[external-sign-in] flag read failed", {
      flag: "isAppExternalSignInEnabled",
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};

/** For the pages that show the buttons. Never throws. */
export const getAvailableExternalProviders = async (): Promise<
  ExternalProviderId[]
> => {
  const availability = await Promise.all(
    EXTERNAL_PROVIDER_IDS.map(isExternalSignInAvailable)
  );

  return EXTERNAL_PROVIDER_IDS.filter((_, index) => availability[index]);
};
