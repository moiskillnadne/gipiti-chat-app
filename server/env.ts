export const isProductionEnvironment = process.env.NODE_ENV === "production";
export const isDevelopmentEnvironment = process.env.NODE_ENV === "development";

/**
 * Gate for verbose logging of the Google-bound chat payload (assistant parts +
 * thought-signature presence). Off unless `DEBUG_GEMINI_SIGNATURES=true`. Used
 * to diagnose Gemini "Corrupted thought signature" issues (GIPITI-82) without
 * leaking signature values into logs.
 */
export const isGeminiSignatureDebugEnabled =
  process.env.DEBUG_GEMINI_SIGNATURES === "true";

/** True on the Vercel production deployment only (not previews, not local). */
export const isProductionDeployment = process.env.VERCEL_ENV === "production";

export type ClientPlatform = "ios" | "android";

/** What the owner set for one native app; null where nothing usable is set. */
export type ClientReleaseSettings = {
  minSupportedVersion: string | null;
  latestVersion: string | null;
  updateUrl: string | null;
};

/** One to four numbers joined by dots: `2`, `1.4`, `1.4.12`. */
const CLIENT_VERSION_PATTERN = /^\d{1,9}(\.\d{1,9}){0,3}$/;

const warnedReleaseVariables = new Set<string>();

/** The numbers of a version such as `1.10.2`, or null when it is not one. */
export const parseClientVersion = (value: string): number[] | null =>
  CLIENT_VERSION_PATTERN.test(value) ? value.split(".").map(Number) : null;

const isHttpsUrl = (value: string): boolean =>
  URL.canParse(value) && new URL(value).protocol === "https:";

/** A malformed value counts as unset and is warned about once, never printed. */
const readReleaseVariable = (
  name: string,
  isValid: (value: string) => boolean
): string | null => {
  const value = process.env[name]?.trim();
  if (!value) {
    return null;
  }
  if (isValid(value)) {
    return value;
  }
  if (!warnedReleaseVariables.has(name)) {
    warnedReleaseVariables.add(name);
    console.warn(`[client-version] ${name} is malformed and is ignored.`);
  }

  return null;
};

/** Read at call time, from `APP_<PLATFORM>_*`. */
export const readClientReleaseSettings = (
  platform: ClientPlatform
): ClientReleaseSettings => {
  const prefix = `APP_${platform.toUpperCase()}`;
  const isVersion = (value: string): boolean =>
    parseClientVersion(value) !== null;

  return {
    minSupportedVersion: readReleaseVariable(
      `${prefix}_MIN_SUPPORTED_VERSION`,
      isVersion
    ),
    latestVersion: readReleaseVariable(`${prefix}_LATEST_VERSION`, isVersion),
    updateUrl: readReleaseVariable(`${prefix}_UPDATE_URL`, isHttpsUrl),
  };
};
