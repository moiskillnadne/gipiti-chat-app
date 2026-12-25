import z from "zod/v4";
import { normalizeDeckInput } from "./normalize-input";

// The limits are checked by `findDeckProblems`, not by the schema: some
// providers refuse schemas with array bounds, and a readable message is
// better than a validation error.
export const MAX_SLIDES = 30;
/** Slides in the file, continuations of long content included. */
export const MAX_OUTPUT_PAGES = 60;
export const MAX_IMAGE_SLIDES = 20;
export const MAX_TABLE_COLUMNS = 6;
export const MAX_CHART_SERIES = 6;
export const MAX_CHART_LABELS = 50;
/** More slices cannot be told apart by colour. */
export const MAX_PIE_SLICES = 8;
/** All strings of the deck together; a full 30-slide deck takes about half. */
export const MAX_DECK_CHARACTERS = 80_000;
export const MAX_TITLE_LENGTH = 150;
export const MAX_SUBTITLE_LENGTH = 300;
export const MAX_CAPTION_LENGTH = 200;
export const MAX_COLUMN_TITLE_LENGTH = 80;
export const MAX_HEADER_CELL_LENGTH = 100;
export const MAX_CHART_TEXT_LENGTH = 60;

export const SLIDE_LAYOUTS = [
  "title",
  "section",
  "bullets",
  "two_columns",
  "table",
  "chart",
  "image",
] as const;

export const THEME_NAMES = ["light", "dark", "color"] as const;
export const CHART_TYPES = ["bar", "line", "pie"] as const;

const bulletList = z.array(z.string()).optional();

// One flat object for every layout on purpose: some providers handle unions in
// tool schemas badly. What each layout needs is checked by `findDeckProblems`.
const slideSchema = z.object({
  layout: z.enum(SLIDE_LAYOUTS),
  title: z.string(),
  subtitle: z.string().optional().describe("title and section slides"),
  bullets: bulletList.describe("bullets slide"),
  leftTitle: z.string().optional().describe("two_columns"),
  leftBullets: bulletList.describe("two_columns"),
  rightTitle: z.string().optional().describe("two_columns"),
  rightBullets: bulletList.describe("two_columns"),
  tableHeader: z.array(z.string()).optional(),
  tableRows: z.array(z.array(z.string())).optional(),
  chartType: z.enum(CHART_TYPES).optional(),
  chartLabels: z.array(z.string()).optional(),
  chartSeries: z
    .array(z.object({ name: z.string(), values: z.array(z.number()) }))
    .optional()
    .describe("one value per label; pie: one series"),
  imageUrl: z.string().optional().describe("image slide"),
  caption: z.string().optional().describe("table, chart and image slides"),
  notes: z.string().optional().describe("speaker notes"),
});

const deckObjectSchema = z.object({
  title: z.string().describe("Short file name."),
  theme: z
    .enum(THEME_NAMES)
    .optional()
    .describe("light unless the user asks for another look"),
  slides: z.array(slideSchema).describe(`1 to ${MAX_SLIDES} slides`),
});

/** Harmless slips of a model (nulls, numbers as text) are repaired first. */
export const deckSchema = z.preprocess(normalizeDeckInput, deckObjectSchema);

export type Deck = z.infer<typeof deckObjectSchema>;
export type DeckSlide = Deck["slides"][number];
export type SlideLayout = DeckSlide["layout"];
export type ThemeName = (typeof THEME_NAMES)[number];
export type ChartType = (typeof CHART_TYPES)[number];
export type ChartSeries = NonNullable<DeckSlide["chartSeries"]>[number];
