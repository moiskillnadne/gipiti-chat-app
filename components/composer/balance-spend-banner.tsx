"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { track } from "@/client/shared/analytics/analytics";
import type {
  SpendBannerOffer,
  SpendThreshold,
} from "@/hooks/use-spend-banner";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

const WARN_THRESHOLD: SpendThreshold = 75;

/** The link of either banner. */
const LINK_CLASS =
  "shrink-0 whitespace-nowrap font-medium text-[13.5px] text-ink underline decoration-rule-strong underline-offset-[3px] transition-colors duration-fast ease-canon hover:decoration-ink";

const trackClick = (): void =>
  track("paywall_cta_clicked", { surface: "spend_banner" });

type BalanceSpendBannerProps = {
  percent: number;
  /** Null only for an empty balance below the first threshold. */
  threshold: SpendThreshold | null;
  onDismiss: () => void;
  /** Set for an account that may see the payment window: the link opens it. */
  offer: SpendBannerOffer | null;
};

/**
 * Unobtrusive notice seam-joined to the top edge of the composer (design
 * variant C). Neutral citrus tint at 50%, warning amber at 75%. Presentational
 * only — visibility, thresholds, and dismissal live in `useSpendBanner`.
 */
export const BalanceSpendBanner = ({
  percent,
  threshold,
  onDismiss,
  offer,
}: BalanceSpendBannerProps) => {
  const t = useTranslations("chat.spendBanner");
  const tOffer = useTranslations("paywall.banner");
  const isOver = offer?.isOver === true;
  const isWarning =
    isOver || (threshold !== null && threshold >= WARN_THRESHOLD);

  return (
    <output
      className={cn(
        "flex items-center gap-3 rounded-t-[26px] border border-rule border-b-0 px-4 py-3 md:rounded-t-[20px]",
        isWarning ? "bg-warn-soft" : "bg-citrus-soft"
      )}
    >
      {/* The link drops onto its own line when the caption would not fit
          beside it; the dismiss button stays outside, on the first line. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        {!isOver && (
          <span
            className={cn(
              "inline-flex shrink-0 items-center rounded-[6px] px-[9px] py-[5px] font-mono font-semibold text-[13px] tabular-nums tracking-[-0.02em]",
              isWarning ? "bg-warn-ink text-paper" : "bg-citrus text-ink"
            )}
          >
            {percent}%
          </span>
        )}

        <span className="min-w-0 flex-auto text-[13.5px] text-ink-2 leading-snug">
          {isOver ? tOffer("over") : t("caption")}
        </span>

        {offer ? (
          <button
            className={cn(LINK_CLASS, isOver && "whitespace-normal text-left")}
            onClick={() => {
              trackClick();
              offer.open();
            }}
            type="button"
          >
            {tOffer(isOver ? "subscribeOrTopup" : "subscribe", {
              price: offer.price,
              per: offer.per,
            })}
          </button>
        ) : (
          <Link className={LINK_CLASS} href="/account" onClick={trackClick}>
            {t("cta")}
          </Link>
        )}
      </span>

      {!isOver && (
        <button
          aria-label={t("close")}
          className="inline-flex size-[26px] shrink-0 items-center justify-center rounded-[6px] text-ink-3 transition-colors duration-fast ease-canon hover:bg-paper-3 hover:text-ink"
          onClick={onDismiss}
          type="button"
        >
          <X size={14} strokeWidth={2.2} />
        </button>
      )}
    </output>
  );
};
