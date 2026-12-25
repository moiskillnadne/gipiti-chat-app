import { cn } from "@/lib/utils";

type SectionHeadingProps = {
  title: string;
  count?: number | string;
  className?: string;
};

export function SectionHeading({
  title,
  count,
  className,
}: SectionHeadingProps) {
  return (
    <h2
      className={cn(
        "flex items-baseline gap-2 px-4 pb-1.5 font-medium font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] md:px-0 md:pb-2.5",
        className
      )}
    >
      {title}
      {count === undefined ? null : (
        <span className="tracking-normal">{count}</span>
      )}
    </h2>
  );
}
