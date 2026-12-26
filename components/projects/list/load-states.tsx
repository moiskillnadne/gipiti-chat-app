"use client";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from "@/lib/i18n/translate";

const SKELETON_ROWS = ["first", "second", "third"] as const;

export function ListSkeleton() {
  const t = useTranslations("projects.redesign");

  return (
    <output
      aria-label={t("loading")}
      className="flex flex-col gap-3 px-4 pt-3 md:px-0"
    >
      {SKELETON_ROWS.map((row) => (
        <Skeleton className="h-16 w-full rounded-[12px]" key={row} />
      ))}
    </output>
  );
}

type LoadErrorProps = {
  message: string;
  onRetry: () => void;
};

export function LoadError({ message, onRetry }: LoadErrorProps) {
  const t = useTranslations("projects.redesign");

  return (
    <div
      className="flex flex-col items-center gap-3 px-4 py-10 text-center"
      role="alert"
    >
      <p className="text-ink-2 text-sm">{message}</p>
      <Button className="h-11" onClick={onRetry} variant="outline">
        {t("retry")}
      </Button>
    </div>
  );
}
