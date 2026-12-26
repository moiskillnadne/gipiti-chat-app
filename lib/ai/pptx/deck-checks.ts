/**
 * What the model has to fix before a deck can be built. Everything that bounds
 * the work and the size of the file is here, so nothing is loaded or built for
 * a deck that is refused.
 */

import { arrangeSlide } from "./arrange-slide";
import {
  type Deck,
  type DeckSlide,
  MAX_CAPTION_LENGTH,
  MAX_CHART_LABELS,
  MAX_CHART_SERIES,
  MAX_CHART_TEXT_LENGTH,
  MAX_COLUMN_TITLE_LENGTH,
  MAX_DECK_CHARACTERS,
  MAX_HEADER_CELL_LENGTH,
  MAX_IMAGE_SLIDES,
  MAX_OUTPUT_PAGES,
  MAX_PIE_SLICES,
  MAX_SLIDES,
  MAX_SUBTITLE_LENGTH,
  MAX_TABLE_COLUMNS,
  MAX_TITLE_LENGTH,
} from "./deck-schema";
import { MIN_TABLE_BODY_LINES } from "./fit-table";
import { fitsBox } from "./fit-text";
import { resolveFont } from "./fonts";
import type { SlidePage } from "./plan-context";
import { planPages } from "./plan-pages";
import { toXmlSafeText } from "./sanitize-text";

const MAX_REPORTED_PROBLEMS = 10;

const findTooLong = (
  name: string,
  texts: (string | undefined)[],
  limit: number
): string[] =>
  texts.some((text) => (text?.length ?? 0) > limit)
    ? [`${name} is longer than ${limit} characters; shorten it`]
    : [];

const findLengthProblems = (slide: DeckSlide): string[] => [
  ...findTooLong("title", [slide.title], MAX_TITLE_LENGTH),
  ...findTooLong("subtitle", [slide.subtitle], MAX_SUBTITLE_LENGTH),
  ...findTooLong("caption", [slide.caption], MAX_CAPTION_LENGTH),
  ...findTooLong(
    "a column title",
    [slide.leftTitle, slide.rightTitle],
    MAX_COLUMN_TITLE_LENGTH
  ),
  ...findTooLong(
    "a table header cell",
    slide.tableHeader ?? [],
    MAX_HEADER_CELL_LENGTH
  ),
  ...findTooLong(
    "a chart label",
    slide.chartLabels ?? [],
    MAX_CHART_TEXT_LENGTH
  ),
  ...findTooLong(
    "a chart series name",
    (slide.chartSeries ?? []).map((series) => series.name),
    MAX_CHART_TEXT_LENGTH
  ),
];

const findTableProblems = ({
  tableHeader = [],
  tableRows = [],
}: DeckSlide): string[] => {
  if (tableHeader.length === 0 || tableRows.length === 0) {
    return ["a table slide needs tableHeader and tableRows"];
  }
  // The header was already widened to the rows, as far as columns go.
  const isTooWide =
    tableHeader.length > MAX_TABLE_COLUMNS ||
    tableRows.some((row) => row.length > tableHeader.length);
  return isTooWide
    ? [`a table takes at most ${MAX_TABLE_COLUMNS} columns`]
    : [];
};

const findPieProblems = ({
  chartLabels = [],
  chartSeries = [],
}: DeckSlide): string[] => {
  const problems: string[] = [];
  if (chartSeries.length > 1) {
    problems.push("a pie chart takes exactly one series; use bar instead");
  }
  if (chartLabels.length > MAX_PIE_SLICES) {
    problems.push(
      `a pie chart takes at most ${MAX_PIE_SLICES} slices; use bar instead`
    );
  }
  if (chartSeries[0]?.values.some((value) => value < 0)) {
    problems.push("a pie chart cannot show negative values; use bar instead");
  }
  return problems;
};

const findChartProblems = (slide: DeckSlide): string[] => {
  const { chartType, chartLabels = [], chartSeries = [] } = slide;
  if (!chartType || chartLabels.length === 0 || chartSeries.length === 0) {
    return ["a chart slide needs chartType, chartLabels and chartSeries"];
  }
  if (chartLabels.length > MAX_CHART_LABELS) {
    return [`a chart takes at most ${MAX_CHART_LABELS} labels`];
  }
  if (chartSeries.length > MAX_CHART_SERIES) {
    return [`a chart takes at most ${MAX_CHART_SERIES} series`];
  }
  const problems = chartSeries
    .filter((series) => series.values.length !== chartLabels.length)
    .map(
      (series) =>
        `series "${series.name.slice(0, MAX_CHART_TEXT_LENGTH)}" has ` +
        `${series.values.length} values for ${chartLabels.length} labels`
    );
  // An empty label shifts the strings of the chart's embedded workbook.
  if (chartLabels.some((label) => toXmlSafeText(label).trim() === "")) {
    problems.push("chartLabels must not contain empty labels");
  }
  return chartType === "pie"
    ? [...problems, ...findPieProblems(slide)]
    : problems;
};

