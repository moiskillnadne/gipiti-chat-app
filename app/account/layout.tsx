import { SessionProvider } from "next-auth/react";
import { type ReactNode, Suspense } from "react";
import { AnalyticsIdentityLoader } from "@/app/_components/analytics-identity-loader";
import { AccountColumn } from "./_components/account-column";
import { AccountShell } from "./_components/account-shell";
import { ColumnErrorBoundary } from "./_components/column-error-boundary";
import { ColumnSkeleton } from "./_components/column-skeleton";
import { requireAccountAccess } from "./_lib/require-account-access";

export default async function AccountLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Without this a page's `notFound()` would render inside the column.
  await requireAccountAccess();

  return (
    <SessionProvider>
      <Suspense fallback={null}>
        <AnalyticsIdentityLoader />
      </Suspense>
      <AccountShell
        column={
          <ColumnErrorBoundary>
            <Suspense fallback={<ColumnSkeleton />}>
              <AccountColumn />
            </Suspense>
          </ColumnErrorBoundary>
        }
      >
        {children}
      </AccountShell>
    </SessionProvider>
  );
}
