import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ProjectsScreen } from "@/components/projects/projects-screen";
import { auth } from "@/server/modules/auth/next-auth";

export default async function ProjectsPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  return (
    <Suspense fallback={null}>
      <ProjectsScreen />
    </Suspense>
  );
}
