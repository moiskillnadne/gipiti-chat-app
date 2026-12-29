import type { ProjectDto } from "@/client/shared/api/types";
import { NameTooltip } from "@/components/ui/name-tooltip";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { resolveSwatchClass } from "@/lib/utils/swatch";

/**
 * The project's colour beside a chat of the history. It stands first in the
 * row's markup and is drawn last, because the row truncates its last `span`.
 */
export function ChatProjectMark({ project }: { project: ProjectDto }) {
  const t = useTranslations("chat.sidebar");

  return (
    <NameTooltip name={project.name}>
      <span
        className="order-last ml-auto flex shrink-0 items-center"
        data-testid="chat-project-mark"
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex size-3 items-center justify-center rounded-full",
            resolveSwatchClass(project.swatch, project.id)
          )}
        >
          <span className="size-1.5 rounded-full border border-ink/50" />
        </span>
        <span className="sr-only">
          {t("projectMark", { name: project.name })}
        </span>
      </span>
    </NameTooltip>
  );
}
