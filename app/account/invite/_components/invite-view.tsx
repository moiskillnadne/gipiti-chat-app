import type { ReferralSummaryDto } from "@/client/shared/api/types";
import { VERIFY_EMAIL_PATH } from "@/lib/auth/verify-email-path";
import { formatCurrency } from "@/lib/billing/money";
import { useTranslations } from "@/lib/i18n/translate";
import { ActionLink } from "../../_components/access-links";
import { FriendList } from "./friend-list";
import { InviteLinkCard } from "./invite-link-card";
import { InviteTotals } from "./invite-totals";

/** The link card, or why this account has no link yet. */
function LinkBlock({ summary }: { summary: ReferralSummaryDto }) {
  const t = useTranslations("account.invite");
  const { access, link, terms } = summary;

  if (link) {
    return <InviteLinkCard link={link} percent={terms.percent} />;
  }

  const isUnverified = access.state === "email_not_verified";

  return (
    <div className="flex flex-col items-start gap-3 rounded-[16px] border border-rule bg-card p-4">
      <p className="text-[15px] leading-normal">
        {t(isUnverified ? "unverified.body" : "unavailable")}
      </p>
      {isUnverified && (
        <ActionLink
          href={VERIFY_EMAIL_PATH}
          isPrimary
          label={t("unverified.action")}
        />
      )}
    </div>
  );
}

export function InviteView({ summary }: { summary: ReferralSummaryDto }) {
  const t = useTranslations("account.invite");
  const { terms, earned, pending, friends } = summary;
  const { percent, holdDays } = terms;
  const max = formatCurrency(terms.max.amountMinor, terms.max.currencyCode);
  const minPayment = formatCurrency(
    terms.minPayment.amountMinor,
    terms.minPayment.currencyCode
  );

  return (
    <>
      <div className="flex flex-col gap-2">
        <h2 className="text-balance font-medium text-xl">
          {t("heading", { percent })}
        </h2>
        <p className="text-[15px] text-ink-2 leading-normal">
          {t("lede", { percent, max })}
        </p>
      </div>
      <LinkBlock summary={summary} />
      <InviteTotals earned={earned} holdDays={holdDays} pending={pending} />
      <FriendList friends={friends} />
      <p className="px-4 text-ink-3 text-sm leading-normal">
        {t("rules", {
          minPayment,
          days: holdDays,
          limit: terms.monthlyFriendLimit,
        })}
      </p>
    </>
  );
}
