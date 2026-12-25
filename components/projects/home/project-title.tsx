import type { ProjectDto } from "@/client/shared/api/types";

import { ProjectTile } from "../project-tile";

export function ProjectTitle({ project }: { project: ProjectDto }) {
  return (
    <div className="flex items-center gap-3.5 md:gap-[18px]">
      <ProjectTile
        className="md:size-16 md:rounded-[18px] md:text-[26px]"
        name={project.name}
        projectId={project.id}
        size="md"
        swatch={project.swatch}
      />
      <div className="min-w-0">
        <h1 className="text-[22px] text-ink leading-tight tracking-[-0.02em] [overflow-wrap:anywhere] md:font-light md:text-[30px]">
          {project.name}
        </h1>
        {project.description ? (
          <p className="mt-0.5 text-ink-3 text-sm [overflow-wrap:anywhere]">
            {project.description}
          </p>
        ) : null}
      </div>
    </div>
  );
}
