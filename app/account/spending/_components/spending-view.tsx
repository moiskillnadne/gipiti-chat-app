import { List } from "lucide-react";
import { Suspense } from "react";
import { checkApiKeysFlag } from "@/app/api-keys/_lib/check-api-keys-flag";
import { getTranslations } from "@/lib/i18n/translate";
import { SectionHeader } from "../../_components/section-header";
import { SettingsGroup } from "../../_components/settings-group";
import { SettingsRow } from "../../_components/settings-row";
import { loadSpendingMinorUnits } from "../_lib/load-spending-minor-units";
import { SpendingSection } from "./spending-section";

const OPERATIONS_HREF = "/account/spending/operations";

/** The section as `/account/spending` and a desktop `/account` show it. */
export async function SpendingView({ userId }: { userId: string }) {
  const [isApiFilterEnabled, minorUnits] = await Promise.all([
    checkApiKeysFlag(),
    loadSpendingMinorUnits(userId),
  ]);
  const t = await getTranslations("account.spending");

  return (
    <div className="relative flex flex-col gap-5 lg:gap-7">
      <SectionHeader title={t("title")} />
      <Suspense fallback={null}>
        <SpendingSection
          isApiFilterEnabled={isApiFilterEnabled}
          minorUnits={minorUnits}
        />
      </Suspense>
      <SettingsGroup>
        <SettingsRow
          action={{ href: OPERATIONS_HREF }}
          description={t("operationsDescription")}
          icon={<List />}
          label={t("operationsTitle")}
        />
      </SettingsGroup>
    </div>
  );
}
