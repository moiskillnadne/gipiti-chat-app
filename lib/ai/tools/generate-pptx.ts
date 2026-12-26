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
import { TemplateFitError, TemplateTimeError } from "../pptx/template-errors";
import {
  createTemplateBudget,
  isFailedTemplate,
  rememberFailedTemplate,
  runForUser,
} from "../pptx/template-guard";
import { pptxTextCache } from "../pptx-extract";
import type { TemplateFile } from "../resolve-latest-template";

type GeneratePptxProps = {
  userId: string;
  chatId: string;
  /** The presentation the user attached last: never named by the model. */
  template?: TemplateFile;
};

const hasOwnBackground = ({ backgroundColor, slides }: Deck): boolean =>
  [backgroundColor, ...slides.map((slide) => slide.backgroundColor)].some(
    Boolean
  );

const toSuccessMessage = (
  deck: Deck,
  { missingImageSlides, adjustments, isTextReadable }: PptxResult,
  templateName: string | undefined
): string => {
  // Without it some models warn about dark text on a dark background.
  const readable =
    isTextReadable && hasOwnBackground(deck)
      ? " All text is readable on its background: text colours were matched to it."
      : "";
  const builtOn = templateName
    ? ` It is built on the attached file "${templateName}".`
    : "";
  const success = `PPTX was generated and uploaded successfully.${builtOn}${readable}`;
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
  if (error instanceof TemplateTimeError) {
    return "building on the attached template took too long";
  }
  if (error instanceof AttachmentFetchError) {
    return "the attached template could not be downloaded";
  }
  if (error instanceof DocumentParseError) {
    if (error.reason === "OutputTooLargeError") {
      return "the presentation on this template would be larger than 30 MB";
    }
    if (error.reason === "DeckTooComplexError") {
      return "the attached template is too complex for this deck; fewer slides may help";
    }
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
  "aborted",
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

type Budget = ReturnType<typeof createTemplateBudget>;

const buildOnTemplate = async (
  deck: Deck,
  { url }: TemplateFile,
  signal: AbortSignal
): Promise<PptxResult> => {
  // Said by this work or by the reading of the file's text.
  if (isFailedTemplate(url) || pptxTextCache.get(url)?.kind === "unreadable") {
    throw new DocumentParseError("known to be unreadable");
  }
  try {
    const bytes = await fetchAttachmentBytes(url, {
      signal,
      maxBytes: MAX_ATTACHMENT_BYTES,
    });
    // Loaded when first needed: most decks have no template.
    const { createTemplatePptx } = await import("../pptx/create-template-pptx");
    return await createTemplatePptx(deck, {
      template: bytes,
      cacheKey: url,
      signal,
    });
  } catch (error) {
    rememberFailedTemplate(url, error);
    throw error;
  }
};

type BuildContext = {
  userId: string;
  template: TemplateFile | undefined;
  budget: Budget;
  signal: AbortSignal | undefined;
};

const buildDeck = async (
  deck: Deck,
  { userId, template, budget, signal }: BuildContext
): Promise<PptxResult> => {
  if (!(deck.useTemplate && template)) {
    return await createPptxBuffer(deck);
  }
  return await runForUser(userId, () =>
    budget((bounded) => buildOnTemplate(deck, template, bounded), signal)
  );
};

export const generatePptxTool = ({ userId, template }: GeneratePptxProps) => {
  // One tool serves one turn, so its calls share the turn's time.
  const budget = createTemplateBudget();

  return tool({
    description: `Generate a downloadable PowerPoint (.pptx) presentation, or an updated version of one you made earlier in this chat.

Use when the user asks for a presentation, slides or a deck (e.g. "сделай презентацию", "слайды", "pptx"). Do not use it when they only want an outline or an answer in chat.

- One idea per slide, 3 to 6 short bullets; put details in speaker notes.
- Write in the user's language.
- imageUrl: only a real image URL from this conversation.
- chart: only real numbers the user gave or you found. Never invent them.
- Set style fields only when the user asks for a look.
- useTemplate: true when the user wants their attached .pptx/.potx template, brand or "the style of this file"; it sets colours and font. With none attached, ask for the file first; make no deck.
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

      if (deck.useTemplate && !template) {
        return refuseTemplate(id, title, NO_TEMPLATE);
      }

      try {
        const result = await buildDeck(deck, {
          userId,
          template,
          budget,
          signal: abortSignal,
        });
        const pptxUrl = await uploadGeneratedPptx(result.buffer);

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
          content: toSuccessMessage(
            deck,
            result,
            deck.useTemplate ? template?.name : undefined
          ),
        };
      } catch (error) {
        // A stopped turn: nothing to report to the model.
        abortSignal?.throwIfAborted();
        const reason = describeTemplateFailure(error);
        if (reason) {
          // Errors of these kinds carry no text of the file.
          console.warn("Failed to build on a template", error);
          return refuseTemplate(
            id,
            title,
            `${reason} (the file is "${template?.name}")`
          );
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
};

export const generatePptx = generatePptxTool;
