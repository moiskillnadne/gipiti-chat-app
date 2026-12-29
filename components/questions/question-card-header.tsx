import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import type { ComponentProps } from "react";

import { useTranslations } from "@/lib/i18n/translate";

type QuestionCardHeaderProps = {
  title: string;
  /** Names the card. */
  titleId: string;
  index: number;
  total: number;
  onMove: (step: -1 | 1) => void;
  onDismiss: () => void;
};

const IconButton = (props: ComponentProps<"button">) => (
  <button
    className="grid size-8 shrink-0 place-items-center rounded-full text-ink-2 transition-colors duration-fast ease-canon hover:bg-paper-2 disabled:opacity-35 disabled:hover:bg-transparent max-md:size-10 [@media(hover:none)]:size-10"
    type="button"
    {...props}
  />
);

export const QuestionCardHeader = ({
  title,
  titleId,
  index,
  total,
  onMove,
  onDismiss,
}: QuestionCardHeaderProps) => {
  const t = useTranslations("chat.questions");

  return (
    <div className="flex min-h-11 shrink-0 items-center gap-2 pt-2.5 pr-2.5 pl-5">
      <p
        className="min-w-0 flex-1 truncate text-[13px] text-ink-3"
        id={titleId}
      >
        {title}
      </p>
      {total > 1 && (
        <div className="flex items-center text-[13px] text-ink-2 tabular-nums">
          <IconButton
            aria-label={t("previous")}
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            <ChevronLeftIcon className="size-4" />
          </IconButton>
          <span aria-live="polite" className="whitespace-nowrap">
            {t("pager", { current: index + 1, total })}
          </span>
          <IconButton
            aria-label={t("next")}
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          >
            <ChevronRightIcon className="size-4" />
          </IconButton>
        </div>
      )}
      <IconButton aria-label={t("close")} onClick={onDismiss}>
        <XIcon className="size-[18px]" />
      </IconButton>
    </div>
  );
};
