import { PROJECT_TEMPLATES } from "@/lib/styles-projects/templates";
import type { SwatchToken } from "@/lib/utils/swatch";

export type ProjectTemplateChoice = "empty" | "coursework" | "blog" | "legal";

export type FilledTemplate = Exclude<ProjectTemplateChoice, "empty">;

export const TEMPLATE_CHOICES: readonly ProjectTemplateChoice[] = [
  "empty",
  "coursework",
  "blog",
  "legal",
];

export const FILLED_TEMPLATES: readonly {
  id: FilledTemplate;
  swatch: SwatchToken;
}[] = [
  { id: "coursework", swatch: "sw1" },
  { id: "blog", swatch: "sw5" },
  { id: "legal", swatch: "sw2" },
];

/** The colour a new project starts with when this template is chosen. */
export const getTemplateSwatch = (choice: ProjectTemplateChoice): SwatchToken =>
  FILLED_TEMPLATES.find((template) => template.id === choice)?.swatch ?? "sw1";

/** The instructions a template puts into a new project. */
export const getTemplateInstructions = (
  choice: ProjectTemplateChoice
): string =>
  PROJECT_TEMPLATES.find(
    (template) => template.id === choice
  )?.contextEntries.join("\n\n") ?? "";
