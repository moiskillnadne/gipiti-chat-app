const DEFAULT_BASE_URL = "https://gipiti.ru";
// socks5 is usable only without a login: Chromium cannot authenticate SOCKS.
const SUPPORTED_PROXY_SCHEMES = ["http:", "https:", "socks5:"];
const SOCKS_SCHEMES = ["socks5:", "socks4:"];

export class RuSmokeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuSmokeConfigError";
  }
}

/** `username` and `password` are both set or both absent (IP-allowlist auth). */
export type RuSmokeProxy = {
  server: string;
  username?: string;
  password?: string;
};

export type RuSmokeAccount = {
  email: string;
  password: string;
};

export type RuSmokeEnv = {
  baseUrl: string;
  /** Null: no proxy, the run goes direct (a dry run from outside Russia). */
  proxy: RuSmokeProxy | null;
  /** Null: the account tests skip. */
  account: RuSmokeAccount | null;
  /**
   * `RU_SMOKE_READ_FRONT_LIVE=1`: the `/_blob-read/` location is deployed, so
   * a 404 from the front read fails the test instead of warning.
   */
  isReadFrontLive: boolean;
};

export type NetworkPath = "ru-proxy" | "vercel-direct" | "unknown";

type EnvSource = Record<string, string | undefined>;

const readValue = (source: EnvSource, name: string): string | undefined => {
  const value = source[name]?.trim();
  return value ? value : undefined;
};

const readBaseUrl = (source: EnvSource): string => {
  const raw = readValue(source, "RU_SMOKE_BASE_URL") ?? DEFAULT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new RuSmokeConfigError(
      `RU_SMOKE_BASE_URL is not a valid URL: "${raw}"`
    );
  }
  if (parsed.protocol !== "https:") {
    throw new RuSmokeConfigError(
      `RU_SMOKE_BASE_URL must be an https URL, got "${parsed.protocol}//"`
    );
  }
  return parsed.origin;
};

const HAS_SCHEME_REGEX = /^[a-z][a-z0-9+.-]*:\/\//i;

const parseProxyScheme = (server: string): string => {
  try {
    return new URL(server).protocol;
  } catch {
    throw new RuSmokeConfigError(
      "RU_PROXY_SERVER is not a valid URL (expected http://host:port)"
    );
  }
};

/**
 * The proxy is all-or-nothing, and its login and password go together (a
 * provider may also authorise by IP, with neither). The password never goes
 * into a message.
 */
const readProxy = (source: EnvSource): RuSmokeProxy | null => {
  const rawServer = readValue(source, "RU_PROXY_SERVER");
  const username = readValue(source, "RU_PROXY_USERNAME");
  const password = readValue(source, "RU_PROXY_PASSWORD");

  if (!(rawServer || username || password)) {
    return null;
  }
  if (!rawServer) {
    throw new RuSmokeConfigError(
      "RU_PROXY_USERNAME / RU_PROXY_PASSWORD are set but RU_PROXY_SERVER is missing"
    );
  }
  // Providers often hand out a bare `host:port`; that is their HTTP port.
  const server = HAS_SCHEME_REGEX.test(rawServer)
    ? rawServer
    : `http://${rawServer}`;
  const scheme = parseProxyScheme(server);
  if (Boolean(username) !== Boolean(password)) {
    throw new RuSmokeConfigError(
      `Set both RU_PROXY_USERNAME and RU_PROXY_PASSWORD, or neither (${
        username ? "RU_PROXY_PASSWORD" : "RU_PROXY_USERNAME"
      } is missing)`
    );
  }
  if (username && SOCKS_SCHEMES.includes(scheme)) {
    throw new RuSmokeConfigError(
      "Chromium cannot sign in to a SOCKS proxy with a login and password. " +
        "Use the HTTP port of the proxy provider (RU_PROXY_SERVER=http://host:port)."
    );
  }
  if (!SUPPORTED_PROXY_SCHEMES.includes(scheme)) {
    throw new RuSmokeConfigError(
      `RU_PROXY_SERVER scheme must be http, https or socks5, got "${scheme}"`
    );
  }
  return { server, username, password };
};

const readAccount = (source: EnvSource): RuSmokeAccount | null => {
  const email = readValue(source, "RU_SMOKE_EMAIL");
  const password = readValue(source, "RU_SMOKE_PASSWORD");
  if (!(email || password)) {
    return null;
  }
  if (!(email && password)) {
    throw new RuSmokeConfigError(
      "Set both RU_SMOKE_EMAIL and RU_SMOKE_PASSWORD, or neither"
    );
  }
  return { email, password };
};

export const readRuSmokeEnv = (source: EnvSource): RuSmokeEnv => ({
  baseUrl: readBaseUrl(source),
  proxy: readProxy(source),
  account: readAccount(source),
  isReadFrontLive: readValue(source, "RU_SMOKE_READ_FRONT_LIVE") === "1",
});

/**
 * Tells which road a response took from its `server` header: our nginx proxy
 * in Russia answers `nginx`, the direct road answers `Vercel`.
 */
export const describeNetworkPath = (
  serverHeader: string | undefined
): NetworkPath => {
  const value = serverHeader?.trim().toLowerCase();
  if (!value) {
    return "unknown";
  }
  if (value.startsWith("nginx")) {
    return "ru-proxy";
  }
  if (value === "vercel") {
    return "vercel-direct";
  }
  return "unknown";
};
