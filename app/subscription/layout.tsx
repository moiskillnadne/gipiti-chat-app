import { SessionProvider } from "next-auth/react";
import { Suspense } from "react";
import { AnalyticsIdentityLoader } from "@/app/_components/analytics-identity-loader";

// The top-up dialog and email verification read/update the session on the
// client. Scoped here rather than in the root layout — see app/(auth)/layout.tsx.
export default function SubscriptionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <SessionProvider>
      <Suspense fallback={null}>
        <AnalyticsIdentityLoader />
      </Suspense>
      {children}
    </SessionProvider>
  );
}
