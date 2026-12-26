/**
 * Which layout of a template each kind of slide is built on, and where its
 * blocks go. A layout is chosen by its type first, then by what placeholders
 * it has; when none fits, our own arrangement is scaled to the slide. Pure.
 */

import type { DeckSlide } from "./deck-schema";
import { DEFAULT_GEOMETRY, type Geometry, type Rect } from "./geometry";
import { DEFAULT_RANGES, type FontRanges, type PageDesign } from "./plan-pages";
import { templateWidthFactor } from "./template-fonts";
import {
  type ColumnSlots,
  columnSlots,
  joinHeadings,
  largeContentSlot,
  type Slot,
  subtitleSlot,
  titleSlot,
} from "./template-placeholders";
import type { LayoutInfo, TemplateDescription } from "./template-types";

export type TemplateDesign = PageDesign & {
  layout: LayoutInfo;
  /** The template had no layout for this, so the arrangement is ours. */
  isOwnArrangement: boolean;
  title?: Slot;
  subtitle?: Slot;
  body?: Slot;
  columns?: ColumnSlots;
};

/** The margins PowerPoint puts inside a text box, both sides together. */
const INSET = { w: 0.2, h: 0.1 };
const MIN_FONT = 8;
const MAX_FONT = 96;
const GAP = 0.2;

/** Layouts that are not for a plain content slide. */
const SPECIAL_TYPES = new Set(["title", "secHead", "vertTx", "vertTitleAndTx"]);
const VERTICAL_TYPES = new Set(["vertTx", "vertTitleAndTx"]);

type Choice = Pick<
  TemplateDesign,
  "layout" | "title" | "subtitle" | "body" | "columns"
>;

type Kind =
  | "title"
  | "section"
  | "list"
  | "columns"
  | "headedColumns"
  | "block";

const toKind = (slide: DeckSlide): Kind => {
  const isBesideList =
    slide.layout === "image" &&
    (slide.imagePosition === "left" || slide.imagePosition === "right");
  if (slide.layout === "title" || slide.layout === "section") {
    return slide.layout;
  }
  if (slide.layout === "bullets") {
    return "list";
  }
  if (slide.layout === "two_columns") {
    return slide.leftTitle || slide.rightTitle ? "headedColumns" : "columns";
  }
  return isBesideList ? "columns" : "block";
};

const firstOf = <Result>(
  layouts: LayoutInfo[],
  tests: ((layout: LayoutInfo) => Result | undefined)[]
): Result | undefined => {
  for (const test of tests) {
    for (const layout of layouts) {
      const result = test(layout);
      if (result !== undefined) {
        return result;
      }
    }
  }
  return;
};

const ofType =
  (type: string, choose: (layout: LayoutInfo) => Choice | undefined) =>
  (layout: LayoutInfo): Choice | undefined =>
    layout.type === type ? choose(layout) : undefined;

const toCover = (layout: LayoutInfo): Choice | undefined => {
  const title = titleSlot(layout);
  return title ? { layout, title, subtitle: subtitleSlot(layout) } : undefined;
};

const centredCover = (layout: LayoutInfo): Choice | undefined =>
  titleSlot(layout)?.type === "ctrTitle" ? toCover(layout) : undefined;

const toColumns = (
  layout: LayoutInfo,
  hasHeadings: boolean
): Choice | undefined => {
  const title = titleSlot(layout);
  const columns = columnSlots(layout);
  if (!(title && columns)) {
    return;
  }
  return {
    layout,
    title,
    columns: hasHeadings ? columns : joinHeadings(columns),
  };
};

/** The layout for a kind of slide, or nothing when the template has none. */
const findChoice = (
  { layouts, slide }: TemplateDescription,
  kind: Kind
): Choice | undefined => {
  const toList = (layout: LayoutInfo): Choice | undefined => {
    const title = titleSlot(layout);
    const body = largeContentSlot(layout, slide);
    return title && body ? { layout, title, body } : undefined;
  };
  const single = (layout: LayoutInfo): Choice | undefined =>
    SPECIAL_TYPES.has(layout.type) || columnSlots(layout)
      ? undefined
      : toList(layout);
  const anyList = (layout: LayoutInfo): Choice | undefined =>
    SPECIAL_TYPES.has(layout.type) ? undefined : toList(layout);
  const lists = [ofType("obj", toList), single, anyList];
  const covers = [ofType("title", toCover), centredCover];

  if (kind === "title") {
    return firstOf(layouts, covers);
  }
  if (kind === "section") {
    return firstOf(layouts, [ofType("secHead", toCover), ...covers]);
  }
  if (kind === "columns" || kind === "headedColumns") {
    const hasHeadings = kind === "headedColumns";
    const choose = (layout: LayoutInfo) => toColumns(layout, hasHeadings);
    const types = hasHeadings
      ? ["twoTxTwoObj", "twoObj"]
      : ["twoObj", "twoTxTwoObj"];
    return firstOf(layouts, [
      ...types.map((type) => ofType(type, choose)),
      (layout) => (SPECIAL_TYPES.has(layout.type) ? undefined : choose(layout)),
    ]);
  }
  return firstOf(layouts, lists);
};

/**
 * A title-only or blank layout, else the plain content one, whose title is at
 * the top, else the barest one there is.
 */
const fallbackLayout = (layouts: LayoutInfo[]): LayoutInfo => {
  const usable = layouts.filter((layout) => !VERTICAL_TYPES.has(layout.type));
  const barest = [...(usable.length > 0 ? usable : layouts)].sort(
    (a, b) => a.placeholders.length - b.placeholders.length
  );
  return (
    barest.find((layout) => layout.type === "titleOnly") ??
    barest.find((layout) => layout.type === "blank") ??
    barest.find((layout) => layout.type === "obj") ??
    barest.find(
      (layout) => !SPECIAL_TYPES.has(layout.type) && titleSlot(layout)
    ) ??
    barest[0]
  );
};

