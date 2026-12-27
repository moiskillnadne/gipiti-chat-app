import { formatMonthName } from "@/app/account/api-keys/_lib/format-key-dates";
import {
  isKeyEditable,
  resolveAccessView,
} from "@/app/account/api-keys/_lib/key-view";
import type { ApiKeyListDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import { formatExactMoney } from "../../_lib/format-exact-money";
import { buildKeyRow } from "../_lib/build-key-row";
import { InactiveKeys } from "./inactive-keys";
import { KeyRows } from "./key-rows";

/** The active keys as a card, the rest folded under it. */
export function ActiveKeys({
  list,
  minorUnits,
  now,
  onOpen,
}: {
  list: ApiKeyListDto;
  minorUnits: number;
  now: Date;
  onOpen: (keyId: string, opener: HTMLElement) => void;
}) {
  const t = useTranslations("account.apiKeys");
  const rows = list.items
    .filter(isKeyEditable)
    .map((apiKey) => buildKeyRow(apiKey, minorUnits, t));
  const spent = list.summary.spentThisMonth;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-baseline justify-between gap-2 px-4 text-ink-3 text-sm">
        <span>{t("activeTitle")}</span>
        {resolveAccessView(list.access.state) === "available" && (
          <span className="tabular-nums">
            {t("activeMeta", {
              active: list.summary.activeCount,
              max: list.limits.maxKeys,
            })}
          </span>
        )}
      </h2>
      {rows.length > 0 ? (
        <KeyRows onOpen={onOpen} rows={rows} />
      ) : (
        <p className="rounded-[16px] border border-rule bg-card p-4 text-[15px] text-ink-2">
          {t("noActive")}
        </p>
      )}
      {spent && (
        <p className="px-4 text-[13px] text-ink-3 leading-[1.45]">
          {t("note", {
            month: formatMonthName(now),
            // The amount and its sign never part at a line end.
            total: formatExactMoney(
              spent.amountMinor,
              spent.currencyCode,
              minorUnits
            ).replaceAll(" ", "\u00a0"),
          })}
        </p>
      )}
    </section>
  );
}

export function RevokedKeys({
  list,
  minorUnits,
  onOpen,
}: {
  list: ApiKeyListDto;
  minorUnits: number;
  onOpen: (keyId: string, opener: HTMLElement) => void;
}) {
  const t = useTranslations("account.apiKeys");
  const rows = list.items
    .filter((apiKey) => !isKeyEditable(apiKey))
    .map((apiKey) => buildKeyRow(apiKey, minorUnits, t));

  return rows.length > 0 ? <InactiveKeys onOpen={onOpen} rows={rows} /> : null;
}
