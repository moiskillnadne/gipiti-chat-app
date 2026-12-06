import { cookies } from "next/headers";
import { SessionProvider } from "next-auth/react";
import { AppSidebar } from "@/components/app-sidebar";
import { DataStreamProvider } from "@/components/data-stream-provider";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ProjectProvider } from "@/contexts/project-context";
import { WebSearchProvider } from "@/contexts/web-search-context";
import { recordUserActivity } from "@/server/http/record-user-activity";
import { auth } from "@/server/modules/auth/next-auth";

export default async function Layout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [session, cookieStore] = await Promise.all([auth(), cookies()]);

  // Daily-active marker for the admin dashboard; deduped and fire-and-forget.
  if (session?.user?.id) {
    recordUserActivity(session.user.id);
  }

  const isCollapsed = cookieStore.get("sidebar_state")?.value !== "true";

  const projectId = cookieStore.get("chat-project")?.value ?? null;
  const webSearchCookie = cookieStore.get("web-search-enabled")?.value;
  const initialWebSearchEnabled =
    webSearchCookie === undefined ? true : webSearchCookie === "1";

  return (
    <SessionProvider>
      <DataStreamProvider>
        <ProjectProvider initialProjectId={projectId}>
          <WebSearchProvider initialEnabled={initialWebSearchEnabled}>
            <SidebarProvider defaultOpen={!isCollapsed}>
              <AppSidebar user={session?.user} />
              <SidebarInset>{children}</SidebarInset>
            </SidebarProvider>
          </WebSearchProvider>
        </ProjectProvider>
      </DataStreamProvider>
    </SessionProvider>
  );
}
