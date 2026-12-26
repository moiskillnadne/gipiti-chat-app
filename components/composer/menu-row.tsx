import { ChevronRight } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { cn } from "@/lib/utils";

type MenuRowProps = Omit<ComponentPropsWithoutRef<"button">, "value"> & {
  icon?: ReactNode;
  label: string;
  hint?: string;
  value?: string;
  /** The row opens another level. */
  hasChevron?: boolean;
  trailing?: ReactNode;
};

/** A row of a desktop menu. */
export function MenuRow({
  icon,
  label,
  hint,
  value,
  hasChevron,
  trailing,
  className,
  ...rest
}: MenuRowProps) {
  return (
    <button
      className={cn(
        "flex min-h-10 w-full items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-left text-[14px] text-ink transition-colors duration-fast ease-canon hover:bg-paper-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
        className
      )}
      type="button"
      {...rest}
    >
      {icon ? (
        <span className="flex w-5 flex-none justify-center text-ink-2">
          {icon}
        </span>
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="break-words leading-tight">{label}</span>
        {hint ? (
          <span className="text-[12px] text-ink-3 leading-snug">{hint}</span>
        ) : null}
      </span>
      {value ? (
        <span className="max-w-[9rem] truncate text-[13px] text-ink-3">
          {value}
        </span>
      ) : null}
      {hasChevron ? (
        <ChevronRight
          aria-hidden="true"
          className="flex-none text-ink-3"
          size={15}
          strokeWidth={1.8}
        />
      ) : null}
      {trailing}
    </button>
  );
}
