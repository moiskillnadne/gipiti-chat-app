"use client";

import Image from "next/image";

import type { AnswerSite } from "@/lib/messages/answer-steps/types";
import { cn } from "@/lib/utils";

/** The icon is asked from another site: never where those are blocked. */
export function SiteIcon({
  site,
  className,
}: {
  site: AnswerSite;
  className?: string;
}) {
  return (
    <Image
      alt=""
      className={cn("size-3.5 flex-none rounded-sm", className)}
      height={14}
      src={site.faviconUrl}
      unoptimized
      width={14}
    />
  );
}
