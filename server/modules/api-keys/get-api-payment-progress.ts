import { API_KEYS_MIN_PAID_MAJOR_UNITS } from "@/lib/billing/constants";
import { majorToMinorUnits } from "@/lib/billing/money";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { sumNetCardPaymentsMinor } from "@/server/modules/billing/queries/sum-net-card-payments";

/** The threshold is counted in rubles, whatever the balance's currency. */
const PAID_CURRENCY_CODE = "RUB";

export type PaymentAmount = { amountMinor: number; currencyCode: string };

export type ApiPaymentProgress = {
  /** What the account has paid in total, net of refunds. */
  paid: PaymentAmount;
  /** What it must have paid for an API key to work. */
  required: PaymentAmount;
  isMet: boolean;
};

/** The rule alone, on numbers already read: pure, so it is easy to test. */
export const buildApiPaymentProgress = ({
  paidMinor,
  requiredMinor,
}: {
  paidMinor: number;
  requiredMinor: number;
}): ApiPaymentProgress => ({
  paid: { amountMinor: paidMinor, currencyCode: PAID_CURRENCY_CODE },
  required: { amountMinor: requiredMinor, currencyCode: PAID_CURRENCY_CODE },
  isMet: paidMinor >= requiredMinor,
});

/**
 * How far the account is from the payment threshold for API keys
 * (`API_KEYS_MIN_PAID_MAJOR_UNITS` rubles paid over its lifetime, card
 * charges minus refunds). Read from the database, never from the session.
 */
export const getApiPaymentProgress = async (
  userId: string
): Promise<ApiPaymentProgress> => {
  const [paidMinor, minorUnits] = await Promise.all([
    sumNetCardPaymentsMinor(userId),
    getMinorUnits(PAID_CURRENCY_CODE),
  ]);

  return buildApiPaymentProgress({
    paidMinor,
    requiredMinor: majorToMinorUnits(API_KEYS_MIN_PAID_MAJOR_UNITS, minorUnits),
  });
};
