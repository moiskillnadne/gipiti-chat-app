import { cn } from "@/lib/utils";

const BAR_HEIGHTS = [6, 9, 12] as const;
const DIM_OPACITY = 0.28;

type LevelBarsProps = {
  /** How many of the three bars are lit. */
  count: 0 | 1 | 2 | 3;
  className?: string;
};

export function LevelBars({ count, className }: LevelBarsProps) {
  return (
    <svg
      aria-hidden="true"
      className={cn("flex-none", className)}
      height="12"
      viewBox="0 0 11 12"
      width="11"
    >
      {BAR_HEIGHTS.map((height, index) => (
        <rect
          fill="currentColor"
          height={height}
          key={height}
          opacity={index < count ? 1 : DIM_OPACITY}
          rx="1"
          width="2.6"
          x={index * 4}
          y={12 - height}
        />
      ))}
    </svg>
  );
}
