import { chooseFocusTarget } from "../model/focus-target";

const findAll = (selector: string): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>(selector));

/** Moves the focus once the list has been drawn again. */
export const focusProject = (projectId: string): void => {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      chooseFocusTarget(
        findAll(`[data-project-menu="${CSS.escape(projectId)}"]`),
        findAll("[data-projects-heading]")
      )?.focus();
    });
  });
};
