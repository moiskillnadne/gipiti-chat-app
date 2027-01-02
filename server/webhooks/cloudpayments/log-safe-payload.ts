/**
 * Notification fields that identify a payment without identifying a person or
 * a card. This is an allowlist on purpose: a field CloudPayments adds later
 * stays out of the logs until someone decides it is safe.
 *
 * Never add `Token` (it charges the card again), `Email`, `Name`, any `Card*`
 * field, `AuthCode`, `IpAddress` or the other `Ip*` location fields.
 */
const SAFE_PAYLOAD_FIELDS = [
  "TransactionId",
  "PaymentTransactionId",
  "Amount",
  "Currency",
  "OperationType",
  "Status",
  "AccountId",
  "SubscriptionId",
  "TestMode",
  "GatewayName",
  "PaymentMethod",
] as const;

/**
 * Keys of the widget `data` echoed back in `Data` that are safe to log. The
 * rest of `Data` is the receipt and the recurrent block, and both repeat the
 * payer's email.
 */
const SAFE_DATA_FIELDS = ["sessionId", "planName", "kind"] as const;

type SafePayloadField = (typeof SAFE_PAYLOAD_FIELDS)[number];
type SafeDataField = (typeof SAFE_DATA_FIELDS)[number];
type LogSafeScalar = string | number | boolean;

export type LogSafeData = Partial<Record<SafeDataField, string>>;

/**
 * The loggable part of a notification. Keys keep CloudPayments' own spelling,
 * so a log search for `"TransactionId"` finds the same lines as before.
 */
export type LogSafePayload = Partial<
  Record<SafePayloadField, LogSafeScalar>
> & {
  Data: LogSafeData | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isLogSafeScalar = (value: unknown): value is LogSafeScalar =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean";

const isString = (value: unknown): value is string => typeof value === "string";

/**
 * Copy the listed fields whose value passes the guard. Nested objects and
 * arrays never pass, so nothing unlisted can ride along inside a listed key.
 */
const pickFields = <Field extends string, Value>(
  source: Record<string, unknown>,
  fields: readonly Field[],
  isAllowedValue: (value: unknown) => value is Value
): Partial<Record<Field, Value>> => {
  const picked: Partial<Record<Field, Value>> = {};

  for (const field of fields) {
    const value = source[field];

    if (isAllowedValue(value)) {
      picked[field] = value;
    }
  }

  return picked;
};

const parseDataRecord = (rawData: unknown): Record<string, unknown> | null => {
  if (isRecord(rawData)) {
    return rawData;
  }

  if (typeof rawData !== "string" || rawData === "") {
    return null;
  }

  try {
    const parsedData: unknown = JSON.parse(rawData);
    return isRecord(parsedData) ? parsedData : null;
  } catch {
    // Unparsable `Data` is logged as null: the raw string may hold anything.
    return null;
  }
};

/**
 * What may be logged from the `Data` of a notification, which arrives as a
 * JSON string (form-encoded notifications) or as an object (JSON ones).
 * Returns null when it is missing, not an object, or not valid JSON.
 */
export const toLogSafeData = (rawData: unknown): LogSafeData | null => {
  const dataRecord = parseDataRecord(rawData);

  return dataRecord === null
    ? null
    : pickFields(dataRecord, SAFE_DATA_FIELDS, isString);
};

/**
 * What may be logged from a CloudPayments notification: ids, amount, currency,
 * operation, status, test mode, gateway, payment method (it names a method,
 * not a person or a card), and the session, plan and kind from
 * `Data`. Card data, the recurrent token, the payer's email, name, IP address
 * and location, the auth code and the receipt are never returned.
 *
 * Takes `unknown` because the route hands the handlers an unvalidated body.
 */
export const toLogSafePayload = (payload: unknown): LogSafePayload => {
  if (!isRecord(payload)) {
    return { Data: null };
  }

  return {
    ...pickFields(payload, SAFE_PAYLOAD_FIELDS, isLogSafeScalar),
    Data: toLogSafeData(payload.Data),
  };
};

export type LogSafePresence = {
  hasToken: boolean;
  hasCardLastFour: boolean;
};

const isFilled = (value: unknown): boolean =>
  (typeof value === "string" && value !== "") || typeof value === "number";

/**
 * Whether a notification carried a recurrent token and card digits, which
 * tells what a payment method gives us. Booleans only, never the values.
 */
export const toLogSafePresence = (payload: unknown): LogSafePresence => {
  const source = isRecord(payload) ? payload : {};

  return {
    hasToken: isFilled(source.Token),
    hasCardLastFour: isFilled(source.CardLastFour),
  };
};
