import type { MoneyFigureParts } from "../_lib/build-balance-view";

const SIZES = {
  balance: {
    whole: "text-[clamp(44px,18.5vw,72px)] lg:text-[64px]",
    tail: "text-[32px] lg:text-[28px]",
  },
  section: { whole: "text-[56px]", tail: "text-[25px]" },
  tile: { whole: "text-[40px]", tail: "text-[20px]" },
} as const;

/** A big amount: Fraunces digits, the kopecks and the sign set smaller. */
export function MoneyFigure({
  sign,
  whole,
  frac,
  symbol,
  size = "balance",
}: MoneyFigureParts & { size?: keyof typeof SIZES }) {
  const { whole: wholeClass, tail } = SIZES[size];

  return (
    <p className="font-(family-name:--font-display) flex flex-wrap items-baseline gap-0.5 font-light text-ink lining-nums tabular-nums leading-none tracking-[-0.035em]">
      <span className={`${wholeClass} whitespace-nowrap`}>
        {sign}
        {whole}
      </span>
      <span className="whitespace-nowrap">
        {frac && <span className={`${tail} text-ink-2`}>,{frac}</span>}
        <span className={`${tail} ml-1.5 font-sans text-ink-2`}>{symbol}</span>
      </span>
    </p>
  );
}
