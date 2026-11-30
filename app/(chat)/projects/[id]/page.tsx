import { notFound, redirect } from "next/navigation";
import { ProjectDetail } from "@/components/project-detail";
import { isValidUUID } from "@/lib/utils";
import { auth } from "@/server/modules/auth/next-auth";
import { loadProjectPageData } from "./_lib/load-project-page-data";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();

  if (!session?.user?.id) {
    redirect("/login");
  }

  const { id } = await params;

  if (!isValidUUID(id)) {
    notFound();
  }

  const { project, files } = await loadProjectPageData(id);

  return <ProjectDetail initialFiles={files} initialProject={project} />;
}
