import { faviconUrl } from "@/lib/url";
import { decodeDomain } from "./decode-domain";
import type { AnswerSite } from "./types";

const WWW_PREFIX = /^www\./;
const TRAILING_SLASHES = /\/+$/;

/** Only an http(s) address may become a link. */
const parseWebAddress = (address: unknown): URL | null => {
  if (typeof address !== "string") {
    return null;
  }
  try {
    const url = new URL(address);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
};

export const toSite = (address: unknown): AnswerSite | null => {
  const url = parseWebAddress(address);
  return url
    ? {
        url: String(address),
        domain: url.hostname,
        displayDomain: decodeDomain(url.hostname),
        faviconUrl: faviconUrl(url.hostname),
      }
    : null;
};

/** The domain as it is written in a sentence: without `www.`. */
export const toShortDomain = (domain: string): string =>
  domain.replace(WWW_PREFIX, "");

/** `www.xn--p1ai.ru` → `рф.ru`, for the text of a line or a row. */
export const toSentenceDomain = (domain: string): string =>
  decodeDomain(toShortDomain(domain));

/** Equal for addresses of one page: no protocol, `www.`, hash or last slash. */
export const normalizeAddress = (address: string): string => {
  const url = parseWebAddress(address);
  if (!url) {
    return address;
  }
  const path = url.pathname.replace(TRAILING_SLASHES, "");
  const port = url.port ? `:${url.port}` : "";
  return `${toShortDomain(url.hostname)}${port}${path}${url.search}`;
};
