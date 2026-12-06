import type { ChatMessage } from "@/lib/types";

type ChatPart = ChatMessage["parts"][number];
type ProviderMetadataMap = Record<string, Record<string, unknown>>;

type MetadataCarrier = {
  providerMetadata?: ProviderMetadataMap;
  callProviderMetadata?: ProviderMetadataMap;
  resultProviderMetadata?: ProviderMetadataMap;
};

const METADATA_FIELDS = [
  "providerMetadata",
  "callProviderMetadata",
  "resultProviderMetadata",
] as const;

/**
 * Drop the `thoughtSignature` from a provider-metadata map (under any provider
 * key — Gemini stores it under `vertex` or `google` depending on which backend
 * the Gateway routed to). Returns the same reference when nothing changed.
 */
export const stripSignatureFromMetadata = (
  metadata: ProviderMetadataMap | undefined
): ProviderMetadataMap | undefined => {
  if (!metadata) {
    return metadata;
  }

  let changed = false;
  const cleaned: ProviderMetadataMap = {};
  for (const [provider, values] of Object.entries(metadata)) {
    if (values && typeof values === "object" && "thoughtSignature" in values) {
      const withoutSignature: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(values)) {
        if (key !== "thoughtSignature") {
          withoutSignature[key] = value;
        }
      }
      cleaned[provider] = withoutSignature;
      changed = true;
    } else {
      cleaned[provider] = values;
    }
  }

  return changed ? cleaned : metadata;
};

/**
 * Remove any persisted Gemini `thoughtSignature` from a part's `providerMetadata`
 * (text/reasoning/file), `callProviderMetadata` (tool calls) and
 * `resultProviderMetadata` (tool results). Signatures are
 * backend-specific and the Gateway routes vertex/google non-deterministically,
 * so a replayed signature trips a 400 "Corrupted thought signature" when the
 * replay backend differs from the minting one. Past-turn signatures aren't
 * required by Gemini (only the in-flight turn, which streamText tracks in
 * memory), so this is safe. (GIPITI-82)
 */
export const stripThoughtSignature = (part: ChatPart): ChatPart => {
  const carrier = part as MetadataCarrier;

  if (METADATA_FIELDS.every((field) => !carrier[field])) {
    return part;
  }

  const cleanedFields: MetadataCarrier = {};
  let hasChange = false;
  for (const field of METADATA_FIELDS) {
    const original = carrier[field];
    if (original === undefined) {
      continue;
    }
    const cleaned = stripSignatureFromMetadata(original);
    cleanedFields[field] = cleaned;
    hasChange ||= cleaned !== original;
  }

  return hasChange ? ({ ...part, ...cleanedFields } as ChatPart) : part;
};
