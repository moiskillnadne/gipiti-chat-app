/**
 * Where the app's error reports go, from `APP_ERRORS_SENTRY_DSN`
 * (`https://<public key>@<host>/<project id>`).
 */
export type ErrorTrackerUpstream = {
  envelopeUrl: string;
  /** A string: it has 16 digits, more than a number keeps. */
  projectId: string;
  publicKey: string;
};

/**
 * Only Sentry's own ingest hosts: a wrong value must not turn the route into a
 * proxy to anywhere.
 */
const INGEST_HOST_SUFFIXES = [
  ".ingest.de.sentry.io",
  ".ingest.us.sentry.io",
  ".ingest.sentry.io",
];
const PROJECT_PATH_PATTERN = /^\/(\d{1,20})$/;
const PUBLIC_KEY_PATTERN = /^[0-9a-f]{32}$/;

let parsed: { dsn: string; upstream: ErrorTrackerUpstream | null } | null =
  null;

/** The parts of a DSN; null when it is not one of Sentry's. */
export const parseDsn = (dsn: string): ErrorTrackerUpstream | null => {
  if (!URL.canParse(dsn)) {
    return null;
  }

  const { protocol, hostname, port, pathname, username } = new URL(dsn);
  const projectId = PROJECT_PATH_PATTERN.exec(pathname)?.[1];
  const isIngestHost = INGEST_HOST_SUFFIXES.some((suffix) =>
    hostname.endsWith(suffix)
  );

  if (
    protocol !== "https:" ||
    port !== "" ||
    !isIngestHost ||
    !PUBLIC_KEY_PATTERN.test(username) ||
    !projectId
  ) {
    return null;
  }

  return {
    envelopeUrl: `https://${hostname}/api/${projectId}/envelope/`,
    projectId,
    publicKey: username,
  };
};

/**
 * Null when the variable is unset or broken. The value is parsed once; a broken
 * one is warned about then, and never printed.
 */
export const readErrorTrackerUpstream = (): ErrorTrackerUpstream | null => {
  const dsn = process.env.APP_ERRORS_SENTRY_DSN?.trim();
  if (!dsn) {
    return null;
  }
  if (parsed?.dsn !== dsn) {
    parsed = { dsn, upstream: parseDsn(dsn) };
    if (!parsed.upstream) {
      console.warn(
        "[app-errors] APP_ERRORS_SENTRY_DSN is malformed and is ignored."
      );
    }
  }

  return parsed.upstream;
};
