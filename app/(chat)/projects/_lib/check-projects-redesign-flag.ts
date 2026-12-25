import { isProjectsRedesignEnabled } from "@/server/flags";

/**
 * Whether the redesigned projects section is on for the current visitor. A flag
 * that cannot be read counts as off: today's page is shown.
 */
export const checkProjectsRedesignFlag = async (): Promise<boolean> => {
  try {
    return await isProjectsRedesignEnabled();
  } catch (error) {
    console.error(
      "[projects] Could not evaluate the isProjectsRedesignEnabled flag",
      error
    );

    return false;
  }
};
