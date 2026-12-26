import type { ApiKeyDto, ApiKeyListDto } from "@/client/shared/api/types";

/** A status the page has a look for; any other value is `unknown`. */
export type KeyStatus = "active" | "revoked" | "expired" | "unknown";

/** Whether the list shows the form, the gate, or nothing usable. */
export type AccessView = "available" | "gate" | "unavailable";

const PERCENT = 100;

export const resolveKeyStatus = (key: Pick<ApiKeyDto, "status">): KeyStatus => {
  // The status is an open enum: the server may send a value this page has
  // never seen, which is why it is checked against the known ones.
  if (key.status === "active") {
    return "active";
  }
  if (key.status === "revoked") {
    return "revoked";
  }

  return key.status === "expired" ? "expired" : "unknown";
};

/** Only an active key can be changed or revoked. */
export const isKeyEditable = (key: Pick<ApiKeyDto, "status">): boolean =>
  resolveKeyStatus(key) === "active";

/**
 * What the page shows for `access.state`. An unknown state (the server may
 * add one) is treated as unavailable rather than as permission to create.
 */
export const resolveAccessView = (
  state: ApiKeyListDto["access"]["state"]
): AccessView => {
  switch (state) {
    case "available":
      return "available";
    case "email_not_verified":
    case "purchase_required":
    case "no_balance":
      return "gate";
    default:
      return "unavailable";
  }
};

/**
 * Whether enough has been paid. The amounts decide when the API sends them: an
 * unverified account gets `email_not_verified` whatever it has paid.
 */
export const isPaymentThresholdMet = ({
  state,
  payments,
}: ApiKeyListDto["access"]): boolean =>
  payments
    ? payments.paid.amountMinor >= payments.required.amountMinor
    : state !== "purchase_required";

/** Why the "create" button is off, or `none` when it works. */
export type CreateBlock =
  | "none"
  | "limit"
  | "no_balance"
  | "purchase_required"
  | "email_not_verified"
  | "unavailable";

/**
 * What stops the user from making a key now. The access state comes first: a
 * key limit is only worth saying when the account could otherwise create.
 */
export const resolveCreateBlock = (
  list: Pick<ApiKeyListDto, "access" | "limits" | "summary">
): CreateBlock => {
  switch (list.access.state) {
    case "available":
      return hasReachedKeyLimit(list) ? "limit" : "none";
    case "email_not_verified":
      return "email_not_verified";
    case "purchase_required":
      return "purchase_required";
    case "no_balance":
      return "no_balance";
    default:
      return "unavailable";
  }
};

/** Whether the account holds as many active keys as it may. */
export const hasReachedKeyLimit = (
  list: Pick<ApiKeyListDto, "limits" | "summary">
): boolean => list.summary.activeCount >= list.limits.maxKeys;

/**
 * How much of the monthly limit is used, 0 to 100, or `null` for a key with no
 * limit. A spend above the limit shows as a full bar.
 */
export const getLimitProgressPercent = (
  key: Pick<ApiKeyDto, "spendLimit" | "spentThisMonth">
): number | null => {
  if (key.spendLimit === null || key.spendLimit.amountMinor <= 0) {
    return null;
  }
  const spentMinor = key.spentThisMonth?.amountMinor ?? 0;
  const percent = Math.round(
    (spentMinor / key.spendLimit.amountMinor) * PERCENT
  );

  return Math.min(PERCENT, Math.max(0, percent));
};
