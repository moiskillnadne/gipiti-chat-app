"use client";

import { List } from "lucide-react";
import { useTranslations } from "@/lib/i18n/translate";
import { SettingsGroup } from "../../_components/settings-group";
import { SettingsRow } from "../../_components/settings-row";
import { useSpendingMonth } from "./use-spending-month";

const OPERATIONS_HREF = "/account/spending/operations";

/** The way to «Все операции»; it carries the month to come back to. */
export function OperationsLink() {
  const t = useTranslations("account.spending");
  const { month, currentMonth } = useSpendingMonth();
  const query = month === currentMonth ? "" : `?month=${month}`;

  return (
    <SettingsGroup>
      <SettingsRow
        action={{ href: `${OPERATIONS_HREF}${query}` }}
        description={t("operationsDescription")}
        icon={<List />}
        label={t("operationsTitle")}
      />
    </SettingsGroup>
  );
}
