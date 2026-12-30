"use client";

import { useState } from "react";

import { useAreExternalImagesBlocked } from "@/contexts/external-images-context";
import { useTranslations } from "@/lib/i18n/translate";
import type { StepSites } from "@/lib/messages/answer-steps/assign-sites";

import { SiteIcon } from "./site-icon";

const CHIP_CLASS_NAME =
  "inline-flex min-h-7 pointer-coarse:min-h-11 max-md:min-h-11 max-w-full items-center gap-1.5 rounded-full border border-rule bg-white px-2.5 text-[13px] text-ink-2 hover:border-rule-strong hover:text-ink";

/** The sites a step was the first to find, as links. */
export function StepSiteList({
  sites,
  hasRepeatNote,
}: {
  sites: StepSites;
  hasRepeatNote: boolean;
}) {
  const t = useTranslations("chat.answerSteps");
  const areExternalImagesBlocked = useAreExternalImagesBlocked();
  const [isAllShown, setIsAllShown] = useState(false);
  const { visibleSites, hiddenSites, repeatedCount } = sites;
  const shown = isAllShown ? [...visibleSites, ...hiddenSites] : visibleSites;
  const hasMore = !isAllShown && hiddenSites.length > 0;
  const hasNote = hasRepeatNote && repeatedCount > 0;

  if (shown.length === 0 && !hasNote) {
    return null;
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {shown.map((site) => (
        <a
          className={CHIP_CLASS_NAME}
          href={site.url}
          key={site.domain}
          rel="noopener noreferrer"
          target="_blank"
        >
          {!areExternalImagesBlocked && <SiteIcon site={site} />}
          <span className="truncate">{site.displayDomain}</span>
        </a>
      ))}
      {hasMore && (
        <button
          className={`${CHIP_CLASS_NAME} cursor-pointer`}
          onClick={() => setIsAllShown(true)}
          type="button"
        >
          {t("window.moreSites", { count: hiddenSites.length })}
        </button>
      )}
      {hasNote && (
        <p className="w-full text-ink-3 text-xs">
          {t("window.sitesAbove", { count: repeatedCount })}
        </p>
      )}
    </div>
  );
}
