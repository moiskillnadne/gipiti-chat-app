import { cookies, headers } from "next/headers";
import { SessionProvider } from "next-auth/react";
import { Suspense } from "react";
import { AnalyticsIdentityLoader } from "@/app/_components/analytics-identity-loader";
import { SidebarAccountLink } from "@/app/account/_components/sidebar-account-link";
import { WebvisorMask } from "@/components/analytics/webvisor-mask";
import { AppSidebar } from "@/components/app-sidebar";
import { EditionNoticeFrame } from "@/components/edition-notice/edition-notice-frame";
import { loadEditionNotice } from "@/components/edition-notice/load-edition-notice";
import { PaywallProvider } from "@/components/paywall/paywall-provider";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { AnswerStepsProvider } from "@/contexts/answer-steps-context";
import { BlobReadProvider } from "@/contexts/blob-read-context";
import { ChatMovesProvider } from "@/contexts/chat-moves-context";
import { OwnFileHostProvider } from "@/contexts/external-images-context";
import { ProjectProvider } from "@/contexts/project-context";
import { WebSearchProvider } from "@/contexts/web-search-context";
import { EDITION_NOTICE_COOKIE } from "@/lib/legal/edition-notice";
import { isAnswerStepsEnabled } from "@/server/flags";
import { recordUserActivity } from "@/server/http/record-user-activity";
import { resolveOwnBlobHost } from "@/server/integrations/blob/blob-config";
import { getBlobReadFront } from "@/server/integrations/blob/blob-read-front";
import { auth } from "@/server/modules/auth/next-auth";

/** How long the layout waits for the flag before doing without it. */
const FLAG_DEADLINE_MS = 1000;

/** A flag that cannot be read in time counts as off. Never rejects. */
const readAnswerStepsFlag = async (): Promise<boolean> => {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      isAnswerStepsEnabled(),
      new Promise<never>((_resolve, reject) => {
        deadline = setTimeout(
          () => reject(new Error("Flag read timed out")),
          FLAG_DEADLINE_MS
        );
      }),
    ]);
  } catch (error) {
    console.warn("[answer-steps] could not read the flag", {
      reason: error instanceof Error ? error.message : "unknown",
    });
    return false;
  } finally {
    clearTimeout(deadline);
  }
};

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [session, cookieStore, headerList, isAnswerSteps] = await Promise.all([
    auth(),
    cookies(),
    headers(),
    readAnswerStepsFlag(),
  ]);
  const blobReadFront = getBlobReadFront(headerList);

  // Daily-active marker for the admin dashboard; deduped and fire-and-forget.
  if (session?.user?.id) {
    recordUserActivity(session.user.id);
  }

  const isCollapsed = cookieStore.get("sidebar_state")?.value !== "true";

  const webSearchCookie = cookieStore.get("web-search-enabled")?.value;
  const initialWebSearchEnabled =
    webSearchCookie === undefined ? true : webSearchCookie === "1";

  const editionNotice = session?.user
    ? await loadEditionNotice(cookieStore.get(EDITION_NOTICE_COOKIE)?.value)
    : null;

  return (
    <SessionProvider>
      <WebvisorMask />
      <Suspense fallback={null}>
        <AnalyticsIdentityLoader />
      </Suspense>
      <BlobReadProvider front={blobReadFront}>
        <OwnFileHostProvider host={resolveOwnBlobHost() ?? null}>
          <ProjectProvider>
            <ChatMovesProvider>
              <WebSearchProvider initialEnabled={initialWebSearchEnabled}>
                <PaywallProvider>
                  <SidebarProvider
                    className="ym-hide-content"
                    defaultOpen={!isCollapsed}
                  >
                    <AppSidebar
                      user={session?.user}
                      userNav={
                        session?.user ? (
                          <SidebarAccountLink user={session.user} />
                        ) : null
                      }
                    />
                    <SidebarInset>
                      <EditionNoticeFrame layout="screen" texts={editionNotice}>
                        <AnswerStepsProvider isEnabled={isAnswerSteps}>
                          {children}
                        </AnswerStepsProvider>
                      </EditionNoticeFrame>
                    </SidebarInset>
                  </SidebarProvider>
                </PaywallProvider>
              </WebSearchProvider>
            </ChatMovesProvider>
          </ProjectProvider>
        </OwnFileHostProvider>
      </BlobReadProvider>
    </SessionProvider>
  );
}
