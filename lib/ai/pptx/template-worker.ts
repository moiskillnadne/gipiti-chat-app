import "server-only";

/** The jobs on a template, which only the guarded worker opens. */

import { createBoundedCache } from "@/server/modules/chat/image-fit-cache";
import { runInWorker } from "@/server/modules/document-parser/parse-in-worker";
import type { AssemblyJob, TemplateDescription } from "./template-types";

/** A chat turn waits for these, and others wait for the same worker. */
const DESCRIBE_TIMEOUT_MS = 10_000;
const ASSEMBLE_TIMEOUT_MS = 15_000;

/** A stored file is written once, so what it offers never changes. */
const descriptions = createBoundedCache<TemplateDescription>(
  50,
  4 * 1024 * 1024,
  (description) => JSON.stringify(description).length * 2
);

export const describeTemplate = async (
  template: Uint8Array,
  signal: AbortSignal,
  cacheKey?: string
): Promise<TemplateDescription> => {
  const cached = cacheKey ? descriptions.get(cacheKey) : undefined;
  if (cached) {
    return cached;
  }
  const description = (await runInWorker({
    kind: "pptx-template",
    bytes: template,
    priority: "turn",
    signal,
    timeoutMs: DESCRIBE_TIMEOUT_MS,
  })) as TemplateDescription;
  if (cacheKey) {
    descriptions.set(cacheKey, description);
  }
  return description;
};

export const assembleOnTemplate = async (
  job: AssemblyJob,
  signal: AbortSignal
): Promise<Buffer> =>
  Buffer.from(
    (await runInWorker({
      kind: "pptx-assemble",
      job,
      priority: "turn",
      signal,
      timeoutMs: ASSEMBLE_TIMEOUT_MS,
    })) as Uint8Array
  );
