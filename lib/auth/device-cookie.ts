export const DEVICE_COOKIE_NAME = "gipiti_did";

export const DEVICE_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The device id in a cookie value, or null. Only a canonical lower-case UUID
 * is accepted: the value comes from the browser and goes to a `uuid` column.
 */
export const parseDeviceId = (value: string | undefined): string | null =>
  value !== undefined && UUID_PATTERN.test(value) ? value : null;
