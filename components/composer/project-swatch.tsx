import type { ProjectDto } from "@/client/shared/api/types";
import { cn } from "@/lib/utils";
import { resolveSwatchClass } from "@/lib/utils/swatch";

/** The project's colour. */
export function ProjectSwatch({
  project,
  className,
}: {
  project: ProjectDto;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-4 flex-none rounded-[5px]",
        resolveSwatchClass(project.swatch, project.id),
        className
      )}
    />
  );
}
