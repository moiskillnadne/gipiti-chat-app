import { checkApiKeysFlag } from "@/app/api-keys/_lib/check-api-keys-flag";
import { getTranslations } from "@/lib/i18n/translate";
import { SectionHeader } from "../../_components/section-header";
import { requireAccountAccess } from "../../_lib/require-account-access";
import { loadSpendingMinorUnits } from "../_lib/load-spending-minor-units";
import { parseMonthParam, toMoscowMonth } from "../_lib/month";
import { OperationsList } from "./_components/operations-list";

const SPENDING_HREF = "/account/spending";

/** «Расходы» on the month the reader came from. */
const buildBackHref = (month: string | undefined): string => {
  const currentMonth = toMoscowMonth(new Date());
  const shown = parseMonthParam(month ?? null, currentMonth);

  return shown === currentMonth
    ? SPENDING_HREF
    : `${SPENDING_HREF}?month=${shown}`;
};

export default async function OperationsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const { user } = await requireAccountAccess();
  const { month } = await searchParams;
  const [isApiFilterEnabled, minorUnits] = await Promise.all([
    checkApiKeysFlag(),
    loadSpendingMinorUnits(user.id),
  ]);
  const t = await getTranslations("account.operations");
  const tSpending = await getTranslations("account.spending");

  return (
    <div className="flex flex-col gap-5 lg:gap-7">
      <SectionHeader
        back={{
          href: buildBackHref(month),
          label: t("back"),
          parent: tSpending("title"),
        }}
        title={t("title")}
      />
      <OperationsList
        isApiFilterEnabled={isApiFilterEnabled}
        minorUnits={minorUnits}
      />
    </div>
  );
}
