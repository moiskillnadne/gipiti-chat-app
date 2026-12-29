import {
  getModelLandingByModelId,
  getModelLandingBySlug,
} from "@/lib/marketing/model-landings";
import type {
  LandingMediaSample,
  ModelLanding,
} from "@/lib/marketing/model-landings/types";

/** The render that stands for a landing: the hero's, else an example's. */
const toSample = (
  landing: ModelLanding | undefined
): LandingMediaSample | undefined =>
  landing && landing.kind !== "text"
    ? (landing.heroMedia.sample ??
      landing.audience.find((card) => card.sample)?.sample)
    : undefined;

export const findSampleByModelId = (
  modelId: string
): LandingMediaSample | undefined =>
  toSample(getModelLandingByModelId(modelId));

/** By the link of a chip, such as `/models/veo-3-1`. */
export const findSampleByHref = (
  href: string
): LandingMediaSample | undefined =>
  toSample(getModelLandingBySlug(href.split("/").at(-1) ?? ""));
