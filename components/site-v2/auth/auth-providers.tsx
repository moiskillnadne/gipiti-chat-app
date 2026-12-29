import { SessionProvider } from "next-auth/react";
import type { ReactElement, ReactNode } from "react";

import { AnalyticsIdentity } from "@/components/analytics/analytics-identity";

/**
 * What the old `(auth)` layout gives its pages, for the new ones. The exposure
 * is the `site-v2` layout's.
 */
export const AuthProviders = ({
  children,
}: {
  children: ReactNode;
}): ReactElement => (
  <SessionProvider>
    <AnalyticsIdentity />
    {children}
  </SessionProvider>
);
