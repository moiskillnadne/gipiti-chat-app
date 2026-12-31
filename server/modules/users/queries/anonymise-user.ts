import { eq, sql } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import { type User, user } from "@/server/db/schema";
import { canonicalizeEmail } from "@/server/modules/auth/canonical-email";

/** A reserved domain (RFC 2606): no letter to it can ever arrive. */
export const toDeletedAccountEmail = (userId: string): string =>
  `deleted-${userId}@deleted.invalid`;

/**
 * Strips the account's row of personal data and ends every session. The row
 * stays, because payments hang on it, and so do the signals that keep a second
 * sign-up of the same person from being paid the bonuses again
 * (`email_canonical`, `signup_ip_key`, `signup_device_id`). Returns the new
 * token version. `account` is the row as locked by the caller.
 */
export const anonymiseUser = async (
  { account, now }: { account: User; now: Date },
  executor: DatabaseExecutor
): Promise<number> => {
  const [updated] = await executor
    .update(user)
    .set({
      email: toDeletedAccountEmail(account.id),
      emailCanonical:
        account.emailCanonical ?? canonicalizeEmail(account.email),
      password: null,
      emailVerified: false,
      isTester: false,
      emailVerificationCode: null,
      emailVerificationCodeExpiry: null,
      emailVerificationAttempts: 0,
      resetPasswordToken: null,
      resetPasswordTokenExpiry: null,
      utmSource: null,
      utmMedium: null,
      utmCampaign: null,
      utmContent: null,
      utmTerm: null,
      registrationCountry: null,
      registrationRegion: null,
      registrationCity: null,
      registrationLanguage: null,
      signupAnonymousId: null,
      tokenVersion: sql`${user.tokenVersion} + 1`,
      updatedAt: now,
      deletedAt: now,
    })
    .where(eq(user.id, account.id))
    .returning({ tokenVersion: user.tokenVersion });

  return updated.tokenVersion;
};
