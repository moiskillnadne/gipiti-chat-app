import { getTranslations } from "@/lib/i18n/translate";
import { HomeNotice } from "./home-notice";

const SUPPORT_HREF = "/legal/support";

/** Why an account refused the new-user bonuses is credited nothing. */
export async function WithheldNotice() {
  const t = await getTranslations(
    "auth.subscription.balance.banner.bonusWithheld"
  );

  return (
    <HomeNotice
      action={{ href: SUPPORT_HREF, label: t("supportLink") }}
      body={t("body")}
      title={t("title")}
      tone="neutral"
    />
  );
}
