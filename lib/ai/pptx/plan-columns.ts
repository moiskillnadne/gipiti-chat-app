/** Slides with two columns, or an image beside a list. Pure. */

import { type DeckSlide, IMAGE_POSITIONS } from "./deck-schema";
import { estimateHeight, fitBullets, fitColumns } from "./fit-text";
import { COLUMN_SPLITS, type Rect, splitColumns } from "./geometry";
import {
  addNotes,
  type Context,
  contentPage,
  fitText,
  listBox,
  listRange,
  noteBrokenWords,
  noteContinued,
  type PlannedPage,
  SMALLEST_FONT,
  toListItems,
  withCaption,
} from "./plan-context";
import { readChoice } from "./user-choices";

const COLUMN_TITLE_HEIGHT = 0.6;

/** Column titles in the places a template has for them. */
const placeColumnTitles = (
  headings: (string | undefined)[],
  rects: Rect[],
  context: Context
): { texts: PlannedPage["texts"]; offset: number; adjustments: string[] } => {
  const { textSize, ranges } = context;
  const range = {
    max: textSize ?? ranges.columnTitle.max,
    min: Math.min(SMALLEST_FONT, ranges.columnTitle.min),
  };
  const texts = headings.flatMap((heading, column) =>
    heading
      ? [
          {
            ...fitText(
              "columnTitle",
              { text: heading, rect: rects[column], range },
              context
            ),
            role: "column title" as const,
          },
        ]
      : []
  );
  const adjustments = texts.flatMap(({ fontSize }) =>
    textSize !== undefined && fontSize < textSize
      ? [
          `the column title does not fit at ${textSize} pt, so it is ${fontSize} pt.`,
        ]
      : []
  );
  return { texts, offset: 0, adjustments };
};

/**
 * Column titles follow the text size, and their row grows with it. With a
 * style set they are made smaller and then the row taller, never refused.
 */
const planColumnTitles = (
  headings: (string | undefined)[],
  rects: Rect[],
  slide: DeckSlide,
  context: Context
): { texts: PlannedPage["texts"]; offset: number; adjustments: string[] } => {
  const { textSize, widthFactor, ranges } = context;
  if (!headings.some(Boolean)) {
    return { texts: [], offset: 0, adjustments: [] };
  }
  const isStyled =
    textSize !== undefined || Boolean(slide.columns) || context.hasOwnFont;
  const baseHeight = COLUMN_TITLE_HEIGHT - 0.1;
  const oneLine =
    textSize === undefined ? 0 : estimateHeight(["x"], baseHeight, textSize);
  const height = Math.max(baseHeight, oneLine);
  const range = {
    max: textSize ?? ranges.columnTitle.max,
    min: isStyled ? SMALLEST_FONT : ranges.columnTitle.min,
  };
  const fitted = headings.flatMap((heading, column) => {
    if (!heading) {
      return [];
    }
    const rect = { ...rects[column], h: height };
    return [fitText("columnTitle", { text: heading, rect, range }, context)];
  });
  const needed = fitted.map(({ text, rect, fontSize }) =>
    estimateHeight([text], rect.w / widthFactor, fontSize)
  );
  const rowHeight = isStyled ? Math.max(height, ...needed) : height;
  const adjustments = fitted.flatMap(({ text, rect, fontSize }) => {
    if (textSize === undefined) {
      return [];
    }
    const reduced =
      fontSize < textSize
        ? [
            `the column title does not fit at ${textSize} pt, so it is ${fontSize} pt.`,
          ]
        : [];
    return [
      ...reduced,
      ...noteBrokenWords([text], rect.w / widthFactor, fontSize),
    ];
  });
  return {
    texts: fitted.map((block) => ({
      ...block,
      rect: { ...block.rect, h: rowHeight },
      role: "column title",
    })),
    offset: COLUMN_TITLE_HEIGHT + (rowHeight - baseHeight),
    adjustments,
  };
};

/** The area under the column titles. */
const below = (rect: Rect, offset: number): Rect => ({
  ...rect,
  y: rect.y + offset,
  h: rect.h - offset,
});

