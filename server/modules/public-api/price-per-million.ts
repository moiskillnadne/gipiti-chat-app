import { API_USAGE_MARKUP } from "@/lib/billing/constants";

const TOKENS_PER_MILLION = 1_000_000;

/**
 * Float noise (`2 * 80 * 1.5 * 100` is `24000.000000000004`) must not cost a
 * customer a whole minor unit when the amount is rounded up.
 */
const NOISE_DECIMALS = 6;

const roundAwayFloatNoise = (value: number): number =>
  Number(value.toFixed(NOISE_DECIMALS));

/**
 * What a million tokens cost an API caller, in minor units of the caller's
 * currency: the provider's USD price per token x 1e6 x the cached FX rate x
 * the API markup, rounded up so the price page never shows less than the
 * charge.
 */
export const usdPerTokenToMinorPerMillion = ({
  usdPerToken,
  fxRate,
  minorUnits,
}: {
  usdPerToken: number;
  fxRate: number;
  minorUnits: number;
}): number =>
  Math.ceil(
    roundAwayFloatNoise(
      usdPerToken *
        TOKENS_PER_MILLION *
        fxRate *
        API_USAGE_MARKUP *
        10 ** minorUnits
    )
  );
