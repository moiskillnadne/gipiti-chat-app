import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getClientIp,
  isFromTrustedProxy,
  toRateLimitIpKey,
} from "@/server/http/client-ip";

// Keeps the expected warning out of the test output.
const silence = (): void => {
  // intentionally empty
};

const headersOf = (entries: Record<string, string>): Headers =>
  new Headers(entries);

describe("getClientIp", () => {
  it.each([
    [
      "a single IPv4 address",
      { "x-forwarded-for": "203.0.113.7" },
      "203.0.113.7",
    ],
    [
      "the first entry of a proxy chain",
      { "x-forwarded-for": "203.0.113.7, 10.0.0.1, 10.0.0.2" },
      "203.0.113.7",
    ],
    [
      "an IPv6 address",
      { "x-forwarded-for": "2001:db8:1:2:3:4:5:6" },
      "2001:db8:1:2:3:4:5:6",
    ],
    [
      "x-real-ip when there is no chain",
      { "x-real-ip": "198.51.100.9" },
      "198.51.100.9",
    ],
    [
      "x-forwarded-for before x-real-ip",
      { "x-forwarded-for": "203.0.113.7", "x-real-ip": "198.51.100.9" },
      "203.0.113.7",
    ],
  ])("reads %s", (_case, entries, expectedIp) => {
    // Act
    const clientIp = getClientIp(headersOf(entries));

    // Assert
    expect(clientIp).toBe(expectedIp);
  });

  it.each([
    ["no header", {}],
    ["an empty header", { "x-forwarded-for": "" }],
    ["a value that is not an address", { "x-forwarded-for": "unknown" }],
    ["an address with a port", { "x-forwarded-for": "203.0.113.7:4711" }],
    [
      "text made to look like a key",
      { "x-forwarded-for": "a@b.test|203.0.113.7" },
    ],
  ])("returns null for %s", (_case, entries) => {
    // Act
    const clientIp = getClientIp(headersOf(entries));

    // Assert
    expect(clientIp).toBeNull();
  });
});

describe("isFromTrustedProxy", () => {
  it.each([
    ["the proxy address", { "x-forwarded-for": "193.233.231.180" }],
    [
      "the proxy first in a list",
      { "x-forwarded-for": "193.233.231.180, 10.0.0.1" },
    ],
    [
      "the proxy as an IPv4-mapped address",
      { "x-forwarded-for": "::ffff:193.233.231.180" },
    ],
    ["the proxy in x-real-ip alone", { "x-real-ip": "193.233.231.180" }],
  ])("is true for %s, without any secret header", (_case, entries) => {
    // Act
    const isProxy = isFromTrustedProxy(headersOf(entries));

    // Assert
    expect(isProxy).toBe(true);
  });

  it.each([
    ["another address", { "x-forwarded-for": "203.0.113.7" }],
    [
      "the proxy only as a later entry",
      { "x-forwarded-for": "203.0.113.7, 193.233.231.180" },
    ],
    [
      "the proxy named only in x-gipiti-client-ip",
      {
        "x-forwarded-for": "203.0.113.7",
        "x-gipiti-client-ip": "193.233.231.180",
      },
    ],
    ["no headers", {}],
  ])("is false for %s", (_case, entries) => {
    // Act
    const isProxy = isFromTrustedProxy(headersOf(entries));

    // Assert
    expect(isProxy).toBe(false);
  });
});

