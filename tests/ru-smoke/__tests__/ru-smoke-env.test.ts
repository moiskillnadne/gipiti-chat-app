import { describe, expect, it } from "vitest";

import {
  describeNetworkPath,
  RuSmokeConfigError,
  readRuSmokeEnv,
} from "../ru-smoke-env";

const MISSING_USERNAME_PATTERN = /RU_PROXY_USERNAME is missing/;
const ERROR_PATTERN_1 = /RU_PROXY_PASSWORD is missing/;
const ERROR_PATTERN_2 = /RU_PROXY_SERVER is missing/;
const ERROR_PATTERN_3 = /SOCKS/;
const HALF_ACCOUNT_PATTERN = /both RU_SMOKE_EMAIL and RU_SMOKE_PASSWORD/;

const FULL_PROXY = {
  RU_PROXY_SERVER: "http://1.2.3.4:8080",
  RU_PROXY_USERNAME: "user",
  RU_PROXY_PASSWORD: "s3cret-pass",
};

describe("readRuSmokeEnv", () => {
  it("defaults to production, no proxy and no account", () => {
    const env = readRuSmokeEnv({});

    expect(env).toEqual({
      baseUrl: "https://gipiti.ru",
      proxy: null,
      account: null,
      isReadFrontLive: false,
    });
  });

  it("reads the read-front flag only when it is 1", () => {
    const live = readRuSmokeEnv({ RU_SMOKE_READ_FRONT_LIVE: "1" });
    const other = readRuSmokeEnv({ RU_SMOKE_READ_FRONT_LIVE: "true" });

    expect(live.isReadFrontLive).toBe(true);
    expect(other.isReadFrontLive).toBe(false);
  });

  it("rejects a base URL that is not https", () => {
    expect(() =>
      readRuSmokeEnv({ RU_SMOKE_BASE_URL: "http://gipiti.ru" })
    ).toThrow(RuSmokeConfigError);
  });

  it("rejects a base URL that does not parse", () => {
    expect(() => readRuSmokeEnv({ RU_SMOKE_BASE_URL: "nope" })).toThrow(
      RuSmokeConfigError
    );
  });

  it("reads a full HTTP proxy", () => {
    const env = readRuSmokeEnv(FULL_PROXY);

    expect(env.proxy).toEqual({
      server: "http://1.2.3.4:8080",
      username: "user",
      password: "s3cret-pass",
    });
  });

  it("reads a bare host:port as an HTTP proxy", () => {
    const env = readRuSmokeEnv({
      ...FULL_PROXY,
      RU_PROXY_SERVER: "proxy.example.com:22850",
    });

    expect(env.proxy?.server).toBe("http://proxy.example.com:22850");
  });

  it("accepts a proxy with no credentials (IP-allowlist auth)", () => {
    const env = readRuSmokeEnv({ RU_PROXY_SERVER: "http://1.2.3.4:1" });

    expect(env.proxy).toEqual({
      server: "http://1.2.3.4:1",
      username: undefined,
      password: undefined,
    });
  });

  it("accepts SOCKS5 without credentials", () => {
    const env = readRuSmokeEnv({ RU_PROXY_SERVER: "socks5://1.2.3.4:1080" });

    expect(env.proxy?.server).toBe("socks5://1.2.3.4:1080");
  });

  it("names the missing password when the server and login are set", () => {
    expect(() =>
      readRuSmokeEnv({ ...FULL_PROXY, RU_PROXY_PASSWORD: undefined })
    ).toThrow(ERROR_PATTERN_1);
  });

  it("names the missing login when only the password is set", () => {
    expect(() =>
      readRuSmokeEnv({ ...FULL_PROXY, RU_PROXY_USERNAME: undefined })
    ).toThrow(MISSING_USERNAME_PATTERN);
  });

  it("names the missing server when only credentials are set", () => {
    expect(() =>
      readRuSmokeEnv({ ...FULL_PROXY, RU_PROXY_SERVER: undefined })
    ).toThrow(ERROR_PATTERN_2);
  });

  it("refuses SOCKS with a login and explains why", () => {
    expect(() =>
      readRuSmokeEnv({
        ...FULL_PROXY,
        RU_PROXY_SERVER: "socks5://1.2.3.4:1080",
      })
    ).toThrow(ERROR_PATTERN_3);
  });

  it("rejects an unsupported proxy scheme", () => {
    expect(() =>
      readRuSmokeEnv({ ...FULL_PROXY, RU_PROXY_SERVER: "ftp://1.2.3.4:21" })
    ).toThrow(RuSmokeConfigError);
  });

  it("never puts the proxy password into an error message", () => {
    const attempts = [
      { ...FULL_PROXY, RU_PROXY_SERVER: "socks5://1.2.3.4:1080" },
      { ...FULL_PROXY, RU_PROXY_SERVER: "ftp://1.2.3.4:21" },
      { ...FULL_PROXY, RU_PROXY_SERVER: undefined },
      { ...FULL_PROXY, RU_PROXY_SERVER: "not a url" },
      { ...FULL_PROXY, RU_PROXY_USERNAME: undefined },
    ];

    for (const attempt of attempts) {
      let caught: unknown;
      try {
        readRuSmokeEnv(attempt);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(RuSmokeConfigError);
      expect((caught as RuSmokeConfigError).message).not.toContain(
        "s3cret-pass"
      );
    }
  });

  it("reads the account when both parts are set", () => {
    const env = readRuSmokeEnv({
      RU_SMOKE_EMAIL: "smoke@example.com",
      RU_SMOKE_PASSWORD: "pw",
    });

    expect(env.account).toEqual({ email: "smoke@example.com", password: "pw" });
  });

  it("rejects half an account", () => {
    expect(() => readRuSmokeEnv({ RU_SMOKE_EMAIL: "a@b.c" })).toThrow(
      HALF_ACCOUNT_PATTERN
    );
  });

  it("treats blank values as unset", () => {
    const env = readRuSmokeEnv({ RU_PROXY_SERVER: "  ", RU_SMOKE_EMAIL: "" });

    expect(env.proxy).toBeNull();
    expect(env.account).toBeNull();
  });
});

describe("describeNetworkPath", () => {
  it.each([
    ["nginx", "ru-proxy"],
    ["nginx/1.24.0", "ru-proxy"],
    ["Vercel", "vercel-direct"],
    ["vercel", "vercel-direct"],
    ["cloudflare", "unknown"],
    ["", "unknown"],
    [undefined, "unknown"],
  ] as const)("maps %s to %s", (header, expected) => {
    expect(describeNetworkPath(header)).toBe(expected);
  });
});
