import { notFound, redirect } from "next/navigation";
import { ProjectHome } from "@/components/projects/home/project-home";
import { ModelProvider } from "@/contexts/model-context";
import { isValidUUID } from "@/lib/utils";
import { isVoiceInputEnabled } from "@/server/flags";
import { auth } from "@/server/modules/auth/next-auth";
import { loadModelProviderProps } from "../../chat/_lib/load-model-provider-props";
import { loadProjectMemory } from "./_lib/load-project-memory";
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

  const [{ project, files }, memory] = await Promise.all([
    loadProjectPageData(id),
    loadProjectMemory(id),
  ]);

  // One after another: a flag evaluated beside `cookies()` once failed in dev.
  const modelProviderProps = await loadModelProviderProps(null);
  const hasVoiceInput = await isVoiceInputEnabled();

  return (
    // The model of a new chat of this project.
    <ModelProvider key={project.id} {...modelProviderProps}>
      <ProjectHome
        initialFiles={files}
        initialMemory={memory}
        initialProject={project}
        isVoiceInputEnabled={hasVoiceInput}
        key={project.id}
      />
    </ModelProvider>
  );
}
