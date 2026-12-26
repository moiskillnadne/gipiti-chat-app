import "server-only";

/** The jobs on a template, which only the guarded worker opens. */

import { runInWorker } from "@/server/modules/document-parser/parse-in-worker";
import type { AssemblyJob, TemplateDescription } from "./template-types";

/** A chat turn waits for these, and others wait for the same worker. */
const DESCRIBE_TIMEOUT_MS = 10_000;
const ASSEMBLE_TIMEOUT_MS = 15_000;

export const describeTemplate = async (
  template: Uint8Array,
  signal: AbortSignal
): Promise<TemplateDescription> =>
  (await runInWorker({
    kind: "pptx-template",
    bytes: template,
    priority: "turn",
    signal,
    timeoutMs: DESCRIBE_TIMEOUT_MS,
  })) as TemplateDescription;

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
