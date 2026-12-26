import { z } from "zod/v4";

import { FACT_KINDS } from "@/server/modules/memory/memory-fact";

const evidenceSchema = z.object({
  messageRef: z.string().describe("ref of a new user message, such as m3"),
  quote: z.string().describe("exact words copied from that message"),
});

/*
 * No length limits here: one long text would fail the whole answer, while the
 * validator rejects only that operation. Every key is required, because strict
 * structured output (OpenAI) has no optional keys: a `remove` without evidence
 * sends null.
 */
const addSchema = z.object({
  op: z.literal("add"),
  text: z.string(),
  kind: z.enum(FACT_KINDS),
  evidence: evidenceSchema,
});

const updateSchema = z.object({
  op: z.literal("update"),
  factId: z.string().describe("ref of an existing fact, such as f2"),
  text: z.string(),
  evidence: evidenceSchema,
});

const removeSchema = z.object({
  op: z.literal("remove"),
  factId: z.string().describe("ref of an existing fact, such as f2"),
  evidence: evidenceSchema.nullable(),
});

// A plain union becomes `anyOf`; a discriminated one may become `oneOf`,
// which strict structured output refuses.
export const extractionSchema = z.object({
  operations: z.array(z.union([addSchema, updateSchema, removeSchema])),
});

export type MemoryOperation = z.infer<
  typeof extractionSchema
>["operations"][number];
