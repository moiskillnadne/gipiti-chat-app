"use client";

import { Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { track } from "@/client/shared/analytics/analytics";
import { toast } from "@/components/toast";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { buildShareLinks, type ShareLink } from "../_lib/build-share-links";

const BUTTON_CLASS =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-[12px] border border-rule-strong bg-card px-[18px] font-medium text-[15px] text-ink hover:border-ink motion-safe:transition-colors";

const IGNORED_SHARE_ERRORS: ReadonlySet<string> = new Set([
  "AbortError",
  "InvalidStateError",
]);

const openNativeShare = async (
  data: ShareData,
  failureText: string
): Promise<void> => {
  try {
    await navigator.share(data);
    track("referral_link_shared", { channel: "system" });
  } catch (error) {
    // The visitor closed the sheet, or one is already open: not a failure.
    if (error instanceof Error && IGNORED_SHARE_ERRORS.has(error.name)) {
      return;
    }
    toast({ type: "error", description: failureText });
  }
};

function ShareLinkButton({ channel, href }: ShareLink) {
  const t = useTranslations("account.invite.share");
  const isExternal = channel !== "email";

  return (
    <a
      // The address holds the code, so Metrika must not record the click's URL.
      className={cn(BUTTON_CLASS, "ym-disable-tracklink")}
      href={href}
      onClick={() => track("referral_link_shared", { channel })}
      rel={isExternal ? "noopener noreferrer" : undefined}
      target={isExternal ? "_blank" : undefined}
    >
      {t(channel)}
    </a>
  );
}

/**
 * A phone has the system's share sheet; a desktop has three links. A browser
 * without the sheet gets the links at any width.
 */
export function ShareActions({
  link,
  percent,
}: {
  link: string;
  percent: number;
}) {
  const t = useTranslations("account.invite.share");
  // Assumed until the browser answers, so that the server's markup matches.
  const [hasNativeShare, setHasNativeShare] = useState(true);
  useEffect(() => {
    setHasNativeShare(typeof navigator.share === "function");
  }, []);
  const text = t("text", { percent });
  const links = buildShareLinks({
    link,
    text,
    emailSubject: t("emailSubject"),
  });

  return (
    <>
      {hasNativeShare && (
        <button
          className={cn(BUTTON_CLASS, "w-full lg:hidden")}
          onClick={() => openNativeShare({ text, url: link }, t("failed"))}
          type="button"
        >
          <Share2 aria-hidden className="size-4" />
          {t("system")}
        </button>
      )}
      <fieldset
        className={cn(
          // ym-hide-content: the addresses of the links hold the code.
          "ym-hide-content flex-wrap gap-2",
          hasNativeShare ? "hidden lg:flex" : "flex"
        )}
      >
        <legend className="sr-only">{t("groupLabel")}</legend>
        {links.map((shareLink) => (
          <ShareLinkButton key={shareLink.channel} {...shareLink} />
        ))}
      </fieldset>
    </>
  );
}
