import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AccountPageTopNav } from "@/components/account-page-top-nav";
import { ProjectManager } from "@/components/project-manager";
import { ProjectsScreen } from "@/components/projects/projects-screen";
import { auth } from "@/server/modules/auth/next-auth";
import { checkProjectsRedesignFlag } from "./_lib/check-projects-redesign-flag";

export default async function ProjectsPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  if (await checkProjectsRedesignFlag()) {
    return (
      <Suspense fallback={null}>
        <ProjectsScreen />
      </Suspense>
    );
  }

  return (
    <>
      <AccountPageTopNav currentLabelKey="projects" />
      <ProjectManager />
    </>
  );
}
