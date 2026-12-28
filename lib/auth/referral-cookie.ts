export const REFERRAL_COOKIE_NAME = "gipiti_ref";

/** How long a referral link is remembered; the last one followed wins. */
export const REFERRAL_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const REFERRAL_LINK_PATH = /^\/i\/([^/]+)$/;

/** The code in the path of an invite link, `/i/<code>`, or null. */
export const parseReferralLinkPath = (pathname: string): string | null =>
  parseReferralCode(REFERRAL_LINK_PATH.exec(pathname)?.[1]);

const REFERRAL_CODE_PATTERN = /^[0-9a-f]{10}$/;

/**
 * The referral code in a cookie value or a link, or null. Only the exact form
 * `User.referral_code` is generated in is accepted: the value comes from the
 * browser.
 */
export const parseReferralCode = (value: string | undefined): string | null =>
  value !== undefined && REFERRAL_CODE_PATTERN.test(value) ? value : null;
