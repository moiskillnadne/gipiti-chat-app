import type { IntegrationDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";

/** For a service whose access is revoked somewhere else than in itself. */
const KEPT_ELSEWHERE_KEYS = {
  yandex_disk: "disconnectKeptElsewhere.yandex_disk",
} as const;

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
    case "kept": {
      const { provider, name } = leaving;
      const key = Object.hasOwn(KEPT_ELSEWHERE_KEYS, provider)
        ? KEPT_ELSEWHERE_KEYS[provider as keyof typeof KEPT_ELSEWHERE_KEYS]
        : "disconnectKeptText";

      return `${text} ${t(key, { name })}`;
    }
    case "kept_until_other_disconnected":
      return `${text} ${t("disconnectSharedText")}`;
    default:
      return text;
  }
};
