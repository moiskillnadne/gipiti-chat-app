import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

const FORWARDED_FOR_HEADER = "x-forwarded-for";
const REAL_IP_HEADER = "x-real-ip";

const IPV4 = 4;
const IPV6_GROUP_COUNT = 8;
/** Hextets of an IPv6 address that identify the network (a /64). */
const IPV6_NETWORK_GROUPS = 4;
const IPV4_MAPPED_PREFIX = /^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i;

/** Header our nginx proxy sets to the address of the visitor that reached it. */
export const PROXY_CLIENT_IP_HEADER = "x-gipiti-client-ip";
/** Header our nginx proxy sets to the shared secret, `TRUSTED_PROXY_SECRET`. */
const PROXY_SECRET_HEADER = "x-gipiti-proxy-secret";
const MIN_PROXY_SECRET_LENGTH = 32;

/**
 * Addresses of our own reverse proxies (nginx for visitors from Russia). A
 * request whose platform address is listed here is trusted to name the
 * visitor's address only together with the proxy secret. Change this list when
 * the proxy is retired or moves.
 */
export const TRUSTED_PROXY_IPS: ReadonlySet<string> = new Set([
  "193.233.231.180",
]);

let hasWarnedUntrustedProxyRequest = false;

const sha256 = (value: string): Buffer =>
  createHash("sha256").update(value).digest();

/**
 * Whether the request carries the secret of our proxy. The secret is read at
 * call time. An unset, empty or short variable counts as no secret, so nothing
 * is trusted. Both values are hashed first, so the comparison takes the same
 * time whatever their lengths.
 */
const isProxySecretValid = (headers: Headers): boolean => {
  const expectedSecret = process.env.TRUSTED_PROXY_SECRET?.trim() ?? "";

  if (expectedSecret.length < MIN_PROXY_SECRET_LENGTH) {
    return false;
  }

  const sentSecret = headers.get(PROXY_SECRET_HEADER)?.trim() ?? "";

  return timingSafeEqual(sha256(expectedSecret), sha256(sentSecret));
};

/**
 * The visitor's address that our proxy vouches for, or null when the secret is
 * wrong or the address header is not a valid IP.
 */
const getProxiedAddress = (headers: Headers): string | null => {
  if (!isProxySecretValid(headers)) {
    return null;
  }

  const proxiedAddress = headers.get(PROXY_CLIENT_IP_HEADER)?.trim();

  return proxiedAddress && isIP(proxiedAddress) !== 0 ? proxiedAddress : null;
};

/** Whether the platform address is one of our proxies (IPv4-mapped form too). */
const isTrustedProxyAddress = (platformAddress: string): boolean =>
  TRUSTED_PROXY_IPS.has(platformAddress.replace(IPV4_MAPPED_PREFIX, ""));

const warnUntrustedProxyRequest = (): void => {
  if (hasWarnedUntrustedProxyRequest) {
    return;
  }

  hasWarnedUntrustedProxyRequest = true;
  console.warn(
    "[ClientIp] A request from a trusted proxy carried no valid proxy secret " +
      "or client address; such traffic is keyed by the proxy's address, " +
      "shared by all its visitors. Check TRUSTED_PROXY_SECRET and the nginx " +
      "headers."
  );
};

/**
 * The address the platform reports for the connection, or null when no header
 * carries a valid one.
 */
const getPlatformAddress = (headers: Headers): string | null => {
  const forwardedFor = headers.get(FORWARDED_FOR_HEADER)?.split(",")[0]?.trim();
  const candidate = forwardedFor || headers.get(REAL_IP_HEADER)?.trim();

  return candidate && isIP(candidate) !== 0 ? candidate : null;
};

/**
 * The client's IP address, or null when no header carries a valid one
 * (localhost without a proxy, unit tests).
 *
 * The platform address is the first entry of `x-forwarded-for`, else
 * `x-real-ip`. Vercel writes both from the TCP peer. It is the result, unless
 * it is one of `TRUSTED_PROXY_IPS` and the request also carries the proxy
 * secret (`x-gipiti-proxy-secret` equal to `TRUSTED_PROXY_SECRET`). Then the
 * client is the address in `x-gipiti-client-ip`. A request from a listed proxy
 * without the secret or a valid address is keyed by the proxy's own address,
 * as before, and logged once.
 *
 * It cannot be spoofed: a client that connects to Vercel directly has its own
 * platform address and does not know the secret. nginx replaces both headers a
 * client sends to the proxy, and if it ever stops, the client still does not
 * know the secret. Nobody can make the platform address the proxy's, because
 * Vercel writes it from the TCP peer.
 *
 * The value is used as a rate-limit key, recorded with sessions and payment
 * intents, and keys the sign-up bonus decision (a bonus is withheld, never
 * access); never for an access decision.
 */
export const getClientIp = (headers: Headers): string | null => {
  const platformAddress = getPlatformAddress(headers);

  if (platformAddress === null) {
    return null;
  }

  if (!isTrustedProxyAddress(platformAddress)) {
    return platformAddress;
  }

  const proxiedAddress = getProxiedAddress(headers);

  if (proxiedAddress === null) {
    warnUntrustedProxyRequest();
    return platformAddress;
  }

  return proxiedAddress;
};

/**
 * Whether the request reached us through one of `TRUSTED_PROXY_IPS`. It is
 * used to choose where the browser sends upload bytes: a visitor behind our
 * proxy cannot always reach the Blob store directly.
 *
 * The proxy secret is not checked. Vercel writes the platform address from the
 * TCP peer, so the address alone proves the connection came from the proxy;
 * the secret only vouches for the visitor's address in `x-gipiti-client-ip`,
 * which is not read here. Nothing is gained by faking it: a request that is not
 * from the proxy gets the store's own URL, as before.
 */
export const isFromTrustedProxy = (headers: Headers): boolean => {
  const platformAddress = getPlatformAddress(headers);

  return platformAddress !== null && isTrustedProxyAddress(platformAddress);
};

/**
 * Expand the groups on one side of a `::`. An empty side has no groups.
 */
const groupsOf = (side: string): string[] => (side ? side.split(":") : []);

/**
 * The key to rate limit an address by.
 *
 * An IPv4 address is its own key. An IPv6 client usually owns a whole /64 and
 * can pick a new address inside it for every request, so IPv6 is keyed by its
 * network half (`2001:db8:1:2::/64`). An IPv4-mapped IPv6 address is keyed as
 * the IPv4 address it carries.
 *
 * @param ip - a valid IP address, as returned by `getClientIp`
 */
export const toRateLimitIpKey = (ip: string): string => {
  const address = ip.replace(IPV4_MAPPED_PREFIX, "");

  if (isIP(address) === IPV4) {
    return address;
  }

  const [head = "", tail] = address.toLowerCase().split("::");
  const headGroups = groupsOf(head);
  const tailGroups = tail === undefined ? [] : groupsOf(tail);
  const missingGroups =
    IPV6_GROUP_COUNT - headGroups.length - tailGroups.length;
  const groups = [
    ...headGroups,
    ...Array.from({ length: Math.max(missingGroups, 0) }, () => "0"),
    ...tailGroups,
  ];
  const network = groups
    .slice(0, IPV6_NETWORK_GROUPS)
    .map((group) => Number.parseInt(group, 16).toString(16));

  return `${network.join(":")}::/64`;
};
