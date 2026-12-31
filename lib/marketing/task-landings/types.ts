/** Data of a landing by task: one template draws all of them. */

import type {
  LandingBenefit,
  LandingFaqItem,
  LandingMediaSample,
  LandingStep,
} from "@/lib/marketing/model-landings/types";
import type { TaskLandingId } from "@/lib/marketing/task-landing-links";

/** A real render of a model landing, with the request that made it. */
export type TaskSample = {
  sample: LandingMediaSample;
  prompt: string;
  modelName: string;
  modelHref: string;
};

/** A picture and what a model made of it. */
export type TaskPair = {
  title: string;
  source: LandingMediaSample;
  result: TaskSample;
};

/** Something one can ask for, where there is no real result to show. */
export type TaskRequest = {
  title: string;
  text: string;
  prompt: string;
};

export type TaskSlideKind =
  | "title"
  | "bullets"
  | "columns"
  | "table"
  | "chart"
  | "notes";

/** What stands beside the heading. */
export type TaskHeroMedia =
  | { kind: "pair"; pair: TaskPair }
  | { kind: "result"; result: TaskSample }
  | {
      kind: "slides";
      title: string;
      slides: readonly { kind: TaskSlideKind; label: string }[];
    };

export type TaskExamples = {
  title: string;
  lead: string;
  pairs: readonly TaskPair[];
  results: readonly TaskSample[];
  requests: readonly TaskRequest[];
};

/** A price the home page's calculator already states. */
export type TaskPriceId = "nano-banana" | "gpt-image" | "kling-clip";

export type TaskModel = {
  /** Slug of the model's landing under `/models`. */
  slug: string;
  note: string;
};

export type TaskLanding = {
  id: TaskLandingId;
  path: string;
  /**
   * `YYYY-MM-DD` of the last change of the page's copy. The sitemap reports it
   * as `lastModified` and IndexNow submits the page on it, so bump it with
   * every edit of the copy.
   */
  updatedAt: string;
  /** The name in the breadcrumbs and in the links between these pages. */
  name: string;
  /** One line for the links to this page from the others. */
  teaser: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  lead: string;
  ctaLabel: string;
  heroMedia: TaskHeroMedia;
  steps: readonly LandingStep[];
  examples: TaskExamples;
  benefitsTitle: string;
  benefits: readonly Omit<LandingBenefit, "icon">[];
  modelsTitle: string;
  modelsLead: string;
  models: readonly TaskModel[];
  /** The section of the catalog with all the models of this kind. */
  catalogHref: string;
  price: { lead: string; rows: readonly TaskPriceId[] };
  faq: readonly LandingFaqItem[];
  finalTitle: string;
};
