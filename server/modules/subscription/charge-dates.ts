/**
 * Telling whether a card charge is already applied to a subscription row.
 *
 * Both `pay` and `recurrent` report a charge, each is retried by the provider
 * until it is answered with code 0, and they can arrive in either order, hours
 * apart. A row's `lastPaymentDate` is therefore the time of the charge itself
 * (not of the processing), so the second notification about it is recognised.
 */

/**
 * Two dates this close belong to one charge (two charges of one recurrent are
 * at least a day apart). Also the fallback for a notification with no charge
 * date: a `recurrent` within this long after the last payment of a running
 * period belongs to a charge that `pay` already applied.
 */
export const RECURRENT_RESET_DEDUP_WINDOW_MS = 60 * 60 * 1000;

/** `yyyy-MM-dd HH:mm:ss`, which the provider sends in UTC. */
const PROVIDER_DATE_PATTERN = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/;

/**
 * The charge time of a notification (`DateTime` of `pay`,
 * `LastTransactionDate` of `recurrent`), never later than `now`; null when it
 * is absent or unreadable.
 */
export const parseProviderDate = (value: unknown, now: Date): Date | null => {
  if (typeof value !== "string") {
    return null;
  }

  const match = PROVIDER_DATE_PATTERN.exec(value.trim());
  if (!match) {
    return null;
  }

  const date = new Date(`${match[1]}T${match[2]}Z`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.getTime() > now.getTime() ? now : date;
};

/**
 * Whether a `recurrent` Active carries evidence of a charge. The provider also
 * sends one when a recurrent is only created (at a purchase or a resume), with
 * a count of 0 and no date. With no count at all, only a date counts: `pay`
 * credits every charge anyway, so doing nothing loses no money.
 */
export const reportsCharge = ({
  successfulCount,
  chargedAt,
}: {
  successfulCount: number | undefined;
  chargedAt: Date | null;
}): boolean =>
  successfulCount === undefined ? chargedAt !== null : successfulCount > 0;

/**
 * Whether the charge made at `chargedAt` (null: unknown) is already in the row:
 * this charge or a later one set its `lastPaymentDate`.
 */
export const isChargeApplied = (
  row: { lastPaymentDate: Date | null; currentPeriodEnd: Date },
  chargedAt: Date | null,
  now: Date
): boolean => {
  if (row.lastPaymentDate === null) {
    return false;
  }

  if (chargedAt) {
    return (
      row.lastPaymentDate.getTime() >=
      chargedAt.getTime() - RECURRENT_RESET_DEDUP_WINDOW_MS
    );
  }

  return (
    now.getTime() - row.lastPaymentDate.getTime() <
      RECURRENT_RESET_DEDUP_WINDOW_MS &&
    row.currentPeriodEnd.getTime() > now.getTime()
  );
};
