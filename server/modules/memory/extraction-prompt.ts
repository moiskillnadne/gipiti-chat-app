import {
  ACCOUNT_INSTRUCTIONS,
  PROJECT_INSTRUCTIONS,
} from "@/server/modules/memory/extraction-instructions";
import { MAX_FACTS_PER_PROJECT } from "@/server/modules/memory/memory-config";
import {
  type MemoryFact,
  toReferencedFacts,
} from "@/server/modules/memory/memory-fact";
import type { TranscriptLine } from "@/server/modules/memory/select-transcript";

/** Which memory is being written; only a project has a name of its own. */
export type ExtractionSubject =
  | {
      scope: "project";
      projectName: string;
      projectInstructions: string | null;
    }
  | { scope: "account" };

export type ExtractionPromptInput = ExtractionSubject & {
  facts: readonly MemoryFact[];
  lines: readonly TranscriptLine[];
};

export type ExtractionPrompt = { instructions: string; prompt: string };

const MOSCOW_DATE = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow",
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "long",
  hour: "2-digit",
  minute: "2-digit",
});

/** One JSON record per line; `<` is escaped so no text can close a section. */
const toRecord = (value: unknown): string =>
  JSON.stringify(value).replaceAll("<", "\\u003c");

const toSection = (tag: string, records: readonly unknown[]): string =>
  `<${tag}>\n${records.map(toRecord).join("\n")}\n</${tag}>`;

export const buildExtractionPrompt = (
  input: ExtractionPromptInput
): ExtractionPrompt => {
  const { facts, lines } = input;
  const project =
    input.scope === "project"
      ? [
          toSection("project", [
            {
              name: input.projectName,
              instructions: input.projectInstructions ?? "",
            },
          ]),
        ]
      : [];
  const factRecords = toReferencedFacts(facts).map((fact) => ({
    ref: fact.ref,
    kind: fact.kind,
    text: fact.text,
    ...(fact.origin === "user" && { writtenByUser: true }),
  }));
  const messageRecords = lines.map((line) => ({
    ref: line.ref,
    role: line.role,
    date: MOSCOW_DATE.format(line.createdAt),
    ...(line.isContext && { context: true }),
    ...(line.fileNames.length > 0 && { files: line.fileNames }),
    text: line.text,
  }));

  return {
    instructions:
      input.scope === "project" ? PROJECT_INSTRUCTIONS : ACCOUNT_INSTRUCTIONS,
    prompt: [
      ...project,
      `Existing facts: ${facts.length} of ${MAX_FACTS_PER_PROJECT}.`,
      toSection("facts", factRecords),
      toSection("messages", messageRecords),
      "Return the operations. Return an empty list if nothing is worth remembering.",
    ].join("\n\n"),
  };
};
