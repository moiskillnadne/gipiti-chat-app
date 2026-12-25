import { notFound, redirect } from "next/navigation";
import { ProjectDetail } from "@/components/project-detail";
import { ProjectHome } from "@/components/projects/home/project-home";
import { ModelProvider } from "@/contexts/model-context";
import { isValidUUID } from "@/lib/utils";
import { isVoiceInputEnabled } from "@/server/flags";
import { auth } from "@/server/modules/auth/next-auth";
import { loadModelProviderProps } from "../../chat/_lib/load-model-provider-props";
import { checkProjectsRedesignFlag } from "../_lib/check-projects-redesign-flag";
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

  // One after another: a flag evaluated beside `cookies()` once failed in dev.
  if (!(await checkProjectsRedesignFlag())) {
    return <ProjectDetail initialFiles={files} initialProject={project} />;
  }
  const modelProviderProps = await loadModelProviderProps(null);
  const hasVoiceInput = await isVoiceInputEnabled();

  return (
    // The model of a new chat of this project.
    <ModelProvider key={project.id} {...modelProviderProps}>
      <ProjectHome
        initialFiles={files}
        initialProject={project}
        isVoiceInputEnabled={hasVoiceInput}
        key={project.id}
      />
    </ModelProvider>
  );
}
