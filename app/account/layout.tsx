import { cookies } from "next/headers";
import { SessionProvider } from "next-auth/react";
import { type ReactNode, Suspense } from "react";
import { AnalyticsIdentityLoader } from "@/app/_components/analytics-identity-loader";
import { EditionNoticeFrame } from "@/components/edition-notice/edition-notice-frame";
import { loadEditionNotice } from "@/components/edition-notice/load-edition-notice";
import { EDITION_NOTICE_COOKIE } from "@/lib/legal/edition-notice";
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
  // A signed-out visitor must not get as far as the column.
  await requireAccountAccess();
  const cookieStore = await cookies();
  const editionNotice = await loadEditionNotice(
    cookieStore.get(EDITION_NOTICE_COOKIE)?.value
  );

  return (
    <SessionProvider>
      <Suspense fallback={null}>
        <AnalyticsIdentityLoader />
      </Suspense>
      <EditionNoticeFrame layout="document" texts={editionNotice}>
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
      </EditionNoticeFrame>
    </SessionProvider>
  );
}
