import { Suspense } from "react";
import { checkApiKeysFlag } from "@/app/api-keys/_lib/check-api-keys-flag";
import { getTranslations } from "@/lib/i18n/translate";
import { SectionHeader } from "../../_components/section-header";
import { loadSpendingMinorUnits } from "../_lib/load-spending-minor-units";
import { OperationsLink } from "./operations-link";
import { SpendingSection } from "./spending-section";

/** The section as `/account/spending` and a desktop `/account` show it. */
export async function SpendingView({
  userId,
  headingLevel,
}: {
  userId: string;
  /** `h2` where the page already has its `h1`. */
  headingLevel?: "h1" | "h2";
}) {
  const [isApiFilterEnabled, minorUnits] = await Promise.all([
    checkApiKeysFlag(),
    loadSpendingMinorUnits(userId),
  ]);
  const t = await getTranslations("account.spending");

  return (
    <div className="relative flex flex-col gap-5 lg:gap-7">
      <SectionHeader headingLevel={headingLevel} title={t("title")} />
      <Suspense fallback={null}>
        <SpendingSection
          isApiFilterEnabled={isApiFilterEnabled}
          minorUnits={minorUnits}
        />
        <OperationsLink />
      </Suspense>
    </div>
  );
}
