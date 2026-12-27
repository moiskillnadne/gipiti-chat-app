import { cookies, headers } from "next/headers";
import { SessionProvider } from "next-auth/react";
import { Suspense } from "react";
import { AnalyticsIdentityLoader } from "@/app/_components/analytics-identity-loader";
import { MemoryFlagLoader } from "@/app/_components/memory-flag-loader";
import { SidebarAccountLink } from "@/app/account/_components/sidebar-account-link";
import { AppSidebar } from "@/components/app-sidebar";
import { DataStreamProvider } from "@/components/data-stream-provider";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { BlobReadProvider } from "@/contexts/blob-read-context";
import { ChatMovesProvider } from "@/contexts/chat-moves-context";
import { OwnFileHostProvider } from "@/contexts/external-images-context";
import { ProjectProvider } from "@/contexts/project-context";
import { WebSearchProvider } from "@/contexts/web-search-context";
import { recordUserActivity } from "@/server/http/record-user-activity";
import { resolveOwnBlobHost } from "@/server/integrations/blob/blob-config";
import { getBlobReadFront } from "@/server/integrations/blob/blob-read-front";
import { auth } from "@/server/modules/auth/next-auth";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [session, cookieStore, headerList] = await Promise.all([
    auth(),
    cookies(),
    headers(),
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

  return (
    <SessionProvider>
      <Suspense fallback={null}>
        <AnalyticsIdentityLoader />
      </Suspense>
      <BlobReadProvider front={blobReadFront}>
        <OwnFileHostProvider host={resolveOwnBlobHost() ?? null}>
          <DataStreamProvider>
            <ProjectProvider>
              <ChatMovesProvider>
                <WebSearchProvider initialEnabled={initialWebSearchEnabled}>
                  <SidebarProvider defaultOpen={!isCollapsed}>
                    <AppSidebar
                      memoryFlag={
                        <Suspense fallback={null}>
                          <MemoryFlagLoader />
                        </Suspense>
                      }
                      user={session?.user}
                      userNav={
                        session?.user ? (
                          <SidebarAccountLink user={session.user} />
                        ) : null
                      }
                    />
                    <SidebarInset>{children}</SidebarInset>
                  </SidebarProvider>
                </WebSearchProvider>
              </ChatMovesProvider>
            </ProjectProvider>
          </DataStreamProvider>
        </OwnFileHostProvider>
      </BlobReadProvider>
    </SessionProvider>
  );
}