const scaleRect = (
  { x, y, w, h }: Rect,
  slide: { w: number; h: number }
): Rect => {
  const across = slide.w / DEFAULT_GEOMETRY.slide.w;
  const down = slide.h / DEFAULT_GEOMETRY.slide.h;
  return { x: x * across, y: y * down, w: w * across, h: h * down };
};

/** Our sizes suit a 13.33 x 7.5 slide; a smaller one takes smaller text. */
const scaleRanges = (slide: { w: number; h: number }): FontRanges => {
  // By area: a 4:3 slide is as tall as a wide one and takes nearly its sizes.
  const { w, h } = DEFAULT_GEOMETRY.slide;
  const factor = Math.min(
    1.2,
    Math.max(0.6, Math.sqrt((slide.w * slide.h) / (w * h)))
  );
  const scale = (size: number): number =>
    Math.max(10, Math.round((size * factor) / 2) * 2);
  return Object.fromEntries(
    Object.entries(DEFAULT_RANGES).map(([name, { max, min }]) => [
      name,
      { max: scale(max), min: scale(min) },
    ])
  ) as FontRanges;
};

/** The placeholder's own size, made smaller only when the text must be. */
const toRange = (
  slot: Slot | undefined,
  fallback: FontRanges["body"]
): FontRanges["body"] => {
  if (!slot) {
    return fallback;
  }
  const max = Math.min(MAX_FONT, Math.max(MIN_FONT, slot.fontSize));
  return { max, min: Math.min(fallback.min, max) };
};

const toGeometry = (
  { slide }: TemplateDescription,
  { title, subtitle, body, columns }: Choice
): Geometry => {
  const size = { w: slide.w, h: slide.h };
  const own = (rect: Rect) => scaleRect(rect, size);
  const coverTitle = title?.rect ?? own(DEFAULT_GEOMETRY.coverTitle);
  const titleRect = title?.rect ?? own(DEFAULT_GEOMETRY.title);
  const scaledBody = own(DEFAULT_GEOMETRY.body);
  // Under the template's title, wherever it put it.
  const top = Math.max(scaledBody.y, titleRect.y + titleRect.h + GAP);
  const bottom = scaledBody.y + scaledBody.h;
  const free =
    top < bottom - 1 ? { ...scaledBody, y: top, h: bottom - top } : scaledBody;
  const belowCover = coverTitle.y + coverTitle.h + GAP;
  const [left, right] = columns?.bodies ?? [];
  const area: Rect | undefined =
    left && right
      ? {
          x: left.rect.x,
          y: Math.min(left.rect.y, right.rect.y),
          w: right.rect.x + right.rect.w - left.rect.x,
          h: Math.max(left.rect.h, right.rect.h),
        }
      : undefined;
  return {
    slide: size,
    title: titleRect,
    coverTitle,
    subtitle: subtitle?.rect ?? {
      ...coverTitle,
      y: belowCover,
      h: Math.max(
        0.6,
        Math.min(own(DEFAULT_GEOMETRY.subtitle).h, slide.h - belowCover - GAP)
      ),
    },
    // Headings over the columns start the area they share.
    body: columns?.headings
      ? {
          ...(area as Rect),
          y: columns.headings[0].rect.y,
          h: (area as Rect).y + (area as Rect).h - columns.headings[0].rect.y,
        }
      : (area ?? body?.rect ?? free),
    ...(left && right ? { columns: [left.rect, right.rect] } : {}),
    ...(columns?.headings
      ? {
          columnTitles: [columns.headings[0].rect, columns.headings[1].rect],
        }
      : {}),
  };
};

const toDesign = (
  description: TemplateDescription,
  choice: Choice,
  isOwnArrangement: boolean,
  kind: Kind
): TemplateDesign => {
  const defaults = scaleRanges(description.slide);
  const { title, subtitle, body, columns } = choice;
  const isCover = kind === "title" || kind === "section";
  return {
    ...choice,
    isOwnArrangement,
    geometry: toGeometry(description, choice),
    ranges: {
      title: toRange(isCover ? undefined : title, defaults.title),
      coverTitle: toRange(isCover ? title : undefined, defaults.coverTitle),
      subtitle: toRange(subtitle, defaults.subtitle),
      body: toRange(columns?.bodies[0] ?? body, defaults.body),
      columnTitle: toRange(columns?.headings?.[0], defaults.columnTitle),
      caption: defaults.caption,
    },
    widthFactor: Math.max(
      templateWidthFactor(description.fonts.major),
      templateWidthFactor(description.fonts.minor)
    ),
    inset: INSET,
    isTitleCaps: title?.isCaps ?? false,
  };
};

/** Chooses once per kind of slide; the description must have a layout. */
export const createTemplateDesigner = (
  description: TemplateDescription
): ((slide: DeckSlide) => TemplateDesign) => {
  const designs = new Map<Kind, TemplateDesign>();
  return (slide) => {
    const kind = toKind(slide);
    const known = designs.get(kind);
    if (known) {
      return known;
    }
    const found = findChoice(description, kind);
    const layout = found?.layout ?? fallbackLayout(description.layouts);
    const design = toDesign(
      description,
      found ?? { layout, title: titleSlot(layout) },
      !found,
      kind
    );
    designs.set(kind, design);
    return design;
  };
};
