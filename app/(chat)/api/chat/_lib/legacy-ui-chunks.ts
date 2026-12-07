/**
 * Fields that `ai` 6.0.343 (and, for the entries marked below, 7.1.1) added to UI message chunks after 6.0.73, by chunk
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
    // Added in `ai` 7.1.1 (see the 2027-02-15 rules below).
    "reason",
    "isAutomatic",
  ],
  "tool-output-available": ["providerMetadata", "toolMetadata"],
  "tool-output-error": ["providerMetadata", "toolMetadata"],
  // Added in `ai` 7.1.1 (see the 2027-02-15 rules below).
  "text-end": ["citations"],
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
 * `ai` 7 sends a file the model produced while reasoning as `reasoning-file`.
 * SDK 6 sent it as `file`, with the same `url`, `mediaType` and optional
 * `providerMetadata`, and that is what every client here can render.
 */
const reasoningFileToFile = <Chunk extends TypedChunk>(chunk: Chunk): Chunk => {
  const { type: _type, ...rest } = chunk;
  return { type: "file", ...rest } as unknown as Chunk;
};

/** The `finishReason` values SDK 6 clients know; 7.1.1 adds `interrupted`. */
const adaptFinishReason = <Chunk extends TypedChunk>(chunk: Chunk): Chunk =>
  (chunk as { finishReason?: unknown }).finishReason === "interrupted"
    ? ({ ...chunk, finishReason: "other" } as Chunk)
    : chunk;

/** The chunk to send for `chunk`, or `undefined` to send nothing. */
const adaptChunk = <Chunk extends TypedChunk>(
  chunk: Chunk
): Chunk | undefined => {
  switch (chunk.type) {
    case "custom":
      return;
    case "reasoning-file":
      return reasoningFileToFile(chunk);
    case "finish":
      return adaptFinishReason(chunk);
    default:
      return dropFields(chunk);
  }
};

/**
 * Makes a UI chunk stream parseable by the clients that can still be open.
 *
 * Rules for the tab opened before the `ai` 6.0.343 deploy (the 6.0.73 client,
 * whose chunk schema rejects unknown fields): `FIELDS_UNKNOWN_TO_OLD_CLIENTS`
 * removes the fields it does not know. Without it a turn with a tool call
 * fails in that tab although the server finishes and bills it.
 *
 * Nothing is lost for this app's tools: they run on the server, so the tool
 * result's `providerMetadata` is the same object as the call's. A saved message
 * keeps it as `callProviderMetadata`, and `convertToModelMessages` builds the
 * result of a locally executed tool from that field alone.
 *
 * Remove those rules after 2027-01-15, when no tab opened before the upgrade
 * can still be alive.
 *
 * Rules for the `ai` 7.1.1 chunks (tabs on 6.0.343 ignore unknown fields but
 * fail the stream on an unknown chunk type or enum value; the 6.0.73 tabs fail
 * on both), applied for every client:
 *  - `reasoning-file` becomes `file`, as SDK 6 sent it. This stays as long as
 *    the client has no rendering for `reasoning-file`;
 *  - `custom` is dropped (no client renders it);
 *  - `finish` with `finishReason: "interrupted"` becomes `"other"`;
 *  - the fields new in 7.1.1 are in `FIELDS_UNKNOWN_TO_OLD_CLIENTS`.
 * Remove the version-compat part of these rules after 2027-02-15.
 *
 * Chunks with nothing to change, including `data-*` chunks, pass through as the
 * same object.
 */
export const adaptUiChunksForClients = <Chunk extends TypedChunk>(
  stream: ReadableStream<Chunk>
): ReadableStream<Chunk> =>
  stream.pipeThrough(
    new TransformStream<Chunk, Chunk>({
      transform(chunk, controller) {
        const adapted = adaptChunk(chunk);
        if (adapted !== undefined) {
          controller.enqueue(adapted);
        }
      },
    })
  );
