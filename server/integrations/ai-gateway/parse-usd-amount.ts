/**
 * A USD amount as the gateway writes it: a number, or a decimal string
 * (`"0.00001095"`). Anything else, a negative number or a non-finite one is
 * not an amount: null, so the caller falls back to another source instead of
 * charging NaN or a refund.
 */
export const parseUsdAmount = (value: unknown): number | null => {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;

  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

/**
 * The sum of the amounts that are present; a missing or unusable addend counts
 * as 0. Null when none of them is present.
 */
export const sumPresentAmounts = (
  values: readonly unknown[]
): number | null => {
  const amounts = values
    .map(parseUsdAmount)
    .filter((amount): amount is number => amount !== null);

  return amounts.length === 0
    ? null
    : amounts.reduce((sum, amount) => sum + amount, 0);
};

/** The highest of the candidates that are present; null when none is. */
export const highestAmount = (
  candidates: readonly (number | null)[]
): number | null => {
  const present = candidates.filter(
    (amount): amount is number => amount !== null
  );

  return present.length === 0 ? null : Math.max(...present);
};
