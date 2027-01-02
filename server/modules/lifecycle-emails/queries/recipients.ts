import { and, eq, isNull, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { emailSend, user } from "@/server/db/schema";
import { normalizeEmail } from "@/server/modules/auth/normalize-email";

export const findUserIdByResendId = async (
  resendId: string
): Promise<string | undefined> => {
  const [row] = await db
    .select({ userId: emailSend.userId })
    .from(emailSend)
    .where(eq(emailSend.resendId, resendId));

  return row?.userId;
};

/** The account that has confirmed the address, if any. */
export const findUserIdByAddress = async (
  address: string
): Promise<string | undefined> => {
  const [row] = await db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        sql`lower(${user.email}) = ${normalizeEmail(address)}`,
        eq(user.emailVerified, true),
        isNull(user.deletedAt)
      )
    );

  return row?.id;
};