/**
 * The template's own two places, within `area`, unless a split was asked for.
 */
const columnsOf = (
  area: Rect,
  slide: DeckSlide,
  { geometry }: Context
): { columns: [Rect, Rect]; titles?: [Rect, Rect] } => {
  const split = readChoice(slide.columns, COLUMN_SPLITS);
  if (split || !geometry.columns) {
    return { columns: splitColumns(area, split) };
  }
  const limit = (rect: Rect): Rect => ({
    ...rect,
    h: Math.min(rect.h, area.y + area.h - rect.y),
  });
  const [left, right] = geometry.columns;
  return {
    columns: [limit(left), limit(right)],
    titles: geometry.columnTitles,
  };
};

export const planColumns = (
  slide: DeckSlide,
  context: Context
): PlannedPage[] => {
  const { columns, titles } = columnsOf(context.geometry.body, slide, context);
  const headingTexts = [slide.leftTitle, slide.rightTitle];
  const headings =
    titles && headingTexts.some(Boolean)
      ? placeColumnTitles(headingTexts, titles, context)
      : planColumnTitles(headingTexts, columns, slide, context);
  const rects = columns.map((rect) => below(rect, headings.offset));
  const lists = [
    toListItems(slide.leftBullets),
    toListItems(slide.rightBullets),
  ];
  // The narrower column decides the size of both.
  const narrow = rects[0].w <= rects[1].w ? rects[0] : rects[1];
  const { fontSize, pages } = fitColumns(
    lists,
    listBox(narrow, context),
    listRange(context),
    context.maxPages
  );
  const broken = lists.flatMap((items, column) =>
    noteBrokenWords(
      items,
      listBox(rects[column], context).width,
      context.textSize
    )
  );
  const page = contentPage(slide, context);
  return addNotes(
    noteContinued(
      pages.map((columnItems, index) => ({
        ...page,
        adjustments: index === 0 ? page.adjustments : [],
        texts: headings.texts,
        lists: columnItems.flatMap((items, column) =>
          items.length > 0 ? [{ items, rect: rects[column], fontSize }] : []
        ),
      })),
      context.textSize
    ),
    [...headings.adjustments, ...new Set(broken)]
  );
};

/**
 * The image fills the area, or takes one side of it; a list then takes the
 * other side and continues on further slides without the image.
 */
export const planImage = (
  slide: DeckSlide,
  context: Context
): PlannedPage[] => {
  const { rect, page } = withCaption(slide, context);
  const position = readChoice(slide.imagePosition, IMAGE_POSITIONS);
  const image = {
    url: slide.imageUrl ?? "",
    altText: slide.caption || slide.title,
    rect,
  };
  if (position !== "left" && position !== "right") {
    return [{ ...page, image }];
  }
  const { columns, titles } = columnsOf(rect, slide, context);
  const [left, right] = columns;
  const [imageRect, textRect] =
    position === "left" ? [left, right] : [right, left];
  const headings =
    titles && slide.leftTitle
      ? placeColumnTitles(
          [slide.leftTitle],
          [titles[position === "left" ? 1 : 0]],
          context
        )
      : planColumnTitles([slide.leftTitle], [textRect], slide, context);
  const listRect = below(textRect, headings.offset);
  const list = toListItems(slide.bullets);
  const { fontSize, pages } = fitBullets(
    list,
    listBox(listRect, context),
    listRange(context),
    context.maxPages
  );
  return addNotes(
    noteContinued(
      pages.map((items, index) => ({
        ...page,
        adjustments: index === 0 ? page.adjustments : [],
        texts: [...page.texts, ...headings.texts],
        lists: items.length > 0 ? [{ items, rect: listRect, fontSize }] : [],
        ...(index === 0 ? { image: { ...image, rect: imageRect } } : {}),
      })),
      context.textSize
    ),
    [
      ...headings.adjustments,
      ...noteBrokenWords(
        list,
        listBox(listRect, context).width,
        context.textSize
      ),
    ]
  );
};
