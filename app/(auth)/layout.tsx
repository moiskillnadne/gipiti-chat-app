import { SessionProvider } from "next-auth/react";
import { AnalyticsIdentity } from "@/components/analytics/analytics-identity";
import { SiteExperiment } from "@/components/experiments/site-experiment";

// Login/register/manage-subscription read the session on the client. Keeping
// the provider here (not in the root layout) spares public pages the
// `/api/auth/session` round-trips it fires on every mount.
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SessionProvider>
      <AnalyticsIdentity />
      <SiteExperiment variant="old" />
      {children}
    </SessionProvider>
  );
}
