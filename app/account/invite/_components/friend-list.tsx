import type { ReferralFriendDto } from "@/client/shared/api/types";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { SettingsGroup } from "../../_components/settings-group";
import { buildFriendRows, type FriendRow } from "../_lib/build-friend-rows";

function Friend({ title, detail, amountText, isCredit }: FriendRow) {
  return (
    <li className="pl-4 [&:last-child>div]:border-b-0">
      <div className="flex min-h-14 items-center gap-2.5 border-rule border-b py-2 pr-4">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-base leading-[1.3]">{title}</span>
          {detail && (
            <span className="text-[13px] text-ink-3 leading-[1.4]">
              {detail}
            </span>
          )}
        </div>
        {amountText && (
          <span
            className={cn(
              "whitespace-nowrap text-[15px] tabular-nums",
              isCredit ? "text-success-ink" : "text-ink-3"
            )}
          >
            {amountText}
          </span>
        )}
      </div>
    </li>
  );
}

export function FriendList({ friends }: { friends: ReferralFriendDto[] }) {
  const t = useTranslations("account.invite");
  const rows = buildFriendRows(friends, { t, now: new Date() });

  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-4 text-ink-3 text-sm">{t("friendsTitle")}</h2>
      {rows.length === 0 ? (
        <p className="rounded-[16px] border border-rule bg-card p-4 text-[15px] text-ink-3 leading-normal">
          {t("empty")}
        </p>
      ) : (
        <SettingsGroup>
          {rows.map(({ key, ...row }) => (
            <Friend {...row} key={key} />
          ))}
        </SettingsGroup>
      )}
    </section>
  );
}
