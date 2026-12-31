/**
 * The pictures and clips of these pages are those of the model landings, with
 * the request and the model they were made by, so no example is retold here.
 * The exception is a clip made from the source picture of a pair on this page.
 */

import { getModelLandingBySlug } from "@/lib/marketing/model-landings";
import type { ModelLanding } from "@/lib/marketing/model-landings/types";

import type { TaskSample } from "./types";

/** The landing shows an attached file as « 📎 name» at the end of a request. */
const ATTACHMENT_MARK = /\s*📎.*$/u;

const listSamples = (
  landing: ModelLanding
): { sample: TaskSample["sample"]; prompt: string }[] => {
  const hero =
    landing.kind !== "text" && landing.heroMedia.sample
      ? [
          {
            sample: landing.heroMedia.sample,
            prompt: landing.heroMedia.userMessage,
          },
        ]
      : [];
  const cards = landing.audience.flatMap((card) =>
    card.sample ? [{ sample: card.sample, prompt: card.userMessage }] : []
  );

  return [...hero, ...cards];
};

/**
 * A clip shown only on a task page, credited to the model of the landing
 * `slug`. Throws when the landing is gone.
 */
export const toPairResult = (
  slug: string,
  sample: TaskSample["sample"],
  prompt: string
): TaskSample => {
  const landing = getModelLandingBySlug(slug);

  if (!landing) {
    throw new Error(`No model landing "${slug}"`);
  }

  return {
    sample,
    prompt,
    modelName: landing.name,
    modelHref: `/models/${landing.slug}`,
  };
};

/** The render `{file}.webp` of the landing `slug`; throws when it is gone. */
export const getTaskSample = (slug: string, file: string): TaskSample => {
  const landing = getModelLandingBySlug(slug);
  const found = landing
    ? listSamples(landing).find(({ sample }) =>
        sample.src.endsWith(`/${file}.webp`)
      )
    : undefined;

  if (!(landing && found)) {
    throw new Error(`No sample "${file}" on the model landing "${slug}"`);
  }

  return {
    sample: found.sample,
    prompt: found.prompt.replace(ATTACHMENT_MARK, ""),
    modelName: landing.name,
    modelHref: `/models/${landing.slug}`,
  };
};
