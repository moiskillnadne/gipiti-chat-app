/** Markdown of a landing by task, from the data the page renders. */

import type { TaskLanding } from "@/lib/marketing/task-landings/types";

import { absoluteUrl } from "../constants";

export const buildTaskMarkdown = (landing: TaskLanding): string =>
  [
    `# ${landing.h1}`,
    "",
    landing.lead,
    "",
    `Страница: ${absoluteUrl(landing.path)}`,
    "",
    "## Три шага",
    "",
    ...landing.steps.map(
      (step, position) => `${position + 1}. **${step.title}.** ${step.text}`
    ),
    "",
    `## ${landing.benefitsTitle}`,
    "",
    ...landing.benefits.map(
      (benefit) => `- **${benefit.title}.** ${benefit.text}`
    ),
    "",
    `## ${landing.modelsTitle}`,
    "",
    ...landing.models.map(
      ({ slug, note }) => `- ${absoluteUrl(`/models/${slug}`)} — ${note}`
    ),
    "",
    "## Частые вопросы",
    "",
    ...landing.faq.flatMap((item) => [
      `### ${item.question}`,
      "",
      item.answer,
      "",
    ]),
  ].join("\n");
