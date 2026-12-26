import { cookies, headers } from "next/headers";
import { SessionProvider } from "next-auth/react";
import { Suspense } from "react";
import { AccountRedesignSwitch } from "@/app/_components/account-redesign-switch";
import { AnalyticsIdentityLoader } from "@/app/_components/analytics-identity-loader";
import { MemoryNavLoader } from "@/app/_components/memory-nav-loader";
import { SidebarAccountLink } from "@/app/account/_components/sidebar-account-link";
import { checkIntegrationsFlag } from "@/app/integrations/_lib/check-integrations-flag";
import { AppSidebar } from "@/components/app-sidebar";
import { DataStreamProvider } from "@/components/data-stream-provider";
import { DeleteAllChatsButton } from "@/components/delete-all-chats-button";
import { SidebarUserNav } from "@/components/sidebar-user-nav";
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
  const [session, cookieStore, headerList, isIntegrationsEnabled] =
    await Promise.all([auth(), cookies(), headers(), checkIntegrationsFlag()]);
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
                      // Both fallbacks are the flag-off version, so nothing
                      // changes for those without the new account. Swap them
                      // when the area is on for everyone.
                      deleteAllChats={
                        <Suspense fallback={<DeleteAllChatsButton />}>
                          <AccountRedesignSwitch
                            off={<DeleteAllChatsButton />}
                            on={null}
                          />
                        </Suspense>
                      }
                      isIntegrationsEnabled={isIntegrationsEnabled}
                      memoryNavItem={
                        <Suspense fallback={null}>
                          <MemoryNavLoader />
                        </Suspense>
                      }
                      user={session?.user}
                      userNav={
                        session?.user ? (
                          <Suspense
                            fallback={<SidebarUserNav user={session.user} />}
                          >
                            <AccountRedesignSwitch
                              off={<SidebarUserNav user={session.user} />}
                              on={<SidebarAccountLink user={session.user} />}
                            />
                          </Suspense>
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
