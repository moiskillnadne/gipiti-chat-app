import { eq } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { user, userIdentity } from "@/server/db/schema";
import { getAvailableExternalProviders } from "@/server/modules/auth/external/configuration";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";

export type SignInMethods = {
  hasPassword: boolean;
  email: string;
  isEmailVerified: boolean;
  services: {
    provider: ExternalProviderId;
    /** As the service reported it when it was linked. */
    email: string | null;
    connectedAt: Date;
  }[];
  /** Services that can be connected now. */
  availableProviders: ExternalProviderId[];
};

/** The ways into an account, or null when there is no such account. */
export const listSignInMethods = async (
  userId: string
): Promise<SignInMethods | null> => {
  const [account] = await db
    .select({
      password: user.password,
      email: user.email,
      emailVerified: user.emailVerified,
    })
    .from(user)
    .where(eq(user.id, userId));
  if (!account) {
    return null;
  }

  const [services, availableProviders] = await Promise.all([
    db
      .select({
        provider: userIdentity.provider,
        email: userIdentity.email,
        connectedAt: userIdentity.createdAt,
      })
      .from(userIdentity)
      .where(eq(userIdentity.userId, userId))
      .orderBy(userIdentity.createdAt),
    getAvailableExternalProviders(),
  ]);

  return {
    hasPassword: account.password !== null,
    email: account.email,
    isEmailVerified: account.emailVerified,
    services,
    availableProviders,
  };
};
