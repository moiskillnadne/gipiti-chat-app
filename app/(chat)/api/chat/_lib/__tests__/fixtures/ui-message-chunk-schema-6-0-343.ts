/**
 * A copy of `uiMessageChunkSchema` from the `ai` package, version 6.0.343
 * (`src/ui-message-stream/ui-message-chunks.ts`), licensed under Apache-2.0
 * (Copyright 2023 Vercel, Inc., https://www.apache.org/licenses/LICENSE-2.0).
 *
 * It is the schema a browser tab opened before the AI SDK 7 deploy uses to
 * parse the chat stream. Only the imports changed: `providerMetadataSchema` and
 * `jsonValueSchema` are inlined, the `lazySchema` / `zodSchema` wrappers are
 * dropped so the schema is a plain zod value, and the type-only parts are left
 * out. Do not edit the chunk definitions.
 */
import { z } from "zod/v4";

type JsonValue =
  | null
  | string
  | number
  | boolean
  | { [key: string]: JsonValue | undefined }
  | JsonValue[];

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.null(),
    z.string(),
    z.number(),
    z.boolean(),
    z.record(z.string(), jsonValueSchema.optional()),
    z.array(jsonValueSchema),
  ])
);

const providerMetadataSchema = z.record(
  z.string(),
  z.record(z.string(), jsonValueSchema.optional())
);

const toolMetadataSchema = z.record(z.string(), jsonValueSchema.optional());

export const uiMessageChunkSchema6_0_343 = z.union([
  z.looseObject({
    type: z.literal("text-start"),
    id: z.string(),
    providerMetadata: providerMetadataSchema.optional(),
  }),
  z.looseObject({
    type: z.literal("text-delta"),
    id: z.string(),
    delta: z.string(),
    providerMetadata: providerMetadataSchema.optional(),
  }),
  z.looseObject({
    type: z.literal("text-end"),
    id: z.string(),
    providerMetadata: providerMetadataSchema.optional(),
  }),
  z.looseObject({
    type: z.literal("error"),
    errorText: z.string(),
  }),
  z.looseObject({
    type: z.literal("tool-input-start"),
    toolCallId: z.string(),
    toolName: z.string(),
    inputEncoding: z.enum(["json", "text"]).optional(),
    providerExecuted: z.boolean().optional(),
    providerMetadata: providerMetadataSchema.optional(),
    toolMetadata: toolMetadataSchema.optional(),
    dynamic: z.boolean().optional(),
    title: z.string().optional(),
  }),
  z.looseObject({
    type: z.literal("tool-input-delta"),
    toolCallId: z.string(),
    inputTextDelta: z.string(),
  }),
  z.looseObject({
    type: z.literal("tool-input-available"),
    toolCallId: z.string(),
    toolName: z.string(),
    input: z.unknown(),
    providerExecuted: z.boolean().optional(),
    providerMetadata: providerMetadataSchema.optional(),
    toolMetadata: toolMetadataSchema.optional(),
    dynamic: z.boolean().optional(),
    title: z.string().optional(),
  }),
  z.looseObject({
    type: z.literal("tool-input-error"),
    toolCallId: z.string(),
    toolName: z.string(),
    input: z.unknown(),
    providerExecuted: z.boolean().optional(),
    providerMetadata: providerMetadataSchema.optional(),
    toolMetadata: toolMetadataSchema.optional(),
    dynamic: z.boolean().optional(),
    errorText: z.string(),
    title: z.string().optional(),
  }),
  z.looseObject({
    type: z.literal("tool-approval-request"),
    approvalId: z.string(),
    toolCallId: z.string(),
    approvalDescriptor: z.unknown().optional(),
    inputSchemaInput: z.unknown().optional(),
    signature: z.string().optional(),
  }),
  z.looseObject({
    type: z.literal("tool-output-available"),
    toolCallId: z.string(),
    output: z.unknown(),
    providerExecuted: z.boolean().optional(),
    providerMetadata: providerMetadataSchema.optional(),
    toolMetadata: toolMetadataSchema.optional(),
    dynamic: z.boolean().optional(),
    preliminary: z.boolean().optional(),
  }),
  z.looseObject({
    type: z.literal("tool-output-error"),
    toolCallId: z.string(),
    errorText: z.string(),
    providerExecuted: z.boolean().optional(),
    providerMetadata: providerMetadataSchema.optional(),
    toolMetadata: toolMetadataSchema.optional(),
    dynamic: z.boolean().optional(),
  }),
  z.looseObject({
    type: z.literal("tool-output-denied"),
    toolCallId: z.string(),
  }),
  z.looseObject({
    type: z.literal("reasoning-start"),
    id: z.string(),
    providerMetadata: providerMetadataSchema.optional(),
  }),
  z.looseObject({
    type: z.literal("reasoning-delta"),
    id: z.string(),
    delta: z.string(),
    providerMetadata: providerMetadataSchema.optional(),
  }),
  z.looseObject({
    type: z.literal("reasoning-end"),
    id: z.string(),
    providerMetadata: providerMetadataSchema.optional(),
  }),
  z.looseObject({
    type: z.literal("source-url"),
    sourceId: z.string(),
    url: z.string(),
    title: z.string().optional(),
    providerMetadata: providerMetadataSchema.optional(),
  }),
  z.looseObject({
    type: z.literal("source-document"),
    sourceId: z.string(),
    mediaType: z.string(),
    title: z.string(),
    filename: z.string().optional(),
    providerMetadata: providerMetadataSchema.optional(),
  }),
  z.looseObject({
    type: z.literal("file"),
    url: z.string(),
    mediaType: z.string(),
    providerMetadata: providerMetadataSchema.optional(),
  }),
  z.looseObject({
    type: z.custom<`data-${string}`>(
      (value): value is `data-${string}` =>
        typeof value === "string" && value.startsWith("data-"),
      { message: 'Type must start with "data-"' }
    ),
    id: z.string().optional(),
    data: z.unknown(),
    transient: z.boolean().optional(),
  }),
  z.looseObject({
    type: z.literal("start-step"),
  }),
  z.looseObject({
    type: z.literal("finish-step"),
  }),
  z.looseObject({
    type: z.literal("start"),
    messageId: z.string().optional(),
    messageMetadata: z.unknown().optional(),
  }),
  z.looseObject({
    type: z.literal("finish"),
    finishReason: z
      .enum([
        "stop",
        "length",
        "content-filter",
        "tool-calls",
        "error",
        "other",
      ])
      .optional(),
    messageMetadata: z.unknown().optional(),
  }),
  z.looseObject({
    type: z.literal("abort"),
    reason: z.string().optional(),
  }),
  z.looseObject({
    type: z.literal("message-metadata"),
    messageMetadata: z.unknown(),
  }),
]);
