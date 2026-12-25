import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { track } from "@/client/shared/analytics/analytics";
import { api } from "@/client/shared/api/orpc-client";
import { PROJECTS_SWR_KEY } from "@/client/shared/api/swr-keys";
import { toast } from "@/components/toast";

import type { ProjectTemplateChoice } from "../model/templates";
import { useDescribeError } from "./use-describe-error";
import type { ProjectDetails } from "./use-project-actions";

export type NewProject = {
  name: string;
  swatch: ProjectDetails["swatch"];
  template: ProjectTemplateChoice;
  /** Empty for the empty project. */
  instructions: string;
};

type CreateProject = {
  isCreating: boolean;
  create: (input: NewProject) => Promise<void>;
};

/** Creates the project and opens its page. */
export const useCreateProject = (): CreateProject => {
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const describeError = useDescribeError();
  const [isCreating, setIsCreating] = useState(false);
  const isBusy = useRef(false);

  const create = useCallback(
    async ({
      name,
      swatch,
      template,
      instructions,
    }: NewProject): Promise<void> => {
      if (isBusy.current) {
        return;
      }
      isBusy.current = true;
      setIsCreating(true);
      try {
        const created = await api.projects.create({
          name,
          swatch,
          ...(instructions ? { instructions } : {}),
        });
        track("project_created", { template });
        mutate(PROJECTS_SWR_KEY);
        // The button stays busy: the page is about to be left.
        router.push(`/projects/${created.id}`);
      } catch (error) {
        toast({
          type: "error",
          description: describeError(error, "api.projectCreateFailed"),
        });
        isBusy.current = false;
        setIsCreating(false);
      }
    },
    [describeError, mutate, router]
  );

  return { isCreating, create };
};
