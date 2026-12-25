import { cn } from "@/lib/utils";
import { resolveSwatchClass } from "@/lib/utils/swatch";

import { getFirstLetter } from "./model/first-letter";

const SIZES = {
  dot: {
    box: "size-4 rounded-[5px]",
    frame: "inset-[3px] rounded-[2px] border-ink/50",
  },
  sm: {
    box: "size-10 rounded-[11px] text-base",
    frame: "inset-[5px] rounded-[7px]",
  },
  md: {
    box: "size-11 rounded-[12px] text-lg",
    frame: "inset-[5px] rounded-[8px]",
  },
  lg: {
    box: "size-[84px] rounded-[23px] text-[34px]",
    frame: "inset-[10px] rounded-[14px]",
  },
  xl: {
    box: "size-[104px] rounded-[28px] text-[42px]",
    frame: "inset-3 rounded-[17px]",
  },
} as const;

type ProjectTileProps = {
  size: keyof typeof SIZES;
  swatch: string | null | undefined;
  /** Picks the colour of a project that has none of its own. */
  projectId: string;
  /** The name whose first letter is drawn; a dot-sized tile draws none. */
  name?: string;
  letter?: string;
  className?: string;
};

/** A project's colour with a thin inner frame and the first letter of its name. */
export function ProjectTile({
  size,
  swatch,
  projectId,
  name,
  letter,
  className,
}: ProjectTileProps) {
  const sizing = SIZES[size];
  const shown = letter ?? (name === undefined ? null : getFirstLetter(name));

  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex shrink-0 items-center justify-center font-medium text-ink leading-none",
        resolveSwatchClass(swatch, projectId),
        sizing.box,
        className
      )}
    >
      <span
        className={cn("absolute border-[1.3px] border-ink/30", sizing.frame)}
      />
      {shown}
    </span>
  );
}
