import type { MeterLevel } from "@/lib/ai/model-performance";

const METER_SLOTS = [1, 2, 3] as const;

type MeterProps = {
  level: MeterLevel;
  /** Side of one icon, px. */
  size: number;
  title: string;
};

const BOLT_ON = "var(--ink)";
const BOLT_OFF = "#dcdbd5";
const COIN_ON_FILL = "oklch(0.84 0.14 86)";
const COIN_ON_STROKE = "oklch(0.58 0.13 68)";
const COIN_OFF_FILL = "var(--paper-2)";
const COIN_OFF_STROKE = "#d3d2cc";

/** Three bolts, `level` of them filled. Hidden from assistive tech; the row says it. */
export function SpeedMeter({ level, size, title }: MeterProps) {
  return (
    <span
      aria-hidden="true"
      className="flex justify-center gap-0.5"
      title={title}
    >
      {METER_SLOTS.map((slot) => {
        const color = slot <= level ? BOLT_ON : BOLT_OFF;
        return (
          <svg height={size} key={slot} viewBox="0 0 16 16" width={size}>
            <path
              d="M9.5 1 3 9h4.2l-1 6L13 6.6H8.8L9.5 1Z"
              fill={color}
              stroke={color}
              strokeLinejoin="round"
              strokeWidth=".8"
            />
          </svg>
        );
      })}
    </span>
  );
}

/** Three coins, `level` of them filled (level 0: all empty). */
export function PriceMeter({ level, size, title }: MeterProps) {
  return (
    <span
      aria-hidden="true"
      className="flex justify-center gap-0.5"
      title={title}
    >
      {METER_SLOTS.map((slot) => {
        const isOn = slot <= level;
        const stroke = isOn ? COIN_ON_STROKE : COIN_OFF_STROKE;
        return (
          <svg height={size} key={slot} viewBox="0 0 16 16" width={size}>
            <circle
              cx="8"
              cy="8"
              fill={isOn ? COIN_ON_FILL : COIN_OFF_FILL}
              r="6.4"
              stroke={stroke}
              strokeWidth="1.2"
            />
            <circle
              cx="8"
              cy="8"
              fill="none"
              opacity=".55"
              r="3.3"
              stroke={stroke}
              strokeWidth="1"
            />
          </svg>
        );
      })}
    </span>
  );
}
