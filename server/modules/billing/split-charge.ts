export type SplitChargeInput = {
  /** What the charge costs, minor units, above zero. */
  amount: number;
  subscriptionAmount: number;
  /** The top-up pool; negative while the account is in API debt. */
  topupAmount: number;
  /** How far below zero the top-up pool may go, minor units; 0 means never. */
  debtLimitMinor: number;
};

export type SplitCharge = {
  fromSubscription: number;
  /** Drawn from a positive top-up pool; never from a negative one. */
  fromTopup: number;
  /** Taken into debt: the top-up pool goes below zero by this much. */
  debtAmount: number;
  /** What the pools could not bear, not charged at all. */
  shortfallAmount: number;
  /** `fromSubscription + fromTopup + debtAmount`: the row's debit. */
  totalCharged: number;
  newSubscription: number;
  newTopup: number;
};

/**
 * Splits a charge between the pools: the subscription pool first, then the
 * top-up pool, then (only when `debtLimitMinor` allows) debt in the top-up
 * pool, which goes below zero down to `-debtLimitMinor` and never past it
 * in total: a pool that is already in debt leaves `limit + topup` of room. A
 * negative pool is never drawn from, so a debit cannot turn into a credit.
 * What is left is the shortfall, which the caller floors.
 */
export const splitCharge = ({
  amount,
  subscriptionAmount,
  topupAmount,
  debtLimitMinor,
}: SplitChargeInput): SplitCharge => {
  const fromSubscription = Math.min(amount, subscriptionAmount);
  const afterSubscription = amount - fromSubscription;
  const fromTopup = Math.min(afterSubscription, Math.max(0, topupAmount));
  const afterTopup = afterSubscription - fromTopup;
  const debtRoom = Math.max(0, debtLimitMinor + Math.min(0, topupAmount));
  const debtAmount = Math.min(afterTopup, debtRoom);
  const totalCharged = fromSubscription + fromTopup + debtAmount;

  return {
    fromSubscription,
    fromTopup,
    debtAmount,
    shortfallAmount: amount - totalCharged,
    totalCharged,
    newSubscription: subscriptionAmount - fromSubscription,
    newTopup: topupAmount - fromTopup - debtAmount,
  };
};
