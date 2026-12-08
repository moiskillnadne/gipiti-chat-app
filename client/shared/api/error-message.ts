import {
  type ApiErrorMessageKey,
  isApiError,
} from "@/client/shared/api/errors";

/** A key of the `errors` namespace and the values its text interpolates. */
export type ErrorMessage = {
  key: ApiErrorMessageKey;
  values: Record<string, string>;
};

/** A numeric field of an error's `data` (such as `limit`), when the server sent one. */
export const readErrorDataNumber = (
  error: unknown,
  field: string
): number | undefined => {
  if (!isApiError(error)) {
    return;
  }
  const { data } = error;
  if (typeof data !== "object" || data === null) {
    return;
  }
  const value = new Map(Object.entries(data)).get(field);

  return typeof value === "number" ? value : undefined;
};

/** A money field of an error's `data` (such as `min`), when the server sent a well-formed one. */
export const readErrorDataMoney = (
  error: unknown,
  field: string
): { amountMinor: number; currencyCode: string } | undefined => {
  if (!isApiError(error)) {
    return;
  }
  const { data } = error;
  if (typeof data !== "object" || data === null) {
    return;
  }
  const value = new Map(Object.entries(data)).get(field);
  if (typeof value !== "object" || value === null) {
    return;
  }
  const money = new Map(Object.entries(value));
  const amountMinor = money.get("amountMinor");
  const currencyCode = money.get("currencyCode");

  return typeof amountMinor === "number" && typeof currencyCode === "string"
    ? { amountMinor, currencyCode }
    : undefined;
};
