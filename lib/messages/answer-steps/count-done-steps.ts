import type { AnswerStep } from "./types";
import { normalizeAddress } from "./web-address";

/** Distinct pages the steps read. */
export const countPages = (steps: readonly AnswerStep[]): number =>
  new Set(
    steps.flatMap((step) =>
      step.kind === "page"
        ? step.sites.map((site) => normalizeAddress(site.url))
        : []
    )
  ).size;

/** Distinct files; a read without a name counts as a file of its own. */
export const countFiles = (steps: readonly AnswerStep[]): number =>
  new Set(
    steps.flatMap((step) =>
      step.kind === "file" ? [step.fileName ?? step.key] : []
    )
  ).size;
