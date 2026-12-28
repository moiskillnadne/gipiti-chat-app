"use client";

import { Check, Copy } from "lucide-react";
import { track } from "@/client/shared/analytics/analytics";
import { useCopyToClipboard } from "@/components/api-docs/use-copy-to-clipboard";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";
import { ShareActions } from "./share-actions";

const URL_SCHEME = /^https?:\/\//;
const CODE_PREFIX = "/i/";

/** The caller's link with the ways to hand it on. */
export function InviteLinkCard({
  link,
  percent,
}: {
  link: string;
  percent: number;
}) {
  const t = useTranslations("account.invite.link");
  const { isCopied, copy } = useCopyToClipboard();

  const handleCopy = async (): Promise<void> => {
    if (await copy(link)) {
      track("referral_link_copied");
      return;
    }
    toast({ type: "error", description: t("copyFailed") });
  };

  const Icon = isCopied ? Check : Copy;
  const [site, code] = link.replace(URL_SCHEME, "").split(CODE_PREFIX);

  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-rule bg-card p-4">
      <div className="flex items-center gap-2 rounded-[12px] bg-paper-2 py-1 pr-1 pl-3.5">
        {/* Outside the link's element: a manual copy takes the link alone. */}
        <span className="sr-only">{t("label")}: </span>
        <span
          className="ym-hide-content min-w-0 flex-1 select-all text-[15px] [overflow-wrap:anywhere] lg:text-base"
          data-testid="referral-link"
        >
          {site}
          {CODE_PREFIX}
          {/* A narrow phone breaks here, not inside the code. */}
          <wbr />
          {code}
        </span>
        <button
          // A fixed name: the live region below says that it was copied, once.
          aria-label={t("copy")}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[12px] bg-ink px-3.5 font-medium text-[15px] text-paper hover:bg-ink-2"
          onClick={handleCopy}
          type="button"
        >
          <Icon aria-hidden className="size-4" />
          {isCopied ? t("copied") : t("copy")}
        </button>
      </div>
      <span aria-live="polite" className="sr-only">
        {isCopied ? t("copied") : ""}
      </span>
      <ShareActions link={link} percent={percent} />
    </div>
  );
}
