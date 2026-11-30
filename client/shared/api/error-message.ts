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
