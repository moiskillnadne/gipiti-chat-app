/** The pure rules of the retention discount: its price and its counter. */
import type { SubscriptionDiscountStatus } from "@/server/db/schema";

/** What is left of the catalog price. */
const PAID_PERCENT = 70;
/** The price is floored to a whole rouble. */
const MINOR_UNITS_PER_ROUBLE = 100;
/** How many charges an account gets at the lower price. */
export const DISCOUNT_TOTAL_CHARGES = 3;

/** Null when 70% of the price is less than a rouble or no discount at all. */
export const discountedPriceMinor = (fullPriceMinor: number): number | null => {
  const price =
    Math.floor(
      (fullPriceMinor * PAID_PERCENT) / (100 * MINOR_UNITS_PER_ROUBLE)
    ) * MINOR_UNITS_PER_ROUBLE;

  return price > 0 && price < fullPriceMinor ? price : null;
};

export type DiscountCounter = {
  status: SubscriptionDiscountStatus;
  usedCharges: number;
  totalCharges: number;
};

export type CountedCharge = {
  status: SubscriptionDiscountStatus;
  usedCharges: number;
  /** A charge at the discounted price with none left: a person must know. */
  isBeyond: boolean;
};

/**
 * The counter after one more charge at the discounted price. A finished
 * discount on a live subscription that is charged it again is not counted:
 * the price has to be brought back once more.
 */
export const countCharge = (
  { status, usedCharges, totalCharges }: DiscountCounter,
  { isLive }: { isLive: boolean }
): CountedCharge => {
  if (status === "finished" && isLive) {
    return { status: "restoring", usedCharges, isBeyond: true };
  }
  if (usedCharges >= totalCharges) {
    return { status, usedCharges, isBeyond: true };
  }

  const used = usedCharges + 1;
  const openStatus = used >= totalCharges ? "restoring" : "active";

  return {
    status: status === "finished" ? status : openStatus,
    usedCharges: used,
    isBeyond: false,
  };
};

/**
 * The counter after a charge counted as discounted turned out to be a full one.
 * On a live subscription the promised charge comes back: `restoring` and
 * `finished` become `pending`, because the provider may charge the catalog
 * price again by then.
 */
export const uncountCharge = (
  { status, usedCharges }: DiscountCounter,
  { isLive }: { isLive: boolean }
): Pick<CountedCharge, "status" | "usedCharges"> => {
  const used = Math.max(0, usedCharges - 1);

  const isPriceReturned = status === "restoring" || status === "finished";

  return {
    status: isLive && isPriceReturned ? "pending" : status,
    usedCharges: used,
  };
};
