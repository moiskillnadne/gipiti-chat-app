import { SITE_URL } from "@/lib/seo/site";

/** The address a friend follows; `app/i/[code]` serves it. */
export const buildReferralLink = (referralCode: string): string =>
  new URL(
    `/i/${referralCode}`,
    process.env.NEXT_PUBLIC_APP_URL?.trim() || SITE_URL
  ).toString();
