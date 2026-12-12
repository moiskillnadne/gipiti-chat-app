"use client";

import { useSession } from "next-auth/react";
import { useEffect } from "react";
import { identify } from "@/client/shared/analytics/analytics";
import type { AnalyticsFlags } from "@/core/analytics/flags";

type AnalyticsIdentityProps = {
  flags?: AnalyticsFlags;
};

export function AnalyticsIdentity({ flags }: AnalyticsIdentityProps): null {
  const { data: session, status } = useSession();
  const userId = session?.user?.id ?? null;
  const serializedFlags = flags ? JSON.stringify(flags) : null;

  useEffect(() => {
    if (status === "loading") {
      return;
    }
    identify(
      serializedFlags === null
        ? { userId }
        : { userId, flags: JSON.parse(serializedFlags) as AnalyticsFlags }
    );
  }, [status, userId, serializedFlags]);

  return null;
}