const findLayoutProblems = (slide: DeckSlide): string[] => {
  if (slide.layout === "table") {
    return findTableProblems(slide);
  }
  if (slide.layout === "chart") {
    return findChartProblems(slide);
  }
  if (slide.layout === "image" && !slide.imageUrl) {
    return ["an image slide needs imageUrl"];
  }
  return [];
};

const findSlideProblems = (slide: DeckSlide): string[] => [
  ...findLengthProblems(slide),
  ...arrangeSlide(slide).flatMap(findLayoutProblems),
];

/** Characters of all strings; every value counts, so empty ones are bounded. */
const countCharacters = (value: unknown): number => {
  if (typeof value === "string") {
    return value.length + 1;
  }
  if (typeof value === "object" && value !== null) {
    return Object.values(value).reduce<number>(
      (total, entry) => total + countCharacters(entry),
      1
    );
  }
  return 1;
};

const findDeckSizeProblems = (deck: Deck): string[] => {
  if (deck.slides.length === 0 || deck.slides.length > MAX_SLIDES) {
    return [`A presentation takes 1 to ${MAX_SLIDES} slides.`];
  }
  if (countCharacters(deck) > MAX_DECK_CHARACTERS) {
    return [
      `The deck is too large (over ${MAX_DECK_CHARACTERS} characters). ` +
        "Shorten it.",
    ];
  }
  const imageCount = deck.slides
    .flatMap(arrangeSlide)
    .filter((slide) => slide.layout === "image").length;
  return imageCount > MAX_IMAGE_SLIDES
    ? [`A presentation takes at most ${MAX_IMAGE_SLIDES} image slides.`]
    : [];
};

/** A text or table header that cannot be drawn in its place. */
const findPageProblems = (page: SlidePage, widthFactor: number): string[] => {
  const problems = [{ ...page.title, role: "title" }, ...page.texts]
    .filter(
      ({ text, rect, fontSize }) =>
        !fitsBox(
          text,
          { width: rect.w / widthFactor, height: rect.h },
          fontSize
        )
    )
    .map(({ role }) => `the ${role} does not fit the slide; shorten it`);
  if (page.table && page.table.bodyLines < MIN_TABLE_BODY_LINES) {
    problems.push("the table header leaves no room for rows; shorten it");
  }
  return problems.map((problem) => `Slide ${page.slideIndex + 1}: ${problem}.`);
};

const findPlanProblems = (
  deck: Deck,
  skipped: ReadonlySet<number>
): string[] => {
  const pages = planPages(deck, skipped);
  const { widthFactor } = resolveFont(deck.font);
  const problems = [
    ...new Set(pages.flatMap((page) => findPageProblems(page, widthFactor))),
  ];
  return pages.length > MAX_OUTPUT_PAGES
    ? [
        `The content would take more than ${MAX_OUTPUT_PAGES} slides. ` +
          "Shorten it.",
        ...problems,
      ]
    : problems;
};

/** Empty when the deck can be built. */
export const findDeckProblems = (deck: Deck): string[] => {
  const sizeProblems = findDeckSizeProblems(deck);
  if (sizeProblems.length > 0) {
    return sizeProblems;
  }
  const badSlides = new Set<number>();
  const slideProblems = deck.slides.flatMap((slide, index) => {
    const problems = findSlideProblems(slide);
    if (problems.length > 0) {
      badSlides.add(index);
    }
    return problems.map((problem) => `Slide ${index + 1}: ${problem}.`);
  });
  // The other slides are planned too, so one retry can fix everything.
  const problems = [...slideProblems, ...findPlanProblems(deck, badSlides)];
  const hiddenCount = problems.length - MAX_REPORTED_PROBLEMS;
  return hiddenCount > 0
    ? [
        ...problems.slice(0, MAX_REPORTED_PROBLEMS),
        `And ${hiddenCount} more problems like these.`,
      ]
    : problems;
};
