export const REFERRAL_COOKIE_NAME = "gipiti_ref";

/** How long a referral link is remembered; the last one followed wins. */
export const REFERRAL_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const REFERRAL_CODE_PATTERN = /^[0-9a-f]{10}$/;

/**
 * The referral code in a cookie value or a link, or null. Only the exact form
 * `User.referral_code` is generated in is accepted: the value comes from the
 * browser.
 */
export const parseReferralCode = (value: string | undefined): string | null =>
  value !== undefined && REFERRAL_CODE_PATTERN.test(value) ? value : null;
