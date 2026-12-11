import { and, count, eq, gte, isNotNull, isNull, sql } from "drizzle-orm";
import type { DatabaseExecutor } from "@/server/db/connection";
import { user } from "@/server/db/schema";

export type SignupLockKind = "mail" | "device" | "ip";

/**
 * Serialises sign-ups that share a mailbox, a device or an address until the
 * transaction ends, so two parallel sign-ups cannot both read the same
 * earlier accounts and both pass. Take the locks in one fixed order in every
 * transaction (mailbox, device, address), or two sign-ups could deadlock.
 */
export const lockSignupKey = async (
  executor: DatabaseExecutor,
  kind: SignupLockKind,
  key: string
): Promise<void> => {
  await executor.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`signup-${kind}:${key}`}, 0))`
  );
};

/** Whether an account already has this canonical email. */
export const hasOtherAccountWithCanonicalEmail = async (
  executor: DatabaseExecutor,
  canonicalEmail: string
): Promise<boolean> => {
  const [row] = await executor
    .select({ id: user.id })
    .from(user)
    .where(eq(user.emailCanonical, canonicalEmail))
    .limit(1);

  return row !== undefined;
};

/** Whether an account was made with this device cookie since `since`. */
export const hasRecentAccountWithDevice = async (
  executor: DatabaseExecutor,
  deviceId: string,
  since: Date
): Promise<boolean> => {
  const [row] = await executor
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        isNotNull(user.signupDeviceId),
        eq(user.signupDeviceId, deviceId),
        gte(user.createdAt, since)
      )
    )
    .limit(1);

  return row !== undefined;
};

/**
 * How many accounts from this address key since `since` were bonus-eligible.
 * An account that was itself refused the bonuses does not count, so a refused
 * sign-up never extends the window of the ones before it.
 */
export const countRecentEligibleAccountsFromAddress = async (
  executor: DatabaseExecutor,
  ipKey: string,
  since: Date
): Promise<number> => {
  const [row] = await executor
    .select({ total: count() })
    .from(user)
    .where(
      and(
        isNotNull(user.signupIpKey),
        eq(user.signupIpKey, ipKey),
        gte(user.createdAt, since),
        isNull(user.signupBonusWithheldReason)
      )
    );

  return row?.total ?? 0;
};
