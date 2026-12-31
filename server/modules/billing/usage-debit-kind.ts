/**
 * How a `usage_debit` row is told apart. `chargeUsage` writes no type column:
 * web search and extraction use synthetic model ids, image and video
 * generation their own description, a public API charge the reference type of
 * a gateway generation; everything else is a chat completion.
 */

export const SEARCH_MODEL_IDS: ReadonlySet<string> = new Set([
  "web-search",
  "page-read",
  // Written before the gateway replaced Tavily; still in the history.
  "tavily-search",
  "tavily-extract",
]);
export const IMAGE_DESCRIPTION = "Image generation";
export const VIDEO_DESCRIPTION = "Video generation";
/**
 * The reference type of a charge made for one gateway generation. Only the
 * public API writes it, so it marks an API debit even after its key is gone.
 */
export const GENERATION_REFERENCE_TYPE = "gateway_generation";

export type ChatDebitKind = "text" | "image" | "video" | "search";

/** The kind of a debit made in the app (not through an API key). */
export const classifyChatDebit = ({
  modelId,
  description,
}: {
  modelId: string | null;
  description: string | null;
}): ChatDebitKind => {
  if (modelId !== null && SEARCH_MODEL_IDS.has(modelId)) {
    return "search";
  }
  if (description === IMAGE_DESCRIPTION) {
    return "image";
  }

  return description === VIDEO_DESCRIPTION ? "video" : "text";
};
