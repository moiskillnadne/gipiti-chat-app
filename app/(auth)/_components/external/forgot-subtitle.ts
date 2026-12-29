import { getTranslations } from "@/lib/i18n/translate";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

/**
 * With a service on, `/forgot-password` also says that it sets a password for
 * an account that never had one, and what it disconnects.
 */
export const buildForgotSubtitle = async (
  subtitle: string,
  providers: readonly ExternalProviderId[]
): Promise<string> => {
  if (providers.length === 0) {
    return subtitle;
  }
  const t = await getTranslations("auth.external");
  const services = providers
    .map((provider) => t(`services.${provider}`))
    .join(" или ");

  return `${subtitle}. ${t("forgotNote", { services })}`;
};
