import type { IntegrationDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";

/**
 * What the disconnect dialog says. `t` reads the `integrations` namespace.
 * Where the access outlives our copy, the user is told how it ends.
 */
export const buildDisconnectText = (
  t: TranslateFn,
  leaving: IntegrationDto | null
): string => {
  const text = t("disconnectText");

  switch (leaving?.accessAfterDisconnect) {
    case "kept":
      return `${text} ${t("disconnectKeptText", { name: leaving.name })}`;
    case "kept_until_other_disconnected":
      return `${text} ${t("disconnectSharedText")}`;
    default:
      return text;
  }
};
