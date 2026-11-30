import { ORPCError } from "@orpc/server";
import { notFound } from "next/navigation";
import { withLoginRedirect } from "@/app/subscription/_lib/with-login-redirect";
import type { ProjectDto, ProjectFileDto } from "@/client/shared/api/types";
import { createServerCaller } from "@/server/api/_kit/server-caller";

export type ProjectPageData = {
  project: ProjectDto;
  files: ProjectFileDto[];
};

/**
 * What the project page reads from `/api/v1`, in parallel: the project and its
 * files. A project that is missing, or another account's, is a 404 page; a
 * session that stopped counting after `auth()` passed goes to the login page.
 */
export const loadProjectPageData = (
  projectId: string
): Promise<ProjectPageData> => {
  const api = createServerCaller();

  return withLoginRedirect(async () => {
    try {
      const [project, files] = await Promise.all([
        api.projects.get({ projectId }),
        api.projects.files.list({ projectId }),
      ]);

      return { project, files: files.items };
    } catch (error) {
      // `isValidUUID` is looser than the API's id check: an id the API calls
      // malformed is no project either.
      if (
        error instanceof ORPCError &&
        (error.code === "NOT_FOUND" || error.code === "BAD_REQUEST")
      ) {
        notFound();
      }

      throw error;
    }
  });
};
