/** Parameters that say where a visitor came from, never which page it is. */
const TRACKING_PARAMS: ReadonlySet<string> = new Set([
  "ysclid",
  "yclid",
  "gclid",
  "fbclid",
  "_openstat",
  "srsltid",
]);

const isTrackingParam = (param: string): boolean => {
  const [name] = param.split("=", 1);

  return name.startsWith("utm_") || TRACKING_PARAMS.has(name);
};

/**
 * The address without its tracking parameters. It is cut as a string, so that
 * everything else stays exactly as it was written.
 */
export const stripTrackingParams = (address: string): string => {
  const fragmentAt = address.indexOf("#");
  const end = fragmentAt === -1 ? address.length : fragmentAt;
  const base = address.slice(0, end);
  const queryAt = base.indexOf("?");
  if (queryAt === -1) {
    return address;
  }

  const params = base.slice(queryAt + 1).split("&");
  const kept = params.filter((param) => !isTrackingParam(param));
  if (kept.length === params.length) {
    return address;
  }
  const query = kept.length > 0 ? `?${kept.join("&")}` : "";

  return `${base.slice(0, queryAt)}${query}${address.slice(end)}`;
};
