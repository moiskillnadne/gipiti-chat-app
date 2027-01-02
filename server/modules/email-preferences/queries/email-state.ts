import { eq, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  type EmailState,
  type EmailStopReason,
  emailState,
} from "@/server/db/schema";

export const findEmailState = async (
  userId: string,
  executor: DatabaseExecutor = db
): Promise<EmailState | undefined> => {
  const [state] = await executor
    .select()
    .from(emailState)
    .where(eq(emailState.userId, userId));

  return state;
};

/** The first stop and its reason stay. */
export const upsertStop = async (
  { userId, reason }: { userId: string; reason: EmailStopReason },
  executor: DatabaseExecutor
): Promise<void> => {
  const now = new Date();
  await executor
    .insert(emailState)
    .values({ userId, stoppedAt: now, stopReason: reason })
    .onConflictDoUpdate({
      target: emailState.userId,
      set: {
        stoppedAt: sql`coalesce(${emailState.stoppedAt}, excluded."stopped_at")`,
        stopReason: sql`coalesce(${emailState.stopReason}, excluded."stop_reason")`,
        updatedAt: now,
      },
    });
};

/** The first time the banner was closed stays. */
export const upsertBannerClosed = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<void> => {
  const now = new Date();
  await executor
    .insert(emailState)
    .values({ userId, bannerClosedAt: now })
    .onConflictDoUpdate({
      target: emailState.userId,
      set: {
        bannerClosedAt: sql`coalesce(${emailState.bannerClosedAt}, excluded."banner_closed_at")`,
        updatedAt: now,
      },
    });
};
