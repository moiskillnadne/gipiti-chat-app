import { checkApiKeysFlag } from "@/app/api-keys/_lib/check-api-keys-flag";
import { getTranslations } from "@/lib/i18n/translate";
import { SectionHeader } from "../../_components/section-header";
import { requireAccountAccess } from "../../_lib/require-account-access";
import { loadSpendingMinorUnits } from "../_lib/load-spending-minor-units";
import { OperationsList } from "./_components/operations-list";

const SPENDING_HREF = "/account/spending";

export default async function OperationsPage() {
  const { user } = await requireAccountAccess();
  const [isApiFilterEnabled, minorUnits] = await Promise.all([
    checkApiKeysFlag(),
    loadSpendingMinorUnits(user.id),
  ]);
  const t = await getTranslations("account.operations");

  return (
    <div className="flex flex-col gap-5 lg:gap-7">
      <SectionHeader
        back={{ href: SPENDING_HREF, label: t("back") }}
        title={t("title")}
      />
      <OperationsList
        isApiFilterEnabled={isApiFilterEnabled}
        minorUnits={minorUnits}
      />
    </div>
  );
}
