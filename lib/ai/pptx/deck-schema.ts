import z from "zod/v4";

export const MAX_SLIDES = 30;
export const MAX_TABLE_COLUMNS = 6;
export const MAX_CHART_SERIES = 6;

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
  tableHeader: z.array(z.coerce.string()).max(MAX_TABLE_COLUMNS).optional(),
  // Coerced: models often write numbers into cells.
  tableRows: z.array(z.array(z.coerce.string())).optional(),
  chartType: z.enum(CHART_TYPES).optional(),
  chartLabels: z.array(z.coerce.string()).optional(),
  chartSeries: z
    .array(z.object({ name: z.string(), values: z.array(z.number()) }))
    .max(MAX_CHART_SERIES)
    .optional()
    .describe("one value per chartLabels item; pie takes one series"),
  imageUrl: z.string().optional().describe("image slide"),
  caption: z.string().optional().describe("table, chart and image slides"),
  notes: z.string().optional().describe("speaker notes"),
});

export const deckSchema = z.object({
  title: z.string().describe("Short presentation name (used as file name)."),
  theme: z.enum(THEME_NAMES).optional().describe("default: light"),
  slides: z.array(slideSchema).min(1).max(MAX_SLIDES),
});

export type Deck = z.infer<typeof deckSchema>;
export type DeckSlide = Deck["slides"][number];
export type SlideLayout = DeckSlide["layout"];
export type ThemeName = (typeof THEME_NAMES)[number];
export type ChartType = (typeof CHART_TYPES)[number];
export type ChartSeries = NonNullable<DeckSlide["chartSeries"]>[number];

type ContentBlock = {
  name: string;
  layout: SlideLayout;
  isFilled: (slide: DeckSlide) => boolean;
};

const hasItems = (items: unknown[] | undefined): boolean =>
  (items?.length ?? 0) > 0;

/** Content that only one layout can show: elsewhere it would be lost. */
const CONTENT_BLOCKS: ContentBlock[] = [
  {
    name: "bullets",
    layout: "bullets",
    isFilled: (slide) => hasItems(slide.bullets),
  },
  {
    name: "leftBullets/rightBullets",
    layout: "two_columns",
    isFilled: (slide) =>
      hasItems(slide.leftBullets) || hasItems(slide.rightBullets),
  },
  {
    name: "tableRows",
    layout: "table",
    isFilled: (slide) => hasItems(slide.tableRows),
  },
  {
    name: "chartSeries",
    layout: "chart",
    isFilled: (slide) => hasItems(slide.chartSeries),
  },
  {
    name: "imageUrl",
    layout: "image",
    isFilled: (slide) => Boolean(slide.imageUrl),
  },
];

const findTableProblems = ({
  tableHeader = [],
  tableRows = [],
}: DeckSlide): string[] => {
  if (tableHeader.length === 0 || tableRows.length === 0) {
    return ["a table slide needs tableHeader and tableRows"];
  }
  const isTooWide = tableRows.some((row) => row.length > tableHeader.length);
  return isTooWide
    ? [`a row has more cells than the ${tableHeader.length} header columns`]
    : [];
};

const findChartProblems = ({
  chartType,
  chartLabels = [],
  chartSeries = [],
}: DeckSlide): string[] => {
  if (!chartType || chartLabels.length === 0 || chartSeries.length === 0) {
    return ["a chart slide needs chartType, chartLabels and chartSeries"];
  }
  const problems = chartSeries
    .filter((series) => series.values.length !== chartLabels.length)
    .map(
      (series) =>
        `series "${series.name}" has ${series.values.length} values ` +
        `for ${chartLabels.length} labels`
    );
  if (chartType !== "pie") {
    return problems;
  }
  if (chartSeries.length > 1) {
    problems.push("a pie chart takes exactly one series; use bar instead");
  }
  if (chartSeries[0].values.some((value) => value < 0)) {
    problems.push("a pie chart cannot show negative values; use bar instead");
  }
  return problems;
};

const findSlideProblems = (slide: DeckSlide): string[] => {
  const problems = CONTENT_BLOCKS.filter(
    (block) => block.layout !== slide.layout && block.isFilled(slide)
  ).map(
    (block) =>
      `${block.name} is not shown by layout "${slide.layout}"; ` +
      `move it to a "${block.layout}" slide`
  );
  if (slide.layout === "table") {
    return [...problems, ...findTableProblems(slide)];
  }
  if (slide.layout === "chart") {
    return [...problems, ...findChartProblems(slide)];
  }
  if (slide.layout === "image" && !slide.imageUrl) {
    return [...problems, "an image slide needs imageUrl"];
  }
  return problems;
};

/** What the model has to fix before the deck can be built; empty when fine. */
export const findDeckProblems = ({ slides }: Deck): string[] =>
  slides.flatMap((slide, index) =>
    findSlideProblems(slide).map((problem) => `Slide ${index + 1}: ${problem}.`)
  );