describe("getClientIp behind the trusted proxy", () => {
  const proxyAddress = "193.233.231.180";
  const proxySecret = "fake-test-proxy-secret-0123456789abcdef";
  const trustedHeaders = {
    "x-gipiti-proxy-secret": proxySecret,
    "x-gipiti-client-ip": "95.24.1.2",
  };

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("TRUSTED_PROXY_SECRET", proxySecret);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const loadGetClientIp = async () =>
    (await import("@/server/http/client-ip")).getClientIp;

  const spyOnWarn = () => vi.spyOn(console, "warn").mockImplementation(silence);

  it.each([
    [
      "a valid IPv4 header",
      { "x-forwarded-for": proxyAddress },
      trustedHeaders,
      "95.24.1.2",
    ],
    [
      "a valid IPv6 header",
      { "x-forwarded-for": proxyAddress },
      { ...trustedHeaders, "x-gipiti-client-ip": "2001:db8:1:2::9" },
      "2001:db8:1:2::9",
    ],
    [
      "a header with spaces around the address",
      { "x-forwarded-for": proxyAddress },
      { ...trustedHeaders, "x-gipiti-client-ip": " 95.24.1.2 " },
      "95.24.1.2",
    ],
    [
      "x-real-ip as the proxy",
      { "x-real-ip": proxyAddress },
      trustedHeaders,
      "95.24.1.2",
    ],
    [
      "the proxy as an IPv4-mapped address",
      { "x-forwarded-for": `::ffff:${proxyAddress}` },
      trustedHeaders,
      "95.24.1.2",
    ],
  ])(
    "takes the visitor from %s",
    async (_case, platform, proxied, expectedIp) => {
      // Arrange
      const warn = spyOnWarn();
      const getClientIpFresh = await loadGetClientIp();

      // Act
      const clientIp = getClientIpFresh(headersOf({ ...platform, ...proxied }));

      // Assert
      expect(clientIp).toBe(expectedIp);
      expect(warn).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["no address header", { "x-gipiti-proxy-secret": proxySecret }],
    [
      "an empty address header",
      { "x-gipiti-proxy-secret": proxySecret, "x-gipiti-client-ip": "" },
    ],
    [
      "an address header that is not an address",
      { "x-gipiti-proxy-secret": proxySecret, "x-gipiti-client-ip": "abc" },
    ],
    [
      "a list of addresses",
      {
        "x-gipiti-proxy-secret": proxySecret,
        "x-gipiti-client-ip": "1.2.3.4, 5.6.7.8",
      },
    ],
    ["no secret header", { "x-gipiti-client-ip": "1.2.3.4" }],
    [
      "an empty secret header",
      { "x-gipiti-proxy-secret": "", "x-gipiti-client-ip": "1.2.3.4" },
    ],
    [
      "a wrong secret header",
      {
        "x-gipiti-proxy-secret": `${proxySecret}x`,
        "x-gipiti-client-ip": "1.2.3.4",
      },
    ],
  ])(
    "falls back to the proxy and warns once for %s",
    async (_case, proxied) => {
      // Arrange
      const warn = spyOnWarn();
      const getClientIpFresh = await loadGetClientIp();
      const headers = headersOf({
        "x-forwarded-for": proxyAddress,
        ...proxied,
      });

      // Act
      const firstIp = getClientIpFresh(headers);
      const secondIp = getClientIpFresh(headers);

      // Assert
      expect(firstIp).toBe(proxyAddress);
      expect(secondIp).toBe(proxyAddress);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain("[ClientIp]");
      expect(String(warn.mock.calls[0]?.[0])).not.toContain(proxySecret);
    }
  );

  it.each([
    ["unset", undefined],
    ["empty", ""],
    ["blank", "   "],
    ["shorter than 32 characters", "short-secret-0123456789"],
  ])("trusts nothing when the variable is %s", async (_case, configured) => {
    // Arrange
    spyOnWarn();
    vi.stubEnv("TRUSTED_PROXY_SECRET", configured);
    const getClientIpFresh = await loadGetClientIp();
    const sentSecret = configured ?? "";

    // Act
    const withMatchingSecret = getClientIpFresh(
      headersOf({
        "x-forwarded-for": proxyAddress,
        "x-gipiti-proxy-secret": sentSecret,
        "x-gipiti-client-ip": "1.2.3.4",
      })
    );
    const withoutSecretHeader = getClientIpFresh(
      headersOf({
        "x-forwarded-for": proxyAddress,
        "x-gipiti-client-ip": "1.2.3.4",
      })
    );

    // Assert
    expect(withMatchingSecret).toBe(proxyAddress);
    expect(withoutSecretHeader).toBe(proxyAddress);
  });

  it("ignores both headers when the platform address is not the proxy", async () => {
    // Arrange
    const getClientIpFresh = await loadGetClientIp();
    const headers = headersOf({
      "x-forwarded-for": "203.0.113.7",
      ...trustedHeaders,
    });

    // Act
    const clientIp = getClientIpFresh(headers);

    // Assert
    expect(clientIp).toBe("203.0.113.7");
  });

  it("prefers an ordinary x-forwarded-for over a proxy in x-real-ip", async () => {
    // Arrange
    const getClientIpFresh = await loadGetClientIp();
    const headers = headersOf({
      "x-forwarded-for": "203.0.113.7",
      "x-real-ip": proxyAddress,
      ...trustedHeaders,
    });

    // Act
    const clientIp = getClientIpFresh(headers);

    // Assert
    expect(clientIp).toBe("203.0.113.7");
  });

  it("returns null without a platform address even with both headers", async () => {
    // Arrange
    const getClientIpFresh = await loadGetClientIp();

    // Act
    const clientIp = getClientIpFresh(headersOf(trustedHeaders));

    // Assert
    expect(clientIp).toBeNull();
  });
});

describe("toRateLimitIpKey", () => {
  it.each([
    ["an IPv4 address as itself", "203.0.113.7", "203.0.113.7"],
    [
      "an IPv4-mapped address as its IPv4 address",
      "::ffff:203.0.113.7",
      "203.0.113.7",
    ],
    [
      "a full IPv6 address by its /64",
      "2001:db8:1:2:3:4:5:6",
      "2001:db8:1:2::/64",
    ],
    [
      "a compressed IPv6 address by its /64",
      "2001:db8:1:2::9",
      "2001:db8:1:2::/64",
    ],
    [
      "leading zeros and upper case alike",
      "2001:0DB8:0001:0002::9",
      "2001:db8:1:2::/64",
    ],
    [
      "a compression inside the network half",
      "2001:db8::5:6",
      "2001:db8:0:0::/64",
    ],
    ["the loopback address", "::1", "0:0:0:0::/64"],
  ])("keys %s", (_case, ip, expectedKey) => {
    // Act
    const key = toRateLimitIpKey(ip);

    // Assert
    expect(key).toBe(expectedKey);
  });

  it("gives every address of one /64 the same key", () => {
    // Arrange
    const addresses = ["2001:db8:1:2::1", "2001:db8:1:2:ffff:ffff:ffff:ffff"];

    // Act
    const keys = new Set(addresses.map(toRateLimitIpKey));

    // Assert
    expect(keys.size).toBe(1);
  });

  it("keeps neighbouring /64 networks apart", () => {
    // Act
    const keys = new Set(
      ["2001:db8:1:2::1", "2001:db8:1:3::1"].map(toRateLimitIpKey)
    );

    // Assert
    expect(keys.size).toBe(2);
  });
});
