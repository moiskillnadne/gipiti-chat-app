import { SITE_URL } from "@/lib/seo/site";

const PUBLIC_API_PATH = "/api/public/v1";

const TRAILING_SLASHES = /\/+$/;

const withoutTrailingSlash = (url: string): string =>
  url.replace(TRAILING_SLASHES, "");

/**
 * The base URL a client puts in its OpenAI-compatible settings:
 * `PUBLIC_API_BASE_URL` when set (the dedicated API host), otherwise the
 * app's own origin plus the public API's path. The app origin is read from
 * the same variable the email links use, without importing the Resend client
 * (which refuses to load without its own key).
 */
export const getPublicApiBaseUrl = (): string => {
  const configured = process.env.PUBLIC_API_BASE_URL?.trim();
  if (configured) {
    return withoutTrailingSlash(configured);
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || SITE_URL;

  return `${withoutTrailingSlash(appUrl)}${PUBLIC_API_PATH}`;
};
