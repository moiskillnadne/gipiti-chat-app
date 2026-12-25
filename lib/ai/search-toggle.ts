import {
  isImageGenerationModel,
  isVideoGenerationModel,
  supportsToolCalling,
} from "./models";

/**
 * Whether the composer's search toggle does anything for a model. Models without
 * tools search on their own (Perplexity Sonar) or not at all, and the image and
 * video handlers never read the toggle.
 */
export const usesSearchToggle = (modelId: string): boolean =>
  supportsToolCalling(modelId) &&
  !isImageGenerationModel(modelId) &&
  !isVideoGenerationModel(modelId);
