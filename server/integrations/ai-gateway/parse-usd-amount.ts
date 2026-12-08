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
