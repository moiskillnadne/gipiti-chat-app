import Link from "next/link";
import { useTranslations } from "@/lib/i18n/translate";
import type { OfferTexts } from "./paywall-texts";

/** In a new tab: leaving the chat would drop the window. */
export function LegalLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      className="text-ink-2 underline decoration-rule-strong underline-offset-[3px] hover:decoration-ink"
      href={href}
      rel="noopener"
      target="_blank"
    >
      {label}
    </Link>
  );
}

/**
 * What a subscription commits the user to, above the button that starts it.
 * The words are approved by the owner: do not change them without him.
 */
export function PaywallLegal({ texts }: { texts: OfferTexts }) {
  const t = useTranslations("paywall.legal");

  return (
    <div
      className="flex flex-col gap-1 text-[13px] text-ink-3 leading-[18px]"
      data-testid="paywall-legal"
    >
      <p className="text-ink-2">{texts.charge}</p>
      <p className="text-ink-2">{texts.carryOver}</p>
      <p>
        {t("lead")} <LegalLink href="/legal/offer" label={t("offer")} />{" "}
        {t("middle")} <LegalLink href="/legal/privacy" label={t("privacy")} />,{" "}
        <LegalLink href="/legal/requisites" label={t("requisites")} />.
      </p>
    </div>
  );
}
