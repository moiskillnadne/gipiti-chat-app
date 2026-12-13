export type JsonRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const CACHE_CONTROL_KEY = "cache_control";
const CACHE_TTL_KEY = "ttl";

/**
 * A copy of a JSON value in which every object that is the value of a
 * `cache_control` key has lost its `ttl`. The client's own cache markers keep
 * working, but only with the provider's default lifetime: a one-hour write
 * costs 2x the input price, which the estimate does not see. The input is
 * never modified.
 */
export function stripCacheTtl(value: JsonRecord): JsonRecord;
export function stripCacheTtl(value: unknown): unknown;
export function stripCacheTtl(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripCacheTtl);
  }
  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => {
      const walked = stripCacheTtl(child);
      if (key === CACHE_CONTROL_KEY && isRecord(walked)) {
        return [
          key,
          Object.fromEntries(
            Object.entries(walked).filter(([field]) => field !== CACHE_TTL_KEY)
          ),
        ];
      }

      return [key, walked];
    })
  );
}
