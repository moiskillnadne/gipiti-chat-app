"use client";

import { BadgePercent, X } from "lucide-react";
import type { ReactNode } from "react";
import { buildOfferCard } from "@/app/account/subscription/_lib/offer-texts";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { buildActionClass } from "../../_components/access-links";
import type { CancelDialogData, CancelOffer } from "./manage-types";

/** Both buttons look the same: neither choice is preselected. */
const BUTTON_CLASS = cn(
  buildActionClass(false),
  "mt-auto h-12 w-full cursor-pointer text-[15px] disabled:cursor-default disabled:opacity-60"
);

function OptionCard({
  icon,
  title,
  lines,
  children,
}: {
  icon: ReactNode;
  title: string;
  lines: string[];
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 rounded-[16px] border border-rule bg-card p-4">
      <h3 className="flex items-center gap-2 font-medium text-[17px] text-ink [&_svg]:size-5 [&_svg]:shrink-0">
        {icon}
        {title}
      </h3>
      <ul className="flex flex-col gap-2 text-ink-2 text-sm leading-[1.45]">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {children}
    </section>
  );
}

/** Two cards of equal weight, the cancel first. */
export function RetentionChoice({
  data,
  offer,
  busy,
  hasCancelError,
  onCancel,
  onAccept,
}: {
  data: CancelDialogData;
  offer: CancelOffer;
  busy: "accept" | "cancel" | null;
  hasCancelError: boolean;
  onCancel: () => void;
  onAccept: () => void;
}) {
  const t = useTranslations("account.subscription.discount");
  const tCancel = useTranslations("auth.subscription.manage.cancel");
  const card = buildOfferCard(offer, t);
  const cancelLines = [
    t("cancelNoCharges"),
    t("cancelAccess", { date: data.dateShort }),
    t("cancelBurn", { amount: data.subAmount, date: data.dateShort }),
    ...(data.topupAmount === null
      ? []
      : [t("cancelKeep", { amount: data.topupAmount })]),
  ];

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <OptionCard
        icon={<X aria-hidden />}
        lines={cancelLines}
        title={t("cancelTitle")}
      >
        {hasCancelError && (
          <p className="text-danger-ink text-sm" role="alert">
            {tCancel("error")}
          </p>
        )}
        <button
          className={BUTTON_CLASS}
          disabled={busy !== null}
          onClick={onCancel}
          type="button"
        >
          {busy === "cancel" ? tCancel("cancelling") : t("cancelButton")}
        </button>
      </OptionCard>
      <OptionCard
        icon={<BadgePercent aria-hidden />}
        lines={card.lines}
        title={card.title}
      >
        <button
          className={BUTTON_CLASS}
          disabled={busy !== null}
          onClick={onAccept}
          type="button"
        >
          {busy === "accept" ? t("taking") : t("take")}
        </button>
      </OptionCard>
    </div>
  );
}
