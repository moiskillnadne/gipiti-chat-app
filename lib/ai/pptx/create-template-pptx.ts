import "server-only";

import PptxGenJS from "pptxgenjs";

import { type DocumentImageMap, loadDocumentImages } from "../document-images";
import { listAdjustments } from "./adjustments";
import type { PptxResult } from "./create-pptx-buffer";
import { type Deck, MAX_OUTPUT_PAGES } from "./deck-schema";
import { addChart, addTable } from "./draw-blocks";
import { planPages, type SlidePage } from "./plan-pages";
import { sanitizeDeck, toXmlSafeText } from "./sanitize-text";
import {
  createTemplateDesigner,
  type TemplateDesign,
} from "./template-layouts";
import { toAssemblySlide } from "./template-slide";
import { resolveTemplateStyle, type TemplateStyle } from "./template-style";
import type { TemplateDescription } from "./template-types";
import { assembleOnTemplate, describeTemplate } from "./template-worker";

/** The fonts of the theme the file ends up in. */
const THEME_FONT = "+mn-lt";

/** The deck does not go onto this template. */
export class TemplateFitError extends Error {
  constructor() {
    super("The deck takes too many slides on this template");
    this.name = "TemplateFitError";
  }
}

type TemplatePage = {
  page: SlidePage;
  design: TemplateDesign;
  style: TemplateStyle;
};

const planOnTemplate = (
  deck: Deck,
  description: TemplateDescription
): TemplatePage[] => {
  const designFor = createTemplateDesigner(description);
  const pages = planPages(deck, new Set(), designFor);
  if (pages.length > MAX_OUTPUT_PAGES) {
    throw new TemplateFitError();
  }
  return pages.map((page) => {
    // Every page planned with a designer carries the design it was given.
    const design = page.design as TemplateDesign;
    const style = resolveTemplateStyle(
      design.layout.colors,
      deck.slides[page.slideIndex]
    );
    return { page, design, style };
  });
};

/** Our own file, one slide per page, for its tables, charts and notes. */
const drawFrames = async (
  pages: TemplatePage[],
  { slide: { w, h } }: TemplateDescription
): Promise<Uint8Array> => {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "TEMPLATE", width: w, height: h });
  pptx.layout = "TEMPLATE";
  for (const { page, style } of pages) {
    const slide = pptx.addSlide();
    const look = {
      palette: style.palette,
      font: THEME_FONT,
      align: page.align,
    };
    if (page.table) {
      addTable(slide, page.table, look);
    }
    if (page.chart) {
      addChart(slide, page.chart, look);
    }
  }
  return (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
};

/** What of the deck's own look a template leaves no room for. */
const describeIgnored = ({
  theme,
  accentColor,
  backgroundColor,
  textColor,
  font,
}: Deck): string[] => {
  const ignored = Object.entries({
    theme: theme === "light" ? undefined : theme,
    accentColor,
    backgroundColor,
    textColor,
    font,
  }).flatMap(([name, value]) => (value ? [name] : []));
  return ignored.length > 0
    ? [
        `The template sets the colours and the font, so these were ignored: ${ignored.join(", ")}.`,
      ]
    : [];
};

const NO_LAYOUT_NOTE =
  "the template has no layout for this kind of slide, so it is arranged without one.";

const findMissingImages = (
  pages: TemplatePage[],
  images: DocumentImageMap
): number[] =>
  pages.flatMap(({ page }, index) =>
    page.image && !images.has(page.image.url) ? [index + 1] : []
  );

/**
 * A deck built on the design of an uploaded presentation. The deck must have
 * passed `findDeckProblems`. The template is opened in the guarded worker
 * alone; rejects with `DocumentParseError` when it cannot be used.
 */
export const createTemplatePptx = async (
  deck: Deck,
  {
    template,
    signal = new AbortController().signal,
  }: { template: Uint8Array; signal?: AbortSignal }
): Promise<PptxResult> => {
  const safeDeck = sanitizeDeck(deck);
  const description = await describeTemplate(template, signal);
  const pages = planOnTemplate(safeDeck, description);
  const images = await loadDocumentImages(
    pages.flatMap(({ page }) => (page.image ? [page.image.url] : []))
  );
  const generated = await drawFrames(pages, description);
  const buffer = await assembleOnTemplate(
    {
      template,
      generated,
      title: toXmlSafeText(safeDeck.title),
      slides: pages.map((templatePage, index) =>
        toAssemblySlide(
          { ...templatePage, images },
          templatePage.page.table || templatePage.page.chart
            ? index + 1
            : undefined
        )
      ),
    },
    signal
  );
  const adjustments = listAdjustments(
    describeIgnored(safeDeck),
    pages.map(({ page, design, style }) => [
      ...(design.isOwnArrangement ? [NO_LAYOUT_NOTE] : []),
      ...style.adjustments,
      ...page.adjustments,
    ])
  );
  return {
    buffer,
    missingImageSlides: findMissingImages(pages, images),
    adjustments,
  };
};
