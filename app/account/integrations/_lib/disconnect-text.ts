import type { IntegrationDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";

/**
 * What the disconnect dialog says. `t` reads the `integrations` namespace.
 * For a service whose access outlives our copy, the user is told so.
 */
export const buildDisconnectText = (
  t: TranslateFn,
  leaving: IntegrationDto | null
): string => {
  const text = t("disconnectText");

  return leaving?.isAccessKeptAfterDisconnect
    ? `${text} ${t("disconnectKeptText", { name: leaving.name })}`
    : text;
};
