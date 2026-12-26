import { tool } from "ai";
import { saveDocument } from "../../db/query/document/save-document";
import { generateUUID } from "../../utils";
import { uploadGeneratedPptx } from "../media-upload";
import { createPptxBuffer } from "../pptx/create-pptx-buffer";
import { findDeckProblems } from "../pptx/deck-checks";
import { type Deck, deckSchema } from "../pptx/deck-schema";

type GeneratePptxProps = {
  userId: string;
  chatId: string;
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

export const generatePptxTool = ({ userId }: GeneratePptxProps) =>
  tool({
    description: `Generate a downloadable PowerPoint (.pptx) presentation, or an updated version of one you made earlier in this chat.

Use when the user asks for a presentation, slides or a deck (e.g. "сделай презентацию", "слайды", "pptx"). Do not use it when they only want an outline or an answer in chat.

- One idea per slide, 3 to 6 short bullets; put details in speaker notes.
- Write in the user's language.
- imageUrl: only a real image URL from this conversation.
- chart: only real numbers the user gave or you found. Never invent them.
- Set style fields only when the user asks for a look.
- Styling is only what the fields offer. Exact positions, animation or per-word formatting cannot be done: say so, do not claim it.
- To change a presentation, re-emit the COMPLETE deck, its styling included, with only the requested changes. For one slide change only that slide's fields, never theme or deck colours.`,
    inputSchema: deckSchema,
    execute: async (deck: Deck) => {
      const id = generateUUID();
      const { title } = deck;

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

      try {
        const { buffer, missingImageSlides, adjustments } =
          await createPptxBuffer(deck);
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
