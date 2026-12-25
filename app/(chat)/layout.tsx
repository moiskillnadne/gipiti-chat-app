import { cookies, headers } from "next/headers";
import { SessionProvider } from "next-auth/react";
import { Suspense } from "react";
import { AnalyticsIdentityLoader } from "@/app/_components/analytics-identity-loader";
import { AppSidebar } from "@/components/app-sidebar";
import { DataStreamProvider } from "@/components/data-stream-provider";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { BlobReadProvider } from "@/contexts/blob-read-context";
import { ChatMovesProvider } from "@/contexts/chat-moves-context";
import { ProjectProvider } from "@/contexts/project-context";
import { ProjectsRedesignProvider } from "@/contexts/projects-redesign-context";
import { WebSearchProvider } from "@/contexts/web-search-context";
import { recordUserActivity } from "@/server/http/record-user-activity";
import { getBlobReadFront } from "@/server/integrations/blob/blob-read-front";
import { auth } from "@/server/modules/auth/next-auth";
import { checkProjectsRedesignFlag } from "./projects/_lib/check-projects-redesign-flag";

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

  // After the reads above: a flag evaluated beside `cookies()` once failed in dev.
  const isProjectsRedesign = await checkProjectsRedesignFlag();
  const projectId = isProjectsRedesign
    ? null
    : (cookieStore.get("chat-project")?.value ?? null);
  const webSearchCookie = cookieStore.get("web-search-enabled")?.value;
  const initialWebSearchEnabled =
    webSearchCookie === undefined ? true : webSearchCookie === "1";

  return (
    <SessionProvider>
      <Suspense fallback={null}>
        <AnalyticsIdentityLoader />
      </Suspense>
      <BlobReadProvider front={blobReadFront}>
        <DataStreamProvider>
          <ProjectsRedesignProvider isEnabled={isProjectsRedesign}>
            <ProjectProvider initialProjectId={projectId}>
              <ChatMovesProvider>
                <WebSearchProvider initialEnabled={initialWebSearchEnabled}>
                  <SidebarProvider defaultOpen={!isCollapsed}>
                    <AppSidebar user={session?.user} />
                    <SidebarInset>{children}</SidebarInset>
                  </SidebarProvider>
                </WebSearchProvider>
              </ChatMovesProvider>
            </ProjectProvider>
          </ProjectsRedesignProvider>
        </DataStreamProvider>
      </BlobReadProvider>
    </SessionProvider>
  );
}
