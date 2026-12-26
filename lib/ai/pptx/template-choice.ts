/**
 * Which layout each kind of slide is built on. Every layout is scored by what
 * it holds; its type and name add points and never decide alone, because real
 * exports give every layout one type and put them in any order. Pure.
 */

import type { DeckSlide } from "./deck-schema";
import type { Rect } from "./geometry";
import {
  type ColumnSlots,
  columnSlots,
  hasPicture,
  isVertical,
  joinHeadings,
  largeContent,
  type Slot,
  singleBody,
  subtitleSlot,
  titleSlot,
} from "./template-placeholders";
import {
  area,
  clipToSlide,
  cutAway,
  isRoomy,
  type SlideSize,
} from "./template-rects";
import type { LayoutInfo, TemplateDescription } from "./template-types";

export type Kind =
  | "title"
  | "section"
  | "list"
  | "columns"
  | "headedColumns"
  | "block";

export type Choice = {
  layout: LayoutInfo;
  title?: Slot;
  subtitle?: Slot;
  body?: Slot;
  columns?: ColumnSlots;
  /** Where the template keeps content, for blocks that take no placeholder. */
  area?: Rect;
  /** The template had no layout for this, so the arrangement is ours. */
  isOwnArrangement: boolean;
};

export const toKind = (slide: DeckSlide): Kind => {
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

/** Common names of PowerPoint, Keynote and Google, in English and Russian. */
const NAMES = {
  list: /title (and|&) (bullets|content|body)|заголовок и (объект|список|пункты)/i,
  titleOnly: /title only|title ?- ?top|только заголовок/i,
  section: /section|раздел/i,
  cover: /^title( slide)?$|^титульный|^заголовок слайда$/i,
  columns: /two (content|column)|comparison|два объекта|сравнение/i,
};
const SPECIAL_TYPES = new Set(["title", "secHead"]);

const isTitleOnTop = (title: Slot, slide: SlideSize): boolean =>
  title.rect.y + title.rect.h <= slide.h * 0.45;

/** A score, or undefined when the layout cannot take this kind of slide. */
type Score = (layout: LayoutInfo, slide: SlideSize) => number | undefined;

const penalties = (layout: LayoutInfo): number =>
  (hasPicture(layout) ? 60 : 0) + (SPECIAL_TYPES.has(layout.type) ? 40 : 0);

const scoreList: Score = (layout, slide) => {
  const title = titleSlot(layout);
  const body = singleBody(layout, slide);
  if (!(title && body)) {
    return;
  }
  return (
    100 +
    (30 * area(clipToSlide(body.rect, slide))) / area(slide) +
    (layout.type === "obj" ? 10 : 0) +
    (NAMES.list.test(layout.name) ? 15 : 0) +
    (isTitleOnTop(title, slide) ? 10 : 0) -
    penalties(layout)
  );
};

/** The room a layout with a title alone leaves for a table or a chart. */
export const freeArea = (title: Slot, slide: SlideSize) =>
  cutAway(
    clipToSlide({ x: 0, y: 0, ...slide }, slide),
    clipToSlide(title.rect, slide)
  );

const scoreTitleOnly: Score = (layout, slide) => {
  const title = titleSlot(layout);
  if (!title || largeContent(layout, slide).length > 0) {
    return;
  }
  const free = freeArea(title, slide);
  if (!isRoomy(free, slide)) {
    return;
  }
  return (
    100 +
    (30 * area(free)) / area(slide) +
    (layout.type === "titleOnly" ? 10 : 0) +
    (NAMES.titleOnly.test(layout.name) ? 15 : 0) +
    (isTitleOnTop(title, slide) ? 10 : 0) -
    (NAMES.section.test(layout.name) ? 20 : 0) -
    penalties(layout)
  );
};

/** Ahead of a title alone: its body says where the content starts. */
const BODY_BONUS = 100;

const scoreBlock: Score = (layout, slide) => {
  const list = scoreList(layout, slide);
  return list === undefined ? scoreTitleOnly(layout, slide) : list + BODY_BONUS;
};

const scoreColumns =
  (hasHeadings: boolean): Score =>
  (layout, slide) => {
    const columns = columnSlots(layout, slide);
    if (!columns) {
      return;
    }
    const isHeaded = Boolean(columns.headings);
    return (
      100 +
      (isHeaded === hasHeadings ? 20 : 0) +
      (NAMES.columns.test(layout.name) ? 10 : 0) -
      penalties(layout)
    );
  };

const scoreSection: Score = (layout, slide) => {
  const title = titleSlot(layout);
  if (!title || layout.type === "title") {
    return;
  }
  const isNamed = layout.type === "secHead" || NAMES.section.test(layout.name);
  // A content layout is no section, however it is scored otherwise.
  if (largeContent(layout, slide).length > 0 && !isNamed) {
    return;
  }
  const centre = title.rect.y + title.rect.h / 2;
  return (
    100 +
    (layout.type === "secHead" ? 30 : 0) +
    (NAMES.section.test(layout.name) ? 30 : 0) +
    (Math.abs(centre - slide.h / 2) < slide.h / 5 ? 5 : 0) -
    (hasPicture(layout) ? 60 : 0)
  );
};

const scoreCover: Score = (layout, slide) => {
  const title = titleSlot(layout);
  const isCentred = title?.type === "ctrTitle";
  const isNamed = NAMES.cover.test(layout.name);
  const isCover =
    layout.type === "title" ||
    isCentred ||
    isNamed ||
    layout.placeholders.some(({ type }) => type === "subTitle");
  if (!(title && isCover)) {
    return;
  }
  return (
    100 +
    (layout.type === "title" ? 40 : 0) +
    (isCentred ? 30 : 0) +
    (isNamed ? 20 : 0) +
    (subtitleSlot(layout) ? 5 : 0) -
    (largeContent(layout, slide).length > 0 ? 30 : 0) -
    (hasPicture(layout) ? 60 : 0)
  );
};

/** The highest score; of equals, the one more slides use, then the first. */
const best = (
  { layouts, slide }: TemplateDescription,
  score: Score
): LayoutInfo | undefined => {
  let winner: { layout: LayoutInfo; points: number } | undefined;
  for (const layout of layouts) {
    const points = isVertical(layout) ? undefined : score(layout, slide);
    const isBetter =
      points !== undefined &&
      (!winner ||
        points > winner.points ||
        (points === winner.points && layout.uses > winner.layout.uses));
    if (isBetter) {
      winner = { layout, points: points as number };
    }
  }
  return winner?.layout;
};

/**
 * Where nothing fits: the layout the template's own slides use most, as that
 * is its look; else the plainest one.
 */
const fallbackLayout = (layouts: LayoutInfo[]): LayoutInfo => {
  const upright = layouts.filter((layout) => !isVertical(layout));
  const usable = upright.length > 0 ? upright : layouts;
  const used = usable
    .filter((layout) => layout.uses > 0 && !hasPicture(layout))
    .sort((a, b) => b.uses - a.uses);
  const barest = [...usable].sort(
    (a, b) => a.placeholders.length - b.placeholders.length
  );
  return (
    used[0] ??
    barest.find((layout) => layout.type === "titleOnly") ??
    barest.find((layout) => layout.type === "blank") ??
    barest.find((layout) => layout.type === "obj") ??
    barest[0]
  );
};

/** Our own arrangement, with the layout's title if that leaves room. */
const ownArrangement = (
  layout: LayoutInfo,
  slide: SlideSize,
  isCover: boolean
): Choice => {
  const title = titleSlot(layout);
  const hasRoom = title && (isCover || isRoomy(freeArea(title, slide), slide));
  return {
    layout,
    title: hasRoom ? title : undefined,
    isOwnArrangement: true,
  };
};

const chooseCover = (
  description: TemplateDescription,
  kind: "title" | "section"
): Choice => {
  const layout =
    (kind === "section" ? best(description, scoreSection) : undefined) ??
    best(description, scoreCover);
  return layout
    ? {
        layout,
        title: titleSlot(layout),
        subtitle: subtitleSlot(layout),
        isOwnArrangement: false,
      }
    : ownArrangement(
        fallbackLayout(description.layouts),
        description.slide,
        true
      );
};

export const chooseLayout = (
  description: TemplateDescription,
  kind: Kind
): Choice => {
  const { slide, layouts } = description;
  if (kind === "title" || kind === "section") {
    return chooseCover(description, kind);
  }
  if (kind === "columns" || kind === "headedColumns") {
    const hasHeadings = kind === "headedColumns";
    const layout = best(description, scoreColumns(hasHeadings));
    const columns = layout && columnSlots(layout, slide);
    if (layout && columns) {
      return {
        layout,
        title: titleSlot(layout),
        columns: hasHeadings ? columns : joinHeadings(columns),
        isOwnArrangement: false,
      };
    }
  }
  const layout = best(description, kind === "block" ? scoreBlock : scoreList);
  if (layout && (kind === "list" || kind === "block")) {
    return {
      layout,
      title: titleSlot(layout),
      body: singleBody(layout, slide),
      isOwnArrangement: false,
    };
  }
  // Our own columns, or a list where only a title has a place.
  const roomy = layout ?? best(description, scoreBlock);
  return {
    ...ownArrangement(roomy ?? fallbackLayout(layouts), slide, false),
    area: roomy && singleBody(roomy, slide)?.rect,
  };
};
