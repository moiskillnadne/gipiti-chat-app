import { tool } from "ai";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachments/attachment-limits";
import { DocumentParseError } from "@/server/modules/document-parser/parse-in-worker";
import {
  AttachmentFetchError,
  fetchAttachmentBytes,
} from "@/server/modules/uploads/attachment-fetch-policy";
import { saveDocument } from "../../db/query/document/save-document";
import { generateUUID } from "../../utils";
import { uploadGeneratedPptx } from "../media-upload";
import { createPptxBuffer, type PptxResult } from "../pptx/create-pptx-buffer";
import { findDeckProblems } from "../pptx/deck-checks";
import { type Deck, deckSchema } from "../pptx/deck-schema";
import { TemplateFitError } from "../pptx/template-errors";

type GeneratePptxProps = {
  userId: string;
  chatId: string;
  /** The presentation the user attached last: never named by the model. */
  templateUrl?: string;
};

const hasOwnBackground = ({ backgroundColor, slides }: Deck): boolean =>
  [backgroundColor, ...slides.map((slide) => slide.backgroundColor)].some(
    Boolean
  );

const toSuccessMessage = (
  deck: Deck,
  missingImageSlides: number[],
  adjustments: string[]
): string => {
  // Without it some models warn about dark text on a dark background.
  const readable = hasOwnBackground(deck)
    ? " All text is readable on its background: text colours were matched to it."
    : "";
  const success = `PPTX was generated and uploaded successfully.${readable}`;
  const missing =
    missingImageSlides.length === 0
      ? ""
      : ` The image could not be loaded on slide(s) ${missingImageSlides.join(", ")}, so it is not there: tell the user.`;
  const changed =
    adjustments.length === 0
      ? ""
      : `\nNot done exactly as asked, tell the user:\n${adjustments.join("\n")}`;
  return `${success}${missing}${changed}`;
};

/** Why a deck could not be built on the user's template. */
const describeTemplateFailure = (error: unknown): string | null => {
  if (error instanceof TemplateFitError) {
    return "on this template the content takes too many slides; it has to be shortened";
  }
  if (error instanceof AttachmentFetchError) {
    return "the attached template could not be downloaded";
  }
  if (error instanceof DocumentParseError) {
    return TEMPORARY_REASONS.has(error.reason)
      ? "the attached template could not be read right now; trying again may help"
      : "the attached file cannot be used as a template: it is damaged, has macros or is too complex";
  }
  return null;
};

const TEMPORARY_REASONS: ReadonlySet<string> = new Set([
  "memory",
  "exit",
  "worker",
  "ParserLoadError",
]);

const NO_TEMPLATE =
  "there is no .pptx or .potx file attached in this chat to use as a template";

/** No card and no file: the model is to tell the user, not to work around. */
const refuseTemplate = (id: string, title: string, reason: string) => ({
  id,
  pptxUrl: undefined as string | undefined,
  title,
  needsFix: true as boolean | undefined,
  content: `The presentation was not created: ${reason}. Tell the user this. Do not make it without the template unless they agree.`,
});

const buildDeck = async (
  deck: Deck,
  templateUrl: string | undefined,
  signal: AbortSignal | undefined
): Promise<PptxResult> => {
  if (!(deck.useTemplate && templateUrl)) {
    return await createPptxBuffer(deck);
  }
  const template = await fetchAttachmentBytes(templateUrl, {
    signal,
    maxBytes: MAX_ATTACHMENT_BYTES,
  });
  // Loaded when first needed: most decks have no template.
  const { createTemplatePptx } = await import("../pptx/create-template-pptx");
  return await createTemplatePptx(deck, { template, signal });
};

export const generatePptxTool = ({ userId, templateUrl }: GeneratePptxProps) =>
  tool({
    description: `Generate a downloadable PowerPoint (.pptx) presentation, or an updated version of one you made earlier in this chat.

Use when the user asks for a presentation, slides or a deck (e.g. "сделай презентацию", "слайды", "pptx"). Do not use it when they only want an outline or an answer in chat.

- One idea per slide, 3 to 6 short bullets; put details in speaker notes.
- Write in the user's language.
- imageUrl: only a real image URL from this conversation.
- chart: only real numbers the user gave or you found. Never invent them.
- Set style fields only when the user asks for a look.
- useTemplate: true when the user wants their attached .pptx/.potx template, brand or "the style of this file"; it sets colours and font.
- Styling is only what the fields offer. Exact positions, animation or per-word formatting cannot be done: say so, do not claim it.
- To change a presentation, re-emit the COMPLETE deck, its styling included, with only the requested changes. For one slide change only that slide's fields, never theme or deck colours.`,
    inputSchema: deckSchema,
    execute: async (deck: Deck, options) => {
      const id = generateUUID();
      const { title } = deck;
      const abortSignal = options?.abortSignal;

      // Returned, not a schema refinement: the SDK's invalid-input error would
      // send the whole deck back to the model and show no card.
      const problems = findDeckProblems(deck);
      if (problems.length > 0) {
        return {
          id,
          pptxUrl: undefined as string | undefined,
          title,
          // The chat shows no card: the model is about to call again.
          needsFix: true as boolean | undefined,
          content: `The presentation was not created. Fix these and call generatePptx again with the complete deck:\n${problems.join("\n")}`,
        };
      }

      if (deck.useTemplate && !templateUrl) {
        return refuseTemplate(id, title, NO_TEMPLATE);
      }

      try {
        const { buffer, missingImageSlides, adjustments } = await buildDeck(
          deck,
          templateUrl,
          abortSignal
        );
        const pptxUrl = await uploadGeneratedPptx(buffer);

        await saveDocument({
          id,
          title,
          content: pptxUrl,
          kind: "pptx",
          userId,
        });

        return {
          id,
          pptxUrl,
          title,
          needsFix: undefined as boolean | undefined,
          content: toSuccessMessage(deck, missingImageSlides, adjustments),
        };
      } catch (error) {
        // A stopped turn: nothing to report to the model.
        abortSignal?.throwIfAborted();
        const reason = describeTemplateFailure(error);
        if (reason) {
          // Errors of these kinds carry no text of the file.
          console.warn("Failed to build on a template", error);
          return refuseTemplate(id, title, reason);
        }
        console.error("Failed to generate PPTX", error);
        return {
          id,
          pptxUrl: undefined as string | undefined,
          title,
          needsFix: undefined as boolean | undefined,
          content: "Failed to generate the PPTX presentation.",
        };
      }
    },
  });

export const generatePptx = generatePptxTool;
