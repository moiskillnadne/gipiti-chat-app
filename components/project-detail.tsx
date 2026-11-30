"use client";

import type { ProjectDto, ProjectFileDto } from "@/client/shared/api/types";

import { EditorV1 } from "./styles-projects/editor-v1";

export function ProjectDetail({
  initialProject,
  initialFiles,
}: {
  initialProject: ProjectDto;
  initialFiles: ProjectFileDto[];
}) {
  return (
    <EditorV1
      initialEntity={initialProject}
      initialFiles={initialFiles}
      kind="project"
    />
  );
}
