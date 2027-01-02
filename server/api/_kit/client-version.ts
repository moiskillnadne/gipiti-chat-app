import { ORPCError } from "@orpc/server";

import {
  type ClientPlatform,
  parseClientVersion,
  readClientReleaseSettings,
} from "@/server/env";

export const CLIENT_PLATFORM_HEADER = "x-client-platform";
export const CLIENT_VERSION_HEADER = "x-client-version";

const UPGRADE_REQUIRED_STATUS = 426;

/** The `data` of a 426. */
export type ClientTooOldData = {
  reason: "client_too_old";
  minSupportedVersion: string;
  updateUrl: string | null;
};

const isClientPlatform = (value: string | null): value is ClientPlatform =>
  value === "ios" || value === "android";

/** The platform an app says it is; null for the website and unknown values. */
export const readClientPlatform = (headers: Headers): ClientPlatform | null => {
  const platform = headers.get(CLIENT_PLATFORM_HEADER);

  return isClientPlatform(platform) ? platform : null;
};

/** An app that says which it is; the version is null when it is not one. */
export type ClientApp = {
  platform: ClientPlatform;
  version: string | null;
};

export const readClientApp = (headers: Headers): ClientApp | null => {
  const platform = readClientPlatform(headers);
  if (!platform) {
    return null;
  }
  const version = headers.get(CLIENT_VERSION_HEADER) ?? "";

  return {
    platform,
    version: parseClientVersion(version) ? version : null,
  };
};

/**
 * `android 1.0.1`, for a log line; null for the website and for headers that
 * are not a platform and a version, which are never echoed.
 */
export const describeClientApp = (headers: Headers): string | null => {
  const app = readClientApp(headers);

  return app?.version ? `${app.platform} ${app.version}` : null;
};

/** Number by number, so 1.10 is newer than 1.9; a missing number is 0. */
export const isVersionOlder = (
  version: readonly number[],
  minimum: readonly number[]
): boolean => {
  const length = Math.max(version.length, minimum.length);

  for (let index = 0; index < length; index += 1) {
    const difference = (version[index] ?? 0) - (minimum[index] ?? 0);
    if (difference !== 0) {
      return difference < 0;
    }
  }

  return false;
};

/**
 * Null for every request that may go on: no headers (the website sends none),
 * an unknown platform, a malformed version, no configured minimum, or a
 * version at or above it.
 */
const findOutdatedClient = (headers: Headers): ClientTooOldData | null => {
  const platform = readClientPlatform(headers);
  const version = parseClientVersion(headers.get(CLIENT_VERSION_HEADER) ?? "");
  if (!(platform && version)) {
    return null;
  }

  const { minSupportedVersion, updateUrl } =
    readClientReleaseSettings(platform);
  const minimum = parseClientVersion(minSupportedVersion ?? "");
  if (!(minSupportedVersion && minimum && isVersionOlder(version, minimum))) {
    return null;
  }

  return { reason: "client_too_old", minSupportedVersion, updateUrl };
};

/**
 * The 426 of an outdated app, or null when the request may go on. It reads
 * headers and the environment only, so it goes before the caller is
 * identified.
 */
export const clientTooOldError = (
  headers: Headers
): ORPCError<string, unknown> | null => {
  const outdated = findOutdatedClient(headers);
  if (!outdated) {
    return null;
  }

  return new ORPCError("UPGRADE_REQUIRED", {
    status: UPGRADE_REQUIRED_STATUS,
    message: "This version of the app is no longer supported. Update it.",
    data: outdated,
  });
};

/** The same refusal as an answer in the v1 error envelope. */
export const checkClientVersion = (request: Request): Response | null => {
  const error = clientTooOldError(request.headers);

  return error && Response.json(error.toJSON(), { status: error.status });
};
