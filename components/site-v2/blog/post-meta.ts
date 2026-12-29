import { formatRussianDate } from "@/lib/blog/format";
import type { BlogPostMeta } from "@/lib/blog/types";

type PostMetaLabels = {
  reading: string;
  /** Given by the article only: the lists show the publication date. */
  updated?: string;
};

/** "3 июля 2026 · Обновлено 28 ноября 2026 · 4 мин чтения", as the old pages. */
export const formatPostMeta = (
  { frontmatter, readingTimeMinutes }: BlogPostMeta,
  labels: PostMetaLabels
): string => {
  const { date, updated } = frontmatter;

  return [
    formatRussianDate(date),
    labels.updated && updated && updated !== date
      ? `${labels.updated} ${formatRussianDate(updated)}`
      : null,
    `${readingTimeMinutes} ${labels.reading}`,
  ]
    .filter(Boolean)
    .join(" · ");
};
