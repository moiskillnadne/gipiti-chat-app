/**
 * Fields that `ai` 6.0.343 added to UI message chunks after 6.0.73, by chunk
 * type. The 6.0.73 client validates every chunk with a strict schema, so one
 * unknown field fails the whole stream in that tab.
 */
export const FIELDS_UNKNOWN_TO_OLD_CLIENTS: Readonly<
  Record<string, readonly string[]>
> = {
  "tool-input-start": ["inputEncoding", "toolMetadata"],
  "tool-input-available": ["toolMetadata"],
  "tool-input-error": ["toolMetadata"],
  "tool-approval-request": [
    "approvalDescriptor",
    "inputSchemaInput",
    "signature",
  ],
  "tool-output-available": ["providerMetadata", "toolMetadata"],
  "tool-output-error": ["providerMetadata", "toolMetadata"],
};

type TypedChunk = { type: string };

const dropFields = <Chunk extends TypedChunk>(chunk: Chunk): Chunk => {
  const fieldsToDrop = FIELDS_UNKNOWN_TO_OLD_CLIENTS[chunk.type];
  if (!fieldsToDrop) {
    return chunk;
  }

  const presentFields = fieldsToDrop.filter((field) => field in chunk);
  if (presentFields.length === 0) {
    return chunk;
  }

  const keptEntries = Object.entries(chunk).filter(
    ([key]) => !fieldsToDrop.includes(key)
  );
  return Object.fromEntries(keptEntries) as Chunk;
};

/**
 * Removes the chunk fields that a pre-upgrade browser tab cannot parse.
 *
 * A tab opened before the `ai` 6.0.343 deploy keeps running the 6.0.73 client,
 * whose chunk schema rejects unknown fields. Without this filter a turn with a
 * tool call fails in that tab although the server finishes and bills it.
 *
 * Nothing is lost for this app's tools: they run on the server, so the tool
 * result's `providerMetadata` is the same object as the call's. A saved message
 * keeps it as `callProviderMetadata`, and `convertToModelMessages` builds the
 * result of a locally executed tool from that field alone.
 *
 * Chunks of other types, `data-*` chunks and chunks with nothing to drop pass
 * through as the same object. Remove this after 2027-01-15, when no tab opened
 * before the upgrade can still be alive.
 */
export const dropFieldsUnknownToOldClients = <Chunk extends TypedChunk>(
  stream: ReadableStream<Chunk>
): ReadableStream<Chunk> =>
  stream.pipeThrough(
    new TransformStream<Chunk, Chunk>({
      transform(chunk, controller) {
        controller.enqueue(dropFields(chunk));
      },
    })
  );
